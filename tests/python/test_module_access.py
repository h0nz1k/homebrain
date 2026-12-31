"""Per-module access (#249): role defaults, per-user overrides, manage/admin classes, robot slots.

Synthetic users only. The WS matrix reuses the schema-valid payloads of ``test_kiosk_panel``.
"""

from unittest.mock import patch

import pytest
from aiohttp import FormData
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry
from test_kiosk_panel import PAYLOADS

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.roles import (
    ACCESS_LEVELS,
    ACCESS_MODULES,
    COMMAND_ACCESS,
    ROLE_BOUND_COMMANDS,
    SIGNED_IN_WS_COMMANDS,
    clean_module_access,
    clean_robot_slots,
    module_levels,
    role_ws_commands,
)

DEDA_MODULES = ("energy", "heating", "weather", "waste", "robots")
RANK = {"none": 0, "read": 1, "write": 2, "full": 3}
NEEDS = {"read": 1, "write": 2, "manage": 3}


# --- reference: the allowlist before per-module access (copied from roles.py at 28c51f7) ---

_OLD_SIGNED_IN = frozenset(
    {
        "homebrain/session/get",
        "homebrain/today/coffee/subscribe",
        "homebrain/today/coffee/invite",
    }
)
_OLD_KIOSK = _OLD_SIGNED_IN | frozenset(
    {
        "homebrain/bindings/get",
        "homebrain/weather/get",
        "homebrain/weather/alerts",
        "homebrain/weather/history",
        "homebrain/energy/pv_forecast",
        "homebrain/energy/pv_watch",
        "homebrain/today/meals",
        "homebrain/family/school",
        "homebrain/people/get",
        "homebrain/people/subscribe",
        "homebrain/cooking/subscribe",
    }
)
_OLD_RECIPES_USER = frozenset(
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
_OLD_RECIPES_DEVICE = frozenset(
    {
        "homebrain/recipes/airfryer",
        "homebrain/recipes/airfryer_control",
        "homebrain/recipes/airfryer_program",
    }
)
_OLD_FRYER_CONTROL = frozenset(
    {
        "homebrain/fryer/start",
        "homebrain/fryer/autocook/start",
        "homebrain/fryer/control",
        "homebrain/fryer/favourites/save",
        "homebrain/fryer/favourites/delete",
    }
)
_OLD_FAMILY = frozenset(
    {
        "homebrain/family/get",
        "homebrain/family/person/history",
        "homebrain/family/timetable",
        "homebrain/family/chore/claim",
        "homebrain/family/shopping/add",
        "homebrain/family/shopping/update",
        "homebrain/family/points/get",
        "homebrain/family/points/history",
    }
)
_OLD_FAMILY_SWAP = frozenset(
    {
        "homebrain/family/swap/options",
        "homebrain/family/swap/request",
        "homebrain/family/swap/cancel",
    }
)
_OLD_FAMILY_PARENT = frozenset(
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
_OLD_ANOMALY = frozenset(
    {
        "homebrain/anomaly/list",
        "homebrain/anomaly/ack",
        "homebrain/anomaly/mute",
        "homebrain/anomaly/unmute",
    }
)


def old_role_ws_commands(role: str) -> frozenset[str]:
    """``roles.role_ws_commands`` as it was before #249 (the regression reference)."""
    if role == "guest":
        return _OLD_SIGNED_IN
    extra = _OLD_RECIPES_DEVICE if role in {"owner", "adult", "kiosk"} else frozenset()
    if role in {"owner", "adult", "kiosk"}:
        extra |= {
            f"homebrain/kitchen/{cmd}"
            for cmd in ("get", "search_radios", "playlists", "play", "transport")
        }
    if role in {"adult", "kiosk"}:
        extra |= {"homebrain/network/summary"}
    if role in {"adult", "child", "kiosk"}:
        extra |= {"homebrain/network/guest_qr"}
    if role in {"owner", "adult", "child"}:
        extra |= _OLD_FAMILY_SWAP
    if role in {"owner", "adult"}:
        extra |= _OLD_FAMILY_PARENT
        extra |= _OLD_FRYER_CONTROL
        extra |= {"homebrain/wine/cooler_command"}
    if role in {"adult", "kiosk"}:
        extra |= {"homebrain/heating/get"}
    if role == "adult":
        extra |= {
            "homebrain/heating/subscribe",
            "homebrain/heating/history",
            "homebrain/heating/seasons",
            "homebrain/heating/changes",
        }
        extra |= _OLD_ANOMALY
    if role in {"adult", "kiosk"}:
        extra |= {"homebrain/anomaly/summary"}
    if role == "adult":
        extra |= {
            "homebrain/energy/compare",
            "homebrain/energy/settings/get",
            "homebrain/energy/invoices/list",
            "homebrain/energy/invoices/compare",
            "homebrain/energy/offers/get",
            "homebrain/energy/offers/compare",
        }
    return (
        _OLD_KIOSK
        | frozenset({"homebrain/waste/history"})
        | _OLD_FAMILY
        | _OLD_RECIPES_USER
        | frozenset({"homebrain/fryer/get"})
        | extra
    )


COFFEE_COMMANDS = {
    f"homebrain/coffee/{command}"
    for command in (
        "list",
        "get",
        "events",
        "lookup",
        "lookup_providers",
        "create",
        "update",
        "add_packages",
        "update_package",
        "open_package",
        "finish_package",
        "undo",
        "delete_package",
        "set_image",
    )
}


# Nákupy (#288, #291, #292, #296): history, prices, usual goods, receipts and warranties
# are adult-only.
SHOPPING_ADULT_COMMANDS = {
    f"homebrain/shopping/{command}"
    for command in (
        "overview",
        "history",
        "product",
        "recipe",
        "match",
        "offers",
        "list/add",
        "list/undo",
        "list/update",
        "list/remove",
        "list/clear_done",
        "list/move",
        "receipts",
        "receipt/get",
        "receipt/read",
        "receipt/save",
        "receipt/remove",
        "warranties",
        "warranty/read",
        "warranty/save",
        "warranty/delete",
        "photo/capability",
    )
}


@pytest.mark.parametrize("role", ["adult", "child", "kiosk", "guest"])
def test_role_defaults_equal_the_old_allowlist(role):
    adult_only = COFFEE_COMMANDS | SHOPPING_ADULT_COMMANDS
    expected = old_role_ws_commands(role) | (adult_only if role == "adult" else set())
    if role in {"adult", "child", "kiosk"}:
        expected |= {"homebrain/energy/appliances"}
    assert role_ws_commands(role) == expected


def test_custom_role_has_nothing_by_default():
    assert role_ws_commands("custom") == SIGNED_IN_WS_COMMANDS | {"homebrain/bindings/get"}
    assert module_levels("custom") == {}


def test_classification_is_complete_and_well_formed():
    assert set(COMMAND_ACCESS) == set(PAYLOADS)
    modules = {module for module, _ in COMMAND_ACCESS.values()}
    assert modules >= ACCESS_MODULES
    assert {level for _, level in COMMAND_ACCESS.values()} == {"read", "write", "manage", "admin"}
    # No role gets module administration or an admin command by default.
    for role in ("adult", "child", "kiosk", "guest", "custom"):
        assert all(COMMAND_ACCESS[c][1] in ("read", "write") for c in role_ws_commands(role)), role
    # Robots are open to nobody without an override.
    assert not any(
        c.startswith("homebrain/robots/")
        for r in ("adult", "child", "kiosk")
        for c in role_ws_commands(r)
    )


@pytest.mark.parametrize("role", ["adult", "child", "kiosk", "custom"])
@pytest.mark.parametrize("level", ACCESS_LEVELS)
def test_override_matrix_every_module_and_command(role, level):
    """Role × module × level × every command, against an independent statement of the rule."""
    default = role_ws_commands(role)
    for module in sorted(ACCESS_MODULES):
        allowed = role_ws_commands(role, {module: level})
        for command, (owner, needs) in COMMAND_ACCESS.items():
            if owner != module:
                expected = command in default  # other modules are untouched
            elif command in SIGNED_IN_WS_COMMANDS:
                expected = True
            elif needs == "admin":
                expected = False
            elif command in ROLE_BOUND_COMMANDS and command not in default:
                expected = False  # Rodina: approving / swaps stay with their roles
            else:
                expected = RANK[level] >= NEEDS[needs]
            assert (command in allowed) == expected, (role, module, level, command)


def test_guest_ignores_overrides_and_owner_has_everything():
    assert role_ws_commands("guest", {"energy": "full"}) == SIGNED_IN_WS_COMMANDS
    assert role_ws_commands("owner") == frozenset(COMMAND_ACCESS)
    assert set(module_levels("owner").values()) == {"full"}


def test_invalid_overrides_are_dropped():
    raw = {
        "u1": {"energy": "full", "wine": "full", "settings": "write", "nonsense": "read"},
        "u2": {"heating": "superuser", "robots": None},
        "u3": "full",
        7: {"energy": "read"},
    }
    assert clean_module_access(raw) == {"u1": {"energy": "full"}}
    assert clean_module_access(None) == {}
    assert clean_robot_slots({"u1": [1, 9, "2", True], "u2": "1", "u3": [3, 1, 1]}) == {
        "u1": [1],
        "u2": [],
        "u3": [1, 3],
    }


# --- end to end over the WS API ------------------------------------------------------------

ROBOT_BINDINGS = {
    "robot1_vacuum": "vacuum.robot_a",
    "robot1_map_image": "image.robot_a_map",
    "robot2_vacuum": "vacuum.robot_b",
    "robot2_map_image": "image.robot_b_map",
}


@pytest.fixture
async def entry(hass: HomeAssistant, hass_admin_user):
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return entry


def _grant(hass, entry, user, role, module_access=None, robot_slots=None, **extra):
    """Make ``user`` a non-admin with ``role`` and the given per-user options."""
    user.groups = []
    keep = {k: v for k, v in entry.options.items() if k in ("bindings", "robots")}
    options = {**keep, "roles": {user.id: role}, **extra}
    if module_access is not None:
        options["module_access"] = {user.id: module_access}
    if robot_slots is not None:
        options["robot_slots"] = {user.id: robot_slots}
    hass.config_entries.async_update_entry(entry, options=options)


async def _send(client, command: str, /, **payload) -> dict:
    await client.send_json_auto_id({"type": command, **payload})
    msg = await client.receive_json()
    while msg["type"] == "event":
        msg = await client.receive_json()
    return msg


async def _code(client, command: str, /, **payload) -> str | None:
    msg = await _send(client, command, **(payload or PAYLOADS[command]))
    return None if msg["success"] else msg["error"]["code"]


@pytest.mark.parametrize(
    ("role", "overrides"),
    [
        *(("custom", dict.fromkeys(DEDA_MODULES, level)) for level in ACCESS_LEVELS),
        ("adult", {"family": "none", "energy": "full", "robots": "read", "recipes": "read"}),
        ("child", {"energy": "read", "family": "write", "heating": "write", "kitchen": "write"}),
        ("kiosk", {"heating": "full", "today": "none", "network": "none", "anomaly": "write"}),
        ("custom", {m: "write" for m in ACCESS_MODULES}),
        ("child", {"coffee": "full"}),
        ("kiosk", {"coffee": "full"}),
    ],
)
async def test_ws_matrix_with_overrides(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user, role, overrides
):
    """Every command answers ``unauthorized`` exactly when the effective access excludes it."""
    _grant(hass, entry, hass_admin_user, role, overrides)
    allowed = role_ws_commands(role, overrides)
    client = await hass_ws_client(hass)
    for command in sorted(PAYLOADS):
        code = await _code(client, command)
        assert (code != "unauthorized") == (command in allowed), (command, code)


MANAGE = {c for c, (_, level) in COMMAND_ACCESS.items() if level == "manage"}
ADMIN = {c for c, (_, level) in COMMAND_ACCESS.items() if level == "admin"}


def test_manage_commands_are_the_documented_ones():
    assert MANAGE == {
        "homebrain/energy/settings/set",
        "homebrain/energy/invoices/save",
        "homebrain/energy/invoices/delete",
        "homebrain/energy/offers/save",
        "homebrain/energy/offers/delete",
        "homebrain/heating/import_history",
        "homebrain/robots/schedules/settings",
    }
    assert {
        "homebrain/bindings/set",
        "homebrain/roles/get",
        "homebrain/roles/set",
        "homebrain/family/settings/get",
        "homebrain/family/settings/set",
    } <= ADMIN


@pytest.mark.parametrize("level", ["write", "full"])
async def test_manage_needs_full_and_admin_stays_admin(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user, level
):
    _grant(hass, entry, hass_admin_user, "custom", dict.fromkeys(ACCESS_MODULES, level))
    client = await hass_ws_client(hass)
    for command in sorted(MANAGE):
        code = await _code(client, command)
        assert (code != "unauthorized") == (level == "full"), command
    for command in sorted(ADMIN):
        assert await _code(client, command) == "unauthorized", command
    # The user cannot widen their own access.
    assert entry.options["module_access"][hass_admin_user.id]["energy"] == level


async def test_admin_is_not_affected_by_overrides(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user
):
    hass.config_entries.async_update_entry(
        entry,
        options={
            "roles": {hass_admin_user.id: "custom"},
            "module_access": {hass_admin_user.id: dict.fromkeys(ACCESS_MODULES, "none")},
            "robot_slots": {hass_admin_user.id: []},
            "sidebar_lock": {hass_admin_user.id: True},
        },
    )
    client = await hass_ws_client(hass)
    session = (await _send(client, "homebrain/session/get"))["result"]
    assert session["role"] == "owner"
    assert session["robot_slots"] is None and session["sidebar_lock"] is False
    assert session["modules"]["energy"] == "full" and session["modules"]["settings"] == "full"
    for command in sorted(MANAGE | {"homebrain/roles/get", "homebrain/robots/get"}):
        assert await _code(client, command) != "unauthorized", command


def _form(data: bytes) -> FormData:
    form = FormData()
    form.add_field("file", data, filename="faktura.pdf", content_type="application/octet-stream")
    return form


@pytest.mark.parametrize(("level", "denied"), [("read", True), ("write", True), ("full", False)])
async def test_invoice_upload_http_follows_full(
    hass: HomeAssistant, entry, hass_client, hass_admin_user, level, denied
):
    _grant(hass, entry, hass_admin_user, "custom", {"energy": level})
    client = await hass_client()
    resp = await client.post("/api/homebrain/energy/invoices", data=_form(b"hello"))
    # ``full`` reaches the parser (415 for a non-PDF); anything lower is refused up front.
    assert resp.status == (403 if denied else 415)
    resp = await client.get("/api/homebrain/energy/invoices/0000000000000000/file")
    assert (resp.status == 403) == denied


@pytest.mark.parametrize(("level", "horizon"), [("read", False), ("write", False), ("full", True)])
async def test_waste_horizon_follows_full(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user, level, horizon
):
    _grant(hass, entry, hass_admin_user, "custom", {"waste": level})
    msg = await _send(await hass_ws_client(hass), "homebrain/waste/history")
    assert msg["success"], msg
    assert (msg["result"]["horizon"] is not None) == horizon


async def test_energy_can_edit_follows_full(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user
):
    _grant(hass, entry, hass_admin_user, "adult")
    client = await hass_ws_client(hass)
    assert (await _send(client, "homebrain/energy/invoices/list"))["result"]["can_edit"] is False
    assert (await _send(client, "homebrain/energy/offers/get"))["result"]["can_edit"] is False
    _grant(hass, entry, hass_admin_user, "adult", {"energy": "full"})
    assert (await _send(client, "homebrain/energy/invoices/list"))["result"]["can_edit"] is True
    assert (await _send(client, "homebrain/energy/offers/get"))["result"]["can_edit"] is True


async def test_session_reports_modules_and_robot_slots(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user
):
    """Děda: five panels with ``full``, one robot; invalid stored values are ignored."""
    _grant(
        hass,
        entry,
        hass_admin_user,
        "custom",
        {**dict.fromkeys(DEDA_MODULES, "full"), "family": "none", "wine": "full", "today": "all"},
        [1, 7],
        sidebar_lock={hass_admin_user.id: True},
    )
    client = await hass_ws_client(hass)
    session = (await _send(client, "homebrain/session/get"))["result"]
    assert session["role"] == "custom" and session["is_admin"] is False
    assert session["modules"] == dict.fromkeys(DEDA_MODULES, "full")
    assert session["visible_modules"] == sorted(DEDA_MODULES)
    assert session["robot_slots"] == [1]
    assert session["sidebar_lock"] is True
    # A default role: levels derived from the role, no restriction.
    _grant(hass, entry, hass_admin_user, "adult", {"energy": "full", "today": "none"})
    session = (await _send(client, "homebrain/session/get"))["result"]
    assert session["modules"]["energy"] == "full"
    assert session["modules"]["weather"] == "read" and session["modules"]["family"] == "write"
    assert "today" not in session["modules"] and "robots" not in session["modules"]
    assert session["robot_slots"] is None


async def test_overrides_of_an_unmapped_user_are_ignored(
    hass: HomeAssistant, entry, hass_ws_client, hass_admin_user
):
    hass_admin_user.groups = []
    hass.config_entries.async_update_entry(
        entry, options={"module_access": {hass_admin_user.id: {"energy": "full"}}}
    )
    client = await hass_ws_client(hass)
    session = (await _send(client, "homebrain/session/get"))["result"]
    assert session["role"] == "guest" and "energy" not in session["modules"]
    assert await _code(client, "homebrain/energy/compare") == "unauthorized"


# --- robots: levels and slots --------------------------------------------------------------


@pytest.fixture
async def robots(hass: HomeAssistant, entry):
    hass.states.async_set("vacuum.robot_a", "docked")
    hass.states.async_set("vacuum.robot_b", "docked")
    hass.config_entries.async_update_entry(entry, options={"bindings": {"robots": ROBOT_BINDINGS}})
    await hass.async_block_till_done()
    return entry


SCHEDULE = {"name": "Úklid", "days": [0], "time": "10:00"}


async def test_robot_slot_filter(
    hass: HomeAssistant, robots, hass_ws_client, hass_client, hass_admin_user
):
    """Děda sees and controls only robot 1; anything aimed at robot 2 is unauthorized."""
    admin = await hass_ws_client(hass)
    for slot in (1, 2):
        msg = await _send(
            admin, "homebrain/robots/presets/save", slot=slot, preset={"name": f"P{slot}"}
        )
        assert msg["success"], msg
        msg = await _send(
            admin, "homebrain/robots/schedules/save", schedule={**SCHEDULE, "slot": slot}
        )
        assert msg["success"], msg
    overview = (await _send(admin, "homebrain/robots/schedules/list"))["result"]
    other = next(s["id"] for s in overview["schedules"] if s["slot"] == 2)
    own = next(s["id"] for s in overview["schedules"] if s["slot"] == 1)
    assert [
        r["slot"] for r in (await _send(admin, "homebrain/robots/get"))["result"]["robots"]
    ] == [1, 2]

    _grant(hass, robots, hass_admin_user, "custom", {"robots": "full"}, [1])
    client = await hass_ws_client(hass)
    result = (await _send(client, "homebrain/robots/get"))["result"]
    assert [r["slot"] for r in result["robots"]] == [1]
    assert set((await _send(client, "homebrain/robots/presets/list"))["result"]["robots"]) == {"1"}
    assert set((await _send(client, "homebrain/robots/history"))["result"]["robots"]) <= {"1"}
    overview = (await _send(client, "homebrain/robots/schedules/list"))["result"]
    assert [s["slot"] for s in overview["schedules"]] == [1]
    assert overview["available_notify_services"] == []
    bindings = (await _send(client, "homebrain/bindings/get"))["result"]["robots"]
    assert bindings and all(key.startswith("robot1_") for key in bindings)

    # Reads and writes on the allowed robot pass the access check.
    assert await _code(client, "homebrain/robots/map", slot=1) != "unauthorized"
    assert await _code(client, "homebrain/robots/defaults/get", slot=1) is None
    assert await _code(client, "homebrain/robots/history/mark", slot=1) is None
    assert await _code(client, "homebrain/robots/schedules/delete", schedule_id=own) is None

    denied = {
        "homebrain/robots/map": {"slot": 2},
        "homebrain/robots/start": {"slot": 2},
        "homebrain/robots/presets/save": {"slot": 2, "preset": {"name": "x"}},
        "homebrain/robots/presets/delete": {"slot": 2, "preset_id": "abcdef012345"},
        "homebrain/robots/defaults/get": {"slot": 2},
        "homebrain/robots/defaults/set": {"slot": 2, "defaults": None},
        "homebrain/robots/history/mark": {"slot": 2},
        "homebrain/robots/two_phase/cancel": {"slot": 2},
        "homebrain/robots/schedules/save": {"schedule": {**SCHEDULE, "slot": 2}},
        # Moving a foreign schedule to the own robot is refused as well.
        "homebrain/robots/schedules/delete": {"schedule_id": other},
        "homebrain/robots/schedules/run_now": {"schedule_id": other},
        # Shared by every robot: not for a slot-restricted user, even with ``full``.
        "homebrain/robots/schedules/pause": {"until": None},
        "homebrain/robots/schedules/settings": {"quiet_start": "21:00"},
    }
    for command, payload in denied.items():
        assert await _code(client, command, **payload) == "unauthorized", command
    msg = await _send(
        client, "homebrain/robots/schedules/save", schedule={**SCHEDULE, "slot": 1, "id": other}
    )
    assert msg["error"]["code"] == "unauthorized"
    stored = await hass.data[DOMAIN]["robot_scheduler"].async_data()
    assert [(s["id"], s["slot"]) for s in stored["schedules"]] == [(other, 2)]

    http = await hass_client()
    assert (await http.get("/api/homebrain/robots/map/2/abc/dark.png")).status == 403
    assert (await http.get("/api/homebrain/robots/map/1/abc/dark.png")).status == 404


async def test_robot_levels(
    hass: HomeAssistant, robots, hass_ws_client, hass_client, hass_admin_user
):
    """``read`` lists, ``write`` controls, shared settings need ``full`` and every robot."""
    _grant(hass, robots, hass_admin_user, "custom", {"robots": "read"})
    client = await hass_ws_client(hass)
    assert len((await _send(client, "homebrain/robots/get"))["result"]["robots"]) == 2
    assert await _code(client, "homebrain/robots/start", slot=1) == "unauthorized"
    assert await _code(client, "homebrain/robots/history/mark", slot=1) == "unauthorized"

    _grant(hass, robots, hass_admin_user, "custom", {"robots": "write"})
    assert await _code(client, "homebrain/robots/history/mark", slot=2) is None
    assert await _code(client, "homebrain/robots/schedules/pause", until=None) is None
    assert (
        await _code(client, "homebrain/robots/schedules/settings", quiet_start="21:00")
        == "unauthorized"
    )

    _grant(hass, robots, hass_admin_user, "custom", {"robots": "full"})
    assert await _code(client, "homebrain/robots/schedules/settings", quiet_start="21:00") is None

    # Without any robot access the map image is refused too.
    _grant(hass, robots, hass_admin_user, "adult")
    http = await hass_client()
    assert (await http.get("/api/homebrain/robots/map/1/abc/dark.png")).status == 403


# --- configuration: roles/set and the options flow ------------------------------------------


async def test_roles_set_round_trip_ignores_invalid_values(
    hass: HomeAssistant, entry, hass_ws_client
):
    deda = await hass.auth.async_create_user("Děda", group_ids=["system-users"])
    client = await hass_ws_client(hass)
    msg = await _send(
        client,
        "homebrain/roles/set",
        user_id=deda.id,
        role="custom",
        module_access={
            **dict.fromkeys(DEDA_MODULES, "full"),
            "today": "none",
            "wine": "full",
            "family": "owner",
            "unknown": "read",
        },
        robot_slots=[1, 1, 8, "2"],
        sidebar_lock=True,
    )
    expected = {
        "roles": {deda.id: "custom"},
        "module_access": {deda.id: {**dict.fromkeys(DEDA_MODULES, "full"), "today": "none"}},
        "robot_slots": {deda.id: [1]},
        "sidebar_lock": {deda.id: True},
    }
    assert msg["result"] == expected
    assert (await _send(client, "homebrain/roles/get"))["result"] == expected
    assert entry.options["module_access"] == expected["module_access"]

    # Changing only the role keeps the access; every robot = no record.
    msg = await _send(client, "homebrain/roles/set", user_id=deda.id, role="adult")
    assert msg["result"]["module_access"] == expected["module_access"]
    msg = await _send(
        client, "homebrain/roles/set", user_id=deda.id, role="adult", robot_slots=[1, 2, 3]
    )
    assert msg["result"]["robot_slots"] == {}

    # Access of a user Home Assistant does not know is not stored.
    msg = await _send(
        client,
        "homebrain/roles/set",
        user_id="ghost",
        role="custom",
        module_access={"energy": "full"},
        sidebar_lock=True,
    )
    assert "ghost" not in msg["result"]["module_access"]
    assert "ghost" not in msg["result"]["sidebar_lock"]

    # Removing the role removes everything stored for the user.
    msg = await _send(client, "homebrain/roles/set", user_id=deda.id, role=None)
    assert deda.id not in msg["result"]["roles"]
    assert msg["result"]["module_access"] == {} and msg["result"]["sidebar_lock"] == {}
    assert "module_access" not in entry.options


async def test_options_flow_module_access_step(hass: HomeAssistant, hass_admin_user):
    deda = await hass.auth.async_create_user("Děda", group_ids=["system-users"])
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={"robots": {"1": {"name": "Přízemí"}}})
    entry.add_to_hass(hass)

    async def open_step(role: str):
        result = await hass.config_entries.options.async_init(entry.entry_id)
        result = await hass.config_entries.options.async_configure(
            result["flow_id"], {"next_step_id": "roles"}
        )
        return await hass.config_entries.options.async_configure(
            result["flow_id"], {"user": deda.id, "role": role}
        )

    result = await open_step("custom")
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "module_access"
    assert result["description_placeholders"] == {"user": "Děda"}
    fields = {str(key): value for key, value in result["data_schema"].schema.items()}
    assert {f"access_{m}" for m in ACCESS_MODULES} | {"robots", "sidebar_lock"} == set(fields)
    assert fields["access_energy"].config["options"] == ["role", "none", "read", "write", "full"]
    assert [o["label"] for o in fields["robots"].config["options"]] == [
        "Přízemí",
        "Robot 2",
        "Robot 3",
    ]
    with patch("custom_components.homebrain.async_setup_entry"):
        result = await hass.config_entries.options.async_configure(
            result["flow_id"],
            {
                **{f"access_{m}": "role" for m in ACCESS_MODULES},
                **{f"access_{m}": "full" for m in DEDA_MODULES},
                "access_today": "none",
                "robots": ["1"],
                "sidebar_lock": True,
            },
        )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert entry.options["roles"] == {deda.id: "custom"}
    assert entry.options["module_access"] == {
        deda.id: {**dict.fromkeys(DEDA_MODULES, "full"), "today": "none"}
    }
    assert entry.options["robot_slots"] == {deda.id: [1]}
    assert entry.options["sidebar_lock"] == {deda.id: True}

    # Reopening shows the stored values; „Podle role“ everywhere + all robots clears them.
    result = await open_step("adult")
    defaults = {str(key): key.default() for key in result["data_schema"].schema}
    assert defaults["access_energy"] == "full" and defaults["access_family"] == "role"
    assert defaults["robots"] == ["1"] and defaults["sidebar_lock"] is True
    with patch("custom_components.homebrain.async_setup_entry"):
        await hass.config_entries.options.async_configure(
            result["flow_id"],
            {
                **{f"access_{m}": "role" for m in ACCESS_MODULES},
                "robots": ["1", "2", "3"],
                "sidebar_lock": False,
            },
        )
    assert entry.options["roles"] == {deda.id: "adult"}
    assert not {"module_access", "robot_slots", "sidebar_lock"} & set(entry.options)
