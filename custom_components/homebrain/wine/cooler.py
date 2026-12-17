"""Wine cooler control ``homebrain/wine/cooler_command`` (light, zone target, zone preset).

Why: the cooler card was read-only while the appliance integration reset both zones on a
light toggle; with that fixed upstream the panel may switch the light and move the zone
targets. This module is the only place that writes to the appliance.

Boundaries: exactly four services (``light.turn_on``/``turn_off``,
``climate.set_temperature``, ``climate.set_preset_mode``) and only on the entities bound as
``wine_light`` / ``wine_zone_<n>_climate``. The client never names an entity; every other
entity of the same device (e.g. a sibling switch) and every other service is refused. Range,
step and presets always come from the entity attributes. It does not watch for the
"targets changed after a light toggle" regression (the card does) and never retries.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections import OrderedDict
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, Unauthorized

from ..bindings import get_bindings
from ..const import DOMAIN
from ..roles import WINE_COOLER_ROLES, entry_roles, resolve_role

_LOGGER = logging.getLogger(__name__)

LIGHT_KEY: Final = "wine_light"
ZONE_KEYS: Final = {1: "wine_zone_1_climate", 2: "wine_zone_2_climate"}
# service -> binding keys whose entity it may target.
ALLOWED_SERVICES: Final[dict[tuple[str, str], tuple[str, ...]]] = {
    ("light", "turn_on"): (LIGHT_KEY,),
    ("light", "turn_off"): (LIGHT_KEY,),
    ("climate", "set_temperature"): tuple(ZONE_KEYS.values()),
    ("climate", "set_preset_mode"): tuple(ZONE_KEYS.values()),
}
CALL_TIMEOUT: Final = 20.0
_LOCK_KEY: Final = "wine_cooler_lock"
_DONE_KEY: Final = "wine_cooler_done"
_DONE_MAX: Final = 32
_EPS: Final = 1e-6

NOT_ALLOWED: Final = "COOLER_NOT_ALLOWED"
NOT_BOUND: Final = "COOLER_NOT_BOUND"
UNAVAILABLE: Final = "COOLER_UNAVAILABLE"
INVALID: Final = "COOLER_INVALID"
OUT_OF_RANGE: Final = "COOLER_OUT_OF_RANGE"
OFF_STEP: Final = "COOLER_OFF_STEP"
UNKNOWN_PRESET: Final = "COOLER_UNKNOWN_PRESET"
BUSY: Final = "COOLER_BUSY"
DEVICE_FAILED: Final = "COOLER_DEVICE_FAILED"


class CoolerError(Exception):
    """A refused cooler command; ``message`` is Czech and shown next to the control."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ServiceStep:
    """One planned HA service call on a bound cooler entity."""

    domain: str
    service: str
    entity_id: str
    data: dict[str, Any] = field(default_factory=dict)


def _cs(value: float) -> str:
    """Czech number for messages: decimal comma, no trailing zeros."""
    return f"{value:.2f}".rstrip("0").rstrip(".").replace(".", ",")


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def check_allowlist(step: ServiceStep, bindings: Mapping[str, str]) -> None:
    """Refuse every service outside the four allowed ones and every unbound entity.

    The entity must be exactly the one bound under a key the service may target, so a
    sibling entity of the same device is refused even for an allowed service.
    """
    keys = ALLOWED_SERVICES.get((step.domain, step.service))
    bound = {bindings.get(key) for key in keys or ()} - {None, ""}
    if (
        keys is None
        or step.entity_id not in bound
        or step.entity_id.split(".", 1)[0] != step.domain
    ):
        raise CoolerError(NOT_ALLOWED, "Tento příkaz není pro chladničku povolen.")


def _zone_state(hass: HomeAssistant, bindings: Mapping[str, str], zone: Any):
    if zone not in ZONE_KEYS:
        raise CoolerError(INVALID, "Chybí číslo zóny.")
    entity_id = bindings.get(ZONE_KEYS[zone])
    if not entity_id:
        raise CoolerError(NOT_BOUND, f"Zóna {zone} nemá přiřazený termostat.")
    state = hass.states.get(entity_id)
    if state is None or state.state in ("unavailable", "unknown"):
        raise CoolerError(UNAVAILABLE, "Chladnička není dostupná.")
    return entity_id, state


