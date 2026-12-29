"""Roboti „Vysát, potom vytřít“ (#272): capability, wire codes, start order, allowlist.

Synthetic HA Roborock runtime only (``runtime_data.v1`` with a fake coordinator); no robot.
"""

from datetime import datetime
from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.robots import presets as presets_mod
from custom_components.homebrain.robots.presets import (
    PresetError,
    PresetStore,
    build_plan,
    check_allowlist,
    clean_settings,
)
from custom_components.homebrain.robots.schedules import RobotScheduler
from custom_components.homebrain.robots.sequence import (
    SEQUENCE_COMMAND,
    sequence_codes,
    vac_then_mop_supported,
)

DUID = "synthetic-duid-1"
BINDINGS = {
    "robot1_vacuum": "vacuum.robot_a",
    "robot1_cleaning_mode": "select.robot_a_mode",
    "robot1_mop_intensity": "select.robot_a_water",
    "robot1_mop_mode": "select.robot_a_route",
}
FANS = ["quiet", "balanced", "turbo", "max", "max_plus", "off"]


@pytest.fixture(autouse=True)
def fast_robot_settle(monkeypatch):
    monkeypatch.setattr(presets_mod, "SETTLE_TIMEOUT", 0.05)


def _mode(code: int, value: str) -> SimpleNamespace:
    return SimpleNamespace(code=code, value=value)


def _status(**overrides: Any) -> SimpleNamespace:
    fans = [(101, "quiet"), (102, "balanced"), (103, "turbo"), (104, "max"), (108, "max_plus")]
    fans += [(105, "off"), (105, "gentle")]
    water = [(200, "off"), (225, "low"), (235, "medium"), (245, "high")]
    routes = [(300, "standard"), (301, "deep"), (303, "deep_plus"), (304, "fast")]
    status = {
        "fan_power": 102,
        "water_box_mode": 235,
        "mop_mode": 300,
        # code → name like python-roborock: duplicate codes collapse (105 = „gentle“ only).
        "fan_speed_mapping": {code: name for code, name in fans},
        "water_mode_mapping": {code: name for code, name in water},
        "mop_route_mapping": {code: name for code, name in routes},
        "fan_speed_options": [_mode(c, n) for c, n in fans],
        "water_mode_options": [_mode(c, n) for c, n in water],
        "mop_route_options": [_mode(c, n) for c, n in routes],
    }
    return SimpleNamespace(**{**status, **overrides})


def _coordinator(supported: Any = True, status: Any = None) -> SimpleNamespace:
    return SimpleNamespace(
        duid=DUID,
        properties_api=SimpleNamespace(
            device_features=SimpleNamespace(is_clean_then_mop_mode_supported=supported),
            status=status if status is not None else _status(),
        ),
    )


def _install(hass: HomeAssistant, runtime: Any = "default", platform: str = "roborock"):
    """Roborock config entry + device + vacuum entity (``vacuum.robot_a``)."""
    entry = MockConfigEntry(domain="roborock", data={})
    entry.add_to_hass(hass)
    if runtime == "default":
        runtime = SimpleNamespace(v1=[_coordinator()])
    if runtime is not None:
        entry.runtime_data = runtime
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={("roborock", DUID)},
        manufacturer="Roborock",
        model="roborock.vacuum.synthetic",
    )
    er.async_get(hass).async_get_or_create(
        "vacuum",
        platform,
        "synthetic-vacuum",
        suggested_object_id="robot_a",
        config_entry=entry,
        device_id=device.id,
    )
    return entry


def _states(
    hass: HomeAssistant, mode="vac_and_mop", fan="balanced", water="medium", route="standard"
) -> None:
    hass.states.async_set("vacuum.robot_a", "docked", {"fan_speed": fan, "fan_speed_list": FANS})
    hass.states.async_set(
        "select.robot_a_mode", mode, {"options": ["vacuum", "vac_and_mop", "mop"]}
    )
    hass.states.async_set(
        "select.robot_a_water", water, {"options": ["off", "low", "medium", "high"]}
    )
    hass.states.async_set(
        "select.robot_a_route", route, {"options": ["standard", "deep", "deep_plus", "fast"]}
    )


def _mock_services(hass: HomeAssistant, fail_sequence: bool = False) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    async def handler(call: ServiceCall) -> None:
        calls.append(call)
        if fail_sequence and call.data.get("command") == SEQUENCE_COMMAND:
            raise HomeAssistantError("robot offline")
        entities = call.data.get("entity_id", [])
        for entity in [entities] if isinstance(entities, str) else entities:
            state = hass.states.get(entity)
            if call.service == "select_option":
                hass.states.async_set(entity, call.data["option"], state.attributes)
            elif call.service == "set_fan_speed":
                hass.states.async_set(
                    entity, state.state, {**state.attributes, "fan_speed": call.data["fan_speed"]}
                )

    for domain, service in (
        ("select", "select_option"),
        ("vacuum", "set_fan_speed"),
        ("vacuum", "send_command"),
        ("vacuum", "start"),
    ):
        hass.services.async_register(domain, service, handler)
    return calls


