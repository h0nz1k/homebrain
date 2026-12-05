"""Síť – internetová brána (SNMP/ping entity bindings): unit tests.

All entity_ids and sensor values are synthetic.  No real IPs or hostnames.
Tests cover: not configured, healthy, gateway down, packet loss warn/crit,
latency warn, unit normalisation (Mbit/s, kB/s, d, MB), unavailable entities,
uptime info, options-flow save, translation keys, summary roll-up.
"""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.network import rules
from custom_components.homebrain.network.gateway import (
    _to_bps,
    _to_bytes,
    _to_uptime_s,
    build_gateway,
)

NOW = 1_800_000_000.0
ROOT = Path(__file__).resolve().parents[2]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_state(hass: HomeAssistant, entity_id: str, state: str, attrs: dict | None = None):
    hass.states.async_set(entity_id, state, attrs or {})


def _opts(**fields) -> dict:
    """Build a gateway options dict with the given entity bindings."""
    return {k: v for k, v in fields.items() if v is not None}


# ---------------------------------------------------------------------------
# build_gateway – not configured
# ---------------------------------------------------------------------------


def test_not_configured_returns_configured_false(hass: HomeAssistant):
    """When no entities are bound the feature is off."""
    result = build_gateway(hass, {}, now=NOW)
    assert result == {"configured": False}


def test_not_configured_name_only_is_still_off(hass: HomeAssistant):
    """Name alone does not activate the feature (no entity keys)."""
    result = build_gateway(hass, {"name": "MyRouter"}, now=NOW)
    assert result == {"configured": False}


# ---------------------------------------------------------------------------
# build_gateway – healthy
# ---------------------------------------------------------------------------


def test_healthy_gateway(hass: HomeAssistant):
    """All entities present and healthy → status ok, problems empty."""
    _make_state(hass, "binary_sensor.gw_reachable", "on")
    _make_state(hass, "sensor.gw_latency", "10", {"unit_of_measurement": "ms"})
    _make_state(hass, "sensor.gw_loss", "0.5", {"unit_of_measurement": "%"})
    _make_state(
        hass,
        "sensor.gw_wan_down",
        "50",
        {"unit_of_measurement": "Mbit/s"},
    )
    opts = {
        "reachable": "binary_sensor.gw_reachable",
        "latency": "sensor.gw_latency",
        "packet_loss": "sensor.gw_loss",
        "wan_down": "sensor.gw_wan_down",
    }
    result = build_gateway(hass, opts, now=NOW)
    assert result["configured"] is True
    assert result["status"] == "ok"
    assert result["reachable"] is True
    assert result["latency_ms"] == 10.0
    assert result["packet_loss_pct"] == 0.5
    assert result["wan_down_bps"] == pytest.approx(50_000_000.0)
    assert result["problems"] == []


# ---------------------------------------------------------------------------
# build_gateway – ping down → crit
# ---------------------------------------------------------------------------


