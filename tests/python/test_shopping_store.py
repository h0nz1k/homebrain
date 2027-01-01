"""Nákupy (#288): SQLite store – import contract, migrations, products, overview, speed.

Synthetic receipts and offers only (invented product and town names, chain ids as shops).
"""

import sqlite3
import time
from datetime import date, timedelta
from unittest.mock import patch

import pytest

from custom_components.homebrain.shopping import store as store_mod
from custom_components.homebrain.shopping import validate
from custom_components.homebrain.shopping.store import ShoppingStore
from custom_components.homebrain.shopping.validate import ShoppingError

TODAY = date(2026, 3, 10)


def _receipt(rid="lidl:1", day=TODAY, shop="lidl", items=None, **extra):
    return {
        "id": rid,
        "shop": shop,
        "store": "Testov, Dlouhá 1",
        "at": f"{day.isoformat()}T08:00:00",
        "total": 35.0,
        "currency": "CZK",
        "unexplained": 0.0,
        "items": items
        or [
            {
                "name": "Rohlík test",
                "code": "1",
                "qty": 10,
                "unit": "ks",
                "unit_price": 2.9,
                "total": 29.0,
                "discount": 4.0,
            }
        ],
        **extra,
    }


def _offer(name="Máslo test", shop="albert", price=22.9, start=TODAY, end=None, **extra):
    return {
        "shop": shop,
        "name": name,
        "detail": "250 g",
        "price": price,
        "valid_from": start.isoformat() if start else None,
        "valid_to": (end or TODAY + timedelta(days=6)).isoformat(),
        "needs_card": False,
        "max_qty": None,
        "kind": "promo",
        "url": None,
        **extra,
    }


def _offers(items, source="kupi"):
    return {"source": source, "fetched_at": "2026-03-10T07:00:00+01:00", "items": items}


@pytest.fixture
def store(tmp_path):
    db = ShoppingStore(tmp_path / "homebrain" / "shopping.db").open()
    yield db
    db.close()


def _import(store, **payload):
    return store.import_data(validate.import_payload(payload))


# --- migrations -----------------------------------------------------------------------------


def test_migration_up_and_down(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    assert store_mod.migrate(conn) == store_mod.CURRENT_SCHEMA_VERSION
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"receipts", "lines", "products", "product_keys", "offers", "decisions"} <= tables
    assert store_mod.migrate(conn) == store_mod.CURRENT_SCHEMA_VERSION  # idempotent
    assert store_mod.downgrade(conn, 0) == 0
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert tables <= {"sqlite_sequence"}
    assert store_mod.migrate(conn) == store_mod.CURRENT_SCHEMA_VERSION  # and up again
    conn.close()


