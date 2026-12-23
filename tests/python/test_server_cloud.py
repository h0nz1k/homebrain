"""Server cloud card: Google Drive storage and Home Assistant backups from synthetic data.

The account `osoba@example.com`, its folder and the password are invented. The fake backup
manager returns the real core dataclasses, so a changed core API fails here first.
"""

import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from homeassistant.components.backup.manager import AgentBackupStatus, ManagerBackup
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import slugify
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.server import cloud, rules
from custom_components.homebrain.server.ws import async_snapshot, async_unload

EMAIL = "osoba@example.com"
PASSWORD = "tajne-heslo"
FOLDER = "https://drive.google.com/drive/folders/synteticka-slozka-01"
NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
GIB = 1024**3
SECRETS = (EMAIL, slugify(EMAIL), "osoba", PASSWORD, "synteticka-chyba")


def agent_id(email: str = EMAIL) -> str:
    return f"google_drive.{slugify(email)}"


def backup(hours_ago: float, *agents: str, automatic=True, protected=True, failed=(), size=GIB):
    """One real ManagerBackup stored in the given agents."""
    when = NOW - timedelta(hours=hours_ago)
    return ManagerBackup(
        addons=[],
        backup_id=f"zaloha-{hours_ago}",
        date=when.isoformat(),
        database_included=True,
        extra_metadata={},
        folders=[],
        homeassistant_included=True,
        homeassistant_version="2026.12.0",
        name="Syntetická záloha",
        agents={agent: AgentBackupStatus(protected=protected, size=size) for agent in agents},
        failed_addons=[],
        failed_agent_ids=list(failed),
        failed_folders=[],
        with_automatic_settings=automatic,
    )


class FakeManager:
    """Stand-in for the core BackupManager: counts reads and can block, fail or change shape."""

    def __init__(self, *backups: ManagerBackup) -> None:
        self.backups = {item.backup_id: item for item in backups}
        self.errors: dict[str, Exception] = {}
        self.backup_agents = {agent_id(): object(), "backup.local": object()}
        self.state = "idle"
        self.calls = 0
        self.gate: asyncio.Event | None = None
        self.raises: Exception | None = None
        self.listeners: list = []
        self.config = SimpleNamespace(
            data=SimpleNamespace(
                agents={},
                create_backup=SimpleNamespace(agent_ids=[agent_id()], password=PASSWORD),
                retention=SimpleNamespace(copies=14, days=None),
                schedule=SimpleNamespace(
                    recurrence="daily", days=[], next_automatic_backup=NOW + timedelta(hours=17)
                ),
            )
        )

    async def async_get_backups(self):
        self.calls += 1
        if self.gate is not None:
            await self.gate.wait()
        if self.raises is not None:
            raise self.raises
        return self.backups, self.errors

    def async_subscribe_events(self, on_event):
        self.listeners.append(on_event)
        return lambda: self.listeners.remove(on_event)


@pytest.fixture(autouse=True)
def frozen(freezer):
    freezer.move_to(NOW)
    return freezer


@pytest.fixture
def drive(hass):
    """Create one google_drive entry the way core registers it (e-mail as unique_id)."""

    def create(email=EMAIL, *, used="42", total="100", unit="GiB", url=FOLDER, extra=()):
        entry = MockConfigEntry(domain="google_drive", unique_id=email, title=email)
        entry.add_to_hass(hass)
        device = dr.async_get(hass).async_get_or_create(
            config_entry_id=entry.entry_id,
            identifiers={("google_drive", email)},
            name=email,
            configuration_url=url,
        )
        registry = er.async_get(hass)

        def sensor(key, value, *, unit=unit, disabled=False, translation=True):
            entity = registry.async_get_or_create(
                "sensor",
                "google_drive",
                f"{email}_{key}",
                config_entry=entry,
                device_id=device.id,
                translation_key=key if translation else None,
                # Localised object ids: discovery must not depend on them.
                suggested_object_id=f"ucet_udaj_{len(registry.entities)}",
                disabled_by=er.RegistryEntryDisabler.INTEGRATION if disabled else None,
            )
            if value is not None and not disabled:
                hass.states.async_set(entity.entity_id, value, {"unit_of_measurement": unit})
            return entity.entity_id

        if used is not None:
            sensor("storage_used", used)
        if total is not None:
            sensor("storage_total", total)
        for key, value in extra:
            sensor(key, value)
        entry.sensor = sensor
        return entry

    return create


