"""Internet-gateway (brána) snapshot from SNMP/ping HA entities (read-only).

The gateway is a router outside UniFi management.  Its sensors are plain HA entities
(snmp, derivative, ping platforms) selected by the user in the ``network_gateway``
options-flow step and stored in ``entry.options['network']['gateway']``.

``build_gateway`` reads the bound entities and returns a plain dict ready for the
WebSocket payload (admin ``homebrain/network/get``).  When no entities are configured
the feature is off and returns ``{configured: False}``.

``gateway_rules`` converts the simple problem list inside that dict into the standard
:class:`~custom_components.homebrain.network.rules.Problem` structure so they roll into
the existing network verdict and summary.

Scope A: internet_reachable / internet_latency / public_ip entities + internet_latency_warn_ms.
Scope C: plan_down_mbps / plan_up_mbps → wan_down_pct / wan_up_pct (info only).
Scope E: speedtest_down / speedtest_up / speedtest_ping → speedtest sub-dict.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any, Final

from homeassistant.core import HomeAssistant

DEFAULT_NAME: Final = "Brána"
DEFAULT_LATENCY_WARN_MS: Final = 50.0
DEFAULT_LOSS_WARN_PCT: Final = 5.0
DEFAULT_INTERNET_LATENCY_WARN_MS: Final = 100.0

# speed unit_of_measurement → multiplier to bit/s
_SPEED_TO_BPS: Final[dict[str, float]] = {
    "bit/s": 1.0,
    "bps": 1.0,
    "kbit/s": 1_000.0,
    "kbps": 1_000.0,
    "Mbit/s": 1_000_000.0,
    "Mbps": 1_000_000.0,
    "B/s": 8.0,
    "kB/s": 8_000.0,
    "MB/s": 8_000_000.0,
}

# uptime unit_of_measurement → multiplier to seconds
_UPTIME_TO_S: Final[dict[str, float]] = {
    "d": 86_400.0,
    "h": 3_600.0,
    "min": 60.0,
    "s": 1.0,
}

# memory unit_of_measurement → multiplier to bytes
_MEM_TO_BYTES: Final[dict[str, float]] = {
    "MB": 1_000_000.0,
    "MiB": 1_048_576.0,
    "GB": 1_000_000_000.0,
    "GiB": 1_073_741_824.0,
}

# entity option keys that map to HA entity_ids
ENTITY_OPTION_KEYS: Final = (
    # Brána
    "reachable",
    "latency",
    "packet_loss",
    "wan_down",
    "wan_up",
    "uptime",
    "memory_free",
    "load",
    # Internet (scope A)
    "internet_reachable",
    "internet_latency",
    "public_ip",
    # Speedtest (scope E)
    "speedtest_down",
    "speedtest_up",
    "speedtest_ping",
    # Data counters (scope D)
    "wan_in_total",
    "wan_out_total",
)


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _state(hass: HomeAssistant, entity_id: str | None) -> tuple[str | None, dict[str, Any]]:
    """Return (state_str, attrs) or (None, {}) when not bound or missing."""
    if not entity_id:
        return None, {}
    state = hass.states.get(entity_id)
    if state is None:
        return None, {}
    return state.state, state.attributes


def _float(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        f = float(value)
    except (ValueError, TypeError):
        return None
    return None if f != f else f  # reject NaN


def _coerce(state: str | None) -> str | None:
    """Return None for unavailable/unknown, else the raw state string."""
    return None if state in (None, "unavailable", "unknown") else state


def _speed_to_bps_factor(attrs: dict[str, Any]) -> float:
    """Convert the sensor's display unit (also used by recorder means) to bit/s."""
    return _SPEED_TO_BPS.get(attrs.get("unit_of_measurement", ""), 1.0)


def _to_bps(state: str | None, attrs: dict[str, Any]) -> float | None:
    num = _float(_coerce(state))
    if num is None:
        return None
    return num * _speed_to_bps_factor(attrs)


