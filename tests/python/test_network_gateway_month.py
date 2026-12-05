"""WS ``homebrain/network/get`` – scope D monthly WAN data volume unit tests.

Pure-function tests: normal, counter-reset, bits→bytes, no-data→None.
Integration tests: 5-min cache wiring, gateway not configured, bits unit detected.

All entity_ids and sensor values are synthetic.  No real IPs.
"""

from __future__ import annotations

import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.network.ws import (
    _BIT_UNITS,
    CONF_NETWORK,
    GW_MONTH_KEY,
    _async_month_stats,
    _month_bytes_from_rows,
)

NOW = 1_800_000_000.0


# ---------------------------------------------------------------------------
# Pure function: _month_bytes_from_rows
# ---------------------------------------------------------------------------


def test_normal_counter():
    """Monotonically increasing rows → positive delta sum."""
    rows = [{"sum": 0.0}, {"sum": 500.0}, {"sum": 1_500.0}, {"sum": 2_000.0}]
    assert _month_bytes_from_rows(rows) == pytest.approx(2_000.0)


def test_counter_reset_survives():
    """Sum that drops (counter reset after reboot) → only positive deltas counted."""
    rows = [
        {"sum": 0.0},
        {"sum": 1_000.0},  # +1000
        {"sum": 200.0},  # reset: ignored
        {"sum": 800.0},  # +600 (800-200)
    ]
    # 1000 + 0 (reset) + 600 = 1600
    assert _month_bytes_from_rows(rows) == pytest.approx(1_600.0)


def test_bits_to_bytes_factor():
    """With factor=1/8 (bits→bytes), result is in bytes."""
    rows = [{"sum": 0.0}, {"sum": 8_000_000.0}]  # 8 Mbit transferred
    result = _month_bytes_from_rows(rows, factor=0.125)
    assert result == pytest.approx(1_000_000.0)  # = 1 MB


def test_no_data_returns_none():
    """Empty rows or all-None sums → None, not 0."""
    assert _month_bytes_from_rows([]) is None
    assert _month_bytes_from_rows([{"sum": None}, {"sum": None}]) is None


def test_null_sum_rows_skipped():
    """Rows with None sum are ignored; valid rows still participate in deltas."""
    rows = [{"sum": None}, {"sum": 100.0}, {"sum": None}, {"sum": 300.0}]
    # 100 is first valid (no prev delta), 300-100 = 200
    assert _month_bytes_from_rows(rows) == pytest.approx(200.0)


def test_single_row_no_delta():
    """Single valid row: has_data=True but no previous value → total 0.0 (not None)."""
    rows = [{"sum": 500.0}]
    assert _month_bytes_from_rows(rows) == pytest.approx(0.0)


def test_multiple_resets_accumulated():
    """Multiple counter resets in one month – only each positive segment counted."""
    rows = [
        {"sum": 0.0},
        {"sum": 5_000.0},  # +5000
        {"sum": 100.0},  # reset
        {"sum": 3_000.0},  # +2900
        {"sum": 50.0},  # reset
        {"sum": 2_000.0},  # +1950
    ]
    assert _month_bytes_from_rows(rows) == pytest.approx(5_000.0 + 2_900.0 + 1_950.0)


# ---------------------------------------------------------------------------
# BIT_UNITS constant sanity
# ---------------------------------------------------------------------------


def test_bit_units_contains_common_units():
    """Expected bit units are in the set."""
    for u in ("bit", "kbit", "Mbit", "Gbit"):
        assert u in _BIT_UNITS


# ---------------------------------------------------------------------------
# _async_month_stats: no entities / no recorder → None
# ---------------------------------------------------------------------------


async def test_async_month_stats_no_entities(hass: HomeAssistant):
    """No entities configured → returns None immediately."""
    result = await _async_month_stats(hass, {})
    assert result is None


async def test_async_month_stats_no_recorder(hass: HomeAssistant):
    """Recorder not in components → returns None."""
    try:
        hass.config.components.remove("recorder")
    except (KeyError, AttributeError):
        pass
    result = await _async_month_stats(hass, {"wan_in_total": "sensor.wan_in"})
    assert result is None


