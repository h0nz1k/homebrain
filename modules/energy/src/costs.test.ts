import { describe, expect, it } from 'vitest';
import { localParts } from './adapter.js';
import {
  wallMinuteOfDay,
  computeCosts,
  fetchCostHours,
  fixedShare,
  hdoStatus,
  monthStart,
  nextMonthStart,
  ntShareOfHour,
  parseHdoSchedule,
  readTariffSettings,
  roundedParts,
  stitchHistory,
  yearStart,
  type CostHour,
  type CostInput,
  type HourValue,
  type TariffSettings,
} from './costs.js';

const TZ = 'Europe/Prague';
const HOUR = 3_600_000;
// Synthetic NT schedule: NT everywhere except VT 9–10, 12–13, 16–17, 20–21.
const ATTRS = {
  hdo_cas_od: ['00:00:00', '10:00:00', '13:00:00', '17:00:00', '21:00:00'],
  hdo_cas_do: ['09:00:00', '12:00:00', '16:00:00', '20:00:00', '23:59:00'],
};
const SCHEDULE = parseHdoSchedule(ATTRS)!;
const SETTINGS: TariffSettings = {
  priceVt: 5,
  priceNt: 4,
  fixedMonthly: 900,
  correction: 1,
  spotDistVt: 1.2,
  spotDistNt: 0.5,
  spotMarkup: 0.3,
  spotFixedMonthly: 800,
  vat: 1.21,
};
const local = (iso: string) => Date.parse(iso);
const cc = (input: CostInput) => computeCosts(input)!;

describe('HDO schedule', () => {
  it('parses NT intervals and treats 23:59 as end of day', () => {
    expect(SCHEDULE).toEqual([
      [0, 540],
      [600, 720],
      [780, 960],
      [1020, 1200],
      [1260, 1440],
    ]);
    expect(parseHdoSchedule({})).toBeNull();
    expect(parseHdoSchedule({ hdo_times_today_raw: [{ od: '22:00:00', do: '06:00:00' }] })).toEqual(
      [
        [1320, 1440],
        [0, 360],
      ],
    );
  });

  it('classifies hours by local wall time (VT 9–10, NT 10–11)', () => {
    expect(ntShareOfHour(local('2026-11-05T09:00:00+01:00'), TZ, SCHEDULE)).toBe(0);
    expect(ntShareOfHour(local('2026-11-05T10:00:00+01:00'), TZ, SCHEDULE)).toBe(1);
    // Summer time: 09:00 local is 07:00 UTC.
    expect(ntShareOfHour(local('2026-07-01T09:00:00+02:00'), TZ, SCHEDULE)).toBe(0);
    // Without a schedule everything is VT (single-rate tariff).
    expect(ntShareOfHour(local('2026-11-05T03:00:00+01:00'), TZ, null)).toBe(0);
  });

  it('reports current tariff and next change from the HDO binary sensor', () => {
    const now = local('2026-11-05T14:30:00+01:00');
    const s = hdoStatus(
      { state: 'on', attributes: { ...ATTRS, next_change: '2026-11-05T16:00:00+01:00' } },
      now,
      TZ,
      null,
    );
    expect(s).toEqual({
      tariff: 'NT',
      nextChange: local('2026-11-05T16:00:00+01:00'),
      source: 'hdo',
    });
    // Without a next_change attribute it is derived from the schedule.
    const vt = hdoStatus(
      { state: 'off', attributes: ATTRS },
      local('2026-11-05T16:20:00+01:00'),
      TZ,
      null,
    );
    expect(vt).toEqual({
      tariff: 'VT',
      nextChange: local('2026-11-05T17:00:00+01:00'),
      source: 'hdo',
    });
    expect(hdoStatus({ state: 'unavailable', attributes: {} }, now, TZ, null)).toBeNull();
  });
});

