"""Pure Topení model: raw PLC values → ``homebrain/heating/get`` payload.

No Home Assistant imports here; everything is unit-tested with synthetic values.
"""

from __future__ import annotations

import math
import re
import statistics
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any

from .client import parse_name, parse_value
from .keys import KEYS
from .mapfile import DEFAULT_PLC_UTC_OFFSET, HeatingMap, VarSpec
from .programs import clock_info, local_week, parse_slot, today_slots

MAX_GAP = timedelta(minutes=20)  # longer gaps (HA down, PLC offline) are not credited
DEGREE_DAY_BASE = 20.0
SOLAR_SAMPLE_MAX = timedelta(minutes=35)
SOLAR_PUMP_WINDOW = timedelta(minutes=30)
SOLAR_HEATING_DELTA_C = 5.0
SOLAR_NO_GAIN_DELTA_C = 20.0
SOLAR_TANK_RISE_EPS_C = 0.3
SOLAR_STAGNATION_C = 110.0
# Compressor short cycling: more starts per day, or shorter average runs (with enough starts
# for the average to mean something). Archive reality: up to 66 starts/day at ~6 min.
CYCLING_MAX_STARTS = 30
CYCLING_MIN_AVG_RUN_MIN = 8.0
CYCLING_MIN_STARTS_FOR_AVG = 10


def _index(page: dict[str, str]) -> dict[str, str]:
    """address (``R6509.3``) → first full name on the page carrying it."""
    out: dict[str, str] = {}
    for name in page:
        if (ref := parse_name(name)) is not None:
            out.setdefault(ref.address, name)
    return out


def _value(spec: VarSpec, pages: dict[int, dict[str, str]], idx: dict[int, dict[str, str]]) -> Any:
    page = pages.get(spec.page)
    if page is None:
        return None
    name = (
        spec.var
        if spec.var.startswith("__")
        else idx.setdefault(spec.page, _index(page)).get(spec.var)
    )
    if name is None or name not in page or (ref := parse_name(name)) is None:
        return None
    value = parse_value(ref.type, page[name])
    if isinstance(value, bool):
        return (not value) if spec.invert else value
    if isinstance(value, int | float) and spec.scale is not None:
        return value * spec.scale
    return value


@dataclass
class Resolved:
    values: dict[str, Any] = field(default_factory=dict)
    mapped: set[str] = field(default_factory=set)
    faults: list[tuple[str, str, bool | None]] = field(default_factory=list)
    schedules: list[dict[str, Any]] = field(default_factory=list)
    # contract key -> PLC address from the private map (service view of the full schematic)
    codes: dict[str, str] = field(default_factory=dict)
    # schedule key -> weekday (1 = Monday) -> [(start_min, duration_min)] in PLC time
    schedule_days: dict[str, dict[int, list[tuple[int, int]]]] = field(default_factory=dict)
    plc_utc_offset_minutes: int = DEFAULT_PLC_UTC_OFFSET
    # when the page carrying ``plc.clock_minute`` was read (clock drift needs it)
    clock_read_at: datetime | None = None
    # ``None`` = not in the map or its page not read (the panel hides the card then)
    fault_history: list[dict[str, Any]] | None = None
    fault_counters: list[dict[str, Any]] | None = None

    def active_faults(self) -> set[str]:
        return {key for key, _label, active in self.faults if active}


_FAULT_KEY_RE = re.compile(r"^f_(\d+)$")
# PLC fault log times outside this window are garbage (uninitialised LREAL), not a date.
_HISTORY_MIN_S = 946_684_800  # 2000-01-01
_HISTORY_MAX_S = 4_102_444_800  # 2100-01-01


def fault_code_labels(hmap: HeatingMap) -> dict[int, str]:
    """Fault number → lamp label: code N belongs to the ``faults:`` key ``f_NN``."""
    out: dict[int, str] = {}
    for fault in hmap.faults:
        if (match := _FAULT_KEY_RE.match(fault.key)) is not None:
            out.setdefault(int(match.group(1)), fault.label)
    return out


def plc_seconds_to_utc(seconds: Any, offset_minutes: int) -> datetime | None:
    """PLC wall-clock seconds since 1970 (no zone) → aware UTC; ``None`` when not a date."""
    if isinstance(seconds, bool) or not isinstance(seconds, int | float):
        return None
    if not math.isfinite(seconds) or not _HISTORY_MIN_S <= seconds < _HISTORY_MAX_S:
        return None
    return datetime.fromtimestamp(seconds, UTC) - timedelta(minutes=offset_minutes)


