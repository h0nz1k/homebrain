import {
  buildMockSnapshot,
  createMockWeatherAdapter,
  scenarioFromUrl,
  setWeatherAdapterFactory,
  type Condition,
  type WeatherSnapshot,
} from '@homebrain/module-weather';
import type { WsHandlers } from './shared.js';

const SKY_CONDITIONS = new Set<Condition>([
  'clear',
  'partly',
  'cloudy',
  'overcast',
  'rain',
  'heavy_rain',
  'snow',
  'thunder',
  'fog',
  'unknown',
]);

/**
 * Dev-only knobs for sky screenshots: `?sky=` overrides the current condition and `?skyat=`
 * the snapshot clock (so day, low sun and night can be forced). Unknown values are ignored.
 * Production never imports this file.
 */
function withSkyOverride(data: WeatherSnapshot): WeatherSnapshot {
  const params = new URLSearchParams(location.search);
  const sky = params.get('sky');
  const at = params.get('skyat');
  const condition = sky && SKY_CONDITIONS.has(sky as Condition) ? (sky as Condition) : null;
  const generatedAt = at && !Number.isNaN(Date.parse(at)) ? at : null;
  if (!condition && !generatedAt) return data;
  return {
    ...data,
    generated_at: generatedAt ?? data.generated_at,
    current: condition ? { ...data.current, condition } : data.current,
  };
}

/** Dev server only: synthetic weather snapshot (production uses the integration WS). */
export function registerWeatherMocks(): void {
  setWeatherAdapterFactory(() => {
    const base = createMockWeatherAdapter(scenarioFromUrl(location.search));
    return { ...base, fetch: () => base.fetch().then(withSkyOverride) };
  });
}

export function weatherHandlers(): WsHandlers {
  return {
    // Live Dnes reads the integration snapshot over WS (synthetic, fixed MOCK_NOW day).
    'homebrain/weather/get': () =>
      withSkyOverride(buildMockSnapshot(scenarioFromUrl(location.search))),
  };
}
