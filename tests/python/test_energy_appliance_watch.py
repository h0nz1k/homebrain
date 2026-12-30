"""Laundry program evidence, restored finishes and the read-only HA service boundary."""

from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from homeassistant.core import is_callback

from custom_components.homebrain.energy.appliance_watch import ApplianceWatch, Cycle

WASH_QUIET = 8 * 60


def step(cycle, minute, power, energy=0.1, quiet=WASH_QUIET):
    return cycle.advance(minute * 60, power, energy, 10, quiet)


def test_wash_with_soak_and_czech_notification():
    cycle = Cycle()
    step(cycle, 0, 100, 4)
    step(cycle, 30, 2, 4.2)
    assert step(cycle, 37, 2, 4.2) is None
    assert cycle.snapshot(10)["state"] == "idle"
    step(cycle, 37, 500, 4.2)
    step(cycle, 112, 3, 4.9)
    assert step(cycle, 119, 3, 4.9) is None
    finish = step(cycle, 120, 3, 4.9)
    assert finish.ended_at == 112 * 60
    assert finish.finished_at == 120 * 60
    assert finish.expires_at == 232 * 60
    assert finish.energy_kwh == pytest.approx(0.9)
    assert finish.notification("washer", UTC)["message"] == (
        "Program doběhl v 01:52, běžel 1 h 52 min a spotřeboval 0,9 kWh."
    )
    assert step(cycle, 121, 3, 4.9) is None


def test_dryer_anti_crease_and_next_program():
    cycle = Cycle()
    step(cycle, 0, 500)
    step(cycle, 40, 0)
    assert step(cycle, 48, 0, quiet=600) is None
    finish = step(cycle, 50, 0, quiet=600)
    for minute in (53, 56, 59, 66, 75):
        assert step(cycle, minute, 50, quiet=600) is None
        assert cycle.finish is finish
        assert cycle.run is None
        assert step(cycle, minute + 1, 0, quiet=600) is None
    step(cycle, 80, 600, quiet=600)
    step(cycle, 90, 600, quiet=600)
    assert cycle.snapshot(10)["state"] == "running"
    assert cycle.finish is None
    step(cycle, 110, 0, quiet=600)
    assert step(cycle, 120, 0, quiet=600)


def test_under_ten_minutes():
    cycle = Cycle()
    step(cycle, 0, 50)
    step(cycle, 9.9, 10)
    assert step(cycle, 18, 10) is None
    assert cycle.snapshot(10)["state"] == "idle"


@pytest.mark.parametrize("gap", [7, 8, 12])
def test_unavailable_never_finishes_and_long_gap_discards(gap):
    cycle = Cycle()
    step(cycle, 0, 100)
    step(cycle, 13, 100)
    step(cycle, 14, None, None)
    assert cycle.snapshot(10)["state"] == "unknown"
    step(cycle, 14 + gap, 0)
    finish = step(cycle, 22 + gap, 0)
    assert bool(finish) == (gap < 8)
    if finish:
        assert finish.ended_at == 13 * 60
        assert finish.energy_kwh is None


def test_long_gap_discards_the_interrupted_program_even_if_power_returns_high():
    cycle = Cycle()
    step(cycle, 0, 100)
    step(cycle, 15, 100)
    step(cycle, 16, None)
    step(cycle, 30, 100)
    assert cycle.snapshot(10)["state"] == "running"
    assert cycle.run is None
    step(cycle, 45, 0)
    assert step(cycle, 53, 0) is None
    step(cycle, 60, 100)
    step(cycle, 71, 0)
    assert step(cycle, 79, 0).started_at == 60 * 60


@pytest.mark.parametrize("middle", [None, 0.3])
def test_counter_reset_or_unknown_invalidates_energy(middle):
    cycle = Cycle()
    step(cycle, 0, 100, 0.6)
    step(cycle, 12, 100, middle)
    step(cycle, 13, 0, 0.9)
    assert step(cycle, 21, 0, 0.9).energy_kwh is None


@pytest.mark.parametrize("resume_minute", [16, 50])
def test_restart_during_or_after_program(resume_minute):
    cycle = Cycle()
    step(cycle, 0, 100)
    step(cycle, 15, 100)
    resumed = Cycle.from_dict(asdict(cycle))
    step(resumed, resume_minute, 0)
    result = step(resumed, resume_minute + 8, 0)
    if resume_minute == 50:
        assert result is None
    else:
        assert result.ended_at == 15 * 60
        # A completed record reloads for the UI and is never notified again.
        restored = Cycle.from_dict(asdict(resumed))
        assert restored.snapshot(10)["state"] == "finished"
        assert step(restored, 26, 0) is None
        assert step(restored, 136, 0) is None
        assert restored.snapshot(10)["state"] == "idle"


