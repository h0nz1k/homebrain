import { afterEach, describe, expect, it } from 'vitest';
import { getWeatherAdapter, setWeatherAdapterFactory } from '@homebrain/module-weather';
import { registerWeatherMocks } from './weather.js';

async function preview(scenario: string) {
  history.replaceState(null, '', '?weather=' + scenario);
  registerWeatherMocks();
  const adapter = getWeatherAdapter()!;
  const snapshot = await adapter.fetch();
  const measured = await adapter.history!(7);
  expect(measured.generated_at).toBe(snapshot.generated_at);
  expect(measured.days.at(-1)?.t_max).toBe(snapshot.station.derived.today_max?.v);
  expect(snapshot.current.condition).toBe(snapshot.hourly[0]!.condition);
  expect(snapshot.station.values.t2m!.v).toBe(snapshot.hourly[0]!.t2m);
  return snapshot;
}

afterEach(() => {
  history.replaceState(null, '', '/');
  setWeatherAdapterFactory(() => null);
});

describe('náhled celé oblohy', () => {
  it('po posunu hodin zachová večerní vývoj i přeháňky v mm a %', async () => {
    const d = await preview('unified');
    const evening = await preview('evening');
    const hours = d.hourly.slice(0, 24);
    expect(hours.map((h) => h.condition).filter((c, i) => c !== hours[i - 1]?.condition)).toEqual([
      'clear',
      'partly',
      'cloudy',
      'rain',
      'thunder',
      'partly',
      'clear',
      'fog',
      'clear',
    ]);
    for (const h of d.hourly) {
      expect(['rain', 'thunder'].includes(h.condition)).toBe(h.precip! > 0 && h.pop! >= 0.2);
    }
    expect(evening.hourly[0]).toMatchObject({
      t: hours[6]!.t,
      condition: hours[6]!.condition,
      t2m: hours[6]!.t2m,
    });
  });

  it('omezuje výstrahu na letní bouřku a úhrn na skutečně mokré hodiny', async () => {
    const d = await preview('unified');
    expect(d.current.t2m).toBe(26.8);
    expect(d.daily[0]).toMatchObject({ tmin: 15, tmax: 27, precip: 8.4, pop: 0.95 });
    expect(
      d.hourly
        .slice(0, 24)
        .filter((h) => h.precip)
        .map((h) => [h.t, h.precip]),
    ).toEqual([
      ['2026-07-15T15:00:00Z', 0.4],
      ['2026-07-15T16:00:00Z', 1.2],
      ['2026-07-15T17:00:00Z', 6.8],
    ]);
    const warning = d.warnings[0]!;
    expect(warning.category).toBe('thunderstorm');
    const storm = Date.parse(d.hourly.find((h) => h.condition === 'thunder')!.t);
    expect(Date.parse(warning.onset!)).toBeLessThanOrEqual(storm);
    expect(Date.parse(warning.expires!)).toBeGreaterThan(storm);
    const evening = await preview('evening');
    expect(evening.warnings).toEqual([]);
    expect(Date.parse(evening.generated_at)).toBeGreaterThan(Date.parse(warning.expires!));
  });

  it.each(['unified', 'snow'])(
    'pro %s souhlasí zítřejší rozmezí s hodinami a mění se i vítr',
    async (scenario) => {
      const d = await preview(scenario);
      expect(new Set(d.daily.map((x) => x.tmax)).size).toBeGreaterThan(4);
      expect(new Set(d.daily.map((x) => x.wind)).size).toBeGreaterThan(2);
      const tomorrow = d.hourly.slice(scenario === 'snow' ? 13 : 10, scenario === 'snow' ? 37 : 34);
      expect(d.daily[1]).toMatchObject({
        tmin: Math.min(...tomorrow.map((h) => h.t2m!)),
        tmax: Math.max(...tomorrow.map((h) => h.t2m!)),
        precip: 0,
      });
    },
  );
  it('při mrazu váže sněžení jen na hodiny se srážkami', async () => {
    const d = await preview('snow');
    expect(d.current.condition).toBe('snow');
    expect(d.hourly.every((h) => h.t2m! < 0 && (h.condition === 'snow') === h.precip! > 0)).toBe(
      true,
    );
  });
});
