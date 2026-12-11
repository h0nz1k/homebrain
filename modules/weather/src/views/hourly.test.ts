import { describe, expect, it } from 'vitest';
import { buildMockSnapshot, MOCK_NOW } from '../fixtures.js';
import { pragueDate } from './sky.js';
import {
  hourlyColumnTime,
  hourlyDetailTime,
  hourlyMillimetres,
  hourlyWindow,
  plottedTemperature,
  startsDay,
  temperatureAxis,
} from './hourly.js';

const now = Date.parse(MOCK_NOW);
const hours = buildMockSnapshot().hourly;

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
    expect(hourlyDetailTime(Date.parse(hours[10]!.t), now)).toBe('20 h');
    expect(hourlyDetailTime(Date.parse(hours[14]!.t), now)).toBe('zítra 0 h');
    expect(hourlyDetailTime(Date.parse(hours[29]!.t), now)).toBe('zítra 15 h');
    expect(hourlyColumnTime(Date.parse(hours[14]!.t), now, Date.parse(hours[13]!.t))).toBe('Ne');
  });

  it('píše v pásu holá čísla hodin, o půlnoci značku dne a v detailu hodinu s jednotkou', () => {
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
      expect(hourlyDetailTime(at(index), now).endsWith(`${label} h`)).toBe(true);
    }
  });

  it('formátuje úhrny s desetinnou čárkou a zachová setiny u stopových srážek', () => {
    expect(hourlyMillimetres(0.5)).toBe('0,5 mm');
    expect(hourlyMillimetres(0.03)).toBe('0,03 mm');
  });

  it('určuje zítřek kalendářně i v noci s návratem zimního času', () => {
    const sunday = Date.parse('2026-10-24T22:00:00Z');
    expect(hourlyDetailTime(Date.parse('2026-10-26T14:00:00Z'), sunday)).toBe('zítra 15 h');
  });
});