@pytest.fixture
def manager():
    """Patch the lazy core import with a fake manager; tests fill in its backups."""
    fake = FakeManager(backup(7, agent_id(), "backup.local"))
    with patch.object(cloud, "_manager", return_value=fake):
        yield fake


async def read(hass) -> dict:
    """Snapshot, wait for the background refresh it started, snapshot again."""
    cloud.build_cloud(hass)
    task = cloud.cache(hass)._task
    if task is not None:
        await task
    return cloud.build_cloud(hass)


def kinds(item: dict) -> list[tuple[str, str]]:
    return [(issue["kind"], issue["level"]) for issue in item["issues"]]


# --- off state ---------------------------------------------------------------------------


async def test_no_google_drive_entry_is_off(hass, manager):
    assert cloud.build_cloud(hass) == {"status": "off", "items": []}
    assert manager.calls == 0
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["cloud"] == {"status": "off", "items": []}


# --- discovery and units -----------------------------------------------------------------


async def test_discovery_reads_registry_not_entity_ids(hass, drive, manager):
    entry = drive()
    # backups_size is suggested in MiB by core.
    entry.sensor("backups_size", "2048", unit="MiB")
    result = await read(hass)
    assert result["status"] == "ok"
    assert result["time_zone"] == hass.config.time_zone
    (item,) = result["items"]
    assert item["id"] == entry.entry_id
    assert item["label"] == "Google Drive"
    assert item["provider"] == "google_drive"
    assert item["url"] == FOLDER
    storage = item["storage"]
    assert storage["state"] == "ok"
    assert storage["used_bytes"] == 42 * GIB
    assert storage["total_bytes"] == 100 * GIB
    assert storage["free_bytes"] == 58 * GIB
    assert storage["percent"] == 42.0
    assert storage["level"] == "ok"
    assert storage["backups_bytes"] == 2 * GIB
    assert storage["drive_bytes"] is None
    assert storage["updated_at"] == NOW.isoformat()


@pytest.mark.parametrize(
    ("value", "unit", "expected"),
    [
        ("1.5", "GiB", 1.5 * GIB),
        ("512", "MiB", 512 * 1024**2),
        ("1000", "B", 1000),
        ("2", "GB", 2e9),
        ("3", None, 3),
        ("3", "parsek", None),
        ("-1", "GiB", None),
        ("unavailable", "GiB", None),
        ("abc", "GiB", None),
    ],
)
async def test_storage_units(hass, drive, manager, value, unit, expected):
    drive(used=None, total=None).sensor("storage_used", value, unit=unit)
    (item,) = cloud.build_cloud(hass)["items"]
    assert item["storage"]["used_bytes"] == expected


async def test_disabled_sensors_and_suffix_fallback(hass, drive, manager):
    entry = drive(used=None, total=None)
    entry.sensor("storage_used", "10", translation=False)
    entry.sensor("storage_used_in_drive", "4", translation=False)
    entry.sensor("storage_used_in_drive_trash", "1", disabled=True)
    entry.sensor("storage_total", "100", disabled=True)
    storage = cloud.build_cloud(hass)["items"][0]["storage"]
    assert storage["used_bytes"] == 10 * GIB
    assert storage["drive_bytes"] == 4 * GIB
    assert storage["trash_bytes"] is None
    assert storage["total_bytes"] is None


async def test_account_without_limit_shows_only_used(hass, drive, manager):
    drive(total=None)
    (item,) = (await read(hass))["items"]
    storage = item["storage"]
    assert storage["used_bytes"] == 42 * GIB
    assert (storage["total_bytes"], storage["free_bytes"], storage["percent"]) == (None,) * 3
    assert storage["level"] == "unknown"
    assert item["status"] == "ok"