# ---------------------------------------------------------------------------
# _async_month_stats: recorder present, bytes entity
# ---------------------------------------------------------------------------


async def test_async_month_stats_bytes_entity(hass: HomeAssistant):
    """Byte-unit entity: rows returned as-is (factor=1.0)."""
    hass.config.components.add("recorder")
    hass.states.async_set("sensor.wan_in", "12345", {"unit_of_measurement": "B"})

    fake_rows = {
        "sensor.wan_in": [{"sum": 0.0}, {"sum": 2_000_000.0}, {"sum": 5_000_000.0}],
    }
    mock_instance = MagicMock()
    mock_instance.async_add_executor_job = AsyncMock(return_value=fake_rows)

    with patch("homeassistant.components.recorder.get_instance", return_value=mock_instance):
        result = await _async_month_stats(hass, {"wan_in_total": "sensor.wan_in"})

    assert result is not None
    assert result["month_in_bytes"] == pytest.approx(5_000_000.0)
    assert "month_out_bytes" not in result  # out not configured


# ---------------------------------------------------------------------------
# _async_month_stats: bits entity → auto-converted to bytes
# ---------------------------------------------------------------------------


async def test_async_month_stats_bits_entity_converted(hass: HomeAssistant):
    """Mbit-unit entity: stats values divided by 8 to yield bytes."""
    hass.config.components.add("recorder")
    hass.states.async_set("sensor.wan_out", "0", {"unit_of_measurement": "Mbit"})

    # Row delta = 8 Mbit → should become 1 000 000 bytes (8e6 / 8)
    fake_rows = {
        "sensor.wan_out": [{"sum": 0.0}, {"sum": 8_000_000.0}],
    }
    mock_instance = MagicMock()
    mock_instance.async_add_executor_job = AsyncMock(return_value=fake_rows)

    with patch("homeassistant.components.recorder.get_instance", return_value=mock_instance):
        result = await _async_month_stats(hass, {"wan_out_total": "sensor.wan_out"})

    assert result is not None
    assert result["month_out_bytes"] == pytest.approx(1_000_000.0)


# ---------------------------------------------------------------------------
# _async_month_stats: no stats rows → None (not 0)
# ---------------------------------------------------------------------------


async def test_async_month_stats_empty_rows_returns_none(hass: HomeAssistant):
    """When recorder returns no rows for the month, result is None (not 0)."""
    hass.config.components.add("recorder")
    hass.states.async_set("sensor.wan_in", "0", {"unit_of_measurement": "B"})
    hass.states.async_set("sensor.wan_out", "0", {"unit_of_measurement": "B"})

    mock_instance = MagicMock()
    mock_instance.async_add_executor_job = AsyncMock(return_value={})

    with patch("homeassistant.components.recorder.get_instance", return_value=mock_instance):
        result = await _async_month_stats(
            hass, {"wan_in_total": "sensor.wan_in", "wan_out_total": "sensor.wan_out"}
        )
    assert result is None


# ---------------------------------------------------------------------------
# WS 'get' wiring: 5-min cache
# ---------------------------------------------------------------------------