def test_gateway_down_crit(hass: HomeAssistant):
    """Reachable off → crit 'Brána nedostupná'."""
    _make_state(hass, "binary_sensor.gw_wan_down", "off")
    opts = {"reachable": "binary_sensor.gw_wan_down"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["configured"] is True
    assert result["status"] == "crit"
    assert result["reachable"] is False
    assert any(p["level"] == "crit" and "nedostupná" in p["text"] for p in result["problems"])


# ---------------------------------------------------------------------------
# build_gateway – packet loss
# ---------------------------------------------------------------------------


def test_packet_loss_warn(hass: HomeAssistant):
    """packet_loss >= threshold → warn, text contains rounded value."""
    _make_state(hass, "sensor.gw_loss", "6.3", {"unit_of_measurement": "%"})
    opts = {"packet_loss": "sensor.gw_loss", "packet_loss_warn_pct": 5}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "warn"
    texts = [p["text"] for p in result["problems"]]
    assert any("Ztráta paketů" in t for t in texts)


def test_packet_loss_crit(hass: HomeAssistant):
    """packet_loss >= 4 × threshold → crit."""
    _make_state(hass, "sensor.gw_loss", "21", {"unit_of_measurement": "%"})
    opts = {"packet_loss": "sensor.gw_loss", "packet_loss_warn_pct": 5}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "crit"
    assert any(p["level"] == "crit" for p in result["problems"])


def test_packet_loss_below_threshold_ok(hass: HomeAssistant):
    """packet_loss < threshold → ok."""
    _make_state(hass, "sensor.gw_loss", "2", {"unit_of_measurement": "%"})
    opts = {"packet_loss": "sensor.gw_loss"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "ok"
    assert result["problems"] == []


# ---------------------------------------------------------------------------
# build_gateway – latency warn
# ---------------------------------------------------------------------------


def test_latency_warn(hass: HomeAssistant):
    """latency >= threshold → warn."""
    _make_state(hass, "sensor.gw_lat", "75", {"unit_of_measurement": "ms"})
    opts = {"latency": "sensor.gw_lat", "latency_warn_ms": 50}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "warn"
    assert any(p["text"] == "Odezva routeru 75 ms, limit 50 ms" for p in result["problems"])


def test_latency_below_threshold_ok(hass: HomeAssistant):
    _make_state(hass, "sensor.gw_lat", "30", {"unit_of_measurement": "ms"})
    opts = {"latency": "sensor.gw_lat", "latency_warn_ms": 50}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "ok"


# ---------------------------------------------------------------------------
# build_gateway – unit normalisation
# ---------------------------------------------------------------------------


def test_speed_normalisation_mbit():
    """50 Mbit/s → 50 000 000 bit/s."""
    bps = _to_bps("50", {"unit_of_measurement": "Mbit/s"})
    assert bps == pytest.approx(50_000_000.0)


def test_speed_normalisation_kb_per_s():
    """1024 kB/s → 1 024 × 8 000 = 8 192 000 bit/s."""
    bps = _to_bps("1024", {"unit_of_measurement": "kB/s"})
    assert bps == pytest.approx(8_192_000.0)


def test_speed_normalisation_mb_per_s():
    """10 MB/s → 80 000 000 bit/s."""
    bps = _to_bps("10", {"unit_of_measurement": "MB/s"})
    assert bps == pytest.approx(80_000_000.0)


def test_uptime_normalisation_days():
    """2 d → 172 800 s."""
    s = _to_uptime_s("2", {"unit_of_measurement": "d"}, NOW)
    assert s == pytest.approx(172_800.0)


def test_uptime_normalisation_hours():
    """3 h → 10 800 s."""
    s = _to_uptime_s("3", {"unit_of_measurement": "h"}, NOW)
    assert s == pytest.approx(10_800.0)


def test_uptime_normalisation_minutes():
    s = _to_uptime_s("30", {"unit_of_measurement": "min"}, NOW)
    assert s == pytest.approx(1_800.0)


def test_memory_normalisation_mb():
    """512 MB → 512 000 000 bytes."""
    b = _to_bytes("512", {"unit_of_measurement": "MB"})
    assert b == pytest.approx(512_000_000.0)


def test_memory_normalisation_mib():
    """512 MiB → 512 × 1 048 576 bytes."""
    b = _to_bytes("512", {"unit_of_measurement": "MiB"})
    assert b == pytest.approx(512 * 1_048_576.0)


def test_speed_no_unit_treated_as_bps():
    """Missing unit → 1× multiplier (assume bit/s)."""
    bps = _to_bps("1000", {})
    assert bps == pytest.approx(1000.0)


# ---------------------------------------------------------------------------
# build_gateway – all entities unavailable
# ---------------------------------------------------------------------------


def test_all_entities_unavailable(hass: HomeAssistant):
    """All bound entities unavailable → unknown + warn problem."""
    _make_state(hass, "binary_sensor.gw_reachable", "unavailable")
    _make_state(hass, "sensor.gw_lat", "unavailable")
    opts = {
        "reachable": "binary_sensor.gw_reachable",
        "latency": "sensor.gw_lat",
    }
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "unknown"
    assert any("nejsou k dispozici" in p["text"] for p in result["problems"])


def test_partial_unavailable_uses_available(hass: HomeAssistant):
    """When only some entities are unavailable, use the available ones."""
    _make_state(hass, "binary_sensor.gw_reachable", "on")
    _make_state(hass, "sensor.gw_lat", "unavailable")
    opts = {
        "reachable": "binary_sensor.gw_reachable",
        "latency": "sensor.gw_lat",
    }
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "ok"
    assert result["reachable"] is True
    assert result["latency_ms"] is None


# ---------------------------------------------------------------------------
# build_gateway – uptime info (no verdict change)
# ---------------------------------------------------------------------------


def test_uptime_info_does_not_change_ok_verdict(hass: HomeAssistant):
    """Uptime < 1h adds info problem but keeps status ok."""
    _make_state(hass, "sensor.gw_uptime", "1800", {"unit_of_measurement": "s"})
    opts = {"uptime": "sensor.gw_uptime"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "ok"
    assert result["uptime_s"] == pytest.approx(1800.0)
    assert any(p["level"] == "info" and "restartovala" in p["text"] for p in result["problems"])


def test_uptime_over_one_hour_no_info(hass: HomeAssistant):
    _make_state(hass, "sensor.gw_uptime", "7200", {"unit_of_measurement": "s"})
    opts = {"uptime": "sensor.gw_uptime"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["problems"] == []


# ---------------------------------------------------------------------------
# gateway_rules
# ---------------------------------------------------------------------------


def test_gateway_rules_not_configured():
    """rules.gateway_rules returns [] when feature is off."""
    snap = {"gateway": {"configured": False}}
    assert rules.gateway_rules(snap, NOW) == []


def test_gateway_rules_no_key():
    snap = {}
    assert rules.gateway_rules(snap, NOW) == []


def test_gateway_rules_crit_problem():
    snap = {
        "gateway": {
            "configured": True,
            "name": "Testovací brána",
            "problems": [{"level": "crit", "text": "Brána nedostupná"}],
        }
    }
    out = rules.gateway_rules(snap, NOW)
    assert len(out) == 1
    assert out[0]["severity"] == "critical"
    assert out[0]["rule"] == "gateway_down"
    assert out[0]["target"] == {"kind": "gateway", "id": "gateway"}


def test_gateway_rules_warn_loss():
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "warn", "text": "Ztráta paketů 7.0 %"}],
        }
    }
    out = rules.gateway_rules(snap, NOW)
    assert out[0]["severity"] == "warning"
    assert out[0]["rule"] == "gateway_packet_loss"