async def test_two_entries_get_numbered_labels_and_own_data(hass, drive, manager):
    first = drive()
    second = drive("druha@example.com", used="96", url="https://drive.google.com/drive/folders/b")
    manager.backup_agents[agent_id("druha@example.com")] = object()
    result = await read(hass)
    assert [item["label"] for item in result["items"]] == ["Google Drive", "Google Drive 2"]
    assert [item["id"] for item in result["items"]] == [first.entry_id, second.entry_id]
    one, two = result["items"]
    assert one["backups"]["last"]["age_hours"] == 7
    assert kinds(one) == []
    # The second account is no backup target: info only, but its full storage still counts.
    assert two["backups"]["target"] is False
    assert kinds(two) == [("cloud_not_target", "info"), ("cloud_storage", "critical")]
    assert result["status"] == "critical"
    assert manager.calls == 1


async def test_storage_older_than_13_hours_is_stale(hass, drive, manager, frozen):
    drive(used="90")
    frozen.move_to(NOW + timedelta(hours=13))
    assert cloud.build_cloud(hass)["items"][0]["storage"]["state"] == "ok"
    frozen.move_to(NOW + timedelta(hours=13, minutes=1))
    storage = cloud.build_cloud(hass)["items"][0]["storage"]
    assert storage["state"] == "stale"
    # A stale value is still judged; only the card marks its age.
    assert storage["level"] == "warning"


async def test_unavailable_storage_is_marked_and_not_judged(hass, drive, manager):
    drive(used="unavailable", total="unavailable")
    (item,) = (await read(hass))["items"]
    assert item["storage"]["state"] == "unavailable"
    assert item["storage"]["level"] == "unknown"
    assert kinds(item) == []


@pytest.mark.parametrize(
    "url",
    [
        "http://drive.google.com/drive/folders/a",
        "https://drive.google.com.example.com/drive/folders/a",
        "https://example.com/drive.google.com",
        "https://drive.google.com:8443/drive/folders/a",
        "homeassistant://drive.google.com/drive/folders/a",
        None,
    ],
)
async def test_folder_link_only_for_https_drive_host(hass, drive, manager, url):
    drive(url=url)
    assert cloud.build_cloud(hass)["items"][0]["url"] is None


# --- backup facts ------------------------------------------------------------------------


async def test_backup_facts_of_the_location(hass, drive, manager):
    drive()
    manager.backups = {
        item.backup_id: item
        for item in (
            backup(7, agent_id(), "backup.local", size=3 * GIB),
            backup(31, agent_id()),
            backup(55, "backup.local"),  # not in this location
            backup(2, agent_id(), automatic=False),  # manual copies are not counted
        )
    }
    facts = (await read(hass))["items"][0]["backups"]
    assert facts == {
        "state": "ok",
        "target": True,
        "running": False,
        "failed": False,
        "read_at": NOW.isoformat(),
        "last": {
            "date": (NOW - timedelta(hours=7)).isoformat(),
            "size_bytes": 3 * GIB,
            "encrypted": True,
            "age_hours": 7.0,
        },
        "copies": 2,
        "retention": 14,
        "next": (NOW + timedelta(hours=17)).isoformat(),
        "limits_hours": [30.0, 72.0],
        "unreadable_hours": None,
    }


async def test_agent_retention_overrides_global_and_may_be_unlimited(hass, drive, manager):
    drive()
    manager.config.data.agents[agent_id()] = SimpleNamespace(
        protected=True, retention=SimpleNamespace(copies=3, days=None)
    )
    assert (await read(hass))["items"][0]["backups"]["retention"] == 3
    manager.config.data.agents[agent_id()].retention.copies = None
    assert cloud.build_cloud(hass)["items"][0]["backups"]["retention"] is None
    manager.config.data.agents[agent_id()].retention = None
    assert cloud.build_cloud(hass)["items"][0]["backups"]["retention"] == 14


@pytest.mark.parametrize(
    ("hours", "expected"),
    [
        (29.9, []),
        (30, []),
        (30.1, [("cloud_backup_stale", "warning")]),
        (72, [("cloud_backup_stale", "warning")]),
        (72.1, [("cloud_backup_stale", "critical")]),
    ],
)
async def test_backup_age_boundaries(hass, drive, manager, hours, expected):
    drive()
    manager.backups = {"a": backup(hours, agent_id())}
    (item,) = (await read(hass))["items"]
    assert kinds(item) == expected
    assert item["status"] == (expected[0][1] if expected else "ok")