def _make_entry_with_wan(hass: HomeAssistant) -> MockConfigEntry:
    """Entry with a configured gateway + wan counters."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={
            CONF_NETWORK: {
                "gateway": {
                    "reachable": "binary_sensor.gw",
                    "wan_in_total": "sensor.wan_in",
                    "wan_out_total": "sensor.wan_out",
                }
            }
        },
    )
    entry.add_to_hass(hass)
    hass.states.async_set("binary_sensor.gw", "on")
    return entry


# Unwrap the HA WS decorator chain to reach the original async def.
# Decoration order (bottom-up): async_response → require_admin → websocket_command.
# Each adds one __wrapped__ level; two unwraps give us the async_response-wrapped func.
def _unwrap_ws_handler(handler):
    while hasattr(handler, "__wrapped__"):
        handler = handler.__wrapped__
    return handler


async def test_ws_get_month_stats_injected_into_gateway(hass: HomeAssistant):
    """When _async_month_stats returns data, it is merged into snap['gateway']."""
    _make_entry_with_wan(hass)
    month_data = {"month_in_bytes": 1_200_000.0, "month_out_bytes": 400_000.0}

    from custom_components.homebrain.network import ws as ws_mod

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 42}

    with (
        patch.object(ws_mod, "_async_month_stats", new=AsyncMock(return_value=month_data)),
        patch.object(ws_mod, "async_fetch_outages", new=AsyncMock(return_value=None)),
    ):
        handler = _unwrap_ws_handler(ws_mod.websocket_network_get)
        await handler(hass, connection, msg)

    result = connection.send_result.call_args[0][1]
    gw = result.get("gateway", {})
    assert gw.get("month_in_bytes") == pytest.approx(1_200_000.0)
    assert gw.get("month_out_bytes") == pytest.approx(400_000.0)


async def test_ws_get_uses_recorder_outage_for_problem_title(hass: HomeAssistant):
    """The admin response evaluates problems with the outage interval already attached."""
    entry = _make_entry_with_wan(hass)
    hass.config_entries.async_update_entry(
        entry,
        options={
            CONF_NETWORK: {
                "gateway": {
                    "reachable": "binary_sensor.gw",
                    "internet_reachable": "binary_sensor.gw_internet",
                }
            }
        },
    )
    hass.states.async_set("binary_sensor.gw_internet", "off")

    from custom_components.homebrain.network import ws as ws_mod

    connection = MagicMock()
    start = 1782792780  # 2026-06-30 06:13 in Europe/Prague
    with (
        patch.object(ws_mod.time, "time", return_value=start + 2400),
        patch.object(
            ws_mod,
            "async_fetch_outages",
            new=AsyncMock(return_value={"ongoing": True, "last_start": start}),
        ),
        patch.object(ws_mod, "_async_month_stats", new=AsyncMock(return_value=None)),
    ):
        handler = _unwrap_ws_handler(ws_mod.websocket_network_get)
        await handler(hass, connection, {"id": 42})

    result = connection.send_result.call_args[0][1]
    (outage,) = [p for p in result["problems"] if p["rule"] == "gateway_internet_down"]
    assert outage["title"] == "Výpadek internetu od 06:13"
    assert "Výpadek trvá už 40 min" in outage["fix"]


async def test_ws_get_month_stats_cache_hit_skips_query(hass: HomeAssistant):
    """Second call within TTL uses the cache; _async_month_stats not called again."""
    _make_entry_with_wan(hass)
    cached = {"month_in_bytes": 500.0, "month_out_bytes": 100.0}
    hass.data.setdefault(DOMAIN, {})[GW_MONTH_KEY] = {
        "ts": time.time(),  # fresh timestamp → within TTL
        "data": cached,
    }

    from custom_components.homebrain.network import ws as ws_mod

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 1}

    with (
        patch.object(
            ws_mod,
            "_async_month_stats",
            new=AsyncMock(return_value={"month_in_bytes": 999.0}),
        ) as mock_stats,
        patch.object(ws_mod, "async_fetch_outages", new=AsyncMock(return_value=None)),
    ):
        handler = _unwrap_ws_handler(ws_mod.websocket_network_get)
        await handler(hass, connection, msg)

    mock_stats.assert_not_called()
    result = connection.send_result.call_args[0][1]
    assert result["gateway"].get("month_in_bytes") == pytest.approx(500.0)


async def test_ws_get_month_stats_absent_when_gateway_not_configured(hass: HomeAssistant):
    """When gateway is not configured, month_* fields are not present."""
    # Entry with no gateway options
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)

    from custom_components.homebrain.network import ws as ws_mod

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 2}

    with (
        patch.object(
            ws_mod,
            "_async_month_stats",
            new=AsyncMock(return_value={"month_in_bytes": 1.0}),
        ) as mock_stats,
        patch.object(ws_mod, "async_fetch_outages", new=AsyncMock(return_value=None)),
    ):
        handler = _unwrap_ws_handler(ws_mod.websocket_network_get)
        await handler(hass, connection, msg)

    mock_stats.assert_not_called()
    result = connection.send_result.call_args[0][1]
    assert "month_in_bytes" not in (result.get("gateway") or {})