def test_schema_too_new_is_refused(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    store_mod.migrate(conn)
    conn.execute(
        "INSERT INTO schema_migrations VALUES (?, 'x')", (store_mod.CURRENT_SCHEMA_VERSION + 2,)
    )
    with pytest.raises(ShoppingError):
        store_mod.migrate(conn)
    conn.close()


def test_open_closes_the_connection_when_migrate_fails(tmp_path):
    opened = []

    def broken(conn):
        opened.append(conn)
        conn.execute("BEGIN")
        conn.execute("CREATE TABLE half_done(x)")
        raise sqlite3.OperationalError("boom")

    db = ShoppingStore(tmp_path / "homebrain" / "shopping.db")
    with patch.object(store_mod, "migrate", broken), pytest.raises(sqlite3.OperationalError):
        db.open()
    assert not db.is_open
    with pytest.raises(sqlite3.ProgrammingError):
        opened[0].execute("SELECT 1")
    # The half-applied transaction was rolled back; a normal open works.
    fresh = ShoppingStore(tmp_path / "homebrain" / "shopping.db").open()
    tables = {r[0] for r in fresh.conn.execute("SELECT name FROM sqlite_master")}
    assert "half_done" not in tables
    fresh.close()


# --- import contract ------------------------------------------------------------------------


def test_import_counts_and_idempotent(store):
    assert _import(store, receipts=[_receipt()]) == {
        "added": 1,
        "updated": 0,
        "unchanged": 0,
        "offers": 0,
        "offers_kept": False,
    }
    assert _import(store, receipts=[_receipt()])["unchanged"] == 1
    assert store.meta()["counts"]["lines"] == 1
    line = store.history()["receipts"][0]["items"][0]
    assert line["paid_h"] == 250  # (29 - 4) / 10


def test_corrected_receipt_replaces_lines_and_keeps_matching(store):
    _import(store, receipts=[_receipt()])
    pid = store.history()["receipts"][0]["items"][0]["product_id"]
    store.decide("rohliky", f"p:{pid}", "confirmed")
    store.set_product(pid, own_name="Rohlík")
    fixed = _receipt(
        items=[
            {"name": "Rohlík test", "code": "1", "qty": 12, "unit": "ks", "total": 34.8},
            {"name": "Máslo test 250 g", "code": "7", "qty": 1, "unit": "ks", "total": 22.9},
        ]
    )
    assert _import(store, receipts=[fixed])["updated"] == 1
    items = store.history()["receipts"][0]["items"]
    assert [i["qty"] for i in items] == [12, 1]
    assert items[0]["product_id"] == pid
    view = store.overview([{"uid": "u1", "summary": "rohlíky"}], TODAY)
    assert view["list"]["items"][0]["products"][0] == {
        "id": pid,
        "name": "Rohlík",
        "match": "confirmed",
    }


def test_at_without_offset_is_prague_and_unexplained_is_kept(store):
    _import(
        store,
        receipts=[_receipt(at="2026-07-01T00:30:00", unexplained=-5.0)],
    )
    receipt = store.history()["receipts"][0]
    assert receipt["at"] == "2026-06-30T22:30:00Z" and receipt["day"] == "2026-07-01"
    assert receipt["unexplained_h"] == -500
    assert all(i["paid_h"] != -500 for i in receipt["items"])  # never spread over items


def test_offers_replaced_per_source_and_kept_on_empty(store):
    _import(store, offers=_offers([_offer(), _offer("Jogurt test")]))
    _import(store, offers=_offers([_offer("Sýr test", shop="penny")], source="letaky"))
    assert store.meta()["counts"]["offers"] == 3
    assert _import(store, offers=_offers([_offer("Chléb test")]))["offers"] == 1
    assert store.meta()["counts"]["offers"] == 2  # kupi replaced, letaky untouched
    kept = _import(store, offers=_offers([]))
    assert kept["offers_kept"] is True and store.meta()["counts"]["offers"] == 2
    _import(store, offers=_offers([]), replace_empty=True)
    assert store.meta()["counts"]["offers"] == 1
    assert store.meta()["imports"]["offers"]["kupi"]["count"] == 0


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"receipts": [_receipt(shop="Lidl!")]}, "receipts.0.shop"),
        ({"receipts": [_receipt(at="včera")]}, "receipts.0.at"),
        ({"receipts": [_receipt(currency="EUR")]}, "receipts.0.currency"),
        ({"receipts": [_receipt(items=[{"name": "X test", "qty": 0, "unit": "ks"}])]}, None),
        ({"receipts": [_receipt(), _receipt()]}, "receipts.id"),
        ({"receipts": [_receipt()] * 201}, "receipts"),
        ({"offers": _offers([_offer(kind="akce")])}, "offers.items.0.kind"),
        ({"offers": _offers([_offer(price=-1)])}, "offers.items.0.price"),
        ({"offers": _offers([_offer(url="ftp://x")])}, "offers.items.0.url"),
        ({"offers": _offers([_offer()] * 2001)}, "offers.items"),
        ({}, "receipts"),
    ],
)
def test_invalid_import_names_the_field(payload, field):
    with pytest.raises(ShoppingError) as err:
        validate.import_payload(payload)
    assert err.value.field == (field or "receipts.0.items.0.qty")


