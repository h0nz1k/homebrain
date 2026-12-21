import { describe, expect, it } from 'vitest';
import { buildMockSnapshot, MOCK_NOW, mockNow } from '../fixtures.js';
import { pragueDate } from './sky.js';
import {
  formatSelectedHour,
  hourlyColumnTime,
  hourlyDegrees,
  hourlyDetailTime,
  hourlyFeelsLike,
  hourlyMillimetres,
  hourlySummary,
  hourlyWindow,
  isDaytimeShower,
  plottedTemperature,
  startsDay,
  temperatureAxis,
  skyMoment,
  skyMomentLabel,
} from './hourly.js';

const now = Date.parse(MOCK_NOW);
const hours = buildMockSnapshot().hourly;

describe('denní přeháňky', () => {
  const hour = {
    condition: 'rain' as const,
    cloud: 40,
    wmo: null as number | null,
  };
  it('kreslí slunce u WMO 80–82 a u slabého deště pod 70 % oblačnosti, v noci ne', () => {
    expect(isDaytimeShower(hour, false)).toBe(true);
    expect(isDaytimeShower({ ...hour, cloud: 70 }, false)).toBe(false);
    expect(isDaytimeShower({ ...hour, cloud: null }, false)).toBe(false);
    expect(isDaytimeShower({ ...hour, condition: 'heavy_rain', cloud: 40 }, false)).toBe(false);
    expect(isDaytimeShower({ condition: 'heavy_rain', cloud: 90, wmo: 82 }, false)).toBe(true);
    expect(isDaytimeShower({ condition: 'rain', cloud: 90, wmo: 80 }, false)).toBe(true);
    expect(isDaytimeShower({ condition: 'fog', cloud: 100, wmo: 80 }, false)).toBe(false);
    expect(isDaytimeShower({ condition: 'snow', cloud: 20, wmo: 80 }, false)).toBe(false);
    expect(isDaytimeShower(hour, true)).toBe(false);
    expect(isDaytimeShower({ ...hour, wmo: 81 }, true)).toBe(false);
  });
});