def build_step(hass: HomeAssistant, bindings: Mapping[str, str], msg: Mapping[str, Any]):
    """Validate one command against the bound entity's own attributes and plan its call."""
    action = msg.get("action")
    if action == "light":
        if not isinstance(msg.get("on"), bool):
            raise CoolerError(INVALID, "Chybí požadovaný stav světla.")
        entity_id = bindings.get(LIGHT_KEY)
        if not entity_id:
            raise CoolerError(NOT_BOUND, "Světlo chladničky není přiřazené.")
        state = hass.states.get(entity_id)
        if state is None or state.state in ("unavailable", "unknown"):
            raise CoolerError(UNAVAILABLE, "Chladnička není dostupná.")
        return ServiceStep("light", "turn_on" if msg["on"] else "turn_off", entity_id)
    if action == "set_temperature":
        entity_id, state = _zone_state(hass, bindings, msg.get("zone"))
        value = _number(msg.get("temperature"))
        low = _number(state.attributes.get("min_temp"))
        high = _number(state.attributes.get("max_temp"))
        step = _number(state.attributes.get("target_temp_step"))
        if value is None:
            raise CoolerError(INVALID, "Chybí cílová teplota.")
        if low is None or high is None or step is None or step <= 0 or low > high:
            raise CoolerError(UNAVAILABLE, "Chladnička neuvádí rozsah teplot.")
        if value < low - _EPS or value > high + _EPS:
            raise CoolerError(
                OUT_OF_RANGE, f"Teplota musí být mezi {_cs(low)} a {_cs(high)}\u00a0°C."
            )
        steps = (value - low) / step
        if abs(steps - round(steps)) > _EPS:
            raise CoolerError(OFF_STEP, f"Teplotu lze nastavit po {_cs(step)}\u00a0°C.")
        return ServiceStep("climate", "set_temperature", entity_id, {"temperature": value})
    if action == "set_preset":
        entity_id, state = _zone_state(hass, bindings, msg.get("zone"))
        preset = msg.get("preset")
        modes = state.attributes.get("preset_modes")
        if (
            not isinstance(preset, str)
            or not isinstance(modes, (list, tuple))
            or preset not in modes
        ):
            raise CoolerError(UNKNOWN_PRESET, "Tuto předvolbu chladnička nenabízí.")
        return ServiceStep("climate", "set_preset_mode", entity_id, {"preset_mode": preset})
    raise CoolerError(INVALID, "Neznámý příkaz.")


def _wine_bindings(hass: HomeAssistant) -> dict[str, str]:
    entries = hass.config_entries.async_entries(DOMAIN)
    return get_bindings(entries[0]).get("wine", {}) if entries else {}


async def async_command(
    hass: HomeAssistant, msg: Mapping[str, Any], *, context: Any = None
) -> None:
    """Run one cooler command: validate, allowlist, call HA once (blocking, with timeout).

    A repeated ``client_request_id`` is acknowledged without a second service call; a
    command arriving while another is being sent is refused (``COOLER_BUSY``).
    """
    data = hass.data.setdefault(DOMAIN, {})
    done: OrderedDict[str, None] = data.setdefault(_DONE_KEY, OrderedDict())
    request_id = msg["client_request_id"]
    if request_id in done:
        return
    lock: asyncio.Lock = data.setdefault(_LOCK_KEY, asyncio.Lock())
    if lock.locked():
        raise CoolerError(BUSY, "Předchozí příkaz se ještě odesílá.")
    async with lock:
        bindings = _wine_bindings(hass)
        step = build_step(hass, bindings, msg)
        check_allowlist(step, bindings)
        try:
            async with asyncio.timeout(CALL_TIMEOUT):
                await hass.services.async_call(
                    step.domain,
                    step.service,
                    {"entity_id": step.entity_id, **step.data},
                    blocking=True,
                    context=context,
                )
        except (HomeAssistantError, TimeoutError, vol.Invalid) as err:
            _LOGGER.warning("Wine cooler %s failed (%s)", msg.get("action"), type(err).__name__)
            raise CoolerError(DEVICE_FAILED, "Chladnička příkaz nepřijala.") from err
        done[request_id] = None
        while len(done) > _DONE_MAX:
            done.popitem(last=False)


def _temperature(value: Any) -> float:
    number = _number(value)
    if number is None:
        raise vol.Invalid("temperature must be a finite number")
    return number


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/wine/cooler_command",
        vol.Required("action"): vol.In(("light", "set_temperature", "set_preset")),
        vol.Optional("zone"): vol.All(int, vol.In(tuple(ZONE_KEYS))),
        vol.Optional("on"): bool,
        vol.Optional("temperature"): _temperature,
        vol.Optional("preset"): vol.All(str, vol.Length(min=1, max=64)),
        vol.Required("client_request_id"): vol.All(str, vol.Length(min=8, max=128)),
    }
)
@websocket_api.async_response
async def ws_cooler_command(hass, connection, msg):
    """Physical command: HA admins and adults only (``roles.WINE_COOLER_ROLES``)."""
    if resolve_role(connection.user, entry_roles(hass)) not in WINE_COOLER_ROLES:
        raise Unauthorized
    try:
        await async_command(hass, msg, context=connection.context(msg))
    except CoolerError as err:
        connection.send_error(msg["id"], err.code, err.message)
        return
    connection.send_result(msg["id"], {"ok": True})
