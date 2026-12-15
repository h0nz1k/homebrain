import { describe, expect, it } from 'vitest';
import type { Condition } from '../contract.js';
import { hourlySky } from './hourlySky.js';
import { skyScene, sunEvents } from './sky.js';

const hour = 3_600_000;
const now = Date.parse('2026-07-15T11:05:00Z');
const current = skyScene('clear', new Date(now));
const sample = (time: number, condition: Condition = 'clear') => ({
  t: new Date(time).toISOString(),
  condition,
});

describe('obloha hodinového pásu', () => {
  it('pro Teď přebírá přesnou scénu hera i při změně počasí uvnitř hodiny', () => {
    const at = Date.parse('2026-07-15T19:55:00Z');
    const hero = skyScene('thunder', new Date(at));
    const layers = hourlySky([sample(at - 55 * 60_000), sample(at + 5 * 60_000)], at, hero, []);
    expect(layers[0]!.scene).toBe(hero);
    expect(layers[1]!.scene).toEqual(skyScene('clear', new Date(at + 5 * 60_000)));
    expect(hourlySky([], at, hero, [])).toEqual([]);
  });

  it('sloučí shodné skupiny a překryje i jediný deštivý sloupec od středu ke středu', () => {
    const conditions: Condition[] = ['clear', 'clear', 'cloudy', 'overcast', 'rain', 'clear'];
    const hours = conditions.map((c, i) => sample(now + i * hour, c));
    const layers = hourlySky(hours, now, current, []);
    expect(layers.map(({ scene, start, solid, end }) => [scene.group, start, solid, end])).toEqual([
      ['clear', 0, 0, 2.5],
      ['grey', 1.5, 2.5, 4.5],
      ['rain', 3.5, 4.5, 5.5],
      ['clear', 4.5, 5.5, 6],
    ]);
  });

  it.each(['2026-06-21', '2026-12-21', '2026-03-20'])(
    'pro vybraný den %s odvodí úsvit i soumrak podle slunce, bez pevné hodiny',
    (date) => {
      const start = Date.parse(date + 'T00:00:00Z');
      const sun = sunEvents(start, start + 24 * hour);
      const hours = Array.from({ length: 24 }, (_, i) => sample(start + i * hour));
      const layers = hourlySky(hours, start - hour, current, sun);
      expect(layers.map(({ scene }) => scene.phase)).toEqual([
        'night',
        'twilight',
        'low',
        'day',
        'low',
        'twilight',
        'night',
      ]);
      for (const { time } of sun) {
        const at = (time - start) / hour + 0.5;
        expect(
          layers.some(
            ({ scene, start, end }) => scene.phase === 'twilight' && start < at && end > at,
          ),
        ).toBe(true);
      }
    },
  );
});
