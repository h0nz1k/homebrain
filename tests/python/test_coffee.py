"""Coffee catalogue persistence, rules and integration boundaries."""

import sqlite3
from datetime import UTC, date, datetime
from unittest.mock import patch

import pytest
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.coffee.domain import CoffeeError, expiry_status, prague_today
from custom_components.homebrain.coffee.store import CoffeeStore
from custom_components.homebrain.coffee.websocket import async_get_store
from custom_components.homebrain.const import DOMAIN

NOW = datetime(2026, 4, 30, 22, 5, tzinfo=UTC)


@pytest.fixture
def store(tmp_path):
    db = CoffeeStore(tmp_path / "coffee.db", lambda: NOW).open()
    yield db
    db.close()


def test_migration_reopen_and_too_new(store):
    path = store.path
    store.close()
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT version FROM schema_version").fetchone() == (1,)
    assert store.open().list() == []
    store.close()
    with sqlite3.connect(path) as db:
        db.execute("UPDATE schema_version SET version=999")
    with pytest.raises(CoffeeError, match="SCHEMA_UNSUPPORTED"):
        store.open()


def test_packages_and_replay_are_transactional(store):
    with pytest.raises(CoffeeError, match="INVALID_FIELD"):
        store.write(
            "create", "create-invalid", coffee={"name": "Ukázková směs"}, packages={"count": 101}
        )
    assert store.list() == store.events() == []
    payload = {
        "coffee": {"name": "Ukázková směs", "defaultWeightG": 250},
        "packages": {"count": 3, "bestBefore": "2026-05"},
    }
    created = store.write("create", "create-demo", **payload)
    assert len({p["id"] for p in created["coffee"]["packages"]}) == 3
    assert {p["bestBeforePrecision"] for p in created["coffee"]["packages"]} == {"month"}
    assert store.write("create", "create-demo", **payload) == {**created, "replayed": True}
    assert len(store.events()) == 1
    for sql in ("UPDATE event SET action='undo'", "DELETE FROM event"):
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            store.connection.execute(sql)
        store.connection.rollback()


def _bag(store):
    coffee = store.write("create", "create-bag", coffee={"name": "Ukázková směs"}, packages={})[
        "coffee"
    ]
    return {"coffee_id": coffee["id"], "package_id": coffee["packages"][0]["id"]}


@pytest.mark.parametrize(
    ("opened", "action", "state"),
    [
        (False, "open_package", "opened"),
        (False, "finish_package", "finished"),
        (True, "finish_package", "finished"),
    ],
)
def test_legal_transitions_and_undo(store, opened, action, state):
    bag = _bag(store)
    if opened:
        store.write("open_package", "open-before", **bag)
    result = store.write(action, "transition", **bag)
    package = result["coffee"]["packages"][0]
    assert package["state"] == state
    assert package["openedOn" if state == "opened" else "finishedOn"] == "2026-05-01"
    updated = store.write("update_package", "edit-price", changes={"priceCzk": 200}, **bag)
    assert updated["coffee"]["packages"][0]["priceCzk"] == 200
    undone = store.write("undo", "undo-demo", event_id=result["eventId"], **bag)
    assert undone["coffee"]["packages"][0]["state"] == ("opened" if opened else "sealed")
    assert undone["coffee"]["packages"][0]["priceCzk"] == 200
    with pytest.raises(CoffeeError, match="NOTHING_TO_UNDO"):
        store.write("undo", "undo-stale", event_id=result["eventId"], **bag)
    deleted = store.write("delete_package", "delete-demo", **bag)
    assert deleted["coffee"]["packages"] == []
    assert store.events()[0]["action"] == "delete_package"


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("open_package", "open_package"),
        ("finish_package", "open_package"),
        ("finish_package", "finish_package"),
    ],
)
def test_illegal_transitions(store, first, second):
    bag = _bag(store)
    store.write(first, "first-transition", **bag)
    with pytest.raises(CoffeeError, match="ILLEGAL_TRANSITION"):
        store.write(second, "second-transition", **bag)


def test_transition_dates_can_be_corrected_in_order(store):
    bag = _bag(store)
    store.write("open_package", "open-dated", date="2026-04-20", **bag)
    with pytest.raises(CoffeeError, match="INVALID_DATE_ORDER"):
        store.write("finish_package", "finish-dated", date="2026-04-19", **bag)
    result = store.write("finish_package", "finish-dated", date="2026-04-20", **bag)
    assert result["coffee"]["packages"][0]["finishedOn"] == "2026-04-20"


@pytest.mark.parametrize(
    ("best", "today", "status"),
    [
        (None, "2026-05-01", "unknown"),
        ("2026-04", "2026-04-30", "soon"),
        ("2026-04", "2026-05-01", "expired"),
        ("2026-06-30", "2026-05-01", "soon"),
        ("2026-07-01", "2026-05-01", "ok"),
        ("2026-02-28", "2026-03-01", "expired"),
    ],
)
def test_expiry_boundaries(best, today, status):
    assert expiry_status(best, date.fromisoformat(today)) == status


def test_prague_civil_date():
    assert prague_today(NOW).isoformat() == "2026-05-01"
    assert prague_today(NOW.replace(hour=21, minute=59)).isoformat() == "2026-04-30"


async def _send(client, action, **payload):
    await client.send_json_auto_id({"type": f"homebrain/{action}", **payload})
    return await client.receive_json()


async def test_lookup_and_unload(hass, hass_ws_client):
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    store = await async_get_store(hass)
    product = {"product_name": "Ukázková směs", "brands": "Pražírna Vzor"}
    with patch("custom_components.homebrain.coffee.lookup.off_product", return_value=product):
        reply = await _send(client, "coffee/lookup", ean="2000000000008")
    assert reply["result"]["proposals"][0]["fields"]["name"] == "Ukázková směs"
    assert await hass.async_add_executor_job(store.list) == []
    assert await hass.async_add_executor_job(store.events) == []
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert store.db is None


async def test_setup_failure_isolated(hass, hass_ws_client):
    MockConfigEntry(domain=DOMAIN, data={}).add_to_hass(hass)
    with patch(
        "custom_components.homebrain.coffee_ws.async_get_store",
        side_effect=CoffeeError("SCHEMA_UNSUPPORTED"),
    ):
        assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    assert (await _send(client, "coffee/list"))["error"]["code"] == "module_unavailable"
    assert (await _send(client, "wine/list"))["success"]
