"""Roboti (#277): „Vysát, potom vytřít“ as two runs for robots without the native mode.

A robot whose own features report the clean-then-mop mode as unsupported
(:func:`.sequence.vac_then_mop_support` → ``two_phase``) gets it from HomeBrain: phase 1 vacuums
the selection (mode ``vacuum``), phase 2 mops the same selection (mode ``mop``, same passes).
Both go through :func:`.presets.async_apply_and_start`, the path of every other start. This is
not a job engine: at most one waiting mop phase per robot and nothing else. Robots with the
native mode never come here.

Storage (``.storage/homebrain.robot_two_phase``, versioned)::

    {"robots": {"<slot>": {"pending": Pending | None, "cancelled": {reason, at} | None}}}

Pending = ``{id, slot, rooms, settings (mop phase), source: manual|schedule, schedule_id,
schedule_name, run_id, started_at, phase: vacuum|mop_starting, ended_at, idle_since, rested,
running}``. It is saved BEFORE phase 1 is sent and removed again when that start fails.

Phase 2 starts only when phase 1 is provably complete: the robot's newest clean record
(:func:`.sequence.last_clean_record`) began with this run and reports completion, the robot is
docked/idle with no run flag and no robot or dock error, and the battery is at least the
scheduler's ``MIN_BATTERY`` (:func:`.schedules.readiness`; low battery = wait). A dock visit in
the middle of the run (mop wash, emptying, recharge) is not an end: the record stays open.
A record that cannot prove completion means no mopping (``completion_unknown``).

Cancelled without starting anything (reason codes in :data:`REASONS`): stop/return to dock or
cancel from HomeBrain, a new HomeBrain start on that robot, a run that ended early, a run started
elsewhere, a robot or dock error, more than :data:`MOP_WINDOW` after phase 1 ended, a scheduled
run that would mop inside quiet hours. When in doubt, cancel.

Exactly once: ``phase`` becomes ``mop_starting`` and is saved BEFORE the phase 2 start. A pending
phase still in that state when HA starts again is dropped (``restart``): a crash may lose the mop
phase, it never runs it twice. A phase 1 that was still running resumes under the same rules.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Callable, Mapping
from datetime import datetime, timedelta
from typing import Any, Final

from homeassistant.core import HomeAssistant
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from .config import ROBOT_SLOTS
from .history import RECORD_MATCH, history_entities, parse_time, run_flag
from .presets import async_apply_and_start, clean_rooms, clean_settings
from .schedules import readiness
from .sequence import last_clean_record

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY: Final = f"{DOMAIN}.robot_two_phase"
STORAGE_VERSION: Final = 1
TICK: Final = timedelta(seconds=30)
# The robot's record of phase 1 begins after HomeBrain sent the start (small clock slack).
RECORD_SLACK: Final = timedelta(minutes=2)
# Robot idle without a finished record of this run this long → completion unknown.
COMPLETION_WAIT: Final = timedelta(minutes=15)
MOP_WINDOW: Final = timedelta(hours=4)
PHASE1_LIMIT: Final = timedelta(hours=12)
CANCELLED_SHOWN: Final = timedelta(hours=12)
SOURCES: Final = ("manual", "schedule")
PHASES: Final = ("vacuum", "mop_starting")
REASONS: Final = (
    "user",
    "stop",
    "new_start",
    "ended_early",
    "started_elsewhere",
    "robot_error",
    "dock_error",
    "completion_unknown",
    "expired",
    "timeout",
    "quiet_hours",
    "restart",
    "mop_start_failed",
)
# Cancelled by the user's own action: no notification, no note in the panel.
USER_REASONS: Final = frozenset({"user", "stop", "new_start"})
NO_ERROR: Final = ("none", "ok", "", "unknown", "unavailable")

CANCEL: Final = "cancel"
START: Final = "start"
WAIT: Final = "wait"


def _iso(value: datetime) -> str:
    return dt_util.as_utc(value).isoformat()


def mop_settings(settings: Mapping[str, Any]) -> dict[str, Any]:
    """Phase 2: mop only, the run's water / route / passes (suction does not apply)."""
    return {**clean_settings({**settings, "mode": "mop"}), "fan": None}


def vacuum_settings(settings: Mapping[str, Any]) -> dict[str, Any]:
    """Phase 1: vacuum only, the run's suction and passes (water / route do not apply)."""
    return {**settings, "mode": "vacuum", "water": None, "route": None}


