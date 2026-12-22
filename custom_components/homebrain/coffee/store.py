"""Transactional SQLite catalogue with an immutable operation log."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock
from uuid import uuid4

from .domain import (
    PACKAGE_DATES,
    TASTE_DEFAULTS,
    CoffeeError,
    coffee_fields,
    package_fields,
    prague_today,
    same_kind,
)

SCHEMA_VERSION = 1
_MIGRATION = """
CREATE TABLE schema_version (version INTEGER NOT NULL);
INSERT INTO schema_version VALUES (1);
CREATE TABLE coffee (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE package (
    id TEXT PRIMARY KEY, coffee_id TEXT NOT NULL REFERENCES coffee(id), data TEXT NOT NULL
);
CREATE INDEX package_coffee ON package(coffee_id);
CREATE TABLE event (
    id INTEGER PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE,
    coffee_id TEXT NOT NULL REFERENCES coffee(id), package_id TEXT,
    action TEXT NOT NULL, recorded_at TEXT NOT NULL, before_data TEXT,
    result TEXT NOT NULL, undoes INTEGER REFERENCES event(id)
);
CREATE INDEX event_coffee ON event(coffee_id, id);
CREATE TRIGGER event_no_update BEFORE UPDATE ON event
BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER event_no_delete BEFORE DELETE ON event
BEGIN SELECT RAISE(ABORT, 'append-only'); END;
"""


class CoffeeStore:
    """Own a connection and serialize writes and reads across executor threads."""

    def __init__(self, path: Path, now: Callable[[], datetime] = lambda: datetime.now(UTC)) -> None:
        self.path = path
        self.now = now
        self.lock = RLock()
        self.db: sqlite3.Connection | None = None

    def open(self) -> CoffeeStore:
        """Create or migrate the module database before accepting requests."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, check_same_thread=False)
        try:
            db.execute("PRAGMA foreign_keys = ON")
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='schema_version'").fetchone():
                version = db.execute("SELECT version FROM schema_version").fetchone()
                if version != (SCHEMA_VERSION,):
                    raise CoffeeError("SCHEMA_UNSUPPORTED")
            else:
                statement = ""
                for line in _MIGRATION.splitlines(keepends=True):
                    statement += line
                    if sqlite3.complete_statement(statement):
                        db.execute(statement)
                        statement = ""
            db.commit()
        except BaseException:
            db.close()
            raise
        self.db = db
        return self

    def close(self) -> None:
        """Release the connection after any in-flight database job."""
        with self.lock:
            if self.db is not None:
                self.db.close()
                self.db = None

    @property
    def connection(self) -> sqlite3.Connection:
        """Expose the open connection to serialized store operations."""
        if self.db is None:
            raise CoffeeError("STORE_UNAVAILABLE")
        return self.db

    def list(self) -> list[dict]:
        """Return the catalogue, including archived records and their packages."""
        with self.lock:
            db = self.connection
            coffees = {
                key: {**TASTE_DEFAULTS, **json.loads(raw), "packages": []}
                for key, raw in db.execute("SELECT id, data FROM coffee ORDER BY rowid")
            }
            for key, raw in db.execute("SELECT coffee_id, data FROM package ORDER BY rowid"):
                coffees[key]["packages"].append(json.loads(raw))
            return list(coffees.values())

    def _record(self, coffee_id: str) -> dict:
        row = self.connection.execute("SELECT data FROM coffee WHERE id=?", (coffee_id,)).fetchone()
        if row is None:
            raise CoffeeError("COFFEE_NOT_FOUND")
        return {**TASTE_DEFAULTS, **json.loads(row[0])}

    def get(self, coffee_id: str) -> dict:
        """Return one catalogue record with its physical packages."""
        with self.lock:
            record = self._record(coffee_id)
            record["packages"] = [
                json.loads(raw)
                for (raw,) in self.connection.execute(
                    "SELECT data FROM package WHERE coffee_id=? ORDER BY rowid", (coffee_id,)
                )
            ]
            return record

    def events(self, coffee_id: str | None = None, limit: int = 100) -> list[dict]:
        """Return recent audit entries, including entries for deleted packages."""
        with self.lock:
            rows = self.connection.execute(
                """SELECT id, coffee_id, package_id, action, recorded_at, before_data, undoes
                FROM event WHERE (? IS NULL OR coffee_id=?) ORDER BY id DESC LIMIT ?""",
                (coffee_id, coffee_id, limit),
            )
            return [
                {
                    "id": event_id,
                    "coffeeId": coffee,
                    "packageId": package,
                    "action": action,
                    "recordedAt": recorded,
                    "before": json.loads(before) if before else None,
                    "undoes": undoes,
                }
                for event_id, coffee, package, action, recorded, before, undoes in rows
            ]

    def _check_duplicate(self, coffee: dict) -> None:
        for (raw,) in self.connection.execute(
            "SELECT data FROM coffee WHERE id<>?", (coffee["id"],)
        ):
            if same_kind(coffee, json.loads(raw)):
                raise CoffeeError("DUPLICATE_COFFEE")

    def _add(self, coffee: dict, options: dict, recorded: str) -> None:
        count = options.get("count", 1)
        if type(count) is not int or not 1 <= count <= 100:
            raise CoffeeError("INVALID_FIELD", "count")
        package = package_fields(
            {key: value for key, value in options.items() if key != "count"},
            {
                **dict.fromkeys((*PACKAGE_DATES, "priceCzk", "seller")),
                "weightG": coffee["defaultWeightG"],
                "coffeeId": coffee["id"],
                "state": "sealed",
                "createdAt": recorded,
                "updatedAt": recorded,
            },
        )
        for _ in range(count):
            key = uuid4().hex
            self.connection.execute(
                "INSERT INTO package VALUES (?,?,?)",
                (key, coffee["id"], json.dumps({**package, "id": key})),
            )

    def _package(self, key: str, coffee_id: str) -> dict:
        row = self.connection.execute(
            "SELECT data FROM package WHERE id=? AND coffee_id=?", (key, coffee_id)
        ).fetchone()
        if row is None:
            raise CoffeeError("PACKAGE_NOT_FOUND")
        return json.loads(row[0])

    def _undo(self, package: dict, expected: int | None) -> tuple[dict, int]:
        row = self.connection.execute(
            """SELECT e.id, e.before_data, e.action FROM event e
            WHERE e.package_id=? AND e.action IN ('open_package','finish_package')
            AND NOT EXISTS (SELECT 1 FROM event u WHERE u.undoes=e.id)
            ORDER BY e.id DESC LIMIT 1""",
            (package["id"],),
        ).fetchone()
        if row is None or (expected is not None and row[0] != expected):
            raise CoffeeError("NOTHING_TO_UNDO")
        key, raw, action = row
        before = json.loads(raw)
        field = "openedOn" if action == "open_package" else "finishedOn"
        return package_fields({field: before[field]}, {**package, "state": before["state"]}), key

    def replay(
        self, action: str, operation_id: str, coffee_id: str | None, package_id: str | None = None
    ) -> dict | None:
        """Return a committed response before performing retried I/O."""
        with self.lock:
            row = self.connection.execute(
                "SELECT action, coffee_id, package_id, result FROM event WHERE operation_id=?",
                (operation_id,),
            ).fetchone()
            if row is None:
                return None
            if row[0] != action or (coffee_id and row[1] != coffee_id) or row[2] != package_id:
                raise CoffeeError("OPERATION_CONFLICT")
            result = json.loads(row[3])
            result["coffee"] = {**TASTE_DEFAULTS, **result["coffee"]}
            return {**result, "replayed": True}

    def write(self, action: str, operation_id: str, **payload: object) -> dict:
        """Apply one action and save its replay response in the same transaction."""
        with self.lock, closing(self.connection.cursor()) as cursor, self.connection:
            cursor.execute("BEGIN IMMEDIATE")
            coffee_id = payload.get("coffee_id")
            package_id = payload.get("package_id")
            if replay := self.replay(action, operation_id, coffee_id, package_id):
                return replay
            now = self.now()
            recorded = now.isoformat()
            before = None
            undoes = None
            if action == "create":
                coffee_id = uuid4().hex
                coffee = {
                    **coffee_fields(payload["coffee"]),
                    "id": coffee_id,
                    "createdAt": recorded,
                    "updatedAt": recorded,
                }
                self._check_duplicate(coffee)
                cursor.execute("INSERT INTO coffee VALUES (?,?)", (coffee_id, json.dumps(coffee)))
                if payload.get("packages") is not None:
                    self._add(coffee, payload["packages"], recorded)
                if image_factory := payload.get("image_factory"):
                    coffee["image"] = image_factory()
                    cursor.execute(
                        "UPDATE coffee SET data=? WHERE id=?", (json.dumps(coffee), coffee_id)
                    )
            else:
                coffee = self._record(coffee_id)
                if action in ("update", "set_image"):
                    before = coffee
                    coffee = (
                        coffee_fields(payload["changes"], coffee)
                        if action == "update"
                        else {**coffee, "image": payload["image_factory"]()}
                    )
                    if action == "update" and any(
                        coffee[field] != before[field] for field in ("ean", "brand", "name")
                    ):
                        self._check_duplicate(coffee)
                    cursor.execute(
                        "UPDATE coffee SET data=? WHERE id=?",
                        (json.dumps({**coffee, "updatedAt": recorded}), coffee_id),
                    )
                elif action == "add_packages":
                    self._add(coffee, payload["packages"], recorded)
                else:
                    before = package = self._package(package_id, coffee_id)
                    if action == "delete_package":
                        cursor.execute("DELETE FROM package WHERE id=?", (package_id,))
                    else:
                        if action == "undo":
                            package, undoes = self._undo(package, payload.get("event_id"))
                        elif action == "update_package":
                            package = package_fields(payload["changes"], package)
                        else:
                            opening = action == "open_package"
                            allowed = ("sealed",) if opening else ("sealed", "opened")
                            if package["state"] not in allowed:
                                raise CoffeeError("ILLEGAL_TRANSITION")
                            field = "openedOn" if opening else "finishedOn"
                            value = payload.get("date") or prague_today(now).isoformat()
                            package = package_fields(
                                {field: value},
                                {**package, "state": "opened" if opening else "finished"},
                            )
                        cursor.execute(
                            "UPDATE package SET data=? WHERE id=?",
                            (json.dumps({**package, "updatedAt": recorded}), package_id),
                        )
            event_id = cursor.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM event").fetchone()[0]
            result = {"coffee": self.get(coffee_id), "eventId": event_id, "replayed": False}
            cursor.execute(
                """INSERT INTO event (id,operation_id,coffee_id,package_id,action,recorded_at,
                before_data,result,undoes) VALUES (?,?,?,?,?,?,?,?,?)""",
                (
                    event_id,
                    operation_id,
                    coffee_id,
                    package_id,
                    action,
                    recorded,
                    json.dumps(before) if before else None,
                    json.dumps(result),
                    undoes,
                ),
            )
            return result
