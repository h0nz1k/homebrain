"""Config flow for HomeBrain."""

from typing import Any

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers import selector

from .agents.rules import BINDING_KEY as AGENTS_BINDING
from .agents.rules import MONITOR_URL as AGENTS_MONITOR_URL
from .agents.rules import OPTION as AGENTS_OPTION
from .bindings import binding_domains, get_bindings, validate_binding
from .communication.config import DEFAULT as COMM_DEFAULT
from .communication.config import OPTION as COMM_OPTION
from .communication.config import validate as validate_communication
from .const import BINDING_MODULES, DOMAIN, MEALS_DISPLAY, MEALS_DISPLAY_MODES, PANEL_TITLE
from .energy.binding_suggestions import suggest_energy_binding
from .energy.pv_forecast import OPTION_KEY as PV_OPTION_KEY
from .heating.advisor import ATTIC_COMFORT, DESIGN_TEMP, LOOKBACK_YEARS
from .heating.poller import (
    CONF_HEATING,
    DEFAULT_INTERVAL,
    DEFAULT_MAP_PATH,
    MAX_INTERVAL,
    MIN_INTERVAL,
)
from .modules import CONF_DISABLED_MODULES, MODULES, disabled_modules
from .network.unifi_client import UnifiAuthError, UnifiConfig, UnifiError
from .network.unifi_poller import async_validate_unifi
from .network.unifi_source import (
    SOURCE_HA,
    SOURCE_MANUAL,
    SOURCE_OFF,
    UnifiSource,
    ha_unifi_entries,
)
from .people.model import AUTO as PEOPLE_AUTO
from .people.model import COLORS as PEOPLE_COLORS
from .people.model import CONF_PEOPLE
from .robots.config import (
    CONF_ROBOTS,
    ROBOT_SLOTS,
    ROTATIONS,
    clean_rotation,
    clean_text,
    slot_keys,
    slot_settings,
    valid_image,
)
from .robots.discovery import discover_bindings, discover_floor, missing_bindings
from .roles import (
    ACCESS_LEVELS,
    ACCESS_MODULE_ORDER,
    ASSIGNABLE_ROLES,
    CONF_ROLES,
    access_overview,
    with_user_access,
)
from .server.rules import BACKUP_MAX_AGE, BACKUP_MAX_AGE_DAYS, BACKUP_MAX_AGE_RANGE, GUEST_DISKS
from .server.rules import OPTION as SERVER_OPTION
from .today import coffee

UNIFI_OPTION_KEY = "network_unifi"
OPTIONS_FLOW_MODULES = ("waste", "energy", "family", "recipes")
# Extra menu steps that are not entity bindings.
OPTIONS_FLOW_EXTRA = (
    "energy_pv",
    *(f"robots_{slot}" for slot in ROBOT_SLOTS),
    "network_unifi",
    "network_gateway",
    "heating",
    "server",
    "agents",
    "modules",
    "meals",
    "coffee",
    "people",
    "roles",
    "communication",
)
# „none“ in the roles step removes the mapping (the user falls back to guest = no access).
ROLE_NONE = "none"
# Order shown in the roles step (most common first).
ASSIGNABLE_ROLES_ORDER = ("adult", "child", "kiosk", "custom", "guest")
# „Podle role“: no per-user override for the module.
ACCESS_BY_ROLE = "role"


class HomeBrainConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Set up a single HomeBrain instance."""

    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> "HomeBrainOptionsFlow":
        """Create the options flow."""
        return HomeBrainOptionsFlow()

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Confirm setup without requiring configuration fields."""
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if user_input is not None:
            return self.async_create_entry(title=PANEL_TITLE, data={})
        return self.async_show_form(step_id="user", data_schema=vol.Schema({}))


