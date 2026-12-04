"""Read the Synology DSM entity and device registries and their current states."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from datetime import datetime
from typing import Any, Final

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from . import rules
from .discovery import _BYTES, _MISSING, _RATES

SYNO: Final = "synology_dsm"
_STORAGE_API: Final = "SYNO.Storage.CGI.Storage"
_UTILIZATION_API: Final = "SYNO.Core.System.Utilization"

# Czech description of a DSM status code for the hero verdict text.
_DSM_STATUS_CZ: Final = {
    "degraded": "je degradovaný",
    "crashed": "selhal",
    "repairing": "se opravuje",
    "initializing": "se připravuje",
    "background_initializing": "se připravuje",
    "not_initialized": "není inicializovaný",
    "warning": "má varování",
    "failing": "selhává",
}

# {full_key (api_key:key): homeassistant.core.State}
States = dict[str, Any]


def _value(states: States, full_key: str) -> str | None:
    state = states.get(full_key)
    return state.state if state else None


def _number(
    states: States,
    full_key: str,
    units: Mapping[str, float] | None = None,
) -> float | None:
    state = states.get(full_key)
    if state is None:
        return None
    factor = 1.0 if units is None else units.get(state.attributes.get("unit_of_measurement"), 1.0)
    try:
        value = float(state.state) * factor
    except ValueError:
        return None
    return value if math.isfinite(value) and value >= 0 else None


def _binary(states: States, full_key: str) -> bool | None:
    value = _value(states, full_key)
    return {"on": True, "off": False}.get(value)  # type: ignore[arg-type]


def _natural_key(s: str) -> tuple[int | str, ...]:
    """Key for natural (human) ordering of strings with embedded numbers."""
    parts = re.split(r"(\d+)", s)
    return tuple(int(p) if p.isdigit() else p.lower() for p in parts)


def _volume_label(volume_id: str) -> str:
    """'volume_1' → 'Svazek\u00a01'; falls back to capitalised id."""
    m = re.search(r"(\d+)$", volume_id)
    return f"Svazek\u00a0{m.group(1)}" if m else volume_id.capitalize()


def _drive_label(drive_id: str) -> str:
    """'sata1' → 'Disk\u00a01'; 'sata2' → 'Disk\u00a02'; falls back to capitalised id."""
    m = re.search(r"(\d+)$", drive_id)
    return f"Disk\u00a0{m.group(1)}" if m else drive_id.capitalize()


def _ts(v: Any) -> float | None:
    """Coerce a recorder row start to a float UTC timestamp."""
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.timestamp()
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def forecast_volume(
    stats: list[dict[str, Any]],
    total_bytes: float | None,
    *,
    min_days: float = 7.0,
) -> dict[str, Any] | None:
    """Compute linear storage-growth forecast from hourly recorder statistics.

    Args:
        stats: list of recorder row dicts with ``start`` (datetime|float) and ``mean`` (float)
               – typically the ``volume_size_used`` sensor, hourly period, last 30 days.
        total_bytes: volume capacity in bytes.  Pass ``None`` to skip ``days_to_full``.
        min_days: minimum time-span of data required; default 7 days.

    Returns:
        ``None`` when data is insufficient or growth <= 0.  Otherwise::

            {"growth_bpd": float, "days_to_full": float | None, "level": "ok"|"info"|"warn"}
    """
    # Keep only rows with a valid mean value and a parseable timestamp.
    valid: list[tuple[float, float]] = []
    for row in stats:
        t = _ts(row.get("start"))
        m = row.get("mean")
        if t is not None and m is not None:
            try:
                valid.append((t, float(m)))
            except (TypeError, ValueError):
                pass
    if len(valid) < 2:
        return None
    valid.sort()
    t0, t1 = valid[0][0], valid[-1][0]
    span_days = (t1 - t0) / 86400
    if span_days < min_days:
        return None

    # Ordinary least-squares linear regression: y = slope * x + intercept
    n = len(valid)
    xs = [(t - t0) / 86400 for t, _ in valid]  # days from start
    ys = [y for _, y in valid]
    sx = sum(xs)
    sy = sum(ys)
    sxx = sum(x * x for x in xs)
    sxy = sum(x * y for x, y in zip(xs, ys, strict=False))
    denom = n * sxx - sx * sx
    if abs(denom) < 1e-10:
        return None
    slope = (n * sxy - sx * sy) / denom  # bytes / day

    if slope <= 0:
        return None

    # Days until the volume is full (from the last observed value).
    current = ys[-1]
    days_to_full: float | None = None
    if total_bytes is not None and total_bytes > current and total_bytes > 0:
        days_to_full = (total_bytes - current) / slope

    if days_to_full is not None:
        if days_to_full < 30:
            level = "warn"
        elif days_to_full < 90:
            level = "info"
        else:
            level = "ok"
    else:
        level = "ok"

    return {
        "growth_bpd": round(slope),
        "days_to_full": round(days_to_full, 1) if days_to_full is not None else None,
        "level": level,
    }


def _build_nas_item(
    device: Any,
    states: States,
    entity_ids: dict[str, str] | None = None,
    serial: str | None = None,
) -> dict[str, Any]:
    """Build the per-NAS snapshot dict from collected entity states."""
    name = device.name_by_user or device.name
    model = device.model
    dsm_version = device.sw_version
    config_url: str | None = getattr(device, "configuration_url", None)

    # If no entity state is present, the NAS is considered unreachable.
    has_data = bool(states)
    _eids = entity_ids or {}

    temperature_c = _number(states, "SYNO.DSM.Info:temperature")
    cpu_percent = _number(states, f"{_UTILIZATION_API}:cpu_total_load")
    memory_percent = _number(states, f"{_UTILIZATION_API}:memory_real_usage")
    # Synology reports rates in kB/s by default; _RATES converts to B/s.
    net_up_bps = _number(states, f"{_UTILIZATION_API}:network_up", _RATES)
    net_down_bps = _number(states, f"{_UTILIZATION_API}:network_down", _RATES)

    # Uptime: disabled by default; state is the boot timestamp (ISO 8601).
    uptime_s: float | None = None
    recently_restarted: bool | None = None
    uptime_state = states.get("SYNO.DSM.Info:uptime")
    if uptime_state is not None:
        boot = dt_util.parse_datetime(uptime_state.state)
        if boot is not None:
            uptime_s = max(0.0, (dt_util.utcnow() - dt_util.as_utc(boot)).total_seconds())
            recently_restarted = uptime_s < 3600

    # Security binary_sensor (device_class safety, on = problem detected)
    security_problem = _binary(states, "SYNO.Core.SecurityScan.Status:status")
    security = {"problem": security_problem}

    # Update entity (state on = update available)
    update_state = states.get("SYNO.Core.Upgrade:update")
    if update_state is not None:
        update: dict[str, Any] = {
            "available": update_state.state == "on",
            "installed": update_state.attributes.get("installed_version"),
            "latest": update_state.attributes.get("latest_version"),
        }
    else:
        update = {"available": None, "installed": None, "latest": None}

    # Volumes - sorted naturally by id (volume_1, volume_2, ...)
    vol_prefix = f"{_STORAGE_API}:volume_status_"
    volume_ids = sorted(
        {key[len(vol_prefix) :] for key in states if key.startswith(vol_prefix)},
        key=_natural_key,
    )
    volumes: list[dict[str, Any]] = []
    for vol_id in volume_ids:
        percent = _number(states, f"{_STORAGE_API}:volume_percentage_used_{vol_id}")
        used_eid = _eids.get(f"{_STORAGE_API}:volume_size_used_{vol_id}")
        volumes.append(
            {
                "id": vol_id,
                "label": _volume_label(vol_id),
                "status": _value(states, f"{_STORAGE_API}:volume_status_{vol_id}"),
                "percent": percent,
                "used_bytes": _number(states, f"{_STORAGE_API}:volume_size_used_{vol_id}", _BYTES),
                "total_bytes": _number(
                    states, f"{_STORAGE_API}:volume_size_total_{vol_id}", _BYTES
                ),
                "temp_avg_c": _number(states, f"{_STORAGE_API}:volume_disk_temp_avg_{vol_id}"),
                # Internal: used by ws.py for forecast statistics, stripped before output.
                "_used_entity_id": used_eid,
            }
        )

    # Drives - sorted naturally by id (sata1, sata2, usb1, ...)
    drv_prefix = f"{_STORAGE_API}:disk_status_"
    drive_ids = sorted(
        {key[len(drv_prefix) :] for key in states if key.startswith(drv_prefix)},
        key=_natural_key,
    )
    drives: list[dict[str, Any]] = []
    for disk_id in drive_ids:
        drives.append(
            {
                "id": disk_id,
                "label": _drive_label(disk_id),
                "status": _value(states, f"{_STORAGE_API}:disk_status_{disk_id}"),
                "temp_c": _number(states, f"{_STORAGE_API}:disk_temp_{disk_id}"),
                "smart": _value(states, f"{_STORAGE_API}:disk_smart_status_{disk_id}"),
                "bad_sectors": _binary(
                    states, f"{_STORAGE_API}:disk_exceed_bad_sector_thr_{disk_id}"
                ),
                "life_low": _binary(states, f"{_STORAGE_API}:disk_below_remain_life_thr_{disk_id}"),
            }
        )

    drive_count = len(drives)

    # --- item-level status (ok / warn / crit / unavailable) ---
    if not has_data:
        nas_status = "unavailable"
    else:
        nas_status = "ok"
        # Volume rules: bad status -> crit; % thresholds same as DISK.
        for vol in volumes:
            vol_st = vol.get("status")
            if vol_st and vol_st != "normal":
                nas_status = "crit"
                break
            pct = vol.get("percent")
            lvl = rules.level(pct, *rules.DISK)
            if lvl == "critical":
                nas_status = "crit"
                break
            if lvl == "warning" and nas_status == "ok":
                nas_status = "warn"
        if nas_status != "crit":
            # Drive rules: bad status -> crit; bad_sectors/life_low -> warn; smart -> warn.
            for drv in drives:
                drv_st = drv.get("status")
                if drv_st and drv_st not in ("normal", "initialized"):
                    nas_status = "crit"
                    break
                if drv.get("bad_sectors") or drv.get("life_low"):
                    if nas_status == "ok":
                        nas_status = "warn"
                smart = drv.get("smart")
                if smart is not None and smart != "normal":
                    if nas_status == "ok":
                        nas_status = "warn"
        # Drive temp: warn >= DRIVE_TEMP[0]; crit >= DRIVE_TEMP[1].
        if nas_status != "crit":
            for drv in drives:
                lvl = rules.level(drv.get("temp_c"), *rules.DRIVE_TEMP)
                if lvl == "critical":
                    nas_status = "crit"
                    break
                if lvl == "warning" and nas_status == "ok":
                    nas_status = "warn"
        # Security scan: problem -> warn (only if still ok).
        if security_problem and nas_status == "ok":
            nas_status = "warn"

    return {
        "serial": serial,
        "name": name,
        "model": model,
        "dsm_version": dsm_version,
        "config_url": config_url,
        "status": nas_status,
        "temperature_c": temperature_c,
        "uptime_s": uptime_s,
        "recently_restarted": recently_restarted,
        "cpu_percent": cpu_percent,
        "memory_percent": memory_percent,
        "net_up_bps": net_up_bps,
        "net_down_bps": net_down_bps,
        "security": security,
        "update": update,
        "volumes": volumes,
        "drives": drives,
        "drive_count": drive_count,
        "single_drive": drive_count == 1,
    }


def build_nas(hass: HomeAssistant) -> dict[str, Any]:
    """Read all Synology DSM config entries and return NAS data.

    Returns ``{"status": "off", "items": []}`` when no integration is configured.
    Supports 0..N NAS boxes (one config entry per box).
    """
    entries = hass.config_entries.async_entries(SYNO)
    result: dict[str, Any] = {"status": "off", "items": []}
    if not entries:
        return result

    devices_reg = dr.async_get(hass)
    entity_reg = er.async_get(hass)
    items: list[dict[str, Any]] = []

    for entry in entries:
        entry_devices = dr.async_entries_for_config_entry(devices_reg, entry.entry_id)
        # Main NAS device has no parent; volume child-devices have via_device_id set.
        main_dev = next(
            (dev for dev in entry_devices if dev.via_device_id is None),
            None,
        )
        if main_dev is None:
            continue

        serial = next(
            (identifier for domain, identifier in main_dev.identifiers if domain == SYNO),
            None,
        )
        if not serial:
            continue

        prefix = f"{serial}_SYNO."
        states: States = {}
        entity_ids: dict[str, str] = {}  # {full_key: entity_id} for all SYNO entities
        for ent in er.async_entries_for_config_entry(entity_reg, entry.entry_id):
            if ent.platform != SYNO:
                continue
            uid = ent.unique_id
            # Buttons (reboot/shutdown) have uid like "{serial}_reboot" - skip them.
            if not uid.startswith(prefix):
                continue
            rest = uid[len(serial) + 1 :]  # e.g. "SYNO.DSM.Info:temperature"
            if ":" not in rest:
                continue
            full_key = rest  # e.g. "SYNO.DSM.Info:temperature"
            # Always record entity_id (even disabled) for history/forecast.
            entity_ids[full_key] = ent.entity_id
            state = hass.states.get(ent.entity_id) if not ent.disabled else None
            if state is not None and state.state in _MISSING:
                state = None
            if state is not None:
                states[full_key] = state

        items.append(_build_nas_item(main_dev, states, entity_ids, serial=serial))

    result["items"] = items
    if items:
        _status_order = {"crit": 0, "warn": 1, "unavailable": 2, "ok": 3}
        result["status"] = min(
            (item["status"] for item in items),
            key=lambda s: _status_order.get(s, 99),
        )
    return result


def nas_history_entities(hass: HomeAssistant, serial: str) -> dict[str, str]:
    """Entity IDs for NAS history series: cpu, memory, net_up, net_down.

    Returns a dict mapping series key -> entity_id for enabled sensors of the given serial.
    Used by the ``homebrain/server/history`` websocket handler.
    """
    entity_reg = er.async_get(hass)
    wanted: dict[str, str] = {
        f"{serial}_{_UTILIZATION_API}:cpu_total_load": "cpu",
        f"{serial}_{_UTILIZATION_API}:memory_real_usage": "memory",
        f"{serial}_{_UTILIZATION_API}:network_up": "net_up",
        f"{serial}_{_UTILIZATION_API}:network_down": "net_down",
    }
    result: dict[str, str] = {}
    for entry in hass.config_entries.async_entries(SYNO):
        for ent in er.async_entries_for_config_entry(entity_reg, entry.entry_id):
            if ent.platform == SYNO and not ent.disabled and ent.unique_id in wanted:
                result[wanted[ent.unique_id]] = ent.entity_id
    return result
