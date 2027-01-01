"""HomeBrain roles and per-module access (ADR-0002): the server-side allowlist.

Why: every ``homebrain/*`` WS command (and the HTTP views next to them) must be authorised
on the server. One table (``COMMAND_ACCESS``) classifies each command into a module and an
access class; the caller's effective access is the default matrix of their role, overridden
per user and module by ``CONF_MODULE_ACCESS`` (``none`` / ``read`` / ``write`` / ``full``).

Where it ends: this only guards HomeBrain's own API. A non-admin HA user still reads entity
states and calls services through Home Assistant itself (ADR-0002 T1). Fine-grained rules
(a child ticks only its own chores, the kiosk gets a reduced heating payload, robot slots)
stay inside the handlers.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import wraps
from typing import Any, Final

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import Unauthorized

from .const import DOMAIN, MODULE_PANELS
from .robots.config import ROBOT_SLOTS

# ``custom`` („Vlastní“) has an empty default matrix: its access comes from overrides only.
ROLES: Final = ("owner", "adult", "child", "guest", "kiosk", "custom")
# Options key holding the HA ``user_id -> role`` mapping (never stored in Git).
CONF_ROLES: Final = "roles"
# Options: ``{user_id: {module_id: "none" | "read" | "write" | "full"}}`` (per-user overrides).
CONF_MODULE_ACCESS: Final = "module_access"
# Options: ``{user_id: [slot, ...]}``; a user without a record sees every robot.
CONF_ROBOT_SLOTS: Final = "robot_slots"
# Options: ``{user_id: true}`` – the panel hides other HA sidebar items for that user (UX only).
CONF_SIDEBAR_LOCK: Final = "sidebar_lock"

ACCESS_LEVELS: Final = ("none", "read", "write", "full")
_LEVEL_RANK: Final = {level: rank for rank, level in enumerate(ACCESS_LEVELS)}
# Lowest level that unlocks a command class; ``admin`` is never unlocked by an override.
_CLASS_LEVEL: Final = {"read": "read", "write": "write", "manage": "full"}
# Modules an override may target: those with a panel open to non-admins (panel order).
ACCESS_MODULE_ORDER: Final = tuple(
    panel["module"] for panel in MODULE_PANELS.values() if not panel.get("require_admin", True)
)
ACCESS_MODULES: Final = frozenset(ACCESS_MODULE_ORDER)

# Default module visibility matrix (ADR-0002 §3.1); ``R``/``W`` collapse to "visible" here.
MODULE_VISIBILITY: Final[dict[str, frozenset[str]]] = {
    "owner": frozenset(
        {
            "today",
            "weather",
            "energy",
            "waste",
            "health",
            "wine",
            "coffee",
            "family",
            "shopping",
            "receipts",
            "kitchen",
            "robots",
            "recipes",
            "access",
            "network",
            "server",
            "agents",
            "heating",
            "settings",
            "communication",
            "anomaly",
            "about",
        }
    ),
    "adult": frozenset(
        {
            "today",
            "weather",
            "energy",
            "waste",
            "health",
            "wine",
            "coffee",
            "family",
            "shopping",
            "receipts",
            "kitchen",
            "recipes",
            "network",
            "heating",
            "anomaly",
            "about",
        }
    ),
    # Nákupy (#291) is adults only: child, kiosk and guest see no change.
    "child": frozenset({"today", "weather", "waste", "family", "recipes"}),
    # Kiosk: energy as a summary only, family without details, never health/wine/settings.
    "kiosk": frozenset({"today", "weather", "energy", "waste", "family", "recipes", "kitchen"}),
    "guest": frozenset({"about"}),
    "custom": frozenset(),
}


def resolve_role(user: Any, roles: Mapping[str, str] | None) -> str:
    """Effective HomeBrain role of an HA user (ADR-0002 §3 point 2).

    * no user -> ``guest``
    * HA admin -> ``owner`` (an admin can never be lowered, e.g. to ``kiosk``)
    * non-admin with a valid mapping -> mapped role (``owner`` mapping is ignored)
    * anything else -> ``guest`` (default deny)
    """
    if user is None:
        return "guest"
    if getattr(user, "is_admin", False):
        return "owner"
    role = (roles or {}).get(getattr(user, "id", ""))
    if role in ROLES and role != "owner":
        return role
    return "guest"


# Roles a non-admin HA user can be mapped to (``owner`` is reserved for HA admins).
ASSIGNABLE_ROLES: Final = tuple(role for role in ROLES if role != "owner")

_SIGNED_IN: Final = frozenset({"adult", "child", "kiosk", "custom", "guest"})
_ANY: Final = frozenset({"adult", "child", "kiosk", "custom"})
_MAPPED: Final = frozenset({"adult", "child", "kiosk"})
_AK: Final = frozenset({"adult", "kiosk"})
_AC: Final = frozenset({"adult", "child"})
_A: Final = frozenset({"adult"})
_NOBODY: Final = frozenset[str]()


def _rows(
    module: str, level: str, roles: frozenset[str], prefix: str, *names: str
) -> dict[str, tuple[str, str, frozenset[str]]]:
    """Table rows for ``homebrain/<prefix><name>`` sharing module, class and default roles."""
    return {f"homebrain/{prefix}{name}": (module, level, roles) for name in names}


# The one classification table: command -> (module, class, roles that get it by default).
# Classes: ``read`` / ``write`` need that module level, ``manage`` (module administration)
# needs ``full``, ``admin`` is HA-admin only whatever the overrides say. The default roles
# reproduce the allowlist from before per-module access (regression-tested); no role gets a
# ``manage`` command by default. Module ``core`` is not overridable.
_TABLE: Final[dict[str, tuple[str, str, frozenset[str]]]] = {
    # Core: the session for every signed-in user, bindings for every mapped role.
    **_rows("core", "read", _SIGNED_IN, "", "session/get"),
    **_rows("core", "read", _ANY, "", "bindings/get"),
    **_rows("core", "admin", _NOBODY, "", "bindings/set", "roles/get", "roles/set"),
    # Dnes: coffee invitations work for every signed-in user; the rest feeds the dashboard.
    **_rows("today", "read", _SIGNED_IN, "today/", "coffee/subscribe"),
    **_rows("today", "write", _SIGNED_IN, "today/", "coffee/invite"),
    **_rows("today", "read", _MAPPED, "", "today/meals", "people/get", "people/subscribe"),
    **_rows("today", "read", _MAPPED, "", "cooking/subscribe"),
    **_rows("weather", "read", _MAPPED, "weather/", "get", "alerts", "history"),
    # Energie: the PV and laundry feeds serve Dnes for every mapped role.
    **_rows("energy", "read", _MAPPED, "energy/", "pv_forecast", "pv_watch", "appliances"),
    **_rows(
        "energy",
        "read",
        _A,
        "energy/",
        "compare",
        "settings/get",
        "invoices/list",
        "invoices/compare",
        "offers/get",
        "offers/compare",
    ),
    **_rows(
        "energy",
        "manage",
        _NOBODY,
        "energy/",
        "settings/set",
        "invoices/save",
        "invoices/delete",
        "offers/save",
        "offers/delete",
    ),
    # Odpady: the data horizon inside ``history`` is module administration (``full``).
    **_rows("waste", "read", _MAPPED, "waste/", "history"),
    # Topení: the kiosk only gets the reduced ``get`` payload for Dnes signals.
    **_rows("heating", "read", _AK, "heating/", "get"),
    **_rows("heating", "read", _A, "heating/", "subscribe", "history", "seasons", "changes"),
    **_rows("heating", "manage", _NOBODY, "heating/", "import_history"),
    # Roboti: no role gets them by default; per-user robot slots are checked in the handlers.
    **_rows(
        "robots",
        "read",
        _NOBODY,
        "robots/",
        "get",
        "map",
        "history",
        "history/subscribe",
        "presets/list",
        "schedules/list",
        "defaults/get",
    ),
    **_rows(
        "robots",
        "write",
        _NOBODY,
        "robots/",
        "start",
        "presets/save",
        "presets/delete",
        "schedules/save",
        "schedules/delete",
        "schedules/pause",
        "schedules/run_now",
        "defaults/set",
        "history/mark",
        "two_phase/cancel",
    ),
    # Quiet hours and the notify service apply to every robot.
    **_rows("robots", "manage", _NOBODY, "robots/", "schedules/settings"),
    # Rodina: a child ticks only its own chores (handler); approving is for adults.
    **_rows(
        "family",
        "read",
        _MAPPED,
        "family/",
        "get",
        "school",
        "timetable",
        "person/history",
        "points/get",
        "points/history",
    ),
    **_rows(
        "family", "write", _MAPPED, "family/", "chore/claim", "shopping/add", "shopping/update"
    ),
    **_rows("family", "read", _AC, "family/", "swap/options"),
    **_rows("family", "write", _AC, "family/", "swap/request", "swap/cancel"),
    **_rows(
        "family",
        "write",
        _A,
        "family/",
        "chore/approve",
        "chore/create",
        "chore/skip_today",
        "chore/delete",
        "swap/decide",
        "swap/reassign",
        "swap/dismiss",
    ),
    **_rows("family", "admin", _NOBODY, "family/", "settings/get", "settings/set"),
    # Nákupy (#288): receipts are private, owner + adult only; import and delete for HA admin.
    **_rows("family", "read", _A, "shopping/", "overview", "history", "product", "recipe"),
    **_rows("family", "write", _A, "shopping/", "match"),
    **_rows("family", "admin", _NOBODY, "shopping/", "import", "receipt/delete"),
    # Nákupy page (#291): adults only, like the purchase reads. Child and kiosk keep only
    # ``family/shopping/add`` in Rodina; overrides cannot open these to them (role-bound).
    **_rows("shopping", "read", _A, "shopping/", "offers"),
    **_rows(
        "shopping",
        "write",
        _A,
        "shopping/",
        "list/add",
        "list/undo",
        "list/update",
        "list/remove",
        "list/clear_done",
        "list/move",
    ),
    # Účtenky (#296): same owner + adult rows as the receipt commands, classified on the
    # receipts panel so an adult override can hide Účtenky without hiding Nákupy.
    **_rows(
        "receipts",
        "read",
        _A,
        "shopping/",
        "receipts",
        "receipt/get",
        "warranties",
        "photo/capability",
    ),
    **_rows(
        "receipts",
        "write",
        _A,
        "shopping/",
        "receipt/read",
        "receipt/save",
        "receipt/remove",
        "warranty/read",
        "warranty/save",
        "warranty/delete",
    ),
    # Recepty: read + cook; recipe edits, URL import and settings stay admin-only.
    **_rows(
        "recipes", "read", _MAPPED, "recipes/", "list", "get", "tags", "config", "timers/subscribe"
    ),
    **_rows(
        "recipes",
        "write",
        _MAPPED,
        "recipes/",
        "set_favourite",
        "set_rating",
        "cooked",
        "music",
        "timers/start",
        "timers/update",
        "timers/cancel",
    ),
    # Device control (airfryer) is not for children.
    **_rows(
        "recipes", "write", _AK, "recipes/", "airfryer", "airfryer_control", "airfryer_program"
    ),
    **_rows(
        "recipes",
        "admin",
        _NOBODY,
        "recipes/",
        "create",
        "update",
        "delete",
        "import_url",
        "settings_get",
        "settings_set",
    ),
    # Fritéza: every mapped role watches; only adults start, stop and edit quick presets.
    **_rows("recipes", "read", _MAPPED, "fryer/", "get"),
    **_rows(
        "recipes",
        "write",
        _A,
        "fryer/",
        "start",
        "autocook/start",
        "control",
        "favourites/save",
        "favourites/delete",
    ),
    **_rows("kitchen", "read", _AK, "kitchen/", "get", "search_radios", "playlists"),
    **_rows("kitchen", "write", _AK, "kitchen/", "play", "transport"),
    **_rows("kitchen", "admin", _NOBODY, "kitchen/", "save"),
    # Síť: summary without the device list; the guest Wi-Fi QR for every mapped role.
    **_rows("network", "read", _AK, "network/", "summary"),
    **_rows("network", "read", _MAPPED, "network/", "guest_qr"),
    **_rows(
        "network",
        "admin",
        _NOBODY,
        "network/",
        "get",
        "topology",
        "settings/get",
        "settings/set",
        "gateway_history",
    ),
    # Hlídání domu: adults read and acknowledge; the kiosk gets the Dnes summary.
    **_rows("anomaly", "read", _A, "anomaly/", "list"),
    **_rows("anomaly", "read", _AK, "anomaly/", "summary"),
    **_rows("anomaly", "write", _A, "anomaly/", "ack", "mute", "unmute"),
    **_rows("anomaly", "admin", _NOBODY, "anomaly/", "exclude", "include"),
    **_rows("coffee", "read", _A, "coffee/", "list", "get", "events", "lookup", "lookup_providers"),
    **_rows(
        "coffee",
        "write",
        _A,
        "coffee/",
        "create",
        "update",
        "add_packages",
        "update_package",
        "open_package",
        "finish_package",
        "undo",
        "delete_package",
        "set_image",
    ),
    # Vinotéka: admin panel; the cooler is a physical command for adults too.
    **_rows("wine", "write", _A, "wine/", "cooler_command"),
    **_rows(
        "wine",
        "admin",
        _NOBODY,
        "wine/",
        "list",
        "search",
        "get",
        "events",
        "create",
        "update",
        "consume",
        "correct",
        "import",
        "enrich",
        "enrich_batch",
        "enrich_status",
        "renormalize",
        "lookup_providers",
        "lookup",
        "set_image",
        "import_vivino",
        "voice_consume",
        "voice_pending",
        "voice_resolve",
    ),
    **_rows(
        "access",
        "admin",
        _NOBODY,
        "access/",
        "state",
        "subscribe",
        "command",
        "label",
        "person",
        "settings",
        "history",
    ),
    **_rows("server", "admin", _NOBODY, "server/", "get", "history"),
    **_rows("agents", "admin", _NOBODY, "agents/", "get"),
    **_rows("communication", "admin", _NOBODY, "communication/", "recent"),
}

# Role rules that stay inside handlers: approving chores (Rodina) and the wine cooler.
FAMILY_APPROVE_ROLES: Final = _A
WINE_COOLER_ROLES: Final = frozenset({"owner", "adult"})

COMMAND_ACCESS: Final[dict[str, tuple[str, str]]] = {
    command: (module, level) for command, (module, level, _roles) in _TABLE.items()
}
# Commands every signed-in HA user may call, even without a HomeBrain role.
SIGNED_IN_WS_COMMANDS: Final = frozenset(
    command for command, row in _TABLE.items() if "guest" in row[2]
)
# Rodina keeps its role rules inside the handlers (approving is for adults, swaps for family
# members): an override can take these commands away, never grant them to another role.
ROLE_BOUND_COMMANDS: Final = frozenset(
    command
    for command, (module, _level, roles) in _TABLE.items()
    if module == "coffee" or (module in ("family", "shopping") and roles not in (_MAPPED, _NOBODY))
)


def clean_module_access(raw: Any) -> dict[str, dict[str, str]]:
    """Valid overrides only: unknown modules and levels are dropped (default deny)."""
    result: dict[str, dict[str, str]] = {}
    for user_id, modules in raw.items() if isinstance(raw, Mapping) else ():
        if not isinstance(user_id, str) or not isinstance(modules, Mapping):
            continue
        valid = {
            module: level
            for module, level in modules.items()
            if module in ACCESS_MODULES and level in ACCESS_LEVELS
        }
        if valid:
            result[user_id] = valid
    return result


def clean_robot_slots(raw: Any) -> dict[str, list[int]]:
    """Valid slot restrictions only; a malformed record restricts to no robot at all."""
    result: dict[str, list[int]] = {}
    for user_id, slots in raw.items() if isinstance(raw, Mapping) else ():
        if not isinstance(user_id, str):
            continue
        items = slots if isinstance(slots, (list, tuple)) else ()
        result[user_id] = sorted({s for s in items if type(s) is int and s in ROBOT_SLOTS})
    return result


_KEEP: Final = object()


def with_user_access(
    options: Mapping[str, Any],
    user_id: str,
    *,
    role: Any = _KEEP,
    module_access: Any = _KEEP,
    robot_slots: Any = _KEEP,
    sidebar_lock: Any = _KEEP,
) -> dict[str, Any]:
    """New entry options with one user's role and access settings replaced.

    Omitted arguments keep the stored value. ``role=None`` removes the user completely;
    ``module_access`` / ``robot_slots`` of ``None`` (or all slots) remove that record.
    Invalid modules, levels and slots are dropped, never stored.
    """
    result = dict(options)
    roles = {
        uid: value
        for uid, value in (options.get(CONF_ROLES) or {}).items()
        if value in ASSIGNABLE_ROLES
    }
    access = clean_module_access(options.get(CONF_MODULE_ACCESS))
    slots = clean_robot_slots(options.get(CONF_ROBOT_SLOTS))
    raw_lock = options.get(CONF_SIDEBAR_LOCK)
    lock = {
        uid: True
        for uid, value in (raw_lock.items() if isinstance(raw_lock, Mapping) else ())
        if value is True
    }
    if role is None:
        roles.pop(user_id, None)
        module_access, robot_slots, sidebar_lock = None, None, False
    elif role is not _KEEP and role in ASSIGNABLE_ROLES:
        roles[user_id] = role
    if module_access is not _KEEP:
        access.pop(user_id, None)
        access.update(clean_module_access({user_id: module_access or {}}))
    if robot_slots is not _KEEP:
        slots.pop(user_id, None)
        if robot_slots is not None:
            cleaned = clean_robot_slots({user_id: robot_slots})[user_id]
            if cleaned != list(ROBOT_SLOTS):
                slots[user_id] = cleaned
    if sidebar_lock is not _KEEP:
        lock.pop(user_id, None)
        if sidebar_lock is True:
            lock[user_id] = True
    result[CONF_ROLES] = roles
    for key, value in (
        (CONF_MODULE_ACCESS, access),
        (CONF_ROBOT_SLOTS, slots),
        (CONF_SIDEBAR_LOCK, lock),
    ):
        if value:
            result[key] = value
        else:
            result.pop(key, None)
    return result


def access_overview(options: Mapping[str, Any]) -> dict[str, Any]:
    """The stored (validated) role and access settings of every user, for the admin."""
    cleaned = with_user_access(options, "")
    return {
        "roles": cleaned[CONF_ROLES],
        "module_access": cleaned.get(CONF_MODULE_ACCESS, {}),
        "robot_slots": cleaned.get(CONF_ROBOT_SLOTS, {}),
        "sidebar_lock": cleaned.get(CONF_SIDEBAR_LOCK, {}),
    }


def command_allowed(role: str, overrides: Mapping[str, str] | None, command: str) -> bool:
    """Whether ``role`` with per-module ``overrides`` may call ``command`` (unknown -> no)."""
    if (row := _TABLE.get(command)) is None:
        return False
    module, level, default_roles = row
    if role == "owner":
        return True
    if level == "admin":
        return False
    if command in SIGNED_IN_WS_COMMANDS:
        return True
    if role == "guest" or role not in ROLES:
        return False
    override = (overrides or {}).get(module) if module in ACCESS_MODULES else None
    if override is None:
        return role in default_roles
    if command in ROLE_BOUND_COMMANDS and role not in default_roles:
        return False
    return _LEVEL_RANK[override] >= _LEVEL_RANK[_CLASS_LEVEL[level]]


def role_ws_commands(role: str, overrides: Mapping[str, str] | None = None) -> frozenset[str]:
    """Every ``homebrain/*`` WS command ``role`` may call with the given module overrides."""
    return frozenset(c for c in _TABLE if command_allowed(role, overrides, c))


def module_levels(role: str, overrides: Mapping[str, str] | None = None) -> dict[str, str]:
    """Visible modules with their level (``read`` / ``write`` / ``full``) for the panel.

    Without an override the level is derived from the role's default commands; an HA admin
    has ``full`` everywhere. ``none`` hides the module.
    """
    if role == "owner":
        return dict.fromkeys(MODULE_VISIBILITY["owner"], "full")
    levels: dict[str, str] = {}
    for module in MODULE_VISIBILITY.get(role, MODULE_VISIBILITY["guest"]):
        writes = any(
            row[0] == module and row[1] == "write" and role in row[2] for row in _TABLE.values()
        )
        levels[module] = "write" if writes else "read"
    if role != "guest":
        for module, level in (overrides or {}).items():
            if module not in ACCESS_MODULES or level not in ACCESS_LEVELS:
                continue
            if module == "coffee" and role != "adult":
                continue
            if level == "none":
                levels.pop(module, None)
            else:
                levels[module] = level
    return levels


def visible_modules(role: str, overrides: Mapping[str, str] | None = None) -> list[str]:
    """Sorted module ids visible to ``role`` (unknown role -> guest)."""
    return sorted(module_levels(role, overrides))


@dataclass(frozen=True, slots=True)
class Access:
    """Effective HomeBrain access of one HA user, resolved from the entry options."""

    role: str
    overrides: Mapping[str, str]
    # ``None`` = every robot; otherwise the allowed slots (may be empty).
    robot_slots: tuple[int, ...] | None
    sidebar_lock: bool

    def allows(self, command: str) -> bool:
        """Whether the user may call the WS command (allowlist, unknown -> no)."""
        return command_allowed(self.role, self.overrides, command)

    def modules(self) -> dict[str, str]:
        """Visible modules with their level, as sent to the panel."""
        return module_levels(self.role, self.overrides)

    def can_manage(self, module: str) -> bool:
        """Module administration: HA admins and users with ``full`` on the module."""
        return self.role == "owner" or self.overrides.get(module) == "full"

    def overridden(self, module: str) -> bool:
        """Whether the admin set this module's level for the user explicitly."""
        return self.role != "owner" and module in self.overrides

    def slot_allowed(self, slot: int) -> bool:
        """Whether the user may see and control the robot in ``slot``."""
        return self.robot_slots is None or slot in self.robot_slots


def _entry_options(hass: HomeAssistant) -> Mapping[str, Any]:
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0].options if entries else {}


def user_access(hass: HomeAssistant, user: Any) -> Access:
    """Resolve role, overrides, robot slots and the sidebar lock of ``user``.

    HA admins are always ``owner`` without restrictions; unmapped users are ``guest`` and
    their overrides are ignored (default deny).
    """
    options = _entry_options(hass)
    role = resolve_role(user, entry_roles(hass))
    if role in ("owner", "guest"):
        return Access(role, {}, None, False)
    user_id = getattr(user, "id", "")
    slots = clean_robot_slots(options.get(CONF_ROBOT_SLOTS)).get(user_id)
    lock = options.get(CONF_SIDEBAR_LOCK)
    return Access(
        role,
        clean_module_access(options.get(CONF_MODULE_ACCESS)).get(user_id, {}),
        None if slots is None else tuple(slots),
        isinstance(lock, Mapping) and lock.get(user_id) is True,
    )


def user_allowed(hass: HomeAssistant, user: Any, command: str) -> bool:
    """Whether ``user`` may call ``command``; HTTP views use the command they belong to."""
    return user is not None and user_access(hass, user).allows(command)


def entry_roles(hass: HomeAssistant) -> dict[str, str]:
    """The ``user_id -> role`` mapping stored in the config entry options."""
    entries = hass.config_entries.async_entries(DOMAIN)
    roles = entries[0].options.get(CONF_ROLES) if entries else None
    return dict(roles) if isinstance(roles, Mapping) else {}


def require_access(func: Callable[..., Any]) -> Callable[..., Any]:
    """Reject callers whose effective access does not include this WS command.

    The command comes from ``msg["type"]``, so the decorator needs no arguments. Every
    registered command is also gated centrally (``access_gated``); this keeps handlers safe
    when they are called without the registrar.
    """

    @wraps(func)
    def with_access(
        hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
    ) -> Any:
        if not user_allowed(hass, connection.user, msg["type"]):
            raise Unauthorized
        return func(hass, connection, msg)

    return with_access


# Older name: admins and every role whose access includes the command.
require_dnes_access = require_access


def access_gated(handler: Any) -> Any:
    """Wrap a WS handler with the allowlist check (the single enforcement point).

    ``functools.wraps`` keeps ``_ws_schema``/``_ws_command``, so HA registers the wrapper
    under the original command. A command missing from ``COMMAND_ACCESS`` is admin-only.
    """

    @callback
    @wraps(handler)
    def _gated(
        hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
    ) -> None:
        if not user_allowed(hass, connection.user, msg["type"]):
            connection.send_error(msg["id"], "unauthorized", "Unauthorized")
            return
        handler(hass, connection, msg)

    return _gated
