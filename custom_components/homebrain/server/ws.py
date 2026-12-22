"""WebSocket API of the Server module (``homebrain/server/*``, admin only)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from . import cloud, rules
from .discovery import build_snapshot, glances_entry
from .glances_api import GlancesApi, base_url, session_fetch
from .printers import build_printers, printer_history, printer_history_entities
from .proxmox import build_proxmox, guest_entities
from .rates import CounterRates
from .synology import build_nas, forecast_volume, nas_history_entities

API_KEY: Final = "server_glances_api"
RATES_KEY: Final = "server_net_rates"
SERIES: Final = ("cpu", "memory", "temperature", "rx", "tx")


def _api(hass: HomeAssistant, collect_vms: bool) -> GlancesApi | None:
    entry = glances_entry(hass)
    url = base_url(entry.data) if entry else None
    if url is None:
        return None
    data = hass.data.setdefault(DOMAIN, {})
    api: GlancesApi | None = data.get(API_KEY)
    if api is None or api.url != url or api.collect_vms != collect_vms:
        verify = bool(entry.data.get("verify_ssl", True))
        session = async_get_clientsession(hass, verify_ssl=verify)
        api = GlancesApi(url, session_fetch(session, url), collect_vms=collect_vms)
        data[API_KEY] = api
    return api


def backup_max_age_days(hass: HomeAssistant) -> int:
    """Configured backup age limit; the default for a missing or invalid value."""
    low, high = rules.BACKUP_MAX_AGE_RANGE
    for entry in hass.config_entries.async_entries(DOMAIN):
        value = (entry.options.get(rules.OPTION) or {}).get(rules.BACKUP_MAX_AGE)
        try:
            days = int(value)
        except (TypeError, ValueError):
            continue
        if low <= days <= high:
            return days
    return rules.BACKUP_MAX_AGE_DAYS


def _guest_disk_options(hass: HomeAssistant) -> dict[str, dict[str, str]]:
    """Return guest_disks option: {vmid_str: {percent?: entity_id, free?: entity_id}}."""
    for entry in hass.config_entries.async_entries(DOMAIN):
        return (entry.options.get(rules.OPTION) or {}).get(rules.GUEST_DISKS) or {}
    return {}


def _rates(hass: HomeAssistant) -> CounterRates:
    """Previous guest network counters (memory only, shared by all panels)."""
    data = hass.data.setdefault(DOMAIN, {})
    rates = data.get(RATES_KEY)
    if rates is None:
        rates = data[RATES_KEY] = CounterRates()
    return rates


async def async_snapshot(hass: HomeAssistant, use_api: bool = True) -> dict[str, Any]:
    """Collect live device data for the admin dashboard; printer history is fetched separately."""
    snap = build_snapshot(hass)
    proxmox = build_proxmox(
        hass, backup_max_age_days(hass), _rates(hass), _guest_disk_options(hass)
    )
    nas = build_nas(hass)
    collect_vms = proxmox["status"] == "off"
    vms = {"status": "off", "items": []}
    api = _api(hass, collect_vms) if use_api and snap.get("host") else None
    if api is not None:
        got = await api.async_get((snap.get("memory") or {}).get("total_bytes"))
        if got["thresholds"]:
            snap = build_snapshot(hass, got["thresholds"])
        if "cpu" in snap:
            snap["cpu"]["cores"] = got["cores"]
            if got["load"]:
                snap["cpu"]["load_avg"] = got["load"]
                snap["cpu"]["load"] = got["load"][2]
        if collect_vms:
            vms = {"status": got["status"], "items": got["vms"]}
    node = proxmox["node"] or {}
    if "cpu" in snap and not snap["cpu"]["cores"] and node.get("cpus"):
        # Same machine: the hypervisor's core count when the Glances API is off.
        snap["cpu"]["cores"] = node["cpus"]
    snap["vms"] = vms
    snap["proxmox"] = proxmox
    snap["nas"] = nas
    snap["printers"] = build_printers(hass)
    # Cached backup facts only: a slow or failing cloud never delays the snapshot.
    snap["cloud"] = cloud.build_cloud(hass)
    # Compute per-volume forecast from recorder statistics (async).
    if "recorder" in hass.config.components:
        for nas_item in nas.get("items") or []:
            for vol in nas_item.get("volumes") or []:
                used_eid = vol.pop("_used_entity_id", None)
                total = vol.get("total_bytes")
                if total is None and vol.get("percent") and vol.get("used_bytes"):
                    pct = vol["percent"]
                    if pct > 0:
                        total = vol["used_bytes"] / (pct / 100)
                if used_eid:
                    stats = await _forecast_statistics(hass, [used_eid])
                    vol["forecast"] = forecast_volume(stats.get(used_eid) or [], total)
                else:
                    vol["forecast"] = None
    else:
        for nas_item in nas.get("items") or []:
            for vol in nas_item.get("volumes") or []:
                vol.pop("_used_entity_id", None)
                vol["forecast"] = None
    if (
        proxmox["status"] == "ok"
        or snap.get("available")
        or nas.get("items")
        or snap["printers"]
        or snap["cloud"]["items"]
    ):
        snap["verdict"] = rules.verdict(snap)
    return snap


@websocket_api.websocket_command(
    {vol.Required("type"): "homebrain/server/get", vol.Optional("api", default=True): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_server_get(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    snap = await async_snapshot(hass, msg["api"])
    snap["updated_at"] = dt_util.utcnow().isoformat()
    snap["thresholds"] = {
        "memory": rules.MEMORY,
        "disk": rules.DISK,
        "backup_days": backup_max_age_days(hass),
    }
    connection.send_result(msg["id"], snap)


async def _recorder_statistics(hass, ids, start, period, fields, end=None):
    """Run the recorder's public statistics query off the event loop."""
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
        statistics_during_period,
    )

    return await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, start, end, set(ids), period, None, fields
    )


