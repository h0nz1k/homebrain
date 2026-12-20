"""Read IPP devices and recorder series through their Home Assistant registry entries."""

from __future__ import annotations

import re
from hashlib import sha256
from math import isfinite
from typing import Any
from urllib.parse import urlsplit

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

_COUNTERS = {
    "impressions_completed": "total",
    "impressions_completed_monochrome": "mono",
    "impressions_completed_full_color": "color",
}
_KEYS = ("printer", "uptime", *_COUNTERS)
_MARKER = re.compile(r"_marker_(\d+)$")
_COLORS = {
    "black": ("Černá", {"černá", "schwarz", "noir", "negro"}),
    "cyan": ("Azurová", {"azurová", "azur", "ciano", "cian"}),
    "magenta": ("Purpurová", {"purpurová", "purpur"}),
    "yellow": ("Žlutá", {"žlutá", "gelb", "jaune", "amarillo", "giallo"}),
}
_MISSING = {"", "unknown", "unavailable"}


def _id(device_id: str) -> str:
    return sha256(device_id.encode()).hexdigest()


def _sensors(hass: HomeAssistant) -> dict[str, dict[str, er.RegistryEntry]]:
    devices: dict[str, dict[str, er.RegistryEntry]] = {}
    registry = er.async_get(hass)
    for entry in hass.config_entries.async_entries("ipp"):
        for ent in er.async_entries_for_config_entry(registry, entry.entry_id):
            if ent.platform != "ipp" or ent.domain != "sensor" or not ent.device_id:
                continue
            sensors = devices.setdefault(ent.device_id, {})
            if ent.disabled:
                continue
            marker = _MARKER.search(ent.unique_id)
            if marker:
                sensors[f"marker_{marker[1]}"] = ent
            else:
                key = ent.translation_key
                if key not in _KEYS:
                    key = next((k for k in _KEYS if ent.unique_id.endswith(f"_{k}")), None)
                if key:
                    sensors[key] = ent
    return devices


def _text(value: Any) -> str | None:
    if isinstance(value, str) and (value := value.strip()) and value.lower() not in _MISSING:
        return value
    return None


def _number(value: Any, maximum: float | None = None) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not isfinite(number) or number < 0 or (maximum is not None and number > maximum):
        return None
    return number


def _list(value: Any) -> list[str]:
    parts = value.split(",") if isinstance(value, str) else value
    if not isinstance(parts, (tuple, list)):
        return []
    return list(dict.fromkeys(clean for part in parts if (clean := _text(part))))


def _host(value: Any) -> str | None:
    for uri in _list(value):
        try:
            url = urlsplit(uri)
            if url.scheme and url.hostname:
                return url.hostname
        except ValueError:
            continue
    return None


def _toner(key: str, entry: er.RegistryEntry, state: Any) -> dict[str, Any]:
    original_name = _text(entry.original_name)
    words = set(re.findall(r"[^\W_]+", (original_name or "").casefold()))
    color = next(
        (color for color, (_, aliases) in _COLORS.items() if words.intersection(aliases | {color})),
        "neutral",
    )
    attrs = state.attributes if state else {}
    level = _number(state.state, 100) if state else None
    low = _number(attrs.get("marker_low_level"), 100)
    return {
        "id": key,
        "color": color,
        "label": _COLORS[color][0] if color in _COLORS else original_name or "Náplň",
        "level": level,
        "low": low,
        "high": _number(attrs.get("marker_high_level"), 100),
        "type": _text(attrs.get("marker_type")),
        "is_low": level is not None and low is not None and level <= low,
    }


def build_printers(hass: HomeAssistant) -> list[dict[str, Any]]:
    """Build read-only printer cards with masked serials and opaque history IDs."""
    devices = dr.async_get(hass)
    result = []
    for device_id, sensors in _sensors(hass).items():
        device = devices.async_get(device_id)
        if device is None:
            continue
        states = {key: hass.states.get(ent.entity_id) for key, ent in sensors.items()}
        printer = states.get("printer")
        state = printer.state if printer else None
        state = state if state in ("idle", "printing", "stopped") else None
        attrs = printer.attributes if state is not None else {}
        serial = _text(attrs.get("serial"))
        toners = [
            _toner(key, sensors[key], states[key])
            for key in sorted(
                (k for k in sensors if k.startswith("marker_")),
                key=lambda k: int(k.removeprefix("marker_")),
            )
            if states[key] is not None
        ]
        uptime = states.get("uptime")
        boot = dt_util.parse_datetime(uptime.state) if uptime and _text(uptime.state) else None
        result.append(
            {
                "id": _id(device_id),
                "name": device.name_by_user or device.name or "Tiskárna",
                "model": device.model,
                "state": state,
                "message": _text(attrs.get("state_message")),
                "toners": toners,
                "low": any(toner["is_low"] for toner in toners),
                "counters": {
                    label: _number(states[key].state)
                    for key, label in _COUNTERS.items()
                    if states.get(key) is not None
                },
                "uptime": boot.isoformat() if boot and boot.tzinfo else None,
                "info": {
                    "serial": serial[-4:] if serial else None,
                    "formats": _list(attrs.get("command_set"))[:6],
                    "host": _host(attrs.get("uri_supported")),
                    "description": _text(attrs.get("info")),
                    "firmware": device.sw_version,
                },
            }
        )
    return result


def printer_history_entities(hass: HomeAssistant, printer_id: str) -> dict[str, str]:
    """Resolve enabled toner and counter statistic IDs for one known printer."""
    for device_id, sensors in _sensors(hass).items():
        if _id(device_id) == printer_id:
            return {
                _COUNTERS.get(key, key): ent.entity_id
                for key, ent in sensors.items()
                if key in _COUNTERS or key.startswith("marker_")
            }
    return {}


def printer_history(
    entities: dict[str, str], statistics: dict[str, list], end: float
) -> dict[str, Any]:
    """Summarize hourly means and reset-aware counter sums over the last 30 days."""
    day = 86400
    series = {}
    pages: dict[str, dict[str, float | None]] = {"days_7": {}, "days_30": {}}
    for key, entity_id in entities.items():
        marker = key.startswith("marker_")
        field = "mean" if marker else "sum"
        samples = {
            row["start"]: row[field]
            for row in statistics.get(entity_id, [])
            if row.get(field) is not None
        }
        series[key] = [[ts, value] for ts, value in samples.items() if end - 30 * day <= ts < end]
        if marker:
            continue
        for period, days in (("days_7", 7), ("days_30", 30)):
            # An hourly sum is the cumulative value at the end of that hour.
            baseline = samples.get(end - days * day - 3600)
            latest = max((ts for ts in samples if end - days * day <= ts < end), default=None)
            delta = (
                samples[latest] - baseline if latest is not None and baseline is not None else -1
            )
            pages[period][key] = delta if delta >= 0 else None
    return {"series": series, "hours": 30 * 24, "pages": pages}
