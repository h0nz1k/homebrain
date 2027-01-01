"""Nákupy (#302): allergen import, schema v4, gluten safety, soy_free and list edits.

Synthetic data only. The todo list is a local mock.
"""

import sqlite3
from datetime import timedelta

import pytest
from homeassistant.helpers.entity_platform import DATA_ENTITY_PLATFORM
from homeassistant.util import dt as dt_util
from test_shopping_tips import TODAY, _call, _import, _offer, _offers, setup, store, todo

from custom_components.homebrain.shopping import allergens, validate
from custom_components.homebrain.shopping import store as store_mod
from custom_components.homebrain.shopping.validate import ShoppingError

# Re-export fixtures used by the WS tests.
__all__ = ["setup", "store", "todo"]


def test_import_allergens_null_missing_and_stated_empty():
    missing = validate.import_payload({"offers": _offers([_offer()])})
    assert missing["offers"]["items"][0]["allergens"] is None
    null = validate.import_payload({"offers": _offers([_offer(allergens=None)])})
    assert null["offers"]["items"][0]["allergens"] is None
    empty = validate.import_payload(
        {"offers": _offers([_offer(allergens={"contains": [], "may": []})])}
    )
    assert empty["offers"]["items"][0]["allergens"] == {"contains": [], "may": []}


def test_code_in_both_lists_stays_only_in_contains():
    data = validate.import_payload(
        {
            "offers": _offers(
                [_offer(allergens={"contains": ["soy", "milk"], "may": ["soy", "egg"]})]
            )
        }
    )
    assert data["offers"]["items"][0]["allergens"] == {
        "contains": ["milk", "soy"],
        "may": ["egg"],
    }


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"contains": ["soy"], "may": ["soy", "soy"]}, "offers.items.0.allergens.may.1"),
        ({"contains": ["vegan"], "may": []}, "offers.items.0.allergens.contains.0"),
        (
            {
                "contains": [
                    "gluten",
                    "milk",
                    "soy",
                    "egg",
                    "mustard",
                    "sulphites",
                    "nuts",
                    "celery",
                    "fish",
                    "sesame",
                    "peanut",
                    "crustaceans",
                    "molluscs",
                    "lupin",
                    "other",
                    "gluten",
                ],
                "may": [],
            },
            "offers.items.0.allergens.contains",
        ),
        ({"contains": "soy", "may": []}, "offers.items.0.allergens.contains"),
        ("soy", "offers.items.0.allergens"),
        ({"contains": [], "may": [], "note": "x"}, "offers.items.0.allergens"),
    ],
)
def test_import_rejects_bad_allergens(payload, field):
    with pytest.raises(ShoppingError) as err:
        validate.import_payload({"offers": _offers([_offer(allergens=payload)])})
    assert err.value.field == field


def test_schema_v4_null_differs_from_stated_empty_and_downgrades(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    assert store_mod.migrate(conn, 3) == 3
    conn.execute(
        "INSERT INTO offers(source, shop, name, name_fold, price_h, kind, diet)"
        " VALUES ('kupi', 'albert', 'Máslo', 'maslo', 1990, 'promo', '')"
    )
    assert "allergens" not in {r[1] for r in conn.execute("PRAGMA table_info(offers)")}
    assert store_mod.migrate(conn, 4) == 4
    assert conn.execute("SELECT allergens FROM offers").fetchone()[0] is None
    conn.execute(
        "UPDATE offers SET allergens = ?",
        (allergens.encode({"contains": [], "may": []}),),
    )
    stored = conn.execute("SELECT allergens FROM offers").fetchone()[0]
    assert stored is not None and allergens.decode(stored) == {"contains": [], "may": []}
    assert store_mod.downgrade(conn, 3) == 3
    assert "allergens" not in {r[1] for r in conn.execute("PRAGMA table_info(offers)")}
    assert conn.execute("SELECT COUNT(*) FROM offers").fetchone()[0] == 1
    assert store_mod.migrate(conn, 4) == 4
    assert conn.execute("SELECT allergens FROM offers").fetchone()[0] is None
    conn.close()


def test_offers_return_allergens_and_null_is_not_soy_free(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Máslo", allergens=None),
                _offer("Chléb", price=19.9, allergens={"contains": ["gluten"], "may": []}),
                _offer("Rýže", price=29.9, allergens={"contains": [], "may": []}),
                _offer("Tofu", price=39.9, allergens={"contains": ["soy"], "may": []}),
                _offer("Omáčka", price=49.9, allergens={"contains": [], "may": ["soy"]}),
            ]
        ),
    )
    rows = {r["name"]: r for r in store.offers(None, TODAY, view="all", sort="name")["rows"]}
    assert rows["Máslo"]["allergens"] is None
    assert rows["Rýže"]["allergens"] == {"contains": [], "may": []}
    soy = store.offers(None, TODAY, view="soy_free", sort="name")
    assert [r["name"] for r in soy["rows"]] == ["Chléb", "Rýže"]
    assert soy["counts"]["views"]["soy_free"] == 2


