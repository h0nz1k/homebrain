"""Wine cooler control ``homebrain/wine/cooler_command`` (synthetic entities only).

Fake appliance: ``light`` and ``climate`` services are registered by the test and record
every call; nothing here talks to a real integration.
"""

import asyncio
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.wine import cooler
from custom_components.homebrain.wine import websocket as wws

LIGHT = "light.demo_wine_light"
ZONE_1 = "climate.demo_wine_zone_1"
ZONE_2 = "climate.demo_wine_zone_2"
# Same device as the light; must never be controllable.
SABBATH = "switch.demo_wine_sabbath_mode"
PRESETS = ["sparkling", "white", "red", "iot_whisky", "iot_rose"]
BINDINGS = {
    "wine_light": LIGHT,
    "wine_zone_1_climate": ZONE_1,
    "wine_zone_2_climate": ZONE_2,
    "wine_zone_1_target": "sensor.demo_wine_zone_1_target",
}
CMD = "homebrain/wine/cooler_command"


def _climate(target: float) -> dict:
    return {
        "hvac_modes": ["cool"],
        "min_temp": 5,
        "max_temp": 20,
        "target_temp_step": 1,
        "temperature": target,
        "current_temperature": target - 0.2,
        "preset_modes": PRESETS,
        "preset_mode": "white",
        "supported_features": 17,
    }


