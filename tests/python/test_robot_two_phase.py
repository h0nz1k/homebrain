"""Roboti „Vysát, potom vytřít“ as two runs (#277): detection, phases, cancel, exactly once.

Synthetic HA Roborock runtime only (fake V1 coordinator with device features, status and the
newest clean record); no robot, no real entity ids.
"""

import asyncio
from datetime import timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.robots import presets as presets_mod
from custom_components.homebrain.robots import two_phase as two_phase_mod
from custom_components.homebrain.robots.schedules import RobotScheduler
from custom_components.homebrain.robots.sequence import (
    NATIVE,
    SEQUENCE_COMMAND,
    TWO_PHASE,
    last_clean_record,
    vac_then_mop_support,
)
from custom_components.homebrain.robots.two_phase import TwoPhaseRunner, decide

DUID = "synthetic-duid-2"
BINDINGS = {
    "robot1_vacuum": "vacuum.robot_b",
    "robot1_cleaning_mode": "select.robot_b_mode",
    "robot1_mop_intensity": "select.robot_b_water",
    "robot1_mop_mode": "select.robot_b_route",
    "robot1_error": "sensor.robot_b_error",
    "robot1_dock_error": "sensor.robot_b_dock_error",
}
MODES = ["vacuum", "vac_and_mop", "mop", "custom"]
IN_CLEANING = "binary_sensor.robot_b_in_cleaning"


@pytest.fixture(autouse=True)
def fast_robot_settle(monkeypatch):
    monkeypatch.setattr(presets_mod, "SETTLE_TIMEOUT", 0.05)


def _status() -> SimpleNamespace:
    return SimpleNamespace(fan_power=102, water_box_mode=202, mop_mode=300)


def _coordinator(supported: Any = False) -> SimpleNamespace:
    return SimpleNamespace(
        duid=DUID,
        properties_api=SimpleNamespace(
            device_features=SimpleNamespace(is_clean_then_mop_mode_supported=supported),
            status=_status(),
            clean_summary=SimpleNamespace(last_clean_record=None),
        ),
    )


def _install(hass: HomeAssistant, coordinator: Any = None) -> SimpleNamespace:
    """Roborock entry + device + vacuum + in-cleaning sensor; returns the coordinator."""
    coordinator = coordinator if coordinator is not None else _coordinator()
    entry = MockConfigEntry(domain="roborock", data={})
    entry.add_to_hass(hass)
    entry.runtime_data = SimpleNamespace(v1=[coordinator])
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={("roborock", DUID)},
        manufacturer="Roborock",
        model="roborock.vacuum.synthetic",
    )
    registry = er.async_get(hass)
    registry.async_get_or_create(
        "vacuum",
        "roborock",
        "synthetic-vacuum-b",
        suggested_object_id="robot_b",
        config_entry=entry,
        device_id=device.id,
    )
    registry.async_get_or_create(
        "binary_sensor",
        "roborock",
        "synthetic-in-cleaning-b",
        suggested_object_id="robot_b_in_cleaning",
        config_entry=entry,
        device_id=device.id,
        translation_key="in_cleaning",
    )
    return coordinator


def _robot(hass: HomeAssistant, state: str = "docked", *, cleaning: bool = False, battery=90):
    hass.states.async_set(
        "vacuum.robot_b",
        state,
        {
            "fan_speed": "balanced",
            "fan_speed_list": ["quiet", "balanced", "turbo", "max"],
            "battery_level": battery,
        },
    )
    hass.states.async_set(IN_CLEANING, "on" if cleaning else "off")


def _states(hass: HomeAssistant, mode: str = "vac_and_mop") -> None:
    _robot(hass)
    hass.states.async_set("select.robot_b_mode", mode, {"options": MODES})
    hass.states.async_set("select.robot_b_water", "low", {"options": ["off", "low", "high"]})
    hass.states.async_set(
        "select.robot_b_route", "standard", {"options": ["standard", "deep", "fast"]}
    )
    hass.states.async_set("sensor.robot_b_error", "none")
    hass.states.async_set("sensor.robot_b_dock_error", "ok")


def _record(coordinator, begin, end=None, complete: Any = 1, **extra) -> None:
    coordinator.properties_api.clean_summary.last_clean_record = SimpleNamespace(
        begin_datetime=begin,
        end_datetime=end,
        complete=complete,
        error=extra.get("error", 0),
        finish_reason=extra.get("finish_reason"),
    )


def _mock_services(hass: HomeAssistant, fail_start: bool = False, on_start=None):
    calls: list[ServiceCall] = []

    async def handler(call: ServiceCall) -> None:
        calls.append(call)
        if call.data.get("command") == "app_segment_clean" or call.service == "start":
            if on_start is not None:
                on_start(call)
            if fail_start:
                raise HomeAssistantError("robot offline")
        for entity in (
            [call.data.get("entity_id")]
            if isinstance(call.data.get("entity_id"), str)
            else call.data.get("entity_id", [])
        ):
            state = hass.states.get(entity)
            if call.service == "select_option":
                hass.states.async_set(entity, call.data["option"], state.attributes)

    for domain, service in (
        ("select", "select_option"),
        ("vacuum", "set_fan_speed"),
        ("vacuum", "send_command"),
        ("vacuum", "start"),
    ):
        hass.services.async_register(domain, service, handler)
    return calls


def _trace(calls: list[ServiceCall]) -> list[Any]:
    out: list[Any] = []
    for call in calls:
        if call.service == "select_option":
            entity = call.data["entity_id"]
            entity = entity if isinstance(entity, str) else entity[0]
            out.append((entity.split("_")[-1], call.data["option"]))
        elif call.data.get("command"):
            out.append((call.data["command"], call.data.get("params")))
        else:
            out.append(call.service)
    return out


@pytest.fixture
async def setup(hass: HomeAssistant):
    assert await async_setup_component(hass, "persistent_notification", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={"bindings": {"robots": BINDINGS}})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return entry


def _runner(hass: HomeAssistant) -> TwoPhaseRunner:
    return hass.data[DOMAIN]["robot_two_phase"]


async def _ws(client, payload):
    await client.send_json_auto_id(payload)
    return await client.receive_json()


async def _start(hass, hass_ws_client, **payload):
    client = await hass_ws_client(hass)
    settings = {"mode": "vac_then_mop", "water": "high", "passes": 2, **payload.pop("s", {})}
    return await _ws(
        client,
        {
            "type": "homebrain/robots/start",
            "slot": 1,
            "rooms": [4, 2],
            "settings": settings,
            **payload,
        },
    )


async def _phase1_done(hass, coordinator, *, minutes: int = 40):
    """Phase 1 ran and finished: complete record of this run, robot back and at rest."""
    pending = _runner(hass).pending(1)
    begin = dt_util.parse_datetime(pending.get("sent_at") or pending["started_at"]).replace(
        microsecond=0
    )
    _robot(hass, "cleaning", cleaning=True)
    await _runner(hass).async_evaluate()
    _record(coordinator, begin, begin + timedelta(minutes=minutes))
    _robot(hass, "docked")
    return begin + timedelta(minutes=minutes)


# --- detection --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("supported", "options", "expected"),
    [
        (True, MODES, NATIVE),
        (False, MODES, TWO_PHASE),
        (False, ["vacuum", "vac_and_mop"], None),  # no mop option
        (None, MODES, None),  # capability unknown → never two-phase
        ("no", MODES, None),
    ],
)
async def test_support_detection(hass: HomeAssistant, supported, options, expected):
    _install(hass, _coordinator(supported))
    assert vac_then_mop_support(hass, "vacuum.robot_b", options) == expected


async def test_support_unknown_without_coordinator_or_on_error(hass: HomeAssistant):
    assert vac_then_mop_support(hass, "vacuum.robot_b", MODES) is None  # no entity at all

    class Raising:
        duid = DUID

        @property
        def properties_api(self):
            raise RuntimeError("boom")

    _install(hass, Raising())
    assert vac_then_mop_support(hass, "vacuum.robot_b", MODES) is None
    assert last_clean_record(hass, "vacuum.robot_b") is None


