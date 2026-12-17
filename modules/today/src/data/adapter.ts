import type { Signal } from '@homebrain/signals';
import type { StateKey, TodayData } from './types.js';
import { FIXTURES, fixtureFor } from './fixtures.js';

export type TodayAdapter = {
  subscribe: (cb: (data: TodayData) => void) => () => void;
  get: () => TodayData;
};

export type MockAdapterOptions = {
  /** Extra waste (or other) signals merged by id (later wins). */
  wasteSignals?: Signal[];
  /** Dev/e2e only: pretend the last HA update is this many seconds old (stale indicator). */
  haAgeS?: number;
  /**
   * Dev/e2e only: local clock time `HH:MM` on the fixture's day (layout checks at several times,
   * e.g. the ribbon's „now“ label next to a fixed hour). Invalid values keep the fixture's time.
   */
  at?: string | null;
};

/** Moves an ISO instant to `HH:MM` on the same day, keeping its UTC offset. */
function atTime(iso: string, at: string | null | undefined): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(at ?? '');
  return match ? iso.replace(/T\d\d:\d\d(:\d\d)?/, `T${match[1]}:${match[2]}:00`) : iso;
}

const STATE_KEYS: StateKey[] = ['a', 'a-night', 'b', 'c', 'd'];

export function stateFromUrl(search: string): StateKey {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const raw = params.get('state') ?? 'a';
  if ((STATE_KEYS as string[]).includes(raw)) return raw as StateKey;
  return 'a';
}

export function mergeSignals(base: Signal[], extra?: Signal[]): Signal[] {
  if (!extra?.length) return base;
  const byId = new Map<string, Signal>();
  for (const signal of base) byId.set(signal.id, signal);
  for (const signal of extra) byId.set(signal.id, signal);
  return [...byId.values()];
}

export function createMockAdapter(state: StateKey, opts: MockAdapterOptions = {}): TodayAdapter {
  let current = fixtureFor(state);
  current = {
    ...current,
    signals: mergeSignals(current.signals, opts.wasteSignals),
  };
  const now = atTime(current.now, opts.at);
  if (now !== current.now) {
    // Fresh data at the new instant: station and HA were updated 40 s ago.
    const updatedAt = new Date(Date.parse(now) - 40_000).toISOString();
    current = {
      ...current,
      now,
      station: { ...current.station, updatedAt },
      ha: { ...current.ha, updatedAt },
    };
  }
  if (opts.haAgeS !== undefined && Number.isFinite(opts.haAgeS))
    current.ha = {
      ...current.ha,
      updatedAt: new Date(Date.parse(current.now) - opts.haAgeS * 1000).toISOString(),
    };
  const listeners = new Set<(data: TodayData) => void>();

  return {
    get: () => current,
    subscribe: (cb) => {
      listeners.add(cb);
      cb(current);
      return () => listeners.delete(cb);
    },
  };
}

/** Clock of a fixture state: dev mocks of other modules (Hlídání domu) use the same instant. */
export function fixtureNow(state: StateKey): string {
  return fixtureFor(state).now;
}

export function listFixtureStates(): StateKey[] {
  return [...STATE_KEYS];
}

export { FIXTURES };
