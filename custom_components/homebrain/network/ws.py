"""WebSocket API of the Síť module (``homebrain/network/*``).

* ``get`` / ``topology`` / ``settings/*`` – admin only (devices, LAN map, guest password);
* ``summary`` – adults and the kitchen kiosk: status + headline, never a device list;
* ``guest_qr`` – every mapped role: SSID + QR payload (the password only travels inside it).
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, datetime
from functools import wraps
from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import Unauthorized

from ..const import DOMAIN
from ..roles import NETWORK_QR_ROLES, NETWORK_SUMMARY_ROLES, entry_roles, resolve_role
from . import rules
from .discovery import FlapTracker, build_snapshot
from .enrich import enrich_snapshot
from .gateway import build_gateway, latency_high_since
from .outages import async_fetch_outages
from .topology import build_topology
from .unifi_poller import UnifiPoller
from .unifi_source import UnifiSource

CONF_NETWORK: Final = "network"
FLAPS_KEY: Final = "network_flaps"
UNIFI_KEY: Final = "network_unifi"
CONF_UNIFI: Final = "network_unifi"
SECURITY: Final = ("WPA", "WEP", "nopass")
GW_OUTAGES_KEY: Final = "network_gateway_outages"
GW_OUTAGES_TTL: Final = 300  # 5 minutes
GW_MONTH_KEY: Final = "network_gateway_month"
GW_MONTH_TTL: Final = 300  # 5 minutes
GW_LATENCY_KEY: Final = "network_gateway_latency_since"
GW_LATENCY_TTL: Final = 300  # 5 minutes

# Counter entities that report in bits (not bytes) → divide by 8 to get bytes.
_BIT_UNITS: Final = frozenset({"bit", "kbit", "Mbit", "Gbit", "Tbit"})


def _entry(hass: HomeAssistant):
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def network_options(hass: HomeAssistant) -> dict[str, Any]:
    entry = _entry(hass)
    raw = entry.options.get(CONF_NETWORK) if entry else None
    return dict(raw) if isinstance(raw, dict) else {}


def _escape(value: str) -> str:
    for ch in ("\\", ";", ",", ":", '"'):
        value = value.replace(ch, "\\" + ch)
    return value


def wifi_qr_payload(ssid: str, password: str | None, security: str = "WPA") -> str:
    """Standard ``WIFI:`` QR payload understood by Android and iOS cameras."""
    if security == "nopass" or not password:
        return f"WIFI:T:nopass;S:{_escape(ssid)};;"
    return f"WIFI:T:{security};S:{_escape(ssid)};P:{_escape(password)};;"


def _require(roles: frozenset[str]) -> Callable:
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrapper(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> Any:
            role = resolve_role(connection.user, entry_roles(hass))
            if role != "owner" and role not in roles:
                raise Unauthorized
            return func(hass, connection, msg)

        return wrapper

    return decorator


def _snapshot(hass: HomeAssistant, now: float) -> dict[str, Any]:
    """Collect live inputs for the rules; the admin handler adds recorder data separately."""
    macs: dict[str, dict[str, str]] = {}
    snap = build_snapshot(
        hass, network_options(hass), hass.data.get(DOMAIN, {}).get(FLAPS_KEY), now, macs
    )
    gw = build_gateway(hass, network_options(hass).get("gateway") or {}, now)
    if gw.get("configured"):
        snap["gateway"] = gw
    poller: UnifiPoller | None = hass.data.get(DOMAIN, {}).get(UNIFI_KEY)
    if poller is not None:
        if (data := poller.current(now)) is not None:
            enrich_snapshot(snap, data, macs, poller.downs)
        snap["unifi"] = {**poller.status(), "source": poller.source.kind}
    else:
        snap["unifi"] = {"configured": False}
    return snap


def _unifi_public(hass: HomeAssistant) -> dict[str, Any]:
    """Admin settings: state, account source and username – never the URL or password."""
    poller: UnifiPoller | None = hass.data.get(DOMAIN, {}).get(UNIFI_KEY)
    if poller is None:
        return {"configured": False}
    status = poller.status()
    return {
        "configured": True,
        "status": status["status"],
        "readonly": status["readonly"],
        "source": poller.source.kind,
        "account": poller.source.account(hass),
    }


@websocket_api.websocket_command({vol.Required("type"): "homebrain/network/get"})
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_network_get(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Full network snapshot for the admin view.

    Extends the synchronous snapshot with outage statistics (scope B) fetched from the
    recorder history of internet_reachable (or reachable as fallback).  Results are
    cached for 5 min in hass.data to avoid heavy recorder queries on every 10-s poll.
    While the router latency is over its limit, ``router_latency_high_since`` (ISO) names
    the onset of that run from the 5-minute latency history.
    """
    now = time.time()
    snap = _snapshot(hass, now)

    # Scope B: outage statistics from recorder history (internet_reachable or reachable)
    gw_opts = network_options(hass).get("gateway") or {}
    entity_id = gw_opts.get("internet_reachable") or gw_opts.get("reachable")
    if entity_id and snap.get("gateway", {}).get("configured"):
        cache = hass.data.get(DOMAIN, {}).get(GW_OUTAGES_KEY)
        if cache and now - cache["ts"] < GW_OUTAGES_TTL:
            outages = cache["data"]
        else:
            outages = await async_fetch_outages(hass, entity_id, now)
            hass.data.setdefault(DOMAIN, {})[GW_OUTAGES_KEY] = {"ts": now, "data": outages}
        snap["gateway"]["outages"] = outages

    # Scope D: monthly WAN data volume (wan_in_total / wan_out_total) – 5-min cache
    if (snap.get("gateway") or {}).get("configured"):
        month_cache = hass.data.get(DOMAIN, {}).get(GW_MONTH_KEY)
        if month_cache and now - month_cache["ts"] < GW_MONTH_TTL:
            month_stats: dict[str, Any] | None = month_cache["data"]
        else:
            month_stats = await _async_month_stats(hass, gw_opts)
            hass.data.setdefault(DOMAIN, {})[GW_MONTH_KEY] = {"ts": now, "data": month_stats}
        if month_stats:
            snap["gateway"].update(month_stats)

    if since := await _async_router_latency_high_since(hass, gw_opts, snap.get("gateway"), now):
        snap["gateway"]["router_latency_high_since"] = since

    problems = rules.evaluate(snap, now)
    connection.send_result(
        msg["id"], {**snap, "problems": problems, "summary": rules.summary(snap, problems)}
    )


