"""Kiosk panel WS permission matrix (ADR-0002): non-admins only get what Dnes needs."""

import pytest
from homeassistant.components.websocket_api.const import DOMAIN as WS_DOMAIN
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN

# A schema-valid payload for every homebrain/* command, so the handler (not voluptuous)
# answers. A new command without an entry here fails test_matrix_covers_every_command.
from custom_components.homebrain.kitchen.model import defaults
from custom_components.homebrain.roles import COMMAND_ACCESS, role_ws_commands

RECEIPT_PAYLOADS = {
    "receipts": {},
    "receipt/get": {"receipt_id": "test:missing"},
    "receipt/read": {"photo_ids": ["0" * 32]},
    "receipt/save": {"at": "2026-01-02", "total_h": 1200, "client_request_id": "demo"},
    "receipt/remove": {"receipt_id": "test:missing"},
    "warranties": {},
    "warranty/read": {"photo_ids": ["0" * 32]},
    "warranty/save": {"name": "Zkouška", "until": "2026-12-29"},
    "warranty/delete": {"warranty_id": "test:missing"},
    "photo/capability": {},
}

PAYLOADS: dict[str, dict] = {
    "homebrain/kitchen/get": {},
    "homebrain/kitchen/search_radios": {"query": "Demo"},
    "homebrain/kitchen/playlists": {},
    "homebrain/kitchen/play": {"media_id": "library://radio/demo", "media_type": "radio"},
    "homebrain/kitchen/transport": {"action": "pause"},
    "homebrain/kitchen/save": {"config": defaults()},
    "homebrain/session/get": {},
    "homebrain/bindings/get": {},
    "homebrain/bindings/set": {"module": "waste", "bindings": {}},
    "homebrain/roles/get": {},
    "homebrain/roles/set": {"user_id": "someone", "role": "kiosk"},
    "homebrain/weather/get": {},
    "homebrain/weather/alerts": {},
    "homebrain/weather/history": {},
    "homebrain/energy/pv_forecast": {},
    "homebrain/energy/pv_watch": {},
    "homebrain/energy/appliances": {},
    "homebrain/energy/compare": {},
    "homebrain/energy/settings/get": {},
    "homebrain/energy/settings/set": {"key": "pv_tilt", "value": 35},
    "homebrain/energy/invoices/list": {},
    "homebrain/energy/invoices/save": {"invoice_id": "0000000000000000", "fields": {}},
    "homebrain/energy/invoices/delete": {"invoice_id": "0000000000000000"},
    "homebrain/energy/invoices/compare": {"invoice_id": "0000000000000000"},
    "homebrain/energy/offers/get": {},
    "homebrain/energy/offers/save": {"regulated": {}},
    "homebrain/energy/offers/delete": {"offer_id": "000000000000"},
    "homebrain/energy/offers/compare": {},
    "homebrain/waste/history": {},
    "homebrain/robots/get": {},
    "homebrain/robots/map": {"slot": 1},
    "homebrain/robots/presets/list": {},
    "homebrain/robots/presets/save": {"slot": 1, "preset": {"name": "x"}},
    "homebrain/robots/presets/delete": {"slot": 1, "preset_id": "abcdef012345"},
    "homebrain/robots/defaults/get": {"slot": 1},
    "homebrain/robots/defaults/set": {"slot": 1, "defaults": None},
    # No robot is bound in the matrix entry: an admin gets not_found, nothing ever starts.
    "homebrain/robots/start": {"slot": 1},
    "homebrain/robots/history": {},
    "homebrain/robots/history/subscribe": {},
    "homebrain/robots/history/mark": {"slot": 1},
    "homebrain/robots/two_phase/cancel": {"slot": 1},
    "homebrain/robots/schedules/list": {},
    "homebrain/robots/schedules/save": {
        "schedule": {"name": "x", "slot": 1, "days": [0], "time": "10:00"}
    },
    "homebrain/robots/schedules/delete": {"schedule_id": "abcdef012345"},
    "homebrain/robots/schedules/pause": {"until": None},
    "homebrain/robots/schedules/settings": {"quiet_start": "22:00", "quiet_end": "07:00"},
    # Unknown schedule (no robot bound): admin gets not_found, nothing ever starts.
    "homebrain/robots/schedules/run_now": {"schedule_id": "abcdef012345"},
    "homebrain/coffee/list": {},
    "homebrain/coffee/get": {"coffee_id": "demo"},
    "homebrain/coffee/events": {},
    "homebrain/coffee/lookup": {},
    "homebrain/coffee/lookup_providers": {},
    "homebrain/coffee/create": {"coffee": {}, "source_operation_id": "coffee-role-demo"},
    "homebrain/coffee/update": {
        "coffee_id": "demo",
        "changes": {},
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/add_packages": {
        "coffee_id": "demo",
        "packages": {},
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/update_package": {
        "coffee_id": "demo",
        "package_id": "demo",
        "changes": {},
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/open_package": {
        "coffee_id": "demo",
        "package_id": "demo",
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/finish_package": {
        "coffee_id": "demo",
        "package_id": "demo",
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/undo": {
        "coffee_id": "demo",
        "package_id": "demo",
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/delete_package": {
        "coffee_id": "demo",
        "package_id": "demo",
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/coffee/set_image": {
        "coffee_id": "demo",
        "photo": "AA==",
        "source_operation_id": "coffee-role-demo",
    },
    "homebrain/wine/list": {},
    "homebrain/wine/search": {"query": "x"},
    "homebrain/wine/get": {"wine_id": "x"},
    "homebrain/wine/events": {},
    "homebrain/wine/create": {"wine": {}, "source_operation_id": "op-kiosk-0001"},
    "homebrain/wine/update": {"wine_id": "x", "changes": {}},
    "homebrain/wine/consume": {
        "wine_id": "x",
        "quantity": 1,
        "source_operation_id": "op-kiosk-0002",
    },
    "homebrain/wine/correct": {
        "wine_id": "x",
        "quantity": 1,
        "reason": "x",
        "source_operation_id": "op-kiosk-0003",
    },
    "homebrain/wine/import": {"format": "csv", "content": ""},
    # No cooler bound: allowed roles get COOLER_NOT_BOUND, nothing is ever sent.
    "homebrain/wine/cooler_command": {
        "action": "light",
        "on": True,
        "client_request_id": "req-kiosk-0001",
    },
    "homebrain/wine/enrich": {"wine_id": "x"},
    "homebrain/wine/enrich_batch": {"wine_ids": ["x"]},
    "homebrain/wine/enrich_status": {},
    "homebrain/wine/renormalize": {"dry_run": True, "fetch": False},
    "homebrain/wine/lookup_providers": {},
    "homebrain/wine/lookup": {"query": "nic"},
    "homebrain/wine/set_image": {"wine_id": "x", "photo": "AA=="},
    "homebrain/wine/import_vivino": {"content": "Wine name\nX\n"},
    "homebrain/wine/voice_consume": {
        "text": "synthetic test",
        "source_operation_id": "op-voice-0001",
        "dry_run": True,
    },
    "homebrain/wine/voice_pending": {},
    "homebrain/wine/voice_resolve": {"pending_id": "x", "wine_id": None},
    "homebrain/recipes/list": {},
    "homebrain/recipes/get": {"recipe_id": "x"},
    "homebrain/recipes/tags": {},
    "homebrain/recipes/create": {"recipe": {}},
    "homebrain/recipes/update": {"recipe_id": "x", "recipe": {}},
    "homebrain/recipes/delete": {"recipe_id": "x"},
    "homebrain/recipes/set_favourite": {"recipe_id": "x", "favourite": True},
    "homebrain/recipes/set_rating": {"recipe_id": "x", "rating": 3},
    "homebrain/recipes/cooked": {"recipe_id": "x"},
    "homebrain/recipes/import_url": {"url": "https://recepty.example.org/x"},
    "homebrain/recipes/config": {},
    "homebrain/recipes/settings_get": {},
    "homebrain/recipes/settings_set": {"music_notify_service": None},
    "homebrain/recipes/music": {"command": "pause"},
    "homebrain/access/state": {},
    "homebrain/access/subscribe": {},
    "homebrain/access/command": {"action": "list_users"},
    "homebrain/access/label": {"user_id": 1001, "hand": "right"},
    "homebrain/access/person": {"person": "Marek", "child": False},
    "homebrain/access/settings": {"notify_reenroll": True},
    "homebrain/access/history": {"limit": 5},
    "homebrain/recipes/timers/subscribe": {},
    "homebrain/recipes/timers/start": {"label": "Krok 1", "seconds": 60},
    "homebrain/recipes/timers/update": {"timer_id": "missing", "op": "pause"},
    "homebrain/recipes/timers/cancel": {"timer_id": "missing"},
    # Never confirmed here: the handler answers NOT_CONFIGURED/CONFIRMATION_REQUIRED.
    "homebrain/recipes/airfryer": {"temperature": 180, "minutes": 5},
    # No fryer in the test HA: NOT_CONFIGURED; stop is never confirmed here.
    "homebrain/recipes/airfryer_control": {"action": "stop"},
    "homebrain/recipes/airfryer_program": {"program": 1},
    "homebrain/fryer/get": {},
    "homebrain/fryer/start": {"temperature": 180, "minutes": 5},
    "homebrain/fryer/autocook/start": {
        "select_entity_id": "select.demo_fryer_autocook_program",
        "option": "Pečené brambory",
        "confirmed": False,
    },
    "homebrain/fryer/control": {"action": "stop"},
    "homebrain/fryer/favourites/save": {
        "favourite": {"name": "x", "temperature": 180, "minutes": 5}
    },
    "homebrain/fryer/favourites/delete": {"favourite_id": "x"},
    "homebrain/network/get": {},
    "homebrain/network/topology": {},
    "homebrain/network/summary": {},
    "homebrain/network/guest_qr": {},
    "homebrain/network/settings/get": {},
    "homebrain/network/settings/set": {},
    "homebrain/network/gateway_history": {"hours": 24},
    "homebrain/family/get": {},
    "homebrain/family/school": {},
    "homebrain/family/timetable": {},
    "homebrain/family/person/history": {"member": "nobody"},
    "homebrain/communication/recent": {},
    "homebrain/server/get": {"api": False},
    "homebrain/server/history": {},
    "homebrain/agents/get": {},
    "homebrain/today/meals": {},
    "homebrain/today/coffee/subscribe": {},
    "homebrain/today/coffee/invite": {},
    "homebrain/heating/get": {},
    "homebrain/heating/subscribe": {},
    "homebrain/heating/history": {"range": "day"},
    "homebrain/heating/seasons": {},
    "homebrain/heating/changes": {},
    "homebrain/heating/import_history": {"rows": []},
    "homebrain/people/get": {},
    "homebrain/people/subscribe": {},
    "homebrain/cooking/subscribe": {},
    "homebrain/family/chore/claim": {"kid": "nobody", "chore": "sensor.nothing"},
    "homebrain/family/chore/approve": {"kid": "nobody", "chore": "sensor.nothing"},
    "homebrain/family/chore/create": {
        "client_request_id": "testcreate1",
        "name": "Test",
        "points": 5,
        "assignees": ["kid-a"],
        "recurrence": "once",
        "first_date": "2026-11-15",
        "due_time": "18:00",
    },
    "homebrain/family/chore/skip_today": {
        "client_request_id": "testskip01",
        "kid": "nobody",
        "chore": "sensor.nothing",
        "expected_due": "2026-11-15T18:00:00+01:00",
    },
    "homebrain/family/chore/delete": {
        "client_request_id": "testdelete01",
        "kid": "nobody",
        "chore": "sensor.nothing",
    },
    "homebrain/family/shopping/add": {"summary": "Mléko"},
    "homebrain/family/shopping/update": {"uid": "u1", "done": True},
    "homebrain/family/settings/get": {},
    "homebrain/family/settings/set": {},
    "homebrain/shopping/import": {"receipts": []},
    "homebrain/shopping/overview": {},
    "homebrain/shopping/history": {},
    "homebrain/shopping/product": {"product_id": 1},
    "homebrain/shopping/match": {"action": "rename", "product_id": 1, "name": "Test"},
    "homebrain/shopping/receipt/delete": {"receipt_id": "lidl:0"},
    "homebrain/shopping/recipe": {"recipe_id": "0" * 32, "servings": 2},
    "homebrain/shopping/offers": {},
    "homebrain/shopping/list/add": {"summary": "Mléko"},
    "homebrain/shopping/list/undo": {"uid": "u1"},
    "homebrain/shopping/list/update": {"uid": "u1", "done": True},
    "homebrain/shopping/list/remove": {"uid": "u1"},
    "homebrain/shopping/list/clear_done": {},
    "homebrain/shopping/list/move": {"uid": "u1"},
    **{f"homebrain/shopping/{name}": payload for name, payload in RECEIPT_PAYLOADS.items()},
    "homebrain/family/swap/options": {"direction": "give"},
    "homebrain/family/swap/request": {
        "client_request_id": "testswap01",
        "chore": "sensor.nothing",
        "from_kid": "kid-a",
        "to_kid": "kid-b",
        "local_date": "2026-11-15",
    },
    "homebrain/family/swap/decide": {"request_id": "testreq01", "decision": "reject"},
    "homebrain/family/swap/reassign": {
        "client_request_id": "testswap02",
        "chore": "sensor.nothing",
        "from_kid": "kid-a",
        "to_kid": "kid-b",
        "local_date": "2026-11-15",
    },
    "homebrain/family/swap/cancel": {"request_id": "testreq01"},
    "homebrain/family/swap/dismiss": {"ids": ["testoperation01"]},
    "homebrain/family/points/get": {"kid": "nobody"},
    "homebrain/family/points/history": {"kid": "nobody"},
    "homebrain/anomaly/list": {},
    "homebrain/anomaly/summary": {},
    "homebrain/anomaly/ack": {"key": "device:nothing", "kind": "ok"},
    "homebrain/anomaly/mute": {"key": "device:nothing"},
    "homebrain/anomaly/unmute": {"key": "device:nothing"},
    "homebrain/anomaly/exclude": {"device_id": "demo_missing"},
    "homebrain/anomaly/include": {"device_id": "demo_missing"},
}