def test_gluten_in_allergens_drops_gluten_free_milk_keeps_lactose_free(store):
    _import(
        store,
        offers=_offers(
            [
                _offer(
                    "Chléb bez lepku",
                    allergens={"contains": ["gluten"], "may": []},
                ),
                _offer(
                    "Pečivo bez lepku",
                    price=19.9,
                    allergens={"contains": [], "may": ["gluten"]},
                ),
                _offer(
                    "Mléko bez laktózy",
                    price=21.9,
                    allergens={"contains": ["milk"], "may": []},
                ),
                _offer("K-Free nápoj", price=24.9, allergens={"contains": ["gluten"], "may": []}),
            ]
        ),
    )
    rows = {r["name"]: r for r in store.offers(None, TODAY, view="all")["rows"]}
    assert rows["Chléb bez lepku"]["diet"] == []
    assert rows["Chléb bez lepku"]["diet_note"] is None
    assert rows["Pečivo bez lepku"]["diet"] == []
    assert rows["Mléko bez laktózy"]["diet"] == ["lactose_free"]
    assert rows["K-Free nápoj"]["diet_note"] is None
    gluten = store.offers(None, TODAY, view="gluten_free")
    assert gluten["rows"] == []


def test_dedupe_unions_allergens_and_keeps_null_only_when_all_null(store):
    same = dict(price=22.9, start=TODAY, end=TODAY + timedelta(days=6), detail="250 g")
    _import(
        store,
        offers=_offers(
            [_offer("Máslo", **same, allergens={"contains": ["milk"], "may": []})],
            source="letaky-albert",
        ),
    )
    _import(
        store,
        offers=_offers(
            [_offer("Máslo", **same, allergens={"contains": [], "may": ["soy"]})],
            source="letaky-kupi",
        ),
    )
    rows = store.offers(None, TODAY, view="all")["rows"]
    assert len(rows) == 1
    assert rows[0]["allergens"] == {"contains": ["milk"], "may": ["soy"]}

    store2_offers = [
        _offer("Sýr", **same, allergens=None),
    ]
    _import(store, offers=_offers(store2_offers, source="letaky-albert"))
    _import(
        store,
        offers=_offers([_offer("Sýr", **same, allergens=None)], source="letaky-kupi"),
    )
    cheese = [r for r in store.offers(None, TODAY, view="all")["rows"] if r["name"] == "Sýr"]
    assert cheese[0]["allergens"] is None


def test_dedupe_does_not_copy_allergens_onto_a_different_product(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Máslo", price=22.9, allergens={"contains": ["milk"], "may": []}),
                _offer("Máslo", price=29.9, allergens={"contains": ["soy"], "may": []}),
            ]
        ),
    )
    rows = store.offers(None, TODAY, view="all", sort="price")["rows"]
    assert [r["allergens"]["contains"] for r in rows] == [["milk"], ["soy"]]


async def test_list_update_remove_clear_done_and_completed_in_offers(
    hass, setup, todo, hass_ws_client
):
    client = await hass_ws_client(hass)
    added = await _call(client, type="homebrain/shopping/list/add", summary="Máslo")
    uid = added["result"]["uid"]
    missing = await _call(client, type="homebrain/shopping/list/update", uid="nope", done=True)
    assert missing["error"]["code"] == "not_found"
    empty = await _call(client, type="homebrain/shopping/list/update", uid=uid)
    assert not empty["success"]
    ticked = await _call(client, type="homebrain/shopping/list/update", uid=uid, done=True)
    assert ticked["success"]
    renamed = await _call(
        client, type="homebrain/shopping/list/update", uid=uid, summary="Máslo 250 g"
    )
    assert renamed["success"]
    offers = await _call(client, type="homebrain/shopping/offers", view="all")
    items = {i["uid"]: i for i in offers["result"]["list"]["items"]}
    assert items[uid]["done"] is True and items[uid]["summary"] == "Máslo 250 g"
    assert items["u1"]["done"] is False
    # Completed items do not count as „už na seznamu“.
    day = dt_util.now().date()
    offer = {**_offer("Máslo 250 g", start=day, end=day + timedelta(days=3)), "detail": None}
    assert (await _call(client, type="homebrain/shopping/import", offers=_offers([offer])))[
        "success"
    ]
    listed = await _call(client, type="homebrain/shopping/offers", view="all")
    row = next(r for r in listed["result"]["rows"] if r["name"] == "Máslo 250 g")
    assert row["on_list"] is False

    gone = await _call(client, type="homebrain/shopping/list/remove", uid="missing")
    assert gone["error"]["code"] == "not_found"
    cleared = await _call(client, type="homebrain/shopping/list/clear_done")
    assert cleared["success"] and cleared["result"]["removed"] == 1
    left = (await _call(client, type="homebrain/shopping/offers"))["result"]["list"]["items"]
    assert [i["uid"] for i in left] == ["u1"]


