import type { HeatingFaultCounter, HeatingFaultRecord, HeatingSnapshot } from './types.js';

/**
 * Historie poruch: pure helpers for the regulation's own fault log and emergency counters.
 * Display only – the panel never acknowledges or clears anything on the PLC.
 */

const ZONE = 'Europe/Prague';

/** The card exists only when the map has at least one of the two sections (older maps: none). */
export function hasFaultHistory(snap: HeatingSnapshot): boolean {
  return snap.fault_history != null || snap.fault_counters != null;
}

/** `22. 11. 3:46` in Prague time; the year is added for entries from another year. */
export function formatFaultTime(ts: string | null, now = Date.now()): string {
  if (!ts) return 'čas neznámý';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'čas neznámý';
  const year = (ms: number | Date) =>
    new Intl.DateTimeFormat('cs-CZ', { year: 'numeric', timeZone: ZONE }).format(ms);
  return d.toLocaleString('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    year: year(d) === year(now) ? undefined : 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: ZONE,
  });
}

/** `22. 11. 3:46 – Porucha napájení` */
export function formatFaultRecord(record: HeatingFaultRecord, now = Date.now()): string {
  return `${formatFaultTime(record.ts, now)} – ${record.label}`;
}

/** Counters that fired (shown prominently) vs. zero / unreadable ones (collapsed). */
export function splitCounters(counters: readonly HeatingFaultCounter[] | null | undefined): {
  fired: HeatingFaultCounter[];
  quiet: HeatingFaultCounter[];
} {
  const rows = counters ?? [];
  return {
    fired: rows.filter((c) => (c.value ?? 0) > 0),
    quiet: rows.filter((c) => !((c.value ?? 0) > 0)),
  };
}
