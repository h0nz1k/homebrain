import { describe, expect, it } from 'vitest';
import { buildMockSnapshot } from '../fixtures.js';
import { bandPath, smoothPath } from './curve.js';
import { weatherStyles } from './weatherStyles.js';
import {
  conditionSentence,
  dailyWithToday,
  dayRange,
  hourlyDayRanges,
  pragueDate,
  lightDaySkyPhoto,
  skyGroup,
  skyPhase,
  skyScene,
  isSunDown,
  moonEcliptic,
  moonEvents,
  moonIllumination,
  moonLitPath,
  moonPhaseText,
  moonPosition,
  sunElevationDeg,
  sunEvents,
} from './sky.js';

describe('sunElevationDeg', () => {
  it('matches the solar geometry of central Czechia', () => {
    // Summer solstice, solar noon ≈ 11:00 UTC at 15.5° E: 90 − 49.8 + 23.44 ≈ 63.6°
    expect(sunElevationDeg(new Date('2026-06-21T11:00:00Z'))).toBeCloseTo(63.6, 0);
    // Winter solstice noon ≈ 16.8°
    expect(sunElevationDeg(new Date('2026-12-21T11:00:00Z'))).toBeCloseTo(16.8, 0);
    // Midnight is always below the horizon
    expect(sunElevationDeg(new Date('2026-06-21T23:00:00Z'))).toBeLessThan(-10);
  });
});

describe('sunEvents', () => {
  it('najde západ a východ slunce v pořadí a na minutu shodně s predikátem noci', () => {
    const from = Date.parse('2026-07-15T13:00:00Z');
    const events = sunEvents(from, from + 24 * 3_600_000);
    expect(events.map(({ type }) => type)).toEqual(['set', 'rise']);
    // Centre of Czechia in mid-July: sunset about 21:01 and sunrise about 5:07 Prague time.
    expect(new Date(events[0]!.time).toISOString()).toMatch(/^2026-07-15T19:0[01]/);
    expect(new Date(events[1]!.time).toISOString()).toMatch(/^2026-07-16T03:0[67]/);
    for (const { time, type } of events) {
      expect(isSunDown(time - 60_000)).toBe(type === 'rise');
      expect(isSunDown(time + 60_000)).toBe(type === 'set');
    }
    expect(sunEvents(from, from + 3_600_000)).toEqual([]);
  });
});

