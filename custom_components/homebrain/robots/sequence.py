"""Roboti (#272): „Vysát, potom vytřít“ – capability and wire codes from the HA Roborock data.

Roborock runs vacuum + mop either together (default) or one after the other: the whole
selection is vacuumed first, then mopped. The switch is the vendor command
``app_set_clean_sequence_type`` ``{type, fan_power, water_box_mode, mop_mode[, repeat]}``; it is
a persisted robot setting, so every non-sequential run turns it off again (``type`` 0).

This module only READS what the HA Roborock integration already holds in memory: the robot's
own V1 coordinator (bound vacuum → its device → the ``roborock`` config entry's
``runtime_data``), its device features and its status trait. It never talks to the robot or
the cloud and never sends anything – :mod:`.presets` sends the command through the allowlisted
``vacuum.send_command``. Anything missing, of another shape or raising means „not supported“
/ „code unknown“; nothing here raises, and no device ids are logged.

Verified against HA core 2026.12 (``RoborockCoordinators.v1``, ``coordinator.duid``,
``coordinator.properties_api``) and python-roborock 7.26 (``DeviceFeatures
.is_clean_then_mop_mode_supported``, ``StatusTrait.fan_power/water_box_mode/mop_mode`` and
``fan_speed_mapping/water_mode_mapping/mop_route_mapping`` + ``*_options``). The installed
library does not keep the sequence type in the status, so the setting cannot be read back.

Robots whose features say the mode is NOT supported (#277) get it from HomeBrain as two runs
(:mod:`.two_phase`): :func:`vac_then_mop_support` tells the three cases apart and
:func:`last_clean_record` reads the robot's newest clean record (``clean_summary`` trait,
python-roborock ``CleanRecord.begin/end/complete/error/finish_reason``) to prove a run finished.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Any, Final

from homeassistant.core import HomeAssistant

from .discovery import _vacuum_device

_LOGGER = logging.getLogger(__name__)

ROBOROCK_DOMAIN: Final = "roborock"
SEQUENCE_COMMAND: Final = "app_set_clean_sequence_type"
SEQ_TOGETHER: Final = 0
SEQ_VAC_THEN_MOP: Final = 1
# „Vysát, potom vytřít“ support (``robots/get`` → ``vac_then_mop``): the robot's own sequence
# command, or HomeBrain's two runs (vacuum, then mop). Anything else = not offered.
NATIVE: Final = "native"
TWO_PHASE: Final = "two_phase"

# (status raw code attribute, code → name mapping, options list) per setting field.
_FIELDS: Final = {
    "fan": ("fan_power", "fan_speed_mapping", "fan_speed_options"),
    "water": ("water_box_mode", "water_mode_mapping", "water_mode_options"),
    "route": ("mop_mode", "mop_route_mapping", "mop_route_options"),
}


def _v1_coordinator(hass: HomeAssistant, vacuum: str | None) -> Any | None:
    """The HA Roborock V1 coordinator of exactly this vacuum's device, else ``None``."""
    if not vacuum or (found := _vacuum_device(hass, vacuum)) is None:
        return None
    entity, device = found
    if entity.platform != ROBOROCK_DOMAIN:
        return None
    duids = {
        identifier
        for domain, identifier in device.identifiers
        if domain == ROBOROCK_DOMAIN and isinstance(identifier, str)
    }
    if not duids:
        return None
    for entry_id in sorted(device.config_entries):
        entry = hass.config_entries.async_get_entry(entry_id)
        if entry is None or entry.domain != ROBOROCK_DOMAIN:
            continue
        coordinators = getattr(getattr(entry, "runtime_data", None), "v1", None)
        if not isinstance(coordinators, list):
            continue
        for coordinator in coordinators:
            if getattr(coordinator, "duid", None) in duids:
                return coordinator
    return None


def clean_then_mop_capability(hass: HomeAssistant, vacuum: str | None) -> bool | None:
    """The robot's own ``is_clean_then_mop_mode_supported``; ``None`` = unknown (no coordinator,
    other shape, exception)."""
    try:
        coordinator = _v1_coordinator(hass, vacuum)
        if coordinator is None:
            return None
        features = getattr(coordinator.properties_api, "device_features", None)
        value = getattr(features, "is_clean_then_mop_mode_supported", None)
    except Exception:  # noqa: BLE001 - integration internals may change; never break the panel
        _LOGGER.debug("Roborock clean-then-mop capability unavailable", exc_info=True)
        return None
    return value if isinstance(value, bool) else None


def vac_then_mop_supported(hass: HomeAssistant, vacuum: str | None) -> bool:
    """True only when the robot's own device features report the clean-then-mop mode."""
    return clean_then_mop_capability(hass, vacuum) is True