describe('calendar helpers', () => {
  it('finds local month boundaries across year end', () => {
    expect(monthStart(local('2026-12-31T23:30:00+01:00'), TZ)).toBe(
      local('2026-12-01T00:00:00+01:00'),
    );
    expect(nextMonthStart(local('2026-12-31T23:30:00+01:00'), TZ)).toBe(
      local('2027-01-01T00:00:00+01:00'),
    );
    // 1 January 00:30 local is still 31 December in UTC.
    expect(monthStart(local('2027-01-01T00:30:00+01:00'), TZ)).toBe(
      local('2027-01-01T00:00:00+01:00'),
    );
  });

  it('prorates fixed fees by elapsed time within each month', () => {
    const m = local('2026-11-01T00:00:00+01:00');
    expect(fixedShare(900, m, local('2026-12-01T00:00:00+01:00'), TZ)).toBeCloseTo(900, 6);
    expect(fixedShare(900, m, m + 15 * 24 * HOUR, TZ)).toBeCloseTo(450, 6);
    // One day of a 31-day month.
    const jan = local('2027-01-10T00:00:00+01:00');
    expect(fixedShare(930, jan, jan + 24 * HOUR, TZ)).toBeCloseTo(30, 6);
    // Spanning a month boundary: last day of January + first day of February.
    const span = fixedShare(
      900,
      local('2027-01-31T00:00:00+01:00'),
      local('2027-02-02T00:00:00+01:00'),
      TZ,
    );
    expect(span).toBeCloseTo(900 / 31 + 900 / 28, 6);
  });

  it('handles DST: the 23-hour day in March gets 23/743 of the month', () => {
    const day = local('2026-03-29T00:00:00+01:00');
    const next = local('2026-03-30T00:00:00+02:00');
    expect(next - day).toBe(23 * HOUR);
    expect(fixedShare(743, day, next, TZ)).toBeCloseTo(23, 6);
    // October has 745 hours (25-hour day).
    expect(
      fixedShare(745, local('2026-10-01T00:00:00+02:00'), local('2026-11-01T00:00:00+01:00'), TZ),
    ).toBeCloseTo(745, 6);
  });
});