def _sequence_calls(calls: list[ServiceCall]) -> list[ServiceCall]:
    return [c for c in calls if c.data.get("command") == SEQUENCE_COMMAND]


def _trace(calls: list[ServiceCall]) -> list[str]:
    return [c.data.get("command") or c.service for c in calls]


@pytest.fixture
async def setup(hass: HomeAssistant):
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={"bindings": {"robots": BINDINGS}})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return entry


async def _ws(client, payload):
    await client.send_json_auto_id(payload)
    return await client.receive_json()


async def _start(hass, hass_ws_client, **payload):
    client = await hass_ws_client(hass)
    return await _ws(client, {"type": "homebrain/robots/start", "slot": 1, **payload})


# --- capability ------------------------------------------------------------------------


class _Raising:
    @property
    def properties_api(self):
        raise RuntimeError("boom")

    duid = DUID


@pytest.mark.parametrize(
    ("runtime", "expected"),
    [
        ("default", True),
        (SimpleNamespace(v1=[_coordinator(supported=False)]), False),
        (SimpleNamespace(v1=[_coordinator(supported="yes")]), False),  # not a bool
        (None, False),  # integration not loaded: no runtime_data
        (SimpleNamespace(v1="not a list"), False),
        (SimpleNamespace(), False),  # another runtime type
        (SimpleNamespace(v1=[SimpleNamespace(duid="other-robot")]), False),
        (SimpleNamespace(v1=[_Raising()]), False),
    ],
)
async def test_capability(hass: HomeAssistant, runtime, expected):
    _install(hass, runtime)
    assert vac_then_mop_supported(hass, "vacuum.robot_a") is expected


async def test_capability_needs_a_roborock_vacuum(hass: HomeAssistant, caplog):
    assert vac_then_mop_supported(hass, "vacuum.missing") is False
    assert vac_then_mop_supported(hass, None) is False
    _install(hass, platform="demo")
    assert vac_then_mop_supported(hass, "vacuum.robot_a") is False
    assert DUID not in caplog.text


# --- codes -----------------------------------------------------------------------------


async def test_codes_from_mapping_raw_status_and_undeterminable(hass: HomeAssistant):
    _install(hass)
    vac = "vacuum.robot_a"
    assert sequence_codes(hass, vac, "turbo", "high", "fast") == {
        "fan_power": 103,
        "water_box_mode": 245,
        "mop_mode": 304,
    }
    # „Keep“ = the current raw status codes (model-specific water code 235).
    assert sequence_codes(hass, vac, None, None, None) == {
        "fan_power": 102,
        "water_box_mode": 235,
        "mop_mode": 300,
    }
    # A name the mapping collapsed (105 = gentle) is found through the option list.
    assert sequence_codes(hass, vac, "off", None, None)["fan_power"] == 105
    # Unknown option or missing raw code → no codes at all (never invented).
    assert sequence_codes(hass, vac, "turbo", "unknown", None) is None
    assert sequence_codes(hass, "vacuum.missing", None, None, None) is None


async def test_codes_missing_raw_status(hass: HomeAssistant):
    _install(hass, SimpleNamespace(v1=[_coordinator(status=_status(water_box_mode=None))]))
    assert sequence_codes(hass, "vacuum.robot_a", "max", None, "standard") is None
    assert sequence_codes(hass, "vacuum.robot_a", "max", "low", "standard") == {
        "fan_power": 104,
        "water_box_mode": 225,
        "mop_mode": 300,
    }


# --- start order -----------------------------------------------------------------------


async def test_vac_then_mop_order_and_codes(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass, mode="vacuum", fan="quiet", water="low", route="fast")
    calls = _mock_services(hass)
    settings = {"mode": "vac_then_mop", "fan": "turbo", "water": "high", "route": "deep"}
    res = await _start(hass, hass_ws_client, rooms=[4, 2], settings={**settings, "passes": 2})
    assert res["success"], res
    assert _trace(calls) == [
        "select_option",  # mode vac_and_mop
        "set_fan_speed",
        "select_option",  # water
        "select_option",  # route (deep → standard, same as „both“)
        SEQUENCE_COMMAND,
        "app_segment_clean",
    ]
    assert calls[0].data["option"] == "vac_and_mop"
    assert calls[3].data["option"] == "standard"
    assert calls[4].data["params"] == {
        "type": 1,
        "water_box_mode": 245,
        "mop_mode": 300,
        "fan_power": 103,
        "repeat": 2,
    }
    result = res["result"]
    assert result["started"] is True
    assert result["unconfirmed"] == ["sequence"]
    assert "deep" in result["skipped"]
    assert result["applied"][-2:] == ["sequence", "start"]


