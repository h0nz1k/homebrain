"""Thresholds and the health verdict of the server (pure)."""

from __future__ import annotations

from typing import Any, Final

MEMORY: Final = (85.0, 95.0)
DISK: Final = (85.0, 95.0)
# Guest CPU: a busy guest is only worth a highlight, never a critical verdict on its own.
GUEST_CPU_WARN: Final = 90.0
# Without Glances sensor thresholds (no REST API): conservative defaults for N100/N200 + NVMe.
TEMPERATURE: Final = (80.0, 95.0)
# Entry options of the Server module (options flow step „server“).
OPTION: Final = "server"
BACKUP_MAX_AGE: Final = "backup_max_age_days"
GUEST_DISKS: Final = "guest_disks"
# Last Proxmox backup older than this many days = warning, twice as old = critical.
BACKUP_MAX_AGE_DAYS: Final = 8
BACKUP_MAX_AGE_RANGE: Final = (1, 365)
# Drive disk temperature: warn and critical thresholds (°C).
DRIVE_TEMP: Final = (50.0, 60.0)
# NAS system temperature: warn threshold (°C); crit inherits TEMPERATURE defaults.
NAS_TEMP_WARN: Final = 70.0
# Czech description of a DSM volume/drive status code for hero text.
_DSM_STATUS_CZ: Final = {
    "degraded": "je degradovaný",
    "crashed": "selhal",
    "repairing": "se opravuje",
    "initializing": "se připravuje",
    "background_initializing": "se připravuje",
    "not_initialized": "není inicializovaný",
    "warning": "má varování",
    "failing": "selhává",
}
# Cloud backup location (Google Drive). Newest automatic backup older than the first limit =
# warning, older than the second = critical; both assume a daily schedule.
CLOUD_BACKUP_AGE_H: Final = (30.0, 72.0)
# A schedule rarer than daily moves the limits to its longest gap plus this slack (hours);
# for a daily schedule the result equals CLOUD_BACKUP_AGE_H.
CLOUD_SCHEDULE_SLACK_H: Final = (6.0, 48.0)
# Used space of the cloud account: warn and critical thresholds (%).
CLOUD_STORAGE: Final = (85.0, 95.0)
# The google_drive coordinator polls every 6 h; two missed polls mark the storage as stale.
CLOUD_STORAGE_STALE_H: Final = 13.0
# Backup state unreadable for longer than this many hours = one warning.
CLOUD_UNREADABLE_WARN_H: Final = 6.0
# Worst first; the card and the section roll-up share this order.
CLOUD_STATUS_ORDER: Final = ("critical", "warning", "unknown", "loading", "info", "ok")
_ORDER: Final = {"critical": 0, "warning": 1}
_KIND: Final = {
    "node": 0,
    "memory": 1,
    "disk": 2,
    "storage": 3,
    "temperature": 4,
    "backup": 5,
    "backup_age": 6,
    "load": 7,
    "nas": 8,
    "nas_volume": 9,
    "nas_drive": 10,
    "nas_security": 11,
    "nas_temp": 12,
    "nas_drive_temp": 13,
    "printer_supply": 14,
    "cloud_backup_missing": 15,
    "cloud_backup_stale": 16,
    "cloud_backup_failed": 17,
    "cloud_agent_error": 18,
    "cloud_backup_unencrypted": 19,
    "cloud_storage": 20,
    "cloud_unreadable": 21,
}


def level(value: float | None, warn: float, crit: float) -> str:
    if value is None:
        return "unknown"
    if value >= crit:
        return "critical"
    if value >= warn:
        return "warning"
    return "ok"


def cpu_level(percent: float | None) -> str:
    if percent is None:
        return "unknown"
    return "warning" if percent >= GUEST_CPU_WARN else "ok"


def load_level(load15: float | None, cores: float | None) -> str:
    """15-minute load average above the core count = sustained overload (warning)."""
    if load15 is None or not cores:
        return "unknown"
    return "warning" if load15 > cores else "ok"


def backup_age_level(age_days: float | None, max_age_days: float) -> str:
    """Older than the limit = warning, at least twice the limit = critical."""
    if age_days is None:
        return "unknown"
    if age_days >= 2 * max_age_days:
        return "critical"
    if age_days > max_age_days:
        return "warning"
    return "ok"


