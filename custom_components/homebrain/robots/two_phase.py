"""Roboti (#277): „Vysát, potom vytřít“ as two runs for robots without the native mode.

A robot whose own features report the clean-then-mop mode as unsupported
(:func:`.sequence.vac_then_mop_support` → ``two_phase``) gets it from HomeBrain: phase 1 vacuums
the selection (mode ``vacuum``), phase 2 mops the same selection (mode ``mop``, same passes).
Both go through :func:`.presets.async_apply_and_start`, the path of every other start. This is
not a job engine: at most one waiting mop phase per robot and nothing else. Robots with the
native mode never come here.

Storage (``.storage/homebrain.robot_two_phase``, versioned)::

    {"robots": {"<slot>": {"pending": Pending | None, "cancelled": {reason, at} | None,
                            "last_sent_at": timestamp | None}}}

Pending retains the original robot, current map, rooms, mop settings, and manual or scheduled
run identity. It is saved before phase 1 is sent. The acknowledged dispatch, observed activity
and initial record let a later check match completion. An unacknowledged start cannot authorize mop.

Phase 2 starts only when phase 1 is provably complete: the robot's newest clean record
(:func:`.sequence.last_clean_record`) began with this run and reports completion, the robot is
docked/idle with a clear run flag and no robot or dock error, and the battery is at least the
scheduler's ``MIN_BATTERY`` (low battery = wait). A dock visit in
the middle of the run (mop wash, emptying, recharge) is not an end: the record stays open.
A finished record that does not report completion means no mopping (``completion_unknown``).

Unknown means wait, never start: after an HA restart or integration reload the robot, map or
capability (:meth:`TwoPhaseRunner._matches_robot`: yes / no / unknown), the run flag, errors,
readiness, quiet hours or the record may be unknown for a while. Only a provably different
robot, map or capability cancels; the limits (:data:`PHASE1_LIMIT`, :data:`COMPLETION_WAIT`,
:data:`MOP_WINDOW`) still end any wait. A wait found right before the phase 2 start returns the
phase to waiting as long as the start was not dispatched. While a new HomeBrain start is being
validated the mop phase is held (:meth:`TwoPhaseRunner.hold`: no start, cancels still work) and
cancelled (``new_start``) only once that start is valid.

Cancelled without starting anything (reason codes in :data:`REASONS`): dock or cancel from
HomeBrain (``stop``/``user``, silent), a stop or dock from elsewhere (``stopped_elsewhere``), a
pause from anywhere (``paused``), a valid new HomeBrain start on that robot, a run that ended
early, a run started elsewhere, a robot or dock error, more than :data:`MOP_WINDOW` after phase
1 ended, a scheduled run that would mop inside quiet hours.

Exactly once: ``phase`` becomes ``mop_starting`` and is saved BEFORE the phase 2 start. A pending
phase still in that state when HA starts again is dropped (``restart``): a crash may lose the mop
phase, it never runs it twice. A phase 1 that was still running resumes under the same rules.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Any, Final

from homeassistant.const import (
    ATTR_ENTITY_ID,
    ENTITY_MATCH_ALL,
    ENTITY_MATCH_NONE,
    EVENT_CALL_SERVICE,
    EVENT_STATE_CHANGED,
)
from homeassistant.core import Context, Event, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.helpers.target import TargetSelection, async_extract_referenced_entity_ids
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from .config import ROBOT_SLOTS
from .history import history_entities, parse_time
from .presets import PresetError, async_apply_and_start, clean_rooms, clean_settings
from .schedules import MIN_BATTERY, battery_level, readiness
from .sequence import clean_then_mop_capability, last_clean_record, phase_status

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY: Final = f"{DOMAIN}.robot_two_phase"
STORAGE_VERSION: Final = 1
TICK: Final = timedelta(seconds=30)
# Device timestamps have one-second resolution. A much later start belongs to another run.
START_WINDOW: Final = timedelta(minutes=1)
# Home Assistant polls the robot every 30-60 s, so „cleaning“ may be seen later than it began.
# Only for seeing it: the record of the run must still begin within START_WINDOW.
SEEN_WINDOW: Final = timedelta(minutes=3)
# Device time is rounded to seconds and can be slightly ahead of Home Assistant.
OBSERVATION_SLACK: Final = timedelta(seconds=2)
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
    "new_start_failed",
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
    "stopped_elsewhere",
    "paused",
)
# Cancelled by the user's own action: no notification, no note in the panel.
USER_REASONS: Final = frozenset({"user", "stop", "new_start"})
NO_ERROR: Final = ("none", "ok")
UNKNOWN: Final = (None, "unknown", "unavailable", "")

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
    vacuum, rooms, settings = raw.get("vacuum"), raw.get("rooms"), raw.get("settings")
    if (
        not isinstance(vacuum, str)
        or not vacuum.startswith("vacuum.")
        or rooms != clean_rooms(rooms)
    ):
        return None
    if not isinstance(settings, Mapping) or dict(settings) != mop_settings(settings):
        return None
    ended = parse_time(raw.get("ended_at"))
    idle = parse_time(raw.get("idle_since"))
    sent = parse_time(raw.get("sent_at"))
    return {
        "id": str(raw.get("id") or uuid.uuid4().hex[:12])[:32],
        "slot": slot,
        "vacuum": vacuum,
        "map": raw.get("map"),
        "rooms": rooms,
        "settings": dict(settings),
        "source": raw["source"],
        "schedule_id": str(raw["schedule_id"])[:32] if raw.get("schedule_id") else None,
        "schedule_name": str(raw["schedule_name"])[:80] if raw.get("schedule_name") else None,
        "run_id": str(raw["run_id"])[:32] if raw.get("run_id") else None,
        "started_at": _iso(started),
        "sent_at": _iso(sent) if sent else None,
        "previous_record": raw.get("previous_record"),
        "active_at": raw.get("active_at"),
        "interrupted": raw.get("interrupted") if raw.get("interrupted") in REASONS else None,
        "phase": raw["phase"],
        "ended_at": _iso(ended) if ended else None,
        "idle_since": _iso(idle) if idle else None,
        "rested": raw.get("rested") is True,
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
                "last_sent_at": entry.get("last_sent_at"),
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
    pending: dict[str, Any], obs: Mapping[str, Any], now: datetime, quiet: bool | None
) -> tuple[str, str | None]:
    """Next step of a waiting mop phase: ``(cancel, why)``, ``(wait, why)`` or ``(start, None)``.

    ``obs``: ``running`` (bool | None), ``robot_error``, ``dock_error`` (bool | None), ``record``
    (:func:`.sequence.last_clean_record`) and ``ready`` (:func:`.schedules.readiness`). Updates
    the completion and idle bookkeeping fields of ``pending``. After phase 1 ended, an unknown
    value (``None``, ``ready`` ``unavailable``, unknown quiet hours, record missing for now) is
    ``(wait, "unknown")``, never a start and never a cancel; the time limits still apply.
    """
    started = parse_time(pending["started_at"]) or now
    sent = parse_time(pending.get("sent_at"))
    ended = parse_time(pending.get("ended_at"))
    active = parse_time(pending.get("active_at"))
    running = obs.get("running")
    if pending.get("interrupted"):
        return CANCEL, pending["interrupted"]
    if obs.get("robot_error"):
        return CANCEL, "robot_error"
    if obs.get("dock_error"):
        return CANCEL, "dock_error"
    if obs.get("paused"):
        return CANCEL, "paused"
    if sent is None:
        return CANCEL, "completion_unknown"
    if active is not None and pending.get("idle_since") and running:
        return CANCEL, "started_elsewhere"
    if active is None and running and sent <= now <= sent + SEEN_WINDOW:
        active = now
        pending["active_at"] = _iso(active)
    record = obs.get("record")
    matching = False
    if record is not None and record["begin"] >= sent.replace(microsecond=0):
        if (
            record["begin"] > sent + START_WINDOW
            or (active is not None and record["begin"] > active + OBSERVATION_SLACK)
            or record.get("start_type") not in (None, 2)  # app, including the HA command
            or record.get("clean_type") not in (None, 3 if pending.get("rooms") else 1)
        ):
            return CANCEL, "started_elsewhere"
        if record["end"] is not None:
            if active is None or record["end"] > now or record["complete"] is None:
                return CANCEL, "completion_unknown"
            if not record["complete"]:
                return CANCEL, "ended_early"
            if _iso(record["begin"]) == pending.get("previous_record") or (
                ended is not None and record["end"] != ended
            ):
                return CANCEL, "completion_unknown"
            ended = record["end"]
            pending["ended_at"] = _iso(ended)
            matching = True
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
    scheduled = pending["source"] == "schedule"
    if scheduled and quiet:
        return CANCEL, "quiet_hours"
    ready = obs.get("ready")
    if ready == "robot_error":
        return CANCEL, "robot_error"
    if ready == "battery":
        return WAIT, "battery"
    if (
        not matching
        or running is None
        or obs.get("robot_error") is None
        or obs.get("dock_error") is None
        or ready == "unavailable"
        or (scheduled and quiet is None)
    ):
        # Unknown for now (HA restart, integration reload): wait; MOP_WINDOW bounds the wait.
        return WAIT, "unknown"
    if ready:
        return CANCEL, "completion_unknown"
    return START, None


class TwoPhaseRunner:
    """Owns the pending mop phases (store, 30 s check, phase 2 start, cancel)."""

    def __init__(self, hass: HomeAssistant, bindings: Callable[[], Mapping[str, str]]) -> None:
        self.hass = hass
        self._bindings = bindings
        self._store = _VersionedStore(hass, STORAGE_VERSION, STORAGE_KEY)
        self._data: dict[str, Any] | None = None
        self._lock = asyncio.Lock()
        self._load_lock = asyncio.Lock()
        self._start_locks = {slot: asyncio.Lock() for slot in ROBOT_SLOTS}
        self._preparing: set[str] = set()
        self._held: dict[int, int] = {}
        self._unsubs: list[Callable[[], None]] = []
        self._stopping = False
        self._dropped: list[dict[str, Any]] = []

    # lifecycle ----------------------------------------------------------------------------
    async def async_data(self) -> dict[str, Any]:
        """Load exactly one shared view of the durable pending phases."""
        async with self._load_lock:
            if self._data is not None:
                return self._data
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
        self._stopping = False
        if not self._unsubs:
            self._unsubs = [
                async_track_time_interval(self.hass, self._async_on_tick, TICK),
                self.hass.bus.async_listen(EVENT_CALL_SERVICE, self._on_service),
                self.hass.bus.async_listen(EVENT_STATE_CHANGED, self._on_state_changed),
            ]
        await self.async_evaluate()

    async def async_stop(self) -> None:
        self._stopping = True
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        async with self._lock:
            if self._data is not None:
                await self._save()

    async def _async_on_tick(self, now: datetime) -> None:
        await self.async_evaluate(now)

    async def _save(self) -> None:
        await self._store.async_save(await self.async_data())

    def _robot(self, data: dict[str, Any], slot: int) -> dict[str, Any]:
        return data["robots"].setdefault(str(slot), {"pending": None, "cancelled": None})

    # API ----------------------------------------------------------------------------------
    def start_lock(self, slot: int) -> asyncio.Lock:
        """Serialize setting changes and dispatch from HomeBrain start requests on one robot."""
        return self._start_locks[slot]

    @contextmanager
    def hold(self, slot: int) -> Iterator[None]:
        """Delay the waiting mop phase while a new HomeBrain start is being validated.

        Only blocks a START (also one already preparing in :meth:`_start_mop`); every cancel
        still works. Counted, so concurrent requests each release only their own hold.
        """
        self._held[slot] = self._held.get(slot, 0) + 1
        try:
            yield
        finally:
            self._held[slot] -= 1
            if not self._held[slot]:
                del self._held[slot]

    def recently_dispatched(self, slot: int) -> bool:
        """A new phase-one record could be confused with the previous start in this window."""
        if self._data is None:
            return False
        sent = parse_time(self._data["robots"].get(str(slot), {}).get("last_sent_at"))
        return sent is not None and dt_util.utcnow() <= sent + START_WINDOW

    def idle(self, bindings: Mapping[str, str], slot: int) -> bool:
        """Robot provably at rest (the phase 1 precondition); busy or unknown is ``False``."""
        return self._observe(bindings, slot)["running"] is False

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
        run_id: str | None = None,
    ) -> dict[str, Any]:
        """Phase 1 (vacuum) now; the mop phase is stored first and dropped if the start fails."""
        pending = {
            "id": uuid.uuid4().hex[:12],
            "slot": slot,
            "vacuum": bindings[f"robot{slot}_vacuum"],
            "map": self._selected_map(self._bindings(), slot),
            "rooms": list(rooms),
            "settings": mop_settings(settings),
            "source": source if source in SOURCES else "manual",
            "schedule_id": schedule.get("id") if schedule else None,
            "schedule_name": schedule.get("name") if schedule else None,
            "run_id": run_id,
            "started_at": _iso(dt_util.utcnow()),
            "sent_at": None,
            "previous_record": None,
            "active_at": None,
            "interrupted": None,
            "phase": "vacuum",
            "ended_at": None,
            "idle_since": None,
            "rested": False,
        }
        if pending["map"] in UNKNOWN[1:]:
            raise PresetError("unavailable", "Current robot map is unknown")
        if self._observe(bindings, slot)["running"] is not False:
            raise PresetError("not_ready", "Robot is not idle")
        sent_at: datetime | None = None
        context = Context()

        def before_start() -> None:
            nonlocal sent_at
            obs = self._observe(bindings, slot)
            if (
                self._stopping
                or self.pending(slot) is not pending
                or pending["interrupted"]
                or self._matches_robot(pending) is not True
                or obs["running"] is not False
                or obs["robot_error"] is not False
                or obs["dock_error"] is not False
            ):
                raise PresetError("not_ready", "Robot is not ready to vacuum")
            record = obs["record"]
            pending["previous_record"] = _iso(record["begin"]) if record else None
            pending["context_id"] = context.id
            sent_at = dt_util.utcnow()

        self._preparing.add(pending["id"])
        try:
            async with self._lock:
                robot = self._robot(await self.async_data(), slot)
                robot["pending"], robot["cancelled"] = pending, None
                robot["last_sent_at"] = pending["started_at"]
                await self._save()
            result = await async_apply_and_start(
                self.hass,
                bindings,
                slot,
                vacuum_settings(settings),
                rooms,
                before_phase_start=before_start,
                phase_context=context,
            )
            if result.get("started") is not True or sent_at is None:
                raise PresetError("not_ready", "Robot did not start vacuuming")
            async with self._lock:
                robot["last_sent_at"] = _iso(sent_at)
                if self.pending(slot) is not pending or pending["interrupted"]:
                    await self._save()
                    raise PresetError("not_ready", "Vacuuming was interrupted at start")
                pending["sent_at"] = _iso(sent_at)
                if self._observe(bindings, slot)["running"] is True:
                    pending["active_at"] = _iso(dt_util.utcnow())
                await self._save()
        except BaseException:
            await self._drop(slot, pending["id"])
            raise
        finally:
            self._preparing.discard(pending["id"])
        self._push(slot)
        return {**result, "two_phase": True}

    async def async_cancel(self, slot: int, reason: str) -> bool:
        """Interrupt preparation immediately, then wait for durable cancellation."""
        await self.async_data()
        pending = self._interrupt(slot, reason)
        if pending is None:
            return False
        await self._finish_interrupt(slot, pending)
        return True

    async def async_new_start_failed(self, slot: int, replaced: Mapping[str, Any]) -> None:
        """The start that replaced a waiting mop phase did not start: say that nothing mops."""
        async with self._lock:
            robot = self._robot(await self.async_data(), slot)
            if robot["pending"] is not None:
                return
            robot["cancelled"] = {"reason": "new_start_failed", "at": _iso(dt_util.utcnow())}
            await self._save()
            await self._ended(replaced, "new_start_failed")
        self._push(slot)

    async def _finish_interrupt(self, slot: int, pending: dict[str, Any]) -> None:
        async with self._lock:
            if self.pending(slot) is pending:
                await self._cancel(slot, pending["interrupted"], dt_util.utcnow())

    async def async_evaluate(self, now: datetime | None = None) -> None:
        async with self._lock:
            now = now or dt_util.utcnow()
            data = await self.async_data()
            for key, robot in list(data["robots"].items()):
                if (pending := robot["pending"]) is None or pending["id"] in self._preparing:
                    continue
                slot = int(key)
                try:
                    await self._evaluate(slot, pending, now)
                except Exception:  # noqa: BLE001 - when in doubt, cancel
                    _LOGGER.exception("Roboti: two-phase check of robot %s failed", slot)
                    await self._cancel(slot, "completion_unknown", now)

    # internals ----------------------------------------------------------------------------
    def _interrupt(self, slot: int, reason: str) -> dict[str, Any] | None:
        pending = self.pending(slot)
        if pending is None or pending.get("dispatched"):
            return None
        pending["interrupted"] = pending.get("interrupted") or reason
        return pending

    @callback
    def _record_interruption(self, slot: int, pending: dict[str, Any], reason: str) -> None:
        if not pending.get("interrupted") and self._interrupt(slot, reason) is not None:
            self.hass.async_create_task(self._finish_interrupt(slot, pending))

    @callback
    def _on_service(self, event: Event) -> None:
        if event.data["domain"] != "vacuum":
            return
        service, data = event.data["service"], event.data["service_data"]
        # „Do doku“ from HomeBrain cancels first (reason ``stop``), so this one finds the mop
        # phase already interrupted and stays silent; any other stop or dock is reported.
        if service in ("stop", "return_to_base"):
            reason = "stopped_elsewhere"
        elif service == "pause":
            reason = "paused"  # after „Pokračovat“ nothing mops any more: say so
        elif service in ("start", "clean_area", "clean_spot") or (
            service == "send_command"
            and data.get("command")
            in ("app_start", "app_segment_clean", "app_zoned_clean", "app_spot")
        ):
            reason = "started_elsewhere"
        else:
            return
        targets = self._service_targets(data)
        for slot in ROBOT_SLOTS:
            if (
                (pending := self.pending(slot)) is not None
                and (targets is None or pending["vacuum"] in targets)
                and event.context.id != pending.get("context_id")
            ):
                self._record_interruption(slot, pending, reason)

    def _service_targets(self, data: Mapping[str, Any]) -> set[str] | None:
        """Entities a vacuum service call is aimed at; ``None`` = every robot.

        ``device_id`` / ``area_id`` / floor / label targets are resolved through the registries,
        so a call aimed at one robot cancels only that robot's mop phase. An entity registry id
        (device actions in automations send that instead of the ``entity_id``) is translated to
        its ``entity_id``. No target, ``all`` or a target that cannot be resolved (unknown device,
        area or registry id) counts as every robot.
        """
        entities = data.get(ATTR_ENTITY_ID)
        if isinstance(entities, str):
            entities = [entity.strip() for entity in entities.split(",")]
        if isinstance(entities, list) and ENTITY_MATCH_ALL not in entities:
            registry = er.async_get(self.hass)
            resolved = [
                entity
                if entity == ENTITY_MATCH_NONE
                else er.async_resolve_entity_id(registry, entity)
                for entity in map(str, entities)
            ]
            if None in resolved:
                return None
            entities = resolved
        selection = TargetSelection({**data, ATTR_ENTITY_ID: entities})
        if not selection.has_any_target or ENTITY_MATCH_ALL in selection.entity_ids:
            return None
        selected = async_extract_referenced_entity_ids(self.hass, selection)
        if (
            selected.missing_devices
            or selected.missing_areas
            or selected.missing_floors
            or selected.missing_labels
        ):
            return None
        return selected.referenced | selected.indirectly_referenced

    @callback
    def _on_state_changed(self, event: Event) -> None:
        entity = event.data["entity_id"]
        new_state = event.data["new_state"]
        if new_state is None:
            return
        value = new_state.state
        bindings = self._bindings()
        for slot in ROBOT_SLOTS:
            if (pending := self.pending(slot)) is None or pending.get("dispatched"):
                continue
            if entity == pending["vacuum"]:
                if value == "paused":
                    self._record_interruption(slot, pending, "paused")
                elif value == "error":
                    self._record_interruption(slot, pending, "robot_error")
                elif value == "cleaning" and (sent := parse_time(pending.get("sent_at"))):
                    if pending.get("rested") or (
                        pending.get("active_at") and pending.get("idle_since")
                    ):
                        self._record_interruption(slot, pending, "started_elsewhere")
                    elif (
                        not pending.get("active_at")
                        and sent <= event.time_fired <= sent + SEEN_WINDOW
                    ):
                        # A check between the command and this state saw the robot still at
                        # rest: that was the wait for phase 1, not its end.
                        pending["active_at"] = _iso(event.time_fired)
                        pending["idle_since"] = None
                        self.hass.async_create_task(self._save_seen(slot, pending))
            elif value not in NO_ERROR and value not in UNKNOWN:
                if entity == bindings.get(f"robot{slot}_error"):
                    self._record_interruption(slot, pending, "robot_error")
                elif entity == bindings.get(f"robot{slot}_dock_error"):
                    self._record_interruption(slot, pending, "dock_error")

    async def _save_seen(self, slot: int, pending: dict[str, Any]) -> None:
        """Persist the observed start: after an HA restart the mop phase depends on it."""
        async with self._lock:
            if self.pending(slot) is pending:
                await self._save()

    def _selected_map(self, bindings: Mapping[str, str], slot: int) -> str | None:
        entity = bindings.get(f"robot{slot}_selected_map")
        state = self.hass.states.get(entity) if entity else None
        return state.state if state else "unknown" if entity else None

    def _matches_robot(self, pending: Mapping[str, Any]) -> bool | None:
        """Same robot, map and capability: ``True``, provably not: ``False``, unknown: ``None``.

        Unknown (unbound vacuum, map ``unknown``/``unavailable``, capability ``None``) is normal
        for a while after an HA restart or integration reload. Only ``True`` may start anything.
        """
        bindings, slot = self._bindings(), pending["slot"]
        vacuum = bindings.get(f"robot{slot}_vacuum")
        selected = self._selected_map(bindings, slot)
        capability = clean_then_mop_capability(self.hass, pending["vacuum"])
        if (
            (vacuum is not None and vacuum != pending["vacuum"])
            or (selected not in UNKNOWN[1:] and selected != pending["map"])
            or capability is True
        ):
            return False
        if vacuum is None or selected in UNKNOWN[1:] or capability is None:
            return None
        return True

    def _observe(self, bindings: Mapping[str, str], slot: int) -> dict[str, Any]:
        vacuum = bindings.get(f"robot{slot}_vacuum")
        state = self.hass.states.get(vacuum) if vacuum else None
        roles = history_entities(self.hass, bindings, slot)
        in_cleaning = self.hass.states.get(roles["in_cleaning"]) if "in_cleaning" in roles else None
        raw_run, raw_error, raw_dock_error, dock_type = phase_status(self.hass, vacuum)

        def error(key: str, raw: int | None) -> bool | None:
            entity = bindings.get(f"robot{slot}_{key}")
            value = self.hass.states.get(entity) if entity else None
            if raw is not None and raw > 0:
                return True
            if raw is not None and raw < 0:
                return None
            if value is not None:
                word = value.state.strip().lower()
                return None if word in UNKNOWN else word not in NO_ERROR
            return False if raw == 0 else None

        running = None
        if state is not None and state.state in ("cleaning", "paused", "returning"):
            running = True
        elif state is not None and state.state in ("idle", "docked"):
            if raw_run in (1, 2, 3) or (in_cleaning is not None and in_cleaning.state == "on"):
                running = True
            elif raw_run == 0 or (
                raw_run is None and in_cleaning is not None and in_cleaning.state == "off"
            ):
                running = False
        ready = readiness(self.hass, bindings, slot)
        level = battery_level(self.hass, bindings, slot)
        if ready is None and (level is None or not MIN_BATTERY <= level <= 100):
            ready = "unavailable"

        return {
            "running": running,
            "paused": state is not None and state.state == "paused",
            "robot_error": True
            if state is not None and state.state == "error"
            else error("error", raw_error),
            "dock_error": False
            if dock_type == 0 and not bindings.get(f"robot{slot}_dock_error")
            else error("dock_error", raw_dock_error),
            "record": last_clean_record(self.hass, vacuum),
            "ready": ready,
        }

    def _quiet(self, now: datetime) -> bool | None:
        scheduler = self.hass.data.get(DOMAIN, {}).get("robot_scheduler")
        return scheduler.quiet_now(now) if scheduler is not None else None

    def _decide(
        self, bindings: Mapping[str, str], slot: int, pending: dict[str, Any], now: datetime
    ) -> tuple[str, str | None]:
        """:func:`decide` for the current robot: a provably different robot, map or capability
        cancels; an unknown one keeps the limits of :func:`decide` but never starts."""
        match = self._matches_robot(pending)
        if match is False:
            return CANCEL, "completion_unknown"
        action, reason = decide(pending, self._observe(bindings, slot), now, self._quiet(now))
        if match is None and action == START:
            return WAIT, "unknown"
        if action == START and self._held.get(slot):
            return WAIT, "held"
        return action, reason

    async def _evaluate(self, slot: int, pending: dict[str, Any], now: datetime) -> None:
        bindings = self._bindings()
        before = dict(pending)
        action, reason = self._decide(bindings, slot, pending, now)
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
        action, reason = CANCEL, None

        def verify_start() -> None:
            nonlocal action, reason
            checked_at = max(now, dt_util.utcnow())
            action, reason = (CANCEL, "completion_unknown")
            if not self._stopping:
                action, reason = self._decide(bindings, slot, pending, checked_at)
            if action != START:
                raise PresetError("not_ready", "Robot is no longer ready to mop")

        def before_start() -> None:
            verify_start()
            pending["dispatched"] = True
            if (history := self.hass.data.get(DOMAIN, {}).get("robot_history")) is not None:
                history.mark(slot)

        try:
            verify_start()
            result = await async_apply_and_start(
                self.hass,
                bindings,
                slot,
                pending["settings"],
                pending["rooms"],
                before_phase_start=before_start,
            )
            started = result.get("started") is True
        except Exception as err:  # noqa: BLE001 - reported as a cancelled mop phase
            _LOGGER.warning("Roboti: mop phase of robot %s failed: %s", slot, err)
        if not started:
            if action == WAIT and not pending.get("dispatched") and not pending.get("interrupted"):
                # Nothing was sent: back to waiting, the next tick checks again.
                pending["phase"] = "vacuum"
                await self._save()
                self._push(slot)
                return
            if pending.get("interrupted"):
                reason = pending["interrupted"]
            elif action != CANCEL or pending.get("dispatched"):
                reason = "mop_start_failed"
            await self._cancel(slot, reason or "mop_start_failed", now)
            return
        await self._ended(pending, None)
        robot["pending"], robot["cancelled"] = None, None
        await self._save()
        self._push(slot)

    async def _cancel(self, slot: int, reason: str, now: datetime) -> bool:
        if reason not in REASONS:
            _LOGGER.error("Roboti: unknown mop cancel reason %r", reason)
            reason = "completion_unknown"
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