async def test_vac_then_mop_keep_uses_raw_codes_whole_home(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[], settings={"mode": "vac_then_mop"})
    assert res["success"], res
    assert _trace(calls) == [SEQUENCE_COMMAND, "start"]
    assert calls[0].data["params"] == {
        "type": 1,
        "water_box_mode": 235,
        "mop_mode": 300,
        "fan_power": 102,
        "repeat": 1,
    }


async def test_settle_retry_happens_before_type_1(
    hass: HomeAssistant, setup, hass_ws_client, monkeypatch
):
    """A late firmware flip is re-applied first; the sequence stays the last command."""
    _install(hass)
    _states(hass, mode="vac_and_mop", fan="balanced")
    calls = _mock_services(hass)
    real_apply = presets_mod._apply_steps
    flipped = {"done": False}

    async def flip_once(hass_, steps, *args, **kwargs):
        await real_apply(hass_, steps, *args, **kwargs)
        if steps and steps[0]["field"] != "start" and not flipped["done"]:
            flipped["done"] = True
            vac = hass.states.get("vacuum.robot_a")
            hass.states.async_set(
                "vacuum.robot_a", vac.state, {**vac.attributes, "fan_speed": "quiet"}
            )

    monkeypatch.setattr(presets_mod, "_apply_steps", flip_once)
    res = await _start(
        hass, hass_ws_client, rooms=[1], settings={"mode": "vac_then_mop", "fan": "max"}
    )
    assert res["success"], res
    assert _trace(calls) == [
        "set_fan_speed",
        "set_fan_speed",  # settle retry
        SEQUENCE_COMMAND,
        "app_segment_clean",
    ]


@pytest.mark.parametrize("mode", ["vacuum", "mop", "both", None])
async def test_other_modes_reset_to_type_0(hass: HomeAssistant, setup, hass_ws_client, mode):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": mode, "fan": "turbo"})
    assert res["success"], res
    assert _trace(calls)[-2:] == [SEQUENCE_COMMAND, "app_segment_clean"]
    params = _sequence_calls(calls)[0].data["params"]
    assert params["type"] == 0 and "repeat" not in params
    # Codes of this run: suction only counts when it vacuums (mop-only keeps the raw code).
    assert params["fan_power"] == (102 if mode == "mop" else 103)
    assert res["result"]["unconfirmed"] == []


async def test_type_0_failure_or_unknown_codes_still_start(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass, fail_sequence=True)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "both"})
    assert res["success"], res
    assert res["result"]["started"] is True
    assert res["result"]["unconfirmed"] == ["sequence"]
    assert _trace(calls)[-1] == "app_segment_clean"
    # Water option the mapping does not know → no reset sent, start anyway.
    hass.states.async_set(
        "select.robot_a_water", "medium", {"options": ["off", "medium", "custom_level"]}
    )
    calls = _mock_services(hass)
    res = await _start(
        hass, hass_ws_client, rooms=[1], settings={"mode": "both", "water": "custom_level"}
    )
    assert res["success"], res
    assert res["result"]["unconfirmed"] == ["sequence"]
    assert not _sequence_calls(calls)
    assert _trace(calls)[-1] == "app_segment_clean"


async def test_type_1_failure_does_not_start(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass, fail_sequence=True)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "vac_then_mop"})
    assert res["error"]["code"] == "sequence_failed"
    assert _trace(calls) == [SEQUENCE_COMMAND]


async def test_vac_then_mop_unknown_codes_sends_nothing(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass, SimpleNamespace(v1=[_coordinator(status=_status(mop_mode=None))]))
    _states(hass, mode="vacuum")
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "vac_then_mop"})
    assert res["error"]["code"] == "sequence_codes"
    assert calls == []


# Capability False is the two-phase path (#277, test_robot_two_phase); unknown stays refused.
@pytest.mark.parametrize("runtime", [SimpleNamespace(v1=[_coordinator("yes")]), None])
async def test_not_capable_never_gets_the_command(
    hass: HomeAssistant, setup, hass_ws_client, runtime
):
    _install(hass, runtime)
    _states(hass, mode="vacuum")
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "both"})
    assert res["success"], res
    assert not _sequence_calls(calls)
    assert res["result"]["unconfirmed"] == []
    calls.clear()
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "vac_then_mop"})
    assert res["error"]["code"] == "vac_then_mop_unsupported"
    assert calls == []  # not silently „both“


async def test_vac_then_mop_needs_the_select_option(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass, mode="vacuum")
    hass.states.async_set("select.robot_a_mode", "vacuum", {"options": ["vacuum", "mop"]})
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[1], settings={"mode": "vac_then_mop"})
    assert res["error"]["code"] == "vac_then_mop_unsupported"
    assert calls == []


