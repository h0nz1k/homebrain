"""Cloud backup locations of the Server module: Google Drive storage and Home Assistant backups.

Read-only. Storage comes from the ``google_drive`` sensors in the entity registry, backup facts
from the public backup manager of HA core. This module calls no service, starts no backup and
deletes nothing.

Privacy boundary: the config entry ``unique_id`` is the account e-mail, the device name is the
e-mail and the backup agent id contains its slug. None of them, nor the backup password or raw
exception text, leaves this module – items are identified by the config entry id and labelled
``Google Drive`` / ``Google Drive 2``; failures are logged by exception class only.

Listing backups asks every backup agent over the network, so it never runs inside a snapshot:
``BackupCache`` refreshes in a background task and the snapshot only reads what is cached.
"""

from __future__ import annotations

import asyncio
import logging
import math
from datetime import datetime, timedelta
from typing import Any, Final
from urllib.parse import urlsplit

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from ..const import DOMAIN
from . import rules
from .discovery import _BYTES, _MISSING

_LOGGER = logging.getLogger(__name__)

GOOGLE_DRIVE: Final = "google_drive"
CACHE_KEY: Final = "server_cloud_backups"
LABEL: Final = "Google Drive"
# How long one read of the backup list is served before the next background refresh.
CACHE_TTL: Final = timedelta(minutes=15)
# After a failed read the next attempt comes sooner, but not on every 10 s snapshot.
RETRY_AFTER: Final = timedelta(minutes=5)
# Upper bound for one ``async_get_backups`` call (it waits for every agent).
READ_TIMEOUT_S: Final = 30.0
_DRIVE_HOST: Final = "drive.google.com"
# Sensor keys of the google_drive integration (translation_key = key), longest first so the
# unique_id suffix fallback cannot take ``storage_used`` for ``storage_used_in_drive``.
_SENSOR_KEYS: Final = (
    "storage_used_in_drive_trash",
    "storage_used_in_drive",
    "storage_total",
    "storage_used",
    "backups_size",
)
_WEEKDAYS: Final = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_IDLE: Final = "idle"
_CREATING: Final = "create_backup"


def _agent_id(entry: ConfigEntry) -> str | None:
    """Backup agent id of a Google Drive entry. Contains the account slug: internal use only."""
    return f"{GOOGLE_DRIVE}.{slugify(entry.unique_id)}" if entry.unique_id else None


def _manager(hass: HomeAssistant) -> Any:
    """Backup manager of HA core; raises when the backup integration is not available."""
    from homeassistant.components.backup import async_get_manager  # noqa: PLC0415

    return async_get_manager(hass)


def _plain(value: Any) -> Any:
    """Enum member → its value, anything else unchanged."""
    return getattr(value, "value", value)


