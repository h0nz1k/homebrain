"""WS ``homebrain/network/gateway_history`` – unit tests (scope F).

Tests cover: schema validation (hours range, default), series key set, no recorder →
empty series, entity mapping, admin-only command registration.

All entity_ids and sensor values are synthetic.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.network.ws import (
    COMMANDS,
    CONF_NETWORK,
    websocket_network_gateway_history,
)

# The original async function before decorator wrapping.
# Decorator chain: websocket_command → require_admin → async_response → async def
_handler = websocket_network_gateway_history.__wrapped__.__wrapped__  # type: ignore[attr-defined]

NOW = 1_800_000_000.0

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_entry(hass: HomeAssistant, gateway_opts: dict) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={CONF_NETWORK: {"gateway": gateway_opts}},
    )
    entry.add_to_hass(hass)
    return entry


def _schema() -> vol.Schema:
    """Return a callable Schema built from the handler's _ws_schema dict."""
    return vol.Schema(websocket_network_gateway_history._ws_schema)  # type: ignore[attr-defined]


# ---------------------------------------------------------------------------
# Schema: hours range
# ---------------------------------------------------------------------------


def test_hours_schema_valid_range():
    """hours must be in 1..72."""
    schema = _schema()
    schema({"id": 1, "type": "homebrain/network/gateway_history", "hours": 1})
    schema({"id": 1, "type": "homebrain/network/gateway_history", "hours": 72})


def test_hours_schema_default_is_24():
    """Default hours = 24 when omitted."""
    schema = _schema()
    result = schema({"id": 1, "type": "homebrain/network/gateway_history"})
    assert result["hours"] == 24


def test_hours_schema_too_low():
    with pytest.raises(vol.Invalid):
        _schema()({"id": 1, "type": "homebrain/network/gateway_history", "hours": 0})


def test_hours_schema_too_high():
    with pytest.raises(vol.Invalid):
        _schema()({"id": 1, "type": "homebrain/network/gateway_history", "hours": 73})


# ---------------------------------------------------------------------------
# Command type and admin registration
# ---------------------------------------------------------------------------


def test_command_type():
    """Handler must be registered as 'homebrain/network/gateway_history'."""
    assert websocket_network_gateway_history._ws_command == "homebrain/network/gateway_history"  # type: ignore[attr-defined]


def test_registered_in_commands():
    """Handler must appear in the COMMANDS tuple so it gets registered."""
    assert websocket_network_gateway_history in COMMANDS


# ---------------------------------------------------------------------------
# No recorder → empty series with correct keys
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_no_recorder_returns_empty_series(hass: HomeAssistant):
    """When recorder is not in hass.config.components, return empty series."""
    _make_entry(
        hass,
        {
            "wan_down": "sensor.gw_wan_down",
            "wan_up": "sensor.gw_wan_up",
            "latency": "sensor.gw_lat",
            "internet_latency": "sensor.inet_lat",
        },
    )
    try:
        hass.config.components.remove("recorder")
    except KeyError:
        pass

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 1, "type": "homebrain/network/gateway_history", "hours": 24}

    await _handler(hass, connection, msg)
    result = connection.send_result.call_args[0][1]
    assert result["hours"] == 24
    assert set(result["series"].keys()) == {"wan_down", "wan_up", "latency", "internet_latency"}
    for key in ("wan_down", "wan_up", "latency", "internet_latency"):
        assert result["series"][key] == []


@pytest.mark.asyncio
async def test_no_entities_configured_returns_empty_series(hass: HomeAssistant):
    """No entities configured → empty series, recorder not consulted."""
    _make_entry(hass, {})
    try:
        hass.config.components.remove("recorder")
    except KeyError:
        pass

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 1, "type": "homebrain/network/gateway_history", "hours": 6}

    await _handler(hass, connection, msg)
    result = connection.send_result.call_args[0][1]
    assert result["hours"] == 6
    for key in ("wan_down", "wan_up", "latency", "internet_latency"):
        assert result["series"][key] == []


# ---------------------------------------------------------------------------
# Entity mapping: stats rows end up in the right series key
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_stats_mapped_to_series_keys(hass: HomeAssistant):
    """Statistics rows are mapped to the correct series key."""
    _make_entry(
        hass,
        {
            "wan_down": "sensor.gw_wan_down",
            "latency": "sensor.gw_lat",
        },
    )
    hass.config.components.add("recorder")

    fake_stats = {
        "sensor.gw_wan_down": [
            {"start": 1_000.0, "mean": 50_000_000.0},
            {"start": 1_300.0, "mean": 55_000_000.0},
        ],
        "sensor.gw_lat": [
            {"start": 1_000.0, "mean": 12.5},
        ],
    }

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 1, "type": "homebrain/network/gateway_history", "hours": 24}

    with patch(
        "custom_components.homebrain.network.ws._gw_statistics",
        new=AsyncMock(return_value=fake_stats),
    ):
        await _handler(hass, connection, msg)

    result = connection.send_result.call_args[0][1]
    assert len(result["series"]["wan_down"]) == 2
    assert result["series"]["wan_down"][0] == [1_000.0, 50_000_000.0]
    assert len(result["series"]["latency"]) == 1
    assert result["series"]["latency"][0] == [1_000.0, 12.5]
    # wan_up and internet_latency were not configured → empty
    assert result["series"]["wan_up"] == []
    assert result["series"]["internet_latency"] == []


@pytest.mark.asyncio
async def test_hours_passed_to_statistics(hass: HomeAssistant):
    """The hours parameter from the message is forwarded to _gw_statistics."""
    _make_entry(hass, {"wan_down": "sensor.gw_wan_down"})
    hass.config.components.add("recorder")

    connection = MagicMock()
    connection.send_result = MagicMock()
    msg = {"id": 1, "type": "homebrain/network/gateway_history", "hours": 48}

    with patch(
        "custom_components.homebrain.network.ws._gw_statistics",
        new=AsyncMock(return_value={}),
    ) as mock_stats:
        await _handler(hass, connection, msg)

    _ids_arg, hours_arg = mock_stats.call_args[0][1], mock_stats.call_args[0][2]
    assert hours_arg == 48