class FakeCooler:
    """Records every service call; ``fail`` makes the appliance refuse them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.calls: list[tuple[str, str, dict]] = []
        self.fail = False
        self.gate: asyncio.Event | None = None
        for domain, service in (
            ("light", "turn_on"),
            ("light", "turn_off"),
            ("climate", "set_temperature"),
            ("climate", "set_preset_mode"),
            ("switch", "turn_on"),
        ):
            hass.services.async_register(domain, service, self._handler(domain, service))

    def _handler(self, domain: str, service: str):
        async def handle(call: ServiceCall) -> None:
            if self.gate is not None:
                await self.gate.wait()
            if self.fail:
                raise HomeAssistantError("synthetic appliance failure")
            self.calls.append((domain, service, dict(call.data)))

        return handle


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={"bindings": {"wine": BINDINGS}})
    entry.add_to_hass(hass)
    hass.states.async_set(LIGHT, "off", {"supported_color_modes": ["onoff"]})
    hass.states.async_set(ZONE_1, "cool", _climate(12))
    hass.states.async_set(ZONE_2, "cool", _climate(16))
    hass.states.async_set(SABBATH, "off")
    with patch.object(wws, "wine_db_path", return_value=tmp_path / "homebrain" / "wine.db"):
        assert await async_setup_component(hass, DOMAIN, {})
        await hass.async_block_till_done()
        yield entry
        await wws.async_close_store(hass)


_seq = iter(range(10_000))


async def _send(client, **msg):
    msg.setdefault("client_request_id", f"req-test-{next(_seq):04d}")
    await client.send_json_auto_id({"type": CMD, **msg})
    reply = await client.receive_json()
    return reply.get("result") if reply["success"] else reply["error"]


def test_allowlist_is_exactly_four_services():
    assert set(cooler.ALLOWED_SERVICES) == {
        ("light", "turn_on"),
        ("light", "turn_off"),
        ("climate", "set_temperature"),
        ("climate", "set_preset_mode"),
    }


@pytest.mark.parametrize(
    ("domain", "service", "entity"),
    [
        # Allowed service, sibling entity of the same device.
        ("light", "turn_on", "light.demo_wine_other_light"),
        ("light", "turn_on", SABBATH),
        ("climate", "set_temperature", "climate.demo_living_room"),
        # Allowed light service aimed at a bound thermostat and vice versa.
        ("light", "turn_on", ZONE_1),
        ("climate", "set_temperature", LIGHT),
        # Bound entity, service off the list.
        ("light", "toggle", LIGHT),
        ("climate", "set_hvac_mode", ZONE_1),
        ("climate", "turn_off", ZONE_2),
        ("switch", "turn_on", SABBATH),
        # A sensor binding is never a write target.
        ("climate", "set_temperature", "sensor.demo_wine_zone_1_target"),
    ],
)
def test_allowlist_refuses_other_entities_and_services(domain, service, entity):
    with pytest.raises(cooler.CoolerError) as err:
        cooler.check_allowlist(cooler.ServiceStep(domain, service, entity), BINDINGS)
    assert err.value.code == cooler.NOT_ALLOWED


def test_allowlist_refuses_sibling_even_when_bound_under_another_key():
    """A switch smuggled into the light binding still fails the domain check."""
    bindings = {**BINDINGS, "wine_light": SABBATH}
    with pytest.raises(cooler.CoolerError):
        cooler.check_allowlist(cooler.ServiceStep("light", "turn_on", SABBATH), bindings)
    with pytest.raises(cooler.CoolerError):
        cooler.check_allowlist(cooler.ServiceStep("switch", "turn_on", SABBATH), bindings)


def test_allowlist_accepts_bound_entities():
    for step in (
        cooler.ServiceStep("light", "turn_on", LIGHT),
        cooler.ServiceStep("light", "turn_off", LIGHT),
        cooler.ServiceStep("climate", "set_temperature", ZONE_1, {"temperature": 12}),
        cooler.ServiceStep("climate", "set_preset_mode", ZONE_2, {"preset_mode": "red"}),
    ):
        cooler.check_allowlist(step, BINDINGS)


async def test_commands_call_only_bound_entities(hass: HomeAssistant, setup, hass_ws_client):
    fake = FakeCooler(hass)
    client = await hass_ws_client(hass)
    assert await _send(client, action="light", on=True) == {"ok": True}
    assert await _send(client, action="light", on=False) == {"ok": True}
    assert await _send(client, action="set_temperature", zone=2, temperature=14) == {"ok": True}
    assert await _send(client, action="set_preset", zone=1, preset="iot_rose") == {"ok": True}
    assert fake.calls == [
        ("light", "turn_on", {"entity_id": LIGHT}),
        ("light", "turn_off", {"entity_id": LIGHT}),
        ("climate", "set_temperature", {"entity_id": ZONE_2, "temperature": 14.0}),
        ("climate", "set_preset_mode", {"entity_id": ZONE_1, "preset_mode": "iot_rose"}),
    ]


async def test_client_cannot_name_an_entity_or_service(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    client = await hass_ws_client(hass)
    for extra in (
        {"action": "light", "on": True, "entity_id": SABBATH},
        {"action": "light", "on": True, "service": "switch.turn_on"},
        {"action": "sabbath", "on": True},
        {"action": "set_temperature", "zone": 3, "temperature": 12},
    ):
        assert (await _send(client, **extra))["code"] == "invalid_format"
    assert fake.calls == []


@pytest.mark.parametrize(
    ("temperature", "code"),
    [
        (4, cooler.OUT_OF_RANGE),
        (21, cooler.OUT_OF_RANGE),
        (-40, cooler.OUT_OF_RANGE),
        (12.5, cooler.OFF_STEP),
        (5.01, cooler.OFF_STEP),
    ],
)
async def test_temperature_outside_range_or_step(hass, setup, hass_ws_client, temperature, code):
    fake = FakeCooler(hass)
    client = await hass_ws_client(hass)
    error = await _send(client, action="set_temperature", zone=1, temperature=temperature)
    assert error["code"] == code
    assert "°C" in error["message"]
    assert fake.calls == []


async def test_range_and_step_come_from_the_entity(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    hass.states.async_set(
        ZONE_1, "cool", {**_climate(8), "min_temp": 7, "max_temp": 9, "target_temp_step": 0.5}
    )
    client = await hass_ws_client(hass)
    assert await _send(client, action="set_temperature", zone=1, temperature=8.5) == {"ok": True}
    low = await _send(client, action="set_temperature", zone=1, temperature=6.5)
    assert low["code"] == cooler.OUT_OF_RANGE
    assert "7 a 9" in low["message"]
    # Zone 2 keeps its own 5–20 / 1 limits.
    off = await _send(client, action="set_temperature", zone=2, temperature=8.5)
    assert off["code"] == cooler.OFF_STEP
    assert len(fake.calls) == 1


async def test_missing_limits_or_values_refused(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    attrs = _climate(12)
    del attrs["target_temp_step"]
    hass.states.async_set(ZONE_1, "cool", attrs)
    client = await hass_ws_client(hass)
    no_step = await _send(client, action="set_temperature", zone=1, temperature=12)
    assert no_step["code"] == cooler.UNAVAILABLE
    assert (await _send(client, action="set_temperature", zone=2))["code"] == cooler.INVALID
    assert (await _send(client, action="set_temperature", temperature=12))["code"] == cooler.INVALID
    assert (await _send(client, action="light"))["code"] == cooler.INVALID
    bad = await _send(client, action="set_temperature", zone=2, temperature=True)
    assert bad["code"] == "invalid_format"
    assert fake.calls == []


async def test_preset_outside_entity_list_refused(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    client = await hass_ws_client(hass)
    for preset in ("iot_champagne", "eco", "WHITE"):
        error = await _send(client, action="set_preset", zone=1, preset=preset)
        assert error["code"] == cooler.UNKNOWN_PRESET
    assert fake.calls == []


async def test_unbound_or_unavailable_entities_refused(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    hass.config_entries.async_update_entry(
        setup, options={"bindings": {"wine": {"wine_zone_2_climate": ZONE_2}}}
    )
    hass.states.async_set(ZONE_2, "unavailable", _climate(16))
    client = await hass_ws_client(hass)
    assert (await _send(client, action="light", on=True))["code"] == cooler.NOT_BOUND
    zone_1 = await _send(client, action="set_temperature", zone=1, temperature=12)
    assert zone_1["code"] == cooler.NOT_BOUND
    zone_2 = await _send(client, action="set_temperature", zone=2, temperature=12)
    assert zone_2["code"] == cooler.UNAVAILABLE
    assert fake.calls == []


async def test_service_failure_is_a_czech_error(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    fake.fail = True
    client = await hass_ws_client(hass)
    error = await _send(client, action="light", on=True)
    assert error == {"code": cooler.DEVICE_FAILED, "message": "Chladnička příkaz nepřijala."}
    # A failed request id is not remembered: the retry is sent again.
    fake.fail = False
    assert await _send(client, action="light", on=True) == {"ok": True}
    assert len(fake.calls) == 1


async def test_timeout_is_a_device_failure(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    fake.gate = asyncio.Event()
    client = await hass_ws_client(hass)
    with patch.object(cooler, "CALL_TIMEOUT", 0.05):
        error = await _send(client, action="light", on=True)
    assert error["code"] == cooler.DEVICE_FAILED
    fake.gate.set()


async def test_request_id_sent_once_and_busy_while_sending(hass, setup, hass_ws_client):
    fake = FakeCooler(hass)
    client = await hass_ws_client(hass)
    same = {"action": "light", "on": True, "client_request_id": "req-repeat-0001"}
    assert await _send(client, **same) == {"ok": True}
    assert await _send(client, **same) == {"ok": True}
    assert len(fake.calls) == 1
    # A second command while the first is still on its way is refused, not queued.
    fake.gate = asyncio.Event()
    await client.send_json_auto_id({"type": CMD, **same, "client_request_id": "req-slow-0001"})
    await asyncio.sleep(0.05)
    busy = await _send(client, action="set_temperature", zone=1, temperature=13)
    assert busy["code"] == cooler.BUSY
    fake.gate.set()
    assert (await client.receive_json())["success"] is True
    assert [call[:2] for call in fake.calls] == [("light", "turn_on")] * 2


@pytest.mark.parametrize(
    ("role", "allowed"),
    [("adult", True), ("kiosk", False), ("child", False), ("guest", False), (None, False)],
)
async def test_roles(hass, setup, hass_ws_client, hass_admin_user, role, allowed):
    fake = FakeCooler(hass)
    hass_admin_user.groups = []  # non-admin HA user
    if role:
        hass.config_entries.async_update_entry(
            setup, options={**setup.options, "roles": {hass_admin_user.id: role}}
        )
    client = await hass_ws_client(hass)
    reply = await _send(client, action="light", on=True)
    if allowed:
        assert reply == {"ok": True}
        assert len(fake.calls) == 1
    else:
        assert reply["code"] == "unauthorized"
        assert fake.calls == []
