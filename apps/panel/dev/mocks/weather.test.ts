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

  it('při mrazu váže sněžení jen na hodiny se srážkami', async () => {
    const d = await preview('snow');
    expect(d.current.condition).toBe('snow');
    expect(d.hourly.every((h) => h.t2m! < 0 && (h.condition === 'snow') === h.precip! > 0)).toBe(
      true,
    );
  });
});
