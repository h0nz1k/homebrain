"""Topení: the regulation's fault log + emergency counters (optional map sections, read-only).

Every address, page, label and value here is synthetic.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from aiohttp.test_utils import TestServer
from heating_fake_plc import EXAMPLE_MAP, PASSWORD, USER, FakePlc, write_map
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.heating import poller as poller_mod
from custom_components.homebrain.heating.changes import ChangeLog, format_change_line
from custom_components.homebrain.heating.client import parse_value
from custom_components.homebrain.heating.mapfile import parse_map
from custom_components.homebrain.heating.model import (
    DayCounters,
    build_payload,
    plc_seconds_to_utc,
    resolve,
)

PAGE = 90
# 2026-11-22 03:46:00 on the PLC clock (no zone) = 02:46 UTC with offset 60 min
T_NOV = int(datetime(2026, 11, 22, 3, 46, tzinfo=UTC).timestamp())
T_OCT = int(datetime(2026, 10, 2, 14, 5, tzinfo=UTC).timestamp())

SECTIONS = f"""
faults:
  - {{key: f_03, page: 8, var: R7100.0, label: "Porucha napájení"}}
  - {{key: f_7, page: 8, var: R7100.1, label: "Nízký tlak sání"}}
  - {{key: low_flow, page: 8, var: R7100.2, label: "Bez čísla"}}
fault_history:
  page: {PAGE}
  entries:
    - {{time: R9000, code: R9100}}
    - {{time: R9004, code: R9101}}
    - {{time: R9008, code: R9102}}
    - {{time: R9012, code: R9103}}
fault_counters:
  - {{key: max_discharge, label: "MAX tlak výtlačných par", page: {PAGE}, var: R9200}}
  - {{key: min_suction, label: "MIN T sacích par < −8 °C", page: {PAGE}, var: R9202}}
"""


def _page(**override: str) -> dict[str, str]:
    values = {
        "__R9000_LREAL_.0f": str(T_OCT),
        "__R9100_USINT_d": "7",
        "__R9004_LREAL_.0f": "0",
        "__R9101_USINT_d": "0",  # empty slot
        "__R9008_LREAL_.0f": f"{T_NOV}.000000",
        "__R9102_USINT_d": "3",
        "__R9012_LREAL_.0f": str(T_NOV - 3600),
        "__R9103_USINT_d": "17",  # no f_17 lamp in the map
        "__R9200_INT_d": "2",
        "__R9202_INT_d": "0",
    }
    values.update(override)
    return values


def _resolve(text: str = SECTIONS, page: dict[str, str] | None = None):
    hmap = parse_map(text)
    return hmap, resolve(hmap, {PAGE: _page() if page is None else page})


def test_client_parses_lreal_and_usint():
    assert parse_value("LREAL", f"{T_NOV}.000000") == pytest.approx(T_NOV)
    assert parse_value("LREAL", "1.7638E+09") == pytest.approx(1.7638e9)
    assert parse_value("USINT", "21") == 21
    assert isinstance(parse_value("USINT", "021"), int)
    assert parse_value("INT", "3") == 3


def test_map_sections_parse_and_pages():
    hmap = parse_map(SECTIONS)
    assert hmap.warnings == []
    assert hmap.fault_history is not None
    assert hmap.fault_history.page == PAGE
    assert hmap.fault_history.entries[0] == ("R9000", "R9100")
    assert [c.key for c in hmap.fault_counters] == ["max_discharge", "min_suction"]
    assert hmap.fault_counters[1].label == "MIN T sacích par < −8 °C"
    assert PAGE in hmap.needed_pages()


def test_old_map_without_sections_is_unchanged():
    hmap = parse_map(EXAMPLE_MAP)
    assert hmap.fault_history is None and hmap.fault_counters == []
    assert hmap.warnings == ["unknown key 'something.unknown' ignored"]  # as before
    res = resolve(hmap, {})
    assert res.fault_history is None and res.fault_counters is None
    payload = build_payload(
        res, DayCounters(), source="ok", updated_at=None, now=datetime.now(UTC), stale=False
    )
    assert payload["fault_history"] is None and payload["fault_counters"] is None


def test_bad_sections_only_warn():
    hmap = parse_map(
        """
fault_history: {page: 90, entries: [{time: R9000}]}
fault_counters:
  - {key: "Bad Key", page: 90, var: R9200}
  - {key: ok, page: 90, var: R9202}
  - {key: ok, page: 90, var: R9204}
  - {key: no_var, page: 90}