describe('computeCosts', () => {
  const now = local('2026-11-05T12:00:00+01:00');
  // Two hours today (VT 9–10, NT 10–11), one hour on 1 November, one in March.
  const hours: CostHour[] = [
    { start: local('2026-03-10T03:00:00+01:00'), importKwh: 2, houseKwh: 3, spot: 2 },
    { start: local('2026-11-01T03:00:00+01:00'), importKwh: 1, houseKwh: 1, spot: null },
    { start: local('2026-11-05T09:00:00+01:00'), importKwh: 1, houseKwh: 2, spot: 3 },
    { start: local('2026-11-05T10:00:00+01:00'), importKwh: 2, houseKwh: 5, spot: 2 },
  ];

  it('prices import by VT/NT and adds prorated fixed fees', () => {
    const c = cc({ hours, settings: SETTINGS, schedule: SCHEDULE, now, timeZone: TZ });
    expect(c.day.vtKwh).toBeCloseTo(1);
    expect(c.day.ntKwh).toBeCloseTo(2);
    expect(c.day.energyCost).toBeCloseTo(1 * 5 + 2 * 4);
    // 12 h of a 30-day November.
    expect(c.day.fixedCost).toBeCloseTo((900 * 12) / (30 * 24), 6);
    expect(c.day.total).toBeCloseTo(c.day.energyCost + c.day.fixedCost);
    expect(c.month.energyCost).toBeCloseTo(13 + 4);
    // Year: fixed fees only since the first measured hour (10 March 03:00).
    const yearFixed = fixedShare(900, hours[0]!.start, now, TZ);
    expect(c.year.fixedCost).toBeCloseTo(yearFixed, 6);
    expect(c.year.from).toBe(hours[0]!.start);
    expect(c.year.energyCost).toBeCloseTo(17 + 2 * 4);
  });

  it('applies the meter correction factor to grid import only', () => {
    const c = cc({
      hours,
      settings: { ...SETTINGS, correction: 1.1 },
      schedule: SCHEDULE,
      now,
      timeZone: TZ,
    });
    expect(c.day.importKwh).toBeCloseTo(3.3);
    expect(c.day.energyCost).toBeCloseTo(13 * 1.1);
    // Savings use the inverter's own house − import balance (uncorrected).
    expect(c.day.savings).toBeCloseTo((2 - 1) * 5 + (5 - 2) * 4);
  });

  it('values PV+battery coverage at the tariff price of each hour', () => {
    const c = cc({ hours, settings: SETTINGS, schedule: SCHEDULE, now, timeZone: TZ });
    expect(c.day.coveredKwh).toBeCloseTo(4);
    expect(c.day.savings).toBeCloseTo(1 * 5 + 3 * 4);
    expect(c.year.savings).toBeCloseTo(17 + 1 * 4);
  });

  it('compares with spot incl. distribution, markup, VAT and spot fixed fees', () => {
    const c = cc({ hours, settings: SETTINGS, schedule: SCHEDULE, now, timeZone: TZ });
    const vtHour = 1 * ((3 + 0.3) * 1.21 + 1.2);
    const ntHour = 2 * ((2 + 0.3) * 1.21 + 0.5);
    expect(c.day.spot!.energyCost).toBeCloseTo(vtHour + ntHour);
    expect(c.day.spot!.fixedCost).toBeCloseTo((800 * 12) / (30 * 24), 6);
    expect(c.day.spot!.coverage).toBe(1);
    // November: the 1 November hour has no spot price → coverage 3/4 of kWh.
    expect(c.month.spot!.coverage).toBeCloseTo(3 / 4);
  });

  it('adds the live remainder of today not yet in statistics at the current tariff', () => {
    const c = cc({
      hours,
      settings: SETTINGS,
      schedule: SCHEDULE,
      now,
      timeZone: TZ,
      liveTodayImportKwh: 3.5,
      liveSpot: 4,
    });
    // now = 12:00 → VT block 12–13.
    expect(c.day.importKwh).toBeCloseTo(3.5);
    expect(c.day.energyCost).toBeCloseTo(13 + 0.5 * 5);
  });

  it('returns null spot comparison without distribution prices, and nothing without prices', () => {
    const c = cc({
      hours,
      settings: { ...SETTINGS, spotDistVt: null },
      schedule: SCHEDULE,
      now,
      timeZone: TZ,
    });
    expect(c.day.spot).toBeNull();
    expect(
      computeCosts({
        hours,
        settings: { ...SETTINGS, priceVt: null },
        schedule: SCHEDULE,
        now,
        timeZone: TZ,
      }),
    ).toBeNull();
  });

  it('counts a DST night correctly (25-hour day in October)', () => {
    const day = local('2026-10-25T00:00:00+02:00');
    const rows: CostHour[] = Array.from({ length: 25 }, (_, i) => ({
      start: day + i * HOUR,
      importKwh: 1,
      houseKwh: 1,
      spot: 1,
    }));
    const end = day + 25 * HOUR; // local midnight of 26 Oct
    const c = cc({
      hours: rows,
      settings: SETTINGS,
      schedule: SCHEDULE,
      now: end - 1,
      timeZone: TZ,
    });
    expect(c.day.importKwh).toBeCloseTo(25);
    // 4 VT hours (9, 12, 16, 20 local) despite the repeated 02:00 hour.
    expect(c.day.vtKwh).toBeCloseTo(4);
  });
});

describe('readTariffSettings', () => {
  it('reads bound numbers, defaults correction to 1 and spot fixed fees to the tariff ones', () => {
    const states: Record<string, { state: string }> = {
      'input_number.vt': { state: '4.585' },
      'input_number.nt': { state: '3,849' },
      'input_number.fix': { state: '906.13' },
      'input_number.corr': { state: 'unknown' },
    };
    const s = readTariffSettings(
      {
        energy_tariff_price_vt: 'input_number.vt',
        energy_tariff_price_nt: 'input_number.nt',
        energy_tariff_fixed_monthly: 'input_number.fix',
        energy_meter_correction: 'input_number.corr',
      },
      (id) => states[id],
    );
    expect(s).toMatchObject({
      priceVt: 4.585,
      priceNt: 3.849,
      fixedMonthly: 906.13,
      correction: 1,
      spotDistVt: null,
      spotMarkup: 0,
      spotFixedMonthly: 906.13,
      vat: 1.21,
    });
  });
});

