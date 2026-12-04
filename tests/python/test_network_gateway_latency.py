"""Router-latency warning: onset from the 5-minute history and the „Co řešit“ copy.

Covers ``gateway.latency_high_since`` (pure), the ``gateway_latency`` problem context and
advice in ``rules.gateway_rules`` and the ``router_latency_high_since`` field added by
``homebrain/network/get``.  All entity_ids and values are synthetic.
"""

from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.network import rules
from custom_components.homebrain.network.gateway import latency_high_since
from custom_components.homebrain.network.ws import CONF_NETWORK

NOW = 1782795180.0  # 2026-06-30 06:53 in Europe/Prague
LIMIT = 50.0


def _series(values: list[float], end: float = NOW - 300) -> list[tuple[float, float]]:
    """5-minute samples ending at ``end`` (oldest first)."""
    return [(end - (len(values) - 1 - i) * 300, v) for i, v in enumerate(values)]


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, UTC).isoformat()


# ---------------------------------------------------------------------------
# latency_high_since
# ---------------------------------------------------------------------------


def test_onset_is_start_of_trailing_run():
    rows = _series([1.2, 60, 1.1, 1.3, 55, 140, 130])
    assert latency_high_since(rows, LIMIT, NOW) == rows[4][0]


def test_onset_counts_samples_at_the_limit():
    rows = _series([1.0, 50.0, 80.0])
    assert latency_high_since(rows, LIMIT, NOW) == rows[1][0]


def test_onset_unknown_when_newest_sample_is_below_limit():
    assert latency_high_since(_series([140, 130, 20]), LIMIT, NOW) is None


def test_onset_unknown_when_history_is_stale():
    rows = _series([140, 130], end=NOW - 3600)
    assert latency_high_since(rows, LIMIT, NOW) is None


def test_onset_stops_at_a_gap_longer_than_two_samples():
    older = _series([140, 140], end=NOW - 3600)
    recent = _series([120, 130])
    assert latency_high_since(older + recent, LIMIT, NOW) == recent[0][0]


def test_onset_ignores_future_and_unsorted_rows():
    rows = _series([1.0, 90, 95])
    assert latency_high_since([*reversed(rows), (NOW + 300, 10.0)], LIMIT, NOW) == rows[1][0]


def test_onset_unknown_without_history():
    assert latency_high_since([], LIMIT, NOW) is None


# ---------------------------------------------------------------------------
# gateway_latency problem copy
# ---------------------------------------------------------------------------


def _latency_snap(**gw) -> dict:
    return {
        "gateway": {
            "configured": True,
            "name": "Router-TEST",
            "problems": [{"level": "warn", "text": "Odezva routeru 140 ms, limit 50 ms"}],
            **gw,
        }
    }


def _healthy_internet(ms: float = 18.0) -> dict:
    return {"reachable": True, "latency_ms": ms, "latency_warn_ms": 100.0}


def test_context_names_onset_duration_and_unaffected_internet():
    snap = _latency_snap(
        router_latency_high_since=_iso(NOW - 183 * 60), internet=_healthy_internet()
    )
    (problem,) = rules.gateway_rules(snap, NOW)
    assert problem["rule"] == "gateway_latency"
    assert problem["context"] == "Od 03:50 (asi 3 h). Internet tím není ovlivněn (18 ms)."


@pytest.mark.parametrize(
    ("minutes", "about"),
    [(3, "asi 3 min"), (38, "asi 40 min"), (57, "asi 55 min"), (58, "asi 1 h"), (150, "asi 3 h")],
)
def test_context_rounds_the_duration(minutes: int, about: str):
    snap = _latency_snap(router_latency_high_since=_iso(NOW - minutes * 60))
    (problem,) = rules.gateway_rules(snap, NOW)
    assert problem["context"].endswith(f"({about}).")


def test_context_omits_unknown_onset():
    snap = _latency_snap(internet=_healthy_internet(4.3))
    (problem,) = rules.gateway_rules(snap, NOW)
    assert problem["context"] == "Internet tím není ovlivněn (4,3 ms)."


def test_context_omits_internet_when_it_is_slow_or_down():
    for internet in (
        {"reachable": True, "latency_ms": 180.0, "latency_warn_ms": 100.0},
        {"reachable": False, "latency_ms": None},
    ):
        snap = _latency_snap(router_latency_high_since=_iso(NOW - 40 * 60), internet=internet)
        (problem,) = rules.gateway_rules(snap, NOW)
        assert problem["context"] == "Od 06:13 (asi 40 min)."


def test_context_falls_back_to_gateway_name_when_nothing_is_known():
    snap = _latency_snap(router_latency_high_since="not-a-time")
    (problem,) = rules.gateway_rules(snap, NOW)
    assert problem["context"] == "Brána: Router-TEST"


def test_advice_points_only_at_what_the_card_shows():
    (problem,) = rules.gateway_rules(_latency_snap(), NOW)
    assert problem["fix"] == (
        "Restartujte router. Pokud odezva zůstane vysoká, podívejte se v kartě "
        "Internetová brána na jeho zátěž "
        "a volnou paměť."
    )
    assert "firmware" not in problem["fix"] and "teplot" not in problem["fix"]


# ---------------------------------------------------------------------------
# homebrain/network/get adds router_latency_high_since
# ---------------------------------------------------------------------------


def _unwrap(handler):
    while hasattr(handler, "__wrapped__"):
        handler = handler.__wrapped__
    return handler


def _entry(hass: HomeAssistant, latency: str) -> None:
    MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={CONF_NETWORK: {"gateway": {"latency": "sensor.gw_lat"}}},
    ).add_to_hass(hass)
    hass.states.async_set("sensor.gw_lat", latency)


async def _get(hass: HomeAssistant, stats: dict) -> tuple[dict, AsyncMock]:
    from custom_components.homebrain.network import ws as ws_mod

    hass.config.components.add("recorder")
    connection = MagicMock()
    mock_stats = AsyncMock(return_value=stats)
    with (
        patch.object(ws_mod.time, "time", return_value=NOW),
        patch.object(ws_mod, "_gw_statistics", new=mock_stats),
        patch.object(ws_mod, "_async_month_stats", new=AsyncMock(return_value=None)),
    ):
        await _unwrap(ws_mod.websocket_network_get)(hass, connection, {"id": 1})
    return connection.send_result.call_args[0][1], mock_stats


async def test_ws_get_adds_onset_and_uses_it_in_the_problem(hass: HomeAssistant):
    _entry(hass, "140")
    rows = [{"start": ts, "mean": v} for ts, v in _series([1.2, 1.1, 90, 140])]
    result, mock_stats = await _get(hass, {"sensor.gw_lat": rows})
    assert result["gateway"]["router_latency_high_since"] == _iso(rows[2]["start"])
    assert mock_stats.call_args[0][1:] == (["sensor.gw_lat"], 24)
    (problem,) = [p for p in result["problems"] if p["rule"] == "gateway_latency"]
    assert problem["context"] == "Od 06:43 (asi 10 min)."


async def test_ws_get_skips_history_while_latency_is_fine(hass: HomeAssistant):
    _entry(hass, "1.2")
    result, mock_stats = await _get(hass, {})
    assert "router_latency_high_since" not in result["gateway"]
    mock_stats.assert_not_called()