def _clean_pending(raw: Any, slot: int) -> dict[str, Any] | None:
    if not isinstance(raw, Mapping):
        return None
    started = parse_time(raw.get("started_at"))
    if started is None or raw.get("phase") not in PHASES or raw.get("source") not in SOURCES:
        return None
    ended = parse_time(raw.get("ended_at"))
    idle = parse_time(raw.get("idle_since"))
    return {
        "id": str(raw.get("id") or uuid.uuid4().hex[:12])[:32],
        "slot": slot,
        "rooms": clean_rooms(raw.get("rooms")),
        "settings": mop_settings(raw.get("settings") or {}),
        "source": raw["source"],
        "schedule_id": str(raw["schedule_id"])[:32] if raw.get("schedule_id") else None,
        "schedule_name": str(raw["schedule_name"])[:80] if raw.get("schedule_name") else None,
        "run_id": str(raw["run_id"])[:32] if raw.get("run_id") else None,
        "started_at": _iso(started),
        "phase": raw["phase"],
        "ended_at": _iso(ended) if ended else None,
        "idle_since": _iso(idle) if idle else None,
        "rested": raw.get("rested") is True,
        "running": raw.get("running") is True,
    }


def _clean_cancelled(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, Mapping) or raw.get("reason") not in REASONS:
        return None
    at = parse_time(raw.get("at"))
    return {"reason": raw["reason"], "at": _iso(at)} if at else None


def normalize_data(data: Any) -> dict[str, Any]:
    robots_raw = data.get("robots") if isinstance(data, Mapping) else None
    robots: dict[str, Any] = {}
    for slot in ROBOT_SLOTS:
        entry = robots_raw.get(str(slot)) if isinstance(robots_raw, Mapping) else None
        if isinstance(entry, Mapping):
            robots[str(slot)] = {
                "pending": _clean_pending(entry.get("pending"), slot),
                "cancelled": _clean_cancelled(entry.get("cancelled")),
            }
    return {"robots": robots}


def migrate_data(old_major: int, old_minor: int, data: Any) -> dict[str, Any]:
    if old_major > STORAGE_VERSION:
        raise NotImplementedError(f"robot two-phase storage v{old_major} is newer than supported")
    return normalize_data(data)


class _VersionedStore(Store[dict[str, Any]]):
    async def _async_migrate_func(
        self, old_major_version: int, old_minor_version: int, old_data: Any
    ) -> dict[str, Any]:
        return migrate_data(old_major_version, old_minor_version, old_data)


def decide(
    pending: dict[str, Any], obs: Mapping[str, Any], now: datetime, quiet: bool
) -> tuple[str, str | None]:
    """Next step of a waiting mop phase: ``(cancel, why)``, ``(wait, why)`` or ``(start, None)``.

    ``obs``: ``running`` (bool | None), ``robot_error``, ``dock_error`` (bool), ``record``
    (:func:`.sequence.last_clean_record`) and ``ready`` (:func:`.schedules.readiness`). Updates
    the bookkeeping fields of ``pending`` (``ended_at``, ``idle_since``, ``rested``, ``running``).
    """
    started = parse_time(pending["started_at"]) or now
    ended = parse_time(pending.get("ended_at"))
    running = obs.get("running")
    if running is not None:
        pending["running"] = running
    if obs.get("robot_error"):
        return CANCEL, "robot_error"
    if obs.get("dock_error"):
        return CANCEL, "dock_error"
    record = obs.get("record")
    if record is not None and record["begin"] >= started - RECORD_SLACK:
        if record["begin"] > (ended if ended else started + RECORD_MATCH):
            return CANCEL, "started_elsewhere"  # a newer run than this one
        if ended is None and record["end"] is not None:
            if record["complete"] is None:
                return CANCEL, "completion_unknown"
            if not record["complete"]:
                return CANCEL, "ended_early"
            ended = record["end"]
            pending["ended_at"] = _iso(ended)
    if ended is None:
        if now - started > PHASE1_LIMIT:
            return CANCEL, "timeout"
        if running is False:
            idle = parse_time(pending.get("idle_since")) or now
            pending["idle_since"] = _iso(idle)
            if now - idle >= COMPLETION_WAIT:
                return CANCEL, "completion_unknown"
        elif running:
            pending["idle_since"] = None
        return WAIT, "vacuum"
    if now - ended > MOP_WINDOW:
        return CANCEL, "expired"
    if running:
        # Still the end of phase 1 until the robot was seen at rest; a run after that is new.
        return (CANCEL, "started_elsewhere") if pending.get("rested") else (WAIT, "busy")
    if running is False:
        pending["rested"] = True
    if quiet and pending["source"] == "schedule":
        return CANCEL, "quiet_hours"
    ready = obs.get("ready")
    if ready == "robot_error":
        return CANCEL, "robot_error"
    if ready or running is None:
        return WAIT, ready or "unavailable"
    return START, None