def temperature_level(sensor: dict[str, Any]) -> str:
    warn = sensor.get("warning") or TEMPERATURE[0]
    crit = sensor.get("critical") or max(TEMPERATURE[1], warn)
    return level(sensor.get("value"), warn, crit)


def cloud_backup_limits(interval_hours: float | None) -> tuple[float, float]:
    """Age limits (warning, critical) in hours for a schedule with the given longest gap.

    Daily or unknown schedule: CLOUD_BACKUP_AGE_H. A rarer schedule (chosen weekdays) adds the
    slack to its longest gap, so a weekly backup is late after 174 h, not after 30 h.
    """
    if interval_hours is None or interval_hours <= 24:
        return CLOUD_BACKUP_AGE_H
    return (
        interval_hours + CLOUD_SCHEDULE_SLACK_H[0],
        interval_hours + CLOUD_SCHEDULE_SLACK_H[1],
    )


def cloud_backup_age_level(age_hours: float | None, limits: tuple[float, float]) -> str:
    """Older than the first limit = warning, older than the second = critical."""
    if age_hours is None:
        return "unknown"
    if age_hours > limits[1]:
        return "critical"
    if age_hours > limits[0]:
        return "warning"
    return "ok"


def cloud_issues(storage: dict[str, Any], backups: dict[str, Any]) -> list[dict[str, Any]]:
    """Findings of one cloud location as ``{kind, level, value}``; the panel words them.

    ``level`` is critical, warning or info. Info (location is not a backup target) never
    reaches the page verdict. A location that is not a target is judged by its storage only.
    """
    issues: list[dict[str, Any]] = []

    def add(kind: str, lvl: str, value: float | None = None) -> None:
        issues.append({"kind": kind, "level": lvl, "value": value})

    state = backups.get("state")
    if state == "unknown":
        hours = backups.get("unreadable_hours")
        if hours is not None and hours > CLOUD_UNREADABLE_WARN_H:
            add("cloud_unreadable", "warning", hours)
    elif backups.get("target") is False:
        add("cloud_not_target", "info")
    elif state == "error":
        add("cloud_agent_error", "warning")
    elif state == "ok":
        last = backups.get("last")
        if last is None:
            add("cloud_backup_missing", "critical")
        else:
            limits = tuple(backups.get("limits_hours") or CLOUD_BACKUP_AGE_H)
            age = last.get("age_hours")
            lvl = cloud_backup_age_level(age, limits)
            if lvl in _ORDER:
                add("cloud_backup_stale", lvl, age)
        if backups.get("failed"):
            add("cloud_backup_failed", "warning")
        if last is not None and last.get("encrypted") is False:
            add("cloud_backup_unencrypted", "warning")
    if storage.get("state") != "unavailable":
        percent = storage.get("percent")
        lvl = level(percent, *CLOUD_STORAGE)
        if lvl in _ORDER:
            add("cloud_storage", lvl, percent)
    return issues


def cloud_status(backups: dict[str, Any], issues: list[dict[str, Any]]) -> str:
    """One status per location: the worst finding, else loading / unknown / info / ok."""
    levels = {issue["level"] for issue in issues}
    for lvl in ("critical", "warning"):
        if lvl in levels:
            return lvl
    state = backups.get("state")
    if state in ("unknown", "loading"):
        return state
    return "info" if "info" in levels else "ok"


