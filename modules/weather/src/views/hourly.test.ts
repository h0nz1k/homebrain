import { describe, expect, it } from 'vitest';
import { buildMockSnapshot, MOCK_NOW } from '../fixtures.js';
import { pragueDate } from './sky.js';
import {
  hourlyColumnTime,
  hourlyDetailTime,
  hourlyMillimetres,
  hourlyWindow,
  temperatureAxis,
} from './hourly.js';

const now = Date.parse(MOCK_NOW);
const hours = buildMockSnapshot().hourly;

describe('hodinový pás', () => {
  it('přizpůsobí osu rozsahu dat s 10% rezervou a drží ji jedinou pro všechny sloupce', () => {
    const axis = temperatureAxis([null, -2, 0, 3, 0])!;
    expect(axis.high - axis.low).toBeCloseTo(6);
    expect(axis.position(3)).toBeCloseTo(0.5 / 6);
    expect(axis.position(0)).toBeCloseTo(3.5 / 6);
    expect(axis.position(-2)).toBeCloseTo(5.5 / 6);
    const wide = temperatureAxis([-12, 4, 9])!;
    expect(wide.position(9)).toBeCloseTo(0.1 / 1.2);
    expect(wide.position(-12)).toBeCloseTo(1.1 / 1.2);
    expect(temperatureAxis([null])).toBeNull();
  });

  it('roztáhne dvoustupňový mrazivý den aspoň na 40 % výšky a šum pod stupeň nechá plochý', () => {
    const frost = temperatureAxis([1, 0.2, -0.4, -1])!;
    expect(frost.position(-1) - frost.position(1)).toBeGreaterThanOrEqual(0.4);
    expect(frost.low).toBeLessThan(0);
    expect(frost.high).toBeGreaterThan(0);
    const still = temperatureAxis([5.1, 5.3, 5.2])!;
    expect(still.position(5.1) - still.position(5.3)).toBeLessThan(0.1);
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

  it('píše hodiny v pásu stejně jako v detailu, vždy s jednotkou', () => {
    const at = (index: number) => Date.parse(hours[index]!.t);
    expect(hourlyColumnTime(at(0), now)).toBe('Teď');
    expect(hourlyColumnTime(at(10), now, at(9))).toBe('20 h');
    expect(hourlyColumnTime(at(29), now, at(28))).toBe('15 h');
    for (let index = 1; index < 24; index += 1) {
      if (index === 14) continue;
      const label = hourlyColumnTime(at(index), now, at(index - 1));
      expect(label).toMatch(/^\d{1,2} h$/);
      expect(hourlyDetailTime(at(index), now).endsWith(label)).toBe(true);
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
