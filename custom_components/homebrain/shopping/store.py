"""SQLite store of Nákupy (``/config/homebrain/shopping.db``), versioned reversible migrations.

Why: receipts are private household history and grow to tens of thousands of lines; a local
SQLite file keeps them out of HA's JSON storage and makes the overview one indexed read.
Where it ends: all methods are blocking and must run in the executor; validation lives in
``validate`` and the rules in ``rules`` / ``matching``. Nothing here logs item names, stores,
receipt ids or payloads (counts only). The todo list is never stored here.

Products: every receipt line belongs to a product, found by the same code in the same shop,
else by the same folded name in the same shop (``product_keys``). Decisions of a person
(confirm, reject, merge, own name, size) are keyed by product id and survive re-imports.
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
import threading
import time
from collections import defaultdict
from collections.abc import Callable, Mapping
from contextlib import contextmanager
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Final
from uuid import uuid4

from . import allergens, diet, frequent, images, receipt_input, receipt_schema, rules, sizes, tips
from .matching import (
    LEVEL_RANK,
    SURE,
    Analysed,
    analyse,
    fold,
    index_keys,
    match_analysed,
    resolve,
)
from .validate import PRAGUE, RECEIPT_IDENTIFIERS, ShoppingError

_LOGGER = logging.getLogger(__name__)

_PHOTO_FILE = re.compile(r"[0-9a-f]{32}\.webp")

NOT_FOUND: Final = "not_found"
SCHEMA_TOO_NEW: Final = "schema_too_new"

MIGRATION_V1_SQL: Final = """
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL,
  applied_at TEXT NOT NULL
);
CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  own_name TEXT NULL,
  size_text TEXT NULL,
  merged_into INTEGER NULL REFERENCES products(id),
  created_at TEXT NOT NULL
);
CREATE TABLE product_keys (
  shop TEXT NOT NULL,
  key TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  PRIMARY KEY (shop, key)
);
CREATE TABLE receipts (
  id TEXT PRIMARY KEY NOT NULL,
  shop TEXT NOT NULL,
  store TEXT NULL,
  at TEXT NOT NULL,
  day TEXT NOT NULL,
  total_h INTEGER NULL,
  currency TEXT NOT NULL,
  unexplained_h INTEGER NOT NULL DEFAULT 0,
  hash TEXT NOT NULL,
  imported_at TEXT NOT NULL
);
CREATE TABLE lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  shop TEXT NOT NULL,
  at TEXT NOT NULL,
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  name_fold TEXT NOT NULL,
  code TEXT NULL,
  qty REAL NOT NULL,
  unit TEXT NOT NULL,
  unit_price_h INTEGER NULL,
  total_h INTEGER NULL,
  discount_h INTEGER NOT NULL DEFAULT 0,
  paid_h REAL NULL
);
CREATE TABLE decisions (
  subject TEXT NOT NULL,
  target TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('confirmed', 'rejected')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (subject, target)
);
CREATE TABLE offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  shop TEXT NOT NULL,
  name TEXT NOT NULL,
  name_fold TEXT NOT NULL,
  detail TEXT NULL,
  price_h INTEGER NOT NULL,
  valid_from TEXT NULL,
  valid_to TEXT NULL,
  needs_card INTEGER NOT NULL DEFAULT 0,
  max_qty INTEGER NULL,
  kind TEXT NOT NULL CHECK (kind IN ('promo', 'regular')),
  url TEXT NULL
);
CREATE TABLE offer_sources (
  source TEXT PRIMARY KEY NOT NULL,
  fetched_at TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX lines_receipt ON lines(receipt_id, position);
CREATE INDEX lines_product ON lines(product_id, shop, at);
CREATE INDEX lines_product_day ON lines(product_id, day, qty);
CREATE INDEX lines_names ON lines(product_id, name_fold, name);
CREATE INDEX lines_paid ON lines(product_id, shop, at, day, name, qty, unit, paid_h)
  WHERE qty > 0 AND paid_h IS NOT NULL;
CREATE INDEX receipts_day ON receipts(day, shop);
CREATE INDEX receipts_shop ON receipts(shop, at);
CREATE INDEX offers_source ON offers(source);
CREATE INDEX offers_valid ON offers(valid_to);
"""
# v2 (#291): diet labels (union of the import and the wording) and the price without card.
MIGRATION_V2_SQL: Final = """
ALTER TABLE offers ADD COLUMN diet TEXT NOT NULL DEFAULT '';
ALTER TABLE offers ADD COLUMN price_without_card_h INTEGER NULL;
"""
# v4 (#302): allergens stated by the shop. NULL = not stated; JSON = stated, lists may be empty.
MIGRATION_V4_SQL: Final = """
ALTER TABLE offers ADD COLUMN allergens TEXT NULL;
"""
# v5 (#303): picture of an offer (JSON link + kind + box). NULL = no picture.
MIGRATION_V5_SQL: Final = """
ALTER TABLE offers ADD COLUMN image TEXT NULL;
"""
MIGRATIONS: Final = {
    1: MIGRATION_V1_SQL,
    2: MIGRATION_V2_SQL,
    3: receipt_schema.UP,
    4: MIGRATION_V4_SQL,
    5: MIGRATION_V5_SQL,
}
DOWNGRADES: Final = {
    1: """
DROP TABLE offer_sources; DROP TABLE offers; DROP TABLE decisions; DROP TABLE lines;
DROP TABLE receipts; DROP TABLE product_keys; DROP TABLE products;
""",
    2: """
ALTER TABLE offers DROP COLUMN price_without_card_h;
ALTER TABLE offers DROP COLUMN diet;
""",
    3: receipt_schema.DOWN,
    4: """
ALTER TABLE offers DROP COLUMN allergens;
""",
    5: """
ALTER TABLE offers DROP COLUMN image;
""",
}
CURRENT_SCHEMA_VERSION: Final = 5


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def schema_version(conn: sqlite3.Connection) -> int:
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
    ).fetchone()
    if row is None:
        return 0
    return conn.execute("SELECT COALESCE(MAX(version), 0) FROM schema_migrations").fetchone()[0]


def _backfill_v2(conn: sqlite3.Connection) -> None:
    """Existing offers get their labels from the wording (old imports carried no ``diet``)."""
    rows = conn.execute("SELECT id, name, detail FROM offers").fetchall()
    conn.executemany(
        "UPDATE offers SET diet = ? WHERE id = ?",
        [(diet.encode(diet.labels(None, r[1], r[2])), r[0]) for r in rows],
    )


def _backfill_v3(conn: sqlite3.Connection) -> None:
    """Fold existing line codes once so receipt searches stay in SQLite."""
    rows = conn.execute("SELECT id, code FROM lines WHERE code IS NOT NULL").fetchall()
    conn.executemany(
        "UPDATE lines SET code_fold=? WHERE id=?", [(fold(code), rid) for rid, code in rows]
    )


BACKFILLS: Final[dict[int, Callable[[sqlite3.Connection], None]]] = {
    2: _backfill_v2,
    3: _backfill_v3,
}


def _statements(script: str) -> list[str]:
    return [part.strip() for part in script.split(";") if part.strip()]


def migrate(conn: sqlite3.Connection, target: int = CURRENT_SCHEMA_VERSION) -> int:
    """Apply pending migrations; one version newer is tolerated (forward compatible).

    Each step (schema change, backfill, version row) is one transaction.
    """
    version = schema_version(conn)
    if version > target + 1:
        raise ShoppingError(SCHEMA_TOO_NEW)
    if version > target:
        _LOGGER.warning("Shopping DB schema v%s is newer than supported v%s", version, target)
        return version
    for step in range(version + 1, target + 1):
        conn.execute("BEGIN")
        try:
            for statement in _statements(MIGRATIONS[step]):
                conn.execute(statement)
            if (backfill := BACKFILLS.get(step)) is not None:
                backfill(conn)
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)", (step, _now())
            )
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    return target


def downgrade(conn: sqlite3.Connection, target: int) -> int:
    """Revert migrations above ``target`` (rollback to an older release)."""
    version = schema_version(conn)
    for step in range(version, target, -1):
        tail = (
            "DROP TABLE schema_migrations;"
            if step == 1
            else f"DELETE FROM schema_migrations WHERE version = {step};"
        )
        conn.execute("BEGIN")
        try:
            for statement in _statements(DOWNGRADES[step] + tail):
                conn.execute(statement)
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    return min(version, target)


def _like(text: str) -> str:
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _offer_target(shop: str, name_fold: str) -> str:
    return f"o:{shop}:{name_fold}"


class ShoppingStore:
    """Blocking SQLite repository; one connection guarded by a lock."""

    def __init__(self, path: Path | str) -> None:
        self._path = Path(path)
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self._tips_lock = threading.Lock()
        self._tips: tuple[Any, dict[str, Any], list[dict[str, Any]]] | None = None

    def open(self) -> ShoppingStore:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self._path, check_same_thread=False, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.create_function("fold", 1, lru_cache(maxsize=4096)(fold), deterministic=True)
        conn.create_function("round_halere", 1, _round_halere, deterministic=True)
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        try:
            migrate(conn)
        except BaseException:
            # A half-applied migration must not hold the write lock or leak the connection.
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            conn.close()
            raise
        self._conn = conn
        return self

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None
                self._tips = None

    @property
    def is_open(self) -> bool:
        return self._conn is not None

    @property
    def conn(self) -> sqlite3.Connection:
        if self._conn is None:
            raise RuntimeError("store is not open")
        return self._conn

    # ---------- import ----------
    def import_data(self, data: dict[str, Any]) -> dict[str, int | bool]:
        """Store a validated import in one transaction (all-or-nothing).

        A receipt with a known id and the same content is ``unchanged``; with other content
        its lines are replaced (``updated``), products and decisions stay. Offers replace the
        previous ones of the same source; an empty list keeps them unless ``replace_empty``.
        """
        counts: dict[str, int | bool] = {
            "added": 0,
            "updated": 0,
            "unchanged": 0,
            "offers": 0,
            "offers_kept": False,
        }
        now = _now()
        with self._lock:
            conn = self.conn
            conn.execute("BEGIN IMMEDIATE")
            try:
                for receipt in data["receipts"]:
                    counts[self._put_receipt(receipt, now)] += 1
                if (offers := data["offers"]) is not None:
                    if offers["items"] or data["replace_empty"]:
                        self._put_offers(offers, now)
                        counts["offers"] = len(offers["items"])
                    else:
                        counts["offers_kept"] = True
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise
        _LOGGER.debug(
            "Shopping import: %s added, %s updated, %s unchanged, %s offers",
            counts["added"],
            counts["updated"],
            counts["unchanged"],
            counts["offers"],
        )
        return counts

    def _put_receipt(self, receipt: dict[str, Any], now: str, *, origin: str = "import") -> str:
        conn = self.conn
        row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt["id"],)).fetchone()
        identifiers = {
            key: receipt[key] if key in receipt else (row[key] if row is not None else None)
            for key in RECEIPT_IDENTIFIERS
        }
        if row is not None:
            if row["origin"] != origin:
                if origin == "manual":
                    raise ShoppingError("imported_receipt")
                return "unchanged"
            if row["hash"] == receipt["hash"]:
                if all(row[key] == value for key, value in identifiers.items()):
                    return "unchanged"
                conn.execute(
                    "UPDATE receipts SET number=?, barcode=?, barcode_format=?, imported_at=?"
                    " WHERE id=?",
                    (*identifiers.values(), now, receipt["id"]),
                )
                return "updated"
        values = (
            receipt["shop"],
            receipt["store"],
            receipt["at"],
            receipt["day"],
            receipt["total_h"],
            receipt["currency"],
            receipt["unexplained_h"],
            receipt["hash"],
            now,
            *identifiers.values(),
            receipt["id"],
        )
        if row is None:
            conn.execute(
                "INSERT INTO receipts(shop, store, at, day, total_h, currency, unexplained_h,"
                " hash, imported_at, number, barcode, barcode_format, id, origin)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (*values, origin),
            )
        else:
            conn.execute("DELETE FROM lines WHERE receipt_id = ?", (receipt["id"],))
            conn.execute(
                "UPDATE receipts SET shop = ?, store = ?, at = ?, day = ?, total_h = ?,"
                " currency = ?, unexplained_h = ?, hash = ?, imported_at = ?,"
                " number = ?, barcode = ?, barcode_format = ? WHERE id = ?",
                values,
            )
        for position, item in enumerate(receipt["items"]):
            conn.execute(
                "INSERT INTO lines(receipt_id, position, product_id, shop, at, day, name,"
                " name_fold, code, code_fold, qty, unit, unit_price_h, total_h, discount_h, paid_h)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    receipt["id"],
                    position,
                    self._product_for(receipt["shop"], item, now),
                    receipt["shop"],
                    receipt["at"],
                    receipt["day"],
                    item["name"],
                    item["name_fold"],
                    item["code"],
                    fold(item["code"]),
                    item["qty"],
                    item["unit"],
                    item["unit_price_h"],
                    item["total_h"],
                    item["discount_h"],
                    rules.paid_unit_price(
                        item["qty"], item["total_h"], item["discount_h"], item["unit_price_h"]
                    ),
                ),
            )
        return "added" if row is None else "updated"

    def _product_for(self, shop: str, item: dict[str, Any], now: str) -> int:
        """Same code in the same shop = same product; else the same folded name in that shop."""
        conn = self.conn
        keys = ([f"c:{item['code']}"] if item["code"] else []) + [f"n:{item['name_fold']}"]
        product_id = None
        for key in keys:
            row = conn.execute(
                "SELECT product_id FROM product_keys WHERE shop = ? AND key = ?", (shop, key)
            ).fetchone()
            if row is not None:
                product_id = row["product_id"]
                break
        if product_id is None:
            product_id = conn.execute(
                "INSERT INTO products(created_at) VALUES (?)", (now,)
            ).lastrowid
        for key in keys:
            conn.execute(
                "INSERT OR IGNORE INTO product_keys(shop, key, product_id) VALUES (?, ?, ?)",
                (shop, key, product_id),
            )
        return product_id

    def _put_offers(self, offers: dict[str, Any], now: str) -> None:
        conn = self.conn
        conn.execute("DELETE FROM offers WHERE source = ?", (offers["source"],))
        conn.executemany(
            "INSERT INTO offers(source, shop, name, name_fold, detail, price_h, valid_from,"
            " valid_to, needs_card, max_qty, kind, url, diet, price_without_card_h, allergens,"
            " image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (
                    offers["source"],
                    o["shop"],
                    o["name"],
                    o["name_fold"],
                    o["detail"],
                    o["price_h"],
                    o["valid_from"],
                    o["valid_to"],
                    int(o["needs_card"]),
                    o["max_qty"],
                    o["kind"],
                    o["url"],
                    diet.encode(o["diet"]),
                    o["price_without_card_h"],
                    allergens.encode(o.get("allergens")),
                    images.encode(o.get("image")),
                )
                for o in offers["items"]
            ],
        )
        conn.execute(
            "INSERT INTO offer_sources(source, fetched_at, imported_at, count) VALUES (?, ?, ?, ?)"
            " ON CONFLICT(source) DO UPDATE SET fetched_at = excluded.fetched_at,"
            " imported_at = excluded.imported_at, count = excluded.count",
            (offers["source"], offers["fetched_at"], now, len(offers["items"])),
        )

    @contextmanager
    def _transaction(self):
        with self._lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.conn.execute("COMMIT")
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise

    def delete_receipt(self, receipt_id: str, *, manual_only: bool = False) -> dict[str, bool]:
        """Delete a receipt and its photos, detaching any warranty snapshots."""
        with self._lock:
            with self._transaction():
                row = self.conn.execute(
                    "SELECT origin FROM receipts WHERE id=?", (receipt_id,)
                ).fetchone()
                if row is None:
                    raise ShoppingError(NOT_FOUND)
                if manual_only and row["origin"] != "manual":
                    raise ShoppingError("imported_receipt")
                photos = self._photos("receipt_id", receipt_id)
                self.conn.execute("DELETE FROM receipts WHERE id=?", (receipt_id,))
            self._unlink_photos(photos)
        return {"deleted": True}

    # ---------- receipts and warranties ----------
    def receipts(
        self,
        *,
        text="",
        shops=(),
        date_from=None,
        date_to=None,
        price_from_h=None,
        price_to_h=None,
        only_warranty=False,
        page=0,
        page_size=20,
    ) -> dict[str, Any]:
        """Find receipts and aggregate the whole result before paging."""
        words = fold(text).split()
        filters, params = [], []
        if shops:
            filters.append(f"r.shop IN ({','.join('?' for _ in shops)})")
            params.extend(shops)
        for column, operator, value in (("day", ">=", date_from), ("day", "<=", date_to)):
            if value is not None:
                filters.append(f"r.{column} {operator} ?")
                params.append(value)
        warranty = "EXISTS (SELECT 1 FROM warranties w WHERE w.receipt_id=r.id)"
        if only_warranty:
            filters.append(warranty)

        # Match all words in the receipt header plus one line, and apply line price
        # constraints to that same line. A header can also match an empty receipt.
        header = " AND ".join("instr(header, ?) > 0" for _ in words)
        combined = "header || ' ' || l.name_fold || ' ' || l.code_fold"
        line_filters = [f"instr({combined}, ?) > 0" for _ in words]
        line_params = list(words)
        for op, value in ((">=", price_from_h), ("<=", price_to_h)):
            if value is not None:
                if words:
                    line_filters.append(f"round_halere(l.paid_h) {op} ?")
                    line_params.append(value)
                else:
                    filters.append(f"r.total_h {op} ?")
                    params.append(value)
        base = " AND ".join(filters) or "1"
        query = (
            """
            WITH candidates AS MATERIALIZED (
                SELECT r.id, r.shop, r.store, r.at, r.day, r.total_h, r.origin,
                       fold(r.shop || ' ' || coalesce(r.store,'') || ' ' || coalesce(r.number,''))
                         AS header
                FROM receipts r WHERE
        """
            + base
            + ") SELECT * FROM candidates r"
        )
        if words:
            line_where = " AND ".join(line_filters)
            query += " WHERE "
            if price_from_h is None and price_to_h is None:
                query += "(" + header + ") OR "
                params.extend(words)
            query += "EXISTS (SELECT 1 FROM lines l WHERE l.receipt_id=r.id AND " + line_where + ")"
            params.extend(line_params)
        query += " ORDER BY at DESC, id DESC"
        with self._lock:
            rows = self.conn.execute(query, params).fetchall()
            months, shop_counts = {}, {}
            sum_h = 0
            for row in rows:
                month = row["day"][:7]
                entry = months.setdefault(month, {"month": month, "count": 0, "sum_h": 0})
                amount = row["total_h"] or 0
                entry["count"] += 1
                entry["sum_h"] += amount
                sum_h += amount
                shop_counts[row["shop"]] = shop_counts.get(row["shop"], 0) + 1
            result = []
            start = page * page_size
            for row in rows[start : start + page_size]:
                rid = row["id"]
                counts = self.conn.execute(
                    "SELECT (SELECT count(*) FROM lines WHERE receipt_id=r.id), "
                    + warranty
                    + ", EXISTS (SELECT 1 FROM receipt_photos p WHERE p.receipt_id=r.id)"
                    " FROM receipts r WHERE id=?",
                    (rid,),
                ).fetchone()
                matches = []
                if words:
                    matches = self.conn.execute(
                        "WITH context(header) AS (VALUES (?)) "
                        "SELECT l.name, l.code, l.paid_h, l.position FROM lines l, context "
                        "WHERE l.receipt_id=? AND " + line_where + " ORDER BY l.position LIMIT 3",
                        (row["header"], rid, *line_params),
                    ).fetchall()
                result.append(
                    {
                        **{key: row[key] for key in row.keys() if key != "header"},
                        "items_count": counts[0],
                        "matched": [
                            {**dict(m), "paid_h": _round_halere(m["paid_h"])} for m in matches
                        ],
                        "has_warranty": bool(counts[1]),
                        "has_photo": bool(counts[2]),
                    }
                )
        return {
            "rows": result,
            "total": len(rows),
            "sum_h": sum_h,
            "months": [months[key] for key in sorted(months, reverse=True)],
            "shops": [{"shop": key, "count": shop_counts[key]} for key in sorted(shop_counts)],
        }

    def get_receipt(self, receipt_id: str) -> dict[str, Any]:
        """Read one receipt, its ordered lines, photos and independent warranties."""
        with self._lock:
            row = self.conn.execute(
                "SELECT id, shop, store, at, day, total_h, currency, unexplained_h, "
                "origin, number, barcode, barcode_format FROM receipts WHERE id=?",
                (receipt_id,),
            ).fetchone()
            if row is None:
                raise ShoppingError(NOT_FOUND)
            items = self.conn.execute(
                "SELECT position, product_id, name, code, qty, unit, unit_price_h, total_h, "
                "discount_h, paid_h, qty < 0 AS returned FROM lines WHERE receipt_id=?"
                " ORDER BY position",
                (receipt_id,),
            )
            return {
                **dict(row),
                "items": [
                    {**dict(item), "paid_h": _round_halere(item["paid_h"])} for item in items
                ],
                "photos": self._photo_ids("receipt_id", receipt_id),
                "warranties": self.warranties(receipt_id=receipt_id),
            }

    def duplicate_receipt(self, shop: str, day: str, total_h: int) -> str | None:
        """Suggest an existing receipt with the same folded shop, Prague day and total."""
        with self._lock:
            row = self.conn.execute(
                "SELECT id FROM receipts WHERE day=? AND fold(shop)=? AND total_h=? "
                "ORDER BY at DESC, id DESC LIMIT 1",
                (day, fold(shop), total_h),
            ).fetchone()
        return row[0] if row else None

    def save_receipt(self, receipt, uploader, request_id, photo_ids, *, editing=False):
        """Save a manual receipt and claim photos atomically, recording request retries.

        On edit, omitted ``shop``, ``store`` and ``items`` keep the stored values.
        Explicit clears still replace those fields. Imported receipts stay rejected.
        """
        with self._transaction():
            prior = self.conn.execute(
                "SELECT receipt_id FROM receipt_requests WHERE uploader=? AND request_id=?",
                (uploader, request_id),
            ).fetchone()
            if prior is not None:
                if prior[0] is None:
                    raise ShoppingError(NOT_FOUND)
                return {"receipt_id": prior[0]}
            rid = receipt["id"]
            omitted = tuple(receipt.get("omitted") or ())
            if editing:
                existing = self.conn.execute(
                    "SELECT shop, store FROM receipts WHERE id=?", (rid,)
                ).fetchone()
                if existing is None:
                    raise ShoppingError(NOT_FOUND)
                if omitted:
                    lines = self.conn.execute(
                        "SELECT name, name_fold, code, qty, unit, unit_price_h, total_h,"
                        " discount_h FROM lines WHERE receipt_id=? ORDER BY position",
                        (rid,),
                    ).fetchall()
                    receipt = receipt_input.restore_omitted_manual_fields(
                        receipt,
                        {
                            "shop": existing["shop"],
                            "store": existing["store"],
                            "items": [dict(line) for line in lines],
                        },
                        omitted,
                    )
            receipt = {key: value for key, value in receipt.items() if key != "omitted"}
            self._put_receipt(receipt, _now(), origin="manual")
            self._claim_photos("receipt_id", rid, uploader, photo_ids)
            self.conn.execute(
                "INSERT INTO receipt_requests VALUES (?, ?, ?)", (uploader, request_id, rid)
            )
        return {"receipt_id": rid}

    def warranties(self, *, today=None, text="", state=None, receipt_id=None):
        """List warranty snapshots by end date, optionally filtering their derived state."""
        today = today or datetime.now(PRAGUE).date()
        words = fold(text).split()
        with self._lock:
            rows = self.conn.execute(
                "SELECT * FROM warranties WHERE ? IS NULL OR receipt_id=? ORDER BY until, id",
                (receipt_id, receipt_id),
            )
            result = []
            for row in rows:
                days = (date.fromisoformat(row["until"]) - today).days
                status = "ended" if days < 0 else "ends_soon" if days <= 30 else "active"
                if state and state != status:
                    continue
                haystack = fold(
                    " ".join(
                        row[key] or "" for key in ("name", "shop", "line_name", "serial", "note")
                    )
                )
                if not all(word in haystack for word in words):
                    continue
                result.append(
                    {
                        **dict(row),
                        "state": status,
                        "photos": self._photo_ids("warranty_id", row["id"]),
                    }
                )
            return result

    def save_warranty(self, fields, uploader, photo_ids, *, warranty_id=None):
        """Persist a warranty snapshot and optional photos in one transaction."""
        wid = warranty_id or uuid4().hex
        now = _now()
        columns = ", ".join(fields)
        with self._transaction():
            if (
                fields["receipt_id"]
                and not self.conn.execute(
                    "SELECT 1 FROM receipts WHERE id=?", (fields["receipt_id"],)
                ).fetchone()
            ):
                raise ShoppingError(NOT_FOUND)
            if warranty_id is None:
                placeholders = ", ".join("?" for _ in fields)
                self.conn.execute(
                    f"INSERT INTO warranties(id, created_at, updated_at, {columns}) "
                    f"VALUES (?, ?, ?, {placeholders})",
                    (wid, now, now, *fields.values()),
                )
            else:
                assignments = ", ".join(f"{key}=?" for key in fields)
                updated = self.conn.execute(
                    f"UPDATE warranties SET updated_at=?, {assignments} WHERE id=?",
                    (now, *fields.values(), wid),
                )
                if not updated.rowcount:
                    raise ShoppingError(NOT_FOUND)
            self._claim_photos("warranty_id", wid, uploader, photo_ids)
        return {"warranty_id": wid}

    def delete_warranty(self, warranty_id: str) -> dict[str, bool]:
        """Delete a warranty and only its own photos."""
        with self._lock:
            with self._transaction():
                photos = self._photos("warranty_id", warranty_id)
                if not self.conn.execute(
                    "DELETE FROM warranties WHERE id=?", (warranty_id,)
                ).rowcount:
                    raise ShoppingError(NOT_FOUND)
            self._unlink_photos(photos)
        return {"deleted": True}

    # ---------- private photo files ----------
    @property
    def _photo_dir(self) -> Path:
        return self._path.parent / "receipts"

    def _photos(self, column, owner_id):
        return self.conn.execute(
            f"SELECT id, file FROM receipt_photos WHERE {column}=? ORDER BY position, id",
            (owner_id,),
        ).fetchall()

    def _photo_ids(self, column, owner_id):
        return [row["id"] for row in self._photos(column, owner_id)]

    def _unlink_photos(self, rows):
        for row in rows:
            try:
                (self._photo_dir / row["file"]).unlink(missing_ok=True)
            except OSError:
                _LOGGER.warning("photo_cleanup_failed")

    def cleanup_photos(self, now=None) -> None:
        """Expire staged photos and retry removing unreferenced generated files."""
        now = int(time.time()) if now is None else now
        with self._lock:
            expired = self.conn.execute(
                "DELETE FROM receipt_photos WHERE receipt_id IS NULL AND warranty_id IS NULL "
                "AND created_at <= ? RETURNING file",
                (now - 86400,),
            ).fetchall()
            self._unlink_photos(expired)
            if self._photo_dir.is_dir():
                kept = {row[0] for row in self.conn.execute("SELECT file FROM receipt_photos")}
                self._unlink_photos(
                    {"file": path.name}
                    for path in self._photo_dir.glob("*.webp")
                    if path.name not in kept and _PHOTO_FILE.fullmatch(path.name)
                )
                for path in (self._photo_dir / "tmp").glob("label-*.webp"):
                    try:
                        if path.stat().st_mtime <= now - 86400:
                            path.unlink(missing_ok=True)
                    except FileNotFoundError:
                        continue
                    except OSError:
                        _LOGGER.warning("photo_cleanup_failed")

    def stage_photo(self, data: bytes, uploader: str) -> str:
        """Write one sanitized image privately and record its uploader and expiry."""
        photo_id = uuid4().hex
        file = uuid4().hex + ".webp"
        with self._lock:
            self.cleanup_photos()
            self._photo_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            self._photo_dir.chmod(0o700)
            path = self._photo_dir / file
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                self.conn.execute(
                    "INSERT INTO receipt_photos(id, position, file, created_at, uploader) "
                    "VALUES (?, 0, ?, ?, ?)",
                    (photo_id, file, int(time.time()), uploader),
                )
            except BaseException:
                self._unlink_photos([{"file": file}])
                raise
        return photo_id

    def _staged(self, uploader, photo_ids):
        rows = []
        cutoff = int(time.time()) - 86400
        for photo_id in photo_ids:
            row = self.conn.execute(
                "SELECT id, file FROM receipt_photos WHERE id=? AND uploader=? "
                "AND receipt_id IS NULL AND warranty_id IS NULL AND created_at>?",
                (photo_id, uploader, cutoff),
            ).fetchone()
            if row is None:
                raise ShoppingError(NOT_FOUND)
            rows.append(row)
        return rows

    def _claim_photos(self, column, owner_id, uploader, photo_ids):
        if not photo_ids:
            return
        photos = self._staged(uploader, photo_ids)
        start = self.conn.execute(
            f"SELECT coalesce(max(position)+1, 0) FROM receipt_photos WHERE {column}=?",
            (owner_id,),
        ).fetchone()[0]
        self.conn.executemany(
            f"UPDATE receipt_photos SET {column}=?, position=? WHERE id=?",
            [(owner_id, position, photo["id"]) for position, photo in enumerate(photos, start)],
        )

    def read_staged_photos(self, uploader, photo_ids) -> list[bytes]:
        """Read the uploader's still-staged photos in request order for an AI draft."""
        with self._lock:
            try:
                return [
                    (self._photo_dir / row["file"]).read_bytes()
                    for row in self._staged(uploader, photo_ids)
                ]
            except FileNotFoundError as err:
                raise ShoppingError(NOT_FOUND) from err

    def read_photo(self, photo_id, uploader) -> bytes:
        """Read a saved photo or the caller's own unexpired staging upload."""
        with self._lock:
            row = self.conn.execute(
                "SELECT file FROM receipt_photos WHERE id=? AND (receipt_id IS NOT NULL "
                "OR warranty_id IS NOT NULL OR (uploader=? AND created_at>?))",
                (photo_id, uploader, int(time.time()) - 86400),
            ).fetchone()
            if row is None:
                raise ShoppingError(NOT_FOUND)
            try:
                return (self._photo_dir / row["file"]).read_bytes()
            except FileNotFoundError as err:
                raise ShoppingError(NOT_FOUND) from err

    # ---------- products and decisions ----------
    def _product_row(self, product_id: int) -> sqlite3.Row:
        row = self.conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        seen = set()
        while row is not None and row["merged_into"] is not None and row["id"] not in seen:
            seen.add(row["id"])
            row = self.conn.execute(
                "SELECT * FROM products WHERE id = ?", (row["merged_into"],)
            ).fetchone()
        if row is None:
            raise ShoppingError(NOT_FOUND)
        return row

    def _product_name(self, row: sqlite3.Row) -> str:
        if row["own_name"]:
            return row["own_name"]
        last = self.conn.execute(
            "SELECT name FROM lines WHERE product_id = ? ORDER BY at DESC, id DESC LIMIT 1",
            (row["id"],),
        ).fetchone()
        return last["name"] if last else ""

    def decide(self, subject: str, target: str, decision: str | None) -> None:
        """Store (or clear with ``None``) a person's confirm / reject for one pair."""
        with self._lock:  # RLock: _product_row reads the shared connection too
            if target.startswith("p:"):
                target = f"p:{self._product_row(int(target[2:]))['id']}"
            if decision is None:
                self.conn.execute(
                    "DELETE FROM decisions WHERE subject = ? AND target = ?", (subject, target)
                )
                return
            self.conn.execute(
                "INSERT INTO decisions(subject, target, decision, updated_at) VALUES (?, ?, ?, ?)"
                " ON CONFLICT(subject, target) DO UPDATE SET decision = excluded.decision,"
                " updated_at = excluded.updated_at",
                (subject, target, decision, _now()),
            )

    def merge(self, source_id: int, into_id: int) -> dict[str, Any]:
        """Merge one product into another: lines, keys and decisions follow the target."""
        with self._lock:
            src = self._product_row(source_id)["id"]
            dst = self._product_row(into_id)["id"]
            if src == dst:
                raise ShoppingError("invalid_field", "into")
            conn = self.conn
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute("UPDATE lines SET product_id = ? WHERE product_id = ?", (dst, src))
                conn.execute(
                    "UPDATE product_keys SET product_id = ? WHERE product_id = ?", (dst, src)
                )
                conn.execute(
                    "UPDATE OR IGNORE decisions SET target = ? WHERE target = ?",
                    (f"p:{dst}", f"p:{src}"),
                )
                conn.execute("DELETE FROM decisions WHERE target = ?", (f"p:{src}",))
                conn.execute("UPDATE products SET merged_into = ? WHERE id = ?", (dst, src))
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise
        return self.product(dst)

    def set_product(self, product_id: int, **fields: str | None) -> dict[str, Any]:
        """Own name (``own_name``) or package size text (``size_text``); ``None`` clears it."""
        with self._lock:
            pid = self._product_row(product_id)["id"]
            for column, value in fields.items():
                if column not in ("own_name", "size_text"):
                    raise ShoppingError("invalid_field", column)
                self.conn.execute(f"UPDATE products SET {column} = ? WHERE id = ?", (value, pid))
        return self.product(pid)

    # ---------- reads ----------
    def product(self, product_id: int) -> dict[str, Any]:
        """Price history of one product across every shop (newest first)."""
        with self._lock:
            row = self._product_row(product_id)
            size_override = sizes.parse_size(row["size_text"]) if row["size_text"] else None
            lines = self.conn.execute(
                "SELECT l.*, r.store FROM lines l JOIN receipts r ON r.id = l.receipt_id"
                " WHERE l.product_id = ? ORDER BY l.at DESC, l.id DESC",
                (row["id"],),
            ).fetchall()
            history = [
                {
                    "receipt_id": ln["receipt_id"],
                    "shop": ln["shop"],
                    "store": ln["store"],
                    "at": ln["at"],
                    "day": ln["day"],
                    "name": ln["name"],
                    "qty": ln["qty"],
                    "unit": ln["unit"],
                    "paid_h": None if ln["paid_h"] is None else round(ln["paid_h"]),
                    "unit_price": _line_unit_price(ln, size_override),
                    "returned": ln["qty"] < 0,
                }
                for ln in lines
            ]
            return {
                "id": row["id"],
                "name": self._product_name(row),
                "own_name": row["own_name"],
                "size_text": row["size_text"],
                "names": sorted({ln["name"] for ln in lines}),
                "shops": sorted({ln["shop"] for ln in lines}),
                "history": history,
            }

    def history(
        self,
        *,
        shop: str | None = None,
        text: str | None = None,
        month: str | None = None,
        page: int = 0,
        page_size: int = 20,
    ) -> dict[str, Any]:
        """Receipts newest first, filtered by shop, month (``YYYY-MM``) and line text."""
        where, args = [], []
        if shop:
            where.append("r.shop = ?")
            args.append(shop)
        if month:
            where.append("r.day LIKE ?")
            args.append(f"{month}-%")
        if text:
            where.append(
                "EXISTS (SELECT 1 FROM lines l WHERE l.receipt_id = r.id"
                " AND l.name_fold LIKE ? ESCAPE '\\')"
            )
            args.append(_like(fold(text)))
        clause = f"WHERE {' AND '.join(where)}" if where else ""
        with self._lock:
            total = self.conn.execute(f"SELECT COUNT(*) FROM receipts r {clause}", args).fetchone()[
                0
            ]
            rows = self.conn.execute(
                f"SELECT r.* FROM receipts r {clause} ORDER BY r.at DESC, r.id LIMIT ? OFFSET ?",
                [*args, page_size, page * page_size],
            ).fetchall()
            items: dict[str, list[dict[str, Any]]] = defaultdict(list)
            ids = [r["id"] for r in rows]
            if ids:
                marks = ",".join("?" * len(ids))
                for ln in self.conn.execute(
                    f"SELECT * FROM lines WHERE receipt_id IN ({marks})"
                    " ORDER BY receipt_id, position",
                    ids,
                ):
                    items[ln["receipt_id"]].append(
                        {
                            "product_id": ln["product_id"],
                            "name": ln["name"],
                            "code": ln["code"],
                            "qty": ln["qty"],
                            "unit": ln["unit"],
                            "unit_price_h": ln["unit_price_h"],
                            "total_h": ln["total_h"],
                            "discount_h": ln["discount_h"],
                            "paid_h": None if ln["paid_h"] is None else round(ln["paid_h"]),
                            "returned": ln["qty"] < 0,
                        }
                    )
        return {
            "total": total,
            "page": page,
            "page_size": page_size,
            "receipts": [
                {
                    "id": r["id"],
                    "shop": r["shop"],
                    "store": r["store"],
                    "at": r["at"],
                    "day": r["day"],
                    "total_h": r["total_h"],
                    "currency": r["currency"],
                    "unexplained_h": r["unexplained_h"],
                    "items": items[r["id"]],
                }
                for r in rows
            ],
        }

    def meta(self) -> dict[str, Any]:
        """Counts and the last import time per source (``receipts`` + every offer source)."""
        with self._lock:
            conn = self.conn
            counts = {
                "receipts": conn.execute("SELECT COUNT(*) FROM receipts").fetchone()[0],
                "lines": conn.execute("SELECT COUNT(*) FROM lines").fetchone()[0],
                "products": conn.execute(
                    "SELECT COUNT(*) FROM products WHERE merged_into IS NULL"
                ).fetchone()[0],
                "offers": conn.execute("SELECT COUNT(*) FROM offers").fetchone()[0],
            }
            last = conn.execute("SELECT MAX(imported_at) FROM receipts").fetchone()[0]
            sources = {
                r["source"]: {
                    "fetched_at": r["fetched_at"],
                    "imported_at": r["imported_at"],
                    "count": r["count"],
                }
                for r in conn.execute("SELECT * FROM offer_sources ORDER BY source")
            }
        return {"counts": counts, "imports": {"receipts": last, "offers": sources}}

    def overview(self, items: list[dict[str, Any]] | None, today: date) -> dict[str, Any]:
        """List items with prices, frequent goods and per-shop totals (one executor job).

        ``items``: open todo items ``{"uid", "summary"}``; ``None`` = list unavailable, the
        history-based parts still work.
        """
        with self._lock:
            data = self._load_overview(today)
            meta = self.meta()
        return {**_compute_overview(data, items, today), **meta}

    def offers(
        self, items: list[dict[str, Any]] | None, today: date, **query: Any
    ) -> dict[str, Any]:
        """One page of the Nákupy page listing (``tips.compute``), one executor job.

        ``items``: todo items (open and completed); ``None`` = list unavailable.
        """
        data, offers = self._prepared_tips(today)
        return tips.compute(data, items, today, offers=offers, **query)

    def warm_offers(self, today: date) -> None:
        """Prepare the listing ahead, so the first person to open the page does not wait."""
        self._prepared_tips(today)

    def _prepared_tips(self, today: date) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        """Listing data and prepared offers, kept until the database or the day changes (#300).

        ``total_changes`` counts writes of this connection, ``data_version`` those of others.
        """
        with self._tips_lock:
            with self._lock:
                conn = self.conn
                version = conn.execute("PRAGMA data_version").fetchone()[0]
                key = (id(conn), conn.total_changes, version, today)
                if self._tips is not None and self._tips[0] == key:
                    return self._tips[1], self._tips[2]
                data = self._load_tips(today)
            offers = tips.prepare(data, today)
            self._tips = (key, data, offers)
            return data, offers

    def _load_tips(self, today: date) -> dict[str, Any]:
        conn = self.conn
        day = today.isoformat()
        offers = conn.execute(
            "SELECT * FROM offers WHERE valid_to IS NULL OR valid_to >= ? ORDER BY id", (day,)
        ).fetchall()
        sources = []
        for src in conn.execute("SELECT source, fetched_at FROM offer_sources ORDER BY source"):
            stats = conn.execute(
                "SELECT MAX(valid_to),"
                " SUM(CASE WHEN (valid_to IS NULL OR valid_to >= ?)"
                "  AND (valid_from IS NULL OR valid_from <= ?) THEN 1 ELSE 0 END),"
                " SUM(CASE WHEN valid_from > ? AND (valid_to IS NULL OR valid_to >= ?)"
                "  THEN 1 ELSE 0 END)"
                " FROM offers WHERE source = ?",
                (day, day, day, day, src["source"]),
            ).fetchone()
            shops = [
                r[0]
                for r in conn.execute(
                    "SELECT DISTINCT shop FROM offers WHERE source = ?", (src["source"],)
                )
            ]
            sources.append(
                {
                    "source": src["source"],
                    "fetched_at": src["fetched_at"],
                    "valid_to": stats[0],
                    "valid": stats[1] or 0,
                    "upcoming": stats[2] or 0,
                    "shops": shops or [src["source"]],
                }
            )
        decisions: dict[str, dict[str, str]] = defaultdict(dict)
        for r in conn.execute("SELECT subject, target, decision FROM decisions"):
            decisions[r["subject"]][r["target"]] = r["decision"]
        has_receipts = conn.execute("SELECT 1 FROM receipts LIMIT 1").fetchone() is not None
        products: dict[int, dict[str, Any]] = {}
        if has_receipts and offers:
            products = self._usual_products(tips.window_start(today), today)
        return {
            "offers": offers,
            "sources": sources,
            "decisions": decisions,
            "has_receipts": has_receipts,
            "products": products,
        }

    def _usual_products(self, since: date, today: date) -> dict[int, dict[str, Any]]:
        """Products bought in the window: names, purchase days and paid unit prices."""
        conn = self.conn
        own = {
            r["id"]: (r["own_name"], r["size_text"])
            for r in conn.execute(
                "SELECT id, own_name, size_text FROM products WHERE merged_into IS NULL"
            )
        }
        rows = conn.execute(
            "SELECT product_id, day, name, qty, unit, paid_h FROM lines"
            " WHERE day >= ? AND day <= ?",
            (since.isoformat(), today.isoformat()),
        ).fetchall()
        grouped: dict[int, list[Any]] = defaultdict(list)
        for row in rows:
            if row["product_id"] in own:
                grouped[row["product_id"]].append(row)
        products = {}
        for pid, lines in grouped.items():
            days = rules.purchase_days((ln["day"], ln["qty"]) for ln in lines)
            if len(days) < tips.USUAL_MIN_DAYS:
                continue
            own_name, size_text = own[pid]
            override = sizes.parse_size(size_text) if size_text else None
            prices = []
            for ln in lines:
                if ln["qty"] > 0 and ln["paid_h"] is not None:
                    price = _line_unit_price(ln, override)
                    if price["value_h"] is not None:
                        prices.append((price["per"], price["value_h"]))
            names = sorted({ln["name"] for ln in lines} | ({own_name} if own_name else set()))
            products[pid] = {"names": names, "days": len(days), "unit_prices": prices}
        return products

    def _load_overview(self, today: date) -> dict[str, Any]:
        conn = self.conn
        products = {
            r["id"]: {"own_name": r["own_name"], "size_text": r["size_text"]}
            for r in conn.execute(
                "SELECT id, own_name, size_text FROM products WHERE merged_into IS NULL"
            )
        }
        names: dict[int, dict[str, str]] = defaultdict(dict)
        for r in conn.execute(
            "SELECT product_id, name_fold, name FROM lines GROUP BY product_id, name_fold"
        ):
            names[r["product_id"]][r["name_fold"]] = r["name"]
        # SQLite takes the bare columns from the row holding MAX(at) (partial index ``lines_paid``).
        last_lines = conn.execute(
            "SELECT product_id, shop, MAX(at) AS at, day, name, qty, unit, paid_h"
            " FROM lines WHERE qty > 0 AND paid_h IS NOT NULL GROUP BY product_id, shop"
        ).fetchall()
        since = frequent.window_start(today).isoformat()
        window_lines = conn.execute(
            "SELECT product_id, day, qty, name FROM lines WHERE day >= ? AND day <= ?",
            (since, today.isoformat()),
        ).fetchall()
        merged = [
            r[0]
            for r in conn.execute(
                "SELECT DISTINCT merged_into FROM products WHERE merged_into IS NOT NULL"
            )
        ]
        offers = conn.execute(
            "SELECT * FROM offers WHERE valid_to IS NULL OR valid_to >= ? ORDER BY id",
            (today.isoformat(),),
        ).fetchall()
        decisions: dict[str, dict[str, str]] = defaultdict(dict)
        for r in conn.execute("SELECT subject, target, decision FROM decisions"):
            decisions[r["subject"]][r["target"]] = r["decision"]
        return {
            "products": products,
            "names": names,
            "last_lines": last_lines,
            "window_lines": window_lines,
            "merged": merged,
            "offers": offers,
            "decisions": decisions,
        }


def _safe_diet(row: Any) -> list[str]:
    """Stored diet labels with the gluten safety rule of stated allergens (#302)."""
    labels = diet.decode(row["diet"])
    raw = row["allergens"] if "allergens" in row.keys() else None
    labels, _note = allergens.apply_gluten_safety(labels, None, allergens.decode(raw))
    return labels


def _line_unit_price(line: Any, size_override: dict[str, Any] | None) -> dict[str, Any]:
    """Paid price per kg / l / ks: weighed lines by their unit, pieces by the printed size."""
    if line["paid_h"] is None:
        return sizes.unit_price(None, None)
    size = sizes.unit_size(line["unit"], 1.0) or size_override or sizes.parse_size(line["name"])
    return sizes.unit_price(line["paid_h"], size)


def _line_package(line: Any, size_override: dict[str, Any] | None) -> dict[str, Any] | None:
    """Package a list quantity is counted in: 1 kg / l of a weighed line, else the size."""
    if weighed := sizes.unit_size(line["unit"], 1.0):
        return {**weighed, "weighed": True}
    return size_override or sizes.parse_size(line["name"])


def _item_package(prices: dict[str, Any]) -> dict[str, Any] | None:
    """Package of the product shown for a list item: the last paid line, else the first offer."""
    if prices["last_paid"] is not None:
        return prices["last_paid"]["package"]
    offers = prices["offers"] or prices["eshop"]
    return offers[0]["package"] if offers else None


def _offer_view(row: Any) -> dict[str, Any]:
    package = sizes.parse_size(row["name"], row["detail"])
    return {
        "source": row["source"],
        "shop": row["shop"],
        "name": row["name"],
        "detail": row["detail"],
        "price_h": row["price_h"],
        "valid_from": date.fromisoformat(row["valid_from"]) if row["valid_from"] else None,
        "valid_to": date.fromisoformat(row["valid_to"]) if row["valid_to"] else None,
        "needs_card": bool(row["needs_card"]),
        "max_qty": row["max_qty"],
        "kind": row["kind"],
        "url": row["url"],
        "diet": _safe_diet(row),
        "unit_price": sizes.unit_price(row["price_h"], package),
        "package": package,
        "target": _offer_target(row["shop"], row["name_fold"]),
    }


class _Index:
    """Candidate lookup by two-letter token prefixes (keeps matching fast on big histories).

    ``target`` maps a reference (product id, offer index) to the key a person's decision is
    stored under (``p:<id>``, ``o:<shop>:<name>``).
    """

    def __init__(self, target: Callable[[Any], str]) -> None:
        self._target = target
        self._keys: dict[str, set[Any]] = defaultdict(set)
        self._by_target: dict[str, set[Any]] = defaultdict(set)
        self._texts: dict[Any, list[Analysed]] = defaultdict(list)

    def add(self, ref: Any, text: str) -> None:
        analysed = analyse(text)
        self._texts[ref].append(analysed)
        self._by_target[self._target(ref)].add(ref)
        for key in index_keys(analysed):
            self._keys[key].add(ref)

    def _auto(self, analysed: Analysed, ref: Any) -> str | None:
        best = None
        for other in self._texts[ref]:
            level = match_analysed(analysed, other)
            if level == SURE:
                return SURE
            best = best or level
        return best

    def matches(self, text: str, decisions: Mapping[str, str]) -> dict[Any, str]:
        """``{ref: level}`` for one list text, decisions of a person applied."""
        analysed = analyse(text)
        candidates: set[Any] = set()
        for key in index_keys(analysed):
            candidates |= self._keys.get(key, set())
        found = {ref: self._auto(analysed, ref) for ref in candidates}
        for target, decision in decisions.items():
            for ref in self._by_target.get(target, ()):
                found[ref] = resolve(found.get(ref), decision)
        return {ref: level for ref, level in found.items() if level is not None}


def _compute_overview(
    data: dict[str, Any], items: list[dict[str, Any]] | None, today: date
) -> dict[str, Any]:
    products = data["products"]
    size_overrides = {
        pid: sizes.parse_size(p["size_text"]) for pid, p in products.items() if p["size_text"]
    }
    display: dict[int, str] = {}
    product_index = _Index(lambda pid: f"p:{pid}")
    for pid, product in products.items():
        known = data["names"].get(pid, {})
        for name in known.values():
            product_index.add(pid, name)
        if product["own_name"]:
            product_index.add(pid, product["own_name"])
        display[pid] = product["own_name"] or next(iter(known.values()), "")
    lines_by_product: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for ln in data["last_lines"]:
        if ln["product_id"] not in products:
            continue
        lines_by_product[ln["product_id"]].append(
            {
                "product_id": ln["product_id"],
                "name": display.get(ln["product_id"]) or ln["name"],
                "shop": ln["shop"],
                "at": ln["at"],
                "day": date.fromisoformat(ln["day"]),
                "qty": ln["qty"],
                "unit": ln["unit"],
                "paid_h": ln["paid_h"],
                "unit_price": _line_unit_price(ln, size_overrides.get(ln["product_id"])),
                "package": _line_package(ln, size_overrides.get(ln["product_id"])),
            }
        )
    offers = [_offer_view(row) for row in data["offers"]]
    offer_index = _Index(lambda i: offers[i]["target"])
    for i, offer in enumerate(offers):
        offer_index.add(i, f"{offer['name']} {offer['detail'] or ''}")
    shops = {o["shop"] for o in offers} | {
        ln["shop"] for lines in lines_by_product.values() for ln in lines
    }

    view_items: list[dict[str, Any]] = []
    total_items: list[dict[str, Any]] = []
    for item in items or []:
        summary = item.get("summary") or ""
        rest = rules.list_quantity(summary)[1]
        subject = rules.subject_key(summary)
        decisions = data["decisions"].get(subject, {})
        product_levels = product_index.matches(rest, decisions)
        offer_levels = offer_index.matches(rest, decisions)
        matched_lines = [
            {**ln, "match": level}
            for pid, level in product_levels.items()
            for ln in lines_by_product.get(pid, [])
        ]
        matched_offers = [(offers[i], level) for i, level in offer_levels.items()]
        prices = rules.item_prices(matched_lines, matched_offers, today)
        last = prices["last_paid"]
        qty = rules.list_quantity(summary, _item_package(prices))[0]
        view_items.append(
            {
                "uid": item.get("uid"),
                "summary": summary,
                "qty": qty,
                "subject": subject,
                "products": sorted(
                    (
                        {"id": pid, "name": display.get(pid, ""), "match": level}
                        for pid, level in product_levels.items()
                    ),
                    key=lambda p: (-LEVEL_RANK[p["match"]], p["id"]),
                ),
                "last_paid": None if last is None else _public_line(last),
                "offers": [_public_offer(o) for o in prices["offers"]],
                "eshop": [_public_offer(o) for o in prices["eshop"]],
            }
        )
        total_items.append(
            {
                "key": item.get("uid") or summary,
                "qty": qty,
                "prices": {
                    shop: rules.shop_price(shop, matched_lines, matched_offers, today)
                    for shop in shops
                },
            }
        )

    window_lines = [
        {
            "product_id": row["product_id"],
            "day": row["day"],
            "qty": row["qty"],
            "name": row["name"],
        }
        for row in data["window_lines"]
    ]
    return {
        "list": {"available": items is not None, "items": view_items},
        "frequent": frequent.compute(
            products,
            window_lines,
            display,
            items,
            today,
            merged=data.get("merged") or (),
        ),
        "totals": rules.shop_totals(total_items, shops),
    }


def _round_halere(value: float | None) -> int | None:
    """Round a stored unit price to whole haléře with the Shopping API convention.

    ``None`` stays ``None`` for returns and unpriced lines. Internal ``lines.paid_h``
    is left fractional for offer comparison; this only shapes public receipt reads
    and the text price filter.
    """
    return None if value is None else round(value)


def _public_line(line: dict[str, Any]) -> dict[str, Any]:
    return {
        "product_id": line["product_id"],
        "name": line["name"],
        "shop": line["shop"],
        "day": line["day"].isoformat(),
        "paid_h": round(line["paid_h"]),
        "unit": line["unit"],
        "unit_price": line["unit_price"],
        "match": line["match"],
    }


def _public_offer(offer: dict[str, Any]) -> dict[str, Any]:
    return {
        "source": offer["source"],
        "shop": offer["shop"],
        "name": offer["name"],
        "detail": offer["detail"],
        "price_h": offer["price_h"],
        "unit_price": offer["unit_price"],
        "valid_from": offer["valid_from"].isoformat() if offer["valid_from"] else None,
        "valid_to": offer["valid_to"].isoformat() if offer["valid_to"] else None,
        "from": offer["from"],
        "needs_card": offer["needs_card"],
        "max_qty": offer["max_qty"],
        "match": offer["match"],
        "url": offer["url"],
        "diet": offer["diet"],
    }