def test_gateway_rules_info_restarted():
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "info", "text": "Brána se nedávno restartovala"}],
        }
    }
    out = rules.gateway_rules(snap, NOW)
    assert out[0]["severity"] == "info"
    assert out[0]["rule"] == "gateway_restarted"


# ---------------------------------------------------------------------------
# rules.evaluate integration – gateway problems roll into verdict
# ---------------------------------------------------------------------------


def test_evaluate_includes_gateway_crit():
    """rules.evaluate picks up gateway_rules → crit problem in result."""
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "crit", "text": "Brána nedostupná"}],
        }
    }
    problems = rules.evaluate(snap, NOW)
    crit = [p for p in problems if p["rule"] == "gateway_down"]
    assert crit, "gateway_down problem missing from evaluate()"
    assert crit[0]["severity"] == "critical"


def test_summary_rolls_up_gateway_crit():
    """summary reports problem/headline from gateway crit when it is the worst issue."""
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "crit", "text": "Brána nedostupná"}],
        }
    }
    problems = rules.evaluate(snap, NOW)
    s = rules.summary(snap, problems)
    assert s["status"] == "problem"
    assert s["headline"] == "Brána nedostupná"


def test_summary_ok_when_no_gateway_problems():
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [],
        }
    }
    problems = rules.evaluate(snap, NOW)
    s = rules.summary(snap, problems)
    assert s["status"] == "ok"


def test_summary_info_does_not_become_problem():
    """Info-level uptime problem must not change summary to 'problem'."""
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "info", "text": "Brána se nedávno restartovala"}],
        }
    }
    problems = rules.evaluate(snap, NOW)
    s = rules.summary(snap, problems)
    assert s["status"] == "ok"


# ---------------------------------------------------------------------------
# Options flow – network_gateway step
# ---------------------------------------------------------------------------