def _to_uptime_s(state: str | None, attrs: dict[str, Any], now: float) -> float | None:
    """Convert entity state to uptime seconds.

    Handles:
    * ``device_class=timestamp`` – state is an ISO datetime; uptime = now − ts
    * ``device_class=duration`` – state is already in seconds
    * ``unit_of_measurement`` in d/h/min/s – multiply accordingly
    """
    coerced = _coerce(state)
    if coerced is None:
        return None
    device_class = attrs.get("device_class", "")
    if device_class == "timestamp":
        try:
            dt = datetime.fromisoformat(coerced)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            return max(0.0, now - dt.timestamp())
        except (ValueError, TypeError):
            return None
    if device_class == "duration":
        return _float(coerced)
    unit = attrs.get("unit_of_measurement", "s")
    num = _float(coerced)
    return None if num is None else num * _UPTIME_TO_S.get(unit, 1.0)


def _to_bytes(state: str | None, attrs: dict[str, Any]) -> float | None:
    num = _float(_coerce(state))
    if num is None:
        return None
    unit = attrs.get("unit_of_measurement", "")
    return num * _MEM_TO_BYTES.get(unit, 1.0)


def _is_bound_unavail(entity_id: str | None, state: str | None) -> bool:
    """True when entity is bound but its state is unavailable/unknown."""
    return bool(entity_id) and state in (None, "unavailable", "unknown")


def _worst(a: str, b: str) -> str:
    order = {"crit": 0, "warn": 1, "ok": 2}
    return a if order.get(a, 9) <= order.get(b, 9) else b


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


HISTORY_SAMPLE_S: Final = 300.0


def latency_high_since(rows: list[tuple[float, float]], limit: float, now: float) -> float | None:
    """Start of the current continuous run of router-latency means at or above ``limit``.

    ``rows`` are ``(start_ts, mean)`` 5-minute statistics.  The run is walked back from the
    newest sample and ends at the first sample below the limit or at a gap longer than two
    samples.  Uses the same ``>=`` comparison as the latency rule.  Returns ``None`` when the
    newest sample is below the limit or older than three samples (the onset is unknown then);
    it never guesses an onset from the live state alone.
    """
    since: float | None = None
    newer: float | None = None
    for ts, mean in sorted(rows, reverse=True):
        if ts > now:
            continue
        if newer is None and now - ts > 3 * HISTORY_SAMPLE_S:
            return None
        if mean < limit or (newer is not None and newer - ts > 2 * HISTORY_SAMPLE_S):
            break
        since = newer = ts
    return since