def test_restart_during_ongoing_activity_then_finishes_before_next_poll():
    cycle = Cycle()
    step(cycle, 0, 100, 1)
    step(cycle, 5, 100, 1.1)
    resumed = Cycle.from_dict(asdict(cycle))
    step(resumed, 8, 100, 1.2)
    step(resumed, 12, 0, 1.5)
    assert step(resumed, 19.9, 0, 1.5) is None
    finish = step(resumed, 20.1, 200, 1.5)
    assert finish.started_at == 0
    assert finish.ended_at == 12 * 60
    assert finish.energy_kwh == 0.5
    assert resumed.candidate is not None


@pytest.mark.parametrize(
    "recipient,fail,switched_off",
    [("", False, False), ("demo", True, False), ("demo", False, False), ("demo", False, True)],
)
async def test_watcher_reads_kw_and_switch_sends_only_one_allowed_service(
    monkeypatch, recipient, fail, switched_off
):
    from custom_components.homebrain.energy import appliance_watch

    tasks = []
    meter = {
        "sensor.demo_power": SimpleNamespace(
            state="0.15", attributes={"unit_of_measurement": "kW"}
        ),
        "sensor.demo_energy": SimpleNamespace(
            state="2.1", attributes={"unit_of_measurement": "kWh"}
        ),
        "switch.demo_plug": SimpleNamespace(state="on"),
    }
    service = AsyncMock(side_effect=RuntimeError if fail else None)
    hass = SimpleNamespace(
        states=meter,
        config=SimpleNamespace(time_zone="Europe/Prague"),
        services=SimpleNamespace(async_call=service, has_service=lambda *_: True),
        async_create_task=tasks.append,
    )
    store = Mock(async_load=AsyncMock(return_value=None), async_save=AsyncMock())
    interval, listener = Mock(return_value=Mock()), Mock(return_value=Mock())
    monkeypatch.setattr(appliance_watch, "Store", Mock(return_value=store))
    monkeypatch.setattr(appliance_watch, "async_track_time_interval", interval)
    monkeypatch.setattr(appliance_watch, "async_track_state_change_event", listener)
    entry = SimpleNamespace(
        options={
            "bindings": {
                "energy": {
                    "energy_appliance_washer_power": "sensor.demo_power",
                    "energy_appliance_washer_energy": "sensor.demo_energy",
                    "energy_appliance_washer_switch": "switch.demo_plug",
                },
            },
            appliance_watch.OPTION_KEY: {appliance_watch.RECIPIENT_KEY: recipient},
        }
    )
    watcher = ApplianceWatch(hass, entry)
    now = datetime(2026, 1, 1, 13, tzinfo=UTC)
    monkeypatch.setattr(appliance_watch.dt_util, "utcnow", lambda: now)
    await watcher.async_start()
    assert is_callback(interval.call_args.args[1])
    assert is_callback(listener.call_args.args[2])
    assert watcher.snapshot()["washer"]["state"] == "running"

    def tick(minutes):
        interval.call_args.args[1](now + timedelta(minutes=minutes))

    tick(10)
    meter["switch.demo_plug"].state = "off"
    tick(11)
    assert watcher.snapshot()["washer"]["state"] == "unknown"
    assert not tasks
    if switched_off:
        tick(20)
        assert not tasks
        assert watcher.snapshot()["washer"]["state"] == "unknown"
        meter["switch.demo_plug"].state = "on"
        meter["sensor.demo_power"].state = "0"
        tick(21)
        tick(30)
        assert watcher.snapshot()["washer"]["state"] == "idle"
        assert not tasks
        service.assert_not_called()
        await watcher.async_stop()
        return
    meter["switch.demo_plug"].state = "on"
    tick(12)
    meter["sensor.demo_power"].state = "0.001"
    meter["sensor.demo_energy"].state = "3"
    tick(13)
    tick(21)
    tick(22)
    assert watcher.snapshot()["washer"]["state"] == "finished"
    assert len(tasks) == 1
    await tasks.pop()
    if recipient:
        service.assert_awaited_once()
        domain, name, payload = service.call_args.args
        assert (domain, name) == ("homebrain", "notify")
        assert payload == {
            "recipient": "demo",
            "title": "Pračka doprala",
            "message": "Program doběhl v 14:13, běžel 13 min a spotřeboval 0,9 kWh.",
            "priority": "normal",
            "channel": "push",
            "module": "energy",
            "tag": "energy.appliance.washer",
        }
    else:
        service.assert_not_called()
    await watcher.async_stop()