async def test_options_flow_network_gateway_saves_under_network_key(hass: HomeAssistant):
    """Gateway step saves under network.gateway; existing network keys survive."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={
            "network": {
                "gateway_label": "Můj router",
                "important": [],
            }
        },
    )
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.MENU
    assert "network_gateway" in result["menu_options"]

    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "network_gateway"}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "network_gateway"

    with patch("custom_components.homebrain.async_setup_entry"):
        result = await hass.config_entries.options.async_configure(
            result["flow_id"],
            {
                "reachable": "binary_sensor.gw_reachable",
                "latency": "sensor.gw_latency",
                "latency_warn_ms": 75,
                "packet_loss_warn_pct": 3,
            },
        )
        await hass.async_block_till_done()

    assert result["type"] is FlowResultType.CREATE_ENTRY
    net = result["data"]["network"]
    # Existing keys preserved
    assert net["gateway_label"] == "Můj router"
    assert net["important"] == []
    # New gateway key
    gw = net["gateway"]
    assert gw["reachable"] == "binary_sensor.gw_reachable"
    assert gw["latency"] == "sensor.gw_latency"
    assert gw["latency_warn_ms"] == 75
    assert gw["packet_loss_warn_pct"] == 3


async def test_options_flow_gateway_clear_removes_key(hass: HomeAssistant):
    """Submitting empty form clears network.gateway without touching other keys."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={},
        options={
            "network": {
                "gateway_label": "Router",
                "gateway": {"reachable": "binary_sensor.gw_reachable"},
            }
        },
    )
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "network_gateway"}
    )
    with patch("custom_components.homebrain.async_setup_entry"):
        result = await hass.config_entries.options.async_configure(result["flow_id"], {})
        await hass.async_block_till_done()

    assert result["type"] is FlowResultType.CREATE_ENTRY
    net = result["data"]["network"]
    assert "gateway" not in net
    assert net["gateway_label"] == "Router"


async def test_options_flow_gateway_no_other_network_opts(hass: HomeAssistant):
    """Gateway step works even when no network options exist yet."""
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "network_gateway"}
    )
    with patch("custom_components.homebrain.async_setup_entry"):
        result = await hass.config_entries.options.async_configure(
            result["flow_id"],
            {"reachable": "binary_sensor.gw_wan_down"},
        )
        await hass.async_block_till_done()

    assert result["type"] is FlowResultType.CREATE_ENTRY
    gw = result["data"]["network"]["gateway"]
    assert gw["reachable"] == "binary_sensor.gw_wan_down"


# ---------------------------------------------------------------------------
# Translation keys: strings.json / cs.json / en.json stay in sync
# ---------------------------------------------------------------------------


def _translation_step_keys(path: Path) -> set[str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return set((data.get("options") or {}).get("step", {}).keys())


def _menu_keys(path: Path) -> set[str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return set(
        ((data.get("options") or {}).get("step") or {})
        .get("init", {})
        .get("menu_options", {})
        .keys()
    )


STRINGS = ROOT / "custom_components/homebrain/strings.json"
CS = ROOT / "custom_components/homebrain/translations/cs.json"
EN = ROOT / "custom_components/homebrain/translations/en.json"


def test_network_gateway_step_in_strings_json():
    assert "network_gateway" in _translation_step_keys(STRINGS)


def test_network_gateway_step_in_cs_json():
    assert "network_gateway" in _translation_step_keys(CS)


def test_network_gateway_step_in_en_json():
    assert "network_gateway" in _translation_step_keys(EN)


def test_network_gateway_menu_in_strings_json():
    assert "network_gateway" in _menu_keys(STRINGS)


def test_network_gateway_menu_in_cs_json():
    assert "network_gateway" in _menu_keys(CS)


def test_network_gateway_menu_in_en_json():
    assert "network_gateway" in _menu_keys(EN)


# ---------------------------------------------------------------------------
# build_gateway – scope A: internet entities
# ---------------------------------------------------------------------------


def test_internet_down_crit_when_gateway_up(hass: HomeAssistant):
    """Gateway reachable but internet_reachable off → crit 'Internet nefunguje, router odpovídá'."""
    _make_state(hass, "binary_sensor.gw_reach", "on")
    _make_state(hass, "binary_sensor.inet_reach", "off")
    opts = {
        "reachable": "binary_sensor.gw_reach",
        "internet_reachable": "binary_sensor.inet_reach",
    }
    result = build_gateway(hass, opts, now=NOW)
    assert result["configured"] is True
    assert result["status"] == "crit"
    texts = [p["text"] for p in result["problems"]]
    assert any("Internet nefunguje" in t for t in texts)
    assert not any("Brána nedostupná" in t for t in texts)


def test_gateway_down_no_extra_internet_problem(hass: HomeAssistant):
    """When gateway is down, no additional internet problem is raised."""
    _make_state(hass, "binary_sensor.gw_reach", "off")
    _make_state(hass, "binary_sensor.inet_reach", "off")
    opts = {
        "reachable": "binary_sensor.gw_reach",
        "internet_reachable": "binary_sensor.inet_reach",
    }
    result = build_gateway(hass, opts, now=NOW)
    crits = [p for p in result["problems"] if p["level"] == "crit"]
    assert len(crits) == 1
    assert "nedostupná" in crits[0]["text"]


def test_internet_latency_warn(hass: HomeAssistant):
    """internet_latency >= internet_latency_warn_ms → warn 'Latence internetu'."""
    _make_state(hass, "sensor.inet_lat", "150", {"unit_of_measurement": "ms"})
    opts = {"internet_latency": "sensor.inet_lat", "internet_latency_warn_ms": 100}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "warn"
    assert any("Internet odpovídá pomalu" in p["text"] for p in result["problems"])


def test_internet_latency_below_threshold_ok(hass: HomeAssistant):
    _make_state(hass, "sensor.inet_lat", "50", {"unit_of_measurement": "ms"})
    opts = {"internet_latency": "sensor.inet_lat", "internet_latency_warn_ms": 100}
    result = build_gateway(hass, opts, now=NOW)
    assert result["status"] == "ok"


def test_public_ip_in_internet_sub_dict(hass: HomeAssistant):
    """public_ip entity state appears in gateway['internet']['public_ip']."""
    _make_state(hass, "sensor.pub_ip", "203.0.113.1")
    opts = {"public_ip": "sensor.pub_ip"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["configured"] is True
    assert result["internet"]["public_ip"] == "203.0.113.1"


def test_internet_sub_dict_always_present(hass: HomeAssistant):
    """internet sub-dict is included even when no internet entities are bound."""
    _make_state(hass, "binary_sensor.gw_r", "on")
    opts = {"reachable": "binary_sensor.gw_r"}
    result = build_gateway(hass, opts, now=NOW)
    assert "internet" in result
    assert result["internet"] == {"reachable": None, "latency_ms": None, "public_ip": None}


def test_gateway_rules_internet_down():
    """gateway_rules maps 'Internet nefunguje' → gateway_internet_down."""
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "crit", "text": "Internet nefunguje (brána odpovídá)"}],
        }
    }
    out = rules.gateway_rules(snap, NOW)
    assert out[0]["rule"] == "gateway_internet_down"
    assert out[0]["severity"] == "critical"
    assert out[0]["title"] == "Výpadek internetu"


