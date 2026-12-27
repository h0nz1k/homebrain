"""Roboti settings sheet (#272): binding keys and domains of the robot settings entities."""

from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.bindings import get_bindings
from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.robots.config import ROBOT_BINDING_KEYS, ROBOT_KEY_DOMAINS

SETTINGS_KEYS = (
    "volume",
    "do_not_disturb",
    "dnd_start",
    "dnd_end",
    "child_lock",
    "dust_collection",
)


def test_new_settings_binding_keys():
    for key in SETTINGS_KEYS:
        assert key in ROBOT_KEY_DOMAINS, f"Missing key: {key}"
    assert ROBOT_KEY_DOMAINS["dnd_start"] == "time"
    assert ROBOT_KEY_DOMAINS["dnd_end"] == "time"
    for slot in (1, 2, 3):
        for key in SETTINGS_KEYS:
            assert f"robot{slot}_{key}" in ROBOT_BINDING_KEYS


def test_settings_bindings_keep_only_matching_domains():
    entry = MockConfigEntry(
        domain=DOMAIN,
        options={
            "bindings": {
                "robots": {
                    "robot1_vacuum": "vacuum.robot_a",
                    "robot1_volume": "number.robot_a_volume",
                    "robot1_do_not_disturb": "switch.robot_a_dnd",
                    "robot1_dnd_start": "time.robot_a_dnd_start",
                    "robot1_dnd_end": "sensor.robot_a_dnd_end",  # wrong domain
                    "robot1_child_lock": "switch.robot_a_child_lock",
                    "robot1_dust_collection": "select.robot_a_dust",
                }
            }
        },
    )
    assert get_bindings(entry)["robots"] == {
        "robot1_vacuum": "vacuum.robot_a",
        "robot1_volume": "number.robot_a_volume",
        "robot1_do_not_disturb": "switch.robot_a_dnd",
        "robot1_dnd_start": "time.robot_a_dnd_start",
        "robot1_child_lock": "switch.robot_a_child_lock",
        "robot1_dust_collection": "select.robot_a_dust",
    }
