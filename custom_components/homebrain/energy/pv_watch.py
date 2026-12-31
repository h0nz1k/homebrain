"""Hlídání výroby FVE: pure rules plus a read-only 60 s poller.

Detects missing PV data, a plant that stays near zero while the sun is up, a dead
string and a few GoodWe work modes. It never calls an inverter service. The only
optional service call is ``homebrain.notify``, and only when a recipient is set.
Night (low sun elevation) is not a fault. State survives a restart via Store, the
same way heating alerts do. This module does not read the recorder and does not
decide why a panel slowly lost power.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any, Literal

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from .pv_forecast import OPTION_KEY

_LOGGER = logging.getLogger(__name__)

NBSP = "\u00a0"
SUN_ENTITY = "sun.sun"
STORE_KEY = "homebrain.energy_pv_watch"
STORE_VERSION = 1
DATA_KEY = "pv_watch"
POLL_INTERVAL = timedelta(seconds=60)
STARTUP_NOTIFY_SKIP_POLLS = 2
NOTIFY_RATE_LIMIT = timedelta(minutes=30)

RuleId = Literal["no_data", "no_production", "string_dead", "inverter_state"]
RulePhase = Literal["ok", "pending", "active", "off", "night"]
Severity = Literal["info", "notice", "warning", "critical"]
RULE_IDS: tuple[RuleId, ...] = ("no_data", "no_production", "string_dead", "inverter_state")
_MISSING = frozenset({"unavailable", "unknown", "none", ""})
_KNOWN_MODES = frozenset(
    {
        "Wait Mode",
        "Normal (On-Grid)",
        "Normal (Off-Grid)",
        "Fault Mode",
        "Flash Mode",
        "Check Mode",
    }
)
# Modes that prove the inverter left a fault or island state. A missing state or
# an unrecognised text is not proof, so an active alert holds through it.
_RECOVERED_MODES = _KNOWN_MODES - {"Fault Mode", "Normal (Off-Grid)"}
_RECOVERY_TITLE = {
    "no_data": "FVE znovu vyrábí",
    "no_production": "FVE znovu vyrábí",
    "string_dead": "FVE znovu vyrábí",
    "inverter_state": "Střídač je znovu v normálním provozu",
}


@dataclass(frozen=True)
class PvWatchThresholds:
    """Defaults for a plant that still makes tens of watts at a low winter sun.

    Every duration is a debounce or a clear delay. Changing a field does not
    touch the inverter; the poller only reads sensors and may notify.
    """

    no_data_elevation_deg: float = 5.0
    no_data_stale: timedelta = timedelta(minutes=15)
    no_data_debounce: timedelta = timedelta(minutes=30)
    no_data_clear: timedelta = timedelta(minutes=5)
    no_production_elevation_deg: float = 10.0
    no_production_below_w: float = 20.0
    no_production_debounce: timedelta = timedelta(minutes=60)
    no_production_clear: timedelta = timedelta(minutes=15)
    string_low_w: float = 5.0
    string_other_w: float = 100.0
    string_debounce: timedelta = timedelta(minutes=45)
    string_clear: timedelta = timedelta(minutes=15)
    fault_debounce: timedelta = timedelta(minutes=5)
    fault_clear: timedelta = timedelta(minutes=5)
    offgrid_debounce: timedelta = timedelta(minutes=2)
    offgrid_clear: timedelta = timedelta(minutes=2)
    notify_rate: timedelta = NOTIFY_RATE_LIMIT


@dataclass
class RuleState:
    pending_since: datetime | None = None
    active_since: datetime | None = None
    severity: Severity | None = None
    notified_severity: Severity | None = None
    last_notify_at: datetime | None = None
    clear_pending_since: datetime | None = None
    snapshot: dict[str, Any] = field(default_factory=dict)


@dataclass
class WatchState:
    """Persisted debounce clocks. Same shape idea as heating ``AlertState``."""

    rules: dict[str, RuleState] = field(default_factory=dict)
    poll_count: int = 0

    def rule(self, rule_id: str) -> RuleState:
        return self.rules.setdefault(rule_id, RuleState())

    def as_dict(self) -> dict[str, Any]:
        return {
            "poll_count": self.poll_count,
            "rules": {rid: _rule_dict(st) for rid, st in self.rules.items()},
        }

    @classmethod
    def from_dict(cls, raw: Any) -> WatchState:
        if not isinstance(raw, dict):
            return cls()
        state = cls(poll_count=int(raw.get("poll_count") or 0))
        rules = raw.get("rules")
        if not isinstance(rules, dict):
            return state
        for rid, blob in rules.items():
            if isinstance(blob, dict):
                state.rules[str(rid)] = _rule_from(blob)
        return state


def _rule_dict(st: RuleState) -> dict[str, Any]:
    return {
        "pending_since": _iso(st.pending_since),
        "active_since": _iso(st.active_since),
        "severity": st.severity,
        "notified_severity": st.notified_severity,
        "last_notify_at": _iso(st.last_notify_at),
        "clear_pending_since": _iso(st.clear_pending_since),
        "snapshot": dict(st.snapshot),
    }


def _rule_from(blob: dict[str, Any]) -> RuleState:
    sev = blob.get("severity")
    nsev = blob.get("notified_severity")
    snap = blob.get("snapshot")
    return RuleState(
        pending_since=_parse_dt(blob.get("pending_since")),
        active_since=_parse_dt(blob.get("active_since")),
        severity=sev if sev in ("info", "notice", "warning", "critical") else None,
        notified_severity=nsev if nsev in ("info", "notice", "warning", "critical") else None,
        last_notify_at=_parse_dt(blob.get("last_notify_at")),
        clear_pending_since=_parse_dt(blob.get("clear_pending_since")),
        snapshot=dict(snap) if isinstance(snap, dict) else {},
    )


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _parse_dt(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


@dataclass(frozen=True)
class PvSample:
    """One poll. Powers are watts; ``None`` means unusable, never a silent zero."""

    now: datetime
    tz: Any
    elevation: float | None
    pv_bound: bool
    pv_missing: bool
    pv_watts: float | None
    strings_bound: bool
    string1_w: float | None
    string2_w: float | None
    inverter_bound: bool
    inverter: str | None


@dataclass(frozen=True)
class RuleView:
    id: RuleId
    state: RulePhase
    severity: Severity | None
    since: str | None
    title: str
    context: str
    notify: bool = True

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "state": self.state,
            "severity": self.severity,
            "since": self.since,
            "title": self.title,
            "context": self.context,
        }


def _w(value: float) -> str:
    return f"{int(round(value))}{NBSP}W"


def _clock(dt: datetime, tz: Any) -> str:
    local = dt.astimezone(tz) if tz is not None else dt_util.as_local(dt)
    return f"{local.hour}:{local.minute:02d}"


def _dur(delta: timedelta) -> str:
    minutes = max(0, int(delta.total_seconds() // 60))
    hours, mins = divmod(minutes, 60)
    if hours and mins:
        return f"{hours}{NBSP}h{NBSP}{mins}{NBSP}min"
    if hours:
        return f"{hours}{NBSP}h"
    return f"{mins}{NBSP}min"


def _started(st: RuleState, now: datetime) -> datetime:
    parsed = _parse_dt(st.snapshot.get("started"))
    return parsed or st.pending_since or st.active_since or now


def _view(
    rule_id: RuleId,
    state: RulePhase,
    *,
    severity: Severity | None = None,
    since: datetime | None = None,
    title: str,
    context: str = "",
    notify: bool = True,
) -> RuleView:
    return RuleView(rule_id, state, severity, _iso(since), title, context, notify)


def _hold(st: RuleState, now: datetime, condition: bool, need: timedelta, clear: timedelta) -> str:
    """Advance debounce. Returns idle, pending, fire, active or clear."""
    if condition:
        st.clear_pending_since = None
        if st.active_since is not None:
            return "active"
        if st.pending_since is None:
            st.pending_since = now
        if now - st.pending_since >= need:
            return "fire"
        return "pending"
    st.pending_since = None
    if st.active_since is None:
        st.clear_pending_since = None
        return "idle"
    if st.clear_pending_since is None:
        st.clear_pending_since = now
    if now - st.clear_pending_since >= clear:
        return "clear"
    return "active"


def _activate(st: RuleState, now: datetime, severity: Severity, snapshot: dict[str, Any]) -> None:
    if st.active_since is None:
        st.active_since = now
    st.severity = severity
    st.snapshot = snapshot
    st.clear_pending_since = None


def _deactivate(st: RuleState) -> None:
    st.pending_since = None
    st.active_since = None
    st.severity = None
    st.snapshot = {}
    st.clear_pending_since = None


def _quiet_clear(st: RuleState) -> None:
    """Drop an alert without a recovery ping (the sun went below the day threshold)."""
    notified_at = st.last_notify_at
    _deactivate(st)
    st.notified_severity = None
    st.last_notify_at = notified_at


def _mark(st: RuleState, now: datetime, severity: Severity, extra: dict[str, Any]) -> None:
    started = st.pending_since or st.active_since or now
    _activate(st, now, severity, {"started": started.isoformat(), **extra})


def evaluate(sample: PvSample, state: WatchState, cfg: PvWatchThresholds) -> list[RuleView]:
    """Update ``state`` and return all four rules, including OK and night.

    Mutates ``state`` (debounce clocks). Does not notify and does not touch HA.
    """
    state.poll_count += 1
    return [
        _rule_no_data(sample, state.rule("no_data"), cfg),
        _rule_no_production(sample, state.rule("no_production"), cfg),
        _rule_string(sample, state.rule("string_dead"), cfg),
        _rule_inverter(sample, state.rule("inverter_state"), cfg),
    ]


def _day(sample: PvSample, limit: float, *, above: bool) -> bool | None:
    if sample.elevation is None:
        return None
    return sample.elevation > limit if above else sample.elevation >= limit


def _rule_no_data(sample: PvSample, st: RuleState, cfg: PvWatchThresholds) -> RuleView:
    if not sample.pv_bound:
        _deactivate(st)
        return _view("no_data", "off", title="nenastaveno")
    day = _day(sample, cfg.no_data_elevation_deg, above=True)
    if day is None:
        if st.active_since is None:
            st.pending_since = None
            return _view("no_data", "ok", title="— bez výšky slunce")
        return _active_no_data(sample, st, notify=False)
    if not day:
        if st.active_since is not None:
            return _active_no_data(sample, st, notify=False)
        st.pending_since = None
        st.clear_pending_since = None
        return _view("no_data", "night", title="— v noci se nehlídá")
    phase = _hold(st, sample.now, sample.pv_missing, cfg.no_data_debounce, cfg.no_data_clear)
    if phase == "fire":
        _mark(st, sample.now, "warning", {})
        phase = "active"
    if phase == "clear":
        _deactivate(st)
        phase = "idle"
    if phase == "pending":
        started = _started(st, sample.now)
        return _view(
            "no_data",
            "pending",
            severity="warning",
            since=started,
            title=f"Ze střídače nepřišla data od {_clock(started, sample.tz)}",
        )
    if phase == "active":
        return _active_no_data(sample, st, notify=True)
    return _view("no_data", "ok", title="✓ data chodí")


def _active_no_data(sample: PvSample, st: RuleState, *, notify: bool) -> RuleView:
    started = _started(st, sample.now)
    return _view(
        "no_data",
        "active",
        severity=st.severity or "warning",
        since=started,
        title=(
            f"Ze střídače nepřišla data od {_clock(started, sample.tz)} "
            f"({_dur(sample.now - started)})"
        ),
        notify=notify,
    )


def _rule_no_production(sample: PvSample, st: RuleState, cfg: PvWatchThresholds) -> RuleView:
    if not sample.pv_bound:
        _deactivate(st)
        return _view("no_production", "off", title="nenastaveno")
    day = _day(sample, cfg.no_production_elevation_deg, above=False)
    if day is None:
        if st.active_since is None:
            st.pending_since = None
            return _view("no_production", "ok", title="— bez výšky slunce")
        return _active_production(sample, st)
    if not day:
        if st.active_since is not None:
            _quiet_clear(st)
        else:
            st.pending_since = None
        return _view("no_production", "night", title="— v noci se nehlídá")
    if sample.pv_missing or sample.pv_watts is None:
        st.pending_since = None
        if st.active_since is None:
            return _view("no_production", "ok", title="— bez aktuálních dat")
        # A silent inverter is no proof of production: hold the alert and make the
        # clear delay start over once fresh readings above the threshold return.
        st.clear_pending_since = None
        return _active_production(sample, st)
    low = sample.pv_watts < cfg.no_production_below_w
    phase = _hold(st, sample.now, low, cfg.no_production_debounce, cfg.no_production_clear)
    if phase == "fire":
        _mark(st, sample.now, "warning", {})
        phase = "active"
    if phase == "clear":
        _deactivate(st)
        phase = "idle"
    if phase == "pending":
        started = _started(st, sample.now)
        return _view(
            "no_production",
            "pending",
            severity="warning",
            since=started,
            title=f"FVE je pod {_w(cfg.no_production_below_w)} od {_clock(started, sample.tz)}",
            context="Příčinou může být sníh na panelech nebo závada.",
        )
    if phase == "active":
        return _active_production(sample, st)
    return _view("no_production", "ok", title="✓ vyrábí")


def _active_production(sample: PvSample, st: RuleState) -> RuleView:
    started = _started(st, sample.now)
    return _view(
        "no_production",
        "active",
        severity="warning",
        since=started,
        title=f"FVE nevyrábí od {_clock(started, sample.tz)} ({_dur(sample.now - started)})",
        context="Příčinou může být sníh na panelech nebo závada.",
    )


def _rule_string(sample: PvSample, st: RuleState, cfg: PvWatchThresholds) -> RuleView:
    """Dead string rule. Watched only while the sun is at or above the day threshold.

    An active alert ends in two ways only: the string that was dead reads at
    least ``string_low_w`` for ``string_clear`` (recovery, may notify), or the sun
    drops below the day threshold (quiet). A weak or missing reading of the
    other string proves nothing and keeps the alert.
    """
    if not sample.strings_bound:
        _deactivate(st)
        return _view("string_dead", "off", title="nenastaveno")
    if _day(sample, cfg.no_production_elevation_deg, above=False) is False:
        if st.active_since is not None:
            _quiet_clear(st)
        else:
            st.pending_since = None
        return _view("string_dead", "night", title="— v noci se nehlídá")
    dead = _dead_string(sample, cfg)
    if st.active_since is not None and st.snapshot.get("string") not in (1, 2):
        if dead is None:
            _quiet_clear(st)
        else:
            st.snapshot = {**st.snapshot, "string": dead[0], "other_w": dead[1]}
    if st.active_since is not None:
        if _string_recovered(sample, st, cfg):
            _deactivate(st)
            return _view("string_dead", "ok", title="✓ řetězce bez výpadku")
        return _active_string(sample, st)
    if dead is None:
        st.pending_since = None
        if sample.string1_w is None or sample.string2_w is None:
            return _view("string_dead", "ok", title="— bez aktuálních dat")
        return _view("string_dead", "ok", title="✓ řetězce bez výpadku")
    if st.pending_since is None:
        st.pending_since = sample.now
    if sample.now - st.pending_since >= cfg.string_debounce:
        _mark(st, sample.now, "warning", {"string": dead[0], "other_w": dead[1]})
        return _active_string(sample, st)
    return _view(
        "string_dead",
        "pending",
        severity="warning",
        since=_started(st, sample.now),
        title=_string_title(dead),
    )


def _string_recovered(sample: PvSample, st: RuleState, cfg: PvWatchThresholds) -> bool:
    """True once the string named in the alert produced for the whole clear delay.

    Only that string's own reading counts. Below the threshold or without data
    the clear delay starts over.
    """
    watts = sample.string1_w if st.snapshot.get("string") == 1 else sample.string2_w
    if watts is None or watts < cfg.string_low_w:
        st.clear_pending_since = None
        return False
    if st.clear_pending_since is None:
        st.clear_pending_since = sample.now
    return sample.now - st.clear_pending_since >= cfg.string_clear


def _active_string(sample: PvSample, st: RuleState) -> RuleView:
    which = int(st.snapshot["string"])
    other_w = float(st.snapshot.get("other_w") or 0)
    return _view(
        "string_dead",
        "active",
        severity="warning",
        since=_started(st, sample.now),
        title=_string_title((which, other_w)),
    )


def _dead_string(sample: PvSample, cfg: PvWatchThresholds) -> tuple[int, float] | None:
    a, b = sample.string1_w, sample.string2_w
    if a is None or b is None:
        return None
    if a < cfg.string_low_w and b > cfg.string_other_w:
        return 1, b
    if b < cfg.string_low_w and a > cfg.string_other_w:
        return 2, a
    return None


def _string_title(dead: tuple[int, float]) -> str:
    which, other_w = dead
    other = 1 if which == 2 else 2
    return f"Řetězec {which} nevyrábí, řetězec {other} dává {_w(other_w)}"


def _rule_inverter(sample: PvSample, st: RuleState, cfg: PvWatchThresholds) -> RuleView:
    """Fault and island mode alerts from the inverter work mode text.

    An active alert ends only after a known non-fault mode lasted the clear
    delay. ``unavailable``, ``unknown`` and unrecognised texts hold it. A change
    to the other alert kind keeps the rule active and swaps the alert in place
    after that kind's debounce, so no recovery line goes out in between and an
    escalation to critical is not rate limited.
    """
    if not sample.inverter_bound:
        _deactivate(st)
        return _view("inverter_state", "off", title="nenastaveno")
    mode = (sample.inverter or "").strip()
    want, severity, debounce, clear = _inverter_want(mode, cfg)
    if st.active_since is not None:
        if _inverter_recovered(sample, st, cfg, mode):
            _deactivate(st)
            return _view("inverter_state", "ok", title=_inverter_ok(mode))
        return _view(
            "inverter_state",
            "active",
            severity=st.severity,
            since=_started(st, sample.now),
            title=_inverter_title(str(st.snapshot.get("kind") or want or "")),
        )
    phase = _hold(st, sample.now, want is not None, debounce, clear)
    if phase == "fire" and want and severity:
        _mark(st, sample.now, severity, {"kind": want, "mode": mode})
        st.pending_since = None
        return _view(
            "inverter_state",
            "active",
            severity=severity,
            since=_started(st, sample.now),
            title=_inverter_title(want),
        )
    if phase == "pending" and want and severity:
        return _view(
            "inverter_state",
            "pending",
            severity=severity,
            since=_started(st, sample.now),
            title=_inverter_title(want),
        )
    return _view("inverter_state", "ok", title=_inverter_ok(mode))


def _inverter_recovered(sample: PvSample, st: RuleState, cfg: PvWatchThresholds, mode: str) -> bool:
    """Advance an active inverter alert. True when it may end with a recovery line.

    ``pending_since`` doubles as the debounce clock of the other alert kind while
    the first one is still shown.
    """
    kind = st.snapshot.get("kind")
    want, severity, debounce, _clear = _inverter_want(mode, cfg)
    if want and severity and kind and want != kind:
        st.clear_pending_since = None
        if st.pending_since is None:
            st.pending_since = sample.now
        if sample.now - st.pending_since >= debounce:
            _mark(st, sample.now, severity, {"kind": want, "mode": mode})
            st.pending_since = None
        return False
    st.pending_since = None
    if want or mode not in _RECOVERED_MODES:
        st.clear_pending_since = None
        return False
    if st.clear_pending_since is None:
        st.clear_pending_since = sample.now
    clear = cfg.offgrid_clear if kind == "offgrid" else cfg.fault_clear
    return sample.now - st.clear_pending_since >= clear


def _inverter_want(
    mode: str, cfg: PvWatchThresholds
) -> tuple[str | None, Severity | None, timedelta, timedelta]:
    if mode == "Fault Mode":
        return "fault", "critical", cfg.fault_debounce, cfg.fault_clear
    if mode == "Normal (Off-Grid)":
        return "offgrid", "notice", cfg.offgrid_debounce, cfg.offgrid_clear
    return None, None, cfg.fault_debounce, cfg.fault_clear


def _inverter_title(kind: str) -> str:
    if kind == "fault":
        return "Střídač hlásí poruchu (Fault Mode)"
    if kind == "offgrid":
        return "Střídač běží v ostrovním režimu, nejspíš vypadla síť"
    return "Střídač"


def _inverter_ok(mode: str) -> str:
    if mode in ("", "unknown", "unavailable", "none"):
        return "— bez aktuálních dat"
    if mode == "Normal (On-Grid)":
        return "✓ střídač OK"
    if mode == "Wait Mode":
        return "Čeká (Wait Mode)"
    if mode == "Flash Mode":
        return "Režim Flash Mode"
    if mode == "Check Mode":
        return "Režim Check Mode"
    if mode not in _KNOWN_MODES:
        return mode[:80]
    return mode


@dataclass
class NotifyPlan:
    calls: list[dict[str, Any]] = field(default_factory=list)


def plan_notifications(
    *,
    state: WatchState,
    prev_active: dict[str, RuleView],
    now_active: list[RuleView],
    now: datetime,
    startup_skip: bool,
    rate: timedelta = NOTIFY_RATE_LIMIT,
) -> NotifyPlan:
    """Decide ``homebrain.notify`` calls. Info-only rows never notify.

    A recovery line is sent only when that rule was notified before. Escalation
    (notice/warning → critical) bypasses the 30 min rate limit, same as heating.
    """
    plan = NotifyPlan()
    now_map = {item.id: item for item in now_active if item.notify}
    for rule_id, alert in now_map.items():
        if alert.severity in (None, "info"):
            continue
        st = state.rule(rule_id)
        escalated = (
            st.notified_severity is not None
            and alert.severity == "critical"
            and st.notified_severity != "critical"
        )
        first = st.notified_severity is None and st.active_since is not None
        if not (first or escalated):
            continue
        if startup_skip and st.notified_severity is None:
            continue
        if st.last_notify_at and (now - st.last_notify_at) < rate and not escalated:
            continue
        priority = "critical" if alert.severity == "critical" else "high"
        plan.calls.append(
            {
                "title": alert.title,
                "message": alert.context or alert.title,
                "priority": priority,
                "tag": f"energy.pv.{rule_id}",
                "module": "energy",
            }
        )
        st.notified_severity = alert.severity
        st.last_notify_at = now
    for rule_id, prev in prev_active.items():
        if rule_id in {item.id for item in now_active}:
            continue
        st = state.rule(rule_id)
        if st.notified_severity in ("notice", "warning", "critical"):
            plan.calls.append(
                {
                    "title": _RECOVERY_TITLE.get(rule_id, "FVE znovu vyrábí"),
                    "message": prev.title,
                    "priority": "info",
                    "tag": f"energy.pv.{rule_id}",
                    "module": "energy",
                }
            )
            st.notified_severity = None
            st.last_notify_at = now
    return plan


async def dispatch_notify(
    hass: Any,
    recipient: str | None,
    plans: list[dict[str, Any]],
    *,
    has_service: Callable[[], bool],
) -> None:
    """Send planned notifications. An empty recipient means UI only: no service call."""
    if not recipient or not plans:
        return
    if not has_service():
        _LOGGER.debug("homebrain.notify není k dispozici, upozornění jen v UI")
        return
    for call in plans:
        try:
            await hass.services.async_call(
                DOMAIN,
                "notify",
                {"recipient": recipient, **call},
                blocking=False,
            )
        except Exception:  # noqa: BLE001 - notify must not stop the poller
            _LOGGER.debug("homebrain.notify: odeslání upozornění selhalo", exc_info=True)


def thresholds_from_options(options: dict[str, Any]) -> tuple[PvWatchThresholds, str | None]:
    """Read energy settings. Missing keys keep the dataclass defaults."""
    raw = options.get(OPTION_KEY) or {}
    cfg = PvWatchThresholds(
        no_production_elevation_deg=_opt(raw, "pv_watch_day_elevation", 10, 0, 40),
        no_production_below_w=_opt(raw, "pv_watch_min_power_w", 20, 1, 500),
        no_production_debounce=timedelta(minutes=_opt(raw, "pv_watch_low_minutes", 60, 15, 240)),
        string_low_w=_opt(raw, "pv_watch_string_low_w", 5, 0, 50),
        string_other_w=_opt(raw, "pv_watch_string_high_w", 100, 20, 5000),
        string_debounce=timedelta(minutes=_opt(raw, "pv_watch_string_minutes", 45, 10, 240)),
        no_data_stale=timedelta(minutes=_opt(raw, "pv_watch_stale_minutes", 15, 5, 180)),
        no_data_debounce=timedelta(minutes=_opt(raw, "pv_watch_nodata_minutes", 30, 5, 180)),
    )
    recipient = str(raw.get("pv_watch_notify_recipient") or "").strip() or None
    return cfg, recipient


def _opt(raw: dict[str, Any], key: str, default: float, lo: float, hi: float) -> float:
    try:
        number = float(raw.get(key))
    except (TypeError, ValueError):
        return default
    if number != number or number < lo or number > hi:  # NaN
        return default
    return number


def build_sample(
    *,
    now: datetime,
    tz: Any,
    elevation: float | None,
    pv_bound: bool,
    pv_state: str | None,
    pv_watts: float | None,
    pv_last_reported: datetime | None,
    strings_bound: bool,
    string1_w: float | None,
    string2_w: float | None,
    inverter_bound: bool,
    inverter: str | None,
    stale_after: timedelta,
) -> PvSample:
    """Collapse a sensor reading into the pure sample the rules understand."""
    missing_token = pv_state is None or str(pv_state).strip().lower() in _MISSING
    reported = pv_last_reported
    if reported is not None and reported.tzinfo is None:
        reported = reported.replace(tzinfo=dt_util.UTC)
    stale = reported is not None and now - reported > stale_after
    if not pv_bound:
        pv_missing = False
        pv_watts = None
    else:
        pv_missing = missing_token or stale or pv_watts is None
        if pv_missing:
            pv_watts = None
    return PvSample(
        now=now,
        tz=tz,
        elevation=elevation,
        pv_bound=pv_bound,
        pv_missing=pv_missing,
        pv_watts=pv_watts,
        strings_bound=strings_bound,
        string1_w=string1_w,
        string2_w=string2_w,
        inverter_bound=inverter_bound,
        inverter=inverter,
    )


def watts_of(state: Any) -> float | None:
    """Sensor state → watts. kW is scaled; unavailable/unknown stay ``None``."""
    if state is None:
        return None
    raw = str(getattr(state, "state", ""))
    if raw.strip().lower() in _MISSING:
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    unit = str(getattr(state, "attributes", {}).get("unit_of_measurement") or "W")
    return value * 1000.0 if unit.lower() == "kw" else value


def text_of(state: Any) -> str | None:
    if state is None:
        return None
    return str(state.state)


class PvWatch:
    """Poll bound PV sensors every 60 s and keep the rule panel in memory + Store.

    Read-only apart from the optional notify service. Does not write inverter
    numbers and does not subscribe to the recorder.
    """

    def __init__(self, hass: HomeAssistant, entry: Any) -> None:
        self.hass = hass
        self.entry = entry
        self._state = WatchState()
        self._rules: list[RuleView] = []
        self._updated_at: datetime | None = None
        self._store: Store = Store(hass, STORE_VERSION, STORE_KEY)
        self._unsub: Callable[[], None] | None = None

    async def async_start(self) -> None:
        saved = await self._store.async_load()
        self._state = WatchState.from_dict(saved)
        self._unsub = async_track_time_interval(self.hass, self._tick, POLL_INTERVAL)
        self._evaluate(dt_util.utcnow())

    async def async_stop(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None
        await self._store.async_save(self._state.as_dict())

    @callback
    def _tick(self, now: datetime) -> None:
        """Interval listener. Must stay a HA callback (no await)."""
        self._evaluate(now)
        self._store.async_delay_save(self._payload, 15)

    def _payload(self) -> dict[str, Any]:
        return self._state.as_dict()

    def _evaluate(self, now: datetime) -> None:
        cfg, recipient = thresholds_from_options(dict(self.entry.options))
        sample = self._sample(now, cfg)
        prev = {item.id: item for item in self._rules if item.state == "active"}
        rules = evaluate(sample, self._state, cfg)
        plan = plan_notifications(
            state=self._state,
            prev_active=prev,
            now_active=[item for item in rules if item.state == "active"],
            now=sample.now,
            startup_skip=self._state.poll_count <= STARTUP_NOTIFY_SKIP_POLLS,
            rate=cfg.notify_rate,
        )
        self._rules = rules
        self._updated_at = sample.now
        if plan.calls:
            self.hass.async_create_task(
                dispatch_notify(
                    self.hass,
                    recipient,
                    plan.calls,
                    has_service=lambda: self.hass.services.has_service(DOMAIN, "notify"),
                )
            )

    def _sample(self, now: datetime, cfg: PvWatchThresholds) -> PvSample:
        from ..bindings import get_bindings

        energy = get_bindings(self.entry).get("energy", {})
        tz = dt_util.get_time_zone(self.hass.config.time_zone) or dt_util.UTC
        pv_id = str(energy.get("energy_pv_power") or "").strip()
        s1 = str(energy.get("energy_pv1_power") or "").strip()
        s2 = str(energy.get("energy_pv2_power") or "").strip()
        inv = str(energy.get("energy_inverter_status") or "").strip()
        pv_state = self.hass.states.get(pv_id) if pv_id else None
        reported = getattr(pv_state, "last_reported", None) if pv_state else None
        return build_sample(
            now=now if now.tzinfo else now.replace(tzinfo=dt_util.UTC),
            tz=tz,
            elevation=_elevation(self.hass),
            pv_bound=bool(pv_id),
            pv_state=text_of(pv_state),
            pv_watts=watts_of(pv_state),
            pv_last_reported=reported,
            strings_bound=bool(s1 and s2),
            string1_w=watts_of(self.hass.states.get(s1)) if s1 else None,
            string2_w=watts_of(self.hass.states.get(s2)) if s2 else None,
            inverter_bound=bool(inv),
            inverter=text_of(self.hass.states.get(inv)) if inv else None,
            stale_after=cfg.no_data_stale,
        )

    def snapshot(self) -> dict[str, Any]:
        """WS payload. Read-only; every signed-in HomeBrain role may see it."""
        enabled = any(item.id == "no_data" and item.state != "off" for item in self._rules)
        if not self._rules:
            enabled = False
        return {
            "enabled": enabled,
            "rules": [item.as_dict() for item in self._rules],
            "updated_at": _iso(self._updated_at),
        }


def _elevation(hass: HomeAssistant) -> float | None:
    sun = hass.states.get(SUN_ENTITY)
    if sun is None:
        return None
    try:
        value = float(sun.attributes.get("elevation"))
    except (TypeError, ValueError):
        return None
    return value


def apply_options(base: PvWatchThresholds, **changes: Any) -> PvWatchThresholds:
    """Test helper so callers can shorten a debounce without rebuilding the dataclass."""
    return replace(base, **changes)