async def test_ws_get_reports_two_phase(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    client = await hass_ws_client(hass)
    res = await _ws(client, {"type": "homebrain/robots/get"})
    assert res["result"]["robots"][0]["vac_then_mop"] == TWO_PHASE


async def test_clean_record_completion(hass: HomeAssistant):
    coordinator = _install(hass)
    begin = dt_util.utcnow()
    _record(coordinator, begin, begin + timedelta(minutes=5))
    assert last_clean_record(hass, "vacuum.robot_b")["complete"] is True
    _record(coordinator, begin, begin + timedelta(minutes=5), complete=0)
    assert last_clean_record(hass, "vacuum.robot_b")["complete"] is False
    _record(coordinator, begin, begin + timedelta(minutes=5), error=3)
    assert last_clean_record(hass, "vacuum.robot_b")["complete"] is False
    interrupted = SimpleNamespace(name="manual_interrupt")
    _record(coordinator, begin, begin + timedelta(minutes=5), finish_reason=interrupted)
    assert last_clean_record(hass, "vacuum.robot_b")["complete"] is False
    _record(coordinator, begin, begin + timedelta(minutes=5), complete=None)
    assert last_clean_record(hass, "vacuum.robot_b")["complete"] is None
    _record(coordinator, begin, None)
    assert last_clean_record(hass, "vacuum.robot_b")["end"] is None  # still open


# --- start + happy path -----------------------------------------------------------------


async def test_native_path_calls_unchanged(hass: HomeAssistant, setup, hass_ws_client):
    """The runner never touches a native robot: same calls with and without it."""
    coordinator = _install(hass, _coordinator(True))
    coordinator.properties_api.status = SimpleNamespace(
        fan_power=102,
        water_box_mode=202,
        mop_mode=300,
        fan_speed_mapping={102: "balanced"},
        water_mode_mapping={201: "low", 203: "high"},
        mop_route_mapping={300: "standard"},
    )
    traces = []
    for keep_runner in (True, False):
        _states(hass)
        calls = _mock_services(hass)
        if not keep_runner:
            runner = hass.data[DOMAIN].pop("robot_two_phase")
        res = await _start(hass, hass_ws_client)
        assert res["success"], res
        assert "two_phase" not in res["result"]
        traces.append(_trace(calls))
    hass.data[DOMAIN]["robot_two_phase"] = runner
    assert traces[0] == traces[1]
    assert traces[0][-2][0] == SEQUENCE_COMMAND
    assert runner.pending(1) is None


async def test_happy_path_vacuum_then_mop(hass: HomeAssistant, setup, hass_ws_client, hass_storage):
    coordinator = _install(hass)
    _states(hass)
    stored_at_start: list[Any] = []
    calls = _mock_services(
        hass,
        on_start=lambda _call: stored_at_start.append(
            hass_storage.get("homebrain.robot_two_phase", {}).get("data")
        ),
    )
    res = await _start(hass, hass_ws_client)
    assert res["success"], res
    assert res["result"]["two_phase"] is True
    # Phase 1: vacuum only, the run's rooms and passes; never the sequence command.
    assert _trace(calls) == [
        ("mode", "vacuum"),
        ("app_segment_clean", [{"segments": [4, 2], "repeat": 2}]),
    ]
    # The mop phase was persisted before the start was sent.
    assert stored_at_start[0]["robots"]["1"]["pending"]["phase"] == "vacuum"
    pending = _runner(hass).pending(1)
    assert pending["settings"] == {
        "mode": "mop",
        "fan": None,
        "water": "high",
        "route": None,
        "passes": 2,
    }
    assert pending["source"] == "manual"
    calls.clear()
    ended = await _phase1_done(hass, coordinator)
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert _trace(calls) == [
        ("mode", "mop"),
        ("water", "high"),
        ("app_segment_clean", [{"segments": [4, 2], "repeat": 2}]),
    ]
    assert not [c for c in calls if c.data.get("command") == SEQUENCE_COMMAND]
    assert _runner(hass).pending(1) is None
    assert _runner(hass).status(1) is None


def _cleaning_calls(calls):
    return [
        call
        for call in calls
        if call.service == "start" or call.data.get("command") == "app_segment_clean"
    ]


@pytest.mark.parametrize(
    "problem", ["old_record", "future_record", "foreign_record", "no_record_error", "replacement"]
)
async def test_unproven_record_never_mops(hass: HomeAssistant, setup, hass_ws_client, problem):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    started = dt_util.parse_datetime(runner.pending(1)["started_at"])
    _robot(hass, "cleaning", cleaning=True)
    await runner.async_evaluate(started + timedelta(seconds=2))
    _robot(hass, "docked")
    if problem == "old_record":
        _record(coordinator, started - timedelta(minutes=1), started - timedelta(seconds=1))
    elif problem == "future_record":
        _record(coordinator, started + timedelta(seconds=1), started + timedelta(hours=2))
    elif problem == "foreign_record":
        _record(coordinator, started + timedelta(minutes=5), started + timedelta(minutes=8))
    elif problem == "replacement":
        _record(coordinator, started + timedelta(seconds=45), started + timedelta(minutes=8))
    else:
        _record(
            coordinator, started + timedelta(seconds=1), started + timedelta(minutes=8), error=None
        )
    calls.clear()
    await runner.async_evaluate(started + timedelta(minutes=12))
    assert not _cleaning_calls(calls)


@pytest.mark.parametrize(
    "missing",
    [
        "battery",
        "nan_battery",
        "unavailable_dock_error",
        "run_flag",
        "raw_active",
        "mop_option",
        "water_option",
    ],
)
async def test_mop_requires_known_readiness_and_selected_settings(
    hass: HomeAssistant, setup, hass_ws_client, missing
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    if missing == "battery":
        _robot(hass, battery=None)
    elif missing == "nan_battery":
        _robot(hass, battery=float("nan"))
    elif missing == "unavailable_dock_error":
        hass.states.async_set("sensor.robot_b_dock_error", "unavailable")
    elif missing == "run_flag":
        hass.states.async_remove(IN_CLEANING)
    elif missing == "raw_active":
        hass.states.async_remove(IN_CLEANING)
        coordinator.properties_api.status.in_cleaning = 3
    elif missing == "mop_option":
        hass.states.async_set("select.robot_b_mode", "vacuum", {"options": ["vacuum"]})
    else:
        hass.states.async_set("select.robot_b_water", "low", {"options": ["low"]})
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert not _cleaning_calls(calls)


@pytest.mark.parametrize("interruption", ["cancel", "error", "ha_stop", "quiet", "unknown_quiet"])
async def test_mop_preparation_cannot_outlive_interruption(
    hass: HomeAssistant, setup, hass_ws_client, interruption, monkeypatch
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    if interruption in ("quiet", "unknown_quiet"):
        scheduler, schedule, _notes = await _scheduled(hass)
        assert (await scheduler.async_run_now(schedule["id"]))["started"]
    else:
        assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    applying, release = asyncio.Event(), asyncio.Event()

    async def apply(call: ServiceCall) -> None:
        applying.set()
        await release.wait()
        target = call.data["entity_id"]
        if not isinstance(target, str):
            target = target[0]
        hass.states.async_set(target, call.data["option"], hass.states.get(target).attributes)

    async def stop(_call: ServiceCall) -> None:
        pass

    hass.services.async_register("select", "select_option", apply)
    hass.services.async_register("vacuum", "stop", stop)
    calls.clear()
    runner = _runner(hass)
    evaluating = asyncio.create_task(runner.async_evaluate(ended + timedelta(minutes=1)))
    await asyncio.wait_for(applying.wait(), timeout=2)
    cancel = None
    if interruption == "cancel":
        cancel = asyncio.create_task(runner.async_cancel(1, "user"))
        await asyncio.sleep(0)
    elif interruption == "error":
        hass.states.async_set("sensor.robot_b_error", "wheels_jammed")
    elif interruption == "quiet":
        monkeypatch.setattr(scheduler, "quiet_now", lambda _now: True)
    elif interruption == "unknown_quiet":
        monkeypatch.setitem(hass.data[DOMAIN], "robot_scheduler", None)
    else:
        await hass.services.async_call(
            "vacuum", "stop", target={"entity_id": "vacuum.robot_b"}, blocking=True
        )
    release.set()
    await asyncio.wait_for(evaluating, timeout=3)
    if interruption == "unknown_quiet":
        hass.data[DOMAIN]["robot_scheduler"] = scheduler
    if cancel is not None:
        await cancel
    assert not _cleaning_calls(calls)


async def test_two_windows_cannot_arm_a_second_phase_during_the_first_dispatch(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    entered, release = asyncio.Event(), asyncio.Event()
    dispatches = []

    async def dispatch(call: ServiceCall) -> None:
        dispatches.append(call.data["params"][0]["segments"])
        entered.set()
        await release.wait()

    hass.services.async_register("vacuum", "send_command", dispatch)
    first = asyncio.create_task(_start(hass, hass_ws_client))
    await asyncio.wait_for(entered.wait(), timeout=2)
    second = asyncio.create_task(_start(hass, hass_ws_client, rooms=[2]))
    try:
        await asyncio.sleep(0.1)
        assert dispatches == [[4, 2]]
    finally:
        release.set()
        _first_result, second_result = await asyncio.gather(first, second)
    assert dispatches == [[4, 2]]
    assert not second_result["success"]
    assert _runner(hass).pending(1) is None


async def test_new_start_cancels_mop_before_waiting_for_rooms(
    hass: HomeAssistant, setup, hass_ws_client
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    entered, release = asyncio.Event(), asyncio.Event()

    async def known_rooms(_vacuum):
        entered.set()
        await release.wait()
        return {2}

    calls.clear()
    starting = asyncio.create_task(
        presets_mod.async_start_cleaning(
            hass,
            BINDINGS,
            1,
            presets_mod.PresetStore(hass),
            rooms=[2],
            settings={"mode": "vacuum"},
            known_rooms=known_rooms,
        )
    )
    await asyncio.wait_for(entered.wait(), timeout=2)
    try:
        await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
        assert not _cleaning_calls(calls)
    finally:
        release.set()
        result = await starting
    assert result["started"]


async def test_selected_map_change_cancels_waiting_mop(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    map_entity = "select.robot_b_map"
    runner = _runner(hass)
    runner._bindings = lambda: {**BINDINGS, "robot1_selected_map": map_entity}
    hass.states.async_set(map_entity, "map_a")
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, battery=10)
    await runner.async_evaluate(ended + timedelta(minutes=1))
    hass.states.async_set(map_entity, "map_b")
    _robot(hass)
    calls.clear()
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)


def test_storage_drops_pending_without_original_cleaning_selection():
    pending = {
        "id": "synthetic",
        "started_at": dt_util.utcnow().isoformat(),
        "phase": "vacuum",
        "source": "manual",
        "vacuum": "vacuum.robot_b",
        "settings": {"mode": "mop", "water": "high", "passes": 2},
    }
    data = two_phase_mod.normalize_data({"robots": {"1": {"pending": pending}}})
    assert data["robots"]["1"]["pending"] is None


async def test_status_in_history_payload_and_user_cancel(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    client = await hass_ws_client(hass)
    res = await _ws(client, {"type": "homebrain/robots/history"})
    assert res["result"]["robots"]["1"]["two_phase"] == {"state": "vacuum"}
    calls.clear()
    res = await _ws(client, {"type": "homebrain/robots/two_phase/cancel", "slot": 1})
    assert res["result"] == {"cancelled": True}
    assert calls == []  # nothing sent to the robot
    res = await _ws(client, {"type": "homebrain/robots/history"})
    assert res["result"]["robots"]["1"]["two_phase"] is None  # own action: no note


async def test_mid_run_dock_visit_does_not_mop(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    calls.clear()
    pending = _runner(hass).pending(1)
    begin = dt_util.parse_datetime(pending.get("sent_at") or pending["started_at"]).replace(
        microsecond=0
    )
    _robot(hass, "cleaning", cleaning=True)
    _record(coordinator, begin, None)  # open record of this run
    now = dt_util.utcnow()
    await _runner(hass).async_evaluate(now)
    # Docked to wash the mop / recharge: the run flag stays on, the record stays open.
    _robot(hass, "docked", cleaning=True, battery=15)
    for minutes in (5, 30, 90):
        await _runner(hass).async_evaluate(now + timedelta(minutes=minutes))
    _robot(hass, "docked", cleaning=True, battery=95)
    await _runner(hass).async_evaluate(now + timedelta(minutes=120))
    assert calls == []
    assert _runner(hass).status(1) == {"state": "vacuum"}


async def test_battery_wait_then_mop(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, "docked", battery=20)
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    await _runner(hass).async_evaluate(ended + timedelta(minutes=60))
    assert calls == []
    assert _runner(hass).status(1) == {"state": "waiting"}
    _robot(hass, "docked", battery=35)
    await _runner(hass).async_evaluate(ended + timedelta(minutes=90))
    assert _trace(calls)[0] == ("mode", "mop")


async def test_failed_phase1_start_leaves_nothing_pending(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    _mock_services(hass, fail_start=True)
    res = await _start(hass, hass_ws_client)
    assert not res["success"]
    assert _runner(hass).pending(1) is None


async def test_completion_unknown_does_not_mop(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    pending = _runner(hass).pending(1)
    begin = dt_util.parse_datetime(pending["sent_at"]).replace(microsecond=0)
    _robot(hass, "cleaning", cleaning=True)
    await _runner(hass).async_evaluate()
    ended = begin + timedelta(minutes=30)
    _record(coordinator, begin, ended, complete=None)
    _robot(hass, "docked")
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(seconds=1))
    assert calls == []
    status = _runner(hass).status(1)
    assert status["state"] == "cancelled"
    assert status["reason"] == "completion_unknown"


async def test_no_record_at_all_does_not_mop(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    calls.clear()
    now = dt_util.utcnow()
    _robot(hass, "cleaning", cleaning=True)
    await _runner(hass).async_evaluate(now)
    _robot(hass, "docked")
    await _runner(hass).async_evaluate(now + timedelta(minutes=30))
    assert _runner(hass).pending(1) is not None  # idle clock starts now
    await _runner(hass).async_evaluate(now + timedelta(minutes=46))
    assert calls == []
    assert _runner(hass).status(1)["reason"] == "completion_unknown"


# --- cancel reasons ---------------------------------------------------------------------


def _pending(started, **extra) -> dict[str, Any]:
    return {
        "started_at": started.isoformat(),
        "sent_at": started.isoformat(),
        "ended_at": None,
        "idle_since": None,
        "rested": False,
        "active_at": started.isoformat(),
        "source": "manual",
        **extra,
    }


def _obs(**extra) -> dict[str, Any]:
    return {
        "running": False,
        "robot_error": False,
        "dock_error": False,
        "record": None,
        "ready": None,
        **extra,
    }


@pytest.mark.parametrize(
    ("pending_extra", "obs_extra", "offset", "quiet", "expected"),
    [
        ({}, {"robot_error": True}, 1, False, ("cancel", "robot_error")),
        ({}, {"dock_error": True}, 1, False, ("cancel", "dock_error")),
        ({}, {"record": "early"}, 40, False, ("cancel", "ended_early")),
        ({}, {"record": "elsewhere"}, 60, False, ("cancel", "started_elsewhere")),
        ({}, {"record": "unknown"}, 40, False, ("cancel", "completion_unknown")),
        ({}, {"running": True}, 13 * 60, False, ("cancel", "timeout")),
        (
            {"ended": 10, "rested": True},
            {"running": True},
            30,
            False,
            ("cancel", "started_elsewhere"),
        ),
        ({"ended": 10}, {"running": True}, 30, False, ("wait", "busy")),
        ({"ended": 10}, {"ready": "battery"}, 4 * 60 + 11, False, ("cancel", "expired")),
        ({"ended": 10}, {}, 30, True, ("start", None)),  # manual run ignores quiet hours
        ({"ended": 10, "source": "schedule"}, {}, 30, True, ("cancel", "quiet_hours")),
        ({"ended": 10}, {"ready": "robot_error"}, 30, False, ("cancel", "robot_error")),
        ({"ended": 10}, {"ready": "battery"}, 30, False, ("wait", "battery")),
        ({"ended": 10}, {"running": None}, 30, False, ("wait", "unknown")),
        ({"ended": 10}, {"robot_error": None}, 30, False, ("wait", "unknown")),
        ({"ended": 10}, {"dock_error": None}, 30, False, ("wait", "unknown")),
        ({"ended": 10}, {"ready": "unavailable"}, 30, False, ("wait", "unknown")),
        ({"ended": 10, "source": "schedule"}, {}, 30, None, ("wait", "unknown")),
        ({"ended": 10}, {"record": None}, 30, False, ("wait", "unknown")),
        ({"ended": 10}, {"running": None}, 4 * 60 + 11, False, ("cancel", "expired")),
        ({"ended": 10}, {"ready": "not_docked"}, 30, False, ("cancel", "completion_unknown")),
        ({"ended": 10}, {"record": "ours"}, 30, False, ("start", None)),
    ],
)
def test_decide(pending_extra, obs_extra, offset, quiet, expected):
    started = dt_util.utcnow()
    extra = dict(pending_extra)
    if "ended" in extra:
        extra["ended_at"] = (started + timedelta(minutes=extra.pop("ended"))).isoformat()
    records = {
        "early": {"begin": started, "end": started + timedelta(minutes=5), "complete": False},
        "unknown": {"begin": started, "end": started + timedelta(minutes=5), "complete": None},
        "elsewhere": {"begin": started + timedelta(minutes=30), "end": None, "complete": None},
        "ours": {"begin": started, "end": started + timedelta(minutes=10), "complete": True},
    }
    obs = _obs(**obs_extra)
    if "ended_at" in extra and "record" not in obs_extra:
        obs["record"] = records["ours"]
    if isinstance(obs["record"], str):
        obs["record"] = records[obs["record"]]
    assert decide(_pending(started, **extra), obs, started + timedelta(minutes=offset), quiet) == (
        expected
    )


async def test_robot_error_cancels(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    calls.clear()
    hass.states.async_set("sensor.robot_b_error", "main_brush_jammed")
    await _runner(hass).async_evaluate()
    assert calls == []
    assert _runner(hass).status(1)["reason"] == "robot_error"


async def test_stop_from_homebrain_cancels(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    client = await hass_ws_client(hass)
    res = await _ws(
        client, {"type": "homebrain/robots/two_phase/cancel", "slot": 1, "reason": "stop"}
    )
    assert res["result"]["cancelled"] is True
    assert _runner(hass).pending(1) is None


async def test_new_homebrain_start_cancels(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    first = _runner(hass).pending(1)["id"]
    client = await hass_ws_client(hass)
    res = await _ws(
        client,
        {"type": "homebrain/robots/start", "slot": 1, "rooms": [1], "settings": {"mode": "mop"}},
    )
    assert res["success"], res
    assert _runner(hass).pending(1) is None
    calls.clear()
    await _phase1_done_without_pending(hass, coordinator)
    assert calls == []
    # A new pair can start once its record cannot overlap the first start window.
    _runner(hass)._data["robots"]["1"]["last_sent_at"] = (
        dt_util.utcnow() - timedelta(minutes=2)
    ).isoformat()
    assert (await _start(hass, hass_ws_client))["success"]
    assert _runner(hass).pending(1)["id"] != first


async def _phase1_done_without_pending(hass, coordinator):
    begin = dt_util.utcnow()
    _record(coordinator, begin, begin + timedelta(minutes=5))
    _robot(hass, "docked")
    await _runner(hass).async_evaluate(begin + timedelta(minutes=10))


async def test_started_elsewhere_after_phase1_cancels(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, "docked", battery=10)  # waits for the battery, at rest
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    calls.clear()
    _robot(hass, "cleaning", cleaning=True)  # someone started the robot in the vendor app
    await _runner(hass).async_evaluate(ended + timedelta(minutes=20))
    assert calls == []
    assert _runner(hass).status(1)["reason"] == "started_elsewhere"


async def test_expired_after_four_hours(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, "docked", battery=10)
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    _robot(hass, "docked", battery=90)
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(hours=4, minutes=1))
    assert calls == []
    assert _runner(hass).status(1)["reason"] == "expired"


# --- exactly once across restarts -------------------------------------------------------


async def test_restart_before_phase2_resumes_under_the_rules(
    hass: HomeAssistant, setup, hass_ws_client
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    await _runner(hass).async_stop()
    fresh = TwoPhaseRunner(hass, lambda: BINDINGS)
    hass.data[DOMAIN]["robot_two_phase"] = fresh
    await fresh.async_data()
    assert fresh.pending(1)["phase"] == "vacuum"
    ended = await _phase1_done(hass, coordinator)
    calls.clear()
    await fresh.async_evaluate(ended + timedelta(minutes=1))
    assert _trace(calls)[0] == ("mode", "mop")
    await fresh.async_stop()


async def test_paused_robot_after_restart_cancels_pending_mop(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    await _runner(hass).async_stop()
    _robot(hass, "paused", cleaning=True)
    fresh = TwoPhaseRunner(hass, lambda: BINDINGS)
    hass.data[DOMAIN]["robot_two_phase"] = fresh
    await fresh.async_data()
    calls.clear()
    await fresh.async_evaluate()
    assert not _cleaning_calls(calls)
    assert fresh.status(1)["reason"] == "paused"


async def test_restart_after_phase2_start_never_mops_twice(
    hass: HomeAssistant, setup, hass_ws_client, hass_storage
):
    coordinator = _install(hass)
    _states(hass)
    snapshot: list[Any] = []

    def on_start(call: ServiceCall) -> None:
        data = hass_storage["homebrain.robot_two_phase"]["data"]
        if data["robots"]["1"]["pending"]["phase"] == "mop_starting":
            import copy  # noqa: PLC0415

            snapshot.append(copy.deepcopy(hass_storage["homebrain.robot_two_phase"]))

    calls = _mock_services(hass, on_start=on_start)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert snapshot, "phase saved as mop_starting before the start command"
    # HA dies right after sending the mop start: the store still says mop_starting.
    await _runner(hass).async_stop()
    hass_storage["homebrain.robot_two_phase"] = snapshot[0]
    calls.clear()
    fresh = TwoPhaseRunner(hass, lambda: BINDINGS)
    hass.data[DOMAIN]["robot_two_phase"] = fresh
    await fresh.async_start()
    await fresh.async_evaluate(ended + timedelta(minutes=5))
    assert calls == []
    assert fresh.pending(1) is None
    assert fresh.status(1)["reason"] == "restart"
    await fresh.async_stop()


# --- schedules + quiet hours ------------------------------------------------------------


async def _scheduled(hass: HomeAssistant):
    scheduler = hass.data[DOMAIN]["robot_scheduler"]
    await scheduler.async_set_quiet("00:00", "00:00")  # no quiet hours unless a test sets them
    schedule = await scheduler.async_save(
        {
            "name": "Synteticky",
            "slot": 1,
            "days": [0, 1, 2, 3, 4, 5, 6],
            "time": "23:59",  # never due while the test runs
            "rooms": [4],
            "settings": {"mode": "vac_then_mop", "water": "high"},
        },
        dt_util.now().replace(hour=11, minute=0),
    )
    notes: list[str] = []

    async def notify(_schedule, message):
        notes.append(message)

    scheduler._notify = notify
    return scheduler, schedule, notes


async def test_schedule_counts_as_one_run(hass: HomeAssistant, setup):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    scheduler, schedule, notes = await _scheduled(hass)
    result = await scheduler.async_run_now(schedule["id"])
    assert result["started"]
    run_id = result["run"]["id"]
    pending = _runner(hass).pending(1)
    assert pending["source"] == "schedule"
    assert pending["run_id"] == run_id
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, "docked", battery=10)
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    # Phase 1 is over, the run is not: no success yet, the robot's next job waits.
    await scheduler.async_tick(dt_util.now() + timedelta(minutes=15))
    run = next(r for r in (await scheduler.async_data())["runs"] if r["id"] == run_id)
    assert run["result"] == "started"
    assert 1 in scheduler.active_slots()
    assert scheduler._mop_pending(1)
    _robot(hass, "docked", battery=90)
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=5))
    assert _trace(calls)[0] == ("mode", "mop")
    _robot(hass, "cleaning", cleaning=True)
    await scheduler.async_tick(dt_util.now() + timedelta(minutes=16))
    _robot(hass, "docked")
    await scheduler.async_tick(dt_util.now() + timedelta(minutes=17))
    run = next(r for r in (await scheduler.async_data())["runs"] if r["id"] == run_id)
    assert run["result"] == "ok"
    assert notes == []


async def test_scheduled_mop_watch_survives_restart(hass: HomeAssistant, setup):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    scheduler, schedule, _notes = await _scheduled(hass)
    result = await scheduler.async_run_now(schedule["id"])
    run_id = result["run"]["id"]
    await scheduler.async_stop()
    await _runner(hass).async_stop()
    fresh_runner = TwoPhaseRunner(hass, lambda: BINDINGS)
    fresh_scheduler = RobotScheduler(hass, lambda: BINDINGS, scheduler._options, scheduler._presets)
    hass.data[DOMAIN].update(robot_scheduler=fresh_scheduler, robot_two_phase=fresh_runner)
    await fresh_runner.async_data()
    await fresh_scheduler.async_data()
    ended = await _phase1_done(hass, coordinator)
    calls.clear()
    await fresh_runner.async_evaluate(ended + timedelta(minutes=1))
    assert _cleaning_calls(calls)
    assert 1 in fresh_scheduler.active_slots()
    _robot(hass, "cleaning", cleaning=True)
    await fresh_scheduler.async_tick(ended + timedelta(minutes=2))
    _robot(hass, "docked", cleaning=True)
    await fresh_scheduler.async_tick(ended + timedelta(minutes=3))
    assert 1 in fresh_scheduler.active_slots()
    _robot(hass, "docked")
    await fresh_scheduler.async_tick(ended + timedelta(minutes=4))
    run = next(run for run in (await fresh_scheduler.async_data())["runs"] if run["id"] == run_id)
    assert run["result"] == "ok"


async def test_restored_pending_phase_blocks_first_scheduler_tick(hass: HomeAssistant, setup):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    scheduler, schedule, _notes = await _scheduled(hass)
    assert (await scheduler.async_run_now(schedule["id"]))["started"]
    pending_id = _runner(hass).pending(1)["id"]
    now = dt_util.now().replace(second=0, microsecond=0)
    queued = await scheduler.async_save(
        {
            "name": "Další test",
            "slot": 1,
            "days": [now.weekday()],
            "time": now.strftime("%H:%M"),
            "rooms": [6],
        }
    )
    data = await scheduler.async_data()
    data["pending"].append(
        {
            "schedule_id": queued["id"],
            "occurrence": now.isoformat(),
            "next_try": now.isoformat(),
            "attempts": 0,
            "reason": None,
        }
    )
    await scheduler._save()
    calls.clear()
    assert await hass.config_entries.async_reload(setup.entry_id)
    await hass.async_block_till_done()
    assert not _cleaning_calls(calls)
    assert _runner(hass).pending(1)["id"] == pending_id


async def test_schedule_never_reports_phase_one_start_if_robot_did_not_start(
    hass: HomeAssistant, setup, monkeypatch
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    scheduler, schedule, _notes = await _scheduled(hass)

    async def mismatch(*_args, **_kwargs):
        return True

    monkeypatch.setattr(presets_mod, "_settle_after_apply", mismatch)
    result = await scheduler.async_run_now(schedule["id"])
    assert result["started"] is False
    assert result["run"]["result"] == "failed"
    assert not _cleaning_calls(calls)


async def test_scheduled_mop_never_in_quiet_hours(hass: HomeAssistant, setup):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    scheduler, schedule, notes = await _scheduled(hass)
    result = await scheduler.async_run_now(schedule["id"])
    ended = await _phase1_done(hass, coordinator)
    local = dt_util.as_local(ended)
    start = (local - timedelta(hours=1)).strftime("%H:%M")
    end = (local + timedelta(hours=3)).strftime("%H:%M")
    await scheduler.async_set_quiet(start, end)
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert calls == []
    assert _runner(hass).status(1)["reason"] == "quiet_hours"
    run = next(r for r in (await scheduler.async_data())["runs"] if r["id"] == result["run"]["id"])
    assert (run["result"], run["reason"]) == ("failed", "mop_quiet_hours")
    assert len(notes) == 1
    assert "nočního klidu" in notes[0]


async def test_manual_mop_may_continue_in_quiet_hours(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    local = dt_util.as_local(ended)
    scheduler = hass.data[DOMAIN]["robot_scheduler"]
    await scheduler.async_set_quiet(
        (local - timedelta(hours=1)).strftime("%H:%M"),
        (local + timedelta(hours=3)).strftime("%H:%M"),
    )
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert _trace(calls)[0] == ("mode", "mop")


def test_storage_drops_malformed_and_keeps_valid():
    started = dt_util.utcnow().isoformat()
    data = two_phase_mod.normalize_data(
        {
            "robots": {
                "1": {
                    "pending": {
                        "started_at": started,
                        "phase": "vacuum",
                        "source": "manual",
                        "vacuum": "vacuum.robot_b",
                        "rooms": [3],
                        "settings": {
                            "mode": "mop",
                            "water": "high",
                            "fan": None,
                            "route": None,
                            "passes": 1,
                        },
                    },
                    "cancelled": {"reason": "nonsense", "at": started},
                },
                "2": {"pending": {"phase": "vacuum"}},
                "9": {"pending": {}},
            }
        }
    )
    assert data["robots"]["1"]["pending"]["rooms"] == [3]
    assert data["robots"]["1"]["pending"]["settings"]["fan"] is None
    assert data["robots"]["1"]["cancelled"] is None
    assert data["robots"]["2"]["pending"] is None
    assert "9" not in data["robots"]


# --- unknown means wait (r6) -------------------------------------------------------------

MAP_ENTITY = "select.robot_b_map"


async def _waiting_with_map(hass, hass_ws_client, *, scheduled: bool = False):
    """Phase 1 done, the mop phase waits for the battery; the robot has a selected-map binding."""
    coordinator = _install(hass)
    _states(hass)
    runner = _runner(hass)
    runner._bindings = lambda: {**BINDINGS, "robot1_selected_map": MAP_ENTITY}
    hass.states.async_set(MAP_ENTITY, "map_a")
    calls = _mock_services(hass)
    if scheduled:
        scheduler, schedule, _notes = await _scheduled(hass)
        assert (await scheduler.async_run_now(schedule["id"]))["started"]
    else:
        assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, battery=10)
    await runner.async_evaluate(ended + timedelta(minutes=1))
    assert runner.status(1) == {"state": "waiting"}
    _robot(hass)
    calls.clear()
    return coordinator, calls, ended


def _make_unknown(hass, coordinator, what: str, monkeypatch) -> None:
    if what in ("map_unknown", "map_unavailable"):
        hass.states.async_set(MAP_ENTITY, what.removeprefix("map_"))
    elif what == "capability":
        features = coordinator.properties_api.device_features
        features.is_clean_then_mop_mode_supported = None
    elif what == "vacuum_unavailable":
        hass.states.async_set("vacuum.robot_b", "unavailable")
    elif what == "run_flag":
        hass.states.async_set(IN_CLEANING, "unavailable")
    elif what == "robot_error":
        hass.states.async_set("sensor.robot_b_error", "unavailable")
    elif what == "dock_error":
        hass.states.async_set("sensor.robot_b_dock_error", "unknown")
    elif what == "battery":
        _robot(hass, battery=None)
    elif what == "quiet":
        monkeypatch.setattr(_runner(hass), "_quiet", lambda _now: None)
    elif what == "record":
        coordinator.properties_api.clean_summary.last_clean_record = None


UNKNOWNS = [
    "map_unknown",
    "map_unavailable",
    "capability",
    "vacuum_unavailable",
    "run_flag",
    "robot_error",
    "dock_error",
    "battery",
    "quiet",
    "record",
]


@pytest.mark.parametrize("what", UNKNOWNS)
async def test_short_unknown_waits_then_mops(
    hass: HomeAssistant, setup, hass_ws_client, what, monkeypatch
):
    scheduled = what == "quiet"
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client, scheduled=scheduled)
    record = coordinator.properties_api.clean_summary.last_clean_record
    _make_unknown(hass, coordinator, what, monkeypatch)
    runner = _runner(hass)
    await runner.async_evaluate(ended + timedelta(minutes=2))
    await runner.async_evaluate(ended + timedelta(minutes=30))
    assert not _cleaning_calls(calls)
    assert runner.status(1) == {"state": "waiting"}
    # Known again: everything is in place, the mop phase starts.
    _states(hass)
    hass.states.async_set(MAP_ENTITY, "map_a")
    coordinator.properties_api.device_features.is_clean_then_mop_mode_supported = False
    coordinator.properties_api.clean_summary.last_clean_record = record
    monkeypatch.undo()
    await runner.async_evaluate(ended + timedelta(minutes=31))
    assert _trace(calls)[0] == ("mode", "mop")
    assert runner.pending(1) is None


@pytest.mark.parametrize("what", ["map_unknown", "capability", "vacuum_unavailable", "record"])
async def test_lasting_unknown_still_expires(
    hass: HomeAssistant, setup, hass_ws_client, what, monkeypatch
):
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client)
    _make_unknown(hass, coordinator, what, monkeypatch)
    runner = _runner(hass)
    await runner.async_evaluate(ended + timedelta(hours=3))
    assert runner.status(1) == {"state": "waiting"}
    await runner.async_evaluate(ended + timedelta(hours=4, minutes=1))
    assert not _cleaning_calls(calls)
    assert runner.status(1)["reason"] == "expired"


async def test_unknown_map_during_phase1_still_times_out(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    runner = _runner(hass)
    runner._bindings = lambda: {**BINDINGS, "robot1_selected_map": MAP_ENTITY}
    hass.states.async_set(MAP_ENTITY, "map_a")
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    started = dt_util.parse_datetime(runner.pending(1)["started_at"])
    calls.clear()
    _robot(hass, "cleaning", cleaning=True)
    hass.states.async_set(MAP_ENTITY, "unavailable")
    await runner.async_evaluate(started + timedelta(hours=1))
    assert runner.status(1) == {"state": "vacuum"}
    await runner.async_evaluate(started + timedelta(hours=12, minutes=1))
    assert not _cleaning_calls(calls)
    assert runner.status(1)["reason"] == "timeout"


@pytest.mark.parametrize("what", ["map", "capability", "vacuum"])
async def test_proven_other_robot_map_or_capability_cancels(
    hass: HomeAssistant, setup, hass_ws_client, what
):
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client)
    runner = _runner(hass)
    if what == "map":
        hass.states.async_set(MAP_ENTITY, "map_b")
    elif what == "capability":
        coordinator.properties_api.device_features.is_clean_then_mop_mode_supported = True
    else:
        runner._bindings = lambda: {
            **BINDINGS,
            "robot1_vacuum": "vacuum.robot_other",
            "robot1_selected_map": MAP_ENTITY,
        }
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)
    assert runner.pending(1) is None
    assert runner.status(1)["reason"] == "completion_unknown"


async def test_unknown_map_blocks_mop_start_at_the_last_check(
    hass: HomeAssistant, setup, hass_ws_client
):
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client)
    runner = _runner(hass)

    async def apply(call: ServiceCall) -> None:
        calls.append(call)
        target = call.data["entity_id"]
        target = target if isinstance(target, str) else target[0]
        hass.states.async_set(target, call.data["option"], hass.states.get(target).attributes)
        hass.states.async_set(MAP_ENTITY, "unavailable")  # reload right before the start

    hass.services.async_register("select", "select_option", apply)
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)


# --- wait right before the mop start (r6) ------------------------------------------------


@pytest.mark.parametrize("what", ["battery", "busy", "map"])
async def test_wait_at_the_last_check_returns_to_waiting(
    hass: HomeAssistant, setup, hass_ws_client, hass_storage, what
):
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client)
    runner = _runner(hass)

    async def apply(call: ServiceCall) -> None:
        calls.append(call)
        target = call.data["entity_id"]
        target = target if isinstance(target, str) else target[0]
        hass.states.async_set(target, call.data["option"], hass.states.get(target).attributes)
        if what == "battery":
            _robot(hass, battery=10)
        elif what == "busy":
            runner.pending(1)["rested"] = False  # still the end of phase 1
            _robot(hass, "cleaning", cleaning=True)
        else:
            hass.states.async_set(MAP_ENTITY, "unavailable")

    hass.services.async_register("select", "select_option", apply)
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)
    pending = runner.pending(1)
    assert pending is not None and pending["phase"] == "vacuum"
    assert runner.status(1) == {"state": "waiting"}
    stored = hass_storage["homebrain.robot_two_phase"]["data"]["robots"]["1"]
    assert stored["pending"]["phase"] == "vacuum"
    assert stored["cancelled"] is None
    # Next tick: all known and ready, the mop phase starts once.
    calls = _mock_services(hass)
    _states(hass)
    hass.states.async_set(MAP_ENTITY, "map_a")
    await runner.async_evaluate(ended + timedelta(minutes=3))
    assert len(_cleaning_calls(calls)) == 1
    assert runner.pending(1) is None


async def test_failed_dispatch_never_returns_to_waiting(hass: HomeAssistant, setup, hass_ws_client):
    coordinator, calls, ended = await _waiting_with_map(hass, hass_ws_client)
    runner = _runner(hass)

    async def dispatch(call: ServiceCall) -> None:
        calls.append(call)
        _robot(hass, battery=10)
        raise HomeAssistantError("robot offline")

    hass.services.async_register("vacuum", "send_command", dispatch)
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert runner.pending(1) is None
    assert runner.status(1)["reason"] == "mop_start_failed"


async def test_cancel_only_stores_known_reasons(hass: HomeAssistant, setup, hass_ws_client):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    async with runner._lock:
        await runner._cancel(1, "battery", dt_util.utcnow())
    assert runner._data["robots"]["1"]["cancelled"]["reason"] in two_phase_mod.REASONS


# --- a rejected new start keeps the waiting mop phase (r6) -------------------------------


def _new_start(hass, **kwargs):
    kwargs.setdefault("rooms", [2])
    kwargs.setdefault("settings", {"mode": "vacuum"})
    return presets_mod.async_start_cleaning(
        hass, BINDINGS, 1, presets_mod.PresetStore(hass), **kwargs
    )


async def _known_rooms(_vacuum):
    return {2, 4}


@pytest.mark.parametrize("problem", ["preset", "room", "mode", "rooms_raise"])
async def test_rejected_new_start_keeps_waiting_mop(
    hass: HomeAssistant, setup, hass_ws_client, problem
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, battery=10)
    runner = _runner(hass)
    await runner.async_evaluate(ended + timedelta(minutes=1))
    _robot(hass)
    calls.clear()

    async def raising_rooms(_vacuum):
        raise HomeAssistantError("map not loaded")

    kwargs: dict[str, Any] = {"known_rooms": _known_rooms}
    if problem == "preset":
        kwargs["preset_id"] = "0123456789ab"
    elif problem == "room":
        kwargs["rooms"] = [99]
    elif problem == "mode":
        kwargs["settings"] = {"mode": "vac_then_mop"}
        hass.states.async_set("select.robot_b_mode", "vacuum", {"options": ["vacuum", "mop"]})
        coordinator.properties_api.device_features.is_clean_then_mop_mode_supported = None
    else:
        kwargs["known_rooms"] = raising_rooms
    with pytest.raises((presets_mod.PresetError, HomeAssistantError)):
        await _new_start(hass, **kwargs)
    assert not _cleaning_calls(calls)
    assert runner.status(1) == {"state": "waiting"}
    hass.states.async_set("select.robot_b_mode", "vacuum", {"options": MODES})
    coordinator.properties_api.device_features.is_clean_then_mop_mode_supported = False
    await runner.async_evaluate(ended + timedelta(minutes=2))  # hold released
    assert _trace(calls)[0] == ("mode", "mop")


async def test_recently_dispatched_rejection_still_cancels(
    hass: HomeAssistant, setup, hass_ws_client
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    with pytest.raises(presets_mod.PresetError):
        await _new_start(hass, settings={"mode": "vac_then_mop"}, known_rooms=_known_rooms)
    assert _runner(hass).pending(1) is None
    # Neither the old mop phase nor the new run goes on: the panel says so.
    assert _runner(hass).status(1)["reason"] == "new_start_failed"


async def test_hold_blocks_mop_already_in_preparation(hass: HomeAssistant, setup, hass_ws_client):
    """A new start arrives while _start_mop applies settings: no START; rejected → mop later."""
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    applying, release = asyncio.Event(), asyncio.Event()
    rooms_entered, rooms_release = asyncio.Event(), asyncio.Event()

    async def apply(call: ServiceCall) -> None:
        calls.append(call)
        applying.set()
        await release.wait()
        target = call.data["entity_id"]
        target = target if isinstance(target, str) else target[0]
        hass.states.async_set(target, call.data["option"], hass.states.get(target).attributes)

    async def slow_rooms(_vacuum):
        rooms_entered.set()
        await rooms_release.wait()
        return {2}

    hass.services.async_register("select", "select_option", apply)
    calls.clear()
    runner = _runner(hass)
    evaluating = asyncio.create_task(runner.async_evaluate(ended + timedelta(minutes=1)))
    await asyncio.wait_for(applying.wait(), timeout=2)
    starting = asyncio.create_task(_new_start(hass, rooms=[99], known_rooms=slow_rooms))
    try:
        await asyncio.wait_for(rooms_entered.wait(), timeout=2)
        release.set()
        await asyncio.wait_for(evaluating, timeout=3)
        assert not _cleaning_calls(calls)
        assert runner.status(1) == {"state": "waiting"}
    finally:
        release.set()
        rooms_release.set()
        await asyncio.wait({evaluating, starting}, timeout=3)
    with pytest.raises(presets_mod.PresetError):
        await starting
    calls.clear()
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert len(_cleaning_calls(calls)) == 1


async def test_two_concurrent_new_starts_release_their_holds(
    hass: HomeAssistant, setup, hass_ws_client
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, battery=10)
    runner = _runner(hass)
    await runner.async_evaluate(ended + timedelta(minutes=1))
    _robot(hass)
    calls.clear()
    gates = [asyncio.Event(), asyncio.Event()]
    entered = [asyncio.Event(), asyncio.Event()]

    def rooms(i):
        async def known(_vacuum):
            entered[i].set()
            await gates[i].wait()
            if i == 1:
                raise HomeAssistantError("map not loaded")
            return {2}

        return known

    first = asyncio.create_task(_new_start(hass, rooms=[99], known_rooms=rooms(0)))
    second = asyncio.create_task(_new_start(hass, rooms=[2], known_rooms=rooms(1)))
    await asyncio.wait_for(asyncio.gather(entered[0].wait(), entered[1].wait()), timeout=2)
    gates[0].set()
    with pytest.raises(presets_mod.PresetError):
        await first
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)  # the second request still holds it
    gates[1].set()
    with pytest.raises(HomeAssistantError):
        await second
    await runner.async_evaluate(ended + timedelta(minutes=3))
    assert _trace(calls)[0] == ("mode", "mop")


# --- who stopped it: silent own action vs. visible cancel (r6) ---------------------------


def _robot_services(hass: HomeAssistant) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    async def handler(call: ServiceCall) -> None:
        calls.append(call)

    for service in ("stop", "return_to_base", "pause"):
        hass.services.async_register("vacuum", service, handler)
    return calls


def _count_cancels(runner: TwoPhaseRunner, monkeypatch) -> list[str]:
    reasons: list[str] = []
    original = runner._cancel

    async def counting(slot, reason, now):
        done = await original(slot, reason, now)
        if done:
            reasons.append(reason)
        return done

    monkeypatch.setattr(runner, "_cancel", counting)
    return reasons


async def test_homebrain_cancel_then_dock_stays_silent(
    hass: HomeAssistant, setup, hass_ws_client, monkeypatch
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    reasons = _count_cancels(runner, monkeypatch)
    client = await hass_ws_client(hass)
    # The panel sends the cancel first and the dock command right after, without waiting.
    await client.send_json_auto_id(
        {"type": "homebrain/robots/two_phase/cancel", "slot": 1, "reason": "stop"}
    )
    await client.send_json_auto_id(
        {
            "type": "call_service",
            "domain": "vacuum",
            "service": "return_to_base",
            "target": {"entity_id": "vacuum.robot_b"},
        }
    )
    for _ in range(2):
        assert (await client.receive_json())["success"]
    await hass.async_block_till_done()
    assert reasons == ["stop"]
    assert runner.status(1) is None


@pytest.mark.parametrize("service", ["stop", "return_to_base"])
async def test_stop_elsewhere_is_reported(
    hass: HomeAssistant, setup, hass_ws_client, service, monkeypatch
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    reasons = _count_cancels(runner, monkeypatch)
    await hass.services.async_call(
        "vacuum", service, target={"entity_id": "vacuum.robot_b"}, blocking=True
    )
    await hass.async_block_till_done()
    assert reasons == ["stopped_elsewhere"]
    assert runner.status(1)["reason"] == "stopped_elsewhere"


@pytest.mark.parametrize("via", ["service_then_state", "state_only", "homebrain_service"])
async def test_pause_cancels_once_with_paused(
    hass: HomeAssistant, setup, hass_ws_client, via, monkeypatch
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    reasons = _count_cancels(runner, monkeypatch)
    if via == "homebrain_service":
        client = await hass_ws_client(hass)
        res = await _ws(
            client,
            {
                "type": "call_service",
                "domain": "vacuum",
                "service": "pause",
                "target": {"entity_id": "vacuum.robot_b"},
            },
        )
        assert res["success"]
    elif via == "service_then_state":
        await hass.services.async_call(
            "vacuum", "pause", target={"entity_id": "vacuum.robot_b"}, blocking=True
        )
    _robot(hass, "paused", cleaning=True)
    await hass.async_block_till_done()
    await runner.async_evaluate()
    assert reasons == ["paused"]
    assert runner.status(1)["reason"] == "paused"


async def test_scheduled_mop_cancelled_by_pause_is_notified(hass: HomeAssistant, setup):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    scheduler, schedule, notes = await _scheduled(hass)
    assert (await scheduler.async_run_now(schedule["id"]))["started"]
    await hass.services.async_call(
        "vacuum", "pause", target={"entity_id": "vacuum.robot_b"}, blocking=True
    )
    await hass.async_block_till_done()
    assert len(notes) == 1
    assert notes[0].endswith("vytírání se nespustilo – po pozastavení už robot nevytře.")


def test_every_reason_is_silent_or_worded():
    from custom_components.homebrain.robots import schedules  # noqa: PLC0415

    assert two_phase_mod.USER_REASONS == schedules.USER_CANCEL_REASONS
    for reason in two_phase_mod.REASONS:
        assert reason in two_phase_mod.USER_REASONS or reason in schedules.MOP_CANCEL_TEXT


# --- a service aimed at a device or area cancels only that robot (r7) --------------------


def _other_robot(hass: HomeAssistant) -> str:
    """A second, unbound robot device with its own vacuum; returns the device id."""
    entry = MockConfigEntry(domain="roborock", data={})
    entry.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("roborock", "synthetic-duid-3")}
    )
    er.async_get(hass).async_get_or_create(
        "vacuum",
        "roborock",
        "synthetic-vacuum-c",
        suggested_object_id="robot_c",
        config_entry=entry,
        device_id=device.id,
    )
    hass.states.async_set("vacuum.robot_c", "cleaning")
    return device.id


@pytest.mark.parametrize(
    ("target", "cancelled"),
    [
        ("own_device", True),
        ("other_device", False),
        ("own_area", True),
        ("other_area", False),
        ("unknown_device", True),  # cannot be resolved: cancel as before (safe side)
        ("unknown_area", True),
    ],
)
async def test_device_or_area_target_cancels_only_that_robot(
    hass: HomeAssistant, setup, hass_ws_client, target, cancelled
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    other = _other_robot(hass)
    devices = dr.async_get(hass)
    own = er.async_get(hass).async_get("vacuum.robot_b").device_id
    areas = ar.async_get(hass)
    hall, office = areas.async_create("Synthetic hall"), areas.async_create("Synthetic office")
    devices.async_update_device(own, area_id=hall.id)
    devices.async_update_device(other, area_id=office.id)
    assert (await _start(hass, hass_ws_client))["success"]
    service_target = {
        "own_device": {"device_id": own},
        "other_device": {"device_id": other},
        "own_area": {"area_id": hall.id},
        "other_area": {"area_id": office.id},
        "unknown_device": {"device_id": "0" * 32},
        "unknown_area": {"area_id": "synthetic_missing_area"},
    }[target]
    await hass.services.async_call("vacuum", "stop", target=service_target, blocking=True)
    await hass.async_block_till_done()
    runner = _runner(hass)
    if cancelled:
        assert runner.pending(1) is None
        assert runner.status(1)["reason"] == "stopped_elsewhere"
    else:
        assert runner.pending(1) is not None
        assert runner.status(1) == {"state": "vacuum"}


# --- a service aimed at an entity registry id (device actions) is recognised (r8) --------

_REASON_BY_SERVICE = {
    "pause": "paused",
    "stop": "stopped_elsewhere",
    "return_to_base": "stopped_elsewhere",
    "start": "started_elsewhere",
}


@pytest.mark.parametrize("service", list(_REASON_BY_SERVICE))
@pytest.mark.parametrize(
    ("target", "cancelled"),
    [
        ("own_registry_id", True),
        ("other_registry_id", False),
        ("unknown_registry_id", True),  # cannot be resolved: cancel as before (safe side)
    ],
)
async def test_registry_id_target_cancels_only_that_robot(
    hass: HomeAssistant, setup, hass_ws_client, service, target, cancelled
):
    _install(hass)
    _states(hass)
    _mock_services(hass)
    _robot_services(hass)
    _other_robot(hass)
    entities = er.async_get(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    entity_id = {
        "own_registry_id": entities.async_get("vacuum.robot_b").id,
        "other_registry_id": entities.async_get("vacuum.robot_c").id,
        "unknown_registry_id": "0" * 32,
    }[target]
    await hass.services.async_call("vacuum", service, {"entity_id": entity_id}, blocking=True)
    await hass.async_block_till_done()
    runner = _runner(hass)
    if cancelled:
        assert runner.pending(1) is None
        assert runner.status(1)["reason"] == _REASON_BY_SERVICE[service]
    else:
        assert runner.pending(1) is not None
        assert runner.status(1) == {"state": "vacuum"}


# --- a start refused because the robot is busy keeps the mop phase (r7) ------------------


def _after_dispatch_window(runner: TwoPhaseRunner) -> None:
    robot = runner._data["robots"]["1"]
    robot["last_sent_at"] = (dt_util.utcnow() - timedelta(minutes=2)).isoformat()


@pytest.mark.parametrize("robot_state", ["cleaning", "unknown_run"])
async def test_busy_robot_refuses_new_two_phase_start_and_keeps_mop(
    hass: HomeAssistant, setup, hass_ws_client, robot_state
):
    _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    if robot_state == "cleaning":
        _robot(hass, "cleaning", cleaning=True)
    else:
        _robot(hass)
        hass.states.async_set(IN_CLEANING, "unavailable")  # run flag unknown: never a start
    await runner.async_evaluate()
    _after_dispatch_window(runner)
    calls.clear()
    with pytest.raises(presets_mod.PresetError) as err:
        await _new_start(hass, settings={"mode": "vac_then_mop"}, known_rooms=_known_rooms)
    assert err.value.code == "not_ready"
    assert not _cleaning_calls(calls)
    assert runner.pending(1) is not None
    assert runner.status(1) == {"state": "vacuum"}


async def test_idle_robot_new_two_phase_start_still_replaces_mop(
    hass: HomeAssistant, setup, hass_ws_client
):
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    await _phase1_done(hass, coordinator)
    runner = _runner(hass)
    first = runner.pending(1)["id"]
    _after_dispatch_window(runner)
    calls.clear()
    result = await _new_start(hass, settings={"mode": "vac_then_mop"}, known_rooms=_known_rooms)
    assert result["two_phase"] is True
    assert runner.pending(1)["id"] != first
    assert len(_cleaning_calls(calls)) == 1


# --- findings of the independent review (r10) ---------------------------------------------


def _sent_ago(runner: TwoPhaseRunner, seconds: int):
    """Shift the command into the past (a frozen clock would stop the settle timers)."""
    pending = runner.pending(1)
    for key in ("started_at", "sent_at", "idle_since"):
        if pending[key]:
            moved = dt_util.parse_datetime(pending[key]) - timedelta(seconds=seconds)
            pending[key] = moved.isoformat()
    return dt_util.parse_datetime(pending["sent_at"]).replace(microsecond=0)


@pytest.mark.parametrize("seen_after", [20, 90])
async def test_check_before_cleaning_is_seen_does_not_cancel(
    hass: HomeAssistant, setup, hass_ws_client, seen_after
):
    """The robot is polled every 30-60 s: a check may still see it docked after the command."""
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    await runner.async_evaluate()
    assert runner.pending(1)["idle_since"] is not None
    begin = _sent_ago(runner, seen_after)
    _robot(hass, "cleaning", cleaning=True)
    await hass.async_block_till_done()
    await runner.async_evaluate()
    _robot(hass, "cleaning", cleaning=True, battery=80)  # only an attribute changed
    await hass.async_block_till_done()
    await runner.async_evaluate()
    assert runner.status(1) == {"state": "vacuum"}
    ended = begin + timedelta(minutes=40)
    _record(coordinator, begin, ended)
    _robot(hass, "docked")
    calls.clear()
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert len(_cleaning_calls(calls)) == 1
    assert _trace(calls)[0] == ("mode", "mop")


async def test_later_run_of_someone_else_is_not_taken_for_phase1(
    hass: HomeAssistant, setup, hass_ws_client
):
    """Seeing the start late must not adopt a run that began after the start window."""
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    runner = _runner(hass)
    sent = _sent_ago(runner, 100)
    _robot(hass, "cleaning", cleaning=True)
    await hass.async_block_till_done()
    _record(coordinator, sent + timedelta(seconds=95))
    calls.clear()
    await runner.async_evaluate()
    assert runner.status(1)["reason"] == "started_elsewhere"
    assert not _cleaning_calls(calls)


async def test_observed_start_survives_restart_without_unload(
    hass: HomeAssistant, setup, hass_ws_client, hass_storage
):
    """HA killed during vacuuming (no clean stop): the stored phase knows the run was seen."""
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    old = _runner(hass)
    begin = dt_util.parse_datetime(old.pending(1)["sent_at"]).replace(microsecond=0)
    _robot(hass, "cleaning", cleaning=True)
    await hass.async_block_till_done()
    stored = hass_storage["homebrain.robot_two_phase"]["data"]["robots"]["1"]["pending"]
    assert stored["active_at"] is not None
    for unsub in old._unsubs:  # gone without async_stop, which would save
        unsub()
    old._unsubs.clear()
    fresh = TwoPhaseRunner(hass, lambda: BINDINGS)
    hass.data[DOMAIN]["robot_two_phase"] = fresh
    await fresh.async_data()
    ended = begin + timedelta(minutes=40)
    _record(coordinator, begin, ended)
    _robot(hass, "docked")
    calls.clear()
    await fresh.async_evaluate(ended + timedelta(minutes=1))
    assert _trace(calls)[0] == ("mode", "mop")
    await fresh.async_stop()


@pytest.mark.parametrize("mode", ["vacuum", "vac_then_mop"])
async def test_new_start_that_fails_reports_the_lost_mop(
    hass: HomeAssistant, setup, hass_ws_client, mode
):
    coordinator = _install(hass)
    _states(hass)
    _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    ended = await _phase1_done(hass, coordinator)
    _robot(hass, battery=10)
    runner = _runner(hass)
    await runner.async_evaluate(ended + timedelta(minutes=1))
    _robot(hass)
    _after_dispatch_window(runner)
    calls = _mock_services(hass, fail_start=True)
    with pytest.raises((presets_mod.PresetError, HomeAssistantError)):
        await _new_start(hass, settings={"mode": mode}, known_rooms=_known_rooms)
    assert runner.pending(1) is None
    assert runner.status(1)["reason"] == "new_start_failed"
    calls.clear()
    await runner.async_evaluate(ended + timedelta(minutes=2))
    assert not _cleaning_calls(calls)


async def test_new_start_that_runs_stays_silent(hass: HomeAssistant, setup, hass_ws_client):
    coordinator = _install(hass)
    _states(hass)
    _mock_services(hass)
    assert (await _start(hass, hass_ws_client))["success"]
    await _phase1_done(hass, coordinator)
    result = await _new_start(hass, known_rooms=_known_rooms)
    assert result["started"] is True
    assert _runner(hass).status(1) is None


async def test_scheduled_mop_lost_to_a_failed_start_is_logged_and_notified(
    hass: HomeAssistant, setup
):
    coordinator = _install(hass)
    _states(hass)
    _mock_services(hass)
    scheduler, schedule, notes = await _scheduled(hass)
    assert (await scheduler.async_run_now(schedule["id"]))["started"]
    await _phase1_done(hass, coordinator)
    _mock_services(hass, fail_start=True)
    before = len(notes)
    with pytest.raises((presets_mod.PresetError, HomeAssistantError)):
        await _new_start(hass, known_rooms=_known_rooms)
    run = (await scheduler.async_data())["runs"][0]
    assert (run["result"], run["reason"]) == ("failed", "mop_new_start_failed")
    assert len(notes) == before + 1


async def test_whole_home_with_extra_passes_starts_both_phases(
    hass: HomeAssistant, setup, hass_ws_client
):
    """Whole home has no repeat parameter: the extra pass is left out, the run still starts."""
    coordinator = _install(hass)
    _states(hass)
    calls = _mock_services(hass)
    res = await _start(hass, hass_ws_client, rooms=[])
    assert res["success"], res
    assert res["result"]["two_phase"] is True
    assert "passes" in res["result"]["skipped"]
    assert _trace(calls) == [("mode", "vacuum"), "start"]
    ended = await _phase1_done(hass, coordinator)
    calls.clear()
    await _runner(hass).async_evaluate(ended + timedelta(minutes=1))
    assert _trace(calls)[0] == ("mode", "mop")
    assert _trace(calls)[-1] == "start"
