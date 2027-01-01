"""Nákupy WS API (#288): roles, import contract, overview with / without the todo list.

Synthetic data only; the todo list and the recipe store are local mocks, no network.
"""

import asyncio
import logging
from datetime import timedelta
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry
from test_kiosk_panel import RECEIPT_PAYLOADS

import custom_components.homebrain.recipes.websocket as rws
import custom_components.homebrain.shopping.ws as sws
from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.roles import role_ws_commands

TODO = "todo.test_list"
READ = ("overview", "history", "product", "recipe")
PAYLOADS = {
    "homebrain/shopping/import": {"receipts": []},
    "homebrain/shopping/overview": {},
    "homebrain/shopping/history": {},
    "homebrain/shopping/product": {"product_id": 1},
    "homebrain/shopping/recipe": {"recipe_id": "0" * 32, "servings": 2},
    "homebrain/shopping/match": {"action": "rename", "product_id": 1, "name": "Test"},
    "homebrain/shopping/receipt/delete": {"receipt_id": "lidl:0"},
}
PAYLOADS.update(
    {f"homebrain/shopping/{name}": payload for name, payload in RECEIPT_PAYLOADS.items()}
)
ADULT = {f"homebrain/shopping/{c}" for c in (*READ, "match", *RECEIPT_PAYLOADS)}
EXPECTED = {
    "admin": set(PAYLOADS),
    "adult": ADULT,
    "child": set(),
    "kiosk": set(),
    "custom": set(),
    "unmapped": set(),
    "guest": set(),
}


def _today():
    return dt_util.now().date()


def _receipt(rid, days_ago, name="Mléko test 1 l", total=20.0, code="12"):
    day = _today() - timedelta(days=days_ago)
    return {
        "id": rid,
        "shop": "lidl",
        "store": "Testov, Dlouhá 1",
        "at": f"{day.isoformat()}T08:00:00",
        "total": total,
        "currency": "CZK",
        "unexplained": 0.0,
        "items": [{"name": name, "code": code, "qty": 1, "unit": "ks", "total": total}],
    }


@pytest.fixture
def todo(hass: HomeAssistant):
    """A synthetic todo list; ``state["fail"]`` makes ``get_items`` fail."""
    state = {"fail": False, "items": [{"uid": "u1", "summary": "2x mléko test"}]}

    async def get_items(call: ServiceCall):
        if state["fail"]:
            raise HomeAssistantError("todo unavailable")
        return {
            TODO: {
                "items": [
                    *({**i, "status": "needs_action"} for i in state["items"]),
                    {"uid": "u9", "summary": "Hotovo test", "status": "completed"},
                ]
            }
        }

    hass.services.async_register(
        "todo", "get_items", get_items, supports_response=SupportsResponse.ONLY
    )
    hass.states.async_set(TODO, "1", {"friendly_name": "Seznam test"})
    return state


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path, hass_admin_user):
    entry = MockConfigEntry(
        domain=DOMAIN, data={}, options={"bindings": {"family": {"family_todo_shared": TODO}}}
    )
    entry.add_to_hass(hass)
    with (
        patch.object(sws, "shopping_db_path", return_value=tmp_path / "hb" / "shopping.db"),
        patch.object(rws, "recipes_db_path", return_value=tmp_path / "hb" / "recipes.db"),
    ):
        assert await async_setup_component(hass, DOMAIN, {})
        await hass.async_block_till_done()
        yield entry
        await sws.async_close_store(hass)
        await rws.async_close_store(hass)


async def _call(client, **msg):
    await client.send_json_auto_id(msg)
    reply = await client.receive_json()
    while reply["type"] == "event":
        reply = await client.receive_json()
    return reply


def _as(hass, entry, user, role, module_access=None):
    if role == "admin":
        return
    user.groups = []
    options = {**entry.options, "roles": {} if role == "unmapped" else {user.id: role}}
    if module_access:
        options["module_access"] = {user.id: module_access}
    hass.config_entries.async_update_entry(entry, options=options)


@pytest.mark.parametrize("role", sorted(EXPECTED))
async def test_every_command_for_every_role(
    hass, setup, todo, hass_ws_client, hass_admin_user, role
):
    _as(hass, setup, hass_admin_user, role)
    client = await hass_ws_client(hass)
    for command, payload in PAYLOADS.items():
        reply = await _call(client, type=command, **payload)
        code = None if reply["success"] else reply["error"]["code"]
        assert (code != "unauthorized") == (command in EXPECTED[role]), (role, command, code)
        if command.removeprefix("homebrain/shopping/") in RECEIPT_PAYLOADS:
            assert code not in {"unknown_command", "unknown_error", "invalid_format"}, reply


