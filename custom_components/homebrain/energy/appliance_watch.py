"""Track metered laundry programs. The watcher only reads HA states and sends notifications."""

from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, tzinfo
from math import isfinite
from typing import Any

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from ..bindings import get_bindings
from ..const import DOMAIN
from .pv_forecast import OPTION_KEY
from .pv_watch import dispatch_notify, watts_of

APPLIANCES = {
    "washer": ("Pračka", "Pračka doprala", 8),
    "dryer": ("Sušička", "Sušička dosušila", 10),
}
RECIPIENT_KEY = "appliance_notify_recipient"
THRESHOLD_DEFAULT = 10
THRESHOLD_RANGE = (1, 100)
QUIET_RANGE = (2, 30)
MIN_RUN = 10 * 60
CANDIDATE_MAX_PAUSE = 3 * 60
# Between a wash heating 60 % of the time and half-duty anti-crease bursts.
CANDIDATE_DUTY = 0.55
# One ordinary pause must not move the start; repeated sparse bursts must.
CANDIDATE_MAX_SHORTFALL = 60
MAX_RESTORED_AGE = 30 * 60
NOTICE_LIFETIME = 2 * 60 * 60


def _option(options: dict[str, Any], key: str, default: float, bounds: tuple[int, int]) -> float:
    value = _number(options.get(key))
    return value if value is not None and bounds[0] <= value <= bounds[1] else default


def _number(raw: Any) -> float | None:
    try:
        value = float(raw)
    except (ValueError, TypeError):
        return None
    return value if isfinite(value) and not isinstance(raw, bool) else None


def _time_with_preposition(hour: int, minute: int) -> str:
    """Format a local Czech clock time in a completion message."""
    preposition = "ve" if hour in (2, 3, 4, 12, 13, 14, 20, 21, 22, 23, 24) else "v"
    return f"{preposition} {hour}:{minute:02d}"


@dataclass
class Run:
    """Evidence accumulated since the first above-threshold reading."""

    started_at: float
    last_high: float
    initial_kwh: float | None
    latest_kwh: float | None
    quiet_since: float | None = None

    def track_energy(self, energy: float | None) -> None:
        """Invalidate the difference once a counter is missing or decreases."""
        previous = self.latest_kwh
        self.latest_kwh = (
            energy if energy is not None and previous is not None and energy >= previous else None
        )


@dataclass
class Candidate(Run):
    """Measure powered time against pauses while the previous finish is visible."""

    powered_seconds: float = 0

    def observe(self, now: float, high: bool, energy: float | None) -> None:
        """Accumulate the previous high interval and remember the start of any pause."""
        if self.quiet_since is None:
            self.powered_seconds += now - self.last_high
            self.last_high = now
        if high:
            self.last_high = now
            self.quiet_since = None
        elif self.quiet_since is None:
            self.quiet_since = now
        self.track_energy(energy)

    def shortfall(self, now: float) -> float:
        """Return powered seconds missing to the program duty since the start."""
        return CANDIDATE_DUTY * (now - self.started_at) - self.powered_seconds