describe('hodinový pás', () => {
  it('staví osu z celých stupňů, které tiskne pás, a drží ji jedinou pro všechny sloupce', () => {
    const axis = temperatureAxis([null, -2.2, 0.4, 3.3, 0])!;
    // Rounded range −2…3 is padded evenly to 8 °C and out to whole degrees.
    expect([axis.low, axis.high]).toEqual([-4, 5]);
    expect(axis.position(3)).toBeCloseTo(2 / 9);
    expect(axis.position(0)).toBeCloseTo(5 / 9);
    const wide = temperatureAxis([-12, 4, 9])!;
    expect([wide.low, wide.high]).toEqual([-12, 9]);
    expect(wide.position(9)).toBe(0);
    expect(wide.position(-12)).toBe(1);
    expect(temperatureAxis([null])).toBeNull();
  });

  it('klade 0 °C mezi záporné a kladné teploty s odstupem celého stupně', () => {
    // Frost scenario of the mock: the labels read −5 … 3, the samples carry decimals.
    const samples = [0.7, 1.6, 2.9, 0.4, -0.6, -1.4, -4.6];
    const axis = temperatureAxis(samples)!;
    const y = (value: number) => axis.position(plottedTemperature(value));
    const degree = 1 / (axis.high - axis.low);
    for (const value of samples) {
      const label = plottedTemperature(value);
      if (label > 0) expect(y(0) - y(value)).toBeGreaterThanOrEqual(degree - 1e-9);
      if (label < 0) expect(y(value) - y(0)).toBeGreaterThanOrEqual(degree - 1e-9);
      if (label === 0) expect(y(value)).toBe(y(0));
    }
    expect(y(-0.6)).toBeGreaterThan(y(0));
    expect(y(0)).toBeGreaterThan(y(0.7));
    expect(Object.is(plottedTemperature(-0.4), 0)).toBe(true);
    // A two-degree day still spends a quarter of the band; sub-degree noise stays flat.
    const still = temperatureAxis([5.1, 5.3, 5.2])!;
    expect(still.position(5) - still.position(5)).toBe(0);
    expect(still.high - still.low).toBe(8);
  });

  it('bere jednotlivé hodiny od Teď a při výběru dne respektuje pražskou půlnoc', () => {
    const main = hourlyWindow(hours, now, null);
    expect(main).toEqual(hours.slice(0, 24));
    const today = hourlyWindow(hours, now, '2026-10-31');
    expect(today[0]).toBe(hours[0]);
    expect(today).toHaveLength(14);
    const tomorrow = hourlyWindow(hours, now, '2026-11-01');
    expect(tomorrow).toHaveLength(24);
    expect(tomorrow.every((hour) => pragueDate(Date.parse(hour.t)) === '2026-11-01')).toBe(true);
    expect(hourlyWindow(hours, now, '2026-11-08')).toEqual([]);
  });

  it('formátuje Teď, dnešní hodinu, zítřejší hodinu a přechod dne', () => {
    expect(hourlyDetailTime(Date.parse(hours[0]!.t), now)).toBe('Teď');
    expect(hourlyDetailTime(Date.parse(hours[10]!.t), now)).toBe('20:00');
    expect(hourlyDetailTime(Date.parse(hours[14]!.t), now)).toBe('zítra 0:00');
    expect(hourlyDetailTime(Date.parse(hours[29]!.t), now)).toBe('zítra 15:00');
    expect(hourlyColumnTime(Date.parse(hours[14]!.t), now, Date.parse(hours[13]!.t))).toBe('Ne');
  });

  it('píše vybranou hodinu jako čas s minutami', () => {
    expect(formatSelectedHour(19)).toBe('19:00');
    expect(formatSelectedHour(0)).toBe('0:00');
    expect(formatSelectedHour(23)).toBe('23:00');
  });

  it('píše v pásu holá čísla hodin, o půlnoci značku dne a v detailu hodinu jako čas', () => {
    const at = (index: number) => Date.parse(hours[index]!.t);
    expect(hourlyColumnTime(at(0), now)).toBe('Teď');
    expect(hourlyColumnTime(at(10), now, at(9))).toBe('20');
    expect(hourlyColumnTime(at(29), now, at(28))).toBe('15');
    expect(startsDay(at(14), now, at(13))).toBe(true);
    expect(startsDay(at(15), now, at(14))).toBe(false);
    expect(startsDay(at(0), now)).toBe(false);
    for (let index = 1; index < 24; index += 1) {
      if (index === 14) continue;
      const label = hourlyColumnTime(at(index), now, at(index - 1));
      expect(label).toMatch(/^\d{1,2}$/);
      expect(hourlyDetailTime(at(index), now).endsWith(`${label}:00`)).toBe(true);
    }
  });

  it('formátuje úhrny s desetinnou čárkou a zachová setiny u stopových srážek', () => {
    expect(hourlyMillimetres(0.5)).toBe('0,5 mm');
    expect(hourlyMillimetres(0.03)).toBe('0,03 mm');
  });

  it('určuje zítřek kalendářně i v noci s návratem zimního času', () => {
    const sunday = Date.parse('2026-10-24T22:00:00Z');
    expect(hourlyDetailTime(Date.parse('2026-10-26T14:00:00Z'), sunday)).toBe('zítra 15:00');
  });
  describe('souhrn srážek v hlavičce', () => {
    const plain = (text: string | null) => text?.replace(/\u00a0/g, ' ') ?? null;
    const strip = (scenario: 'showers' | 'downpour' | 'thaw') =>
      hourlyWindow(buildMockSnapshot(scenario).hourly, Date.parse(mockNow(scenario)), null);
    const dry = hours.slice(0, 6).map((hour) => ({ ...hour, precip: 0, pop: 0.05 }));
    const wetAt = (
      amounts: Record<number, number>,
      condition: (index: number) => 'rain' | 'snow' = () => 'rain',
    ) =>
      dry.map((hour, index) => ({
        ...hour,
        precip: amounts[index] ?? 0,
        condition: condition(index),
      }));

    it('řekne kdy a kolik: přeháňky, silný déšť, sníh přecházející v déšť', () => {
      expect(plain(hourlySummary(strip('showers')))).toBe('Přeháňky 18–21 h · celkem 1,4 mm');
      expect(plain(hourlySummary(strip('downpour')))).toBe(
        'Silný déšť 16 h až zítra 2 h · celkem 32,8 mm',
      );
      expect(plain(hourlySummary(strip('thaw')))).toBe(
        'Sníh, pak déšť 23 h až zítra 3 h · celkem 2,4 mm',
      );
    });

    it('rozliší suchý pás, pouhou šanci a stopové srážky', () => {
      expect(hourlySummary(dry)).toBe('Bez srážek');
      expect(plain(hourlySummary(dry.map((hour) => ({ ...hour, pop: 0.15 }))))).toBe(
        'Bez srážek · šance nejvýš 15 %',
      );
      expect(plain(hourlySummary(dry.map((hour) => ({ ...hour, pop: 0.4 }))))).toBe(
        'Srážky možné · 40 %',
      );
      // A trace that rounds to 0,0 mm with a low chance is still a dry strip.
      expect(plain(hourlySummary(wetAt({ 2: 0.04 })))).toBe('Bez srážek');
      expect(plain(hourlySummary(wetAt({ 2: 0.06 })))).toBe('Srážky možné · 5 %');
    });

    it('neprotiřečí nowcastu: déšť do hodiny uvede před suchý souhrn modelů', () => {
      const soon = (eta_min: number, intensity: string | null = 'light') =>
        ({ status: 'soon', eta_min, intensity }) as const;
      expect(plain(hourlySummary(dry, soon(0)))).toBe('Teď slabý déšť, pak bez srážek');
      expect(plain(hourlySummary(dry, soon(20)))).toBe('Slabý déšť za ~20 min, pak bez srážek');
      expect(plain(hourlySummary(dry, soon(20, null)))).toBe('Déšť za ~20 min, pak bez srážek');
      expect(
        plain(hourlySummary(dry, { status: 'raining', eta_min: 0, intensity: 'moderate' })),
      ).toBe('Teď mírný déšť, pak bez srážek');
      expect(plain(hourlySummary(dry, { status: 'stopping', eta_min: 0, intensity: null }))).toBe(
        'Teď déšť, pak bez srážek',
      );
      expect(
        plain(
          hourlySummary(
            dry.map((hour) => ({ ...hour, pop: 0.4 })),
            soon(0),
          ),
        ),
      ).toBe('Teď slabý déšť, pak srážky možné · 40 %');
      // Further than an hour away, dry or unknown: the models speak alone.
      expect(hourlySummary(dry, soon(61))).toBe('Bez srážek');
      expect(hourlySummary(dry, { status: 'dry', eta_min: null })).toBe('Bez srážek');
      expect(hourlySummary(dry, { status: 'unknown', eta_min: null })).toBe('Bez srážek');
      // A strip the models already call wet keeps its own wording.
      expect(plain(hourlySummary(strip('showers'), soon(0)))).toBe(
        'Přeháňky 18–21 h · celkem 1,4 mm',
      );
    });

    it('pojmenuje jedinou mokrou hodinu, sněžení, déšť a střídání', () => {
      // The mock strip starts at 10:00 Prague time.
      expect(plain(hourlySummary(wetAt({ 3: 0.6 })))).toBe('Přeháňky kolem 13 h · celkem 0,6 mm');
      expect(plain(hourlySummary(wetAt({ 1: 1.5, 2: 1 }, () => 'snow')))).toBe(
        'Sněžení 11–12 h · celkem 2,5 mm',
      );
      expect(plain(hourlySummary(wetAt({ 1: 0.3 }, () => 'snow')))).toBe(
        'Sněhové přeháňky kolem 11 h · celkem 0,3 mm',
      );
      expect(plain(hourlySummary(wetAt({ 0: 3, 1: 3, 2: 3, 3: 3 })))).toBe(
        'Déšť 10–13 h · celkem 12,0 mm',
      );
      expect(
        plain(hourlySummary(wetAt({ 1: 1, 2: 1, 3: 1 }, (i) => (i === 2 ? 'snow' : 'rain')))),
      ).toBe('Střídání sněhu a deště 11–13 h · celkem 3,0 mm');
      expect(plain(hourlySummary(wetAt({ 1: 1, 2: 1 }, (i) => (i === 2 ? 'snow' : 'rain'))))).toBe(
        'Déšť, pak sníh 11–12 h · celkem 2,0 mm',
      );
    });

    it('rozliší dvě vlny srážek od souvislého deště přes půlnoc', () => {
      const next24 = hourlyWindow(hours, now, null);
      expect(plain(hourlySummary(next24))).toBe('Déšť dnes i zítra · celkem 17,6 mm');
      const rain = next24.map((hour) => ({ ...hour, precip: 1, condition: 'rain' as const }));
      expect(plain(hourlySummary(rain))).toBe('Déšť po celých 24 h · celkem 24,0 mm');
      expect(plain(hourlySummary(rain.slice(4, 23)))).toBe(
        'Déšť 14 h až zítra 8 h · celkem 19,0 mm',
      );
      expect(plain(hourlySummary(rain.slice(0, 12)))).toBe('Déšť 10–21 h · celkem 12,0 mm');
    });

    it('mlčí, když úhrn některé hodiny chybí nebo pás nemá data', () => {
      expect(hourlySummary([])).toBeNull();
      expect(hourlySummary([{ ...dry[0]!, precip: null }, dry[1]!])).toBeNull();
    });
  });
  it('bere pocitovou teplotu z feels_like a bez ní ji odvodí z rosného bodu a větru', () => {
    expect(hourlyFeelsLike({ t2m: -5, td2m: -7.5, wind: 3.3, feels_like: -10.2 })).toBe(-10.2);
    // Steadman/BoM: 25 + 0,33 × 16,6 hPa − 0,7 × 3,3 − 4.
    expect(hourlyFeelsLike({ t2m: 25, td2m: 14.6, wind: 3.3 })).toBeCloseTo(24.2, 0);
    expect(hourlyFeelsLike({ t2m: 25, td2m: null, wind: 3 })).toBeNull();
    expect(hourlyFeelsLike({ t2m: null, td2m: 3, wind: 3 })).toBeNull();
    expect(hourlyDegrees(-4.5)).toBe('−5\u00a0°C');
    expect(hourlyDegrees(-4.6)).toBe('−5\u00a0°C');
    expect(hourlyDegrees(-0.4)).toBe('0\u00a0°C');
    expect(hourlyDegrees(24.7)).toBe('25\u00a0°C');
  });
});