@pytest.fixture
async def setup(hass: HomeAssistant, hass_admin_user):
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return entry


def _homebrain_commands(hass: HomeAssistant) -> set[str]:
    return {name for name in hass.data[WS_DOMAIN] if name.startswith("homebrain/")}


async def _code(client, command: str) -> str | None:
    """None on success, else the error code."""
    await client.send_json_auto_id({"type": command, **PAYLOADS[command]})
    msg = await client.receive_json()
    while msg["type"] == "event":  # pushes from an earlier subscription (Recepty timers)
        msg = await client.receive_json()
    return None if msg["success"] else msg["error"]["code"]


async def test_matrix_covers_every_command(hass: HomeAssistant, setup):
    assert _homebrain_commands(hass) == set(PAYLOADS)
    # Every registered command is classified (module + class); nothing stale in the table.
    assert _homebrain_commands(hass) == set(COMMAND_ACCESS)


@pytest.mark.parametrize("role", ["kiosk", "adult", "child", None])
async def test_non_admin_matrix(hass: HomeAssistant, setup, hass_ws_client, hass_admin_user, role):
    """Only explicitly allowed commands are available to non-admins."""
    hass_admin_user.groups = []  # non-admin HA user, e.g. the tablet account
    if role:
        hass.config_entries.async_update_entry(setup, options={"roles": {hass_admin_user.id: role}})
    allowed = role_ws_commands(role or "guest")
    client = await hass_ws_client(hass)
    for command in sorted(_homebrain_commands(hass)):
        code = await _code(client, command)
        if command in allowed:
            assert code != "unauthorized", command
        else:
            assert code == "unauthorized", command
    # The kiosk account cannot promote itself.
    assert setup.options.get("roles", {}).get(hass_admin_user.id) == role


