"""Read the Synology DSM entity and device registries and their current states."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from typing import Any, Final

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from . import rules
from .discovery import _BYTES, _MISSING, _RATES

SYNO: Final = "synology_dsm"
_STORAGE_API: Final = "SYNO.Storage.CGI.Storage"
_UTILIZATION_API: Final = "SYNO.Core.System.Utilization"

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
    """'volume_1' → 'Svazek 1'; falls back to capitalised id."""
    m = re.search(r"(\d+)$", volume_id)
    return f"Svazek {m.group(1)}" if m else volume_id.capitalize()


def _drive_label(drive_id: str) -> str:
    """'sata1' → 'Disk 1'; 'sata2' → 'Disk 2'; falls back to capitalised id."""
    m = re.search(r"(\d+)$", drive_id)
    return f"Disk {m.group(1)}" if m else drive_id.capitalize()


def _build_nas_item(device: Any, states: States) -> dict[str, Any]:
    """Build the per-NAS snapshot dict from collected entity states."""
    name = device.name_by_user or device.name
    model = device.model
    dsm_version = device.sw_version

    # If no entity state is present, the NAS is considered unreachable.
    has_data = bool(states)

    temperature_c = _number(states, "SYNO.DSM.Info:temperature")
    cpu_percent = _number(states, f"{_UTILIZATION_API}:cpu_total_load")
    memory_percent = _number(states, f"{_UTILIZATION_API}:memory_real_usage")
    # Synology reports rates in kB/s by default; _RATES converts to B/s.
    net_up_bps = _number(states, f"{_UTILIZATION_API}:network_up", _RATES)
    net_down_bps = _number(states, f"{_UTILIZATION_API}:network_down", _RATES)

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

    # Volumes – sorted naturally by id (volume_1, volume_2, …)
    vol_prefix = f"{_STORAGE_API}:volume_status_"
    volume_ids = sorted(
        {key[len(vol_prefix) :] for key in states if key.startswith(vol_prefix)},
        key=_natural_key,
    )
    volumes: list[dict[str, Any]] = []
    for vol_id in volume_ids:
        percent = _number(states, f"{_STORAGE_API}:volume_percentage_used_{vol_id}")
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
            }
        )

    # Drives – sorted naturally by id (sata1, sata2, usb1, …)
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
        # Volume rules: bad status → crit; % thresholds same as DISK.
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
            # Drive rules: bad status → crit; bad_sectors/life_low → warn; smart → warn.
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
        # Security scan: problem → warn (only if still ok).
        if security_problem and nas_status == "ok":
            nas_status = "warn"

    return {
        "name": name,
        "model": model,
        "dsm_version": dsm_version,
        "status": nas_status,
        "temperature_c": temperature_c,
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
        for ent in er.async_entries_for_config_entry(entity_reg, entry.entry_id):
            if ent.platform != SYNO:
                continue
            uid = ent.unique_id
            # Buttons (reboot/shutdown) have uid like "{serial}_reboot" – skip them.
            if not uid.startswith(prefix):
                continue
            rest = uid[len(serial) + 1 :]  # e.g. "SYNO.DSM.Info:temperature"
            if ":" not in rest:
                continue
            full_key = rest  # e.g. "SYNO.DSM.Info:temperature"
            state = hass.states.get(ent.entity_id) if not ent.disabled else None
            if state is not None and state.state in _MISSING:
                state = None
            if state is not None:
                states[full_key] = state

        items.append(_build_nas_item(main_dev, states))

    result["items"] = items
    if items:
        _status_order = {"crit": 0, "warn": 1, "unavailable": 2, "ok": 3}
        result["status"] = min(
            (item["status"] for item in items),
            key=lambda s: _status_order.get(s, 99),
        )
    return result
