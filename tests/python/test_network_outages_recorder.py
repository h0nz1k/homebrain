"""async_fetch_outages against the real recorder (regression: prod crash on rc.84).

state_changes_during_period returns {entity_id: [State]}; iterating the dict yielded
entity_id strings and network/get failed with AttributeError as soon as a gateway
reachability entity was bound.  These tests use the recorder fixture, not a mock.
"""

from __future__ import annotations

import time

import pytest
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.components.recorder.common import (
    async_wait_recording_done,
)

from custom_components.homebrain.network.outages import async_fetch_outages

EID = "binary_sensor.test_internet"


@pytest.fixture
def mock_recorder_before_hass(async_setup_recorder_instance) -> None:
    """Recorder tests: set the recorder up before ``hass``."""


async def test_fetch_outages_reads_recorder_history(recorder_mock, hass: HomeAssistant) -> None:
    hass.states.async_set(EID, "on")
    await async_wait_recording_done(hass)
    hass.states.async_set(EID, "off")
    await async_wait_recording_done(hass)
    hass.states.async_set(EID, "on")
    await async_wait_recording_done(hass)

    out = await async_fetch_outages(hass, EID, time.time() + 1)

    assert out is not None
    assert out["count_24h"] == 1
    assert out["count_7d"] == 1
    assert out["ongoing"] is False


async def test_fetch_outages_without_history_is_none(recorder_mock, hass: HomeAssistant) -> None:
    await async_wait_recording_done(hass)
    assert await async_fetch_outages(hass, "binary_sensor.never_seen", time.time()) is None