describe('lightDaySkyPhoto', () => {
  it('maps a light day to a sky file and leaves snow, night, low sun and dark theme on the gradient', () => {
    expect(lightDaySkyPhoto('light', 'day', 'clear', 1.8)).toBe('sky-light-clear.webp');
    expect(lightDaySkyPhoto('light', 'day', 'grey', 1.2)).toBe('sky-light-grey.webp');
    expect(lightDaySkyPhoto('light', 'day', 'rain', 0.4)).toBe('sky-light-rain.webp');
    expect(lightDaySkyPhoto('light', 'day', 'storm', 2)).toBe('sky-light-storm.webp');
    expect(lightDaySkyPhoto('light', 'day', 'partly', 1)).toBe('sky-light-partly.webp');
    expect(lightDaySkyPhoto('light', 'day', 'partly', 0.99)).toBe('sky-light-partly-mobile.webp');
    expect(lightDaySkyPhoto('light', 'day', 'snow', 1.4)).toBeNull();
    expect(lightDaySkyPhoto('light', 'day', 'other' as never, 1.4)).toBeNull();
    expect(lightDaySkyPhoto('light', 'night', 'clear', 1.4)).toBeNull();
    expect(lightDaySkyPhoto('light', 'twilight', 'rain', 1.4)).toBeNull();
    expect(lightDaySkyPhoto('light', 'low', 'clear', 0.5)).toBeNull();
    expect(lightDaySkyPhoto('dark', 'day', 'clear', 1.4)).toBeNull();
    expect(lightDaySkyPhoto('dark', 'day', 'storm', 0.4)).toBeNull();
    expect(lightDaySkyPhoto('system', 'day', 'partly', 0.5, false)).toBeNull();
    expect(lightDaySkyPhoto('system', 'day', 'partly', 0.5, true)).toBe(
      'sky-light-partly-mobile.webp',
    );
    const noon = skyScene('clear', new Date('2026-06-21T11:00:00Z'));
    expect(lightDaySkyPhoto('light', noon.phase, noon.group, 1.6)).toBe('sky-light-clear.webp');
    const night = skyScene('thunder', new Date('2026-06-21T23:00:00Z'));
    expect(night).toMatchObject({ phase: 'night', group: 'storm' });
    expect(lightDaySkyPhoto('light', night.phase, night.group, 1.6)).toBeNull();
    const low = skyScene('snow', new Date('2026-10-31T14:30:00Z'));
    expect(low.phase).toBe('low');
    expect(lightDaySkyPhoto('light', low.phase, low.group, 0.8)).toBeNull();
    expect(skyGroup('unknown')).toBe('grey');
    expect(lightDaySkyPhoto('light', 'day', skyGroup('unknown'), 2)).toBe('sky-light-grey.webp');
  });

  it.each(['grey', 'fog'] as const)('diffuses the cloud photo through daylight for %s', (group) => {
    for (const phase of ['day', 'low'] as const) {
      expect(lightDaySkyPhoto('light', phase, group, 0.6)).toBe('sky-light-grey.webp');
      expect(lightDaySkyPhoto('system', phase, group, 2, true)).toBe('sky-light-grey.webp');
      expect(lightDaySkyPhoto('system', phase, group, 2, false)).toBeNull();
      expect(lightDaySkyPhoto('dark', phase, group, 1)).toBeNull();
    }
    for (const phase of ['twilight', 'night'] as const)
      expect(lightDaySkyPhoto('light', phase, group, 1)).toBeNull();
  });

  it('paints one photo above the fallback gradient for the full forecast', () => {
    const scenes = [
      'day-clear',
      'day-partly',
      'day-grey',
      'day-rain',
      'day-storm',
      'day-fog',
      'low-grey',
      'low-fog',
    ];
    for (const theme of ['light', 'system']) {
      const scope = `[data-theme='${theme}'] .wx-forecast[data-wx-bright]`;
      const photoHero = `${scope}:is(${scenes.map((scene) => `[data-sky='${scene}']`).join(',')})`;
      for (const scene of scenes) {
        expect(weatherStyles).toContain(`${scope}[data-sky='${scene}']{--wx-sky-photo:url(`);
      }
      const skyRule = weatherStyles.split(`${photoHero} .wx-sky::before{`)[1]?.split('}')[0];
      expect(skyRule?.trim()).toBe(
        'content:"";position:absolute;inset:0;\n  background:var(--wx-sky-photo) var(--wx-sky-position,right top)/cover no-repeat',
      );
      expect(weatherStyles).not.toContain('.wx-sky::after');
      expect(weatherStyles).not.toMatch(/\.wx-hour-sky[^}]*--wx-sky-photo/);
      expect(weatherStyles).toContain(
        `${photoHero} .wx-sky{background:linear-gradient(165deg,var(--sky-la),var(--sky-lb))}`,
      );
    }
    expect(weatherStyles).toContain('aspect-ratio < 1');
    expect(weatherStyles).toContain('sky-light-partly-mobile');
  });

  it('uses one glass layer over the whole scene, solid without blur support', () => {
    const paint = weatherStyles.split('.wx-glass{')[1]?.split('}')[0];
    expect(paint).toContain('inset:0');
    expect(paint).toContain('background:var(--wx-glass)');
    expect(paint).toContain('backdrop-filter:var(--wx-scrim-blur)');
    expect(weatherStyles.match(/background:var\(--wx-glass\)/g)).toHaveLength(1);
    expect(weatherStyles).toContain('--wx-scrim-alpha:1');
    expect(weatherStyles).toContain('--wx-scrim-blur:none');
    expect(weatherStyles).toContain('@media (prefers-reduced-transparency:no-preference)');
  });
});

