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
import sqlite3
import threading
from collections import defaultdict
from collections.abc import Callable, Mapping
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Final

from . import diet, rules, sizes, tips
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
from .validate import ShoppingError

_LOGGER = logging.getLogger(__name__)

NOT_FOUND: Final = "not_found"
SCHEMA_TOO_NEW: Final = "schema_too_new"
SUGGESTIONS_LIMIT: Final = 30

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
MIGRATIONS: Final = {1: MIGRATION_V1_SQL, 2: MIGRATION_V2_SQL}
DOWNGRADES: Final = {
    1: """
DROP TABLE offer_sources; DROP TABLE offers; DROP TABLE decisions; DROP TABLE lines;
DROP TABLE receipts; DROP TABLE product_keys; DROP TABLE products;
""",
    2: """
ALTER TABLE offers DROP COLUMN price_without_card_h;
ALTER TABLE offers DROP COLUMN diet;
""",
}
CURRENT_SCHEMA_VERSION: Final = 2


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


BACKFILLS: Final[dict[int, Callable[[sqlite3.Connection], None]]] = {2: _backfill_v2}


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

    def open(self) -> ShoppingStore:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self._path, check_same_thread=False, isolation_level=None)
        conn.row_factory = sqlite3.Row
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

    def _put_receipt(self, receipt: dict[str, Any], now: str) -> str:
        conn = self.conn
        row = conn.execute("SELECT hash FROM receipts WHERE id = ?", (receipt["id"],)).fetchone()
        if row is not None and row["hash"] == receipt["hash"]:
            return "unchanged"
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
            receipt["id"],
        )
        if row is None:
            conn.execute(
                "INSERT INTO receipts(shop, store, at, day, total_h, currency, unexplained_h,"
                " hash, imported_at, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                values,
            )
        else:
            conn.execute("DELETE FROM lines WHERE receipt_id = ?", (receipt["id"],))
            conn.execute(
                "UPDATE receipts SET shop = ?, store = ?, at = ?, day = ?, total_h = ?,"
                " currency = ?, unexplained_h = ?, hash = ?, imported_at = ? WHERE id = ?",
                values,
            )
        for position, item in enumerate(receipt["items"]):
            conn.execute(
                "INSERT INTO lines(receipt_id, position, product_id, shop, at, day, name,"
                " name_fold, code, qty, unit, unit_price_h, total_h, discount_h, paid_h)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
            " valid_to, needs_card, max_qty, kind, url, diet, price_without_card_h)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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

    def delete_receipt(self, receipt_id: str) -> dict[str, bool]:
        """Remove one receipt with its lines; products and decisions stay."""
        with self._lock:
            deleted = self.conn.execute("DELETE FROM receipts WHERE id = ?", (receipt_id,))
            if deleted.rowcount == 0:
                raise ShoppingError(NOT_FOUND)
        return {"deleted": True}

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
        """List items with prices, suggestions and per-shop totals (one executor job).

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

        ``items``: open todo items; ``None`` = list unavailable, the offers still work.
        """
        with self._lock:
            data = self._load_tips(today)
        return tips.compute(data, items, today, **query)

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
        # The biggest read (one row per product and day): plain tuples, no Row objects.
        cursor = conn.cursor()
        cursor.row_factory = None
        day_rows = cursor.execute(
            "SELECT product_id, day, SUM(qty) FROM lines GROUP BY product_id, day"
        ).fetchall()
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
            "day_rows": day_rows,
            "offers": offers,
            "decisions": decisions,
        }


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
        "diet": diet.decode(row["diet"]),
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
    on_list: set[int] = set()
    for item in items or []:
        summary = item.get("summary") or ""
        rest = rules.list_quantity(summary)[1]
        subject = rules.subject_key(summary)
        decisions = data["decisions"].get(subject, {})
        product_levels = product_index.matches(rest, decisions)
        offer_levels = offer_index.matches(rest, decisions)
        on_list |= set(product_levels)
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

    suggestions = []
    days_by_product: dict[int, list[tuple[str, float]]] = defaultdict(list)
    for pid, day, qty in data["day_rows"]:
        days_by_product[pid].append((day, qty))
    for pid, rows in days_by_product.items():
        if pid not in products or pid in on_list or len(rows) < rules.SUGGEST_MIN_TIMES:
            continue
        # ISO days sort like dates; only the kept ones are parsed.
        days = [date.fromisoformat(day) for day in rules.purchase_days(rows)]
        if (reason := rules.suggestion(days, today)) is not None:
            suggestions.append({"product_id": pid, "name": display.get(pid, ""), **reason})
    suggestions.sort(key=lambda s: (-s["last_days_ago"] / s["every_days"], s["product_id"]))

    return {
        "list": {"available": items is not None, "items": view_items},
        "suggestions": suggestions[:SUGGESTIONS_LIMIT],
        "totals": rules.shop_totals(total_items, shops),
    }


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