@dataclass
class Finish:
    """The confirmed program end, shared by the phone and the WebSocket view."""

    started_at: float
    ended_at: float
    finished_at: float
    energy_kwh: float | None

    @property
    def expires_at(self) -> float:
        """Keep the finish visible for two hours from the end of activity."""
        return self.ended_at + NOTICE_LIFETIME

    def notification(self, slot: str, tz: tzinfo) -> dict[str, Any]:
        """Build the Czech payload for the single allowed HA service."""
        end = datetime.fromtimestamp(self.ended_at, tz)
        hours, minutes = divmod(int(self.ended_at - self.started_at) // 60, 60)
        duration = " ".join(
            part
            for part in (f"{hours} h" if hours else "", f"{minutes} min" if minutes else "")
            if part
        )
        message = f"Program doběhl {_time_with_preposition(end.hour, end.minute)}, běžel {duration}"
        if self.energy_kwh is not None:
            energy = f"{self.energy_kwh:.3f}".rstrip("0").rstrip(".").replace(".", ",")
            message += f" a spotřeboval {energy} kWh"
        return {
            "title": APPLIANCES[slot][1],
            "message": message + ".",
            "priority": "normal",
            "channel": "push",
            "module": "energy",
            "tag": f"energy.appliance.{slot}",
        }


@dataclass
class Cycle:
    """Persisted per-plug state including an unconfirmed post-program burst."""

    run: Run | None = None
    finish: Finish | None = None
    candidate: Candidate | None = None
    last_burst: float | None = None
    missing_since: float | None = None
    awaiting_idle: bool = False
    restored: bool = False

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Cycle":
        """Resume saved evidence and mark a running program for startup reconciliation."""
        run = Run(**raw["run"]) if raw.get("run") else None
        if run:
            run.quiet_since = None  # Low power during downtime is unobserved.
        return cls(
            run=run,
            finish=Finish(**raw["finish"]) if raw.get("finish") else None,
            last_burst=raw.get("last_burst"),
            missing_since=raw.get("missing_since"),
            awaiting_idle=bool(raw.get("awaiting_idle")),
            restored=run is not None,
        )

    def advance(
        self, now: float, watts: float | None, energy: float | None, threshold: float, quiet: float
    ) -> Finish | None:
        """Advance one sample and return a finish only on its first confirmation."""
        if self.finish and now >= self.finish.expires_at:
            self.finish = None  # Continuing bursts still need the duty check below.
        if watts is None:
            if self.missing_since is None:
                self.missing_since = now
            self.candidate = None
            if self.run:
                self.run.quiet_since = None
                self.run.track_energy(energy)
                if now - self.missing_since >= quiet:
                    self._drop_interrupted_run()
            return None

        recovering = self.missing_since is not None
        if self.missing_since is not None and now - self.missing_since >= quiet and self.run:
            self._drop_interrupted_run()
        self.missing_since = None

        if self.awaiting_idle:
            # High power on return could still be the interrupted program.
            self.awaiting_idle = watts > threshold
            return None

        candidate = self.candidate
        if (
            candidate
            and candidate.quiet_since is not None
            and now - candidate.quiet_since > CANDIDATE_MAX_PAUSE
        ):
            self.candidate = None

        if watts > threshold:
            # The next high reading can arrive before the quiet-period poll.
            confirmed = self._complete(now, quiet)
            self.restored = False
            if self.run:
                self.run.last_high = now
                self.run.quiet_since = None
                self.run.track_energy(energy)
            elif self._bursts_expected(now, quiet):
                self.last_burst = now
                candidate = self.candidate
                if candidate:
                    candidate.observe(now, True, energy)
                if candidate is None or candidate.shortfall(now) > CANDIDATE_MAX_SHORTFALL:
                    self.candidate = Candidate(now, now, energy, energy)
                elif candidate.powered_seconds >= MIN_RUN and candidate.shortfall(now) <= 0:
                    self.run = Run(
                        candidate.started_at,
                        candidate.last_high,
                        candidate.initial_kwh,
                        candidate.latest_kwh,
                    )
                    self.candidate = self.finish = self.last_burst = None
            else:
                self.run = Run(now, now, energy, energy)
            return confirmed

        if self.candidate:
            if self.candidate.quiet_since is None:
                self.last_burst = now
            self.candidate.observe(now, False, energy)
        run = self.run
        if run is None:
            return None
        run.track_energy(energy)
        if run.quiet_since is None:
            if not self.restored and not recovering:
                run.last_high = now
            run.quiet_since = now
        return self._complete(now, quiet)

    def _bursts_expected(self, now: float, quiet: float) -> bool:
        """Keep the anti-crease check until the drum has really stayed quiet."""
        return (
            self.finish is not None
            or self.candidate is not None
            or (self.last_burst is not None and now - self.last_burst < quiet)
        )

    def _drop_interrupted_run(self) -> None:
        self.run = None
        self.awaiting_idle = True

    def _complete(self, now: float, quiet: float) -> Finish | None:
        run = self.run
        if run is None or run.quiet_since is None or now - run.quiet_since < quiet:
            return None
        self.run = None
        if run.last_high - run.started_at < MIN_RUN:
            return None
        if self.restored and now - run.last_high > MAX_RESTORED_AGE:
            return None
        kwh = (
            run.latest_kwh - run.initial_kwh
            if run.latest_kwh is not None and run.initial_kwh is not None
            else None
        )
        self.finish = Finish(run.started_at, run.last_high, now, kwh)
        return self.finish

    def snapshot(self, threshold: float) -> dict[str, Any]:
        """Build the read-only view, omitting a previous finish while data is missing."""
        finish = self.finish if self.missing_since is None else None
        run = self.run

        def iso(ts: float | None) -> str | None:
            return datetime.fromtimestamp(ts, dt_util.UTC).isoformat() if ts is not None else None

        state = "idle"
        if self.missing_since is not None:
            state = "unknown"
        elif self.awaiting_idle or (run and run.quiet_since is None):
            state = "running"
        elif finish:
            state = "finished"
        return {
            "state": state,
            "started_at": iso(run.started_at if run else finish.started_at if finish else None),
            "ended_at": iso(finish.ended_at if finish else None),
            "finished_at": iso(finish.finished_at if finish else None),
            "expires_at": iso(finish.expires_at if finish else None),
            "energy_kwh": finish.energy_kwh if finish else None,
            "threshold_w": threshold,
        }


@dataclass
class Meter:
    """Bindings and cycle evidence for one appliance, isolated from other plugs."""

    entities: dict[str, str] = field(default_factory=dict)
    cycle: Cycle = field(default_factory=Cycle)


class ApplianceWatch:
    """Sample bound meters on state changes and check quiet periods on a timer."""

    def __init__(self, hass: HomeAssistant, entry: Any) -> None:
        self.hass = hass
        self.entry = entry
        self._meters: dict[str, Meter] = {}
        self._views: dict[str, Any] = {}
        self._store: Store = Store(hass, 1, f"{DOMAIN}.appliance_watch")
        self._unsub_timer: Callable[[], None] | None = None
        self._unsub_states: Callable[[], None] | None = None

    async def async_start(self) -> None:
        """Restore evidence and attach listeners once HA is running."""
        saved = await self._store.async_load() or {}
        self._meters = {
            slot: Meter(raw["entities"], Cycle.from_dict(raw["cycle"]))
            for slot, raw in saved.items()
            if slot in APPLIANCES
        }
        self._unsub_timer = async_track_time_interval(self.hass, self._tick, timedelta(seconds=30))
        self._tick(dt_util.utcnow(), refresh=True)

    async def async_stop(self) -> None:
        """Remove listeners and persist the last observed progress."""
        if self._unsub_timer:
            self._unsub_timer()
            self._unsub_timer = None
            if self._unsub_states:
                self._unsub_states()
                self._unsub_states = None
            await self._store.async_save(self._payload())

    async def async_refresh(self) -> None:
        """Follow binding and settings edits without reloading HA."""
        if self._unsub_timer:
            self._tick(dt_util.utcnow(), refresh=True)

    def _payload(self) -> dict[str, Any]:
        return {slot: asdict(meter) for slot, meter in self._meters.items()}

    def _follow_bindings(self) -> None:
        bindings = get_bindings(self.entry).get("energy", {})
        meters = {}
        for slot in APPLIANCES:
            entities = {
                kind: entity
                for kind in ("power", "energy", "switch")
                if (entity := bindings.get(f"energy_appliance_{slot}_{kind}"))
            }
            if "power" not in entities:
                continue
            existing = self._meters.get(slot)
            meters[slot] = (
                existing if existing and existing.entities == entities else Meter(entities)
            )
        self._meters = meters
        if self._unsub_states:
            self._unsub_states()
        ids = {entity for meter in meters.values() for entity in meter.entities.values()}
        self._unsub_states = (
            async_track_state_change_event(self.hass, ids, self._changed) if ids else None
        )

    @callback
    def _changed(self, event: Event) -> None:
        """Record changes between timer ticks, including short dropouts and counter resets."""
        self._tick(event.time_fired, save=False)

    @callback
    def _tick(self, now: datetime, *, refresh: bool = False, save: bool = True) -> None:
        """Read the three allowed bindings per appliance and advance their evidence."""
        if refresh:
            self._follow_bindings()
        options = self.entry.options.get(OPTION_KEY) or {}
        plans = []
        self._views = {}
        for slot, meter in self._meters.items():
            threshold = _option(options, f"{slot}_threshold_w", THRESHOLD_DEFAULT, THRESHOLD_RANGE)
            quiet = _option(options, f"{slot}_quiet_minutes", APPLIANCES[slot][2], QUIET_RANGE)
            power = self.hass.states.get(meter.entities["power"])
            switch_id = meter.entities.get("switch")
            switch = self.hass.states.get(switch_id) if switch_id else None
            watts = None
            if (
                power
                and power.attributes.get("unit_of_measurement") in ("W", "kW")
                and (not switch_id or (switch and switch.state == "on"))
            ):
                watts = _number(watts_of(power))
            energy_id = meter.entities.get("energy")
            energy = self.hass.states.get(energy_id) if energy_id else None
            kwh = (
                _number(energy.state)
                if energy and energy.attributes.get("unit_of_measurement") == "kWh"
                else None
            )
            finish = meter.cycle.advance(now.timestamp(), watts, kwh, threshold, quiet * 60)
            self._views[slot] = meter.cycle.snapshot(threshold)
            if finish:
                tz = dt_util.get_time_zone(self.hass.config.time_zone) or dt_util.UTC
                plans.append(finish.notification(slot, tz))
        if plans:
            recipient = str(options.get(RECIPIENT_KEY) or "").strip()
            self.hass.async_create_task(self._notify(recipient, plans))
        elif save and (self._meters or refresh):
            self._store.async_delay_save(self._payload, 5)

    async def _notify(self, recipient: str, plans: list[dict[str, Any]]) -> None:
        # Store the transition before calling the service so a restart never replays it.
        await self._store.async_save(self._payload())
        await dispatch_notify(
            self.hass,
            recipient,
            plans,
            has_service=lambda: self.hass.services.has_service(DOMAIN, "notify"),
        )

    def snapshot(self) -> dict[str, Any]:
        """Return the same confirmed results used for push, without binding identifiers."""
        return self._views