/** WCAG relative luminance of the actual sRGB palette stops, before the CSS scrim. */
function luminance(hex: string): number {
  const linear = (offset: number) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

describe('diffuse daylight', () => {
  const noon = new Date('2026-06-21T11:00:00Z');
  const winter = new Date('2026-12-17T14:00:00+01:00');

  it.each([
    ['day', noon],
    ['low', winter],
  ] as const)('keeps fog > grey > rain > storm at both gradient stops (%s)', (phase, at) => {
    const scenes = (['fog', 'overcast', 'rain', 'thunder'] as const).map((c) => skyScene(c, at));
    expect(scenes[0]).toMatchObject({ phase, group: 'fog' });
    for (const theme of ['light', 'dark'] as const) {
      for (const stop of ['top', 'bottom'] as const) {
        const [fog, grey, rain, storm] = scenes.map((scene) =>
          luminance((theme === 'light' ? scene.light! : scene)[stop]),
        );
        const label = `${phase} ${theme} ${stop}`;
        expect(fog, label).toBeGreaterThan(grey!);
        expect(grey, label).toBeGreaterThan(rain!);
        expect(rain, label).toBeGreaterThan(storm!);
        expect(fog! - storm!, label).toBeGreaterThanOrEqual(0.15);
      }
    }
  });

  it('keeps the light fog pane a tenth paler than overcast under a half-white veil', () => {
    const [fog, grey] = (['fog', 'overcast'] as const).map((c) => skyScene(c, winter).light!);
    for (const stop of ['top', 'bottom'] as const)
      expect(luminance(fog![stop]) / luminance(grey![stop]), stop).toBeGreaterThanOrEqual(1.1);
    const veil = weatherStyles.match(/--wx-veil:linear-gradient\(rgb\(255 255 255 \/ (\.\d+)\)/);
    expect(Number(veil?.[1])).toBeGreaterThanOrEqual(0.5);
    expect(weatherStyles).toContain('background-image:var(--wx-veil),');
  });

  it('draws the light fog strata on the glass and the edge on the page sky, outside the sky mask', () => {
    const fog = "[data-theme='light'] .wx-forecast[data-wx-bright][data-sky$='-fog']";
    const page = "[data-theme='light'] .wx-page-sky[data-wx-bright][data-sky$='-fog']";
    const rule = (selector: string) => weatherStyles.split(`${selector}{`)[1]?.split('}')[0];
    expect(rule(`${fog} .wx-glass::before`)).toMatch(/repeating-linear-gradient\(.+mask-image:/s);
    // The pane runs to the end of the module (#256), so its edge belongs to the page sky.
    expect(rule(page)).toContain('box-shadow:inset 0 0 0 1px');
    expect(rule(`${fog} .wx-glass`)).not.toContain('box-shadow');
    // The forecast covers that edge, so it repeats it on the top and sides and stays open below.
    expect(rule(`${fog}::after`)).toMatch(
      /box-shadow:inset 1px 0 0 [^,]+,inset -1px 0 0 [^,]+,inset 0 1px 0 [^,]+$/,
    );
    expect(weatherStyles).not.toMatch(/-fog'\] \.wx-sky::before\{[^}]*repeating/);
  });

  it.each(['fog', 'cloudy', 'overcast'] as const)(
    'keeps %s cool and diffuse at 14:00 in winter',
    (condition) => {
      expect(sunElevationDeg(winter)).toBeCloseTo(11.68, 1);
      const day = skyScene(condition, noon);
      const low = skyScene(condition, winter);
      expect(low).toMatchObject({
        phase: 'low',
        top: day.top,
        bottom: day.bottom,
        glow: 'transparent',
        light: day.light,
        moon: null,
      });
      expect(low.light?.glow).toBe('transparent');
    },
  );

  it.each(['2026-12-17T15:00:00Z', '2026-12-17T22:00:00Z'])(
    'keeps fog dark after sunset at %s',
    (time) => {
      const grey = skyScene('overcast', new Date(time));
      expect(skyScene('fog', new Date(time))).toMatchObject({
        phase: grey.phase,
        top: grey.top,
        bottom: grey.bottom,
        light: null,
        glow: 'transparent',
        moon: null,
      });
    },
  );
});

describe('skyScene', () => {
  it('picks phase by sun elevation and palette by condition', () => {
    expect(skyPhase(-12)).toBe('night');
    expect(skyPhase(0)).toBe('twilight');
    expect(skyPhase(10)).toBe('low');
    expect(skyPhase(40)).toBe('day');
    expect(skyGroup('heavy_rain')).toBe('rain');
    expect(skyGroup('overcast')).toBe('grey');
    const noon = skyScene('clear', new Date('2026-06-21T11:00:00Z'));
    expect(noon).toMatchObject({ phase: 'day', group: 'clear', night: false });
    const night = skyScene('rain', new Date('2026-06-21T23:00:00Z'));
    expect(night).toMatchObject({ phase: 'night', group: 'rain', night: true });
    expect(night.top).not.toBe(noon.top);
  });
});

describe('conditionSentence', () => {
  it('reads condition, gusts, nowcast and the rest of the day in Czech', () => {
    const d = buildMockSnapshot('default');
    const s = conditionSentence(d, false);
    expect(s).toMatch(/^Oblačno/);
    expect(s).toContain('Slabý déšť za\u00a0~35\u00a0min');
    expect(s).not.toMatch(/light|moderate|heavy/);
    expect(s.endsWith('.')).toBe(true);
    expect(s).not.toContain('..');
  });
  it('says rain is just starting instead of "za ~0 min"', () => {
    const d = buildMockSnapshot('default');
    Object.assign(d.nowcast, { status: 'soon', eta_min: 0, intensity: 'light' });
    const s = conditionSentence(d, false);
    expect(s).toContain('Slabý déšť právě začíná');
    expect(s).not.toMatch(/~0|za\u00a0~/);
    d.nowcast.eta_min = 3;
    expect(conditionSentence(d, false)).toContain('Slabý déšť za\u00a0~3\u00a0min');
  });
  it('names the upcoming Prague storm hour, never a past storm or the late-night low as daytime', () => {
    const d = buildMockSnapshot('calm', '2026-07-15T12:05:00Z');
    d.current = { ...d.current, condition: 'clear', t2m: 26.8, wind: 3, gust: 6 };
    d.hourly = d.hourly
      .slice(0, 10)
      .map((p, i) => ({ ...p, condition: i === 5 ? 'thunder' : 'clear', t2m: 27 - i }));
    expect(conditionSentence(d, false)).toBe('Jasno. Kolem 19 h bouřky.');
    d.generated_at = '2026-07-15T18:05:00Z';
    expect(conditionSentence(d, false)).toBe('Jasno. Do noci ochlazení na 18°.');
  });
  it('says “Jasná noc” for a clear night', () => {
    const d = buildMockSnapshot('calm');
    d.current = { ...d.current, condition: 'clear', gust: 2, wind: 1 };
    expect(conditionSentence(d, true)).toMatch(/^Jasná noc/);
  });
});

describe('smoothPath', () => {
  it('draws cubic Béziers through every sample without overshoot', () => {
    const pts: [number, number][] = [
      [0, 10],
      [10, 10],
      [20, 0],
      [30, 0],
    ];
    const p = smoothPath(pts);
    expect(p.startsWith('M0,10')).toBe(true);
    expect(p.match(/C/g)).toHaveLength(3);
    // monotone: control points of a flat segment stay flat
    expect(p).toContain('C3.3,10 6.7,10 10,10');
    expect(smoothPath([])).toBe('');
    expect(bandPath(pts, pts).endsWith('Z')).toBe(true);
  });
});

describe('today min/max – hero and 10-day row share one source', () => {
  it('reproduces the 2–10° vs 4–11° mismatch and fixes it', () => {
    const d = buildMockSnapshot('default');
    const r = dayRange(d);
    const raw = d.daily.find((x) => x.date === '2026-10-31')!;
    // the bug: raw Open-Meteo daily model mean ≠ station + blend used by the hero
    expect([Math.round(raw.tmin!), Math.round(raw.tmax!)]).not.toEqual([
      Math.round(r.min!),
      Math.round(r.max!),
    ]);
    const today = dailyWithToday(d).find((x) => x.date === '2026-10-31')!;
    expect(today.tmin).toBe(r.min);
    expect(today.tmax).toBe(r.max);
    // spread band still contains the shown values
    expect(today.tmin_lo!).toBeLessThanOrEqual(today.tmin!);
    expect(today.tmax_hi!).toBeGreaterThanOrEqual(today.tmax!);
  });
  it('later days covered by the hourly mix use its min/max, the rest keep the daily model', () => {
    const d = buildMockSnapshot('default');
    const ranges = hourlyDayRanges(d);
    const out = dailyWithToday(d);
    for (const [i, x] of d.daily.entries()) {
      const o = out[i]!;
      if (x.date === '2026-10-31') continue;
      const h = ranges.get(x.date);
      if (h) {
        const temps = d.hourly
          .filter((p) => pragueDate(Date.parse(p.t)) === x.date && p.t2m != null)
          .map((p) => p.t2m!);
        expect(o.tmin).toBe(Math.min(...temps));
        expect(o.tmax).toBe(Math.max(...temps));
        expect(o.tmin_lo!).toBeLessThanOrEqual(o.tmin!);
        expect(o.tmin_hi!).toBeGreaterThanOrEqual(o.tmin!);
        expect(o.tmax_lo!).toBeLessThanOrEqual(o.tmax!);
        expect(o.tmax_hi!).toBeGreaterThanOrEqual(o.tmax!);
      } else {
        expect(o).toEqual(x);
      }
    }
    // the 49 h mock covers at least one full later day, and the 10-day tail stays on the model
    expect(ranges.size).toBeGreaterThanOrEqual(1);
    expect(out[out.length - 1]).toEqual(d.daily[d.daily.length - 1]);
  });
  it('only a COMPLETE Prague day counts as covered (partial and DST days)', () => {
    const d = buildMockSnapshot('default');
    const base = d.hourly[0]!;
    const hours = (fromIso: string, n: number, t2m: (i: number) => number) =>
      Array.from({ length: n }, (_, i) => ({
        ...base,
        t: new Date(Date.parse(fromIso) + i * 3600000).toISOString(),
        t2m: t2m(i),
      }));
    // 2026-11-02 Prague = 2026-11-01T23:00Z … 2026-11-02T22:00Z (24 h), then half of 11-03
    d.hourly = hours('2026-11-01T23:00:00Z', 36, (i) => (i < 24 ? i - 5 : 40));
    const r = hourlyDayRanges(d);
    expect(r.get('2026-11-02')).toEqual({ min: -5, max: 18 });
    expect(r.has('2026-11-03')).toBe(false); // ends 10:00 Prague → partial, keep model
    // 2026-10-25 has 25 h in Prague (CEST → CET): 2026-10-24T22:00Z … 2026-10-25T22:00Z
    d.hourly = hours('2026-10-24T22:00:00Z', 25, (i) => i);
    expect(hourlyDayRanges(d).get('2026-10-25')).toEqual({ min: 0, max: 24 });
    // missing the first hour → not covered
    d.hourly = hours('2026-10-24T23:00:00Z', 24, (i) => i);
    expect(hourlyDayRanges(d).has('2026-10-25')).toBe(false);
  });
  it('cuts the day at Prague midnight, not UTC/browser midnight', () => {
    expect(pragueDate(Date.parse('2026-10-31T22:59:00Z'))).toBe('2026-10-31');
    expect(pragueDate(Date.parse('2026-10-31T23:30:00Z'))).toBe('2026-11-01'); // 00:30 CET
    expect(pragueDate(Date.parse('2026-07-01T22:30:00Z'))).toBe('2026-07-02'); // 00:30 CEST
    const d = buildMockSnapshot('default');
    d.station.derived.today_min = null;
    d.station.derived.today_max = null;
    d.current = { ...d.current, t2m: 5 };
    d.hourly = [
      { ...d.hourly[0]!, t: '2026-10-31T22:30:00Z', t2m: 3 }, // 23:30 Prague – today
      { ...d.hourly[0]!, t: '2026-10-31T23:30:00Z', t2m: -9 }, // 00:30 Prague – tomorrow
    ];
    expect(dayRange(d)).toMatchObject({ min: 3, max: 5 });
  });
});

describe('Měsíc (#227)', () => {
  // Meeus, Astronomical Algorithms (2nd ed.), example 47.a: 1992-04-12 0h TD
  // λ = 133.162655°, β = −3.229126°, Δ = 368 409.7 km; example 48.a: k = 0.6786.
  it('odpovídá Meeusovým příkladům 47.a a 48.a', () => {
    const at = new Date('1992-04-12T00:00:00Z');
    const { lambda, beta, distanceKm } = moonEcliptic(at);
    expect(Math.abs(lambda - 133.162655)).toBeLessThan(0.05);
    expect(Math.abs(beta - -3.229126)).toBeLessThan(0.05);
    expect(Math.abs(distanceKm - 368409.7)).toBeLessThan(100);
    const lit = moonIllumination(at);
    expect(Math.abs(lit.fraction - 0.6786)).toBeLessThan(0.02);
    expect(lit).toMatchObject({ waxing: true, name: 'dorůstající Měsíc' });
    expect(moonPhaseText(lit)).toBe('Dorůstající Měsíc, 68\u00a0%');
  });

  // Instants (UTC) from the U.S. Naval Observatory phase table,
  // https://aa.usno.navy.mil/api/moon/phases/year?year=2026 (and year=2027).
  it.each([
    ['2026-01-03T10:03:00Z', 'úplněk'],
    ['2026-03-03T11:38:00Z', 'úplněk'],
    ['2026-12-24T01:28:00Z', 'úplněk'],
    ['2027-02-20T23:23:00Z', 'úplněk'],
    ['2026-08-12T17:37:00Z', 'nov'],
    ['2026-12-09T00:52:00Z', 'nov'],
    ['2027-02-06T15:56:00Z', 'nov'],
    ['2027-08-02T10:05:00Z', 'nov'],
  ] as const)('%s je %s podle USNO', (iso, name) => {
    const lit = moonIllumination(new Date(iso));
    expect(lit.name).toBe(name);
    if (name === 'úplněk') expect(lit.fraction).toBeGreaterThan(0.99);
    else expect(lit.fraction).toBeLessThan(0.01);
  });

  it('pojmenuje čtvrti a rozliší dorůstání od ubývání', () => {
    // USNO: first quarter 2026-12-17 05:42 UTC, last quarter 2026-01-10 15:48 UTC.
    const first = moonIllumination(new Date('2026-12-17T05:42:00Z'));
    expect(first).toMatchObject({ name: 'první čtvrť', waxing: true });
    expect(Math.abs(first.fraction - 0.5)).toBeLessThan(0.02);
    const last = moonIllumination(new Date('2026-01-10T15:48:00Z'));
    expect(last).toMatchObject({ name: 'poslední čtvrť', waxing: false });
    expect(moonIllumination(new Date('2026-12-12T18:00:00Z')).name).toBe('dorůstající srpek');
    expect(moonIllumination(new Date('2026-12-28T00:00:00Z')).name).toBe('ubývající Měsíc');
    expect(moonIllumination(new Date('2027-01-04T06:00:00Z')).name).toBe('ubývající srpek');
  });

  it('vychází na východě, kulminuje na jihu a zapadá na západě', () => {
    const from = Date.parse('2026-12-16T00:00:00Z');
    const events = moonEvents(from, from + 24 * 3_600_000);
    expect(events.map(({ type }) => type)).toEqual(['rise', 'set']);
    const [rise, set] = events;
    expect(moonPosition(new Date(rise!.time)).azimuth).toBeLessThan(135);
    expect(moonPosition(new Date(set!.time)).azimuth).toBeGreaterThan(225);
    const mid = moonPosition(new Date((rise!.time + set!.time) / 2));
    expect(Math.abs(mid.azimuth - 180)).toBeLessThan(15);
    // Upper transit: 90° − 49.8° + declination (about −10° a day before first quarter).
    expect(mid.altitude).toBeGreaterThan(20);
    expect(mid.altitude).toBeLessThan(40);
  });

  it('vykreslí Měsíc v noci nad obzorem, ne pod ním, ne při novu a ne ve dne', () => {
    // 2026-12-16 21:00 UTC: waxing crescent low in the south-west.
    const evening = skyScene('clear', new Date('2026-12-16T21:00:00Z'));
    expect(evening.phase).toBe('night');
    expect(evening.moon).toMatchObject({ waxing: true });
    expect(evening.moon!.x).toBeGreaterThan(60);
    // Moonlight comes from the disc's own halo layer, not the sky-wide glow.
    expect(evening.glow).toMatch(/,0\)$/);
    // The same night after moonset (≈ 22:35 UTC): nothing drawn, no halo.
    const late = skyScene('clear', new Date('2026-12-17T01:00:00Z'));
    expect(moonPosition(new Date('2026-12-17T01:00:00Z')).altitude).toBeLessThan(0);
    expect(late.moon).toBeNull();
    expect(late.glow).toMatch(/,0\)$/);
    // New moon night and broad daylight.
    expect(skyScene('clear', new Date('2026-12-09T00:52:00Z')).moon).toBeNull();
    expect(skyScene('clear', new Date('2026-12-24T11:00:00Z')).moon).toBeNull();
    // Full moon at 1:28 UTC on Christmas Eve stands high in the south-west.
    const full = skyScene('clear', new Date('2026-12-24T01:28:00Z')).moon!;
    expect(full.fraction).toBeGreaterThan(0.99);
    expect(full.depth).toBeLessThan(0.2);
    // Overcast hides it, partly cloudy dims it.
    expect(skyScene('overcast', new Date('2026-12-24T01:28:00Z')).moon).toBeNull();
    expect(skyScene('partly', new Date('2026-12-24T01:28:00Z')).moon!.opacity).toBeLessThan(1);
  });

  it('kreslí osvětlenou stranu dorůstajícího Měsíce vpravo', () => {
    expect(moonLitPath(0, true, 10)).toBe('');
    // Waxing crescent: right limb (sweep 1), terminator bulging right (sweep 0).
    expect(moonLitPath(0.25, true, 10)).toBe('M0 -10A10 10 0 0 1 0 10A5 10 0 0 0 0 -10Z');
    // Waning gibbous: left limb, terminator bulging right.
    expect(moonLitPath(0.75, false, 10)).toBe('M0 -10A10 10 0 0 0 0 10A5 10 0 0 0 0 -10Z');
    expect(moonLitPath(1, true, 10)).toBe('M0 -10A10 10 0 0 1 0 10A10 10 0 0 1 0 -10Z');
  });
});
