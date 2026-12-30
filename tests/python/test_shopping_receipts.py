"""Receipt database contract with synthetic purchases and warranty snapshots."""

import sqlite3
from datetime import date, timedelta
from time import perf_counter
from unittest.mock import patch

import pytest

from custom_components.homebrain.shopping import receipt_input, validate
from custom_components.homebrain.shopping.store import ShoppingStore, downgrade, migrate

DAY = date(2026, 2, 1)


def receipt(rid="test:1", **fields):
    """Build a CZK import crossing a month boundary in Prague."""
    return {
        "id": rid,
        "shop": "test",
        "store": "Ukázková prodejna",
        "at": "2026-01-31T23:30:00Z",
        "total": 42,
        "items": [
            {
                "name": "Žitný chléb",
                "code": "Č42",
                "qty": 2,
                "unit": "ks",
                "total": 44,
                "discount": 2,
            },
            {"name": "Čaj", "qty": 1, "unit": "ks", "total": 3},
        ],
        **fields,
    }


@pytest.fixture
def store(tmp_path):
    db = ShoppingStore(tmp_path / "homebrain" / "shopping.db").open()
    yield db
    db.close()


def put(store, *records):
    """Import a validated batch."""
    return store.import_data(validate.import_payload({"receipts": list(records)}))


def snapshot(name, until, **fields):
    """Validate a confirmed warranty used by store tests."""
    return receipt_input.warranty({"name": name, "until": until.isoformat(), **fields})


def test_migrate_filled_v2_and_back(tmp_path):
    path = tmp_path / "homebrain" / "shopping.db"
    with patch(
        "custom_components.homebrain.shopping.store.migrate", side_effect=lambda c: migrate(c, 2)
    ):
        store = ShoppingStore(path).open()
    raw = validate.receipt(receipt(), "receipt")
    # Populate via the v2 column set, including the legacy content hash.
    with store.conn:
        store.conn.execute(
            "INSERT INTO receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                raw["id"],
                raw["shop"],
                raw["store"],
                raw["at"],
                raw["day"],
                raw["total_h"],
                "CZK",
                0,
                raw["hash"],
                raw["at"],
            ),
        )
        store.conn.execute("INSERT INTO products(id, created_at) VALUES (9, 'test')")
        store.conn.execute(
            "INSERT INTO lines(receipt_id, position, product_id, shop, at, day, name, "
            "name_fold, code, qty, unit)"
            " VALUES ('test:1', 0, 9, 'test', 'test', 'test', 'Žitný', 'zitny', 'Č42', 1, 'ks')"
        )
        store.conn.execute(
            "INSERT INTO offers(source, shop, name, name_fold, price_h, needs_card, kind, diet)"
            " VALUES ('demo', 'test', 'Čaj', 'caj', 350, 0, 'promo', 'gluten_free')"
        )
    store.close()
    with sqlite3.connect(path, isolation_level=None) as conn:
        conn.execute("PRAGMA foreign_keys=ON")
        tables = ("receipts", "lines", "products", "offers")
        before = {table: conn.execute(f"SELECT * FROM {table}").fetchall() for table in tables}
        assert migrate(conn) == 3
        assert conn.execute("SELECT origin, number FROM receipts").fetchone() == ("import", None)
        assert conn.execute("SELECT code_fold FROM lines").fetchone() == ("c42",)
        conn.execute(
            "INSERT INTO warranties(id, name, until, receipt_id, created_at, updated_at)"
            " VALUES ('w', 'Test', '2026-03-01', 'test:1', 'test', 'test')"
        )
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
        assert downgrade(conn, 2) == 2
        assert {
            table: conn.execute(f"SELECT * FROM {table}").fetchall() for table in tables
        } == before
    store.open()
    assert put(store, receipt())["unchanged"] == 1
    store.close()


def test_import_identifier_enrichment_and_manual_isolation(store):
    base = receipt()
    assert put(store, base)["added"] == 1
    original = store.conn.execute("SELECT hash FROM receipts").fetchone()[0]
    enriched = {**base, "number": "1" * 20, "barcode": "2" * 22, "barcode_format": "itf"}
    assert put(store, enriched)["updated"] == 1
    assert put(store, enriched)["unchanged"] == 1
    assert put(store, base)["unchanged"] == 1
    assert store.conn.execute("SELECT hash FROM receipts").fetchone()[0] == original
    wid = store.save_warranty(
        snapshot("Chléb", DAY, receipt_id="test:1", line_name="Žitný"), "u", []
    )
    assert put(store, {**base, "total": 39})["updated"] == 1
    detail = store.get_receipt("test:1")
    assert detail["number"] == enriched["number"]
    assert detail["barcode"] == enriched["barcode"]
    assert detail["barcode_format"] == "itf"
    assert detail["warranties"][0]["id"] == wid["warranty_id"]
    assert detail["warranties"][0]["line_name"] == "Žitný"
    assert put(store, receipt("test:2", number="123", barcode="3" * 28))["added"] == 1
    assert store.get_receipt("test:2")["barcode_format"] is None
    data = receipt_input.manual_receipt({"at": base["at"], "total_h": 4200, "shop": "test"})
    image = store.stage_photo(b"synthetic", "u")
    store.save_receipt(data, "u", "request", [image])
    assert put(store, receipt(data["id"], total=86))["unchanged"] == 1
    assert store.get_receipt(data["id"])["photos"] == [image]
    assert store.get_receipt(data["id"])["total_h"] == 4200
    with pytest.raises(validate.ShoppingError, match="imported_receipt"):
        store.save_receipt({**data, "id": "test:1"}, "u", "edit-import", [], editing=True)
    with pytest.raises(validate.ShoppingError, match="imported_receipt"):
        store.delete_receipt("test:1", manual_only=True)
    assert (
        store.save_receipt({**data, "id": "test:other"}, "u", "request", [image])["receipt_id"]
        == data["id"]
    )