@websocket_api.websocket_command({vol.Required("type"): "homebrain/network/topology"})
@websocket_api.require_admin
@callback
def websocket_network_topology(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    """Topology graph for the „Mapa“ tab – admin only (device names, structure of the LAN)."""
    now = time.time()
    snap = _snapshot(hass, now)
    problems = rules.evaluate(snap, now)
    connection.send_result(msg["id"], build_topology(snap, problems, network_options(hass)))


@websocket_api.websocket_command({vol.Required("type"): "homebrain/network/summary"})
@_require(NETWORK_SUMMARY_ROLES)
@callback
def websocket_network_summary(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    now = time.time()
    snap = _snapshot(hass, now)
    problems = rules.evaluate(snap, now)
    connection.send_result(msg["id"], rules.summary(snap, problems))


@websocket_api.websocket_command({vol.Required("type"): "homebrain/network/guest_qr"})
@_require(NETWORK_QR_ROLES)
@callback
def websocket_network_guest_qr(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    guest = network_options(hass).get("guest") or {}
    ssid = guest.get("ssid")
    if not ssid:
        connection.send_result(msg["id"], {"configured": False, "ssid": None, "qr_payload": None})
        return
    security = guest.get("security") or "WPA"
    connection.send_result(
        msg["id"],
        {
            "configured": True,
            "ssid": ssid,
            "open": security == "nopass" or not guest.get("password"),
            "qr_payload": wifi_qr_payload(ssid, guest.get("password"), security),
        },
    )


@websocket_api.websocket_command({vol.Required("type"): "homebrain/network/settings/get"})
@websocket_api.require_admin
@callback
def websocket_network_settings_get(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    opts = network_options(hass)
    connection.send_result(
        msg["id"],
        {
            "important": opts.get("important", []),
            "guest": opts.get("guest") or None,
            "gateway_label": opts.get("gateway_label"),
            "unifi": _unifi_public(hass),
        },
    )


IMPORTANT_SCHEMA = vol.All(
    [
        vol.Schema(
            {
                vol.Required("id"): vol.All(str, vol.Length(min=1, max=64)),
                vol.Optional("label"): vol.Any(None, vol.All(str, vol.Length(max=80))),
                vol.Optional("expected_floor_id"): vol.Any(None, vol.All(str, vol.Length(max=64))),
            }
        )
    ],
    vol.Length(max=50),
)
GUEST_SCHEMA = vol.Any(
    None,
    vol.Schema(
        {
            vol.Required("ssid"): vol.All(str, vol.Length(min=1, max=32)),
            vol.Optional("password"): vol.Any(None, vol.All(str, vol.Length(max=63))),
            vol.Optional("security", default="WPA"): vol.In(SECURITY),
        }
    ),
)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/network/settings/set",
        vol.Optional("important"): IMPORTANT_SCHEMA,
        vol.Optional("guest"): GUEST_SCHEMA,
        vol.Optional("gateway_label"): vol.Any(None, vol.All(str, vol.Length(max=40))),
    }
)
@websocket_api.require_admin
@callback
def websocket_network_settings_set(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    entry = _entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_found", "HomeBrain is not configured")
        return
    opts = network_options(hass)
    if "important" in msg:
        opts["important"] = [
            {k: v for k, v in item.items() if v not in (None, "")} for item in msg["important"]
        ]
    if "gateway_label" in msg:
        if msg["gateway_label"]:
            opts["gateway_label"] = msg["gateway_label"].strip()
        else:
            opts.pop("gateway_label", None)
    if "guest" in msg:
        if msg["guest"] is None:
            opts.pop("guest", None)
        else:
            opts["guest"] = dict(msg["guest"])
    hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_NETWORK: opts})
    connection.send_result(
        msg["id"],
        {
            "important": opts.get("important", []),
            "guest": opts.get("guest") or None,
            "gateway_label": opts.get("gateway_label"),
            "unifi": _unifi_public(hass),
        },
    )


async def _gw_statistics(hass: HomeAssistant, ids: list[str], hours: int) -> dict[str, list]:
    """5-minute means for gateway entities via the recorder's public statistics API."""
    from datetime import timedelta  # noqa: PLC0415

    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
        statistics_during_period,
    )
    from homeassistant.util import dt as dt_util  # noqa: PLC0415

    start = dt_util.utcnow() - timedelta(hours=hours)
    return await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, start, None, set(ids), "5minute", None, {"mean"}
    )


