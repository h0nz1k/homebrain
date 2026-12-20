"""Expose authenticated access to module bindings."""

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .bindings import get_bindings, is_valid_key, validate_binding
from .const import BINDING_MODULES, DOMAIN
from .modules import entry_disabled_modules, unavailable_modules
from .robots.config import ROBOT_SLOTS
from .robots.discovery import add_dock_action_bindings
from .roles import (
    ASSIGNABLE_ROLES,
    access_overview,
    require_dnes_access,
    user_access,
    with_user_access,
)


@websocket_api.websocket_command({vol.Required("type"): "homebrain/session/get"})
@callback
def websocket_get_session(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Return the caller's effective role (ADR-0002); readable by every signed-in user."""
    if connection.user is None:
        connection.send_error(msg["id"], "unauthorized", "Authentication required")
        return
    access = user_access(hass, connection.user)
    role = access.role
    disabled = entry_disabled_modules(hass)
    modules = {m: level for m, level in access.modules().items() if m not in disabled}
    connection.send_result(
        msg["id"],
        {
            "role": role,
            "visible_modules": sorted(modules),
            # Effective level per visible module: read / write / full (HA admin: full).
            "modules": modules,
            # Robots the user may see and control; null = every robot.
            "robot_slots": None if access.robot_slots is None else list(access.robot_slots),
            # UX only: the panel hides other HA sidebar items for this user.
            "sidebar_lock": access.sidebar_lock,
            # Module isolation (#28): failed modules render "modul nedostupný" in the panel.
            "unavailable_modules": unavailable_modules(hass),
            "disabled_modules": sorted(disabled),
            "is_admin": bool(connection.user.is_admin),
            # The client always applies the kiosk layout for this role (?kiosk=1 is layout only).
            "kiosk": role == "kiosk",
        },
    )


def _panel_bindings(
    hass: HomeAssistant, bindings: dict[str, dict[str, str]]
) -> dict[str, dict[str, str]]:
    """Include registry-derived dock controls when serving options to the panel."""
    if robots := bindings.get("robots"):
        add_dock_action_bindings(hass, robots)
    return bindings


@websocket_api.websocket_command({vol.Required("type"): "homebrain/bindings/get"})
@require_dnes_access
@callback
def websocket_get_bindings(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Read bindings (admins and mapped roles, e.g. the kiosk tablet)."""
    if connection.user is None:
        connection.send_error(msg["id"], "unauthorized", "Authentication required")
        return
    if not (entries := hass.config_entries.async_entries(DOMAIN)):
        connection.send_error(msg["id"], "not_found", "HomeBrain is not configured")
        return
    bindings = _panel_bindings(hass, get_bindings(entries[0]))
    access = user_access(hass, connection.user)
    if access.robot_slots is not None and (robots := bindings.get("robots")):
        # A slot-restricted user does not learn the entities of the other robots.
        hidden = tuple(f"robot{s}_" for s in ROBOT_SLOTS if not access.slot_allowed(s))
        bindings["robots"] = {k: v for k, v in robots.items() if not k.startswith(hidden)}
    connection.send_result(msg["id"], bindings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/bindings/set",
        vol.Required("module"): str,
        vol.Required("bindings"): {str: vol.Any(None, str)},
        vol.Optional("replace", default=False): bool,
    }
)
@websocket_api.require_admin
@callback
def websocket_set_bindings(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Validate and persist bindings without reloading the entry."""
    module = msg["module"]
    if module not in BINDING_MODULES or any(
        not is_valid_key(module, key) for key in msg["bindings"]
    ):
        connection.send_error(msg["id"], "invalid_format", "Invalid module or logical key")
        return
    try:
        updates = {
            key: validate_binding(key, value) if value else None
            for key, value in msg["bindings"].items()
        }
    except vol.Invalid:
        connection.send_error(msg["id"], "invalid_format", "Invalid entity ID")
        return
    if not (entries := hass.config_entries.async_entries(DOMAIN)):
        connection.send_error(msg["id"], "not_found", "HomeBrain is not configured")
        return
    entry = entries[0]
    bindings = get_bindings(entry)
    values = {} if msg["replace"] else bindings.get(module, {}).copy()
    for key, value in updates.items():
        if value is None:
            values.pop(key, None)
        else:
            values[key] = value
    bindings[module] = values
    hass.config_entries.async_update_entry(entry, options={**entry.options, "bindings": bindings})
    connection.send_result(msg["id"], _panel_bindings(hass, get_bindings(entry)))


@websocket_api.websocket_command({vol.Required("type"): "homebrain/roles/get"})
@websocket_api.require_admin
@callback
def websocket_get_roles(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Return roles, module overrides, robot slots and sidebar locks (admin only)."""
    entries = hass.config_entries.async_entries(DOMAIN)
    connection.send_result(msg["id"], access_overview(entries[0].options if entries else {}))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/roles/set",
        vol.Required("user_id"): vol.All(str, vol.Length(min=1, max=64)),
        # ``None`` removes the mapping (the user falls back to ``guest``).
        vol.Required("role"): vol.Any(None, vol.In(ASSIGNABLE_ROLES)),
        # Lenient on purpose: unknown modules, levels and slots are ignored, not stored.
        vol.Optional("module_access"): vol.Any(None, dict),
        vol.Optional("robot_slots"): vol.Any(None, list),
        vol.Optional("sidebar_lock"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_set_roles(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Map a HA user to a HomeBrain role and set their access (admin only).

    ``module_access`` / ``robot_slots`` / ``sidebar_lock`` replace the user's record when
    present; they are ignored for a ``user_id`` Home Assistant does not know.
    """
    if not (entries := hass.config_entries.async_entries(DOMAIN)):
        connection.send_error(msg["id"], "not_found", "HomeBrain is not configured")
        return
    user_id = msg["user_id"]
    extra = {k: msg[k] for k in ("module_access", "robot_slots", "sidebar_lock") if k in msg}
    if extra and await hass.auth.async_get_user(user_id) is None:
        extra = {}
    entry = entries[0]
    hass.config_entries.async_update_entry(
        entry, options=with_user_access(entry.options, user_id, role=msg["role"], **extra)
    )
    connection.send_result(msg["id"], access_overview(entry.options))
