"""Exercise the Server IPP snapshot and hourly history with synthetic registry data."""

from hashlib import sha256

import pytest
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.server.printers import (
    build_printers,
    printer_history,
    printer_history_entities,
)
from custom_components.homebrain.server.ws import async_snapshot


@pytest.fixture
def printer(hass):
    """Create one mock IPP entry per printer with arbitrary sensor entity IDs."""

    def create(name, custom_name=None):
        config = MockConfigEntry(domain="ipp")
        config.add_to_hass(hass)
        device_registry = dr.async_get(hass)
        device = device_registry.async_get_or_create(
            config_entry_id=config.entry_id,
            identifiers={("ipp", config.entry_id)},
            name=name,
            model="Color LaserJet Pro MFP 3302",
        )
        if custom_name:
            device_registry.async_update_device(device.id, name_by_user=custom_name)
        registry = er.async_get(hass)

        def sensor(key, value=None, *, translation=None, label=None, disabled=False, **attrs):
            entity = registry.async_get_or_create(
                "sensor",
                "ipp",
                f"{config.entry_id}_{key}",
                config_entry=config,
                device_id=device.id,
                translation_key=translation,
                original_name=label,
                suggested_object_id="synteticky_udaj",
                disabled_by=er.RegistryEntryDisabler.INTEGRATION if disabled else None,
            )
            if value is not None:
                hass.states.async_set(entity.entity_id, value, attrs)
            return entity.entity_id

        return sha256(device.id.encode()).hexdigest(), sensor

    return create


async def test_no_printer(hass):
    assert build_printers(hass) == []
    assert printer_history_entities(hass, "missing") == {}


async def test_snapshot_ips_and_supply_verdict(hass, printer):
    printer_id, sensor = printer("Zkušební IPP", "Tiskárna Pracovna")
    sensor(
        "opaque_state",
        "printing",
        translation="printer",
        serial="TEST0001",
        state_message="Probíhá tisk.",
        info="Vývojové zařízení",
        command_set="PDF,PCL, PDF",
        uri_supported="invalid,ipps://printer.example:631/ipp/print",
    )
    sensor(
        "marker_2",
        "8",
        translation="marker",
        label="Cyan Toner",
        marker_type="toner-cartridge",
        marker_low_level=8,
        marker_high_level=100,
    )
    sensor("marker_1", "70", label="Unlabelled", marker_low_level=10)
    sensor("marker_3", None, label="Yellow")
    total = sensor("impressions_completed", "1240")
    sensor("opaque_mono", "920", translation="impressions_completed_monochrome")
    sensor("impressions_completed_full_color", "320")
    sensor("uptime", "2026-01-01T10:00:00+00:00", disabled=True)

    other_id, other = printer("Druhá tiskárna")
    other("printer", "unavailable", serial="TEST0002")
    other("impressions_completed", "unknown")
    other("marker_0", "unavailable", label="Black Cartridge", marker_low_level=10)

    snapshot = await async_snapshot(hass, use_api=False)
    cards = {card["id"]: card for card in snapshot["printers"]}
    assert set(cards) == {printer_id, other_id}
    card = cards[printer_id]
    assert card["name"] == "Tiskárna Pracovna"
    assert card["state"] == "printing"
    assert card["message"] == "Probíhá tisk."
    assert card["info"]["serial"] == "0001"
    assert card["info"]["host"] == "printer.example"
    assert card["info"]["formats"] == ["PDF", "PCL"]
    assert card["counters"] == {"total": 1240, "mono": 920, "color": 320}
    assert card["uptime"] is None
    assert card["low"] is True
    assert [toner["color"] for toner in card["toners"]] == ["neutral", "cyan"]
    assert card["toners"][1] == {
        "id": "marker_2",
        "color": "cyan",
        "label": "Azurová",
        "level": 8,
        "type": "toner-cartridge",
        "low": 8,
        "high": 100,
        "is_low": True,
    }
    assert cards[other_id]["state"] is None
    assert cards[other_id]["info"]["serial"] is None
    assert cards[other_id]["counters"] == {"total": None}
    assert cards[other_id]["toners"][0]["level"] is None
    assert cards[other_id]["low"] is False
    assert snapshot["verdict"]["reasons"] == [
        {
            "kind": "printer_supply",
            "label": "Azurová",
            "value": 8,
            "level": "warning",
            "supply_type": "toner-cartridge",
            "target": f"server-printer-{printer_id}",
        }
    ]
    assert printer_history_entities(hass, printer_id)["total"] == total
    assert "mono" not in printer_history_entities(hass, other_id)


async def test_missing_printer_state_and_enabled_uptime(hass, printer):
    _, sensor = printer("Tiskárna")
    sensor("printer")
    sensor("impressions_completed")
    sensor("uptime", "2026-01-01T10:00:00+00:00")

    [card] = build_printers(hass)
    assert card["state"] is None
    assert card["toners"] == []
    assert card["counters"] == {}
    assert card["uptime"] == "2026-01-01T10:00:00+00:00"


def test_history_uses_counter_sum_across_reset():
    hour = 3600
    day = 24 * hour
    end = 50 * day
    entities = {
        "total": "sensor.demo_total",
        "color": "sensor.demo_color",
        "marker_0": "sensor.demo_toner",
    }
    stats = {
        "sensor.demo_total": [
            {"start": end - 30 * day - hour, "sum": 100, "state": 1450},
            {"start": end - 7 * day - hour, "sum": 200, "state": 1550},
            {"start": end - hour, "sum": 242, "state": 42},
        ],
        "sensor.demo_color": [{"start": end - hour, "sum": 3}],
        "sensor.demo_toner": [{"start": end - hour, "mean": 8}],
    }

    history = printer_history(entities, stats, end)
    assert history["hours"] == 720
    assert history["pages"] == {
        "days_7": {"total": 42, "color": None},
        "days_30": {"total": 142, "color": None},
    }
    assert history["series"]["marker_0"] == [[end - hour, 8]]
    assert history["series"]["total"][-1] == [end - hour, 242]