"""
    )
    assert hmap.fault_history is None
    assert [c.key for c in hmap.fault_counters] == ["ok"]
    assert len(hmap.warnings) == 4
    assert parse_map("fault_counters: nope").warnings == [
        "'fault_counters' ignored: expected a list"
    ]


def test_history_newest_first_offset_empty_and_unknown_code():
    _hmap, res = _resolve()
    rows = res.fault_history
    assert [r["code"] for r in rows] == [3, 17, 7]  # empty slot (code 0) dropped
    assert rows[0] == {
        "ts": "2026-11-22T02:46:00+00:00",  # PLC 03:46 at UTC+1 → 02:46 UTC
        "code": 3,
        "label": "Porucha napájení",  # code 3 ↔ key f_03
    }
    assert rows[1]["label"] == "Porucha č. 17"
    assert rows[2]["label"] == "Nízký tlak sání"  # key f_7 (no zero padding) also matches


def test_history_offset_from_map():
    text = "plc_utc_offset_minutes: 120\n" + SECTIONS
    _hmap, res = _resolve(text)
    assert res.fault_history[0]["ts"] == "2026-11-22T01:46:00+00:00"
    assert plc_seconds_to_utc(T_NOV, 60) == datetime(2026, 11, 22, 2, 46, tzinfo=UTC)
    for garbage in (None, True, 0, -5, float("nan"), float("inf"), 9e12):
        assert plc_seconds_to_utc(garbage, 60) is None


def test_history_unreadable_time_sorts_last_and_page_missing_is_none():
    _hmap, res = _resolve(page=_page(**{"__R9008_LREAL_.0f": "0"}))
    assert res.fault_history[-1] == {"ts": None, "code": 3, "label": "Porucha napájení"}
    _hmap, res = _resolve(page=_page(**{f"__R91{i:02d}_USINT_d": "0" for i in range(4)}))
    assert res.fault_history == []
    hmap = parse_map(SECTIONS)
    assert resolve(hmap, {}).fault_history is None  # page not read → unknown, not "no faults"
    assert resolve(hmap, {}).fault_counters is None


def test_counters_payload():
    hmap, res = _resolve(page=_page(**{"__R9202_INT_d": "-1"}))
    assert res.fault_counters == [
        {"key": "max_discharge", "label": "MAX tlak výtlačných par", "value": 2},
        {"key": "min_suction", "label": "MIN T sacích par < −8 °C", "value": None},
    ]
    payload = build_payload(
        res, DayCounters(), source="ok", updated_at=None, now=datetime.now(UTC), stale=False
    )
    assert payload["fault_counters"] == res.fault_counters
    assert [r["code"] for r in payload["fault_history"]] == [3, 17, 7]


def test_change_log_records_new_rows_and_grown_counters_only():
    now = datetime(2026, 11, 22, 12, 0, tzinfo=UTC)
    log = ChangeLog()
    _hmap, res = _resolve()
    detect = log.detect
    kw = {"late": False}
    assert (
        detect(
            now,
            {},
            set(),
            [],
            fault_history=res.fault_history,
            fault_counters=res.fault_counters,
            **kw,
        )
        == []
    )
    # unchanged → nothing
    assert (
        detect(
            now,
            {},
            set(),
            [],
            fault_history=res.fault_history,
            fault_counters=res.fault_counters,
            **kw,
        )
        == []
    )
    # new fault row + counter 2 → 3; the other counter unreadable (kept, not logged)
    t_new = T_NOV + 2 * 3600
    _hmap, res2 = _resolve(
        page=_page(
            **{
                "__R9004_LREAL_.0f": str(t_new),
                "__R9101_USINT_d": "7",
                "__R9200_INT_d": "3",
                "__R9202_INT_d": "-1",
            }
        )
    )
    entries = detect(
        now + timedelta(minutes=1),
        {},
        set(),
        [],
        fault_history=res2.fault_history,
        fault_counters=res2.fault_counters,
        **kw,
    )
    lines = sorted(format_change_line(e) for e in entries)
    assert lines == [
        "MAX tlak výtlačných par: 2 → 3",
        "Nová porucha v historii regulace: Nízký tlak sání",
    ]
    assert {e.key for e in entries} == {"fault_history", "fault_counter:max_discharge"}
    # counter reset (3 → 0) and a vanished row are not logged; the baseline follows
    _hmap, res3 = _resolve(page=_page(**{"__R9200_INT_d": "0"}))
    assert (
        detect(
            now + timedelta(minutes=2),
            {},
            set(),
            [],
            fault_history=res3.fault_history,
            fault_counters=res3.fault_counters,
            **kw,
        )
        == []
    )
    assert log.last_values["fault_counter:max_discharge"] == 0
    assert log.last_values["fault_counter:min_suction"] == 0
    # page unreadable → baseline kept, nothing logged; persists through the store blob
    assert detect(now, {}, set(), [], fault_history=None, fault_counters=None, **kw) == []
    restored = ChangeLog.from_dict(log.as_dict())
    assert restored.last_values["fault_history"] == log.last_values["fault_history"]
    assert len(restored.entries) == 2


def test_change_log_seeds_sections_added_to_an_existing_baseline():
    now = datetime(2026, 11, 22, 12, 0, tzinfo=UTC)
    log = ChangeLog()
    assert log.detect(now, {}, set(), [], late=False) == []  # baselined before the map change
    _hmap, res = _resolve()
    assert (
        log.detect(
            now,
            {},
            set(),
            [],
            late=True,
            fault_history=res.fault_history,
            fault_counters=res.fault_counters,
        )
        == []
    )
    assert log.last_values["fault_counter:max_discharge"] == 2


# --- poller + entities (fake PLC over localhost) --------------------------------------------


@pytest.fixture
async def plc(socket_enabled):
    fake = FakePlc()
    fake.pages[PAGE] = _page()
    server = TestServer(fake.app, host="127.0.0.1")
    await server.start_server()
    fake.url = str(server.make_url("")).rstrip("/")
    yield fake
    await server.close()


@pytest.fixture(autouse=True)
def fast_poller():
    with (
        patch.object(poller_mod, "AUTOSTART", False),
        patch.object(poller_mod, "SPACING", 0.01),
    ):
        yield


async def _setup(hass: HomeAssistant, plc, map_text: str):
    entry = MockConfigEntry(
        domain=DOMAIN,
        options={
            "heating": {
                "url": plc.url,
                "username": USER,
                "password": PASSWORD,
                "map_path": map_text,
                "poll_interval": 30,
            }
        },
    )
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return hass.data[DOMAIN]["heating"]


def _map_without_faults() -> str:
    head, _sep, _tail = EXAMPLE_MAP.partition("\nfaults:")
    return head


async def test_poller_sensors_and_payload(hass: HomeAssistant, plc, tmp_path):
    text = _map_without_faults() + SECTIONS
    poller = await _setup(hass, plc, write_map(tmp_path / "map.yaml", text))
    assert poller.map.warnings == ["unknown key 'something.unknown' ignored"]
    await poller.async_poll_once()
    await hass.async_block_till_done()
    assert f"/PAGE{PAGE}.XML" in [p for _, _, p in plc.log]
    assert plc.posts() == ["/syswww/LOGIN.XML"]  # read-only: the login form is the only POST

    last = hass.states.get("sensor.heating_last_fault")
    assert last.state == "Porucha napájení"
    assert last.attributes["time"] == "2026-11-22T02:46:00+00:00"
    assert last.attributes["code"] == 3
    counter = hass.states.get("sensor.heating_fault_counter_max_discharge")
    assert counter.state == "2"
    assert counter.attributes["state_class"] == "total_increasing"
    assert counter.attributes["friendly_name"] == "MAX tlak výtlačných par"
    assert hass.states.get("sensor.heating_fault_counter_min_suction").state == "0"

    payload = poller.payload()
    assert [r["code"] for r in payload["fault_history"]] == [3, 17, 7]
    assert payload["fault_counters"][0]["value"] == 2

    # counter grows → change log entry, no notification service involved
    plc.pages[PAGE]["__R9200_INT_d"] = "3"
    poller._due.clear()  # noqa: SLF001 - force a full poll
    await poller.async_poll_once()
    await hass.async_block_till_done()
    assert hass.states.get("sensor.heating_fault_counter_max_discharge").state == "3"
    assert [(c["key"], c["old"], c["new"]) for c in poller.changes()] == [
        ("fault_counter:max_discharge", 2, 3)
    ]


async def test_poller_old_map_has_no_fault_history_entities(hass: HomeAssistant, plc, tmp_path):
    poller = await _setup(hass, plc, write_map(tmp_path / "map.yaml"))
    await poller.async_poll_once()
    await hass.async_block_till_done()
    assert f"/PAGE{PAGE}.XML" not in [p for _, _, p in plc.log]
    assert hass.states.get("sensor.heating_last_fault") is None
    assert not [s for s in hass.states.async_entity_ids() if "fault_counter" in s]
    assert poller.payload()["fault_history"] is None
