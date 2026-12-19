"""HomeBrain roles (ADR-0002): server-side role resolution and module visibility."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from functools import wraps
from typing import Any, Final

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import Unauthorized

from .const import DOMAIN

ROLES: Final = ("owner", "adult", "child", "guest", "kiosk")
# Options key holding the HA ``user_id -> role`` mapping (never stored in Git).
CONF_ROLES: Final = "roles"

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
            "family",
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
            "family",
            "kitchen",
            "robots",
            "recipes",
            "network",
            "heating",
            "anomaly",
            "about",
        }
    ),
    "child": frozenset({"today", "weather", "waste", "family", "recipes"}),
    # Kiosk: energy as a summary only, family without details, never health/wine/settings.
    "kiosk": frozenset({"today", "weather", "energy", "waste", "family", "recipes", "kitchen"}),
    "guest": frozenset({"about"}),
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


def visible_modules(role: str) -> list[str]:
    """Sorted module ids visible to ``role`` (unknown role -> guest)."""
    return sorted(MODULE_VISIBILITY.get(role, MODULE_VISIBILITY["guest"]))


# Roles a non-admin HA user can be mapped to (``owner`` is reserved for HA admins).
ASSIGNABLE_ROLES: Final = tuple(role for role in ROLES if role != "owner")

# Commands available to every signed-in HA user, even without a HomeBrain role.
SIGNED_IN_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/session/get",
        "homebrain/today/coffee/subscribe",
        "homebrain/today/coffee/invite",
    }
)

# Read commands needed by Dnes on the kiosk, available to mapped roles.
KIOSK_WS_COMMANDS: Final = SIGNED_IN_WS_COMMANDS | frozenset(
    {
        "homebrain/bindings/get",
        "homebrain/weather/get",
        "homebrain/weather/alerts",
        # Počasí „Včera a dnes“ + Historie (own station statistics, read-only).
        "homebrain/weather/history",
        # Dnes „energy.advice“ feed (PV forecast fallback for the advice cards).
        "homebrain/energy/pv_forecast",
        # Hlídání výroby FVE (read-only panel + Dnes signals). Every mapped role.
        "homebrain/energy/pv_watch",
        # Dnes „Co se dnes vaří“ (Mealie meal plan; names only).
        "homebrain/today/meals",
        "homebrain/family/school",
        # Kdo je doma (home/away/unknown + display name only, never zones or GPS).
        "homebrain/people/get",
        "homebrain/people/subscribe",
        # Maso v troubě (MEATER probes: temperatures, state, times; read only).
        "homebrain/cooking/subscribe",
    }
)


# Recepty for mapped non-admins (the kitchen tablet, family): read + cook. Recipe edits,
# URL import and settings stay admin-only.
RECIPES_USER_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/recipes/list",
        "homebrain/recipes/get",
        "homebrain/recipes/tags",
        "homebrain/recipes/config",
        "homebrain/recipes/set_favourite",
        "homebrain/recipes/set_rating",
        "homebrain/recipes/cooked",
        "homebrain/recipes/music",
        "homebrain/recipes/timers/subscribe",
        "homebrain/recipes/timers/start",
        "homebrain/recipes/timers/update",
        "homebrain/recipes/timers/cancel",
    }
)
# Device control (airfryer) is not for children.
RECIPES_DEVICE_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/recipes/airfryer",
        "homebrain/recipes/airfryer_control",
        "homebrain/recipes/airfryer_program",
    }
)
RECIPES_DEVICE_ROLES: Final = frozenset({"owner", "adult", "kiosk"})
# Fritéza (manual start independent of recipes): every mapped role sees the status; only
# adults start, pause, stop and edit the quick presets (kitchen kiosk and children watch).
FRYER_VIEW_WS_COMMANDS: Final = frozenset({"homebrain/fryer/get"})
FRYER_CONTROL_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/fryer/start",
        "homebrain/fryer/autocook/start",
        "homebrain/fryer/control",
        "homebrain/fryer/favourites/save",
        "homebrain/fryer/favourites/delete",
    }
)
FRYER_CONTROL_ROLES: Final = frozenset({"owner", "adult"})
# Chladnička na víno (light, zone target, zone preset): a physical command like the fryer –
# HA admins and adults; never the kiosk, children or unmapped (guest) users.
WINE_COOLER_WS_COMMANDS: Final = frozenset({"homebrain/wine/cooler_command"})
WINE_COOLER_ROLES: Final = frozenset({"owner", "adult"})


# Síť: adults and the kitchen kiosk get the summary (status + headline, no device list); the
# guest Wi-Fi QR is for every mapped role. Device list, settings and the password stay admin-only.
NETWORK_SUMMARY_ROLES: Final = frozenset({"adult", "kiosk"})
NETWORK_QR_ROLES: Final = frozenset({"adult", "child", "kiosk"})


# Odpady: the collection history for every mapped role (the data horizon stays admin-only,
# stripped in the handler).
WASTE_WS_COMMANDS: Final = frozenset({"homebrain/waste/history"})


# Rodina: every mapped role reads the family overview, ticks off chores (a child only its own,
# checked in the handler) and edits the shopping list; approving chores is for adults.
FAMILY_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/family/get",
        "homebrain/family/person/history",
        # Školní rozvrh: own children only; the kiosk gets an empty snapshot (#173).
        "homebrain/family/timetable",
        "homebrain/family/chore/claim",
        "homebrain/family/shopping/add",
        "homebrain/family/shopping/update",
        "homebrain/family/points/get",
        "homebrain/family/points/history",
    }
)
FAMILY_SWAP_COMMANDS: Final = frozenset(
    {
        "homebrain/family/swap/options",
        "homebrain/family/swap/request",
        "homebrain/family/swap/cancel",
    }
)
FAMILY_PARENT_COMMANDS: Final = frozenset(
    {
        "homebrain/family/chore/approve",
        "homebrain/family/chore/create",
        "homebrain/family/chore/skip_today",
        "homebrain/family/chore/delete",
        "homebrain/family/swap/decide",
        "homebrain/family/swap/reassign",
        "homebrain/family/swap/dismiss",
    }
)
FAMILY_APPROVE_ROLES: Final = frozenset({"adult"})
# Topení: adults read everything (get/subscribe/history/seasons); the kiosk tablet only gets
# the reduced ``get`` payload for Dnes signals. ``import_history`` stays admin-only.
HEATING_GET_ROLES: Final = frozenset({"adult", "kiosk"})
HEATING_DETAIL_ROLES: Final = frozenset({"adult"})
# Hlídání domu: adults read and acknowledge reports (local HomeBrain state only); the kiosk
# tablet gets the Dnes summary without entity or device ids. Children see nothing.
ANOMALY_ROLES: Final = frozenset({"adult"})
ANOMALY_SUMMARY_ROLES: Final = frozenset({"adult", "kiosk"})
ANOMALY_WS_COMMANDS: Final = frozenset(
    {
        "homebrain/anomaly/list",
        "homebrain/anomaly/ack",
        "homebrain/anomaly/mute",
        "homebrain/anomaly/unmute",
    }
)
# Energie details (period comparison): HA admins and adults; the kiosk keeps the summary only.
ENERGY_DETAIL_ROLES: Final = frozenset({"adult"})


def role_ws_commands(role: str) -> frozenset[str]:
    """Every ``homebrain/*`` WS command a mapped non-admin role may call."""
    if role == "guest":
        return SIGNED_IN_WS_COMMANDS
    extra = RECIPES_DEVICE_WS_COMMANDS if role in RECIPES_DEVICE_ROLES else frozenset()
    if role in {"owner", "adult", "kiosk"}:
        extra |= {
            f"homebrain/kitchen/{cmd}"
            for cmd in ("get", "search_radios", "playlists", "play", "transport")
        }
    if role in NETWORK_SUMMARY_ROLES:
        extra |= {"homebrain/network/summary"}
    if role in NETWORK_QR_ROLES:
        extra |= {"homebrain/network/guest_qr"}
    if role in {"owner", "adult", "child"}:
        extra |= FAMILY_SWAP_COMMANDS
    if role == "owner":
        extra |= FAMILY_PARENT_COMMANDS
    elif role in FAMILY_APPROVE_ROLES:
        extra |= FAMILY_PARENT_COMMANDS
    if role in FRYER_CONTROL_ROLES:
        extra |= FRYER_CONTROL_WS_COMMANDS
    if role in WINE_COOLER_ROLES:
        extra |= WINE_COOLER_WS_COMMANDS
    if role in HEATING_GET_ROLES:
        extra |= {"homebrain/heating/get"}
    if role in HEATING_DETAIL_ROLES:
        extra |= {
            "homebrain/heating/subscribe",
            "homebrain/heating/history",
            "homebrain/heating/seasons",
            "homebrain/heating/changes",
        }
    if role in ANOMALY_ROLES:
        extra |= ANOMALY_WS_COMMANDS
    if role in ANOMALY_SUMMARY_ROLES:
        extra |= {"homebrain/anomaly/summary"}
    if role in ENERGY_DETAIL_ROLES:
        extra |= {
            "homebrain/energy/compare",
            "homebrain/energy/settings/get",
            "homebrain/energy/invoices/list",
            "homebrain/energy/invoices/compare",
            "homebrain/energy/offers/get",
            "homebrain/energy/offers/compare",
        }
    return (
        KIOSK_WS_COMMANDS
        | WASTE_WS_COMMANDS
        | FAMILY_WS_COMMANDS
        | RECIPES_USER_WS_COMMANDS
        | FRYER_VIEW_WS_COMMANDS
        | extra
    )


def entry_roles(hass: HomeAssistant) -> dict[str, str]:
    """The ``user_id -> role`` mapping stored in the config entry options."""
    entries = hass.config_entries.async_entries(DOMAIN)
    roles = entries[0].options.get(CONF_ROLES) if entries else None
    return dict(roles) if isinstance(roles, Mapping) else {}


def require_dnes_access(func: Callable[..., Any]) -> Callable[..., Any]:
    """Allow HA admins and non-admins mapped to a HomeBrain role (kiosk/adult/child).

    Unmapped non-admin users resolve to ``guest`` and are rejected (default deny).
    """

    @wraps(func)
    def with_role(
        hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
    ) -> Any:
        if resolve_role(connection.user, entry_roles(hass)) == "guest":
            raise Unauthorized
        return func(hass, connection, msg)

    return with_role