class TwoPhaseRunner:
    """Owns the pending mop phases (store, 30 s check, phase 2 start, cancel)."""

    def __init__(self, hass: HomeAssistant, bindings: Callable[[], Mapping[str, str]]) -> None:
        self.hass = hass
        self._bindings = bindings
        self._store = _VersionedStore(hass, STORAGE_VERSION, STORAGE_KEY)
        self._data: dict[str, Any] | None = None
        self._lock = asyncio.Lock()
        self._unsub: Callable[[], None] | None = None
        self._dropped: list[dict[str, Any]] = []

    # lifecycle ----------------------------------------------------------------------------
    async def async_data(self) -> dict[str, Any]:
        if self._data is None:
            self._data = normalize_data(await self._store.async_load() or {})
            now = dt_util.utcnow()
            for robot in self._data["robots"].values():
                pending = robot["pending"]
                if pending is not None and pending["phase"] == "mop_starting":
                    # Crashed around the phase 2 start: never send it a second time.
                    robot["pending"] = None
                    robot["cancelled"] = {"reason": "restart", "at": _iso(now)}
                    self._dropped.append(pending)
        return self._data

    async def async_start(self) -> None:
        await self.async_data()
        if self._dropped:
            await self._save()
            for pending in self._dropped:
                await self._ended(pending, "restart")
            self._dropped = []
        if self._unsub is None:
            self._unsub = async_track_time_interval(self.hass, self._async_on_tick, TICK)
        await self.async_evaluate()

    async def async_stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None
        if self._data is not None:
            await self._store.async_save(self._data)

    async def _async_on_tick(self, now: datetime) -> None:
        await self.async_evaluate(now)

    async def _save(self) -> None:
        await self._store.async_save(await self.async_data())

    def _robot(self, data: dict[str, Any], slot: int) -> dict[str, Any]:
        return data["robots"].setdefault(str(slot), {"pending": None, "cancelled": None})

    # API ----------------------------------------------------------------------------------
    def pending(self, slot: int) -> dict[str, Any] | None:
        if self._data is None:
            return None
        return self._data["robots"].get(str(slot), {}).get("pending")

    def status(self, slot: int, now: datetime | None = None) -> dict[str, Any] | None:
        """Panel state: ``{state: vacuum|waiting}``, ``{state: cancelled, reason, at}`` or None."""
        if self._data is None:
            return None
        robot = self._data["robots"].get(str(slot), {})
        if (pending := robot.get("pending")) is not None:
            return {"state": "vacuum" if pending["ended_at"] is None else "waiting"}
        cancelled = robot.get("cancelled")
        at = parse_time(cancelled["at"]) if cancelled else None
        if (
            cancelled
            and at
            and cancelled["reason"] not in USER_REASONS
            and (now or dt_util.utcnow()) - at <= CANCELLED_SHOWN
        ):
            return {"state": "cancelled", "reason": cancelled["reason"], "at": cancelled["at"]}
        return None

    async def async_start_run(
        self,
        bindings: Mapping[str, str],
        slot: int,
        settings: Mapping[str, Any],
        rooms: list[int],
        *,
        source: str = "manual",
        schedule: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Phase 1 (vacuum) now; the mop phase is stored first and dropped if the start fails."""
        pending = {
            "id": uuid.uuid4().hex[:12],
            "slot": slot,
            "rooms": list(rooms),
            "settings": mop_settings(settings),
            "source": source if source in SOURCES else "manual",
            "schedule_id": schedule.get("id") if schedule else None,
            "schedule_name": schedule.get("name") if schedule else None,
            "run_id": None,
            "started_at": _iso(dt_util.utcnow()),
            "phase": "vacuum",
            "ended_at": None,
            "idle_since": None,
            "rested": False,
            "running": False,
        }
        async with self._lock:
            robot = self._robot(await self.async_data(), slot)
            robot["pending"], robot["cancelled"] = pending, None
            await self._save()
        try:
            result = await async_apply_and_start(
                self.hass, bindings, slot, vacuum_settings(settings), rooms
            )
        except BaseException:
            await self._drop(slot, pending["id"])
            raise
        if result.get("started") is not True:
            await self._drop(slot, pending["id"])
            return result
        self._push(slot)
        return {**result, "two_phase": True}

    async def async_link_run(self, slot: int, run_id: str) -> None:
        """The scheduler's run log entry of this pending phase (one run for both phases)."""
        async with self._lock:
            if (pending := self.pending(slot)) is not None:
                pending["run_id"] = run_id
                await self._save()

    async def async_cancel(self, slot: int, reason: str) -> bool:
        async with self._lock:
            return await self._cancel(slot, reason, dt_util.utcnow())

    async def async_evaluate(self, now: datetime | None = None) -> None:
        async with self._lock:
            now = now or dt_util.utcnow()
            data = await self.async_data()
            for key, robot in list(data["robots"].items()):
                if (pending := robot["pending"]) is None:
                    continue
                slot = int(key)
                try:
                    await self._evaluate(slot, pending, now)
                except Exception:  # noqa: BLE001 - when in doubt, cancel
                    _LOGGER.exception("Roboti: two-phase check of robot %s failed", slot)
                    await self._cancel(slot, "completion_unknown", now)

    # internals ----------------------------------------------------------------------------
    def _observe(self, bindings: Mapping[str, str], slot: int, previous: bool) -> dict[str, Any]:
        vacuum = bindings.get(f"robot{slot}_vacuum")
        state = self.hass.states.get(vacuum) if vacuum else None
        roles = history_entities(self.hass, bindings, slot)
        in_cleaning = self.hass.states.get(roles["in_cleaning"]) if "in_cleaning" in roles else None

        def error(key: str) -> bool:
            entity = bindings.get(f"robot{slot}_{key}")
            value = self.hass.states.get(entity) if entity else None
            return value is not None and value.state.strip().lower() not in NO_ERROR

        return {
            "running": run_flag(
                state.state if state else None,
                in_cleaning.state if in_cleaning else None,
                previous,  # returning: the run neither starts nor ends there
            ),
            "robot_error": (state is not None and state.state == "error") or error("error"),
            "dock_error": error("dock_error"),
            "record": last_clean_record(self.hass, vacuum),
            "ready": readiness(self.hass, bindings, slot),
        }

    def _quiet(self, now: datetime) -> bool:
        scheduler = self.hass.data.get(DOMAIN, {}).get("robot_scheduler")
        return bool(scheduler is not None and scheduler.quiet_now(now))

    async def _evaluate(self, slot: int, pending: dict[str, Any], now: datetime) -> None:
        bindings = self._bindings()
        before = dict(pending)
        obs = self._observe(bindings, slot, pending["running"])
        action, reason = decide(pending, obs, now, self._quiet(now))
        if action == CANCEL:
            await self._cancel(slot, reason or "completion_unknown", now)
        elif action == START:
            await self._start_mop(bindings, slot, pending, now)
        elif pending != before:
            await self._save()
            self._push(slot)

    async def _start_mop(
        self, bindings: Mapping[str, str], slot: int, pending: dict[str, Any], now: datetime
    ) -> None:
        robot = self._robot(await self.async_data(), slot)
        pending["phase"] = "mop_starting"
        await self._save()  # exactly once: persisted before the command
        started = False
        try:
            if (history := self.hass.data.get(DOMAIN, {}).get("robot_history")) is not None:
                history.mark(slot)
            result = await async_apply_and_start(
                self.hass, bindings, slot, pending["settings"], pending["rooms"]
            )
            started = result.get("started") is True
        except Exception as err:  # noqa: BLE001 - reported as a cancelled mop phase
            _LOGGER.warning("Roboti: mop phase of robot %s failed: %s", slot, err)
        robot["pending"] = None
        robot["cancelled"] = None if started else {"reason": "mop_start_failed", "at": _iso(now)}
        await self._save()
        await self._ended(pending, None if started else "mop_start_failed")
        self._push(slot)

    async def _cancel(self, slot: int, reason: str, now: datetime) -> bool:
        robot = self._robot(await self.async_data(), slot)
        if (pending := robot["pending"]) is None:
            return False
        robot["pending"] = None
        robot["cancelled"] = {"reason": reason, "at": _iso(now)}
        await self._save()
        _LOGGER.info("Roboti: mop phase of robot %s cancelled (%s)", slot, reason)
        await self._ended(pending, reason)
        self._push(slot)
        return True

    async def _drop(self, slot: int, pending_id: str) -> None:
        async with self._lock:
            robot = self._robot(await self.async_data(), slot)
            if robot["pending"] is not None and robot["pending"]["id"] == pending_id:
                robot["pending"] = None
                await self._save()

    async def _ended(self, pending: Mapping[str, Any], reason: str | None) -> None:
        """Tell the scheduler (scheduled runs): ``None`` = phase 2 started, else the reason."""
        scheduler = self.hass.data.get(DOMAIN, {}).get("robot_scheduler")
        if scheduler is None or pending["source"] != "schedule":
            return
        try:
            await scheduler.async_two_phase_ended(pending, reason)
        except Exception:  # noqa: BLE001 - the log entry must not break the runner
            _LOGGER.exception("Roboti: schedule log update failed")

    def _push(self, slot: int) -> None:
        if (history := self.hass.data.get(DOMAIN, {}).get("robot_history")) is not None:
            history.push(slot)