@pytest.mark.parametrize(
    ("role", "overrides"),
    [("child", {"family": "full"}), ("kiosk", {"family": "full"}), ("custom", {"family": "full"})],
)
def test_overrides_never_open_purchases_to_other_roles(role, overrides):
    # Not even a „full“ override of the Nákupy page opens a command to them (#291).
    allowed = role_ws_commands(role, {**overrides, "shopping": "full"})
    assert not {c for c in allowed if c.startswith("homebrain/shopping/")}
    # The plain list stays exactly as before.
    assert "homebrain/family/shopping/add" in allowed


def test_adult_override_can_take_purchases_away():
    without = role_ws_commands("adult", {"family": "none", "shopping": "none"})
    shopping_page = {
        c
        for c in without
        if c.startswith("homebrain/shopping/")
        and c.removeprefix("homebrain/shopping/")
        in {
            "offers",
            "list/add",
            "list/undo",
            "list/update",
            "list/remove",
            "list/clear_done",
            "list/move",
        }
    }
    assert not shopping_page
    receipts_gone = role_ws_commands("adult", {"receipts": "none"})
    assert not {
        c
        for c in receipts_gone
        if c.removeprefix("homebrain/shopping/")
        in {
            "receipts",
            "receipt/get",
            "receipt/read",
            "receipt/save",
            "receipt/remove",
            "warranties",
            "warranty/read",
            "warranty/save",
            "warranty/delete",
            "photo/capability",
        }
    }
    assert "homebrain/shopping/match" not in role_ws_commands("adult", {"family": "read"})


async def test_import_overview_and_no_names_in_logs(hass, setup, todo, hass_ws_client, caplog):
    caplog.set_level(logging.DEBUG, logger="custom_components.homebrain")
    client = await hass_ws_client(hass)
    receipts = [_receipt(f"lidl:{n}", ago) for n, ago in enumerate((29, 22, 15, 8))]
    offers = {
        "source": "kupi",
        "fetched_at": "2026-01-02T07:00:00+01:00",
        "items": [
            {
                "shop": "albert",
                "name": "Mléko test",
                "detail": "1 l",
                "price": 15.9,
                "valid_from": _today().isoformat(),
                "valid_to": (_today() + timedelta(days=3)).isoformat(),
                "needs_card": True,
                "kind": "promo",
            }
        ],
    }
    reply = await _call(client, type="homebrain/shopping/import", receipts=receipts, offers=offers)
    assert reply["result"] == {
        "added": 4,
        "updated": 0,
        "unchanged": 0,
        "offers": 1,
        "offers_kept": False,
    }
    again = await _call(client, type="homebrain/shopping/import", receipts=receipts)
    assert again["result"]["unchanged"] == 4
    view = (await _call(client, type="homebrain/shopping/overview"))["result"]
    assert view["list"]["available"] is True
    [milk] = view["list"]["items"]  # the completed item is not part of the open list
    assert milk["qty"] == 2 and milk["last_paid"]["paid_h"] == 2000
    assert milk["offers"][0]["needs_card"] is True
    assert view["frequent"] == []  # milk is already on the list
    albert = next(s for s in view["totals"]["shops"] if s["shop"] == "albert")
    assert albert["sum_h"] == 3180 and albert["card_items"] == ["u1"]
    assert view["imports"]["offers"]["kupi"]["count"] == 1
    ours = "\n".join(
        r.getMessage() for r in caplog.records if r.name.startswith("custom_components.homebrain")
    )
    assert "Shopping import" in ours  # the counts are logged …
    for secret in ("Mléko", "Mleko", "Testov", "lidl:0", "albert", "kupi"):
        assert secret not in ours  # … never names, stores, receipt ids or shops