describe('wallMinuteOfDay', () => {
  it('matches Intl wall time for every hour and half hour of a year incl. DST days', () => {
    const tz = 'Europe/Prague';
    const wall = wallMinuteOfDay(tz);
    const from = Date.UTC(2025, 11, 31, 23);
    const mismatches: number[] = [];
    for (let t = from; t < from + 366 * 86_400_000; t += 1_800_000) {
      const p = localParts(t, tz);
      if (wall(t) !== p.hour * 60 + p.minute) mismatches.push(t);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('history stitching', () => {
  const now = local('2026-11-05T12:00:00+01:00');
  const switchAt = local('2026-11-01T00:00:00+01:00');
  const jan1 = yearStart(now, TZ);
  const IMPORT = 'sensor.demo_import_today';
  const IMPORT_TOTAL = 'sensor.demo_import_total';
  const HOUSE = 'sensor.demo_house_today';
  const HOUSE_TOTAL = 'sensor.demo_house_total';
  const rows = (from: number, to: number, change: number) => {
    const out = [];
    for (let t = from; t < to; t += HOUR) out.push({ start: t, end: t + HOUR, change });
    return out;
  };
  /** Daily counters since 1 Nov (0.5 / 1 kWh per hour), total counters all year (2 / 3 kWh). */
  const connection = () => {
    const sent: Array<{ statistic_ids: string[]; types: string[] }> = [];
    const data: Record<string, unknown[]> = {
      [IMPORT]: rows(switchAt, now, 0.5),
      [IMPORT_TOTAL]: rows(jan1, now, 2),
      [HOUSE]: rows(switchAt, now, 1),
      [HOUSE_TOTAL]: rows(jan1, now, 3),
    };
    return {
      sent,
      sendMessagePromise: async <T>(message: { type: string }) => {
        const m = message as unknown as { statistic_ids: string[]; types: string[] };
        sent.push(m);
        return Object.fromEntries(m.statistic_ids.map((id) => [id, data[id] ?? []])) as T;
      },
    };
  };
  const main = { energy_grid_import_energy_today: IMPORT, energy_house_energy_today: HOUSE };
  const withHistory = {
    ...main,
    energy_grid_import_energy_history: IMPORT_TOTAL,
    energy_house_energy_history: HOUSE_TOTAL,
  };
  const costs = (hours: CostHour[]) =>
    cc({ hours, settings: SETTINGS, schedule: null, now, timeZone: TZ });

  it('takes history before the first main hour with data and the main series from then on', () => {
    const mainRows: HourValue[] = [
      [3, null],
      [4, 1],
      [5, null],
      [6, 2],
    ];
    const history: HourValue[] = [
      [1, 10],
      [2, 10],
      [3, 10],
      [4, 10],
      [6, 10],
    ];
    expect(stitchHistory(mainRows, history)).toEqual([
      [1, 10],
      [2, 10],
      [3, 10],
      [4, 1],
      [5, null],
      [6, 2],
    ]);
    expect(stitchHistory(mainRows, [])).toEqual([
      [4, 1],
      [5, null],
      [6, 2],
    ]);
    // No data in the main statistic at all → history alone.
    expect(stitchHistory([[3, null]], history)).toEqual(history);
    expect(stitchHistory([], [])).toEqual([]);
  });

  it('year = history before 1 Nov + main after, no hour counted twice', async () => {
    const c = connection();
    const hours = (await fetchCostHours(c, withHistory, now, TZ))!;
    // History rides in the same energy query as the main statistics.
    expect(c.sent).toHaveLength(1);
    expect(c.sent[0]!.statistic_ids).toEqual([IMPORT, HOUSE, IMPORT_TOTAL, HOUSE_TOTAL]);
    const before = (switchAt - jan1) / HOUR;
    const after = (now - switchAt) / HOUR;
    expect(hours).toHaveLength(before + after);
    expect(hours.find((h) => h.start === switchAt - HOUR)).toMatchObject({
      importKwh: 2,
      houseKwh: 3,
    });
    expect(hours.find((h) => h.start === switchAt)).toMatchObject({ importKwh: 0.5, houseKwh: 1 });
    const year = costs(hours).year;
    expect(year.importKwh).toBeCloseTo(before * 2 + after * 0.5, 6);
    expect(year.energyCost).toBeCloseTo((before * 2 + after * 0.5) * 5, 6);
    expect(year.coveredKwh).toBeCloseTo(before * 1 + after * 0.5, 6);
    expect(year.from).toBe(jan1);
    expect(year.complete).toBe(true);
    expect(year.savingsComplete).toBe(true);
  });

  it('without history the year is incomplete from 1 Nov; month and day are unchanged', async () => {
    const plain = costs((await fetchCostHours(connection(), main, now, TZ))!);
    const stitched = costs((await fetchCostHours(connection(), withHistory, now, TZ))!);
    expect(plain.year.complete).toBe(false);
    expect(plain.year.from).toBe(switchAt);
    expect(plain.year.importKwh).toBeCloseTo(((now - switchAt) / HOUR) * 0.5, 6);
    expect(plain.year.savingsFrom).toBe(switchAt);
    expect(plain.year.savingsComplete).toBe(false);
    expect(plain.month.complete).toBe(true);
    expect(plain.day.complete).toBe(true);
    expect(stitched.month).toEqual(plain.month);
    expect(stitched.day).toEqual(plain.day);
  });

  it('import history alone completes the costs but not the savings', async () => {
    const hours = (await fetchCostHours(
      connection(),
      { ...main, energy_grid_import_energy_history: IMPORT_TOTAL },
      now,
      TZ,
    ))!;
    const year = costs(hours).year;
    expect(year.complete).toBe(true);
    expect(year.savingsComplete).toBe(false);
    expect(year.savingsFrom).toBe(switchAt);
    expect(year.coveredKwh).toBeCloseTo(((now - switchAt) / HOUR) * 0.5, 6);
  });

  it('ignores a history binding that points at the main entity', async () => {
    const c = connection();
    await fetchCostHours(c, { ...main, energy_grid_import_energy_history: IMPORT }, now, TZ);
    expect(c.sent[0]!.statistic_ids).toEqual([IMPORT, HOUSE]);
  });
});

describe('roundedParts', () => {
  it('headline is the sum of the rounded rows, not the rounded exact sum', () => {
    // 3379.4 + 13080.4 + 9364.6 = 25824.4 → rows 3379 + 13080 + 9365 = 25824.
    const year = roundedParts([3379.4, 13080.4, 9364.6]);
    expect(year.parts).toEqual([3379, 13080, 9365]);
    expect(year.total).toBe(25824);
    // Exact sum 2636.8 would round to 2637, the rows say 340 + 1332 + 966.
    const partial = roundedParts([339.6, 1331.6, 965.6]);
    expect(partial.total).toBe(partial.parts.reduce((a, b) => a + b, 0));
    expect(partial.total).toBe(2637 + 1);
  });

  it('keeps decimals exact for kWh and daily amounts', () => {
    const kwh = roundedParts([66.46, 309.16], 1);
    expect(kwh.parts).toEqual([66.5, 309.2]);
    expect(kwh.total).toBe(375.7);
    expect(roundedParts([0.1, 0.2], 1).total).toBe(0.3);
    expect(roundedParts([], 0)).toEqual({ parts: [], total: 0 });
  });

  it('a computed period adds up row by row', () => {
    const hours: CostHour[] = [];
    const now = Date.parse('2026-11-05T12:00:00+01:00');
    for (let t = Date.parse('2026-01-01T00:00:00+01:00'); t < now; t += HOUR)
      hours.push({ start: t, importKwh: 0.37 + ((t / HOUR) % 7) / 10, houseKwh: 1, spot: 2 });
    const year = computeCosts({
      hours,
      settings: SETTINGS,
      schedule: SCHEDULE,
      now,
      timeZone: TZ,
    })!.year;
    const shown = roundedParts([year.vtKwh * 5, year.ntKwh * 4, year.fixedCost]);
    expect(shown.total).toBe(shown.parts[0]! + shown.parts[1]! + shown.parts[2]!);
    expect(Math.abs(shown.total - year.total)).toBeLessThanOrEqual(1.5);
  });
});