async def test_no_automatic_backup_in_location_is_critical(hass, drive, manager):
    drive()
    manager.backups = {
        "a": backup(3, "backup.local"),
        "b": backup(3, agent_id(), automatic=False),
    }
    (item,) = (await read(hass))["items"]
    assert item["backups"]["last"] is None
    assert item["backups"]["copies"] == 0
    assert kinds(item) == [("cloud_backup_missing", "critical")]


async def test_last_run_failed_for_location_keeps_judging_the_previous_backup(hass, drive, manager):
    drive()
    manager.backups = {
        "new": backup(5, "backup.local", failed=[agent_id()]),
        "old": backup(41, agent_id(), "backup.local"),
    }
    (item,) = (await read(hass))["items"]
    assert item["backups"]["failed"] is True
    assert item["backups"]["last"]["age_hours"] == 41
    assert kinds(item) == [
        ("cloud_backup_stale", "warning"),
        ("cloud_backup_failed", "warning"),
    ]


async def test_agent_error_is_a_warning_without_backup_facts(hass, drive, manager):
    drive()
    manager.errors = {agent_id(): RuntimeError(f"synteticka-chyba {EMAIL}")}
    (item,) = (await read(hass))["items"]
    assert item["backups"]["state"] == "error"
    assert item["backups"]["last"] is None
    assert kinds(item) == [("cloud_agent_error", "warning")]


async def test_unencrypted_newest_backup_is_a_warning(hass, drive, manager):
    drive()
    manager.backups = {
        "new": backup(4, agent_id(), protected=False),
        "old": backup(28, agent_id()),
    }
    (item,) = (await read(hass))["items"]
    assert item["backups"]["last"]["encrypted"] is False
    assert kinds(item) == [("cloud_backup_unencrypted", "warning")]


@pytest.mark.parametrize(
    ("used", "expected"),
    [
        ("84.9", []),
        ("85", [("cloud_storage", "warning")]),
        ("94.9", [("cloud_storage", "warning")]),
        ("95", [("cloud_storage", "critical")]),
    ],
)
async def test_storage_boundaries(hass, drive, manager, used, expected):
    drive(used=used)
    (item,) = (await read(hass))["items"]
    assert kinds(item) == expected


async def test_location_outside_backup_targets_is_info_only(hass, drive, manager):
    drive()
    manager.config.data.create_backup.agent_ids = ["backup.local"]
    manager.backups = {}
    result = await read(hass)
    (item,) = result["items"]
    assert kinds(item) == [("cloud_not_target", "info")]
    assert item["status"] == result["status"] == "info"
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["verdict"] == {"severity": "ok", "reasons": []}


async def test_running_backup_keeps_judging_the_previous_one(hass, drive, manager):
    drive()
    manager.backups = {"old": backup(41, agent_id())}
    manager.state = "create_backup"
    (item,) = (await read(hass))["items"]
    assert item["backups"]["running"] is True
    assert kinds(item) == [("cloud_backup_stale", "warning")]


@pytest.mark.parametrize(
    ("recurrence", "days", "limits"),
    [
        ("daily", [], (30.0, 72.0)),
        ("never", [], (30.0, 72.0)),
        ("custom_days", ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], (30.0, 72.0)),
        ("custom_days", ["mon", "thu"], (102.0, 144.0)),
        ("custom_days", ["sun"], (174.0, 216.0)),
        ("custom_days", [], (30.0, 72.0)),
    ],
)
async def test_limits_follow_a_schedule_rarer_than_daily(
    hass, drive, manager, recurrence, days, limits
):
    drive()
    manager.config.data.schedule.recurrence = recurrence
    manager.config.data.schedule.days = days
    manager.backups = {"a": backup(100, agent_id())}
    (item,) = (await read(hass))["items"]
    assert tuple(item["backups"]["limits_hours"]) == limits
    assert kinds(item) == ([] if limits[0] > 100 else [("cloud_backup_stale", "critical")])


