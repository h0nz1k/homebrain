"""Settings change log – detect mapped writable keys, persist last 200 entries.

Also records new rows of the regulation's fault log and grown emergency counters (key
``fault_history`` / ``fault_counter:<key>``); those never trigger a notification.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .keys import KEYS, spec_of

MAX_CHANGES = 200
FAULT_HISTORY_KEY = "fault_history"
FAULT_HISTORY_LABEL = "Nová porucha v historii regulace"
FAULT_COUNTER_PREFIX = "fault_counter:"
IMMEDIATE_NOTIFY_KEYS = frozenset(
    {"mode.main_switch", "mode.heating_enabled", "extras.solar_enabled"}
)

# Keys whose value changes are logged (sensors/outputs excluded).
CHANGE_LOG_KEYS: frozenset[str] = frozenset(
    k
    for k in KEYS
    if (k.startswith("mode.") and k not in ("mode.cooling",))
    or k
    in (
        "mode.winter_limit",
        "house.ref_target",
        "house.hysteresis",
        "house.setback_drop",
        "house.setback_drop_alt",
        "dhw.target",
        "dhw.hysteresis",
        "tank.hysteresis",
        "extras.solar_enabled",
        "extras.fish_target",
        "extras.fish_hysteresis",
        "extras.fish_heating_on",
        "extras.pool_filter_enabled",
        "extras.pool_heating_enabled",
        "extras.pool_auto",
        "extras.pool_target",
        "extras.fish_water_target",
        "extras.fish_water_hysteresis",
        "extras.fish_water_heating_on",
    )
    or k.startswith("curve.")
)


def _fmt(value: Any, key: str) -> str:
    spec = spec_of(key)
    if isinstance(value, bool):
        return "zapnuto" if value else "vypnuto"
    if value is None:
        return "—"
    if spec and spec.unit == "°C":
        return f"{float(value):g} °C"
    if isinstance(value, int | float):
        return f"{float(value):g}"
    return str(value)


@dataclass
class ChangeEntry:
    ts: str
    key: str
    label: str
    old: Any
    new: Any
    late: bool

    def as_dict(self) -> dict[str, Any]:
        return {
            "ts": self.ts,
            "key": self.key,
            "label": self.label,
            "old": self.old,
            "new": self.new,
            "late": self.late,
        }

    @classmethod
    def from_dict(cls, raw: Any) -> ChangeEntry | None:
        if not isinstance(raw, dict):
            return None
        key = raw.get("key")
        ts = raw.get("ts")
        if not isinstance(key, str) or not isinstance(ts, str):
            return None
        spec = spec_of(key)
        return cls(
            ts=ts,
            key=key,
            label=str(raw.get("label") or (spec.label if spec else key)),
            old=raw.get("old"),
            new=raw.get("new"),
            late=bool(raw.get("late")),
        )


@dataclass
class ChangeLog:
    entries: list[ChangeEntry] = field(default_factory=list)
    last_values: dict[str, Any] = field(default_factory=dict)
    baselined: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "entries": [e.as_dict() for e in self.entries[-MAX_CHANGES:]],
            "last_values": dict(self.last_values),
            "baselined": self.baselined,
        }

    @classmethod
    def from_dict(cls, raw: Any) -> ChangeLog:
        if not isinstance(raw, dict):
            return cls()
        entries = [e for e in (ChangeEntry.from_dict(x) for x in raw.get("entries") or []) if e]
        last = raw.get("last_values")
        return cls(
            entries=entries[-MAX_CHANGES:],
            last_values={str(k): v for k, v in last.items()} if isinstance(last, dict) else {},
            baselined=bool(raw.get("baselined")),
        )

    def detect(
        self,
        now: datetime,
        values: dict[str, Any],
        mapped: set[str],
        schedules: list[dict[str, Any]],
        *,
        late: bool,
        fault_history: list[dict[str, Any]] | None = None,
        fault_counters: list[dict[str, Any]] | None = None,
    ) -> list[ChangeEntry]:
        """Compare current values to persisted baseline; first run only seeds baseline.

        Fault log rows and emergency counters (read-only regulation data, not settings) are
        logged only when a row appears or a counter grows; a key seen for the first time,
        an unreadable value or a counter reset just (re)seeds its baseline.
        """
        ts = now.isoformat()
        fault_entries, fault_values = self._detect_faults(ts, fault_history, fault_counters, late)
        current: dict[str, Any] = {}
        for key in CHANGE_LOG_KEYS:
            if key not in mapped:
                continue
            current[key] = values.get(key)
        for sched in schedules:
            sk = f"schedule:{sched.get('key')}"
            if sched.get("slots") is not None:
                current[sk] = sched.get("slots")

        if not self.baselined:
            self.last_values = {**current, **fault_values}
            self.baselined = True
            return []

        new_entries: list[ChangeEntry] = list(fault_entries)
        for key, new_val in current.items():
            old_val = self.last_values.get(key)
            if _same(old_val, new_val):
                continue
            label = (
                spec_of(key).label
                if key in KEYS and spec_of(key)
                else next(
                    (s.get("label", key) for s in schedules if f"schedule:{s.get('key')}" == key),
                    key,
                )
            )
            new_entries.append(
                ChangeEntry(
                    ts=ts,
                    key=key,
                    label=str(label),
                    old=old_val,
                    new=new_val,
                    late=late,
                )
            )
        self.last_values = {**current, **fault_values}
        if new_entries:
            self.entries = (new_entries + self.entries)[:MAX_CHANGES]
        return new_entries

    def _detect_faults(
        self,
        ts: str,
        history: list[dict[str, Any]] | None,
        counters: list[dict[str, Any]] | None,
        late: bool,
    ) -> tuple[list[ChangeEntry], dict[str, Any]]:
        """New fault log rows / grown counters → entries; returns the next baseline values."""
        entries: list[ChangeEntry] = []
        values = {
            k: v
            for k, v in self.last_values.items()
            if k == FAULT_HISTORY_KEY or k.startswith(FAULT_COUNTER_PREFIX)
        }
        if history is not None:
            rows = [[row.get("ts"), row.get("code")] for row in history]
            old = values.get(FAULT_HISTORY_KEY)
            if isinstance(old, list):
                seen = {json.dumps(r) for r in old}
                for row, raw in zip(rows, history, strict=True):
                    if json.dumps(row) not in seen:
                        entries.append(
                            ChangeEntry(
                                ts,
                                FAULT_HISTORY_KEY,
                                FAULT_HISTORY_LABEL,
                                None,
                                raw.get("label"),
                                late,
                            )
                        )
            values[FAULT_HISTORY_KEY] = rows
        for counter in counters or []:
            key = f"{FAULT_COUNTER_PREFIX}{counter.get('key')}"
            new = counter.get("value")
            if not isinstance(new, int):
                continue  # unreadable: keep the last known count
            old = values.get(key)
            if isinstance(old, int) and new > old:
                entries.append(
                    ChangeEntry(ts, key, str(counter.get("label") or key), old, new, late)
                )
            values[key] = new
        return entries, values


def _same(a: Any, b: Any) -> bool:
    if a is None and b is None:
        return True
    return json.dumps(a, sort_keys=True, default=str) == json.dumps(b, sort_keys=True, default=str)


def format_change_line(entry: ChangeEntry) -> str:
    if entry.key == FAULT_HISTORY_KEY:
        return f"{entry.label}: {entry.new}"
    old = _fmt(entry.old, entry.key)
    new = _fmt(entry.new, entry.key)
    return f"{entry.label}: {old} → {new}"
