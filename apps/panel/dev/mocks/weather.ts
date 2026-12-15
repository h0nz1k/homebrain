import {
  buildMockSnapshot,
  buildMockHistory,
  type WeatherAdapter,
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

const clocks = {
  unified: '2026-07-15T12:05:00Z',
  evening: '2026-07-15T18:05:00Z',
  snow: '2026-12-15T10:05:00Z',
};
type Preview = keyof typeof clocks;
const HOUR = 3_600_000;
const round = (n: number) => Math.round(n * 10) / 10;

/** One synthetic local day, shared by observation, models and forecast. No location data. */
function sample(localHour: number, snow: boolean) {
  const hour = (localHour + 24) % 24;
  const t2m = round((snow ? -6 : 21) + (snow ? 3 : 6) * Math.cos(((hour - 15) * Math.PI) / 12));
  const precip = snow
    ? ([0.2, 0.6, 1.2, 0.8, 0.3][hour - 10] ?? 0)
    : ([0.4, 1.2, 6.8][hour - 17] ?? 0);
  const condition: Condition = snow
    ? precip
      ? 'snow'
      : hour < 17
        ? 'overcast'
        : 'partly'
    : hour >= 5 && hour <= 8
      ? 'fog'
      : hour === 15 || hour === 20
        ? 'partly'
        : hour === 16
          ? 'cloudy'
          : hour === 19
            ? 'thunder'
            : precip
              ? 'rain'
              : 'clear';
  const cloud =
    condition === 'clear' ? 5 : condition === 'partly' ? 35 : condition === 'rain' ? 65 : 95;
  const pop = precip ? (precip > 2 ? 0.95 : precip > 0.5 ? 0.75 : 0.45) : 0.05;
  const wind = condition === 'thunder' ? 8 : condition === 'fog' ? 1 : 3;
  const td2m = round(t2m - (condition === 'fog' ? 0.2 : precip ? 2 : 8));
  const feels_like = round(
    t2m + 0.33 * 6.105 * Math.exp((17.27 * td2m) / (237.7 + td2m)) - 0.7 * wind - 4,
  );
  return { condition, t2m, td2m, feels_like, precip, pop, wind, gust: 2 * wind, cloud };
}

/** Keep the daytime and evening previews on the same timeline, including the station and history. */
function previewAdapter(preview: Preview): WeatherAdapter {
  const clock = clocks[preview];
  const now = Date.parse(clock);
  const snow = preview === 'snow';
  const start = new Date(now).getUTCHours() + (snow ? 1 : 2);
  const midnight = now - (now % HOUR) - start * HOUR;
  const day = Array.from({ length: 24 }, (_, hour) => sample(hour, snow));
  // The front clears overnight. Tomorrow retains the morning fog, without a repeated storm.
  const tomorrow = day.map((h) =>
    h.precip
      ? { ...h, condition: 'partly' as const, precip: 0, pop: 0.05, cloud: 35, wind: 3, gust: 6 }
      : h,
  );
  const seen = day.slice(0, start + 1);
  const total = (hours: typeof day) => round(hours.reduce((sum, h) => sum + h.precip, 0));
  const extreme = (fn: typeof Math.min) => {
    const v = fn(...seen.map((h) => h.t2m));
    return { v, at: new Date(midnight + seen.findIndex((h) => h.t2m === v) * HOUR).toISOString() };
  };
  const min = extreme(Math.min);
  const max = extreme(Math.max);
  const rain_today = snow ? 0 : total(seen);
  const { t2m, td2m, wind, gust, condition, feels_like } = day[start]!;
  const values = {
    t2m,
    td2m,
    wind,
    gust,
    feels_like,
    rain_today,
    rh: snow ? 86 : 60,
    wind_dir: 230,
  };
  return {
    ...createMockWeatherAdapter('calm'),
    fetch: async () => {
      const d = buildMockSnapshot('calm', clock);
      Object.assign(d.current, values, { condition });
      Object.assign(d.station.derived, {
        today_min: min,
        today_max: max,
        temp_trend_c_h: round(t2m - day[start - 1]!.t2m),
      });
      for (const [k, v] of Object.entries({
        ...values,
        t_house: t2m - 0.5,
        solar: snow ? 40 : start === 20 ? 60 : 750,
      })) {
        d.station.values[k]!.v = v;
      }
      d.observed.forEach((point, i) => {
        point.t2m = sample(start + i - d.observed.length, snow).t2m;
      });
      d.hourly.forEach((h, i) => {
        const hour = (start + i < 24 ? day : tomorrow)[(start + i) % 24]!;
        Object.assign(h, hour, { p10: hour.t2m - 1, p90: hour.t2m + 1 });
      });
      d.models.forEach((model, index) => {
        model.points.forEach((point, i) => {
          const hour = d.hourly[i]!;
          const temp = round(hour.t2m! + Math.sin(index + i / 3));
          Object.assign(point, { t2m: temp, t2m_raw: temp, wind: hour.wind, precip: hour.precip });
        });
      });
      d.daily.forEach((daily, i) => {
        const delta = i < 3 ? 0 : Math.round(3 * Math.sin(i));
        const tmin = day[3]!.t2m + delta;
        const tmax = day[15]!.t2m + delta;
        const wet = i === 0 || i === 6;
        Object.assign(daily, {
          tmin,
          tmax,
          tmin_lo: tmin - 1,
          tmin_hi: tmin + 1,
          tmax_lo: tmax - 1,
          tmax_hi: tmax + 1,
          condition: wet ? (snow ? 'snow' : 'thunder') : i % 2 ? 'partly' : 'clear',
          precip: wet ? total(day) : 0,
          pop: wet ? Math.max(...day.map((h) => h.pop)) : 0.05,
          wind: 3,
          gust: wet && !snow ? 16 : 6,
        });
      });
      // The short-term radar describes rain, not frozen precipitation.
      if (snow) d.nowcast = { status: 'unknown', source: null, slots: [], eta_min: null };
      return d;
    },
    history: async (days) => {
      const history = buildMockHistory('calm', days, clock);
      const today = history.days.at(-1);
      if (today)
        Object.assign(today, {
          t_min: min.v,
          t_max: max.v,
          t_mean: round(seen.reduce((sum, h) => sum + h.t2m, 0) / seen.length),
          rain: rain_today,
        });
      return history;
    },
  };
}

/** Resolve URL fixtures once for both the Počasí view and the synthetic Dnes feed. */
function adapter(): WeatherAdapter {
  const raw = new URLSearchParams(location.search).get('weather');
  const base =
    raw === 'unified' || raw === 'evening' || raw === 'snow'
      ? previewAdapter(raw)
      : createMockWeatherAdapter(scenarioFromUrl(location.search));
  return { ...base, fetch: () => base.fetch().then(withSkyOverride) };
}

/** Dev server only: production uses the integration WS. */
export function registerWeatherMocks(): void {
  setWeatherAdapterFactory(adapter);
}

/** Dnes reads the same synthetic snapshot via its mock WS. */
export function weatherHandlers(): WsHandlers {
  return { 'homebrain/weather/get': () => adapter().fetch() };
}