async def _statistics(hass: HomeAssistant, ids: list[str], hours: int) -> dict[str, list]:
    """5-minute means for the live server and NAS charts."""
    start = dt_util.utcnow() - timedelta(hours=hours)
    return await _recorder_statistics(hass, ids, start, "5minute", {"mean"})


async def _forecast_statistics(hass: HomeAssistant, ids: list[str]) -> dict[str, list]:
    """Hourly means over the last 30 days for volume size forecasting."""
    start = dt_util.utcnow() - timedelta(days=30)
    return await _recorder_statistics(hass, ids, start, "hour", {"mean"})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/server/history",
        vol.Optional("hours", default=24): vol.All(int, vol.Range(min=1, max=72)),
        # One Proxmox guest's CPU % and RAM % instead of the host series.
        vol.Optional("guest"): {
            vol.Required("vmid"): vol.All(int, vol.Range(min=0)),
            vol.Required("kind"): vol.In(("vm", "ct")),
        },
        # NAS serial: return cpu/memory/net_up/net_down series for that NAS.
        vol.Optional("printer"): vol.Match(r"^[0-9a-f]{64}$"),
        vol.Optional("nas"): vol.All(str, vol.Length(min=1, max=64)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def websocket_server_history(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Serve recorder history for the selected device to an administrator."""
    if printer_id := msg.get("printer"):
        printer_entities = printer_history_entities(hass, printer_id)
        end = dt_util.utcnow().replace(minute=0, second=0, microsecond=0)
        stats = {}
        if printer_entities and "recorder" in hass.config.components:
            stats = await _recorder_statistics(
                hass,
                printer_entities.values(),
                end - timedelta(days=30, hours=1),
                "hour",
                {"mean", "sum"},
                end,
            )
        connection.send_result(msg["id"], printer_history(printer_entities, stats, end.timestamp()))
        return
    if guest := msg.get("guest"):
        entities = guest_entities(hass, guest["vmid"], guest["kind"])
    elif nas_serial := msg.get("nas"):
        entities = nas_history_entities(hass, nas_serial)
    else:
        snap = build_snapshot(hass)
        entities = {k: v for k, v in (snap.get("history_entities") or {}).items() if v}
    series: dict[str, list[list[float]]] = {}
    if entities and "recorder" in hass.config.components:
        stats = await _statistics(hass, sorted(set(entities.values())), msg["hours"])
        for key, eid in entities.items():
            rows = stats.get(eid) or []
            state = hass.states.get(eid)
            unit = state.attributes.get("unit_of_measurement") if state else None
            factor = _rate_factor(unit) if key in ("rx", "tx", "net_up", "net_down") else 1
            series[key] = [
                [row["start"], round(row["mean"] * factor, 2)]
                for row in rows
                if row.get("mean") is not None
            ]
    connection.send_result(msg["id"], {"series": series, "hours": msg["hours"]})


def _rate_factor(unit: str | None) -> float:
    from .discovery import _RATES  # noqa: PLC0415

    return _RATES.get(unit or "", 1)


COMMANDS: Final = (websocket_server_get, websocket_server_history)


async def async_unload(hass: HomeAssistant) -> None:
    hass.data.get(DOMAIN, {}).pop(API_KEY, None)
    hass.data.get(DOMAIN, {}).pop(RATES_KEY, None)
    cloud.async_unload(hass)
