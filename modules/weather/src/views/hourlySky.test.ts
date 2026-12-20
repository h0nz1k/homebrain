import { describe, expect, it } from 'vitest';
import type { Condition } from '../contract.js';
import { duskGlow, hourlySky, skyGradient } from './hourlySky.js';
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

  it('keeps low and daytime fog transparent even beside a clear sunset', () => {
    const start = Date.parse('2026-12-17T12:00:00Z');
    const fog = skyScene('fog', new Date(start));
    const hours = [
      sample(start),
      sample(start + hour, 'fog'),
      sample(start + 2 * hour, 'fog'),
      sample(start + 3 * hour),
    ];
    const stops = hourlySky(hours, start, fog, sunEvents(start, start + 4 * hour));
    expect(stops.map(({ scene }) => scene.phase)).toEqual(['day', 'low', 'low', 'twilight']);
    for (const stop of stops.slice(0, 3)) {
      expect(stop).toMatchObject({
        scene: { group: 'fog' },
        light: 'transparent',
        dark: 'transparent',
      });
    }
    // The sunset beyond the fog is a diffused glow, not the saturated orange of a clear evening.
    expect(stops[3]).toMatchObject(duskGlow(fog));
  });

  it('mutes the sunset glow under fog and overcast and keeps it under a clear sky', () => {
    /** HSL saturation and alpha of the first `#rrggbb` in a CSS colour. */
    const read = (color: string) => {
      const rgb = color
        .match(/#[\da-f]{6}/i)![0]
        .slice(1)
        .match(/../g)!
        .map((x) => parseInt(x, 16) / 255);
      const [max, min] = [Math.max(...rgb), Math.min(...rgb)];
      const alpha = Number(/ (\d+)%,transparent\)$/.exec(color)?.[1] ?? 100) / 100;
      return { saturation: (max - min) / (1 - Math.abs(max + min - 1)), sum: max + min, alpha };
    };
    const start = Date.parse('2026-12-17T12:00:00Z');
    const hours = [0, 1, 2, 3].map((i) => sample(start + i * hour));
    const sun = sunEvents(start, start + 4 * hour);
    const glowOf = (condition: Condition) => {
      const hero = skyScene(condition, new Date(start));
      const stops = hourlySky(hours, start, hero, sun);
      expect(stops[3]!.scene).toMatchObject({ phase: 'twilight', group: 'clear' });
      expect(stops[3]).toMatchObject(duskGlow(hero));
      return stops[3]!;
    };
    const clear = glowOf('clear');
    expect(clear).toMatchObject({ light: '#ffb483', dark: '#975f77' });
    expect(glowOf('partly')).toMatchObject(clear);
    for (const condition of ['fog', 'overcast'] as const) {
      const veiled = glowOf(condition);
      for (const palette of ['light', 'dark'] as const) {
        const [full, muted] = [read(clear[palette]), read(veiled[palette])];
        // About 60 % less saturation at the same lightness, in a thinner layer.
        expect(muted.saturation / full.saturation).toBeGreaterThan(0.36);
        expect(muted.saturation / full.saturation).toBeLessThan(0.44);
        expect(muted.sum).toBeCloseTo(full.sum, 1);
        expect(full.alpha).toBe(1);
        expect(muted.alpha).toBe(0.6);
      }
    }
    // The daylight hour before the sunset picks up the same muted glow.
    const fog = skyScene('fog', new Date(start));
    const before = hourlySky(hours, start, fog, sun)[2]!;
    expect(before.light).toContain(`,${duskGlow(fog).light} 45%)`);
  });

  it('tints approaching fog silver and leaves it clear when picked', () => {
    const hours = [sample(now), sample(now + hour, 'fog'), sample(now + 2 * hour, 'overcast')];
    const stops = hourlySky(hours, now, current, []);
    const fog = stops[1]!;
    expect(fog.light).toBe(fog.scene.light!.top);
    expect(fog.dark).toBe(`color-mix(in srgb,${fog.scene.top} 55%,transparent)`);
    const picked = hourlySky(hours, now, current, [], fog.scene);
    expect(picked[1]).toMatchObject({ light: 'transparent', dark: 'transparent' });
    expect(picked[2]!.light).not.toBe('transparent');
    expect(picked[2]!.dark).not.toBe('transparent');
  });

  it('keeps the fog clear up to sunset even when the nearest sample precedes it', () => {
    const start = Date.parse('2026-12-17T13:00:00Z');
    const fog = skyScene('fog', new Date(start));
    const hours = [0, 1, 2, 3].map((i) => sample(start + i * hour, 'fog'));
    const sun = [{ type: 'set' as const, time: start + 2.25 * hour }];
    const stops = hourlySky(hours, start, fog, sun);
    for (const theme of ['light', 'dark'] as const) {
      const night = stops[2]![theme];
      // Clear a quarter of an hour before the marker, an eighth of the night on it.
      expect(skyGradient(stops, theme)).toContain(
        `transparent calc(2.5 * var(--wx-column-width)), color-mix(in srgb,${night},transparent 88%) calc(2.75 * var(--wx-column-width)), `,
      );
    }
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
    const brightness = (color: string) => {
      const [r, g, b] = color
        .match(/#[\da-f]{6}/i)![0]
        .slice(1)
        .match(/../g)!
        .map((x) => parseInt(x, 16));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect(brightness(colors[3]!)).toBeLessThan(brightness(colors[2]!));
    expect(brightness(colors[5]!)).toBeGreaterThan(brightness(colors[2]!));
    if (palette === 'light') {
      // Darker violet than rain, but translucent: 48 % × 62 % layer opacity ≈ 30 % coverage.
      expect(brightness(colors[4]!)).toBeLessThan(brightness(colors[3]!));
      expect(colors[4]).toMatch(/ 48%,transparent\)$/);
    } else {
      // The dark surface lights the storm with amber, so it never looks like more rain.
      expect(colors[4]).toContain('#d9962e');
    }
  });

  it('noc ve světlém motivu je průsvitná, v tmavém plná', () => {
    const at = Date.parse('2026-07-15T23:30:00Z');
    const stops = hourlySky([sample(now), sample(at)], now, current, []);
    expect(stops[1]!.scene.phase).toBe('night');
    // The stylesheet may lower the alpha on a pale card; 48 % is the cap.
    expect(stops[1]!.light).toMatch(
      /^color-mix\(in srgb,color-mix\(.+\) var\(--wx-night-alpha,48%\),transparent\)$/,
    );
    // Blue unless the stylesheet names another tint (the light fog card does).
    expect(stops[1]!.light).toContain(' 62%,var(--wx-night-tint,#4a6cd0))');
    expect(stops[1]!.dark).toBe(stops[1]!.scene.top);
  });

  it('vybraný den začínající o půlnoci otevře sklem hera, noc až od večera', () => {
    const start = Date.parse('2026-07-15T22:00:00Z'); // 0:00 Prague, the next day
    const sun = sunEvents(start, start + 24 * hour);
    const hours = Array.from({ length: 24 }, (_, i) => sample(start + i * hour));
    const stops = hourlySky(hours, now, current, sun);
    expect(stops.slice(0, 5).every((s) => s.scene.phase === 'night')).toBe(true);
    // The first visible columns (≥ 5, ≈ 250 px) carry no night tone at all: glass, then only
    // the warm glow that the sunrise ramp spills ahead of itself.
    for (const stop of stops.slice(0, 5)) {
      expect(stop).toMatchObject({ light: 'transparent', dark: 'transparent' });
    }
    expect(stops[5]!.edge).toMatchObject({ type: 'rise' });
    expect(skyGradient(stops, 'light')).toContain(
      'color-mix(in srgb,transparent,#ffb483 35%) calc(',
    );
    // The following evening is night again and tinted as usual.
    expect(stops.at(-1)!.scene.phase).toBe('night');
    expect(stops.at(-1)!.light).not.toBe('transparent');
    // Leading night rain still shows the rain.
    const wet = hourlySky([sample(start, 'rain'), ...hours.slice(1)], now, current, sun);
    expect(wet[0]!.light).not.toBe('transparent');
  });

  it.each(['2026-06-21', '2026-12-21', '2026-03-20'])(
    'východ a západ %s rozloží náběh noci na hodinu za značkou',
    (date) => {
      const start = Date.parse(date + 'T00:00:00Z');
      const sun = sunEvents(start, start + 24 * hour);
      const hours = Array.from({ length: 24 }, (_, i) => sample(start + i * hour));
      const stops = hourlySky(hours, start - hour, current, sun);
      expect(stops).toHaveLength(hours.length);
      expect(sun).toHaveLength(2);
      for (const { time, type } of sun) {
        const i = Math.round((time - start) / hour);
        expect(stops[i]!.scene.phase).toBe('twilight');
        const x = stops[i]!.edge!.x;
        expect(x).toBeCloseTo((time - start) / hour + 0.5, 6);
        for (const theme of ['light', 'dark'] as const) {
          const gradient = skyGradient(stops, theme);
          const direction = type === 'set' ? 1 : -1;
          const day = stops[i]![theme];
          const night = stops[i + direction]![theme];
          const at = (offset: number) =>
            `calc(${+(x + direction * offset).toFixed(4)} * var(--wx-column-width))`;
          // Pure glow a quarter of an hour before the marker, 12 % of the night on it; the glow
          // thins out through the night side, so orange never meets blue at a line.
          const onMarker = `color-mix(in srgb,${night},${day} 88%) ${at(0)}`;
          const ramp =
            type === 'set'
              ? `${day} ${at(-0.25)}, ${onMarker}, color-mix(in srgb,${night},${day} 62%) calc(`
              : `${night},${day} 62%) ${at(0.25 * reach(i, x, direction))}, ${onMarker}, ${day} ${at(-0.25)}`;
          expect(gradient).toContain(ramp);
          // The ramp is whole within an hour and never passes the next column centre.
          const end = x + direction * reach(i, x, direction);
          expect(gradient).toContain(
            type === 'set'
              ? `%) calc(${+(x + 0.75 * reach(i, x, 1)).toFixed(4)} * var(--wx-column-width)), ${night} calc(${+end.toFixed(4)} * var(--wx-column-width))`
              : `${night} calc(${+end.toFixed(4)} * var(--wx-column-width)), color-mix(`,
          );
          expect(Math.abs(end - x)).toBeLessThanOrEqual(1);
          expect(direction * (i + direction + 0.5 - end)).toBeGreaterThanOrEqual(-1e-9);
        }
      }
    },
  );

  it('jasno a polojasno ve dne nechají sklo hera beze změny, Teď ani vedle soumraku', () => {
    const stops = hourlySky(
      [sample(now), sample(now + hour, 'partly'), sample(now + 2 * hour, 'clear')],
      now,
      current,
      [],
    );
    expect(stops.map((s) => s.light)).toEqual(['transparent', 'transparent', 'transparent']);
    const start = Date.parse('2026-07-15T00:00:00Z');
    const sun = sunEvents(start, start + 24 * hour);
    const sunset = sun.at(-1)!.time;
    const i = Math.round((sunset - start) / hour);
    const at = start + (i - 1) * hour + 300_000;
    const hours = Array.from({ length: 4 }, (_, k) => sample(start + (i - 1 + k) * hour));
    const dusk = hourlySky(hours, at, skyScene('clear', new Date(at)), sun);
    expect(dusk[1]!.scene.phase).toBe('twilight');
    expect(dusk[0]).toMatchObject({ light: 'transparent', dark: 'transparent' });
    // The hour after dusk is plain night; the glow reaches it only through the sunset ramp.
    expect(dusk[2]!.scene.phase).toBe('night');
    expect(dusk[2]!.light).not.toContain('#ffb483');
    expect(dusk[2]!.dark).toBe(dusk[2]!.scene.top);
    expect(skyGradient(dusk, 'dark')).toContain(`color-mix(in srgb,${dusk[2]!.dark},#975f77 35%)`);
  });
});

/** Columns from the marker to the next column centre on the night side, at most one. */
const reach = (i: number, x: number, direction: number) =>
  Math.min(1, 1 + direction * (i + 0.5 - x));

describe('pás při zvolené chvíli (#228)', () => {
  it('nechá průhledné hodiny shodné se zobrazenou oblohou, Teď drží pozorování', () => {
    const at = Date.parse('2026-12-18T19:05:00Z');
    const observed = skyScene('clear', new Date(at));
    const hours = [sample(at), sample(at + 18 * hour, 'rain'), sample(at + 19 * hour, 'clear')];
    const shown = skyScene('rain', new Date(at + 18 * hour));
    const plain = hourlySky(hours, at, observed, []);
    expect(plain[1]!.light).not.toBe('transparent');
    const picked = hourlySky(hours, at, observed, [], shown);
    expect(picked[0]!.scene).toBe(observed);
    expect(picked[0]!.light).not.toBe('transparent');
    expect(picked[1]).toMatchObject({ light: 'transparent', dark: 'transparent' });
    expect(picked[2]!.light).not.toBe('transparent');
  });
});