async def test_overview_without_or_with_failing_list(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    receipts = [_receipt(f"lidl:{n}", ago) for n, ago in enumerate((29, 22, 15, 8))]
    await _call(client, type="homebrain/shopping/import", receipts=receipts)
    todo["fail"] = True
    view = (await _call(client, type="homebrain/shopping/overview"))["result"]
    assert view["list"] == {"available": False, "items": []}
    assert [s["times"] for s in view["frequent"]] == [4]
    hass.states.async_remove(TODO)
    view = (await _call(client, type="homebrain/shopping/overview"))["result"]
    assert view["list"]["available"] is False
    history = (await _call(client, type="homebrain/shopping/history"))["result"]
    assert history["total"] == 4


async def test_invalid_import_names_the_field_and_keeps_data(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    await _call(client, type="homebrain/shopping/import", receipts=[_receipt("lidl:1", 3)])
    bad = _receipt("lidl:2", 2)
    bad["items"][0]["qty"] = "deset"
    reply = await _call(
        client, type="homebrain/shopping/import", receipts=[_receipt("lidl:3", 1), bad]
    )
    assert reply["error"]["code"] == "invalid_format"
    assert "receipts.1.items.0.qty" in reply["error"]["message"]
    assert "Mléko" not in reply["error"]["message"]
    history = (await _call(client, type="homebrain/shopping/history"))["result"]
    assert [r["id"] for r in history["receipts"]] == ["lidl:1"]


async def test_match_product_and_delete(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    receipts = [
        _receipt("lidl:1", 3, name="MLK.TST", code="1"),
        _receipt("lidl:2", 2, name="Mléko test 1 l", code="2"),
    ]
    await _call(client, type="homebrain/shopping/import", receipts=receipts)
    items = (await _call(client, type="homebrain/shopping/history"))["result"]["receipts"]
    pids = {r["id"]: r["items"][0]["product_id"] for r in items}
    merged = await _call(
        client,
        type="homebrain/shopping/match",
        action="merge",
        product_id=pids["lidl:1"],
        into=pids["lidl:2"],
    )
    assert merged["result"]["names"] == ["MLK.TST", "Mléko test 1 l"]
    size = await _call(
        client, type="homebrain/shopping/match", action="size", product_id=pids["lidl:2"], size="?"
    )
    assert size["error"]["code"] == "invalid_format"
    reject = await _call(
        client,
        type="homebrain/shopping/match",
        action="reject",
        text="2x mléko test",
        product_id=pids["lidl:2"],
    )
    assert reject["result"]["subject"] == "mleko test"
    view = (await _call(client, type="homebrain/shopping/overview"))["result"]
    assert view["list"]["items"][0]["products"] == []
    product = await _call(client, type="homebrain/shopping/product", product_id=pids["lidl:1"])
    assert len(product["result"]["history"]) == 2
    gone = await _call(client, type="homebrain/shopping/receipt/delete", receipt_id="lidl:1")
    assert gone["result"] == {"deleted": True}
    missing = await _call(client, type="homebrain/shopping/receipt/delete", receipt_id="lidl:1")
    assert missing["error"]["code"] == "not_found"


async def test_recipe_lines_with_what_is_on_the_list(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    missing = await _call(client, type="homebrain/shopping/recipe", recipe_id="0" * 32, servings=2)
    assert missing["error"]["code"] == "not_found"
    created = await _call(
        client,
        type="homebrain/recipes/create",
        recipe={
            "title": "Kaše test",
            "servings": 2,
            "ingredients": [
                {"qty": 0.5, "unit": "l", "name": "mléko test"},
                {"qty": 200, "unit": "g", "name": "krupice"},
                {"name": "sůl"},
            ],
        },
    )
    rid = created["result"]["recipe"]["id"]
    reply = await _call(client, type="homebrain/shopping/recipe", recipe_id=rid, servings=4)
    result = reply["result"]
    assert result["scaled"] is True and result["list_available"] is True
    assert [line["text"] for line in result["lines"]] == [
        "1 l mléko test",
        "400 g krupice",
        "sůl",
    ]
    assert result["lines"][0]["on_list"] == [
        {"uid": "u1", "summary": "2x mléko test", "match": "sure"}
    ]
    assert result["lines"][1]["on_list"] == []


async def test_unload_closes_the_database(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    await _call(client, type="homebrain/shopping/history")
    store = hass.data[DOMAIN]["shopping_store"]
    assert store.is_open
    assert await hass.config_entries.async_unload(setup.entry_id)
    assert not store.is_open
    assert "shopping_store" not in hass.data[DOMAIN]


async def test_concurrent_first_commands_share_one_store(hass, setup):
    """Two commands racing on an empty DB open (and migrate) it only once."""
    first, second = await asyncio.gather(sws.async_get_store(hass), sws.async_get_store(hass))
    assert first is second
    assert hass.data[DOMAIN]["shopping_store"] is first