# --- presets, defaults, schedules, WS meta ---------------------------------------------


async def test_presets_and_defaults_carry_the_mode(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    client = await hass_ws_client(hass)
    res = await _ws(
        client,
        {"type": "homebrain/robots/defaults/set", "slot": 1, "defaults": {"mode": "vac_then_mop"}},
    )
    assert res["result"]["defaults"]["mode"] == "vac_then_mop"
    res = await _ws(client, {"type": "homebrain/robots/start", "slot": 1, "rooms": [3]})
    assert res["success"], res
    assert _sequence_calls(calls)[0].data["params"]["type"] == 1
    res = await _ws(
        client,
        {
            "type": "homebrain/robots/presets/save",
            "slot": 1,
            "preset": {"name": "Postupně", "mode": "vac_then_mop", "rooms": [2]},
        },
    )
    preset = res["result"]["preset"]
    assert preset["mode"] == "vac_then_mop"
    calls.clear()
    res = await _ws(
        client, {"type": "homebrain/robots/start", "slot": 1, "preset_id": preset["id"]}
    )
    assert res["success"], res
    assert _trace(calls)[-2:] == [SEQUENCE_COMMAND, "app_segment_clean"]
    assert res["result"]["unconfirmed"] == ["sequence"]
    # Max+ is refused like for „both“; older stored data stays valid.
    res = await _ws(
        client,
        {
            "type": "homebrain/robots/defaults/set",
            "slot": 1,
            "defaults": {"mode": "vac_then_mop", "fan": "max_plus"},
        },
    )
    assert not res["success"]
    assert clean_settings({"mode": "both"})["mode"] == "both"
    assert clean_settings({"mode": "vac_then_mop"})["mode"] == "vac_then_mop"


async def test_schedule_runs_vac_then_mop(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Prague")
    assert await async_setup_component(hass, "persistent_notification", {})
    _install(hass)
    _states(hass, mode="vacuum")
    calls = _mock_services(hass)
    presets = PresetStore(hass)
    manager = RobotScheduler(hass, lambda: BINDINGS, dict, presets)
    now = datetime(2026, 11, 4, 8, 0, tzinfo=dt_util.get_default_time_zone())
    schedule = await manager.async_save(
        {
            "name": "Ráno",
            "slot": 1,
            "days": [0, 1, 2, 3, 4, 5, 6],
            "time": "10:00",
            "rooms": [5],
            "settings": {"mode": "vac_then_mop", "passes": 1},
        },
        now,
    )
    result = await manager.async_run_now(schedule["id"], now)
    assert result["started"]
    assert _trace(calls) == ["select_option", SEQUENCE_COMMAND, "app_segment_clean"]
    assert _sequence_calls(calls)[0].data["params"]["type"] == 1


async def test_ws_get_exposes_capability(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    client = await hass_ws_client(hass)
    res = await _ws(client, {"type": "homebrain/robots/get"})
    assert res["result"]["robots"][0]["vac_then_mop"] == "native"


# --- shared mode rules + allowlist ------------------------------------------------------


def test_plan_rules_match_both(hass: HomeAssistant):
    _states(hass, mode="vacuum", route="fast")
    for mode in ("both", "vac_then_mop"):
        steps, skipped = build_plan(
            BINDINGS,
            1,
            hass.states.get,
            {"mode": mode, "fan": "max_plus", "water": "high", "route": "deep_plus"},
            [1],
        )
        assert "max_plus" in skipped and "deep_plus" in skipped
        assert [s["data"].get("option") or s["data"].get("fan_speed") for s in steps[:4]] == [
            "vac_and_mop",
            "max",
            "high",
            "standard",
        ]
    with pytest.raises(PresetError):
        presets_mod.check_max_plus({"mode": "vac_then_mop", "fan": "max_plus"})
    # After the run the select reads „vac_and_mop“: no mismatch for the sequential mode.
    hass.states.async_set(
        "select.robot_a_mode", "vac_and_mop", hass.states.get("select.robot_a_mode").attributes
    )
    assert not presets_mod._settings_mismatch(
        hass, BINDINGS, 1, {"mode": "vac_then_mop", "passes": 1}, []
    )


def test_allowlist_send_command_only_for_known_commands():
    def step(command: str) -> dict:
        return {
            "domain": "vacuum",
            "service": "send_command",
            "entity_id": "vacuum.robot_a",
            "data": {"command": command, "params": {}},
        }

    check_allowlist([step("app_segment_clean"), step(SEQUENCE_COMMAND)], BINDINGS, 1)
    for bad in ("app_start", "set_custom_mode", "app_set_dnd_timer", ""):
        with pytest.raises(PresetError) as err:
            check_allowlist([step(bad)], BINDINGS, 1)
        assert err.value.code == "not_allowed"
