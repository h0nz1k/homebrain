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
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any, Final

from homeassistant.core import HomeAssistant

DEFAULT_NAME: Final = "Brána"
DEFAULT_LATENCY_WARN_MS: Final = 50.0
DEFAULT_LOSS_WARN_PCT: Final = 5.0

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
    "reachable",
    "latency",
    "packet_loss",
    "wan_down",
    "wan_up",
    "uptime",
    "memory_free",
    "load",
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


def _to_bps(state: str | None, attrs: dict[str, Any]) -> float | None:
    num = _float(_coerce(state))
    if num is None:
        return None
    unit = attrs.get("unit_of_measurement", "")
    return num * _SPEED_TO_BPS.get(unit, 1.0)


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
    """
    if not any(opts.get(k) for k in ENTITY_OPTION_KEYS):
        return {"configured": False}

    _now = now if now is not None else time.time()

    name: str = opts.get("name") or DEFAULT_NAME
    latency_warn_ms: float = float(opts.get("latency_warn_ms") or DEFAULT_LATENCY_WARN_MS)
    loss_warn_pct: float = float(opts.get("packet_loss_warn_pct") or DEFAULT_LOSS_WARN_PCT)

    # Read all bound entities ------------------------------------------------
    r_state, _ = _state(hass, opts.get("reachable"))
    lat_state, _ = _state(hass, opts.get("latency"))
    loss_state, _ = _state(hass, opts.get("packet_loss"))
    wd_state, wd_attrs = _state(hass, opts.get("wan_down"))
    wu_state, wu_attrs = _state(hass, opts.get("wan_up"))
    up_state, up_attrs = _state(hass, opts.get("uptime"))
    mem_state, mem_attrs = _state(hass, opts.get("memory_free"))
    load_state, _ = _state(hass, opts.get("load"))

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
            problems.append({"level": "warn", "text": f"Odezva {round(latency_ms)} ms"})

        if uptime_s is not None and uptime_s < 3_600.0:
            problems.append({"level": "info", "text": "Brána se nedávno restartovala"})

    return {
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
        "uptime_s": uptime_s,
        "memory_free_bytes": memory_free_bytes,
        "load": load,
        "problems": problems,
    }