def test_free_text_unit_is_kept_as_unknown(store):
    items = [{"name": "Pytel test", "qty": 1, "unit": "Balík", "total": 10}]
    _import(store, receipts=[_receipt(items=items)])
    assert store.history()["receipts"][0]["items"][0]["unit"] == "Balík"
    with pytest.raises(ShoppingError) as err:
        validate.import_payload({"receipts": [_receipt(items=[{**items[0], "unit": "x" * 13}])]})
    assert err.value.field == "receipts.0.items.0.unit"


def test_broken_import_leaves_data_intact(store):
    _import(store, receipts=[_receipt()], offers=_offers([_offer()]))
    before = (store.history(), store.meta()["counts"])
    data = validate.import_payload(
        {"receipts": [_receipt("lidl:2"), _receipt()], "offers": _offers([_offer("Sýr test")])}
    )
    with (
        patch.object(ShoppingStore, "_put_offers", side_effect=RuntimeError("disk")),
        pytest.raises(RuntimeError),
    ):
        store.import_data(data)
    assert (store.history(), store.meta()["counts"]) == before


def test_returns_are_never_a_price(store):
    items = [
        {"name": "Rohlík test", "code": "1", "qty": 10, "unit": "ks", "total": 29.0},
        {"name": "Rohlík test", "code": "1", "qty": -2, "unit": "ks", "total": -5.8},
    ]
    _import(store, receipts=[_receipt(items=items)])
    lines = store.history()["receipts"][0]["items"]
    assert lines[1]["returned"] is True and lines[1]["paid_h"] is None
    product = store.product(lines[0]["product_id"])
    assert sorted((h["returned"], h["paid_h"]) for h in product["history"]) == [
        (False, 290),
        (True, None),
    ]


def test_delete_receipt(store):
    _import(store, receipts=[_receipt()])
    assert store.delete_receipt("lidl:1") == {"deleted": True}
    assert store.meta()["counts"]["receipts"] == 0
    with pytest.raises(ShoppingError):
        store.delete_receipt("lidl:1")


# --- products and decisions -----------------------------------------------------------------


def test_same_code_same_shop_is_one_product_other_shop_is_not(store):
    a = _receipt("lidl:1", items=[{"name": "ROHL.TEST", "code": "1", "qty": 1, "unit": "ks"}])
    b = _receipt("lidl:2", items=[{"name": "Rohlík test", "code": "1", "qty": 1, "unit": "ks"}])
    c = _receipt(
        "penny:1",
        shop="penny",
        items=[{"name": "Rohlík test", "code": "1", "qty": 1, "unit": "ks"}],
    )
    _import(store, receipts=[a, b, c])
    pids = {r["id"]: r["items"][0]["product_id"] for r in store.history(page_size=10)["receipts"]}
    assert pids["lidl:1"] == pids["lidl:2"] != pids["penny:1"]


def test_merge_reject_rename_and_size_survive_reimport(store):
    lidl = _receipt(items=[{"name": "MASLO TST", "code": "5", "qty": 1, "unit": "ks", "total": 50}])
    penny = _receipt(
        "penny:1",
        shop="penny",
        items=[{"name": "Máslo test", "code": "9", "qty": 1, "unit": "ks", "total": 45}],
    )
    _import(store, receipts=[lidl, penny])
    pids = {r["shop"]: r["items"][0]["product_id"] for r in store.history()["receipts"]}
    merged = store.merge(pids["lidl"], pids["penny"])
    assert merged["shops"] == ["lidl", "penny"]
    store.set_product(pids["penny"], size_text="250 g")
    # Re-import with a corrected total: the line still lands in the merged product.
    lidl["items"][0]["total"] = 48
    _import(store, receipts=[lidl])
    product = store.product(pids["lidl"])
    assert product["id"] == pids["penny"]
    assert product["history"][0]["unit_price"] == {"value_h": 19200, "per": "kg", "reason": None}
    store.decide("maslo", f"p:{pids['penny']}", "rejected")
    view = store.overview([{"uid": "u1", "summary": "máslo"}], TODAY)
    assert view["list"]["items"][0]["products"] == []