class BackupCache:
    """Cached list of automatic backups per Google Drive entry, refreshed in the background.

    One refresh runs at a time; callers never wait for it. Results are keyed by config entry
    id, so nothing derived from the account e-mail is kept. Ends at reading: the health rules
    live in ``rules.py`` and the card payload in ``build_cloud``.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        # {entry_id: {"registered", "error", "failed", "backups": [{date, size, protected}]}}
        self.locations: dict[str, dict[str, Any]] | None = None
        self.read_at: datetime | None = None
        # First failure since the last successful read; None while reads succeed.
        self.failed_since: datetime | None = None
        self.attempted = False
        # {entry_id: when its backup state became unreadable}, kept by build_cloud.
        self.unreadable_since: dict[str, datetime] = {}
        self._next_attempt: datetime | None = None
        self._task: asyncio.Task[None] | None = None
        self._unsubscribe: Any = None
        self._busy = False

    @property
    def refreshing(self) -> bool:
        """Whether a background read is on its way."""
        return self._task is not None and not self._task.done()

    def due(self, entry_ids: set[str], now: datetime) -> bool:
        """A refresh is due when the cache expired or an entry appeared since the last read."""
        if self.refreshing:
            return False
        if self._next_attempt is None or now >= self._next_attempt:
            return True
        return (
            self.failed_since is None
            and self.locations is not None
            and not entry_ids <= set(self.locations)
        )

    @callback
    def ensure_fresh(self, entries: list[ConfigEntry], now: datetime) -> asyncio.Task[None] | None:
        """Start one background refresh when due; returns the in-flight task, if any."""
        if self.due({entry.entry_id for entry in entries}, now):
            self._task = self.hass.async_create_background_task(
                self._refresh(entries), "homebrain_server_cloud_backups"
            )
        return self._task if self.refreshing else None

    @callback
    def invalidate(self) -> None:
        """Make the next snapshot refresh (a backup has just finished)."""
        self._next_attempt = None

    async def _refresh(self, entries: list[ConfigEntry]) -> None:
        now = dt_util.utcnow()
        try:
            manager = _manager(self.hass)
            self._subscribe(manager)
            async with asyncio.timeout(READ_TIMEOUT_S):
                backups, errors = await manager.async_get_backups()
            locations = _locations(manager, entries, backups, errors)
        except Exception as err:  # noqa: BLE001 - a changed core API must degrade, not break
            # Class name only: exception text may carry the account or folder.
            _LOGGER.debug("Reading Home Assistant backups failed: %s", type(err).__name__)
            self.attempted = True
            self.failed_since = self.failed_since or now
            self._next_attempt = dt_util.utcnow() + RETRY_AFTER
            return
        self.attempted = True
        self.locations = locations
        self.read_at = dt_util.utcnow()
        self.failed_since = None
        retry = any(location["error"] for location in locations.values())
        self._next_attempt = self.read_at + (RETRY_AFTER if retry else CACHE_TTL)

    def _subscribe(self, manager: Any) -> None:
        """Refresh once the manager returns to idle after a backup (best effort)."""
        if self._unsubscribe is not None:
            return
        subscribe = getattr(manager, "async_subscribe_events", None)
        if not callable(subscribe):
            return

        @callback
        def on_event(event: Any) -> None:
            state = _plain(getattr(event, "manager_state", None))
            if state == _IDLE:
                if self._busy:
                    self.invalidate()
                self._busy = False
            elif state is not None:
                self._busy = True

        self._unsubscribe = subscribe(on_event)

    @callback
    def close(self) -> None:
        """Cancel the running read and stop listening to the backup manager."""
        if self._task is not None:
            self._task.cancel()
        if callable(self._unsubscribe):
            self._unsubscribe()
        self._unsubscribe = None


def _locations(
    manager: Any, entries: list[ConfigEntry], backups: dict[str, Any], errors: dict[str, Any]
) -> dict[str, dict[str, Any]]:
    """Automatic backups per entry from one ``async_get_backups`` result (no I/O)."""
    automatic = [backup for backup in backups.values() if backup.with_automatic_settings]
    dated = [
        (when, backup)
        for backup in automatic
        if (when := dt_util.parse_datetime(str(backup.date))) is not None
    ]
    dated = [(dt_util.as_utc(when), backup) for when, backup in dated]
    newest = max(dated, key=lambda pair: pair[0], default=None)
    registered = getattr(manager, "backup_agents", None)
    locations: dict[str, dict[str, Any]] = {}
    for entry in entries:
        agent = _agent_id(entry)
        copies = sorted(
            (
                {
                    "date": when,
                    "size": int(backup.agents[agent].size),
                    "protected": bool(backup.agents[agent].protected),
                }
                for when, backup in dated
                if agent in backup.agents
            ),
            key=lambda copy: copy["date"],
            reverse=True,
        )
        locations[entry.entry_id] = {
            # An agent that is not loaded lists nothing; that is „unknown“, not „no backup“.
            "registered": agent is not None and (registered is None or agent in registered),
            "error": agent in errors,
            "failed": newest is not None and agent in newest[1].failed_agent_ids,
            "backups": copies,
        }
    return locations


def _schedule_interval_hours(schedule: Any) -> float | None:
    """Longest gap between two scheduled automatic backups; None without a schedule."""
    recurrence = _plain(schedule.recurrence)
    if recurrence == "daily":
        return 24.0
    if recurrence != "custom_days":
        return None
    days = sorted({_WEEKDAYS.index(day) for d in schedule.days if (day := _plain(d)) in _WEEKDAYS})
    if not days:
        return None
    gaps = [(b - a) % 7 or 7 for a, b in zip(days, [*days[1:], days[0]], strict=True)]
    return max(gaps) * 24.0


def _config(hass: HomeAssistant, entries: list[ConfigEntry]) -> dict[str, Any] | None:
    """Backup settings that need no network; None when the core API is missing or changed."""
    try:
        manager = _manager(hass)
        data = manager.config.data
        targets = set(data.create_backup.agent_ids)
        next_backup = data.schedule.next_automatic_backup
        result: dict[str, Any] = {
            "running": _plain(manager.state) == _CREATING,
            "next": next_backup.isoformat() if isinstance(next_backup, datetime) else None,
            "interval_hours": _schedule_interval_hours(data.schedule),
            "entries": {},
        }
        for entry in entries:
            agent = _agent_id(entry)
            agent_config = data.agents.get(agent)
            retention = getattr(agent_config, "retention", None) or data.retention
            copies = retention.copies
            result["entries"][entry.entry_id] = {
                "target": agent in targets,
                "retention": int(copies) if copies is not None else None,
            }
        return result
    except Exception as err:  # noqa: BLE001 - same degradation as the backup list
        _LOGGER.debug("Reading Home Assistant backup settings failed: %s", type(err).__name__)
        return None


def _sensors(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, er.RegistryEntry]:
    """Enabled google_drive sensors of one entry by key (never by the localised entity_id)."""
    found: dict[str, er.RegistryEntry] = {}
    for ent in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
        if ent.platform != GOOGLE_DRIVE or ent.domain != "sensor" or ent.disabled:
            continue
        key = ent.translation_key
        if key not in _SENSOR_KEYS:
            key = next((k for k in _SENSOR_KEYS if ent.unique_id.endswith(f"_{k}")), None)
        if key:
            found[key] = ent
    return found


def _bytes(state: Any) -> float | None:
    """Sensor state in bytes, normalised by its unit; None for a missing or odd value."""
    if state is None or state.state in _MISSING:
        return None
    unit = state.attributes.get("unit_of_measurement")
    factor = 1 if unit is None else _BYTES.get(unit)
    try:
        value = float(state.state) * factor if factor else None
    except ValueError:
        return None
    return value if value is not None and math.isfinite(value) and value >= 0 else None


def _storage(hass: HomeAssistant, entry: ConfigEntry, now: datetime) -> dict[str, Any]:
    """Used and total space of one account; ``state`` marks stale or unavailable sensors."""
    states = {key: hass.states.get(ent.entity_id) for key, ent in _sensors(hass, entry).items()}
    values = {key: _bytes(state) for key, state in states.items()}
    used = values.get("storage_used")
    # Accounts without a limit have no storage_total sensor at all.
    total = values.get("storage_total") or None
    percent = round(used / total * 100, 1) if used is not None and total else None
    reported = [
        getattr(state, "last_reported", None) or state.last_updated
        for key, state in states.items()
        if key in ("storage_used", "storage_total") and state is not None
    ]
    updated = max(reported, default=None)
    if used is None:
        state = "unavailable"
    elif updated is None or now - updated > timedelta(hours=rules.CLOUD_STORAGE_STALE_H):
        state = "stale"
    else:
        state = "ok"
    return {
        "state": state,
        "used_bytes": used,
        "total_bytes": total,
        "free_bytes": max(0.0, total - used) if used is not None and total else None,
        "percent": percent,
        "level": rules.level(percent, *rules.CLOUD_STORAGE),
        "backups_bytes": values.get("backups_size"),
        "drive_bytes": values.get("storage_used_in_drive"),
        "trash_bytes": values.get("storage_used_in_drive_trash"),
        "updated_at": updated.isoformat() if updated else None,
    }


def _folder_url(hass: HomeAssistant, entry: ConfigEntry) -> str | None:
    """Backup folder link of the entry's device, only as https on drive.google.com."""
    for device in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id):
        url = device.configuration_url
        if not isinstance(url, str):
            continue
        try:
            parts = urlsplit(url)
        except ValueError:
            continue
        if parts.scheme == "https" and parts.hostname == _DRIVE_HOST and parts.port is None:
            return url
    return None


