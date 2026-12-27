"""Contract keys of the private heating map (docs/modules/heating.md).

Every key is ``<payload section>.<field>`` of ``homebrain/heating/get``; the entity /
statistics id is ``heating_<section>_<field>``. ``kind`` is ``num`` (float), ``bool`` or
``clock`` (PLC clock parts: in the payload, but no entity – they change every minute).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final


@dataclass(frozen=True)
class KeySpec:
    kind: str = "num"
    unit: str | None = "°C"
    device_class: str | None = "temperature"
    label: str = ""


_T = KeySpec()


def _b(device_class: str | None, label: str) -> KeySpec:
    return KeySpec("bool", None, device_class, label)


def _n(unit: str | None, device_class: str | None, label: str) -> KeySpec:
    return KeySpec("num", unit, device_class, label)


def _t(label: str) -> KeySpec:
    return KeySpec("num", "°C", "temperature", label)


KEYS: Final[dict[str, KeySpec]] = {
    # mode
    "mode.winter": _b(None, "Zimní režim"),
    "mode.auto_season": _b(None, "Automatické léto/zima"),
    "mode.setback_active": _b(None, "Útlum aktivní"),
    "mode.main_switch": _b("power", "Hlavní vypínač"),
    "mode.heating_enabled": _b(None, "Topení domu povoleno"),
    "mode.winter_limit": _n("°C", "temperature", "Mez zimy (venku)"),
    "mode.summer_limit": _n("°C", "temperature", "Mez léta (venku)"),
    "mode.cooling_enabled": _b(None, "Chlazení povoleno"),
    "mode.cooling": _b(None, "Chlazení"),
    "mode.hdo_low_tariff": _b(None, "HDO nízký tarif"),
    # house
    "house.ref_temp": _t("Referenční místnost"),
    "house.ref_target": _t("Referenční místnost – žádaná"),
    "house.ref_target_effective": _t("Referenční místnost – žádaná aktuální"),
    "house.hysteresis": _n("°C", None, "Hystereze místnosti"),
    "house.attic_temp": _t("Podkroví"),
    "house.circuit_on": _b("running", "Topný okruh domu"),
    "house.mixing_valve_pct": _n("%", None, "Směšovací ventil – otevření"),
    "house.supply_temp": _t("Teplota do topného okruhu"),
    "house.setback_drop": _n("°C", None, "Útlum – pokles"),
    "house.setback_drop_alt": _n("°C", None, "Útlum – pokles (druhý registr)"),
    # heat pump
    "heat_pump.compressor_on": _b("running", "Kompresor"),
    "heat_pump.condenser_out": _t("Výstup z kondenzátoru"),
    "heat_pump.return_temp": _t("Zpátečka do TČ"),
    "heat_pump.collector_in": _t("Z kolektoru"),
    "heat_pump.collector_out": _t("Do kolektoru"),
    "heat_pump.primary_prerun": _b("running", "Předběh primáru"),
    "heat_pump.discharge_temp": _t("Výtlak – teplota"),
    "heat_pump.discharge_bar": _n("bar", "pressure", "Výtlak – tlak"),
    "heat_pump.suction_temp": _t("Sání – teplota"),
    "heat_pump.suction_bar": _n("bar", "pressure", "Sání – tlak"),
    "heat_pump.motohours": _n("h", "duration", "Motohodiny kompresoru"),
    "heat_pump.motominutes": _n("min", None, "Motominuty kompresoru"),
    # tank (AKN)
    "tank.top": _t("Nádrž nahoře"),
    "tank.bottom": _t("Nádrž dole"),
    "tank.target": _t("Nádrž – žádaná"),
    "tank.hysteresis": _n("°C", None, "Nádrž – hystereze"),
    "tank.curve_target": _t("Nádrž – žádaná z ekvitermu"),
    # domestic hot water
    "dhw.temp": _t("Teplá voda"),
    "dhw.target": _t("Teplá voda – žádaná"),
    "dhw.hysteresis": _n("°C", None, "Teplá voda – hystereze"),
    "dhw.valve_to_dhw": _b(None, "Ventil na teplou vodu"),
    # outdoor
    "outdoor.temp": _t("Venkovní teplota"),
    # pumps
    "pumps.heating": _b("running", "Čerpadlo topení"),
    "pumps.secondary": _b("running", "Čerpadlo sekundáru"),
    "pumps.circulation": _b("running", "Cirkulace"),
    # backup heater (never shown as running unless the owner maps a confirmed output)
    "backup_heater.on": _b("running", "Záložní ohřev"),
    # fault summaries (single lamps go to the ``faults`` list of the map)
    "faults.fatal": _b("problem", "Fatální chyba"),
    "faults.compressor_block": _b("problem", "Blokace kompresoru"),
    "curve.weather_comp": _b(None, "Nádrž podle ekvitermu"),
    "curve.constant_target": _n("°C", "temperature", "Konstantní cíl nádrže"),
    "curve.min_water": _n("°C", "temperature", "Minimální teplota topné vody"),
    # heating curve (4 points)
    **{
        f"curve.p{i}_{part}": _n("°C", None, f"Ekviterm bod {i} – {name}")
        for i in range(1, 5)
        for part, name in (("outdoor", "venku"), ("water", "voda"))
    },
    # extras (side circuits – mapping lives outside the repo)
    "extras.solar_temp": _t("Solární kolektor"),
    "extras.solar_pump": _b("running", "Solár – čerpadlo"),
    "extras.solar_enabled": _b("power", "Solár"),
    "extras.solar_pump_pct": _n("%", None, "Solár – výkon čerpadla"),
    "extras.pool_temp": _t("Bazén – zpátečka"),
    "extras.pool_heating_pump": _b("running", "Bazén – čerpadlo natápění"),
    "extras.pool_filter_pump": _b("running", "Bazén – filtrace"),
    "extras.pool_filter_enabled": _b("power", "Bazén – filtrace povolena"),
    "extras.pool_filter_program_active": _b(None, "Bazén – program filtrace právě běží"),
    "extras.pool_heating_enabled": _b("power", "Bazén – natápění povoleno"),
    "extras.pool_auto": _b(None, "Bazén – automatický režim"),
    "extras.pool_target": _t("Bazén – žádaná"),
    "extras.fish_temp": _t("Rybárna – teplota vzduchu"),
    "extras.fish_target": _t("Rybárna – žádaná teplota vzduchu"),
    "extras.fish_hysteresis": _n("°C", None, "Rybárna – hystereze"),
    "extras.fish_heating_on": _b(None, "Rybárna – vytápění zapnuto"),
    "extras.fish_valve_open": _b("opening", "Rybárna – ventil topení otevřen"),
    "extras.fish_water_temp": _t("Rybárna – teplota vody"),
    "extras.fish_water_target": _t("Rybárna – žádaná teplota vody"),
    "extras.fish_water_hysteresis": _n("°C", None, "Rybárna – hystereze vody"),
    "extras.fish_water_heating_on": _b(None, "Rybárna – ohřev vody zapnut"),
    # Historical key name (kept: private maps and entity unique_ids use it). The signal is the
    # circulator "topení" that also feeds the lower air heater, not the water heating.
    "extras.fish_water_heating_running": _b(
        "running", "Rybárna – čerpadlo topení a dolní jednotka"
    ),
    # PLC clock (drift hint only; no entity)
    "plc.clock_hour": KeySpec("clock", None, None, "Hodiny regulace – hodina"),
    "plc.clock_minute": KeySpec("clock", None, None, "Hodiny regulace – minuta"),
}

# Derived entities that are not read from the PLC (always present when Topení is set up).
DERIVED: Final[dict[str, KeySpec]] = {
    "compressor_runtime_h": _n("h", "duration", "Kompresor dnes – hodiny"),
    "compressor_starts": _n(None, None, "Kompresor dnes – starty"),
    "energy_kwh": _n("kWh", "energy", "Spotřeba TČ dnes"),
    "house_circuit_runtime_h": _n("h", "duration", "Topný okruh dnes – hodiny"),
    "pumps_heating_runtime_h": _n("h", "duration", "Čerpadlo topení dnes – hodiny"),
}
COUNTER_KEYS: Final = frozenset(DERIVED)
RUNTIME_SOURCES: Final = {
    "house_circuit_runtime_h": "house.circuit_on",
    "pumps_heating_runtime_h": "pumps.heating",
}
ACTIVITIES: Final = (
    "off",
    "dhw_only",
    "idle",
    "heating_tank",
    "heating_dhw",
    "house_circuit",
    "cooling",
    "fault",
    "blocked_hdo",
)


def object_id(key: str) -> str:
    """``tank.bottom`` → ``tank_bottom`` (history/import key and entity suffix)."""
    return key.replace(".", "_")


def key_from_object_id(oid: str) -> str | None:
    """Reverse :func:`object_id` for contract and derived keys (``None`` when unknown)."""
    if oid in DERIVED:
        return oid
    if oid in KEYS:
        return oid
    for key in KEYS:
        if object_id(key) == oid:
            return key
    return None


def spec_of(key: str) -> KeySpec | None:
    return KEYS.get(key) or DERIVED.get(key)