def _fault_history(
    hmap: HeatingMap, pages: dict[int, dict[str, str]], idx: dict[int, dict[str, str]]
) -> list[dict[str, Any]] | None:
    spec = hmap.fault_history
    if spec is None or spec.page not in pages:
        return None
    labels = fault_code_labels(hmap)
    rows: list[tuple[datetime | None, int]] = []
    for time_var, code_var in spec.entries:
        code = _value(VarSpec(spec.page, code_var), pages, idx)
        if isinstance(code, bool) or not isinstance(code, int | float) or int(code) <= 0:
            continue  # 0 = empty slot
        ts = _value(VarSpec(spec.page, time_var), pages, idx)
        rows.append((plc_seconds_to_utc(ts, hmap.plc_utc_offset_minutes), int(code)))
    # newest first; a slot with an unreadable time goes last
    rows.sort(key=lambda row: (row[0] is not None, row[0] or datetime.min.replace(tzinfo=UTC)))
    rows.reverse()
    return [
        {"ts": _iso(ts), "code": code, "label": labels.get(code, f"Porucha č. {code}")}
        for ts, code in rows
    ]


def _fault_counters(
    hmap: HeatingMap, pages: dict[int, dict[str, str]], idx: dict[int, dict[str, str]]
) -> list[dict[str, Any]] | None:
    if not any(counter.var.page in pages for counter in hmap.fault_counters):
        return None
    out = []
    for counter in hmap.fault_counters:
        value = _value(counter.var, pages, idx)
        valid = isinstance(value, int | float) and not isinstance(value, bool) and value >= 0
        out.append(
            {"key": counter.key, "label": counter.label, "value": int(value) if valid else None}
        )
    return out


def resolve(
    hmap: HeatingMap,
    pages: dict[int, dict[str, str]],
    weekday: int | None = None,
    page_times: dict[int, datetime] | None = None,
) -> Resolved:
    """Map raw page values to contract keys.

    ``weekday`` (1 = Monday, in PLC time) picks the legacy ``slots`` of a schedule; the whole
    week is resolved into ``schedule_days``. ``page_times`` = when each page was read.
    """
    idx: dict[int, dict[str, str]] = {}
    res = Resolved(mapped=set(hmap.keys), plc_utc_offset_minutes=hmap.plc_utc_offset_minutes)
    for key, spec in hmap.keys.items():
        res.values[key] = _value(spec, pages, idx)
        res.codes[key] = spec.var
    clock = hmap.keys.get("plc.clock_minute")
    if clock is not None and page_times:
        res.clock_read_at = page_times.get(clock.page)
    for fault in hmap.faults:
        active = _value(fault.var, pages, idx)
        res.faults.append((fault.key, fault.label, active if isinstance(active, bool) else None))
    res.fault_history = _fault_history(hmap, pages, idx)
    res.fault_counters = _fault_counters(hmap, pages, idx)
    for sched in hmap.schedules:
        week: dict[int, list[tuple[int, int]]] = {}
        for day in range(1, 8):
            pairs = sched.days.get(day) or sched.slots
            parsed = (
                parse_slot(
                    _value(VarSpec(sched.page, first), pages, idx),
                    _value(VarSpec(sched.page, second), pages, idx),
                    sched.format,
                )
                for first, second in pairs
            )
            week[day] = [slot for slot in parsed if slot is not None]
        today = week.get(weekday or 0)
        if today is None:
            # no weekday given: the shared slots (or Monday when only days are mapped)
            fallback = (
                parse_slot(
                    _value(VarSpec(sched.page, a), pages, idx),
                    _value(VarSpec(sched.page, b), pages, idx),
                    sched.format,
                )
                for a, b in sched.slots
            )
            today = [s for s in fallback if s is not None] if sched.slots else week[1]
        res.schedule_days[sched.key] = week
        res.schedules.append(
            {
                "key": sched.key,
                "label": sched.label,
                "format": sched.format,
                "slots": today_slots(today),
            }
        )
    return res


def cycling_verdict(starts: int | None, avg_run_min: float | None) -> bool | None:
    """Short cycling? ``None`` when there is nothing to judge yet."""
    if starts is None:
        return None
    if starts > CYCLING_MAX_STARTS:
        return True
    if starts >= CYCLING_MIN_STARTS_FOR_AVG and avg_run_min is not None:
        return avg_run_min < CYCLING_MIN_AVG_RUN_MIN
    return False


def avg_run_min(runtime_s: float | None, starts: int | None) -> float | None:
    if runtime_s is None or not starts:
        return None
    return runtime_s / 60 / starts