def vac_then_mop_support(
    hass: HomeAssistant, vacuum: str | None, mode_options: Iterable[str]
) -> str | None:
    """:data:`NATIVE`, :data:`TWO_PHASE` or ``None`` (not offered).

    Two runs only when the capability is explicitly ``False`` on the robot's own coordinator
    and its mode select offers both ``vacuum`` and ``mop``; an unknown capability is never
    two-phase. No model list.
    """
    capability = clean_then_mop_capability(hass, vacuum)
    if capability is True:
        return NATIVE
    if capability is False and {"vacuum", "mop"} <= set(mode_options):
        return TWO_PHASE
    return None


def last_clean_record(hass: HomeAssistant, vacuum: str | None) -> dict[str, Any] | None:
    """``{begin, end, complete}`` of the robot's newest clean record, else ``None`` (unknown).

    ``end`` is ``None`` while the record is still open. ``complete`` is ``True`` only when the
    record says so (``complete == 1``, ``error == 0``, finish reason absent or „finished“),
    ``False`` when it reports an interrupted run and ``None`` when it does not say.
    """
    try:
        coordinator = _v1_coordinator(hass, vacuum)
        if coordinator is None:
            return None
        summary = getattr(coordinator.properties_api, "clean_summary", None)
        record = getattr(summary, "last_clean_record", None)
        if record is None:
            return None
        begin = getattr(record, "begin_datetime", None)
        end = getattr(record, "end_datetime", None)
        flag = _raw_code(getattr(record, "complete", None))
        error = _raw_code(getattr(record, "error", None))
        reason = getattr(record, "finish_reason", None)
        start_type = _raw_code(getattr(record, "start_type", None))
        clean_type = _raw_code(getattr(record, "clean_type", None))
    except Exception:  # noqa: BLE001 - see clean_then_mop_capability
        _LOGGER.debug("Roborock clean record unavailable", exc_info=True)
        return None
    if not isinstance(begin, datetime):
        return None
    finished_reason = reason is None or _raw_code(reason) in (52, 54, 55, 56, 57)
    complete: bool | None
    if flag is None or (flag == 1 and error is None):
        complete = None
    else:
        complete = flag == 1 and error == 0 and finished_reason
    return {
        "begin": begin,
        "end": end if isinstance(end, datetime) and end > begin else None,
        "complete": complete,
        "start_type": start_type,
        "clean_type": clean_type,
    }


def phase_status(hass: HomeAssistant, vacuum: str | None) -> tuple[Any, Any, Any, Any]:
    """Raw V1 run, robot error, dock error and dock type when HA entities are absent."""
    coordinator = _v1_coordinator(hass, vacuum)
    status = getattr(getattr(coordinator, "properties_api", None), "status", None)
    return (
        _raw_code(getattr(status, "in_cleaning", None)),
        _raw_code(getattr(status, "error_code", None)),
        _raw_code(getattr(status, "dock_error_status", None)),
        _raw_code(getattr(status, "dock_type", None)),
    )


def _raw_code(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _code_for(status: Any, field: str, option: str | None) -> int | None:
    """Wire code of ``option`` via the integration's own mapping; ``None`` option = current."""
    raw_attr, mapping_attr, options_attr = _FIELDS[field]
    if option is None:
        return _raw_code(getattr(status, raw_attr, None))
    mapping = getattr(status, mapping_attr, None)
    if isinstance(mapping, Mapping):
        # Same inversion HA uses for its selects / set_fan_speed.
        inverse = {name: code for code, name in mapping.items()}
        if (code := _raw_code(inverse.get(option))) is not None:
            return code
    # Names shared by two codes (e.g. fan „off“/„gentle“) collapse in the mapping; the
    # option list keeps both, with the same value HA lists in the select / fan_speed_list.
    for mode in getattr(status, options_attr, None) or []:
        if getattr(mode, "value", None) == option:
            return _raw_code(getattr(mode, "code", None))
    return None


def sequence_codes(
    hass: HomeAssistant,
    vacuum: str | None,
    fan: str | None,
    water: str | None,
    route: str | None,
) -> dict[str, int] | None:
    """``{fan_power, water_box_mode, mop_mode}`` for the values being applied, else ``None``.

    ``None`` arguments mean „keep“: the robot's current raw status code is used. Any code that
    cannot be determined makes the whole result ``None`` – a code is never invented.
    """
    try:
        coordinator = _v1_coordinator(hass, vacuum)
        if coordinator is None:
            return None
        status = getattr(coordinator.properties_api, "status", None)
        if status is None:
            return None
        codes = {
            "fan_power": _code_for(status, "fan", fan),
            "water_box_mode": _code_for(status, "water", water),
            "mop_mode": _code_for(status, "route", route),
        }
    except Exception:  # noqa: BLE001 - see vac_then_mop_supported
        _LOGGER.debug("Roborock cleaning codes unavailable", exc_info=True)
        return None
    if any(code is None for code in codes.values()):
        return None
    return {key: int(code) for key, code in codes.items() if code is not None}
