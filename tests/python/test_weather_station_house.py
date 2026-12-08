"""Tests for the secondary house outdoor temperature binding (weather_temperature_house).

Covers: value present, Fahrenheit → Celsius conversion, out-of-range rejection,
missing binding → key absent from station values.
"""

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from custom_components.homebrain.weather.station import STATION_KEYS, read_station


def _now(hass: HomeAssistant):
    return dt_util.utcnow()


def _bindings_with_house() -> dict[str, str]:
    return {
        "weather_temperature": "sensor.demo_outdoor_t",
        "weather_temperature_house": "sensor.demo_house_probe",
    }


async def test_house_probe_key_in_station_keys():
    """STATION_KEYS must declare weather_temperature_house → t_house."""
    entry = STATION_KEYS["weather_temperature_house"]
    output_key, kind, valid_range = entry
    assert output_key == "t_house"
    assert kind == "temp"
    assert valid_range == (-40, 45)


async def test_house_probe_value_celsius(hass: HomeAssistant, freezer):
    """Celsius value within range → v is the parsed float, qc ok."""
    freezer.move_to("2026-10-31T18:00:00+00:00")
    hass.states.async_set(
        "sensor.demo_house_probe",
        "-9.7",
        {"unit_of_measurement": "°C"},
    )
    station = read_station(hass, _bindings_with_house(), _now(hass))
    t_house = station["values"]["t_house"]
    assert t_house["v"] == -9.7
    assert "range" not in t_house["qc"]
    assert "unparsable" not in t_house["qc"]


async def test_house_probe_fahrenheit_conversion(hass: HomeAssistant, freezer):
    """Fahrenheit input is converted to Celsius (10 °F ≈ −12,2 °C)."""
    freezer.move_to("2026-10-31T18:00:00+00:00")
    hass.states.async_set(
        "sensor.demo_house_probe",
        "50.0",  # 50 °F = 10 °C
        {"unit_of_measurement": "°F"},
    )
    station = read_station(hass, _bindings_with_house(), _now(hass))
    t_house = station["values"]["t_house"]
    assert t_house["v"] == 10.0
    assert "range" not in t_house["qc"]


async def test_house_probe_out_of_range_rejected(hass: HomeAssistant, freezer):
    """Value outside (−40, 45) is rejected: v=null, qc=['range']."""
    freezer.move_to("2026-10-31T18:00:00+00:00")
    hass.states.async_set(
        "sensor.demo_house_probe",
        "80.0",  # 80 °C is outside valid range
        {"unit_of_measurement": "°C"},
    )
    station = read_station(hass, _bindings_with_house(), _now(hass))
    t_house = station["values"]["t_house"]
    assert t_house["v"] is None
    assert "range" in t_house["qc"]


async def test_house_probe_missing_binding(hass: HomeAssistant, freezer):
    """When weather_temperature_house is not bound, t_house is absent from station values."""
    freezer.move_to("2026-10-31T18:00:00+00:00")
    hass.states.async_set(
        "sensor.demo_outdoor_t",
        "5.0",
        {"unit_of_measurement": "°C"},
    )
    bindings_no_house = {"weather_temperature": "sensor.demo_outdoor_t"}
    station = read_station(hass, bindings_no_house, _now(hass))
    assert "t_house" not in station["values"]