describe('obloha zvolené chvíle (#228)', () => {
  const now = Date.parse('2026-12-18T19:05:00Z'); // 20:05 in Prague
  const hours = Array.from({ length: 48 }, (_, i) => ({
    t: new Date(Date.parse('2026-12-18T19:00:00Z') + i * 3_600_000).toISOString(),
    condition: (i === 18 ? 'rain' : 'clear') as 'rain' | 'clear',
  }));
  it('bere vybranou hodinu, u dne poledne a jinak Teď', () => {
    expect(skyMoment(hours, now, null, undefined)).toBeNull();
    expect(skyMoment(hours, now, null, hours[0]!.t)).toBeNull();
    // 18 h later = 14:00 Prague tomorrow
    expect(skyMoment(hours, now, null, hours[18]!.t)).toEqual({
      time: Date.parse('2026-12-19T13:00:00Z'),
      condition: 'rain',
    });
    expect(skyMoment(hours, now, '2026-12-18', undefined)).toBeNull();
    expect(skyMoment(hours, now, '2026-12-19', undefined)).toEqual({
      time: Date.parse('2026-12-19T11:00:00Z'),
      condition: 'clear',
    });
    // No sample at noon: keep now rather than invent a sky.
    expect(skyMoment(hours, now, '2026-12-25', undefined)).toBeNull();
  });
  it('popíše chvíli jako dnes, zítra nebo zkratkou dne', () => {
    expect(skyMomentLabel(Date.parse('2026-12-18T21:00:00Z'), now)).toBe('dnes 22:00');
    expect(skyMomentLabel(Date.parse('2026-12-19T13:00:00Z'), now)).toBe('zítra 14:00');
    expect(skyMomentLabel(Date.parse('2026-12-25T11:00:00Z'), now)).toBe('pá 12:00');
  });
});