# --- overview -------------------------------------------------------------------------------


def _history(store):
    receipts = []
    for n, ago in enumerate((29, 22, 15, 8)):
        day = TODAY - timedelta(days=ago)
        items = [
            {"name": "KUR.PRS.RIZKY", "code": "11", "qty": 0.5, "unit": "kg", "total": 100.0},
            {"name": "Mléko test 1 l", "code": "12", "qty": 2, "unit": "ks", "total": 40.0},
        ]
        receipts.append(_receipt(f"lidl:{n}", day=day, items=items))
    old = TODAY - timedelta(days=45)
    receipts.append(
        _receipt(
            "penny:1",
            day=old,
            shop="penny",
            items=[{"name": "Mléko test 1 l", "code": "3", "qty": 1, "unit": "ks", "total": 18}],
        )
    )
    _import(store, receipts=receipts)


def test_overview_prices_frequent_and_totals(store):
    _history(store)
    _import(
        store,
        offers=_offers(
            [
                _offer("Mléko test", shop="albert", price=15.9, detail="1 l"),
                _offer(
                    "Mléko test",
                    shop="kaufland",
                    price=14.9,
                    detail="1 l",
                    start=TODAY + timedelta(days=2),
                ),
                _offer(
                    "Mléko test",
                    shop="penny",
                    price=1.0,
                    start=TODAY - timedelta(days=9),
                    end=TODAY - timedelta(days=1),
                ),
            ]
        ),
    )
    items = [{"uid": "u1", "summary": "2x mléko test"}, {"uid": "u2", "summary": "Čaj test"}]
    view = store.overview(items, TODAY)
    milk = view["list"]["items"][0]
    assert milk["qty"] == 2
    assert milk["last_paid"]["shop"] == "lidl" and milk["last_paid"]["paid_h"] == 2000
    assert milk["last_paid"]["unit_price"] == {"value_h": 2000, "per": "l", "reason": None}
    assert [(o["shop"], o["from"]) for o in milk["offers"]] == [
        ("albert", False),
        ("kaufland", True),
    ]
    totals = {row["shop"]: row for row in view["totals"]["shops"]}
    assert totals["albert"]["sum_h"] == 3180 and totals["albert"]["missing_items"] == ["u2"]
    assert totals["penny"]["old_items"] == ["u1"]  # 45 days old, expired offer ignored
    assert "kaufland" not in totals  # offer starts later, no receipt there
    # Chicken bought on 4 days; milk is on the list, so it is left out.
    assert [s["name"] for s in view["frequent"]] == ["Kuřecí maso"]
    assert view["frequent"][0]["times"] == 4
    assert "suggestions" not in view
    assert view["list"]["available"] is True
    assert view["counts"]["receipts"] == 5


def test_overview_counts_a_package_size_as_one_package(store):
    """A usual chip added with "+" carries the receipt name including ``10 ks``."""
    eggs = {"name": "Vejce test M 10 ks", "code": "21", "qty": 1, "unit": "ks", "total": 59.9}
    kg = {"name": "Šunka test", "code": "22", "qty": 0.25, "unit": "kg", "total": 50.0}
    _import(store, receipts=[_receipt(items=[eggs, kg]), *_milk_receipts()])
    items = [
        {"uid": "e1", "summary": "Vejce test M 10 ks"},
        {"uid": "e2", "summary": "2x Vejce test M 10 ks"},
        {"uid": "m1", "summary": "mléko test 2 l"},
        {"uid": "s1", "summary": "šunka test 0,5 kg"},
    ]
    view = store.overview(items, TODAY)
    assert [i["qty"] for i in view["list"]["items"]] == [1, 2, 2, 0.5]
    assert [i["subject"] for i in view["list"]["items"]][:2] == [
        "vejce test m",
        "vejce test m 10 ks",
    ]
    # 5990 + 2 * 5990 + 2 * 2000 + 0.5 * 20000
    assert view["totals"]["shops"][0]["sum_h"] == 5990 * 3 + 4000 + 10000