async def _async_router_latency_high_since(
    hass: HomeAssistant, opts: dict[str, Any], gw: dict[str, Any] | None, now: float
) -> str | None:
    """ISO onset of the current router-latency warning, from the 24 h 5-minute history.

    Queried only while the live latency is at/above its limit; cached for 5 minutes like
    the other recorder reads.  Returns ``None`` without a recorder or a usable history.
    """
    gw = gw or {}
    latency, limit = gw.get("latency_ms"), gw.get("latency_warn_ms")
    eid = opts.get("latency")
    if not gw.get("configured") or not eid or latency is None or limit is None:
        return None
    if latency < limit or "recorder" not in hass.config.components:
        return None
    cache = hass.data.get(DOMAIN, {}).get(GW_LATENCY_KEY)
    if cache and now - cache["ts"] < GW_LATENCY_TTL:
        return cache["data"]
    rows = (await _gw_statistics(hass, [eid], 24)).get(eid) or []
    since_ts = latency_high_since(
        [(row["start"], row["mean"]) for row in rows if row.get("mean") is not None], limit, now
    )
    since = None if since_ts is None else datetime.fromtimestamp(since_ts, UTC).isoformat()
    hass.data.setdefault(DOMAIN, {})[GW_LATENCY_KEY] = {"ts": now, "data": since}
    return since


def _month_bytes_from_rows(rows: list[Any], factor: float = 1.0) -> float | None:
    """Sum positive 'sum' deltas, multiplied by *factor*, to handle bits→bytes.

    Skips ``None`` sum values and treats drops as counter resets (positive-delta-only).
    Returns ``None`` when no row contains a valid sum value (no data for the period).
    """
    total = 0.0
    prev: float | None = None
    has_data = False
    for row in rows:
        val = row.get("sum")
        if val is None:
            continue
        has_data = True
        if prev is not None and val > prev:
            total += val - prev
        prev = val
    return total * factor if has_data else None


