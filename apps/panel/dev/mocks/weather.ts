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

/** Changes after the front. Hours and daily ranges use the same local-day offsets. */
const outlook = [
  { shift: 0, wind: 3, sky: 'partly' },
  { shift: -2, wind: 4, sky: 'partly' },
  { shift: -1, wind: 2, sky: 'clear' },
  { shift: 1, wind: 3, sky: 'clear' },
  { shift: 2, wind: 4, sky: 'partly' },
  { shift: 0, wind: 5, sky: 'cloudy' },
  { shift: -3, wind: 6, sky: 'overcast' },
  { shift: -4, wind: 3, sky: 'cloudy' },
  { shift: -2, wind: 2, sky: 'clear' },
  { shift: 1, wind: 4, sky: 'partly' },
] as const;

/** A synthetic hour shared by observation, models and forecast. The storm clears before dusk. */
function sample(localHour: number, snow: boolean) {
  const hour = (localHour + 24) % 24;
  const day = Math.max(0, Math.floor(localHour / 24));
  const forecast = outlook[day]!;
  const t2m = round(
    (snow ? -6 : 21) + forecast.shift + (snow ? 3 : 6) * Math.cos(((hour - 15) * Math.PI) / 12),
  );
  const precip =
    day === 6
      ? ([0.3, 1.1, 0.6][hour - 13] ?? 0)
      : day !== 0
        ? 0
        : snow
          ? ([0.2, 0.6, 1.2, 0.8, 0.3][hour - 10] ?? 0)
          : ([0.4, 1.2, 6.8][hour - 17] ?? 0);
  let condition: Condition = forecast.sky;
  if (precip) condition = snow ? 'snow' : day === 0 && hour === 19 ? 'thunder' : 'rain';
  else if (snow && day === 0) condition = hour < 17 ? 'overcast' : 'partly';
  else if (!snow && day <= 1) {
    if (hour >= 5 && hour <= 8) condition = 'fog';
    else if (hour === 16 && !day) condition = 'cloudy';
    else if (hour !== 15 && hour !== 20) condition = 'clear';
  }
  const cloud =
    condition === 'clear' ? 5 : condition === 'partly' ? 35 : condition === 'rain' ? 65 : 95;
  const pop = precip ? (precip > 2 ? 0.95 : precip > 0.5 ? 0.75 : 0.45) : 0.05;
  const wind = condition === 'thunder' ? 8 : condition === 'fog' ? 1 : forecast.wind;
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
  const days = outlook.map((_, i) =>
    Array.from({ length: 24 }, (_, hour) => sample(24 * i + hour, snow)),
  );
  const day = days[0]!;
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
        const hour = days[Math.floor((start + i) / 24)]![(start + i) % 24]!;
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
        const hours = days[i]!;
        const temperatures = hours.map((h) => h.t2m);
        const tmin = Math.min(...temperatures);
        const tmax = Math.max(...temperatures);
        const spread = round(0.7 + i * 0.3);
        const wettest = hours.reduce((max, h) => (h.precip > max.precip ? h : max));
        Object.assign(daily, {
          tmin,
          tmax,
          tmin_lo: tmin - spread,
          tmin_hi: tmin + spread,
          tmax_lo: tmax - spread,
          tmax_hi: tmax + spread,
          condition: wettest.precip ? wettest.condition : outlook[i]!.sky,
          precip: total(hours),
          pop: wettest.pop,
          wind: outlook[i]!.wind,
          gust: Math.max(...hours.map((h) => h.gust)),
        });
      });
      // A fixture of a CAP bulletin, independent of how live forecasts are interpreted.
      if (preview === 'unified')
        d.warnings = [
          {
            id: 'synthetic-summer-storm',
            category: 'thunderstorm',
            event: 'Bouřky',
            level: 1,
            level_label: 'Žlutá',
            headline: 'Večerní bouřky',
            description: '',
            instruction: '',
            onset: new Date(midnight + 17 * HOUR).toISOString(),
            expires: new Date(midnight + 20 * HOUR).toISOString(),
            region_filtered: true,
            area: d.location.area?.name,
            source: 'chmi:cap',
          },
        ];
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

/**
 * `?weatherat=` (#227/#228): the calm fixture built around another clock, so the observation, the
 * hourly strip and the 10 days all move together (moon nights, twilight, picking a later hour).
 */
function clockAdapter(clock: string): WeatherAdapter {
  return {
    ...createMockWeatherAdapter('calm'),
    fetch: () => Promise.resolve(buildMockSnapshot('calm', clock)),
    history: (days) => Promise.resolve(buildMockHistory('calm', days, clock)),
  };
}

/** Resolve URL fixtures once for both the Počasí view and the synthetic Dnes feed. */
function adapter(): WeatherAdapter {
  const params = new URLSearchParams(location.search);
  const raw = params.get('weather');
  const at = params.get('weatherat');
  const base =
    raw === 'unified' || raw === 'evening' || raw === 'snow'
      ? previewAdapter(raw)
      : at && !Number.isNaN(Date.parse(at))
        ? clockAdapter(new Date(at).toISOString())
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
