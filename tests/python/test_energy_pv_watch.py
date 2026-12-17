"""PV production watch (synthetic series only)."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.energy.pv_watch import (
    NBSP,
    PvWatch,
    PvWatchThresholds,
    WatchState,
    build_sample,
    dispatch_notify,
    evaluate,
    plan_notifications,
    thresholds_from_options,
)

PRAGUE = ZoneInfo("Europe/Prague")
CFG = PvWatchThresholds()
T0 = datetime(2026, 12, 14, 9, 40, tzinfo=PRAGUE)


def _sample(
    minutes: int = 0,
    *,
    elevation: float | None = 20,
    pv_bound: bool = True,
    pv_state: str | None = "60",
    pv_watts: float | None = 60,
    strings_bound: bool = True,
    string1_w: float | None = 30,
    string2_w: float | None = 30,
    inverter_bound: bool = True,
    inverter: str | None = "Normal (On-Grid)",
    reported_age: timedelta | None = timedelta(seconds=10),
    stale_after: timedelta = timedelta(minutes=15),
):
    now = T0 + timedelta(minutes=minutes)
    reported = None if reported_age is None else now - reported_age
    return build_sample(
        now=now,
        tz=PRAGUE,
        elevation=elevation,
        pv_bound=pv_bound,
        pv_state=pv_state,
        pv_watts=pv_watts,
        pv_last_reported=reported,
        strings_bound=strings_bound,
        string1_w=string1_w,
        string2_w=string2_w,
        inverter_bound=inverter_bound,
        inverter=inverter,
        stale_after=stale_after,
    )


def _run(steps: list[tuple[int, dict]], state: WatchState | None = None, cfg=CFG):
    state = state or WatchState()
    views = []
    for minute, patch in steps:
        views = evaluate(_sample(minute, **patch), state, cfg)
    return {item.id: item for item in views}, state


def test_each_rule_pending_active_clear():
    views, state = _run([(0, {"pv_state": "unavailable", "pv_watts": None, "elevation": 20})])
    assert views["no_data"].state == "pending"
    views, state = _run(
        [(30, {"pv_state": "unavailable", "pv_watts": None, "elevation": 20})],
        state,
    )
    assert views["no_data"].state == "active"
    assert views["no_data"].severity == "warning"
    assert views["no_data"].title.startswith("Ze střídače nepřišla data od 9:40")
    assert f"30{NBSP}min" in views["no_data"].title
    views, state = _run([(31, {"pv_watts": 80, "pv_state": "80", "elevation": 20})], state)
    assert views["no_data"].state == "active"
    views, _state = _run([(36, {"pv_watts": 80, "pv_state": "80", "elevation": 20})], state)
    assert views["no_data"].state == "ok"
    assert views["no_data"].title == "✓ data chodí"

    views, state = _run([(0, {"pv_watts": 5, "pv_state": "5", "string1_w": 3, "string2_w": 2})])
    assert views["no_production"].state == "pending"
    views, state = _run(
        [(60, {"pv_watts": 5, "pv_state": "5", "string1_w": 3, "string2_w": 2})],
        state,
    )
    assert views["no_production"].state == "active"
    assert views["no_production"].title == f"FVE nevyrábí od 9:40 (1{NBSP}h)"
    assert views["no_production"].context == "Příčinou může být sníh na panelech nebo závada."
    views, state = _run([(70, {"pv_watts": 80, "pv_state": "80"})], state)
    assert views["no_production"].state == "active"  # clear delay 15 min
    views, _state = _run([(85, {"pv_watts": 80, "pv_state": "80"})], state)
    assert views["no_production"].state == "ok"
    assert views["no_production"].title == "✓ vyrábí"

    dead = {"string1_w": 900, "string2_w": 0, "pv_watts": 900, "pv_state": "900"}
    views, state = _run([(0, dead)])
    assert views["string_dead"].state == "pending"
    views, state = _run([(45, dead)], state)
    assert views["string_dead"].state == "active"
    assert views["string_dead"].title == f"Řetězec 2 nevyrábí, řetězec 1 dává 900{NBSP}W"
    views, state = _run(
        [(46, {"string1_w": 400, "string2_w": 380, "pv_watts": 780, "pv_state": "780"})],
        state,
    )
    assert views["string_dead"].state == "active"
    views, _state = _run(
        [(61, {"string1_w": 400, "string2_w": 380, "pv_watts": 780, "pv_state": "780"})],
        state,
    )
    assert views["string_dead"].state == "ok"
    assert views["string_dead"].title == "✓ řetězce bez výpadku"

    views, state = _run([(0, {"inverter": "Fault Mode"})])
    assert views["inverter_state"].state == "pending"
    views, state = _run([(5, {"inverter": "Fault Mode"})], state)
    assert views["inverter_state"].state == "active"
    assert views["inverter_state"].severity == "critical"
    assert views["inverter_state"].title == "Střídač hlásí poruchu (Fault Mode)"
    views, state = _run([(6, {"inverter": "Normal (On-Grid)"})], state)
    assert views["inverter_state"].state == "active"
    views, _state = _run([(11, {"inverter": "Normal (On-Grid)"})], state)
    assert views["inverter_state"].state == "ok"
    assert views["inverter_state"].title == "✓ střídač OK"


def test_offgrid_notice_and_info_modes_do_not_notify_by_themselves():
    views, state = _run([(0, {"inverter": "Normal (Off-Grid)"})])
    assert views["inverter_state"].state == "pending"
    views, state = _run([(2, {"inverter": "Normal (Off-Grid)"})], state)
    assert views["inverter_state"].state == "active"
    assert views["inverter_state"].severity == "notice"
    assert views["inverter_state"].title == ("Střídač běží v ostrovním režimu, nejspíš vypadla síť")
    views, _state = _run([(0, {"inverter": "Flash Mode"})], state)
    # clear delay keeps the off-grid alert until the mode has been gone for 2 min
    views, _state = _run([(0, {"inverter": "Wait Mode"})])
    assert views["inverter_state"].state == "ok"
    assert views["inverter_state"].title == "Čeká (Wait Mode)"
    views, _state = _run([(0, {"inverter": "Check Mode"})])
    assert views["inverter_state"].title == "Režim Check Mode"
    assert views["inverter_state"].state == "ok"
    views, _state = _run([(0, {"inverter": "Other brand standby"})])
    assert views["inverter_state"].state == "ok"
    assert views["inverter_state"].title == "Other brand standby"
    assert views["inverter_state"].severity is None


def test_night_stays_silent_and_active_no_data_is_not_renotified():
    views, state = _run(
        [(0, {"elevation": 0, "pv_state": "unavailable", "pv_watts": None})],
    )
    assert views["no_data"].state == "night"
    assert views["no_data"].title == "— v noci se nehlídá"
    assert views["no_production"].state == "night"
    views, state = _run(
        [(40, {"elevation": -5, "pv_state": "unavailable", "pv_watts": None})],
        state,
    )
    assert views["no_data"].state == "night"
    day, state = _run(
        [(0, {"elevation": 25, "pv_state": "unavailable", "pv_watts": None})],
    )
    assert day["no_data"].state == "pending"
    day, state = _run(
        [(30, {"elevation": 25, "pv_state": "unavailable", "pv_watts": None})],
        state,
    )
    assert day["no_data"].state == "active"
    night, state = _run(
        [(90, {"elevation": 0, "pv_state": "unavailable", "pv_watts": None})],
        state,
    )
    assert night["no_data"].state == "active"
    assert night["no_data"].notify is False
    plan = plan_notifications(
        state=state,
        prev_active={},
        now_active=[night["no_data"]],
        now=T0 + timedelta(minutes=90),
        startup_skip=False,
    )
    assert plan.calls == []


def test_snow_like_midday_and_asymmetric_strings_are_not_alerts():
    mild = {"pv_watts": 60, "pv_state": "60", "elevation": 17, "string1_w": 23, "string2_w": 37}
    views, _state = _run([(0, mild), (90, mild)])
    assert views["no_production"].state == "ok"
    assert views["no_production"].title == "✓ vyrábí"
    views, _state = _run(
        [
            (0, {"string1_w": 23, "string2_w": 318, "pv_watts": 341, "pv_state": "341"}),
            (60, {"string1_w": 23, "string2_w": 318, "pv_watts": 341, "pv_state": "341"}),
        ]
    )
    assert views["string_dead"].state == "ok"


def test_string_zero_versus_900_alerts_after_45_min():
    patch = {"string1_w": 0, "string2_w": 900, "pv_watts": 900, "pv_state": "900"}
    views, state = _run([(0, patch)])
    assert views["string_dead"].state == "pending"
    views, state = _run([(44, patch)], state)
    assert views["string_dead"].state == "pending"
    views, _state = _run([(45, patch)], state)
    assert views["string_dead"].state == "active"
    assert views["string_dead"].title == f"Řetězec 1 nevyrábí, řetězec 2 dává 900{NBSP}W"


def test_unavailable_two_minutes_is_not_an_alert_and_night_unavailable_is_silent():
    missing = {"pv_state": "unavailable", "pv_watts": None, "elevation": 18}
    views, _state = _run([(0, missing), (2, missing)])
    assert views["no_data"].state == "pending"
    night = {"pv_state": "unavailable", "pv_watts": None, "elevation": -10}
    views, _state = _run([(0, night), (40, night)])
    assert views["no_data"].state == "night"


def test_stale_report_is_missing_data_by_day():
    views, state = _run(
        [(0, {"pv_watts": 400, "pv_state": "400", "reported_age": timedelta(minutes=20)})]
    )
    assert views["no_data"].state == "pending"
    views, _state = _run(
        [(30, {"pv_watts": 400, "pv_state": "400", "reported_age": timedelta(minutes=20)})],
        state,
    )
    assert views["no_data"].state == "active"


def test_state_persists_across_restart():
    missing = {"pv_state": "unavailable", "pv_watts": None, "elevation": 22}
    _views, state = _run([(0, missing), (30, missing)])
    restored = WatchState.from_dict(state.as_dict())
    views = {
        item.id: item
        for item in evaluate(
            _sample(31, pv_state="unavailable", pv_watts=None, elevation=22),
            restored,
            CFG,
        )
    }
    assert views["no_data"].state == "active"
    assert views["no_data"].title.startswith("Ze střídače nepřišla data od 9:40")


def test_notify_rate_limit_and_recovery_only_after_a_real_notify():
    fast = PvWatchThresholds(
        no_production_debounce=timedelta(0),
        no_production_clear=timedelta(0),
    )
    state = WatchState()
    now = T0
    sample = _sample(0, pv_watts=0, pv_state="0", string1_w=0, string2_w=0)
    active = evaluate(sample, state, fast)
    plan = plan_notifications(
        state=state,
        prev_active={},
        now_active=[item for item in active if item.state == "active"],
        now=now,
        startup_skip=True,
    )
    assert plan.calls == []
    state.poll_count = 3
    sample = _sample(1, pv_watts=0, pv_state="0", string1_w=0, string2_w=0)
    active = evaluate(sample, state, fast)
    prev = {}
    plan = plan_notifications(
        state=state,
        prev_active=prev,
        now_active=[item for item in active if item.state == "active"],
        now=T0 + timedelta(minutes=1),
        startup_skip=False,
    )
    assert any(call["tag"] == "energy.pv.no_production" for call in plan.calls)
    prev = {item.id: item for item in active if item.state == "active"}
    sample = _sample(2, pv_watts=200, pv_state="200")
    active = evaluate(sample, state, fast)
    plan = plan_notifications(
        state=state,
        prev_active=prev,
        now_active=[item for item in active if item.state == "active"],
        now=T0 + timedelta(minutes=2),
        startup_skip=False,
    )
    assert [call["title"] for call in plan.calls] == ["FVE znovu vyrábí"]
    sample = _sample(3, pv_watts=0, pv_state="0", string1_w=0, string2_w=0)
    active = evaluate(sample, state, fast)
    plan = plan_notifications(
        state=state,
        prev_active={},
        now_active=[item for item in active if item.state == "active"],
        now=T0 + timedelta(minutes=3),
        startup_skip=False,
    )
    assert plan.calls == []
    sample = _sample(40, pv_watts=0, pv_state="0", string1_w=0, string2_w=0)
    # still active from minute 3; rate limit has elapsed, but it was not a new first
    # after the blocked attempt left notified_severity empty and last_notify_at set
    active = evaluate(sample, state, fast)
    plan = plan_notifications(
        state=state,
        prev_active={item.id: item for item in active if item.state == "active"},
        now_active=[item for item in active if item.state == "active"],
        now=T0 + timedelta(minutes=40),
        startup_skip=False,
    )
    assert any(call["tag"] == "energy.pv.no_production" for call in plan.calls)


def test_missing_bindings_are_off_not_an_error():
    views, _state = _run(
        [
            (
                0,
                {
                    "pv_bound": False,
                    "strings_bound": False,
                    "inverter_bound": False,
                    "string1_w": None,
                    "string2_w": None,
                    "inverter": None,
                    "pv_state": None,
                    "pv_watts": None,
                },
            )
        ]
    )
    assert {item.state for item in views.values()} == {"off"}
    assert {item.title for item in views.values()} == {"nenastaveno"}


def test_thresholds_from_options_and_empty_recipient():
    cfg, recipient = thresholds_from_options({})
    assert cfg.no_production_below_w == 20
    assert cfg.no_production_elevation_deg == 10
    assert recipient is None
    cfg, recipient = thresholds_from_options(
        {"energy_pv": {"pv_watch_min_power_w": 15, "pv_watch_notify_recipient": "  demo  "}}
    )
    assert cfg.no_production_below_w == 15
    assert recipient == "demo"


async def test_empty_recipient_does_not_call_the_service(hass: HomeAssistant):
    calls: list = []

    async def _handler(call):
        calls.append(call)

    hass.services.async_register(DOMAIN, "notify", _handler)
    await dispatch_notify(
        hass,
        None,
        [{"title": "FVE", "message": "x", "priority": "high", "tag": "energy.pv.no_production"}],
        has_service=lambda: True,
    )
    await hass.async_block_till_done()
    assert calls == []
    await dispatch_notify(
        hass,
        "demo",
        [
            {
                "title": "FVE",
                "message": "x",
                "priority": "high",
                "tag": "energy.pv.no_production",
                "module": "energy",
            }
        ],
        has_service=lambda: hass.services.has_service(DOMAIN, "notify"),
    )
    await hass.async_block_till_done()
    assert len(calls) == 1
    assert calls[0].data["recipient"] == "demo"


def test_tick_is_callback():
    from homeassistant.core import is_callback

    assert is_callback(PvWatch._tick)


@pytest.fixture
async def entry(hass: HomeAssistant):
    config = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={
            "bindings": {
                "energy": {
                    "energy_pv_power": "sensor.demo_pv",
                    "energy_pv1_power": "sensor.demo_pv1",
                    "energy_pv2_power": "sensor.demo_pv2",
                    "energy_inverter_status": "sensor.demo_inverter",
                }
            }
        },
    )
    config.add_to_hass(hass)
    return config


async def test_poller_restart_keeps_the_active_alert(hass: HomeAssistant, entry):
    hass.states.async_set("sun.sun", "above_horizon", {"elevation": 30})
    hass.states.async_set("sensor.demo_pv", "unavailable")
    hass.states.async_set("sensor.demo_pv1", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.demo_pv2", "0", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.demo_inverter", "Normal (On-Grid)")
    watcher = PvWatch(hass, entry)
    await watcher.async_start()
    later = datetime.now(PRAGUE) + timedelta(minutes=31)
    watcher._evaluate(later)
    assert watcher.snapshot()["rules"][0]["state"] == "active"
    await watcher.async_stop()
    again = PvWatch(hass, entry)
    await again.async_start()
    assert again.snapshot()["enabled"] is True
    assert again.snapshot()["rules"][0]["state"] == "active"
    await again.async_stop()


async def test_ws_pv_watch_shape(hass: HomeAssistant, entry, hass_ws_client):
    from homeassistant.setup import async_setup_component

    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    hass.states.async_set("sun.sun", "above_horizon", {"elevation": 12})
    hass.states.async_set("sensor.demo_pv", "80", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.demo_pv1", "40", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.demo_pv2", "40", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.demo_inverter", "Normal (On-Grid)")
    watcher = hass.data[DOMAIN]["pv_watch"]
    watcher._evaluate(datetime.now(PRAGUE))
    client = await hass_ws_client(hass)
    await client.send_json({"id": 7, "type": "homebrain/energy/pv_watch"})
    msg = await client.receive_json()
    assert msg["success"]
    result = msg["result"]
    assert result["enabled"] is True
    assert {row["id"] for row in result["rules"]} == {
        "no_data",
        "no_production",
        "string_dead",
        "inverter_state",
    }
    assert result["updated_at"]
    titles = {row["id"]: row["title"] for row in result["rules"]}
    assert titles["no_production"] == "✓ vyrábí"
    assert titles["no_data"] == "✓ data chodí"


def _poll(timeline, minutes: int, cfg=CFG):
    """Run the poller loop minute by minute; return (minute, call) for every notify.

    ``timeline(minute)`` gives the sample patch. Mirrors ``PvWatch._evaluate``
    without HA, with the startup skip already over.
    """
    state = WatchState()
    prev: dict = {}
    sent: list[tuple[int, dict]] = []
    views: dict = {}
    for minute in range(minutes + 1):
        rules = evaluate(_sample(minute, **timeline(minute)), state, cfg)
        active = [item for item in rules if item.state == "active"]
        plan = plan_notifications(
            state=state,
            prev_active=prev,
            now_active=active,
            now=T0 + timedelta(minutes=minute),
            startup_skip=False,
            rate=cfg.notify_rate,
        )
        sent.extend((minute, call) for call in plan.calls)
        prev = {item.id: item for item in active}
        views = {item.id: item for item in rules}
    return sent, views


def _tagged(sent, rule_id: str):
    return [(minute, call["title"]) for minute, call in sent if call["tag"].endswith(rule_id)]


@pytest.mark.parametrize("elevation", [20, 7])
def test_dead_string_does_not_recover_when_the_live_string_fades(elevation):
    """Dusk (7°) or a cloud (20°): string 1 falls to 60 W, string 2 stays at 0 W."""

    def timeline(minute: int) -> dict:
        if minute <= 45:
            return {"string1_w": 900, "string2_w": 0, "pv_watts": 900, "pv_state": "900"}
        return {
            "string1_w": 60,
            "string2_w": 0,
            "pv_watts": 60,
            "pv_state": "60",
            "elevation": elevation,
        }

    sent, views = _poll(timeline, 65)
    assert _tagged(sent, "string_dead") == [(45, f"Řetězec 2 nevyrábí, řetězec 1 dává 900{NBSP}W")]
    if elevation == 20:
        assert views["string_dead"].state == "active"
    else:
        assert views["string_dead"].state == "night"
        assert views["string_dead"].title == "— v noci se nehlídá"


def test_dead_string_recovers_only_on_its_own_production_and_data_gap_restarts_the_clock():
    def timeline(minute: int) -> dict:
        if minute <= 45:
            return {"string1_w": 900, "string2_w": 0, "pv_watts": 900, "pv_state": "900"}
        if minute == 55:
            return {"string1_w": 400, "string2_w": None, "pv_watts": 400, "pv_state": "400"}
        return {"string1_w": 400, "string2_w": 380, "pv_watts": 780, "pv_state": "780"}

    sent, views = _poll(timeline, 69)
    assert [minute for minute, _title in _tagged(sent, "string_dead")] == [45]
    assert views["string_dead"].state == "active"
    sent, views = _poll(timeline, 71)
    assert _tagged(sent, "string_dead")[-1] == (71, "FVE znovu vyrábí")
    assert views["string_dead"].state == "ok"


def test_no_production_holds_through_missing_data():
    """The inverter going silent must not read as "FVE znovu vyrábí"."""

    def timeline(minute: int) -> dict:
        if minute <= 61:
            return {"pv_watts": 5, "pv_state": "5", "string1_w": 3, "string2_w": 2}
        if minute <= 80:
            return {
                "pv_watts": None,
                "pv_state": "unavailable",
                "string1_w": None,
                "string2_w": None,
            }
        return {"pv_watts": 300, "pv_state": "300", "string1_w": 150, "string2_w": 150}

    sent, views = _poll(timeline, 77)
    assert _tagged(sent, "no_production") == [(60, f"FVE nevyrábí od 9:40 (1{NBSP}h)")]
    assert views["no_production"].state == "active"
    # the clear delay starts only with fresh readings above the threshold (minute 81)
    sent, views = _poll(timeline, 95)
    assert len(_tagged(sent, "no_production")) == 1
    assert views["no_production"].state == "active"
    sent, views = _poll(timeline, 96)
    assert _tagged(sent, "no_production")[-1] == (96, "FVE znovu vyrábí")


@pytest.mark.parametrize("gone", ["unavailable", "unknown", None, "E-031 isolation"])
def test_inverter_fault_holds_through_unavailable(gone):
    def timeline(minute: int) -> dict:
        return {"inverter": "Fault Mode" if minute <= 6 else gone}

    sent, views = _poll(timeline, 12)
    assert _tagged(sent, "inverter_state") == [(5, "Střídač hlásí poruchu (Fault Mode)")]
    assert views["inverter_state"].state == "active"
    sent, views = _poll(timeline, 120)
    assert len(_tagged(sent, "inverter_state")) == 1
    assert views["inverter_state"].state == "active"


def test_offgrid_to_fault_escalates_without_rate_limit_or_false_recovery():
    def timeline(minute: int) -> dict:
        return {"inverter": "Normal (Off-Grid)" if minute < 4 else "Fault Mode"}

    sent, views = _poll(timeline, 10)
    assert _tagged(sent, "inverter_state") == [
        (2, "Střídač běží v ostrovním režimu, nejspíš vypadla síť"),
        (9, "Střídač hlásí poruchu (Fault Mode)"),
    ]
    assert sent[-1][1]["priority"] == "critical"
    assert views["inverter_state"].severity == "critical"


def test_offgrid_clears_after_two_minutes_of_a_normal_mode():
    def timeline(minute: int) -> dict:
        return {"inverter": "Normal (Off-Grid)" if minute < 4 else "Normal (On-Grid)"}

    sent, views = _poll(timeline, 6)
    assert _tagged(sent, "inverter_state")[-1] == (6, "Střídač je znovu v normálním provozu")
    assert views["inverter_state"].title == "✓ střídač OK"
