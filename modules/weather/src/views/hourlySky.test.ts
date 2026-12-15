import { describe, expect, it } from 'vitest';
import type { Condition } from '../contract.js';
import { hourlySky, skyGradient } from './hourlySky.js';
import { skyScene, sunEvents } from './sky.js';

const hour = 3_600_000;
const now = Date.parse('2026-07-15T11:05:00Z');
const current = skyScene('clear', new Date(now));
const sample = (time: number, condition: Condition = 'clear') => ({
  t: new Date(time).toISOString(),
  condition,
});

describe('obloha hodinového pásu', () => {
  it('pro Teď ponechá barvy i texturu hera, i když se během hodiny změnilo počasí', () => {
    const at = Date.parse('2026-07-15T19:55:00Z');
    const hero = skyScene('thunder', new Date(at));
    const stops = hourlySky([sample(at - 55 * 60_000), sample(at + 5 * 60_000)], at, hero, []);
    expect(stops[0]!.scene).toBe(hero);
    expect(stops[0]).toMatchObject({ light: 'transparent', dark: 'transparent' });
    expect(stops[1]!.scene).toEqual(skyScene('clear', new Date(at + 5 * 60_000)));
    expect(skyGradient([], 'light')).toBe('transparent');
    expect(skyGradient(stops.slice(0, 1), 'dark')).toBe('transparent');
  });

  it.each(['light', 'dark'] as const)('odliší zataženo, déšť, bouřku a sníh (%s)', (palette) => {
    const conditions: Condition[] = ['clear', 'clear', 'overcast', 'rain', 'thunder', 'snow'];
    const stops = hourlySky(
      conditions.map((c, i) => sample(now + i * hour, c)),
      now,
      current,
      [],
    );
    expect(stops.map(({ scene }) => scene.group)).toEqual([
      'clear',
      'clear',
      'grey',
      'rain',
      'storm',
      'snow',
    ]);
    const colors = stops.map((s) => s[palette]);
    expect(colors.slice(0, 2)).toEqual(['transparent', 'transparent']);
    expect(new Set(colors.slice(2)).size).toBe(4);
    const brightness = (i: number) => {
      const [r, g, b] = colors[i]!.slice(1)
        .match(/../g)!
        .map((x) => parseInt(x, 16));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect(brightness(4)).toBeLessThan(brightness(3));
    expect(brightness(3)).toBeLessThan(brightness(2));
    expect(brightness(5)).toBeGreaterThan(brightness(2));
  });

  it.each(['2026-06-21', '2026-12-21', '2026-03-20'])(
    'východ a západ %s prolnou barvy alespoň přes jeden celý sloupec',
    (date) => {
      const start = Date.parse(date + 'T00:00:00Z');
      const sun = sunEvents(start, start + 24 * hour);
      const hours = Array.from({ length: 24 }, (_, i) => sample(start + i * hour));
      const stops = hourlySky(hours, start - hour, current, sun);
      expect(stops).toHaveLength(hours.length);
      expect(sun).toHaveLength(2);
      for (const { time } of sun) {
        const i = Math.round((time - start) / hour);
        expect(stops[i]!.scene.phase).toBe('twilight');
        for (const theme of ['light', 'dark'] as const) {
          const gradient = skyGradient(stops, theme);
          const positions = [...gradient.matchAll(/([\d.]+) \* var\(--wx-column-width\)/g)].map(
            (m) => Number(m[1]),
          );
          expect(positions.slice(i - 1, i + 2)).toEqual([i - 0.5, i + 0.5, i + 1.5]);
          expect(gradient).toContain(
            `${stops[i]![theme]} calc(var(--wx-hour-inset) + ${i + 0.5} *`,
          );
        }
      }
    },
  );
});
