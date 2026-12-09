import { describe, expect, it } from 'vitest';
import {
  formatFaultRecord,
  formatFaultTime,
  hasFaultHistory,
  splitCounters,
} from './faultHistory.js';
import { buildMockSnapshot, mockFaultHistory } from './mock.js';
import { formatChangeLine } from './model.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');

describe('Historie poruch helpers', () => {
  it('formats the time in Prague (winter UTC+1, summer UTC+2) with year always, like "22. 11. 2026 3:46"', () => {
    expect(formatFaultTime('2026-11-22T02:46:00+00:00', NOW)).toBe('22. 11. 2026 3:46');
    expect(formatFaultTime('2026-07-01T20:05:00Z', NOW)).toBe('1. 7. 2026 22:05');
    // New Year in Prague although still the old year in UTC
    expect(formatFaultTime('2025-12-31T23:30:00Z', Date.parse('2026-01-02T08:00:00Z'))).toBe(
      '1. 1. 2026 0:30',
    );
  });

  it('autumn DST change (25. 10. 2026, 3:00 CEST → 2:00 CET): both 2:30s are local wall time', () => {
    expect(formatFaultTime('2026-10-25T00:30:00Z')).toBe('25. 10. 2026 2:30'); // CEST, UTC+2
    expect(formatFaultTime('2026-10-25T01:30:00Z')).toBe('25. 10. 2026 2:30'); // CET, UTC+1
    expect(formatFaultTime('2026-10-24T22:59:00Z')).toBe('25. 10. 2026 0:59');
    expect(formatFaultTime('2026-10-25T07:15:00Z')).toBe('25. 10. 2026 8:15');
    // Backend stores HA-local ISO with offset; same instant → same text.
    expect(formatFaultTime('2026-10-25T02:30:00+01:00')).toBe(
      formatFaultTime('2026-10-25T01:30:00Z'),
    );
  });

  it('always includes the year and copes with missing times', () => {
    expect(formatFaultTime('2025-11-22T02:46:00Z', NOW)).toBe('22. 11. 2025 3:46');
    expect(formatFaultTime(null, NOW)).toBe('čas neznámý');
    expect(formatFaultTime('garbage', NOW)).toBe('čas neznámý');
    expect(
      formatFaultRecord({ ts: '2026-11-22T02:46:00Z', code: 3, label: 'Porucha napájení' }, NOW),
    ).toBe('22. 11. 2026 3:46 – Porucha napájení');
  });

  it('splits counters into fired and quiet (zero or unreadable)', () => {
    const { fired, quiet } = splitCounters([
      { key: 'a', label: 'A', value: 2 },
      { key: 'b', label: 'B', value: 0 },
      { key: 'c', label: 'C', value: null },
    ]);
    expect(fired.map((c) => c.key)).toEqual(['a']);
    expect(quiet.map((c) => c.key)).toEqual(['b', 'c']);
    expect(splitCounters(null)).toEqual({ fired: [], quiet: [] });
  });

  it('card visibility follows the map sections (older maps / backends: hidden)', () => {
    const snap = buildMockSnapshot('idle', 0, NOW);
    expect(hasFaultHistory(snap)).toBe(true);
    expect(hasFaultHistory({ ...snap, ...mockFaultHistory('empty', NOW) })).toBe(true);
    expect(hasFaultHistory({ ...snap, ...mockFaultHistory('unmapped', NOW) })).toBe(false);
    const legacy = { ...snap };
    delete legacy.fault_history;
    delete legacy.fault_counters;
    expect(hasFaultHistory(legacy)).toBe(false);
    expect(hasFaultHistory(buildMockSnapshot('unconfigured', 0, NOW))).toBe(false);
  });

  it('mock log is newest first and counters include zeros', () => {
    const { fault_history, fault_counters } = mockFaultHistory('records', NOW);
    const times = (fault_history ?? []).map((r) => Date.parse(r.ts ?? ''));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(fault_counters?.some((c) => c.value === 0)).toBe(true);
  });

  it('change log: a new fault-log row reads as its label, a counter as old → new', () => {
    const ts = '2026-12-06T08:00:00Z';
    expect(
      formatChangeLine({
        ts,
        key: 'fault_history',
        label: 'Nová porucha v historii regulace',
        old: null,
        new: 'Porucha napájení',
        late: false,
      }),
    ).toMatch(/· Nová porucha v historii regulace: Porucha napájení$/);
    expect(
      formatChangeLine({
        ts,
        key: 'fault_counter:max_discharge',
        label: 'MAX tlak výtlačných par',
        old: 1,
        new: 2,
        late: false,
      }),
    ).toMatch(/· MAX tlak výtlačných par: 1 → 2$/);
  });
});