def _milk_receipts():
    item = {"name": "Mléko test 1 l", "code": "12", "qty": 2, "unit": "ks", "total": 40.0}
    return [_receipt("lidl:m", day=TODAY - timedelta(days=1), items=[item])]


def test_overview_without_list(store):
    _history(store)
    view = store.overview(None, TODAY)
    assert view["list"] == {"available": False, "items": []}
    assert {s["name"] for s in view["frequent"]} == {"Kuřecí maso", "Mléko"}


def test_history_filters_and_paging(store):
    _history(store)
    assert store.history(shop="penny")["total"] == 1
    assert store.history(text="rizky")["total"] == 4
    assert store.history(text="ŘÍZKY")["total"] == 4
    assert store.history(text="100%")["total"] == 0
    month = (TODAY - timedelta(days=8)).strftime("%Y-%m")
    assert store.history(month=month)["total"] >= 1
    page = store.history(page=1, page_size=2)
    assert page["total"] == 5 and len(page["receipts"]) == 2


# --- speed (rule 7) -------------------------------------------------------------------------


def test_overview_is_fast_on_a_big_history(store):
    """3000 receipts / 40000 lines; target < 200 ms, generous limit for a loaded host."""
    words = ["Mléko", "Chléb", "Sýr", "Jogurt", "Máslo", "Rýže", "Těstoviny", "Káva", "Čaj"]
    # Invented brand words from syllables, so names do not all share one token.
    brands = [
        a + b + c
        for a in ("ka", "lo", "mi", "ru")
        for b in ("de", "fo", "ni")
        for c in ("x", "s", "t", "r", "m")
    ]
    names = [f"{w} {brand}" for w in words for brand in brands]
    shops = ["lidl", "kaufland", "penny", "albert"]
    start = TODAY - timedelta(days=900)
    batch = []
    for n in range(3000):
        items = [
            {
                "name": names[(n * 7 + k * 13) % len(names)],
                "code": str((n * 7 + k * 13) % len(names)),
                "qty": 1 + k % 3,
                "unit": "ks",
                "total": 10.0 + k,
            }
            for k in range(13 + n % 2)
        ]
        batch.append(
            _receipt(
                f"x:{n}",
                day=start + timedelta(days=n * 900 // 3000),
                shop=shops[n % 4],
                items=items,
            )
        )
        if len(batch) == 200:
            _import(store, receipts=batch)
            batch = []
    offers = [
        _offer(names[i % len(names)], shop=shops[i % 4], price=9.9 + i % 7) for i in range(1500)
    ]
    _import(store, offers=_offers(offers))
    assert store.meta()["counts"]["lines"] >= 40000
    items = [{"uid": f"u{i}", "summary": f"{words[i % 9]} {brands[i]}"} for i in range(30)]
    began = time.perf_counter()
    view = store.overview(items, TODAY)
    took = time.perf_counter() - began
    assert len(view["list"]["items"]) == 30
    print(f"overview: {took * 1000:.0f} ms")
    assert took < 3.0, took


def test_decide_and_merge_resolve_products_under_the_lock(store):
    a = _receipt("lidl:1", items=[{"name": "Máslo test", "code": "1", "qty": 1, "unit": "ks"}])
    b = _receipt("lidl:2", items=[{"name": "Sýr test", "code": "2", "qty": 1, "unit": "ks"}])
    _import(store, receipts=[a, b])
    ids = sorted(r["items"][0]["product_id"] for r in store.history(page_size=10)["receipts"])
    original = ShoppingStore._product_row
    held = []

    def watched(self, product_id):
        held.append(self._lock._is_owned())
        return original(self, product_id)

    with patch.object(ShoppingStore, "_product_row", watched):
        store.decide("mléko", f"p:{ids[0]}", "confirmed")
        store.merge(ids[0], ids[1])
    assert held and all(held)