async def test_child_kiosk_unmapped_cannot_edit_the_list(
    hass, setup, todo, hass_ws_client, hass_admin_user, hass_read_only_user
):
    hass_admin_user.groups = []
    for role in ("child", "kiosk"):
        options = {**setup.options, "roles": {hass_admin_user.id: role}}
        hass.config_entries.async_update_entry(setup, options=options)
        client = await hass_ws_client(hass)
        for command, payload in (
            ("list/update", {"uid": "u1", "done": True}),
            ("list/remove", {"uid": "u1"}),
            ("list/clear_done", {}),
            ("list/move", {"uid": "u1"}),
        ):
            reply = await _call(client, type=f"homebrain/shopping/{command}", **payload)
            assert reply["error"]["code"] == "unauthorized"
    options = {**setup.options, "roles": {}}
    hass.config_entries.async_update_entry(setup, options=options)
    client = await hass_ws_client(hass)
    reply = await _call(client, type="homebrain/shopping/list/remove", uid="u1")
    assert reply["error"]["code"] == "unauthorized"


async def test_list_move_reorders_open_items_and_keeps_completed(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    todo["items"] = [
        {"uid": "a", "summary": "Jablka", "status": "needs_action"},
        {"uid": "b", "summary": "Banány", "status": "completed"},
        {"uid": "c", "summary": "Cibule", "status": "needs_action"},
        {"uid": "d", "summary": "Cukr", "status": "needs_action"},
    ]
    offers = await _call(client, type="homebrain/shopping/offers")
    assert offers["result"]["list"]["can_move"] is True
    same = await _call(client, type="homebrain/shopping/list/move", uid="a", previous_uid="a")
    assert same["error"]["code"] == "invalid_format"
    missing = await _call(client, type="homebrain/shopping/list/move", uid="nope")
    assert missing["error"]["code"] == "not_found"
    done = await _call(client, type="homebrain/shopping/list/move", uid="b")
    assert done["error"]["code"] == "not_found"
    after_done = await _call(client, type="homebrain/shopping/list/move", uid="c", previous_uid="b")
    assert after_done["error"]["code"] == "not_found"
    moved = await _call(client, type="homebrain/shopping/list/move", uid="d", previous_uid="a")
    assert moved["success"]
    # shopping_list inserts D immediately after A, so the completed B slides after D.
    assert [item["uid"] for item in todo["items"]] == ["a", "d", "b", "c"]
    first = await _call(client, type="homebrain/shopping/list/move", uid="c")
    assert first["success"]
    assert [item["uid"] for item in todo["items"]] == ["c", "a", "d", "b"]
    uids = [item["uid"] for item in todo["items"]]
    assert len(uids) == len(set(uids)) == 4


async def test_list_move_not_supported_without_the_feature(hass, setup, todo, hass_ws_client):
    todo["entity"].supported_features = 0
    client = await hass_ws_client(hass)
    offers = await _call(client, type="homebrain/shopping/offers")
    assert offers["result"]["list"]["can_move"] is False
    reply = await _call(client, type="homebrain/shopping/list/move", uid="u1")
    assert reply["error"]["code"] == "not_supported"


async def test_list_move_not_supported_without_the_entity(hass, setup, todo, hass_ws_client):
    """Missing platform entity is the same as a missing todo component: no move."""
    hass.data.get(DATA_ENTITY_PLATFORM, {}).pop("shopping_list", None)
    client = await hass_ws_client(hass)
    offers = await _call(client, type="homebrain/shopping/offers")
    assert offers["result"]["list"]["can_move"] is False
    reply = await _call(client, type="homebrain/shopping/list/move", uid="u1")
    assert reply["error"]["code"] == "not_supported"


async def test_two_moves_never_lose_or_duplicate_an_item(hass, setup, todo, hass_ws_client):
    import asyncio

    one = await hass_ws_client(hass)
    two = await hass_ws_client(hass)
    todo["items"] = [
        {"uid": "a", "summary": "A", "status": "needs_action"},
        {"uid": "b", "summary": "B", "status": "needs_action"},
        {"uid": "c", "summary": "C", "status": "needs_action"},
    ]
    first, second = await asyncio.gather(
        _call(one, type="homebrain/shopping/list/move", uid="c", previous_uid="a"),
        _call(two, type="homebrain/shopping/list/move", uid="a"),
    )
    assert first["success"] and second["success"]
    uids = [item["uid"] for item in todo["items"]]
    assert sorted(uids) == ["a", "b", "c"]
    assert len(uids) == 3
