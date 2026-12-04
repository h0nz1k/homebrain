"""Unit tests for network/outages.py – scope B.

Tests cover: healthy (no outages), flapping, ongoing outage, unknown/unavailable states
filtered out, empty input, availability percentage, 24h vs 7d counters.
All timestamps are synthetic.
"""

from __future__ import annotations

import pytest

from custom_components.homebrain.network.outages import compute_outages

NOW = 1_800_000_000.0
_7D = 7 * 86_400
_24H = 86_400


# ---------------------------------------------------------------------------
# Empty / no-data inputs
# ---------------------------------------------------------------------------


def test_empty_returns_none():
    """No input → None (feature silently off)."""
    assert compute_outages([], NOW) is None


def test_all_unavailable_returns_none():
    """All unknown/unavailable states → None."""
    changes = [
        (NOW - 10000, "unavailable"),
        (NOW - 5000, "unknown"),
    ]
    assert compute_outages(changes, NOW) is None


# ---------------------------------------------------------------------------
# No outages (always online)
# ---------------------------------------------------------------------------


def test_always_online():
    """Sensor always on → zero outages, 100 % availability."""
    changes = [
        (NOW - _7D, "on"),
        (NOW - 3600, "on"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_7d"] == 0
    assert result["count_24h"] == 0
    assert result["longest_s_7d"] == 0.0
    assert result["last_start"] is None
    assert result["last_end"] is None
    assert result["ongoing"] is False
    assert result["availability_7d_pct"] == pytest.approx(100.0)


# ---------------------------------------------------------------------------
# Single completed outage within 7d but older than 24h
# ---------------------------------------------------------------------------


def test_single_outage_outside_24h():
    """Outage 2 days ago (not in 24h window) → count_24h=0, count_7d=1."""
    outage_start = NOW - 2 * _24H
    outage_end = NOW - 2 * _24H + 3600  # 1 h outage
    changes = [
        (outage_start, "off"),
        (outage_end, "on"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_7d"] == 1
    assert result["count_24h"] == 0
    assert result["longest_s_7d"] == pytest.approx(3600.0, abs=1)
    assert result["longest_s_24h"] == 0.0
    assert result["last_start"] == pytest.approx(outage_start, abs=1)
    assert result["last_end"] == pytest.approx(outage_end, abs=1)
    assert result["ongoing"] is False


# ---------------------------------------------------------------------------
# Outage inside 24h window
# ---------------------------------------------------------------------------


def test_single_outage_inside_24h():
    """Outage 1 hour ago → count_24h=1, count_7d=1."""
    outage_start = NOW - 7200
    outage_end = NOW - 3600
    changes = [
        (outage_start, "off"),
        (outage_end, "on"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_24h"] == 1
    assert result["count_7d"] == 1
    assert result["ongoing"] is False


# ---------------------------------------------------------------------------
# Ongoing outage (no "on" state after last "off")
# ---------------------------------------------------------------------------


def test_ongoing_outage():
    """Last state is 'off' with no recovery → ongoing=True."""
    outage_start = NOW - 1800
    changes = [
        (NOW - 10000, "on"),
        (outage_start, "off"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["ongoing"] is True
    assert result["last_end"] is None
    assert result["last_start"] == pytest.approx(outage_start, abs=1)
    assert result["count_24h"] == 1
    assert result["count_7d"] == 1
    # Duration of ongoing outage counts toward longest
    assert result["longest_s_7d"] == pytest.approx(1800.0, abs=2)


# ---------------------------------------------------------------------------
# Flapping (multiple outages)
# ---------------------------------------------------------------------------


def test_flapping_multiple_outages():
    """5 short outages → count_7d=5; longest is the worst one."""
    changes = []
    t = NOW - 5 * _24H
    for i in range(5):
        changes.append((t + i * 10000, "off"))
        changes.append((t + i * 10000 + (i + 1) * 60, "on"))  # each longer than previous

    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_7d"] == 5
    longest_expected = 5 * 60  # 5th outage
    assert result["longest_s_7d"] == pytest.approx(longest_expected, abs=1)


def test_longest_24h_ignores_older_outages():
    """The 24 h longest only looks at outages counted in count_24h, not the 7 d record."""
    changes = [
        (NOW - 3 * _24H, "off"),
        (NOW - 3 * _24H + 3600, "on"),  # 1 h outage three days ago
        (NOW - 12 * 3600, "off"),
        (NOW - 12 * 3600 + 600, "on"),  # 10 min
        (NOW - 7200, "off"),
        (NOW - 6300, "on"),  # 15 min
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_24h"] == 2
    assert result["longest_s_7d"] == pytest.approx(3600.0, abs=1)
    assert result["longest_s_24h"] == pytest.approx(900.0, abs=1)


# ---------------------------------------------------------------------------
# Unknown/unavailable states are silently skipped
# ---------------------------------------------------------------------------


def test_unknown_states_skipped():
    """unknown / unavailable entries between real states are ignored."""
    outage_start = NOW - 7200
    outage_end = NOW - 3600
    changes = [
        (outage_start - 500, "unknown"),
        (outage_start, "off"),
        (outage_start + 1000, "unavailable"),  # HA restart during outage – skipped
        (outage_end, "on"),
        (outage_end + 500, "unknown"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_7d"] == 1
    assert result["ongoing"] is False


# ---------------------------------------------------------------------------
# Availability percentage
# ---------------------------------------------------------------------------


def test_availability_full_window_down():
    """Entire 7d window offline → availability ~0 %."""
    changes = [
        (NOW - _7D, "off"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["availability_7d_pct"] == pytest.approx(0.0, abs=0.1)
    assert result["ongoing"] is True


def test_availability_half_down():
    """Half of the 7d window offline → availability ~50 %."""
    half = _7D / 2
    changes = [
        (NOW - _7D, "on"),
        (NOW - half, "off"),
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["availability_7d_pct"] == pytest.approx(50.0, abs=0.2)


# ---------------------------------------------------------------------------
# carry-forward: state before the window start is applied to the whole window
# ---------------------------------------------------------------------------


def test_carry_forward_online():
    """Single 'on' state before window → entire window online, no outages."""
    changes = [
        (NOW - 10 * _24H, "on"),  # before window
    ]
    result = compute_outages(changes, NOW)
    assert result is not None
    assert result["count_7d"] == 0
    assert result["availability_7d_pct"] == pytest.approx(100.0)