def test_gateway_rules_internet_down_with_ongoing_outage():
    """The problem title and advice use the recorded start in Czech local time."""
    start = 1782792780  # 2026-06-30 06:13 in Europe/Prague
    snap = {
        "gateway": {
            "configured": True,
            "problems": [{"level": "crit", "text": "Internet nefunguje, router odpovídá"}],
            "outages": {"ongoing": True, "last_start": start},
        }
    }
    (problem,) = rules.gateway_rules(snap, start + 40 * 60)
    assert problem["title"] == "Výpadek internetu od 06:13"
    assert "Výpadek trvá už 40 min" in problem["fix"]


def test_gateway_rules_internet_latency():
    """gateway_rules maps 'Latence internetu' → gateway_internet_latency."""
    snap = {
        "gateway": {
            "configured": True,
            "name": "Brána",
            "problems": [{"level": "warn", "text": "Latence internetu 150 ms"}],
        }
    }
    out = rules.gateway_rules(snap, NOW)
    assert out[0]["rule"] == "gateway_internet_latency"
    assert out[0]["severity"] == "warning"


# ---------------------------------------------------------------------------
# build_gateway – scope C: plan percentages
# ---------------------------------------------------------------------------


def test_wan_down_pct_computed(hass: HomeAssistant):
    """wan_down_pct = wan_down_bps / (plan_down_mbps * 1e6) * 100."""
    _make_state(hass, "sensor.gw_wan_down", "50", {"unit_of_measurement": "Mbit/s"})
    opts = {"wan_down": "sensor.gw_wan_down", "plan_down_mbps": 100}
    result = build_gateway(hass, opts, now=NOW)
    assert result["wan_down_pct"] == pytest.approx(50.0)


def test_wan_up_pct_computed(hass: HomeAssistant):
    _make_state(hass, "sensor.gw_wan_up", "10", {"unit_of_measurement": "Mbit/s"})
    opts = {"wan_up": "sensor.gw_wan_up", "plan_up_mbps": 20}
    result = build_gateway(hass, opts, now=NOW)
    assert result["wan_up_pct"] == pytest.approx(50.0)


