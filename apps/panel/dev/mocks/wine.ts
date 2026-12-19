import { createMockWineApi, createSyntheticWines, setWineApiFactory } from '@homebrain/module-wine';
import { devQuery } from './shared.js';
import type { DevHass, WsHandlers } from './shared.js';

export function registerWineMocks(): void {
  // `?wineai=1`: pretend HA has an ai_task entity (production has none yet → unavailable hint).
  const wineApi = createMockWineApi(createSyntheticWines(), undefined, {
    ai: new URLSearchParams(location.search).get('wineai') === '1',
    latencyMs: 350,
  });
  setWineApiFactory(() => wineApi);
}

/**
 * Cooler control scenarios, `?cooler=<name>` (default `normal`):
 * `sending` – the command never returns; `unconfirmed` – accepted, state never changes;
 * `error` – the appliance refuses; `lightreset` – a light command also drops both zone
 * targets to the minimum (the known integration fault); `readonly` – no thermostat bindings;
 * `fault` – the appliance reports an error state (`wine_error`); `unconfigured` – no cooler
 * bindings at all.
 */
type CoolerScenario =
  | 'normal'
  | 'sending'
  | 'unconfirmed'
  | 'error'
  | 'lightreset'
  | 'readonly'
  | 'fault'
  | 'unconfigured';
const SCENARIOS = [
  'normal',
  'sending',
  'unconfirmed',
  'error',
  'lightreset',
  'readonly',
  'fault',
  'unconfigured',
];
const PRESETS = [
  'sparkling',
  'white',
  'red',
  'iot_whisky',
  'iot_rose',
  'iot_fortified',
  'iot_dessert',
  'iot_champagne',
];
const LIGHT = 'light.demo_wine_light';
const zoneClimate = (zone: number) => `climate.demo_wine_zone_${zone}`;

interface CoolerCommandMessage {
  action?: string;
  zone?: number;
  on?: boolean;
  temperature?: number;
  preset?: string;
}

/**
 * Cellar sensors and the synthetic two-zone cooler (light, zone thermostats and their
 * sensors); `?cellar=<°C>` overrides the cellar temperature. The cooler command mock keeps
 * thermostat and target sensor in step.
 */
export function addWineStates({ hass, now, refresh }: DevHass) {
  const requested = devQuery.get('cooler') ?? 'normal';
  const scenario = (SCENARIOS.includes(requested) ? requested : 'normal') as CoolerScenario;
  const cellarTemp = new URLSearchParams(location.search).get('cellar') ?? '16.4';
  const put = (entityId: string, state: string, attributes: Record<string, unknown> = {}) => {
    hass.states[entityId] = {
      entity_id: entityId,
      state,
      last_updated: new Date().toISOString(),
      attributes,
    };
  };
  hass.states['sensor.demo_wine_cellar_temperature'] = {
    entity_id: 'sensor.demo_wine_cellar_temperature',
    state: cellarTemp,
    last_updated: now.toISOString(),
    attributes: { unit_of_measurement: '°C' },
  };
  hass.states['sensor.demo_wine_cellar_humidity'] = {
    entity_id: 'sensor.demo_wine_cellar_humidity',
    state: '68',
    last_updated: now.toISOString(),
    attributes: { unit_of_measurement: '%' },
  };
  for (const [id, value] of [
    ['zone_1_temperature', '11.8'],
    ['zone_1_target', '12'],
    ['zone_2_temperature', '15.6'],
    ['zone_2_target', '16'],
  ] as const) {
    hass.states[`sensor.demo_wine_${id}`] = {
      entity_id: `sensor.demo_wine_${id}`,
      state: value,
      last_updated: now.toISOString(),
      attributes: { unit_of_measurement: '°C' },
    };
  }
  put(LIGHT, 'off', { supported_color_modes: ['onoff'], color_mode: null });
  if (scenario === 'fault') put('sensor.demo_wine_error', 'E5');
  const setZone = (zone: number, patch: { temperature?: number; preset_mode?: string }) => {
    const previous = hass.states[zoneClimate(zone)]?.attributes ?? {
      hvac_modes: ['cool'],
      min_temp: 5,
      max_temp: 20,
      target_temp_step: 1,
      current_temperature: zone === 1 ? 11.8 : 15.6,
      preset_modes: PRESETS,
      supported_features: 17,
    };
    put(zoneClimate(zone), 'cool', { ...previous, ...patch });
    if (patch.temperature !== undefined)
      put(`sensor.demo_wine_zone_${zone}_target`, String(patch.temperature), {
        unit_of_measurement: '°C',
      });
  };
  setZone(1, { temperature: 12, preset_mode: 'white' });
  setZone(2, { temperature: 16, preset_mode: 'red' });

  const apply = (message: CoolerCommandMessage) => {
    if (message.action === 'light') {
      put(LIGHT, message.on ? 'on' : 'off', { supported_color_modes: ['onoff'] });
      if (scenario === 'lightreset') for (const zone of [1, 2]) setZone(zone, { temperature: 5 });
    } else if (message.action === 'set_temperature' && message.zone)
      setZone(message.zone, { temperature: message.temperature });
    else if (message.action === 'set_preset' && message.zone)
      setZone(message.zone, { preset_mode: message.preset });
    refresh();
  };
  const handlers: WsHandlers = {
    'homebrain/wine/cooler_command': (message: CoolerCommandMessage) => {
      if (scenario === 'sending') return new Promise(() => {});
      if (scenario === 'error')
        return Promise.reject({
          code: 'COOLER_DEVICE_FAILED',
          message: 'Chladnička příkaz nepřijala.',
        });
      if (scenario === 'unconfirmed') return { ok: true };
      // The appliance reports the new state a moment after accepting the command.
      return new Promise((resolve) =>
        setTimeout(() => {
          resolve({ ok: true });
          setTimeout(() => apply(message), 400);
        }, 300),
      );
    },
  };
  if (scenario === 'unconfigured') return { handlers, bindings: {} };
  return {
    handlers,
    bindings: {
      wine_cellar_temperature: 'sensor.demo_wine_cellar_temperature',
      wine_cellar_humidity: 'sensor.demo_wine_cellar_humidity',
      wine_zone_1_temperature: 'sensor.demo_wine_zone_1_temperature',
      wine_zone_1_target: 'sensor.demo_wine_zone_1_target',
      wine_zone_2_temperature: 'sensor.demo_wine_zone_2_temperature',
      wine_zone_2_target: 'sensor.demo_wine_zone_2_target',
      wine_light: LIGHT,
      ...(scenario === 'fault' ? { wine_error: 'sensor.demo_wine_error' } : {}),
      ...(scenario === 'readonly'
        ? {}
        : { wine_zone_1_climate: zoneClimate(1), wine_zone_2_climate: zoneClimate(2) }),
    },
  };
}