def _backups(
    cache: BackupCache,
    entry: ConfigEntry,
    config: dict[str, Any] | None,
    now: datetime,
) -> dict[str, Any]:
    """Backup facts of one location from the cache and the settings (no I/O)."""
    entry_config = (config or {}).get("entries", {}).get(entry.entry_id)
    location = (cache.locations or {}).get(entry.entry_id)
    limits = rules.cloud_backup_limits((config or {}).get("interval_hours"))
    facts: dict[str, Any] = {
        "state": "ok",
        "target": entry_config["target"] if entry_config else None,
        "running": bool(config and config["running"]),
        "failed": False,
        "read_at": cache.read_at.isoformat() if cache.read_at else None,
        "last": None,
        "copies": None,
        "retention": entry_config["retention"] if entry_config else None,
        "next": config["next"] if config else None,
        "limits_hours": list(limits),
        "unreadable_hours": None,
    }
    failing_long = cache.failed_since is not None and now - cache.failed_since > timedelta(
        hours=rules.CLOUD_UNREADABLE_WARN_H
    )
    if config is None or (cache.attempted and cache.locations is None) or failing_long:
        facts["state"] = "unknown"
    elif location is None:
        # Before the first read, or an entry added since the last one.
        facts["state"] = "loading"
    elif not location["registered"]:
        facts["state"] = "unknown"
    elif location["error"]:
        facts["state"] = "error"
    if facts["state"] == "unknown":
        since = cache.unreadable_since.setdefault(entry.entry_id, cache.failed_since or now)
        facts["unreadable_hours"] = round((now - since).total_seconds() / 3600, 2)
    else:
        cache.unreadable_since.pop(entry.entry_id, None)
    if facts["state"] != "ok" or location is None:
        return facts
    copies = location["backups"]
    facts["failed"] = location["failed"]
    facts["copies"] = len(copies)
    if copies:
        last = copies[0]
        facts["last"] = {
            "date": last["date"].isoformat(),
            "size_bytes": last["size"],
            "encrypted": last["protected"],
            "age_hours": round(max(0.0, (now - last["date"]).total_seconds()) / 3600, 2),
        }
    return facts