async def _async_month_stats(hass: HomeAssistant, opts: dict[str, Any]) -> dict[str, Any] | None:
    """Compute month_in_bytes / month_out_bytes from long-term statistics (scope D).

    Uses hourly 'sum' statistics from the start of the current local month, summing
    positive deltas between consecutive rows to survive counter resets after a reboot.
    Unit conversion: entities reporting in bits are divided by 8 to yield bytes.
    Returns ``{month_in_bytes, month_out_bytes}`` or ``None`` when no entities are
    configured, the recorder is unavailable, or no stats rows are present.
    """
    in_eid = opts.get("wan_in_total")
    out_eid = opts.get("wan_out_total")
    if not in_eid and not out_eid:
        return None
    if "recorder" not in hass.config.components:
        return None

    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
        statistics_during_period,
    )
    from homeassistant.util import dt as dt_util  # noqa: PLC0415

    now_utc = dt_util.utcnow()
    local_now = dt_util.as_local(now_utc)
    # Start of current local month in UTC
    month_start_local = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_start_utc = dt_util.as_utc(month_start_local)

    ids = [eid for eid in (in_eid, out_eid) if eid]
    rows_map = await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        month_start_utc,
        None,
        set(ids),
        "hour",
        None,
        {"sum"},
    )

    def _unit_factor(eid: str | None) -> float:
        """Return 1/8 when the entity's native unit is a bit-based unit, else 1.0."""
        if not eid:
            return 1.0
        st = hass.states.get(eid)
        unit = st.attributes.get("unit_of_measurement") if st else None
        return 0.125 if unit in _BIT_UNITS else 1.0

    result: dict[str, Any] = {}
    if in_eid:
        val = _month_bytes_from_rows(rows_map.get(in_eid) or [], _unit_factor(in_eid))
        if val is not None:
            result["month_in_bytes"] = val
    if out_eid:
        val = _month_bytes_from_rows(rows_map.get(out_eid) or [], _unit_factor(out_eid))
        if val is not None:
            result["month_out_bytes"] = val
    return result or None


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/network/gateway_history",
        vol.Optional("hours", default=24): vol.All(int, vol.Range(min=1, max=72)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_network_gateway_history(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """5-minute means of gateway WAN speeds and latency over the last N hours (scope F).

    Returns ``{series: {wan_down, wan_up, latency, internet_latency}, hours}``
    with each series as ``[[start_ts, mean], ...]``.  Entities that are not
    configured or have no statistics produce an empty list.  Admin-only.
    """
    opts = network_options(hass).get("gateway") or {}
    entities: dict[str, str] = {
        k: opts[k] for k in ("wan_down", "wan_up", "latency", "internet_latency") if opts.get(k)
    }
    _HISTORY_KEYS = ("wan_down", "wan_up", "latency", "internet_latency")
    series: dict[str, list[list[float]]] = {k: [] for k in _HISTORY_KEYS}
    if entities and "recorder" in hass.config.components:
        stats = await _gw_statistics(hass, sorted(set(entities.values())), msg["hours"])
        for key, eid in entities.items():
            rows = stats.get(eid) or []
            series[key] = [
                [row["start"], round(row["mean"], 2)] for row in rows if row.get("mean") is not None
            ]
    connection.send_result(msg["id"], {"series": series, "hours": msg["hours"]})


COMMANDS: Final = (
    websocket_network_get,
    websocket_network_topology,
    websocket_network_summary,
    websocket_network_guest_qr,
    websocket_network_settings_get,
    websocket_network_settings_set,
    websocket_network_gateway_history,
)


async def async_setup(hass: HomeAssistant, entry: Any) -> None:
    """Start counting AP disconnects (flapping rule)."""
    data = hass.data.setdefault(DOMAIN, {})
    if FLAPS_KEY in data:
        return
    tracker = FlapTracker()
    data[FLAPS_KEY] = tracker
    entry.async_on_unload(tracker.async_listen(hass))
    await _async_start_unifi(hass, entry)

    async def _options_updated(hass: HomeAssistant, entry: Any) -> None:
        poller: UnifiPoller | None = hass.data.get(DOMAIN, {}).get(UNIFI_KEY)
        new = UnifiSource.from_options(entry.options.get(CONF_UNIFI), hass)
        if (poller.source if poller else None) == new:
            return
        await _async_stop_unifi(hass)
        await _async_start_unifi(hass, entry)

    entry.async_on_unload(entry.add_update_listener(_options_updated))


async def _async_start_unifi(hass: HomeAssistant, entry: Any) -> None:
    """Direct read-only UniFi polling (V2): HA's UniFi account or an own manual one."""
    source = UnifiSource.from_options(entry.options.get(CONF_UNIFI), hass)
    if source is None:
        return
    poller = UnifiPoller(hass, source)
    hass.data.setdefault(DOMAIN, {})[UNIFI_KEY] = poller
    await poller.async_start()


async def _async_stop_unifi(hass: HomeAssistant) -> None:
    poller: UnifiPoller | None = hass.data.get(DOMAIN, {}).pop(UNIFI_KEY, None)
    if poller is not None:
        await poller.async_stop()


async def async_unload(hass: HomeAssistant) -> None:
    hass.data.get(DOMAIN, {}).pop(FLAPS_KEY, None)
    await _async_stop_unifi(hass)