def build_gateway(
    hass: HomeAssistant,
    opts: dict[str, Any],
    now: float | None = None,
) -> dict[str, Any]:
    """Read gateway sensor entities and return a snapshot dict.

    ``opts`` is ``entry.options['network'].get('gateway', {})``.  Returns
    ``{configured: False}`` when no entity is selected (feature off).

    The returned dict is added to ``snap['gateway']`` by ws._snapshot so that:
    - ``gateway_rules`` can produce full Problem entries for ``rules.evaluate``;
    - ``websocket_network_get`` exposes it in the admin payload;
    - ``build_topology`` uses ``online``/``latency_ms`` for the graph node.

    New in scope A: ``internet`` sub-dict ``{reachable, latency_ms, public_ip}``.
    New in scope C: ``wan_down_pct`` / ``wan_up_pct`` vs plan (info only).
    New in scope E: ``speedtest`` sub-dict ``{down_bps, up_bps, ping_ms, at}``.
    Chart metadata exposes the configured limits and WAN history unit factors.
    """
    if not any(opts.get(k) for k in ENTITY_OPTION_KEYS):
        return {"configured": False}

    _now = now if now is not None else time.time()

    name: str = opts.get("name") or DEFAULT_NAME
    latency_warn_ms: float = float(opts.get("latency_warn_ms") or DEFAULT_LATENCY_WARN_MS)
    loss_warn_pct: float = float(opts.get("packet_loss_warn_pct") or DEFAULT_LOSS_WARN_PCT)
    internet_latency_warn_ms: float = float(
        opts.get("internet_latency_warn_ms") or DEFAULT_INTERNET_LATENCY_WARN_MS
    )

    # Read all bound entities ------------------------------------------------
    r_state, _ = _state(hass, opts.get("reachable"))
    lat_state, _ = _state(hass, opts.get("latency"))
    loss_state, _ = _state(hass, opts.get("packet_loss"))
    wd_state, wd_attrs = _state(hass, opts.get("wan_down"))
    wu_state, wu_attrs = _state(hass, opts.get("wan_up"))
    up_state, up_attrs = _state(hass, opts.get("uptime"))
    mem_state, mem_attrs = _state(hass, opts.get("memory_free"))
    load_state, _ = _state(hass, opts.get("load"))

    # Internet entities (scope A)
    ir_state, _ = _state(hass, opts.get("internet_reachable"))
    ilat_state, _ = _state(hass, opts.get("internet_latency"))
    pip_state, _ = _state(hass, opts.get("public_ip"))

    # Speedtest entities (scope E)
    std_state, std_attrs = _state(hass, opts.get("speedtest_down"))
    stu_state, stu_attrs = _state(hass, opts.get("speedtest_up"))
    stp_state, _ = _state(hass, opts.get("speedtest_ping"))

    # Derive typed values ----------------------------------------------------
    reachable: bool | None = (
        (None if _coerce(r_state) is None else r_state == "on") if opts.get("reachable") else None
    )

    latency_ms = _float(_coerce(lat_state))
    packet_loss_pct = _float(_coerce(loss_state))
    wan_down_bps = _to_bps(wd_state, wd_attrs)
    wan_up_bps = _to_bps(wu_state, wu_attrs)
    uptime_s = _to_uptime_s(up_state, up_attrs, _now)
    memory_free_bytes = _to_bytes(mem_state, mem_attrs)
    load = _float(_coerce(load_state))

    # Internet (scope A)
    internet_reachable: bool | None = (
        (None if _coerce(ir_state) is None else ir_state == "on")
        if opts.get("internet_reachable")
        else None
    )
    internet_latency_ms = _float(_coerce(ilat_state))
    public_ip: str | None = _coerce(pip_state)

    # Plan percentages (scope C)
    plan_down_mbps = _float(str(opts.get("plan_down_mbps") or ""))
    plan_up_mbps = _float(str(opts.get("plan_up_mbps") or ""))
    wan_down_pct: float | None = None
    wan_up_pct: float | None = None
    if plan_down_mbps and plan_down_mbps > 0 and wan_down_bps is not None:
        wan_down_pct = round(wan_down_bps / (plan_down_mbps * 1_000_000.0) * 100.0, 1)
    if plan_up_mbps and plan_up_mbps > 0 and wan_up_bps is not None:
        wan_up_pct = round(wan_up_bps / (plan_up_mbps * 1_000_000.0) * 100.0, 1)

    # Speedtest (scope E)
    speedtest_down_bps = _to_bps(std_state, std_attrs)
    speedtest_up_bps = _to_bps(stu_state, stu_attrs)
    speedtest_ping_ms = _float(_coerce(stp_state))
    speedtest: dict[str, Any] | None = None
    if opts.get("speedtest_down") or opts.get("speedtest_up") or opts.get("speedtest_ping"):
        # Last-updated from the first configured speedtest entity
        st_eid = (
            opts.get("speedtest_down") or opts.get("speedtest_up") or opts.get("speedtest_ping")
        )
        st_obj = hass.states.get(st_eid) if st_eid else None
        speedtest_at: str | None = st_obj.last_updated.isoformat() if st_obj else None
        speedtest = {
            "down_bps": speedtest_down_bps,
            "up_bps": speedtest_up_bps,
            "ping_ms": speedtest_ping_ms,
            "at": speedtest_at,
        }

    # Check all-unavailable --------------------------------------------------
    unavail_checks: list[bool] = [
        _is_bound_unavail(opts.get(k), s)
        for k, s in [
            ("reachable", r_state),
            ("latency", lat_state),
            ("packet_loss", loss_state),
            ("wan_down", wd_state),
            ("wan_up", wu_state),
            ("uptime", up_state),
            ("memory_free", mem_state),
            ("load", load_state),
            ("internet_reachable", ir_state),
            ("internet_latency", ilat_state),
            ("public_ip", pip_state),
        ]
        if opts.get(k)
    ]
    all_unavailable = bool(unavail_checks) and all(unavail_checks)

    # Build problem list and determine status --------------------------------
    problems: list[dict[str, str]] = []
    status = "ok"

    if all_unavailable:
        status = "unknown"
        problems.append({"level": "warn", "text": "Údaje z brány nejsou k dispozici"})
    else:
        if reachable is False:
            status = "crit"
            problems.append({"level": "crit", "text": "Brána nedostupná"})

        # Internet (scope A): only raise internet problem when gateway itself is reachable
        if reachable is not False and internet_reachable is False:
            status = _worst(status, "crit")
            problems.append({"level": "crit", "text": "Internet nefunguje, router odpovídá"})

        if packet_loss_pct is not None:
            if packet_loss_pct >= 4.0 * loss_warn_pct:
                status = _worst(status, "crit")
                problems.append(
                    {"level": "crit", "text": f"Ztráta paketů {round(packet_loss_pct, 1)} %"}
                )
            elif packet_loss_pct >= loss_warn_pct:
                status = _worst(status, "warn")
                problems.append(
                    {"level": "warn", "text": f"Ztráta paketů {round(packet_loss_pct, 1)} %"}
                )

        if latency_ms is not None and latency_ms >= latency_warn_ms:
            status = _worst(status, "warn")
            problems.append(
                {
                    "level": "warn",
                    "text": f"Odezva routeru {round(latency_ms)} ms, "
                    f"limit {round(latency_warn_ms)} ms",
                }
            )

        if internet_latency_ms is not None and internet_latency_ms >= internet_latency_warn_ms:
            status = _worst(status, "warn")
            problems.append(
                {
                    "level": "warn",
                    "text": f"Internet odpovídá pomalu ({round(internet_latency_ms)} ms, "
                    f"limit {round(internet_latency_warn_ms)} ms)",
                }
            )

        if uptime_s is not None and uptime_s < 3_600.0:
            problems.append({"level": "info", "text": "Brána se nedávno restartovala"})

    result: dict[str, Any] = {
        "configured": True,
        "name": name,
        "status": status,
        # ``online`` alias kept for topology.py compatibility
        "online": reachable,
        "reachable": reachable,
        "latency_ms": latency_ms,
        "packet_loss_pct": packet_loss_pct,
        "wan_down_bps": wan_down_bps,
        "wan_up_bps": wan_up_bps,
        "wan_down_pct": wan_down_pct,
        "wan_up_pct": wan_up_pct,
        "uptime_s": uptime_s,
        "memory_free_bytes": memory_free_bytes,
        "load": load,
        "problems": problems,
        # Internet sub-dict (scope A)
        "internet": {
            "reachable": internet_reachable,
            "latency_ms": internet_latency_ms,
            "public_ip": public_ip,
        },
    }
    if opts.get("latency"):
        result["latency_warn_ms"] = latency_warn_ms
    if opts.get("internet_latency"):
        result["internet"]["latency_warn_ms"] = internet_latency_warn_ms
    if plan_down_mbps is not None and 0 < plan_down_mbps < float("inf"):
        result["plan_down_mbps"] = plan_down_mbps
    if plan_up_mbps is not None and 0 < plan_up_mbps < float("inf"):
        result["plan_up_mbps"] = plan_up_mbps
    for key, attrs in (("wan_down", wd_attrs), ("wan_up", wu_attrs)):
        if (factor := _speed_to_bps_factor(attrs)) != 1.0:
            result[f"{key}_history_bps_factor"] = factor
    # Speedtest sub-dict (scope E) – only when at least one entity is bound
    if speedtest is not None:
        result["speedtest"] = speedtest
    return result
