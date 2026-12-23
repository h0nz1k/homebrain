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
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any, Final

from homeassistant.core import HomeAssistant

from .discovery import _vacuum_device

_LOGGER = logging.getLogger(__name__)

ROBOROCK_DOMAIN: Final = "roborock"
SEQUENCE_COMMAND: Final = "app_set_clean_sequence_type"
SEQ_TOGETHER: Final = 0
SEQ_VAC_THEN_MOP: Final = 1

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


def vac_then_mop_supported(hass: HomeAssistant, vacuum: str | None) -> bool:
    """True only when the robot's own device features report the clean-then-mop mode."""
    try:
        coordinator = _v1_coordinator(hass, vacuum)
        if coordinator is None:
            return False
        features = getattr(coordinator.properties_api, "device_features", None)
        return getattr(features, "is_clean_then_mop_mode_supported", None) is True
    except Exception:  # noqa: BLE001 - integration internals may change; never break the panel
        _LOGGER.debug("Roborock clean-then-mop capability unavailable", exc_info=True)
        return False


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