def derive_activity(values: dict[str, Any], *, any_fault: bool) -> str:
    """One word for "what is the heat pump doing" (contract ``activity``)."""
    if any_fault or values.get("faults.fatal") or values.get("faults.compressor_block"):
        return "fault"
    if values.get("mode.main_switch") is False:
        return "off"
    winter = values.get("mode.winter")
    heating_on = values.get("mode.heating_enabled")
    if winter is True and heating_on is False and not values.get("heat_pump.compressor_on"):
        return "dhw_only"
    if values.get("heat_pump.compressor_on"):
        if values.get("dhw.valve_to_dhw"):
            return "heating_dhw"
        if values.get("mode.cooling"):
            return "cooling"
        return "heating_tank"
    if values.get("mode.cooling"):
        return "cooling"
    if values.get("mode.hdo_low_tariff") is False:
        return "blocked_hdo"
    if values.get("house.circuit_on") or values.get("pumps.heating"):
        return "house_circuit"
    return "idle"


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _dt(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _num(value: Any) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


@dataclass
class DayCounters:
    """Today's compressor runtime/starts (from on/off samples), outdoor min/max, energy,
    solar pump time / max collector temperature / stagnation time.

    Every interval between two samples is credited to the state seen at its start (the
    same rule for compressor and solar). ``prev`` keeps the totals of the last finished day.
    Persisted (``as_dict``) so an HA restart neither resets the day nor counts a new start.
    """

    day: str | None = None
    runtime_s: float = 0.0
    starts: int = 0
    running_since: datetime | None = None
    last: datetime | None = None
    last_on: bool | None = None
    outdoor_min: float | None = None
    outdoor_max: float | None = None
    energy_base: float | None = None
    energy_last: float | None = None
    fault_since: dict[str, str] = field(default_factory=dict)
    fault_compressor_ran: set[str] = field(default_factory=set)
    solar_pump_s: float = 0.0
    solar_max: float | None = None
    solar_stagnation_s: float = 0.0
    solar_last_pump: bool | None = None
    solar_last_temp: float | None = None
    prev: dict[str, Any] | None = None

    @property
    def runtime_h(self) -> float:
        return self.runtime_s / 3600

    @property
    def energy_today(self) -> float | None:
        if self.energy_base is None or self.energy_last is None:
            return None
        return max(0.0, self.energy_last - self.energy_base)

    def _credit(self, seconds: float) -> None:
        """Credit an interval to the state seen at its start."""
        if seconds <= 0 or self.day is None:
            return
        if self.last_on:
            self.runtime_s += seconds
        if self.solar_last_pump:
            self.solar_pump_s += seconds
        elif (
            self.solar_last_pump is False
            and self.solar_last_temp is not None
            and self.solar_last_temp >= SOLAR_STAGNATION_C
        ):
            self.solar_stagnation_s += seconds

    def _roll(self, day: str) -> None:
        if self.day is not None:
            self.prev = {
                "day": self.day,
                "runtime_s": self.runtime_s,
                "starts": self.starts,
                "solar_pump_s": self.solar_pump_s,
                "solar_max": self.solar_max,
                "solar_stagnation_s": self.solar_stagnation_s,
            }
        self.day = day
        self.runtime_s = 0.0
        self.starts = 0
        self.solar_pump_s = 0.0
        self.solar_max = None
        self.solar_stagnation_s = 0.0
        self.outdoor_min = self.outdoor_max = None
        self.energy_base = self.energy_last  # yesterday's last reading = today's zero

    def update(
        self,
        now: datetime,
        on: bool | None,
        *,
        outdoor: float | None = None,
        energy_total: float | None = None,
        faults: set[str] | None = None,
        compressor_on_sample: datetime | None = None,
        solar_temp: float | None = None,
        solar_pump: bool | None = None,
    ) -> None:
        day = now.date().isoformat()
        gap = (now - self.last) if self.last is not None else None
        before_s = credit_s = 0.0
        if gap is not None and self.last is not None and timedelta(0) < gap <= MAX_GAP:
            start = self.last
            if self.day != day:
                midnight = datetime.combine(now.date(), time(0), tzinfo=now.tzinfo)
                before_s = max(0.0, (midnight - start).total_seconds())
                start = max(start, midnight)
            credit_s = max(0.0, (now - start).total_seconds())
        if self.day != day:
            self._credit(before_s)  # the part before midnight still belongs to the old day
            self._roll(day)
        self._credit(credit_s)
        if solar_temp is not None:
            self.solar_max = max(solar_temp, self.solar_max or solar_temp)
        self.solar_last_pump = solar_pump
        self.solar_last_temp = solar_temp
        if on is True:
            if self.last_on is False:
                self.starts += 1
                self.running_since = now
            elif self.running_since is None:
                self.running_since = now  # first sample ever: start time unknown
        elif on is False:
            self.running_since = None
        if outdoor is not None:
            self.outdoor_min = (
                outdoor if self.outdoor_min is None else min(self.outdoor_min, outdoor)
            )
            self.outdoor_max = (
                outdoor if self.outdoor_max is None else max(self.outdoor_max, outdoor)
            )
        if energy_total is not None:
            if self.energy_base is None or energy_total < self.energy_base:
                self.energy_base = energy_total  # first reading / meter reset
            self.energy_last = energy_total
        if faults is not None:
            self.fault_since = {
                key: self.fault_since.get(key) or now.isoformat() for key in sorted(faults)
            }
            self.fault_compressor_ran.intersection_update(faults)
            if compressor_on_sample is not None:
                for key in faults - self.fault_compressor_ran:
                    since = _dt(self.fault_since[key])
                    if since is not None and compressor_on_sample > since:
                        self.fault_compressor_ran.add(key)
        self.last = now
        self.last_on = on

    def as_dict(self) -> dict[str, Any]:
        return {
            "day": self.day,
            "runtime_s": self.runtime_s,
            "starts": self.starts,
            "running_since": _iso(self.running_since),
            "last": _iso(self.last),
            "last_on": self.last_on,
            "outdoor_min": self.outdoor_min,
            "outdoor_max": self.outdoor_max,
            "energy_base": self.energy_base,
            "energy_last": self.energy_last,
            "fault_since": dict(self.fault_since),
            "fault_compressor_ran": sorted(self.fault_compressor_ran),
            "solar_pump_s": self.solar_pump_s,
            "solar_max": self.solar_max,
            "solar_stagnation_s": self.solar_stagnation_s,
            "solar_last_pump": self.solar_last_pump,
            "solar_last_temp": self.solar_last_temp,
            "prev": dict(self.prev) if self.prev else None,
        }

    @classmethod
    def from_dict(cls, raw: Any) -> DayCounters:
        if not isinstance(raw, dict):
            return cls()
        try:
            day = raw.get("day")
            starts = raw.get("starts", 0)
            if (day is not None and not isinstance(day, str)) or not isinstance(starts, int):
                return cls()
            last_on = raw.get("last_on")
            solar_last_pump = raw.get("solar_last_pump")
            prev = raw.get("prev")
            return cls(
                day=day,
                runtime_s=float(raw.get("runtime_s") or 0.0),
                starts=starts,
                running_since=_dt(raw.get("running_since")),
                last=_dt(raw.get("last")),
                last_on=last_on if isinstance(last_on, bool) else None,
                outdoor_min=_num(raw.get("outdoor_min")),
                outdoor_max=_num(raw.get("outdoor_max")),
                energy_base=_num(raw.get("energy_base")),
                energy_last=_num(raw.get("energy_last")),
                fault_since={str(k): str(v) for k, v in (raw.get("fault_since") or {}).items()},
                fault_compressor_ran=set(raw.get("fault_compressor_ran") or ()),
                solar_pump_s=float(raw.get("solar_pump_s") or 0.0),
                solar_max=_num(raw.get("solar_max")),
                solar_stagnation_s=float(raw.get("solar_stagnation_s") or 0.0),
                solar_last_pump=solar_last_pump if isinstance(solar_last_pump, bool) else None,
                solar_last_temp=_num(raw.get("solar_last_temp")),
                prev=_prev_day(prev),
            )
        except (TypeError, ValueError, AttributeError):
            return cls()


def _prev_day(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("day"), str):
        return None
    starts = raw.get("starts")
    return {
        "day": raw["day"],
        "runtime_s": float(raw.get("runtime_s") or 0.0),
        "starts": starts if isinstance(starts, int) and not isinstance(starts, bool) else 0,
        "solar_pump_s": float(raw.get("solar_pump_s") or 0.0),
        "solar_max": _num(raw.get("solar_max")),
        "solar_stagnation_s": float(raw.get("solar_stagnation_s") or 0.0),
    }


def _r(value: Any, digits: int = 1) -> Any:
    return round(value, digits) if isinstance(value, float) else value


@dataclass(frozen=True)
class SolarSample:
    ts: datetime
    collector: float | None
    tank_bottom: float | None
    pump: bool | None


def derive_solar_state(
    collector: float | None,
    tank_bottom: float | None,
    pump: bool | None,
    samples: tuple[SolarSample, ...],
    now: datetime,
) -> str:
    """Thermal solar OKruh state for ``extras.solar.state`` (solar must already be configured)."""
    window_start = now - SOLAR_PUMP_WINDOW
    recent = tuple(s for s in samples if window_start <= s.ts <= now)
    if (
        pump is True
        and collector is not None
        and tank_bottom is not None
        and collector >= tank_bottom + SOLAR_NO_GAIN_DELTA_C
        and recent
        and (now - recent[0].ts) >= SOLAR_PUMP_WINDOW
        and all(s.pump is True for s in recent)
    ):
        bottoms = [s.tank_bottom for s in recent if s.tank_bottom is not None]
        if bottoms and tank_bottom - min(bottoms) <= SOLAR_TANK_RISE_EPS_C:
            return "no_gain"
    if (
        pump is True
        and collector is not None
        and tank_bottom is not None
        and collector >= tank_bottom + SOLAR_HEATING_DELTA_C
    ):
        return "heating"
    if pump is False and collector is not None and collector >= SOLAR_STAGNATION_C:
        return "stagnation"
    return "idle"


def trim_solar_samples(samples: list[SolarSample], now: datetime) -> list[SolarSample]:
    cutoff = now - SOLAR_SAMPLE_MAX
    return [s for s in samples if s.ts >= cutoff]


def build_payload(
    res: Resolved,
    counters: DayCounters,
    *,
    source: str,
    updated_at: datetime | None,
    now: datetime,
    stale: bool,
    power_w: float | None = None,
    rooms: list[dict[str, Any]] | None = None,
    monitored: int | None = None,
    solar_samples: tuple[SolarSample, ...] = (),
    alerts: list[dict[str, Any]] | None = None,
    tz: tzinfo | None = None,
) -> dict[str, Any]:
    """The full contract payload; every unmapped/unavailable value is ``None``.

    ``tz`` = local time zone (HA's); program times in ``schedules[].week`` are local.
    """
    v = res.values.get
    zone = tz or UTC
    local_today = now.astimezone(zone).date()
    hours, minutes = v("heat_pump.motohours"), v("heat_pump.motominutes")
    motohours = hours + (minutes or 0) / 60 if isinstance(hours, int | float) else None
    dhw_target, dhw_hyst = v("dhw.target"), v("dhw.hysteresis")
    active = res.active_faults()
    curve = sorted(
        [v(f"curve.p{i}_outdoor"), v(f"curve.p{i}_water")]
        for i in range(1, 5)
        if v(f"curve.p{i}_outdoor") is not None and v(f"curve.p{i}_water") is not None
    )
    winter = v("mode.winter")

    def _field(key: str) -> Any:
        if key not in res.mapped:
            return None
        if KEYS.get(key) and KEYS[key].kind == "bool":
            return v(key)
        return _r(v(key), 2 if key.endswith("hysteresis") else 1)

    def extra_group(temp_key: str, **fields: str) -> dict[str, Any] | None:
        keys = (temp_key, *fields.values())
        if not any(k in res.mapped for k in keys):
            return None
        out: dict[str, Any] = {"temp": _field(temp_key)}
        for name, fkey in fields.items():
            out[name] = _field(fkey)
        return out

    return {
        "updated_at": _iso(updated_at),
        "stale": stale,
        "source": source,
        "activity": derive_activity(res.values, any_fault=bool(active)),
        "mode": {
            "season": None if winter is None else ("winter" if winter else "summer"),
            "auto_season": v("mode.auto_season"),
            "setback_active": v("mode.setback_active"),
            "main_switch": v("mode.main_switch"),
            "heating_enabled": v("mode.heating_enabled"),
            "winter_limit": _r(v("mode.winter_limit"), 0),
            "summer_limit": _r(v("mode.summer_limit"), 0),
            "cooling_enabled": v("mode.cooling_enabled"),
            "cooling": v("mode.cooling"),
            "hdo_low_tariff": v("mode.hdo_low_tariff"),
        },
        "house": {
            "ref_temp": _r(v("house.ref_temp")),
            "ref_target": _r(v("house.ref_target")),
            "ref_target_effective": _r(v("house.ref_target_effective")),
            "hysteresis": _r(v("house.hysteresis"), 2),
            "setback_drop": _r(v("house.setback_drop"), 1),
            "setback_drop_alt": _r(v("house.setback_drop_alt"), 1),
            "attic_temp": _r(v("house.attic_temp")),
            "circuit_on": v("house.circuit_on"),
            "mixing_valve_pct": (
                None if v("house.mixing_valve_pct") is None else round(v("house.mixing_valve_pct"))
            ),
            "supply_temp": _r(v("house.supply_temp")),
        },
        "heat_pump": {
            "compressor_on": v("heat_pump.compressor_on"),
            "running_since": _iso(counters.running_since) if v("heat_pump.compressor_on") else None,
            "power_w": None if power_w is None else round(power_w),
            "condenser_out": _r(v("heat_pump.condenser_out")),
            "return_temp": _r(v("heat_pump.return_temp")),
            "collector_in": _r(v("heat_pump.collector_in")),
            "collector_out": _r(v("heat_pump.collector_out")),
            "primary_prerun": v("heat_pump.primary_prerun"),
            "discharge_temp": _r(v("heat_pump.discharge_temp")),
            "discharge_bar": _r(v("heat_pump.discharge_bar")),
            "suction_temp": _r(v("heat_pump.suction_temp")),
            "suction_bar": _r(v("heat_pump.suction_bar")),
            "runtime_today_h": round(counters.runtime_h, 2),
            "starts_today": counters.starts,
            "energy_today_kwh": _r(counters.energy_today, 2),
            "motohours": _r(motohours),
            "cycling": cycling_summary(res, counters),
        },
        "tank": {
            "top": _r(v("tank.top")),
            "bottom": _r(v("tank.bottom")),
            "target": _r(v("tank.target")),
            "hysteresis": _r(v("tank.hysteresis")),
            "curve_target": _r(v("tank.curve_target")),
        },
        "dhw": {
            "temp": _r(v("dhw.temp")),
            "target": _r(dhw_target),
            "reheat_below": _r(dhw_target - dhw_hyst)
            if isinstance(dhw_target, int | float) and isinstance(dhw_hyst, int | float)
            else None,
            "valve_to_dhw": v("dhw.valve_to_dhw"),
        },
        "outdoor": {
            "temp": _r(v("outdoor.temp")),
            "min_today": _r(counters.outdoor_min),
            "max_today": _r(counters.outdoor_max),
        },
        "pumps": {
            "heating": v("pumps.heating"),
            "secondary": v("pumps.secondary"),
            "circulation": v("pumps.circulation"),
        },
        "backup_heater": {
            "on": v("backup_heater.on"),
            "available": "backup_heater.on" in res.mapped,
        },
        "faults": {
            "active": [
                {"key": key, "label": label, "since": counters.fault_since.get(key)}
                for key, label, on in res.faults
                if on
            ],
            "fatal": bool(v("faults.fatal")),
            "compressor_block": bool(v("faults.compressor_block")),
            "monitored": len(res.faults) if monitored is None else monitored,
        },
        # The regulation's own fault log (newest first, ISO UTC) and emergency counters;
        # ``None`` = not in the map (older maps) or the page is not readable.
        "fault_history": res.fault_history,
        "fault_counters": res.fault_counters,
        "curve": {
            "points": curve,
            "outdoor_now": _r(v("outdoor.temp")),
            "weather_comp": v("curve.weather_comp"),
            "constant_target": _r(v("curve.constant_target"), 0),
            "min_water": _r(v("curve.min_water"), 0),
        },
        "schedules": [
            {
                **sched,
                "week": local_week(
                    res.schedule_days.get(sched["key"], {}),
                    today=local_today,
                    tz=zone,
                    offset_minutes=res.plc_utc_offset_minutes,
                ),
            }
            for sched in res.schedules
        ],
        "clock": clock_info(
            offset_minutes=res.plc_utc_offset_minutes,
            tz=zone,
            now=now,
            hour=v("plc.clock_hour"),
            minute=v("plc.clock_minute"),
            read_at=res.clock_read_at,
        ),
        "alerts": alerts or [],
        "extras": {
            "solar": (
                lambda g: (
                    {
                        **g,
                        **(
                            {
                                "pump_pct": round(g["pump_pct"])
                                if isinstance(g.get("pump_pct"), int | float)
                                else g.get("pump_pct")
                            }
                            if g.get("pump_pct") is not None
                            else {}
                        ),
                        "state": derive_solar_state(
                            v("extras.solar_temp"),
                            v("tank.bottom"),
                            v("extras.solar_pump"),
                            solar_samples,
                            now,
                        ),
                        **_solar_days(res, counters),
                    }
                    if g is not None
                    else None
                )
            )(
                extra_group(
                    "extras.solar_temp",
                    pump="extras.solar_pump",
                    enabled="extras.solar_enabled",
                    pump_pct="extras.solar_pump_pct",
                )
            ),
            "pool": extra_group(
                "extras.pool_temp",
                heating_pump="extras.pool_heating_pump",
                filter_pump="extras.pool_filter_pump",
                filter_enabled="extras.pool_filter_enabled",
                filter_program_active="extras.pool_filter_program_active",
                heating_enabled="extras.pool_heating_enabled",
                auto="extras.pool_auto",
                target="extras.pool_target",
            ),
            "fish": extra_group(
                "extras.fish_temp",
                target="extras.fish_target",
                hysteresis="extras.fish_hysteresis",
                heating_on="extras.fish_heating_on",
                valve_open="extras.fish_valve_open",
                water_temp="extras.fish_water_temp",
                water_target="extras.fish_water_target",
                water_hysteresis="extras.fish_water_hysteresis",
                water_heating_on="extras.fish_water_heating_on",
                water_heating_running="extras.fish_water_heating_running",
            ),
        },
        "rooms": rooms or [],
        # Service view only (never the kiosk): which PLC address feeds which payload field.
        "service_codes": dict(sorted(res.codes.items())),
    }


def _is_yesterday(counters: DayCounters) -> bool:
    prev = counters.prev
    if not prev or not counters.day:
        return False
    try:
        return date.fromisoformat(prev["day"]) == date.fromisoformat(counters.day) - timedelta(1)
    except (KeyError, TypeError, ValueError):
        return False


def _avg(runtime_s: float, starts: int) -> float | None:
    avg = avg_run_min(runtime_s, starts)
    return round(avg, 1) if avg is not None else None


def cycling_summary(res: Resolved, counters: DayCounters) -> dict[str, Any] | None:
    """Starts per day and average run length (today + the last full day, if it was yesterday)."""
    if "heat_pump.compressor_on" not in res.mapped or not counters.day:
        return None
    today_avg = _avg(counters.runtime_s, counters.starts)
    prev = counters.prev if _is_yesterday(counters) else None
    prev_avg = _avg(prev["runtime_s"], prev["starts"]) if prev else None
    verdicts = [cycling_verdict(counters.starts, today_avg)]
    if prev:
        verdicts.append(cycling_verdict(prev["starts"], prev_avg))
    return {
        "starts_today": counters.starts,
        "avg_run_min_today": today_avg,
        "starts_yesterday": prev["starts"] if prev else None,
        "avg_run_min_yesterday": prev_avg,
        "short_cycling": any(v is True for v in verdicts),
        "max_starts": CYCLING_MAX_STARTS,
        "min_avg_run_min": CYCLING_MIN_AVG_RUN_MIN,
    }


def _solar_day(
    pump_s: float, max_temp: float | None, stagnation_s: float, *, pump: bool, temp: bool
) -> dict[str, Any]:
    return {
        "pump_h": round(pump_s / 3600, 2) if pump else None,
        "max_temp": _r(max_temp) if temp else None,
        "stagnation_min": round(stagnation_s / 60) if pump and temp else None,
    }


def _solar_days(res: Resolved, counters: DayCounters) -> dict[str, Any]:
    """Daily solar summary (no kWh: there is no flow or heat meter on the solar loop)."""
    pump = "extras.solar_pump" in res.mapped
    temp = "extras.solar_temp" in res.mapped
    if not counters.day or not (pump or temp):
        return {"today": None, "yesterday": None}
    prev = counters.prev if _is_yesterday(counters) else None
    return {
        "today": _solar_day(
            counters.solar_pump_s,
            counters.solar_max,
            counters.solar_stagnation_s,
            pump=pump,
            temp=temp,
        ),
        "yesterday": _solar_day(
            prev["solar_pump_s"],
            prev["solar_max"],
            prev["solar_stagnation_s"],
            pump=pump,
            temp=temp,
        )
        if prev
        else None,
    }


def empty_payload(source: str, now: datetime) -> dict[str, Any]:
    """Skeleton with every value ``None`` (not configured / no data yet)."""
    payload = build_payload(
        Resolved(), DayCounters(), source=source, updated_at=None, now=now, stale=True
    )
    payload["heat_pump"]["runtime_today_h"] = None
    payload["heat_pump"]["starts_today"] = None
    return payload


_KIOSK = {
    "house": ("ref_temp", "ref_target_effective"),
    "heat_pump": ("compressor_on", "running_since"),
    "dhw": ("temp", "target", "reheat_below"),
    "outdoor": ("temp",),
    "faults": ("active", "fatal", "compressor_block"),
    "alerts": ("title",),
}


def kiosk_subset(payload: dict[str, Any]) -> dict[str, Any]:
    """What the Dnes wall tablet needs for its signals (no schedules, curve, rooms…)."""
    out = {k: payload.get(k) for k in ("updated_at", "stale", "source", "activity")}
    for section, fields in _KIOSK.items():
        if section == "alerts":
            items = payload.get("alerts") or []
            out["alerts"] = [{"title": a.get("title")} for a in items if isinstance(a, dict)]
            continue
        data = payload.get(section) or {}
        out[section] = {f: data.get(f) for f in fields}
    return out


def season_of(day: date) -> str:
    """Heating season July–June: 2026-01-05 → ``2025/26``."""
    start = day.year if day.month >= 7 else day.year - 1
    return f"{start}/{(start + 1) % 100:02d}"


def _counter_day_delta(value: Any) -> float | None:
    """Daily recorder ``change`` for a total-increasing counter; drops negative resets."""
    if value is None:
        return None
    try:
        delta = float(value)
    except (TypeError, ValueError):
        return None
    return max(0.0, delta)


def _sum_counter_increments(rows: list[dict[str, Any]], field: str) -> tuple[float, bool]:
    """Total increments in ``field`` across daily rows; ``True`` if a counter reset was seen."""
    total = 0.0
    saw_reset = False
    for row in rows:
        raw = row.get(field)
        if raw is None:
            continue
        try:
            delta = float(raw)
        except (TypeError, ValueError):
            continue
        if delta < 0:
            saw_reset = True
            continue
        total += delta
    return total, saw_reset


def compute_seasons(
    days: list[dict[str, Any]], *, today: date, kwh_per_run_hour: float | None
) -> list[dict[str, Any]]:
    """Per-season totals from daily rows (``date, runtime_h, starts, outdoor_mean, energy_kwh``).

    Degree days: Σ max(0, 20 °C − daily mean outdoor), the daily mean being the mean of the
    hourly means. ``median_run_min`` is the median over days of (runtime / starts).
    """
    groups: dict[str, list[dict[str, Any]]] = {}
    for row in days:
        groups.setdefault(season_of(row["date"]), []).append(row)
    out = []
    for season, rows in sorted(groups.items(), reverse=True):
        first = int(season[:4])
        start, end = date(first, 7, 1), date(first + 1, 6, 30)
        elapsed = max(1, (min(today, end) - start).days + 1)
        hours, reset_h = _sum_counter_increments(rows, "runtime_h")
        starts_f, reset_s = _sum_counter_increments(rows, "starts")
        starts = int(starts_f)
        counter_reset = reset_h or reset_s
        runs = []
        for r in rows:
            day_h = _counter_day_delta(r.get("runtime_h"))
            day_s = _counter_day_delta(r.get("starts"))
            if day_h is not None and day_s is not None and day_s > 0:
                runs.append(day_h * 60 / day_s)
        means = [r["outdoor_mean"] for r in rows if r.get("outdoor_mean") is not None]
        dd = sum(max(0.0, DEGREE_DAY_BASE - m) for m in means)
        measured = [r["energy_kwh"] for r in rows if r.get("energy_kwh") is not None]
        if measured:
            energy: float | None = sum(measured)
        elif kwh_per_run_hour:
            energy = hours * kwh_per_run_hour
        else:
            energy = None
        compressor_h = round(hours, 2) if hours >= 0 else None
        starts_out = starts if starts >= 0 else None
        unavailable: str | None = None
        if compressor_h is None or starts_out is None:
            unavailable = "statistiky počítadla obsahují nesouvislý pokles"
        out.append(
            {
                "season": season,
                "partial": today <= end,
                "compressor_h": compressor_h,
                "starts": starts_out,
                "compressor_unavailable": unavailable,
                "counter_reset": counter_reset,
                "median_run_min": round(statistics.median(runs), 1) if runs else None,
                "degree_days": round(dd, 1),
                "h_per_100dd": (
                    round(hours / dd * 100, 2) if dd > 0 and compressor_h is not None else None
                ),
                "energy_kwh": round(energy, 1) if energy is not None else None,
                "energy_measured": bool(measured),
                "coverage": round(min(1.0, len(means) / elapsed), 3),
                "outdoor_mean": round(statistics.fmean(means), 2) if means else None,
                "backup_heater_h": None,
            }
        )
    return out
