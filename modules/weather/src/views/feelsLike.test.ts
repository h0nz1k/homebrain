import { describe, expect, it } from 'vitest';
import { buildMockSnapshot } from '../fixtures.js';
import { currentFeelsLike, windChill } from './feelsLike.js';

describe('wind chill (Environment Canada / NWS)', () => {
  it('odpovídá tabulkovým hodnotám indexu', () => {
    // Environment Canada wind chill chart: −10 °C at 20 km/h → −18, 0 °C at 30 km/h → −6, 5 °C at 40 km/h → −1.
    expect(windChill(-10, 20 / 3.6)).toBeCloseTo(-17.9, 1);
    expect(windChill(0, 30 / 3.6)).toBeCloseTo(-6.5, 1);
    expect(windChill(5, 40 / 3.6)).toBeCloseTo(-0.7, 1);
    // The case from the issue: 9,4 °C at 6 m/s feels like about 6,5 °C.
    expect(windChill(9.4, 6)).toBeCloseTo(6.5, 1);
  });

  it('mimo rozsah indexu nevrací nic: nad 10 °C a do 1,3 m/s', () => {
    expect(windChill(10.1, 8)).toBeNull();
    expect(windChill(10, 8)).not.toBeNull();
    expect(windChill(2, 1.3)).toBeNull();
    expect(windChill(2, 1.4)).not.toBeNull();
    expect(windChill(2, 0)).toBeNull();
  });
});

describe('pocitová teplota pro „teď“', () => {
  const snapshot = (patch: (d: ReturnType<typeof buildMockSnapshot>) => void) => {
    const d = buildMockSnapshot('calm');
    Object.assign(d.current, { t2m: 9.4, feels_like: 9.4, wind: 0.4 });
    Object.assign(d.current.provenance, { feels_like: 'station', wind: 'station', t2m: 'station' });
    d.hourly[0]!.wind = 6;
    patch(d);
    return d;
  };

  it('stanici s větrem i vlastní pocitovou teplotou věří', () => {
    expect(currentFeelsLike(snapshot(() => {}))).toBe(9.4);
  });

  it('bez větru stanice počítá wind chill z teploty stanice a větru modelu', () => {
    const d = snapshot((s) => {
      s.current.wind = 6;
      s.current.provenance.wind = 'blend';
    });
    expect(currentFeelsLike(d)).toBeCloseTo(6.5, 1);
    // The wind of the current model hour stands in when the snapshot carries none at all.
    const none = snapshot((s) => {
      s.current.wind = null;
      delete s.current.provenance.wind;
    });
    expect(currentFeelsLike(none)).toBeCloseTo(6.5, 1);
  });

  it('bez vlastní pocitové teploty stanice počítá wind chill z jejího větru', () => {
    const d = snapshot((s) => {
      Object.assign(s.current, { wind: 6, feels_like: 3.1 });
      s.current.provenance.feels_like = 'derived';
    });
    expect(currentFeelsLike(d)).toBeCloseTo(6.5, 1);
  });

  it('mimo rozsah wind chillu nechá hodnotu ze snapshotu', () => {
    const warm = snapshot((s) => {
      Object.assign(s.current, { t2m: 18, feels_like: 17.2, wind: 6 });
      s.current.provenance.wind = 'blend';
    });
    expect(currentFeelsLike(warm)).toBe(17.2);
    const unknown = snapshot((s) => {
      Object.assign(s.current, { t2m: null, feels_like: null, wind: null });
    });
    expect(currentFeelsLike(unknown)).toBeNull();
  });
});
