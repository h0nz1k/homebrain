/**
 * Warranty time texts of the Účtenky page (#296): today's Europe/Prague calendar day,
 * remaining days with Czech plurals, list order and the share of time left for the ring.
 *
 * The state (`active` / `ends_soon` / `ended`) always comes from the backend; this only
 * words the remaining time. Without `bought_on` there is no share (no invented proportion).
 * Pure functions with an explicit `now` or `today`.
 */
import { NBSP, czPlural } from '@homebrain/ui';
import type { WarrantyRow } from './api.js';

const PRAGUE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Calendar day in Prague as `yyyy-mm-dd` (the day a person there sees on the wall). */
export function pragueDay(now: Date): string {
  return PRAGUE.format(now);
}

function utc(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** Whole calendar days from `today` to `until`; 0 = the last day, negative = over. */
export function daysLeft(until: string, today: string): number {
  return Math.round((utc(until) - utc(today)) / 86_400_000);
}

const n = (value: number, one: string, few: string, many: string) =>
  `${value}${NBSP}${czPlural(value, one, few, many)}`;

/**
 * Remaining time in words: „končí dnes“ on the last day, days up to 60, then whole months,
 * then years and months („1 rok 11 měs.“). Null when the end is already past.
 */
export function remainingLabel(until: string, today: string): string | null {
  const days = daysLeft(until, today);
  if (days < 0) return null;
  if (days === 0) return 'Končí dnes';
  if (days <= 60) return n(days, 'den', 'dny', 'dní');
  const [ty, tm, td] = today.split('-').map(Number);
  const [uy, um, ud] = until.split('-').map(Number);
  const months = (uy! - ty!) * 12 + (um! - tm!) - (ud! < td! ? 1 : 0);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (!years) return n(rest, 'měsíc', 'měsíce', 'měsíců');
  const head = n(years, 'rok', 'roky', 'let');
  return rest ? `${head} ${rest}${NBSP}měs.` : head;
}

/** Share of the warranty still left (0–1), or null without a purchase date. */
export function shareLeft(row: Pick<WarrantyRow, 'bought_on' | 'until'>, today: string) {
  if (!row.bought_on) return null;
  const span = daysLeft(row.until, row.bought_on);
  if (span <= 0) return null;
  return Math.max(0, Math.min(1, daysLeft(row.until, today) / span));
}

export interface WarrantyGroups {
  soon: WarrantyRow[];
  active: WarrantyRow[];
  ended: WarrantyRow[];
}

/**
 * Running warranties first by the nearest end (ending soon, then valid), ended ones last
 * with the most recently ended first. Group comes from the backend `state`.
 */
export function groupWarranties(rows: WarrantyRow[]): WarrantyGroups {
  const byEnd = (a: WarrantyRow, b: WarrantyRow) =>
    a.until.localeCompare(b.until) || a.name.localeCompare(b.name, 'cs');
  return {
    soon: rows.filter((r) => r.state === 'ends_soon').sort(byEnd),
    active: rows.filter((r) => r.state === 'active').sort(byEnd),
    ended: rows.filter((r) => r.state === 'ended').sort((a, b) => -byEnd(a, b)),
  };
}

/** Rows in list order (the order of `groupWarranties`). */
export function orderedWarranties(rows: WarrantyRow[]): WarrantyRow[] {
  const g = groupWarranties(rows);
  return [...g.soon, ...g.active, ...g.ended];
}