class _RadarStub:
    def radar_png(self, frame_id: str) -> bytes | None:
        return b"\x89PNG" if frame_id == "f1" else None


@pytest.mark.parametrize(
    ("role", "status"), [("kiosk", 200), ("adult", 200), ("child", 200), (None, 403)]
)
async def test_radar_image_http_matrix(
    hass: HomeAssistant, setup, hass_client, hass_admin_user, role, status
):
    """Radar frames (HTTP view) follow the WS matrix: mapped roles yes, unmapped guest no."""
    hass_admin_user.groups = []
    if role:
        hass.config_entries.async_update_entry(setup, options={"roles": {hass_admin_user.id: role}})
    data = hass.data.setdefault(DOMAIN, {})
    real = data.get("weather")
    data["weather"] = _RadarStub()
    try:
        client = await hass_client()
        resp = await client.get("/api/homebrain/weather/radar/f1")
        assert resp.status == status
        if status == 200:
            assert resp.content_type == "image/png"
    finally:
        if real is None:
            data.pop("weather", None)
        else:
            data["weather"] = real


async def test_admin_is_never_unauthorized(hass: HomeAssistant, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    for command in sorted(_homebrain_commands(hass)):
        if command == "homebrain/roles/set":
            continue  # covered below (it mutates the mapping)
        assert await _code(client, command) != "unauthorized", command


async def test_roles_set_get(hass: HomeAssistant, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "homebrain/roles/set", "user_id": "tablet-user", "role": "kiosk"}
    )
    msg = await client.receive_json()
    assert msg["result"]["roles"] == {"tablet-user": "kiosk"}
    assert setup.options["roles"] == {"tablet-user": "kiosk"}
    await client.send_json_auto_id({"type": "homebrain/roles/get"})
    assert (await client.receive_json())["result"] == {
        "roles": {"tablet-user": "kiosk"},
        "module_access": {},
        "robot_slots": {},
        "sidebar_lock": {},
    }
    # owner is reserved for HA admins; unknown roles are rejected by the schema.
    for bad in ("owner", "superuser"):
        await client.send_json_auto_id(
            {"type": "homebrain/roles/set", "user_id": "tablet-user", "role": bad}
        )
        assert (await client.receive_json())["error"]["code"] == "invalid_format"
    await client.send_json_auto_id(
        {"type": "homebrain/roles/set", "user_id": "tablet-user", "role": None}
    )
    assert (await client.receive_json())["result"]["roles"] == {}