def test_pure_rules_and_constants():
    assert rules.CLOUD_BACKUP_AGE_H == (30.0, 72.0)
    assert rules.CLOUD_STORAGE == (85.0, 95.0)
    assert rules.CLOUD_STORAGE_STALE_H == 13.0
    assert rules.CLOUD_UNREADABLE_WARN_H == 6.0
    assert rules.cloud_backup_limits(None) == rules.cloud_backup_limits(24) == (30.0, 72.0)
    assert rules.cloud_backup_limits(168) == (174.0, 216.0)
    assert rules.cloud_backup_age_level(None, (30, 72)) == "unknown"
    assert rules.cloud_status({"state": "loading"}, []) == "loading"
    assert rules.cloud_status({"state": "unknown"}, []) == "unknown"
    storage_full = [{"kind": "cloud_storage", "level": "critical", "value": 96}]
    assert rules.cloud_status({"state": "loading"}, storage_full) == "critical"


# --- loading, unreadable, cache ----------------------------------------------------------


async def test_before_the_first_read_is_loading_without_warning(hass, drive, manager):
    drive()
    manager.gate = asyncio.Event()
    result = cloud.build_cloud(hass)
    (item,) = result["items"]
    assert item["backups"]["state"] == "loading"
    assert item["status"] == result["status"] == "loading"
    assert item["issues"] == []
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["verdict"] == {"severity": "ok", "reasons": []}
    manager.gate.set()
    await cloud.cache(hass)._task
    assert cloud.build_cloud(hass)["items"][0]["backups"]["state"] == "ok"


async def test_cache_serves_15_minutes_and_shares_one_refresh(hass, drive, manager, frozen):
    drive()
    manager.gate = asyncio.Event()
    # Many snapshots while the first read is still on its way: one call, nobody waits.
    for _ in range(5):
        await async_snapshot(hass, use_api=False)
    await asyncio.sleep(0)
    assert manager.calls == 1
    manager.gate.set()
    await cloud.cache(hass)._task
    for minutes in (1, 14):
        frozen.move_to(NOW + timedelta(minutes=minutes))
        facts = cloud.build_cloud(hass)["items"][0]["backups"]
        assert facts["read_at"] == NOW.isoformat()
    assert manager.calls == 1
    frozen.move_to(NOW + timedelta(minutes=15))
    # Expired: still answers from the cache at once and refreshes behind.
    manager.gate = asyncio.Event()
    assert cloud.build_cloud(hass)["items"][0]["backups"]["read_at"] == NOW.isoformat()
    manager.gate.set()
    await cloud.cache(hass)._task
    assert manager.calls == 2
    assert (
        cloud.build_cloud(hass)["items"][0]["backups"]["read_at"]
        == (NOW + timedelta(minutes=15)).isoformat()
    )


async def test_refresh_after_the_manager_returns_to_idle(hass, drive, manager, frozen):
    drive()
    await read(hass)
    assert manager.calls == 1 and len(manager.listeners) == 1
    (notify,) = manager.listeners
    notify(SimpleNamespace(manager_state="idle"))  # idle without a backup before: no refresh
    cloud.build_cloud(hass)
    assert manager.calls == 1
    notify(SimpleNamespace(manager_state="create_backup"))
    manager.backups = {"new": backup(0, agent_id())}
    notify(SimpleNamespace(manager_state="idle"))
    assert (await read(hass))["items"][0]["backups"]["last"]["age_hours"] == 0
    assert manager.calls == 2
    await async_unload(hass)
    assert manager.listeners == []
    assert cloud.CACHE_KEY not in hass.data[DOMAIN]