class HomeBrainOptionsFlow(config_entries.OptionsFlow):
    """Configure module entity bindings, one step per module."""

    def __init__(self) -> None:
        """Remember per robot slot which vacuum was already offered its discovered entities."""
        self._prefilled: dict[int, str] = {}
        self._people: dict[str, Any] = {}
        self._access_user = ""
        self._access_role = ""
        self._people_entities: list[str] = []

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Choose which module bindings to edit."""
        # Only modules with an options step; weather bindings are not edited here (yet).
        return self.async_show_menu(
            step_id="init", menu_options=[*OPTIONS_FLOW_MODULES, *OPTIONS_FLOW_EXTRA]
        )

    async def async_step_communication(self, user_input=None) -> FlowResult:
        """Routing settings as an object; HA retains all endpoint bindings locally."""
        errors = {}
        if user_input is not None:
            try:
                value = validate_communication(user_input[COMM_OPTION])
            except (vol.Invalid, TypeError, ValueError):
                errors["base"] = "invalid_communication"
            else:
                return self.async_create_entry(
                    title="", data={**self.config_entry.options, COMM_OPTION: value}
                )
        current = (user_input or {}).get(
            COMM_OPTION, self.config_entry.options.get(COMM_OPTION, COMM_DEFAULT)
        )
        return self.async_show_form(
            step_id="communication",
            errors=errors,
            data_schema=vol.Schema(
                {vol.Required(COMM_OPTION, default=current): selector.ObjectSelector()}
            ),
        )

    async def async_step_waste(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Select optional waste sensors and calendar."""
        return self._bindings_step("waste", user_input)

    async def async_step_energy(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Select optional energy sensors (power, daily energy, battery, spot price)."""
        return self._bindings_step("energy", user_input)

    async def async_step_family(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Select the family/school calendars and the shared shopping list (todo)."""
        return self._bindings_step("family", user_input)

    async def async_step_recipes(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Kitchen tablet media session sensor + optional airfryer entities (by domain)."""
        return self._bindings_step("recipes", user_input)

    async def async_step_energy_pv(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """PV system parameters for the forecast fallback and the advice; all optional."""
        current = self.config_entry.options.get(PV_OPTION_KEY) or {}
        fields = {
            "pv_kwp": (0.01, 100, 0.01, "kWp"),
            "pv_tilt": (0, 90, 1, "°"),
            "pv_azimuth": (-180, 180, 1, "°"),
            "inverter_ac_limit_kw": (0.1, 100, 0.1, "kW"),
            "battery_capacity_kwh": (0.1, 500, 0.1, "kWh"),
            "export_limit_kw": (0, 100, 0.1, "kW"),
        }
        if user_input is not None:
            options = {**self.config_entry.options}
            values = {
                key: float(user_input[key])
                for key in fields
                if user_input.get(key) not in (None, "")
            }
            if values:
                options[PV_OPTION_KEY] = values
            else:
                options.pop(PV_OPTION_KEY, None)
            return self.async_create_entry(title="", data=options)

        def number(lo: float, hi: float, step: float, unit: str) -> selector.NumberSelector:
            return selector.NumberSelector(
                selector.NumberSelectorConfig(
                    min=lo,
                    max=hi,
                    step=step,
                    unit_of_measurement=unit,
                    mode=selector.NumberSelectorMode.BOX,
                )
            )

        schema = vol.Schema(
            {
                vol.Optional(key, description={"suggested_value": current.get(key)}): number(*cfg)
                for key, cfg in fields.items()
            }
        )
        return self.async_show_form(step_id="energy_pv", data_schema=schema)

    async def async_step_network_unifi(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Optional direct read-only UniFi connection (V2): which account to use.

        Default = the account of HA's own UniFi integration (exactly one entry, no manual
        credentials). Only ``source`` + ``entry_id`` are stored – never HA's password.
        """
        current = self.config_entry.options.get(UNIFI_OPTION_KEY) or {}
        entries = ha_unifi_entries(self.hass)
        errors: dict[str, str] = {}
        if user_input is not None:
            choice = user_input.get("source")
            options = {**self.config_entry.options}
            if choice == SOURCE_MANUAL:
                return await self.async_step_network_unifi_manual()
            if choice == SOURCE_OFF:
                options[UNIFI_OPTION_KEY] = {"source": SOURCE_OFF}
                return self.async_create_entry(title="", data=options)
            entry_id = user_input.get("entry_id") or (
                entries[0].entry_id if len(entries) == 1 else None
            )
            cfg = UnifiSource(SOURCE_HA, entry_id=entry_id).resolve(self.hass)
            if cfg is None:
                errors["base"] = "unifi_source_missing"
            else:
                try:
                    await async_validate_unifi(self.hass, cfg)
                except UnifiAuthError:
                    errors["base"] = "invalid_auth"
                except UnifiError:
                    errors["base"] = "cannot_connect"
                else:
                    options[UNIFI_OPTION_KEY] = {"source": SOURCE_HA, "entry_id": entry_id}
                    return self.async_create_entry(title="", data=options)

        kind = current.get("source") or (
            SOURCE_MANUAL if current.get("url") else SOURCE_HA if len(entries) == 1 else None
        )
        if kind is None:
            kind = SOURCE_HA if entries else SOURCE_MANUAL
        choices = ([SOURCE_HA] if entries else []) + [SOURCE_MANUAL, SOURCE_OFF]
        fields: dict[Any, Any] = {
            vol.Required("source", default=kind if kind in choices else choices[0]): (
                selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=choices,
                        mode=selector.SelectSelectorMode.LIST,
                        translation_key="network_unifi_source",
                    )
                )
            )
        }
        if entries:
            picked = current.get("entry_id")
            ids = [e.entry_id for e in entries]
            fields[vol.Optional("entry_id", default=picked if picked in ids else ids[0])] = (
                selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=[
                            selector.SelectOptionDict(value=e.entry_id, label=e.title or e.entry_id)
                            for e in entries
                        ]
                    )
                )
            )
        return self.async_show_form(
            step_id="network_unifi", data_schema=vol.Schema(fields), errors=errors
        )

    async def async_step_network_unifi_manual(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """HomeBrain's own read-only UniFi account (manual credentials, optional)."""
        current = self.config_entry.options.get(UNIFI_OPTION_KEY) or {}
        if current.get("source") not in (None, SOURCE_MANUAL):
            current = {}
        errors: dict[str, str] = {}
        if user_input is not None:
            options = {**self.config_entry.options}
            url = str(user_input.get("url") or "").strip().rstrip("/")
            if not url:
                options[UNIFI_OPTION_KEY] = {"source": SOURCE_OFF}
                return self.async_create_entry(title="", data=options)
            values = {
                "source": SOURCE_MANUAL,
                "url": url,
                "site": str(user_input.get("site") or "default").strip(),
                "username": str(user_input.get("username") or "").strip(),
                # an empty password field keeps the stored one (it is never shown back)
                "password": user_input.get("password") or current.get("password") or "",
                "verify_ssl": bool(user_input.get("verify_ssl", False)),
            }
            if not url.startswith(("http://", "https://")):
                errors["url"] = "invalid_url"
            elif not values["username"] or not values["password"]:
                errors["base"] = "invalid_auth"
            else:
                try:
                    await async_validate_unifi(self.hass, UnifiConfig.from_options(values))
                except UnifiAuthError:
                    errors["base"] = "invalid_auth"
                except UnifiError:
                    errors["base"] = "cannot_connect"
                else:
                    options[UNIFI_OPTION_KEY] = values
                    return self.async_create_entry(title="", data=options)
            current = {**values, "password": ""}

        schema = vol.Schema(
            {
                vol.Optional(
                    "url", description={"suggested_value": current.get("url", "")}
                ): selector.TextSelector(selector.TextSelectorConfig(type="url")),
                vol.Optional(
                    "site", default=current.get("site") or "default"
                ): selector.TextSelector(),
                vol.Optional(
                    "username", description={"suggested_value": current.get("username", "")}
                ): selector.TextSelector(),
                vol.Optional("password"): selector.TextSelector(
                    selector.TextSelectorConfig(type="password")
                ),
                vol.Optional(
                    "verify_ssl", default=bool(current.get("verify_ssl", False))
                ): selector.BooleanSelector(),
            }
        )
        return self.async_show_form(
            step_id="network_unifi_manual",
            data_schema=schema,
            errors=errors,
        )

    async def async_step_network_gateway(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Optional SNMP/ping entity bindings for the LAN gateway (router outside UniFi).

        All fields are optional.  Saving with every field empty clears the gateway binding.
        Options are stored under entry.options['network']['gateway'] without touching other
        network keys (UniFi, guest, important list, gateway_label).
        """
        net_opts: dict[str, Any] = dict(self.config_entry.options.get("network") or {})
        current: dict[str, Any] = dict(net_opts.get("gateway") or {})

        if user_input is not None:
            gw: dict[str, Any] = {}
            for key in (
                # Brána
                "reachable",
                "latency",
                "packet_loss",
                "wan_down",
                "wan_up",
                "uptime",
                "memory_free",
                "load",
                # Internet (scope A)
                "internet_reachable",
                "internet_latency",
                "public_ip",
                # Data counters (scope D)
                "wan_in_total",
                "wan_out_total",
                # Speedtest (scope E)
                "speedtest_down",
                "speedtest_up",
                "speedtest_ping",
            ):
                if val := user_input.get(key):
                    gw[key] = val
            if name := str(user_input.get("name") or "").strip():
                gw["name"] = name
            # Only persist thresholds when at least one sensor entity is configured.
            if gw:
                for num_key in (
                    "latency_warn_ms",
                    "packet_loss_warn_pct",
                    # Internet threshold (scope A)
                    "internet_latency_warn_ms",
                    # Plan speeds (scope C)
                    "plan_down_mbps",
                    "plan_up_mbps",
                ):
                    if (val := user_input.get(num_key)) is not None:
                        gw[num_key] = val
                net_opts["gateway"] = gw
            else:
                net_opts.pop("gateway", None)
            options = {**self.config_entry.options, "network": net_opts}
            return self.async_create_entry(title="", data=options)

        schema = vol.Schema(
            {
                vol.Optional(
                    "name",
                    description={"suggested_value": current.get("name", "")},
                ): selector.TextSelector(),
                # --- Brána ---
                vol.Optional(
                    "reachable",
                    description={"suggested_value": current.get("reachable")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["binary_sensor"])),
                vol.Optional(
                    "latency",
                    description={"suggested_value": current.get("latency")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "packet_loss",
                    description={"suggested_value": current.get("packet_loss")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "wan_down",
                    description={"suggested_value": current.get("wan_down")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "wan_up",
                    description={"suggested_value": current.get("wan_up")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "uptime",
                    description={"suggested_value": current.get("uptime")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "memory_free",
                    description={"suggested_value": current.get("memory_free")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "load",
                    description={"suggested_value": current.get("load")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "latency_warn_ms",
                    default=current.get("latency_warn_ms", 50),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=1,
                        max=5000,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="ms",
                    )
                ),
                vol.Optional(
                    "packet_loss_warn_pct",
                    default=current.get("packet_loss_warn_pct", 5),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="%",
                    )
                ),
                # --- Internet (scope A) ---
                vol.Optional(
                    "internet_reachable",
                    description={"suggested_value": current.get("internet_reachable")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["binary_sensor"])),
                vol.Optional(
                    "internet_latency",
                    description={"suggested_value": current.get("internet_latency")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "public_ip",
                    description={"suggested_value": current.get("public_ip")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "internet_latency_warn_ms",
                    default=current.get("internet_latency_warn_ms", 100),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=1,
                        max=5000,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="ms",
                    )
                ),
                # --- Linka a data (scope C) ---
                vol.Optional(
                    "plan_down_mbps",
                    description={"suggested_value": current.get("plan_down_mbps")},
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0.1,
                        max=100_000,
                        step=0.1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="Mbit/s",
                    )
                ),
                vol.Optional(
                    "plan_up_mbps",
                    description={"suggested_value": current.get("plan_up_mbps")},
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0.1,
                        max=100_000,
                        step=0.1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="Mbit/s",
                    )
                ),
                vol.Optional(
                    "wan_in_total",
                    description={"suggested_value": current.get("wan_in_total")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "wan_out_total",
                    description={"suggested_value": current.get("wan_out_total")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                # --- Speedtest (scope E) ---
                vol.Optional(
                    "speedtest_down",
                    description={"suggested_value": current.get("speedtest_down")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "speedtest_up",
                    description={"suggested_value": current.get("speedtest_up")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
                vol.Optional(
                    "speedtest_ping",
                    description={"suggested_value": current.get("speedtest_ping")},
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain=["sensor"])),
            }
        )
        return self.async_show_form(step_id="network_gateway", data_schema=schema)

    async def async_step_heating(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Topení: Tecomat PLC web (read-only), private variable map, poll interval.

        The password is never shown back; an empty field keeps the stored one. Saving does not
        contact the PLC (the poller reports auth problems as a repair issue). Clearing the URL
        switches the module's PLC reading off.
        """
        current = self.config_entry.options.get(CONF_HEATING) or {}
        default_map = self.hass.config.path(DEFAULT_MAP_PATH)
        errors: dict[str, str] = {}
        if user_input is not None:
            options = {**self.config_entry.options}
            url = str(user_input.get("url") or "").strip().rstrip("/")
            if not url:
                options.pop(CONF_HEATING, None)
                return self.async_create_entry(title="", data=options)
            values = {
                "url": url,
                "username": str(user_input.get("username") or "").strip(),
                "password": user_input.get("password") or current.get("password") or "",
                "map_path": str(user_input.get("map_path") or default_map).strip(),
                "poll_interval": int(user_input.get("poll_interval") or DEFAULT_INTERVAL),
                "alert_recipient": str(user_input.get("alert_recipient") or "").strip(),
                "advisor_lookback_years": user_input.get("advisor_lookback_years", LOOKBACK_YEARS),
                "advisor_thermal_kw": user_input.get("advisor_thermal_kw"),
                "advisor_design_temp": user_input.get("advisor_design_temp", DESIGN_TEMP),
                "advisor_attic_comfort": user_input.get("advisor_attic_comfort", ATTIC_COMFORT),
            }
            if not url.startswith(("http://", "https://")):
                errors["url"] = "invalid_url"
            elif not values["username"] or not values["password"]:
                errors["base"] = "invalid_auth"
            else:
                options[CONF_HEATING] = values
                return self.async_create_entry(title="", data=options)
            current = {**values, "password": ""}

        schema = vol.Schema(
            {
                vol.Optional(
                    "url", description={"suggested_value": current.get("url", "")}
                ): selector.TextSelector(selector.TextSelectorConfig(type="url")),
                vol.Optional(
                    "username", description={"suggested_value": current.get("username", "")}
                ): selector.TextSelector(),
                vol.Optional("password"): selector.TextSelector(
                    selector.TextSelectorConfig(type="password")
                ),
                vol.Optional(
                    "map_path", default=current.get("map_path") or default_map
                ): selector.TextSelector(),
                vol.Optional(
                    "poll_interval", default=int(current.get("poll_interval") or DEFAULT_INTERVAL)
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=MIN_INTERVAL,
                        max=MAX_INTERVAL,
                        step=5,
                        unit_of_measurement="s",
                        mode=selector.NumberSelectorMode.BOX,
                    )
                ),
                vol.Optional(
                    "alert_recipient",
                    description={"suggested_value": current.get("alert_recipient", "")},
                ): selector.TextSelector(),
                vol.Optional(
                    "advisor_lookback_years",
                    default=current.get("advisor_lookback_years", LOOKBACK_YEARS),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(min=1, max=LOOKBACK_YEARS, step=1)
                ),
                vol.Optional(
                    "advisor_thermal_kw",
                    description={"suggested_value": current.get("advisor_thermal_kw")},
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0.1,
                        step=0.1,
                        unit_of_measurement="kW",
                        mode=selector.NumberSelectorMode.BOX,
                    )
                ),
                vol.Optional(
                    "advisor_design_temp", default=current.get("advisor_design_temp", DESIGN_TEMP)
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        step=0.1, unit_of_measurement="°C", mode=selector.NumberSelectorMode.BOX
                    )
                ),
                vol.Optional(
                    "advisor_attic_comfort",
                    default=current.get("advisor_attic_comfort", ATTIC_COMFORT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        step=0.1, unit_of_measurement="°C", mode=selector.NumberSelectorMode.BOX
                    )
                ),
            }
        )
        return self.async_show_form(step_id="heating", data_schema=schema, errors=errors)

    async def async_step_server(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Server: Proxmox backup age limit + optional guest-disk sensor assignment per VM."""
        from homeassistant.helpers import device_registry as dr
        from homeassistant.helpers import entity_registry as er

        from .server.proxmox import _GUEST, PROXMOX

        def proxmox_vms() -> list[tuple[int, str]]:
            """Return [(vmid, name)] for each registered PVE VM, sorted by vmid."""
            entries = self.hass.config_entries.async_entries(PROXMOX)
            if not entries:
                return []
            entry_id = entries[0].entry_id
            prefix = f"{entry_id}_"
            reg = er.async_get(self.hass)
            devices_reg = dr.async_get(self.hass)
            vms: dict[int, str] = {}
            for ent in er.async_entries_for_config_entry(reg, entry_id):
                if ent.platform != PROXMOX or not ent.unique_id.startswith(prefix):
                    continue
                suffix = ent.unique_id[len(prefix) :]
                m = _GUEST.fullmatch(suffix)
                if m and m.group(2) == "vm":
                    vmid = int(m.group(1))
                    if vmid not in vms:
                        device = devices_reg.async_get(ent.device_id) if ent.device_id else None
                        name = (device.name_by_user or device.name) if device else None
                        vms[vmid] = name or str(vmid)
            return sorted(vms.items())

        def vm_keys(vmid: int, name: str) -> tuple[str, str]:
            """Field keys (percent, free) for one VM.

            HA translations are static, so a per-VM label cannot come from `data.*`; the
            frontend falls back to the field name – hence a readable key with vmid + name.
            """
            return f"VM {vmid} ({name}) – využití disku %", f"VM {vmid} ({name}) – volné místo"

        vms = proxmox_vms()
        current_server: dict[str, Any] = self.config_entry.options.get(SERVER_OPTION) or {}
        current_disks: dict[str, dict[str, str]] = current_server.get(GUEST_DISKS) or {}

        if user_input is not None:
            try:
                days = int(user_input.get(BACKUP_MAX_AGE) or BACKUP_MAX_AGE_DAYS)
            except (TypeError, ValueError):
                days = BACKUP_MAX_AGE_DAYS
            guest_disks: dict[str, dict[str, str]] = {}
            for vmid, name in vms:
                pct_key, free_key = vm_keys(vmid, name)
                pct = user_input.get(pct_key) or None
                free = user_input.get(free_key) or None
                vm_entry: dict[str, str] = {}
                if pct:
                    vm_entry["percent"] = pct
                if free:
                    vm_entry["free"] = free
                if vm_entry:
                    guest_disks[str(vmid)] = vm_entry
            server_opts: dict[str, Any] = {BACKUP_MAX_AGE: days}
            if guest_disks:
                server_opts[GUEST_DISKS] = guest_disks
            return self.async_create_entry(
                title="",
                data={**self.config_entry.options, SERVER_OPTION: server_opts},
            )

        current = current_server.get(BACKUP_MAX_AGE)
        low, high = BACKUP_MAX_AGE_RANGE
        fields: dict[Any, Any] = {
            vol.Required(BACKUP_MAX_AGE, default=int(current or BACKUP_MAX_AGE_DAYS)): vol.All(
                selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=low,
                        max=high,
                        step=1,
                        unit_of_measurement="d",
                        mode=selector.NumberSelectorMode.BOX,
                    )
                ),
                vol.Coerce(int),
            )
        }
        # One EntitySelector pair per VM: senzor využití disku % + volné místo.
        for vmid, name in vms:
            vm_disks = current_disks.get(str(vmid)) or {}
            for key, slot in zip(vm_keys(vmid, name), ("percent", "free"), strict=True):
                fields[vol.Optional(key, description={"suggested_value": vm_disks.get(slot)})] = (
                    selector.EntitySelector(selector.EntitySelectorConfig(domain="sensor"))
                )

        return self.async_show_form(step_id="server", data_schema=vol.Schema(fields))

    async def async_step_agents(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Agenti: the monitoring status sensor (siblings by prefix) + AgentsMonitoring URL."""
        bindings = get_bindings(self.config_entry)
        values = bindings.setdefault("agents", {})
        current = self.config_entry.options.get(AGENTS_OPTION) or {}
        errors: dict[str, str] = {}
        if user_input is not None:
            url = str(user_input.get(AGENTS_MONITOR_URL) or "").strip()
            status = user_input.get(AGENTS_BINDING)
            if url and not url.startswith(("http://", "https://")):
                errors[AGENTS_MONITOR_URL] = "invalid_url"
            else:
                try:
                    if status:
                        values[AGENTS_BINDING] = validate_binding(AGENTS_BINDING, status)
                    else:
                        values.pop(AGENTS_BINDING, None)
                except vol.Invalid:
                    errors["base"] = "invalid_entity_id"
            if not errors:
                options = {**self.config_entry.options, "bindings": bindings}
                if url:
                    options[AGENTS_OPTION] = {**current, AGENTS_MONITOR_URL: url}
                else:
                    options.pop(AGENTS_OPTION, None)
                return self.async_create_entry(title="", data=options)
        schema = vol.Schema(
            {
                vol.Optional(
                    AGENTS_BINDING, description={"suggested_value": values.get(AGENTS_BINDING)}
                ): selector.EntitySelector(selector.EntitySelectorConfig(domain="sensor")),
                vol.Optional(
                    AGENTS_MONITOR_URL,
                    description={"suggested_value": current.get(AGENTS_MONITOR_URL)},
                ): selector.TextSelector(
                    selector.TextSelectorConfig(type=selector.TextSelectorType.URL)
                ),
            }
        )
        return self.async_show_form(step_id="agents", data_schema=schema, errors=errors)

    async def async_step_meals(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """„Zobrazit jídelníček (Mealie)“: auto = only with a loaded Mealie entry, off = never."""
        if user_input is not None:
            options = {**self.config_entry.options}
            if user_input.get(MEALS_DISPLAY) == "off":
                options[MEALS_DISPLAY] = "off"
            else:
                options.pop(MEALS_DISPLAY, None)  # auto is the default: keep entries unchanged
            return self.async_create_entry(title="", data=options)
        current = self.config_entry.options.get(MEALS_DISPLAY, "auto")
        schema = vol.Schema(
            {
                vol.Optional(
                    MEALS_DISPLAY, default=current if current in MEALS_DISPLAY_MODES else "auto"
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=list(MEALS_DISPLAY_MODES),
                        mode=selector.SelectSelectorMode.LIST,
                        translation_key=MEALS_DISPLAY,
                    )
                )
            }
        )
        return self.async_show_form(step_id="meals", data_schema=schema)

    async def async_step_coffee(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Configure the Dnes coffee invitation quick action."""
        options = dict(self.config_entry.options)
        errors = {}
        if user_input is not None:
            for key in coffee.ENTITY_DOMAINS:
                if value := user_input.get(key):
                    try:
                        options[key] = coffee.validate_entity(key, value)
                    except vol.Invalid:
                        errors[key] = "invalid_entity_id"
                else:
                    options.pop(key, None)
            if not errors:
                options[coffee.CONF_MODE] = user_input.get(coffee.CONF_MODE, coffee.DEFAULT_MODE)
                if label := user_input.get(coffee.CONF_HOUSEHOLD, "").strip():
                    options[coffee.CONF_HOUSEHOLD] = label
                else:
                    options.pop(coffee.CONF_HOUSEHOLD, None)
                return self.async_create_entry(title="", data=options)

        current = user_input if user_input is not None else self.config_entry.options
        mode = current.get(coffee.CONF_MODE)
        schema = vol.Schema(
            {
                **{
                    vol.Optional(
                        key, description={"suggested_value": current.get(key)}
                    ): selector.EntitySelector(selector.EntitySelectorConfig(domain=domain))
                    for key, domain in coffee.ENTITY_DOMAINS.items()
                },
                vol.Optional(
                    coffee.CONF_MODE, default=mode if mode in coffee.MODES else coffee.DEFAULT_MODE
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=list(coffee.MODES), translation_key=coffee.CONF_MODE
                    )
                ),
                vol.Optional(
                    coffee.CONF_HOUSEHOLD,
                    description={"suggested_value": current.get(coffee.CONF_HOUSEHOLD)},
                ): selector.TextSelector(),
            }
        )
        return self.async_show_form(step_id="coffee", data_schema=schema, errors=errors)

    async def async_step_people(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """„Kdo je doma“: show it at all + which persons (in this order; empty = all by name)."""
        current = self.config_entry.options.get(CONF_PEOPLE) or {}
        if user_input is not None:
            persons = [e for e in user_input.get("people_persons") or [] if e.startswith("person.")]
            self._people = {"display": bool(user_input.get("people_display", True)), "persons": []}
            if not persons or not self._people["display"]:
                return self._save_people()
            self._people_entities = list(dict.fromkeys(persons))
            return await self.async_step_people_style()
        chosen = [p.get("entity_id") for p in current.get("persons") or [] if isinstance(p, dict)]
        schema = vol.Schema(
            {
                vol.Optional(
                    "people_display", default=current.get("display", True) is not False
                ): selector.BooleanSelector(),
                vol.Optional(
                    "people_persons", description={"suggested_value": chosen or None}
                ): selector.EntitySelector(
                    selector.EntitySelectorConfig(domain="person", multiple=True)
                ),
            }
        )
        return self.async_show_form(step_id="people", data_schema=schema)

    async def async_step_people_style(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Optional display name + avatar colour per chosen person (fields keyed by object id)."""
        slugs = [(eid, eid.split(".", 1)[1]) for eid in self._people_entities]
        if user_input is not None:
            for eid, slug in slugs:
                row: dict[str, str] = {"entity_id": eid}
                name = str(user_input.get(f"name_{slug}") or "").strip()[:40]
                color = user_input.get(f"color_{slug}")
                if name:
                    row["name"] = name
                if color in PEOPLE_COLORS:
                    row["color"] = color
                self._people["persons"].append(row)
            return self._save_people()
        old = {
            p.get("entity_id"): p
            for p in (self.config_entry.options.get(CONF_PEOPLE) or {}).get("persons") or []
            if isinstance(p, dict)
        }
        colors = selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=[PEOPLE_AUTO, *PEOPLE_COLORS],
                mode=selector.SelectSelectorMode.DROPDOWN,
                translation_key="people_color",
            )
        )
        fields: dict[Any, Any] = {}
        for eid, slug in slugs:
            prev = old.get(eid, {})
            state = self.hass.states.get(eid)
            fields[
                vol.Optional(
                    f"name_{slug}",
                    description={"suggested_value": prev.get("name") or (state and state.name)},
                )
            ] = selector.TextSelector()
            fields[vol.Optional(f"color_{slug}", default=prev.get("color", PEOPLE_AUTO))] = colors
        return self.async_show_form(step_id="people_style", data_schema=vol.Schema(fields))

    def _save_people(self) -> FlowResult:
        return self.async_create_entry(
            title="", data={**self.config_entry.options, CONF_PEOPLE: self._people}
        )

    async def async_step_roles(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Map a non-admin HA user to a HomeBrain role (ADR-0002 §6 step 4).

        HA admins are always ``owner`` and are not offered; „none“ removes the mapping.
        """
        roles = {
            user_id: role
            for user_id, role in (self.config_entry.options.get(CONF_ROLES) or {}).items()
            if role in ASSIGNABLE_ROLES
        }
        if user_input is not None:
            if user_input["role"] in (ROLE_NONE, "guest"):
                # No access either way: nothing to fine-tune, overrides are dropped.
                options = with_user_access(self.config_entry.options, user_input["user"], role=None)
                if user_input["role"] == "guest":
                    options = with_user_access(options, user_input["user"], role="guest")
                return self.async_create_entry(title="", data=options)
            self._access_user = user_input["user"]
            self._access_role = user_input["role"]
            return await self.async_step_module_access()
        users = [
            user
            for user in await self.hass.auth.async_get_users()
            if user.is_active and not user.system_generated and not user.is_admin
        ]
        user_options = [
            selector.SelectOptionDict(
                value=user.id,
                label=f"{user.name} ({roles[user.id]})" if user.id in roles else str(user.name),
            )
            for user in sorted(users, key=lambda u: str(u.name).casefold())
        ]
        schema = vol.Schema(
            {
                vol.Required("user"): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=user_options, mode=selector.SelectSelectorMode.DROPDOWN
                    )
                ),
                vol.Required("role"): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=[*ASSIGNABLE_ROLES_ORDER, ROLE_NONE],
                        mode=selector.SelectSelectorMode.LIST,
                        translation_key="role",
                    )
                ),
            }
        )
        return self.async_show_form(step_id="roles", data_schema=schema)

    async def async_step_module_access(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Per-user panel access after the role: module levels, robots, HA sidebar lock.

        „Podle role“ stores no override. The step only writes options; the server
        resolves and enforces the access on every call (``roles.user_access``).
        """
        user_id, role = self._access_user, self._access_role
        if user_input is not None:
            module_access = {
                module: level
                for module in ACCESS_MODULE_ORDER
                if (level := user_input.get(f"access_{module}")) in ACCESS_LEVELS
            }
            slots = [int(slot) for slot in user_input.get("robots") or ()]
            options = with_user_access(
                self.config_entry.options,
                user_id,
                role=role,
                module_access=module_access,
                robot_slots=slots,
                sidebar_lock=bool(user_input.get("sidebar_lock")),
            )
            return self.async_create_entry(title="", data=options)
        stored = access_overview(self.config_entry.options)
        current = stored["module_access"].get(user_id, {})
        levels = selector.SelectSelector(
            selector.SelectSelectorConfig(
                options=[ACCESS_BY_ROLE, *ACCESS_LEVELS],
                mode=selector.SelectSelectorMode.DROPDOWN,
                translation_key="module_access",
            )
        )
        fields: dict[Any, Any] = {
            vol.Required(f"access_{module}", default=current.get(module, ACCESS_BY_ROLE)): levels
            for module in ACCESS_MODULE_ORDER
        }
        slot_options = [
            selector.SelectOptionDict(
                value=str(slot), label=slot_settings(self.config_entry.options, slot)["name"]
            )
            for slot in ROBOT_SLOTS
        ]
        allowed = stored["robot_slots"].get(user_id, list(ROBOT_SLOTS))
        fields[vol.Optional("robots", default=[str(slot) for slot in allowed])] = (
            selector.SelectSelector(
                selector.SelectSelectorConfig(
                    options=slot_options, multiple=True, mode=selector.SelectSelectorMode.LIST
                )
            )
        )
        fields[vol.Optional("sidebar_lock", default=user_id in stored["sidebar_lock"])] = bool
        user = await self.hass.auth.async_get_user(user_id)
        return self.async_show_form(
            step_id="module_access",
            data_schema=vol.Schema(fields),
            description_placeholders={"user": str(user.name) if user else user_id},
        )

    async def async_step_modules(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Switch modules on/off; a disabled module registers no WS commands nor panel."""
        if user_input is not None:
            enabled = set(user_input.get("enabled_modules") or ())
            options = {**self.config_entry.options}
            if off := [module for module in MODULES if module not in enabled]:
                options[CONF_DISABLED_MODULES] = off
            else:
                # All enabled = the pre-#28 default: keep old entries byte-identical.
                options.pop(CONF_DISABLED_MODULES, None)
            return self.async_create_entry(title="", data=options)
        disabled = disabled_modules(self.config_entry.options)
        schema = vol.Schema(
            {
                vol.Optional(
                    "enabled_modules",
                    default=[module for module in MODULES if module not in disabled],
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=list(MODULES),
                        multiple=True,
                        mode=selector.SelectSelectorMode.LIST,
                        translation_key="modules",
                    )
                )
            }
        )
        return self.async_show_form(step_id="modules", data_schema=schema)

    async def async_step_robots_1(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Robot 1: name, floor, picture and its Roborock entities."""
        return self._robot_step(1, user_input)

    async def async_step_robots_2(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Robot 2: name, floor, picture and its Roborock entities."""
        return self._robot_step(2, user_input)

    async def async_step_robots_3(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Robot 3: name, floor, picture and its Roborock entities."""
        return self._robot_step(3, user_input)

    def _robot_step(self, slot: int, user_input: dict[str, Any] | None) -> FlowResult:
        bindings = get_bindings(self.config_entry)
        values = bindings.setdefault("robots", {})
        current = slot_settings(self.config_entry.options, slot)
        vacuum_key = f"robot{slot}_vacuum"
        prefilled = self._prefilled
        errors: dict[str, str] = {}
        shown = dict(values)
        if user_input is not None:
            image = (user_input.get("image") or "").strip()
            if image and not valid_image(image):
                errors["image"] = "invalid_image"
            chosen: dict[str, str] = {}
            try:
                for key in slot_keys(slot):
                    if value := user_input.get(key):
                        chosen[key] = validate_binding(key, value)
            except vol.Invalid:
                errors["base"] = "invalid_entity_id"
            vacuum = chosen.get(vacuum_key, "")
            extra: dict[str, str] = {}
            if not errors and vacuum and prefilled.get(slot) != vacuum:
                # A newly picked vacuum: show the form once more with its device's entities.
                prefilled[slot] = vacuum
                extra = missing_bindings(chosen, slot, discover_bindings(self.hass, vacuum))
            if not errors and not extra:
                for key in slot_keys(slot):
                    if key in chosen:
                        values[key] = chosen[key]
                    else:
                        values.pop(key, None)
                robots = dict(self.config_entry.options.get(CONF_ROBOTS) or {})
                robots[str(slot)] = {
                    "name": clean_text(user_input.get("name")),
                    "floor": clean_text(user_input.get("floor")),
                    "image": image,
                    "rotation": clean_rotation(user_input.get("rotation", 0)),
                }
                options = {**self.config_entry.options, "bindings": bindings, CONF_ROBOTS: robots}
                return self.async_create_entry(title="", data=options)
            if extra:
                shown = {**chosen, **extra}
                current = {
                    "name": clean_text(user_input.get("name")),
                    "floor": clean_text(user_input.get("floor")),
                    "image": image,
                    "rotation": clean_rotation(user_input.get("rotation", 0)),
                }
        elif vacuum := values.get(vacuum_key):
            prefilled[slot] = vacuum
            shown |= missing_bindings(values, slot, discover_bindings(self.hass, vacuum))
        # HA area -> floor of the vacuum's device wins; the text field is the fallback.
        ha_floor = discover_floor(self.hass, shown.get(vacuum_key, ""))
        floor = ha_floor or current["floor"]
        text = selector.TextSelector()
        schema = vol.Schema(
            {
                vol.Optional("name", description={"suggested_value": current["name"]}): text,
                vol.Optional("floor", description={"suggested_value": floor}): text,
                vol.Optional("image", description={"suggested_value": current["image"]}): text,
                vol.Optional("rotation", default=str(current["rotation"])): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=[str(value) for value in ROTATIONS],
                        mode=selector.SelectSelectorMode.DROPDOWN,
                        translation_key="map_rotation",
                    )
                ),
                **{
                    vol.Optional(key, description={"suggested_value": shown.get(key)}): (
                        selector.EntitySelector(
                            selector.EntitySelectorConfig(domain=list(binding_domains(key)))
                        )
                    )
                    for key in slot_keys(slot)
                },
            }
        )
        return self.async_show_form(
            step_id=f"robots_{slot}",
            data_schema=schema,
            errors=errors,
            description_placeholders={"ha_floor": ha_floor or "–"},
        )

    def _bindings_step(self, module: str, user_input: dict[str, Any] | None) -> FlowResult:
        bindings = get_bindings(self.config_entry)
        values = bindings.setdefault(module, {})
        errors = {}
        if user_input is not None:
            try:
                for key in BINDING_MODULES[module]:
                    if value := user_input.get(key):
                        values[key] = validate_binding(key, value)
                    else:
                        values.pop(key, None)
            except vol.Invalid:
                errors["base"] = "invalid_entity_id"
            else:
                options = {**self.config_entry.options, "bindings": bindings}
                return self.async_create_entry(title="", data=options)

        def suggested(key: str) -> str | None:
            if bound := values.get(key):
                return bound
            if module == "energy":
                return suggest_energy_binding(self.hass, key)
            return None

        schema = vol.Schema(
            {
                vol.Optional(key, description={"suggested_value": suggested(key)}): (
                    selector.EntitySelector(
                        selector.EntitySelectorConfig(domain=list(binding_domains(key)))
                    )
                )
                for key in BINDING_MODULES[module]
            }
        )
        return self.async_show_form(step_id=module, data_schema=schema, errors=errors)