def cache(hass: HomeAssistant) -> BackupCache:
    """The shared backup cache of this HA instance (memory only)."""
    data = hass.data.setdefault(DOMAIN, {})
    found: BackupCache | None = data.get(CACHE_KEY)
    if found is None:
        found = data[CACHE_KEY] = BackupCache(hass)
    return found


def build_cloud(hass: HomeAssistant) -> dict[str, Any]:
    """Card payload for every Google Drive entry; never waits for the network.

    ``{"status": "off", "items": []}`` without the integration. Starts a background refresh of
    the backup list when the cache is due and returns what is known right now.
    """
    entries = list(hass.config_entries.async_entries(GOOGLE_DRIVE))
    if not entries:
        return {"status": "off", "items": []}
    now = dt_util.utcnow()
    store = cache(hass)
    store.ensure_fresh(entries, now)
    config = _config(hass, entries)
    items: list[dict[str, Any]] = []
    for index, entry in enumerate(entries):
        item: dict[str, Any] = {
            "id": entry.entry_id,
            "provider": GOOGLE_DRIVE,
            "label": LABEL if index == 0 else f"{LABEL} {index + 1}",
            "url": _folder_url(hass, entry),
            "storage": _storage(hass, entry, now),
            "backups": _backups(store, entry, config, now),
        }
        item["issues"] = rules.cloud_issues(item["storage"], item["backups"])
        item["status"] = rules.cloud_status(item["backups"], item["issues"])
        items.append(item)
    return {
        "status": min((item["status"] for item in items), key=rules.CLOUD_STATUS_ORDER.index),
        "time_zone": hass.config.time_zone,
        "items": items,
    }


@callback
def async_unload(hass: HomeAssistant) -> None:
    """Stop the background refresh and drop the cache."""
    store: BackupCache | None = hass.data.get(DOMAIN, {}).pop(CACHE_KEY, None)
    if store is not None:
        store.close()