async def test_slow_backup_list_times_out_and_does_not_block_the_snapshot(
    hass, drive, manager, frozen
):
    drive()
    manager.gate = asyncio.Event()  # never set: the agent hangs
    snapshot = await asyncio.wait_for(async_snapshot(hass, use_api=False), timeout=1)
    assert snapshot["cloud"]["items"][0]["backups"]["state"] == "loading"
    # The loop clock is frozen with the wall clock: step over the read timeout.
    frozen.tick(timedelta(seconds=cloud.READ_TIMEOUT_S + 1))
    await cloud.cache(hass)._task
    (item,) = cloud.build_cloud(hass)["items"]
    assert item["backups"]["state"] == "unknown"
    assert item["status"] == "unknown"
    assert item["issues"] == []
    # Retries come after 5 minutes, not on every snapshot.
    cloud.build_cloud(hass)
    assert manager.calls == 1
    frozen.move_to(NOW + timedelta(minutes=6))
    manager.gate.set()
    assert (await read(hass))["items"][0]["backups"]["state"] == "ok"
    assert manager.calls == 2


async def test_unreadable_backups_warn_only_after_6_hours(hass, drive, manager, frozen):
    drive()
    await read(hass)
    manager.raises = HomeAssistantError(f"synteticka-chyba {EMAIL} {PASSWORD}")
    frozen.move_to(NOW + timedelta(minutes=15))
    # A failing refresh keeps the last good data on the card for up to 6 hours.
    facts = (await read(hass))["items"][0]["backups"]
    assert facts["state"] == "ok"
    assert facts["read_at"] == NOW.isoformat()
    frozen.move_to(NOW + timedelta(hours=6, minutes=15))
    assert (await read(hass))["items"][0]["backups"]["state"] == "ok"
    frozen.move_to(NOW + timedelta(hours=6, minutes=16))
    (item,) = (await read(hass))["items"]
    assert item["backups"]["state"] == "unknown"
    assert item["backups"]["last"] is None
    assert kinds(item) == [("cloud_unreadable", "warning")]
    snapshot = await async_snapshot(hass, use_api=False)
    assert [reason["kind"] for reason in snapshot["verdict"]["reasons"]] == ["cloud_unreadable"]
    # Recovery clears the warning.
    manager.raises = None
    frozen.move_to(NOW + timedelta(hours=7))
    (item,) = (await read(hass))["items"]
    assert item["backups"]["state"] == "ok"
    assert item["issues"] == []


async def test_backup_component_missing_degrades_to_unknown(hass, drive):
    """No patch: the real lazy import raises because the backup integration is not set up."""
    drive(used="50")
    snapshot = await async_snapshot(hass, use_api=False)
    await cloud.cache(hass)._task
    (item,) = cloud.build_cloud(hass)["items"]
    assert item["backups"]["state"] == "unknown"
    assert item["backups"]["unreadable_hours"] == 0
    assert item["status"] == "unknown"
    assert item["storage"]["percent"] == 50.0
    assert snapshot["verdict"]["severity"] == "ok"


@pytest.mark.parametrize(
    "breakage",
    ["no_config", "no_schedule", "no_get_backups", "backup_shape", "tuple_shape"],
)
async def test_changed_core_api_degrades_to_unknown(hass, drive, manager, breakage):
    drive()
    if breakage == "no_config":
        del manager.config
    elif breakage == "no_schedule":
        del manager.config.data.schedule
    elif breakage == "no_get_backups":
        manager.async_get_backups = None
    elif breakage == "backup_shape":
        manager.backups = {"a": SimpleNamespace(date=NOW.isoformat())}
    else:
        manager.raises = None
        manager.backups = ["unexpected"]
    snapshot = await async_snapshot(hass, use_api=False)
    if (task := cloud.cache(hass)._task) is not None:
        await task
    (item,) = cloud.build_cloud(hass)["items"]
    assert item["backups"]["state"] == "unknown"
    assert item["status"] == "unknown"
    assert item["storage"]["used_bytes"] == 42 * GIB
    assert "verdict" in snapshot


async def test_agent_not_loaded_is_unknown_not_missing(hass, drive, manager):
    drive()
    manager.backup_agents = {"backup.local": object()}
    manager.backups = {}
    (item,) = (await read(hass))["items"]
    assert item["backups"]["state"] == "unknown"
    assert kinds(item) == []