def test_wan_down_pct_none_without_plan(hass: HomeAssistant):
    """wan_down_pct is None when plan is not set."""
    _make_state(hass, "sensor.gw_wan_down", "50", {"unit_of_measurement": "Mbit/s"})
    opts = {"wan_down": "sensor.gw_wan_down"}
    result = build_gateway(hass, opts, now=NOW)
    assert result["wan_down_pct"] is None
    assert "plan_down_mbps" not in result


def test_chart_metadata_uses_configured_thresholds_and_exact_tariffs(hass: HomeAssistant):
    """Chart references remain available when live WAN percentages are zero or missing."""
    _make_state(hass, "sensor.gw_wan_down", "0", {"unit_of_measurement": "Mbit/s"})
    _make_state(hass, "sensor.gw_wan_up", "unavailable", {"unit_of_measurement": "kB/s"})
    result = build_gateway(
        hass,
        {
            "wan_down": "sensor.gw_wan_down",
            "wan_up": "sensor.gw_wan_up",
            "latency": "sensor.gw_lat",
            "internet_latency": "sensor.inet_lat",
            "plan_down_mbps": 100,
            "plan_up_mbps": 20,
            "latency_warn_ms": 75,
            "internet_latency_warn_ms": 125,
        },
        now=NOW,
    )
    assert result["wan_down_pct"] == 0
    assert result["wan_up_pct"] is None
    assert result["plan_down_mbps"] == 100
    assert result["plan_up_mbps"] == 20
    assert result["wan_down_history_bps_factor"] == 1_000_000
    assert result["wan_up_history_bps_factor"] == 8_000
    assert result["latency_warn_ms"] == 75
    assert result["internet"]["latency_warn_ms"] == 125


# ---------------------------------------------------------------------------
# build_gateway – scope E: speedtest sub-dict
# ---------------------------------------------------------------------------


def test_speedtest_sub_dict_present(hass: HomeAssistant):
    """speedtest sub-dict is present when at least one speedtest entity is bound."""
    _make_state(hass, "sensor.st_down", "100", {"unit_of_measurement": "Mbit/s"})
    opts = {"speedtest_down": "sensor.st_down"}
    result = build_gateway(hass, opts, now=NOW)
    assert "speedtest" in result
    st = result["speedtest"]
    assert st["down_bps"] == pytest.approx(100_000_000.0)
    assert st["up_bps"] is None
    assert st["ping_ms"] is None


def test_speedtest_absent_when_not_configured(hass: HomeAssistant):
    """speedtest key is absent when no speedtest entity is configured."""
    _make_state(hass, "binary_sensor.gw_r", "on")
    opts = {"reachable": "binary_sensor.gw_r"}
    result = build_gateway(hass, opts, now=NOW)
    assert "speedtest" not in result


def test_speedtest_all_fields(hass: HomeAssistant):
    """All three speedtest fields are populated correctly."""
    _make_state(hass, "sensor.st_down", "200", {"unit_of_measurement": "Mbit/s"})
    _make_state(hass, "sensor.st_up", "50", {"unit_of_measurement": "Mbit/s"})
    _make_state(hass, "sensor.st_ping", "12.5")
    opts = {
        "speedtest_down": "sensor.st_down",
        "speedtest_up": "sensor.st_up",
        "speedtest_ping": "sensor.st_ping",
    }
    result = build_gateway(hass, opts, now=NOW)
    st = result["speedtest"]
    assert st["down_bps"] == pytest.approx(200_000_000.0)
    assert st["up_bps"] == pytest.approx(50_000_000.0)
    assert st["ping_ms"] == pytest.approx(12.5)
    assert st["at"] is not None  # ISO timestamp


def test_gateway_fix_internet_down_depends_on_outage_length() -> None:
    """Advice says 'call the ISP now' once an ongoing outage lasts >= 15 min."""
    from custom_components.homebrain.network.rules import _gateway_fix

    now = 1_000_000.0
    long = _gateway_fix("gateway_internet_down", {"ongoing": True, "last_start": now - 2400}, now)
    assert "Výpadek trvá už 40 min" in long
    short = _gateway_fix("gateway_internet_down", {"ongoing": True, "last_start": now - 300}, now)
    assert "potrvá déle než 15 minut" in short
    assert "potrvá déle než 15 minut" in _gateway_fix("gateway_internet_down", {}, now)