@pytest.mark.parametrize(
    "fields",
    [
        {"number": "1" * 41},
        {"barcode": "1" * 65},
        {"barcode": "é"},
        {"barcode": "a\n"},
        {"barcode_format": "ITF"},
        {"barcode_format": []},
    ],
)
def test_bad_import_identifiers(fields):
    with pytest.raises(validate.ShoppingError, match="invalid_field"):
        validate.receipt(receipt(**fields), "receipt")


def test_search_filters_and_aggregates(store):
    put(
        store,
        receipt("test:1", number="000123"),
        receipt("test:2", at="2026-01-31T22:30:00Z"),
        receipt("test:3", shop="other", total=23),
    )
    store.save_warranty(snapshot("Demonstrace", DAY, receipt_id="test:1"), "u", [])
    found = store.receipts(text="zitny PRODEJNA c42", page_size=1)
    assert found["total"] == 3 and found["sum_h"] == 10700
    assert found["rows"][0]["id"] == "test:3"
    assert found["rows"][0]["matched"][0]["paid_h"] == 2100
    assert found["months"] == [
        {"month": "2026-02", "count": 2, "sum_h": 6500},
        {"month": "2026-01", "count": 1, "sum_h": 4200},
    ]
    assert found["shops"] == [{"shop": "other", "count": 1}, {"shop": "test", "count": 2}]
    assert store.receipts(text="000123", only_warranty=True)["rows"][0]["has_warranty"]
    assert store.receipts(text="chleb", price_to_h=500)["total"] == 0
    assert store.receipts(text="chleb", price_from_h=2000, price_to_h=2100)["total"] == 3
    assert store.receipts(text="caj chleb")["total"] == 0
    assert (
        store.receipts(shops=["test"], price_from_h=4000, date_from=DAY.isoformat())["total"] == 1
    )
    assert store.receipts(date_to="2026-01-31")["total"] == 1
    assert store.receipts(price_to_h=3999)["total"] == 1


def test_warranty_snapshot_photos_and_boundaries(store):
    put(store, receipt())
    staged = store.stage_photo(b"synthetic", "u")
    data = snapshot("Čerpadlo", DAY, receipt_id="test:1", line_name="Zkušební řádek")
    wid = store.save_warranty(data, "u", [staged])["warranty_id"]
    for days in (-1, 30, 31):
        store.save_warranty(snapshot(f"Test {days}", DAY + timedelta(days=days)), "u", [])
    states = store.warranties(today=DAY)
    assert [row["state"] for row in states] == ["ended", "ends_soon", "ends_soon", "active"]
    assert store.warranties(today=DAY, text="CERPADLO", state="ends_soon")[0]["id"] == wid
    store.delete_receipt("test:1")
    row = store.warranties(today=DAY, text="cerpadlo")[0]
    assert row["receipt_id"] is None and row["line_name"] == "Zkušební řádek"
    assert row["photos"] == [staged]
    assert store.read_photo(staged, "other") == b"synthetic"
    store.delete_warranty(wid)
    assert not list(store._photo_dir.glob("*.webp"))
    with pytest.raises(validate.ShoppingError, match="until"):
        snapshot("Test", DAY, bought_on="2026-02-02")


def test_photo_ownership_expiry_and_transaction_rollback(store):
    first = store.stage_photo(b"first", "u")
    second = store.stage_photo(b"second", "other")
    draft = receipt_input.manual_receipt({"at": "2026-01-01", "total_h": 1400})
    with pytest.raises(validate.ShoppingError, match="not_found"):
        store.save_receipt(draft, "u", "request", [first, second])
    assert store.receipts()["total"] == 0
    assert store.read_staged_photos("u", [first]) == [b"first"]
    with pytest.raises(validate.ShoppingError, match="not_found"):
        store.read_photo(second, "u")
    store.conn.execute("UPDATE receipt_photos SET created_at=0 WHERE id=?", (second,))
    with pytest.raises(validate.ShoppingError, match="not_found"):
        store.read_staged_photos("other", [second])
    store.stage_photo(b"third", "u")
    assert store.conn.execute("SELECT count(*) FROM receipt_photos").fetchone()[0] == 2
    store.save_receipt(draft, "u", "request", [first])
    store.delete_receipt(draft["id"], manual_only=True)
    assert len(list(store._photo_dir.glob("*.webp"))) == 1


def test_search_at_scale(store, capsys):
    items = [
        {"name": f"Ukázkový výrobek {i}", "code": f"Č{i}", "qty": 1, "unit": "ks", "total": 1}
        for i in range(10)
    ]
    for offset in range(0, 5000, 200):
        put(store, *(receipt(f"test:{i}", items=items) for i in range(offset, offset + 200)))
    # Place the matching line last, so every receipt examines ten lines.
    start = perf_counter()
    found = store.receipts(text="ukazkovy prodejna c9", price_from_h=1, page_size=100)
    elapsed = (perf_counter() - start) * 1000
    assert found["total"] == 5000 and len(found["rows"]) == 100
    with capsys.disabled():
        print(f"Receipt search (5000 receipts / 50000 lines): {elapsed:.1f} ms")
    assert elapsed < 300