async def test_entry_added_later_is_read_without_waiting_for_the_ttl(hass, drive, manager):
    drive()
    await read(hass)
    second = drive("druha@example.com")
    manager.backup_agents[agent_id("druha@example.com")] = object()
    manager.config.data.create_backup.agent_ids.append(agent_id("druha@example.com"))
    manager.gate = asyncio.Event()
    result = cloud.build_cloud(hass)
    assert result["items"][1]["backups"]["state"] == "loading"
    assert result["items"][0]["backups"]["state"] == "ok"
    manager.gate.set()
    await cloud.cache(hass)._task
    item = cloud.build_cloud(hass)["items"][1]
    assert item["id"] == second.entry_id
    assert kinds(item) == [("cloud_backup_missing", "critical")]
    assert manager.calls == 2


# --- verdict roll-up ---------------------------------------------------------------------


async def test_cloud_issues_roll_up_into_the_page_verdict(hass, drive, manager):
    entry = drive(used="87")
    manager.backups = {"old": backup(80, agent_id(), protected=False)}
    await read(hass)
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["verdict"]["severity"] == "critical"
    assert snapshot["verdict"]["reasons"] == [
        {
            "kind": "cloud_backup_stale",
            "label": "Google Drive",
            "value": 80.0,
            "level": "critical",
            "target": f"server-cloud-{entry.entry_id}",
        },
        {
            "kind": "cloud_backup_unencrypted",
            "label": "Google Drive",
            "value": None,
            "level": "warning",
            "target": f"server-cloud-{entry.entry_id}",
        },
        {
            "kind": "cloud_storage",
            "label": "Google Drive",
            "value": 87.0,
            "level": "warning",
            "target": f"server-cloud-{entry.entry_id}",
        },
    ]


# --- privacy -----------------------------------------------------------------------------


def assert_private(text: str) -> None:
    for secret in SECRETS:
        assert secret not in text, secret


async def test_snapshot_and_logs_never_carry_the_account_or_password(hass, drive, manager, caplog):
    caplog.set_level(logging.DEBUG)
    drive(extra=(("backups_size", "3"), ("storage_used_in_drive", "30")))
    manager.backups = {
        "new": backup(5, "backup.local", failed=[agent_id()]),
        "old": backup(41, agent_id(), "backup.local"),
    }
    await read(hass)
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["cloud"]["items"][0]["backups"]["last"] is not None
    assert_private(json.dumps(snapshot, ensure_ascii=False, default=str))
    assert_private(caplog.text)


@pytest.mark.parametrize("path", ["agent_error", "read_error", "config_error", "timeout"])
async def test_error_paths_never_carry_the_account_or_password(
    hass, drive, manager, caplog, path, frozen
):
    caplog.set_level(logging.DEBUG)
    drive()
    error = RuntimeError(f"synteticka-chyba {EMAIL} {agent_id()} {PASSWORD}")
    if path == "agent_error":
        manager.errors = {agent_id(): error}
    elif path == "read_error":
        manager.raises = error
    elif path == "config_error":
        manager.config.data.create_backup = SimpleNamespace(password=PASSWORD)
    else:
        manager.gate = asyncio.Event()
    cloud.build_cloud(hass)
    frozen.tick(timedelta(seconds=cloud.READ_TIMEOUT_S + 1))
    await cloud.cache(hass)._task
    snapshot = await async_snapshot(hass, use_api=False)
    assert snapshot["cloud"]["items"][0]["backups"]["state"] in ("error", "unknown")
    assert_private(json.dumps(snapshot, ensure_ascii=False, default=str))
    assert_private(caplog.text)


async def test_ws_payload_is_admin_only_and_private(
    hass, drive, manager, hass_ws_client, hass_admin_user, hass_read_only_access_token
):
    MockConfigEntry(domain=DOMAIN, data={}, options={}).add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    entry = drive()
    await read(hass)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "homebrain/server/get", "api": False})
    message = await client.receive_json()
    assert message["success"], message
    (item,) = message["result"]["cloud"]["items"]
    assert item["id"] == entry.entry_id
    assert item["label"] == "Google Drive"
    assert_private(json.dumps(message, ensure_ascii=False))

    reader = await hass_ws_client(hass, hass_read_only_access_token)
    await reader.send_json({"id": 1, "type": "homebrain/server/get", "api": False})
    denied = await reader.receive_json()
    assert denied["success"] is False
    assert denied["error"]["code"] == "unauthorized"