def verdict(snap: dict[str, Any]) -> dict[str, Any]:
    """``severity`` ok|warning|critical + reasons (critical first, then by value)."""
    reasons: list[dict[str, Any]] = []

    def add(kind: str, label: str, value: float | None, lvl: str) -> None:
        if lvl in _ORDER:
            reasons.append({"kind": kind, "label": label, "value": value, "level": lvl})

    cpu = snap.get("cpu") or {}
    add("load", "zátěž", cpu.get("load"), load_level(cpu.get("load"), cpu.get("cores")))
    mem = (snap.get("memory") or {}).get("percent")
    add("memory", "paměť", mem, level(mem, *MEMORY))
    for disk in snap.get("disks") or []:
        add("disk", disk.get("mount", ""), disk.get("percent"), level(disk.get("percent"), *DISK))
    for sensor in (snap.get("temperatures") or {}).get("sensors") or []:
        add("temperature", sensor.get("label", ""), sensor.get("value"), temperature_level(sensor))
    proxmox = snap.get("proxmox") or {}
    node = proxmox.get("node") or {}
    if node.get("status") == "offline":
        add("node", node["name"], None, "critical")
    for storage in proxmox.get("storages") or []:
        add("storage", storage["name"], storage["percent"], level(storage["percent"], *DISK))
    backup = proxmox.get("backup") or {}
    if backup.get("ok") is False:
        add("backup", node.get("name", ""), None, "warning")
    if backup.get("age_days") is not None:
        add("backup_age", node.get("name", ""), backup["age_days"], backup.get("age_level", ""))
    # NAS (Synology DSM)
    nas = snap.get("nas") or {}
    for nas_item in nas.get("items") or []:
        nas_name = nas_item.get("name", "NAS")
        if nas_item.get("status") == "unavailable":
            add("nas", f"{nas_name} nedostupný", None, "warning")
            continue
        for vol in nas_item.get("volumes") or []:
            vol_label = vol.get("label") or vol.get("id", "")
            vol_st = vol.get("status")
            if vol_st and vol_st != "normal":
                cz = _DSM_STATUS_CZ.get(vol_st, f"je v stavu {vol_st}")
                add("nas_volume", f"{vol_label} na {nas_name} {cz}", None, "critical")
            pct = vol.get("percent")
            if pct is not None:
                add("nas_volume", f"{vol_label} na {nas_name}", pct, level(pct, *DISK))
        for drv in nas_item.get("drives") or []:
            drv_label = drv.get("label") or drv.get("id", "")
            drv_st = drv.get("status")
            if drv_st and drv_st not in ("normal", "initialized"):
                cz = _DSM_STATUS_CZ.get(drv_st, f"je v stavu {drv_st}")
                add("nas_drive", f"{drv_label} na {nas_name} {cz}", None, "critical")
            if drv.get("bad_sectors") or drv.get("life_low"):
                add("nas_drive", f"{drv_label} na {nas_name} má problémy", None, "warning")
            smart = drv.get("smart")
            if smart is not None and smart != "normal":
                add(
                    "nas_drive",
                    f"{drv_label} na {nas_name} S.M.A.R.T. {smart}",
                    None,
                    "warning",
                )
        if (nas_item.get("security") or {}).get("problem"):
            add("nas_security", "Bezpečnostní kontrola DSM hlásí problém", None, "warning")
        # NAS system temperature (warn >= NAS_TEMP_WARN).
        temp_c = nas_item.get("temperature_c")
        add("nas_temp", nas_name, temp_c, level(temp_c, NAS_TEMP_WARN, TEMPERATURE[1]))
        # Drive temperatures (DRIVE_TEMP thresholds).
        for drv in nas_item.get("drives") or []:
            drv_label = drv.get("label") or drv.get("id", "")
            add(
                "nas_drive_temp",
                f"{drv_label} na NAS {nas_name}",
                drv.get("temp_c"),
                level(drv.get("temp_c"), *DRIVE_TEMP),
            )
    for printer in snap.get("printers") or []:
        for toner in printer["toners"]:
            if toner["is_low"]:
                add("printer_supply", toner["label"], toner["level"], "warning")
                reasons[-1]["target"] = f"server-printer-{printer['id']}"
                reasons[-1]["supply_type"] = toner["type"]
    for location in (snap.get("cloud") or {}).get("items") or []:
        for issue in location.get("issues") or []:
            if issue["level"] in _ORDER:
                add(issue["kind"], location.get("label", ""), issue.get("value"), issue["level"])
                reasons[-1]["target"] = f"server-cloud-{location['id']}"
    reasons.sort(key=lambda r: (_ORDER[r["level"]], _KIND[r["kind"]], -(r["value"] or 0)))
    # One temperature line is enough (all cores heat up together).
    seen_temp = False
    unique = []
    for reason in reasons:
        if reason["kind"] == "temperature":
            if seen_temp:
                continue
            seen_temp = True
        unique.append(reason)
    severity = unique[0]["level"] if unique else "ok"
    return {"severity": severity, "reasons": unique}
