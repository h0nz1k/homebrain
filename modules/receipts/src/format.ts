/**
 * Czech texts of the Účtenky page (#296): plurals, amounts, dates, line prices and photo
 * reading hints. Pure functions with an explicit `now`, so tests do not depend on the clock.
 * Amounts stay in integer haléře until they are shown; this file never invents a price.
 */
import { NBSP, czPlural } from '@homebrain/ui';
import { czk, shopName } from '@homebrain/module-family';
import type { BarcodeFormat, PhotoHint, ReceiptItem, WarrantyState } from './api.js';

const numberFormat = new Intl.NumberFormat('cs-CZ');
const WEEKDAYS = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'] as const;
const WEEKDAYS_SHORT = ['NE', 'PO', 'ÚT', 'ST', 'ČT', 'PÁ', 'SO'] as const;
const MONTHS = [
  'ledna',
  'února',
  'března',
  'dubna',
  'května',
  'června',
  'července',
  'srpna',
  'září',
  'října',
  'listopadu',
  'prosince',
] as const;
const MONTHS_NOM = [
  'Leden',
  'Únor',
  'Březen',
  'Duben',
  'Květen',
  'Červen',
  'Červenec',
  'Srpen',
  'Září',
  'Říjen',
  'Listopad',
  'Prosinec',
] as const;

/** Case- and diacritics-insensitive form (same idea as the backend `fold`). */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLocaleLowerCase('cs')
    .replace(/\s+/g, ' ')
    .trim();
}

/** „1 745“ with a no-break thousands space. */
export function num(n: number): string {
  return numberFormat.format(n).replace(/\s/g, NBSP);
}

/** „5 účtenek“, „1 položka“ … with a no-break space. */
export function count(n: number, one: string, few: string, many: string): string {
  return `${num(n)}${NBSP}${czPlural(n, one, few, many)}`;
}

export const receipts = (n: number) => count(n, 'účtenka', 'účtenky', 'účtenek');
export const items = (n: number) => count(n, 'položka', 'položky', 'položek');
export const warranties = (n: number) => count(n, 'záruka', 'záruky', 'záruk');

export { czk, shopName };

/** „Načíst dalších 20“ / „Načíst další 3“ / „Načíst další 1“. */
export function moreLabel(remaining: number, pageSize: number): string {
  const n = Math.min(remaining, pageSize);
  if (n === 1) return 'Načíst další 1';
  if (n >= 2 && n <= 4) return `Načíst další ${n}`;
  return `Načíst dalších ${n}`;
}

function parts(day: string): { y: number; m: number; d: number; date: Date } | null {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { y, m, d, date: new Date(y, m - 1, d) };
}

/** Day number of a receipt row: „28“. */
export function dayNumber(day: string): string {
  return String(parts(day)?.d ?? day);
}

/** Short weekday of a receipt row: „PO“. */
export function weekdayShort(day: string): string {
  const p = parts(day);
  return p ? WEEKDAYS_SHORT[p.date.getDay()]! : '';
}

/** Long Czech date: „neděle 27. prosince 2026“. */
export function longDate(day: string): string {
  const p = parts(day);
  if (!p) return day;
  return `${WEEKDAYS[p.date.getDay()]} ${calendarDate(day)}`;
}

/** Calendar date without weekday: „27. prosince 2026“. */
export function calendarDate(day: string): string {
  const p = parts(day);
  if (!p) return day;
  return `${p.d}.${NBSP}${MONTHS[p.m - 1]} ${p.y}`;
}

/** Month heading: „Prosinec 2026“ / „Listopad 2026“. */
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return `${MONTHS_NOM[m - 1]} ${y}`;
}

/** Count and amount for a month heading, for example „1 účtenka · 388 Kč“. */
export function monthAside(month: { count: number; sum_h: number }): string {
  return `${receipts(month.count)} · ${czk(month.sum_h)}`;
}

/**
 * Line total shown on the right of an item: printed total after discount, else unit price ×
 * quantity, else nothing. `paid_h` is the unit price and is not used here.
 */
export function lineTotalH(item: {
  total_h: number | null;
  discount_h: number | null;
  unit_price_h: number | null;
  qty: number;
}): number | null {
  if (item.total_h != null) return item.total_h - (item.discount_h ?? 0);
  if (item.unit_price_h != null) return Math.round(item.unit_price_h * item.qty);
  return null;
}

/** Quantity line: „6 ks“, „1,25 kg“. */
export function qtyLabel(qty: number, unit: string | null): string {
  const n = Number.isInteger(qty)
    ? String(qty)
    : qty.toLocaleString('cs-CZ', { maximumFractionDigits: 3 });
  return unit ? `${n}${NBSP}${unit}` : n;
}

/** Unit-price label: `paid_h` is always the price of one unit. */
export function unitPriceLabel(paid_h: number | null, unit: string | null): string | null {
  if (paid_h == null) return null;
  const per = unit === 'kg' ? 'za kg' : unit === 'l' ? 'za l' : 'za kus';
  return `${czk(paid_h)} ${per}`;
}

/** Warranty badge on a receipt line: „Záruka do 1. 3. 2027“. */
export function warrantyUntil(until: string): string {
  const p = parts(until);
  if (!p) return `Záruka do ${until}`;
  return `Záruka do ${p.d}.${NBSP}${p.m}.${NBSP}${p.y}`;
}

export const WARRANTY_STATE: Record<WarrantyState, string> = {
  active: 'Platí',
  ends_soon: 'Brzy skončí',
  ended: 'Skončila',
};

/** Why photo reading is off, from `photo/capability.hint`. */
export function capabilityHint(hint: PhotoHint): string {
  if (hint === 'ai_task_missing') return 'Čtení fotek není v Home Assistantu nastavené.';
  if (hint === 'no_ai_entity') return 'Chybí služba, která umí číst fotky.';
  if (hint === 'no_attachments') return 'Služba pro čtení fotek nepřijímá přílohy.';
  return 'Čtení fotek teď není k dispozici.';
}

/** Czech warning from a draft code; unknown codes stay a generic sentence. */
export function warningText(code: string): string {
  const map: Record<string, string> = {
    sum_mismatch: 'Součet položek nesedí s celkovou částkou.',
    invalid_answer: 'Část návrhu se nepodařilo přečíst.',
    invalid_items: 'Položky se nepodařilo přečíst.',
    too_many_items: 'Účtenka má příliš mnoho položek.',
    invalid_item: 'Některou položku se nepodařilo přečíst.',
    invalid_item_fields: 'U některé položky chybí platné údaje.',
    conflicting_length: 'Na dokladu jsou dvě různé délky záruky.',
    invalid_until: 'Konec záruky na dokladu není platný.',
  };
  if (map[code]) return map[code]!;
  if (code.startsWith('invalid_')) return 'Některý údaj se nepodařilo přečíst.';
  return 'Návrh obsahuje nejasný údaj.';
}

export function formatLabel(format: BarcodeFormat | null): string {
  if (format === 'itf') return 'ITF';
  if (format === 'code128') return 'Code 128';
  if (format === 'ean13') return 'EAN-13';
  return 'Typ kódu neznámý';
}

/** Parse a Czech crown amount („12,50“ / „12.50“ / „1 000“) into haléře, or null. */
export function parseCzk(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return Math.round(Number(trimmed) * 100);
}

/**
 * Price-filter bound: empty → `undefined` (no bound), a valid amount → haléře, otherwise
 * `null`. Callers must not send `null`/`NaN` to the backend.
 */
export function parsePriceFilter(text: string): number | null | undefined {
  if (!text.trim()) return undefined;
  return parseCzk(text);
}

/** Parse signed Czech quantities within the receipt API's nonzero range, without rounding. */
export function parseQty(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null;
  const qty = Number(trimmed);
  return qty !== 0 && Math.abs(qty) <= 100_000 ? qty : null;
}

/** Quantity as an editable field („1,25“). */
export function qtyInput(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(qty).replace('.', ',');
}

export type LocalStamp =
  { ok: true; iso: string } | { ok: false; reason: 'empty' | 'date' | 'time' };

/**
 * Parse „28. 2. 2026“ and „18:22“ in local time. Impossible days and clock values are
 * rejected; `Date` overflow (31. 2. → 3. 3.) is not accepted. Empty time means midnight.
 */
export function parseLocalStamp(day: string, time: string): LocalStamp {
  const dateText = day.trim();
  if (!dateText) return { ok: false, reason: 'empty' };
  const dateMatch = dateText.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (!dateMatch) return { ok: false, reason: 'date' };
  const d = Number(dateMatch[1]);
  const m = Number(dateMatch[2]);
  const y = Number(dateMatch[3]);
  const timeText = time.trim() || '00:00';
  const timeMatch = timeText.match(/^(\d{1,2}):(\d{2})$/);
  if (!timeMatch) return { ok: false, reason: 'time' };
  const hh = Number(timeMatch[1]);
  const mm = Number(timeMatch[2]);
  if (hh > 23 || mm > 59) return { ok: false, reason: 'time' };
  const stamp = new Date(y, m - 1, d, hh, mm);
  if (stamp.getFullYear() !== y || stamp.getMonth() !== m - 1 || stamp.getDate() !== d) {
    return { ok: false, reason: 'date' };
  }
  if (stamp.getHours() !== hh || stamp.getMinutes() !== mm) return { ok: false, reason: 'time' };
  return { ok: true, iso: stamp.toISOString() };
}

/**
 * Parse a Czech calendar day „1. 6. 2027“ into `yyyy-mm-dd`, or null when the day is
 * impossible. Empty text is null; callers decide whether the field is required.
 */
export function parseDay(text: string): string | null {
  const stamp = parseLocalStamp(text, '00:00');
  if (!stamp.ok) return null;
  const match = text.trim().match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (!match) return null;
  const d = Number(match[1]);
  const m = Number(match[2]);
  const y = Number(match[3]);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** ISO day as an editable Czech field („1. 6. 2027“). */
export function dayInput(day: string | null | undefined): string {
  if (!day) return '';
  const match = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return day;
  return `${Number(match[3])}. ${Number(match[2])}. ${match[1]}`;
}

/** Haléře as an editable crown field („12,50“). */
export function czkInput(h: number | null): string {
  if (h == null) return '';
  const value = h / 100;
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function unexplainedLabel(h: number): string {
  const sign = h > 0 ? '+' : '';
  return `Nevysvětlený rozdíl ${sign}${czk(h)}`;
}

export function itemLineTotal(item: ReceiptItem): number | null {
  return lineTotalH(item);
}

/** Amount with two decimals and no currency, as printed on a receipt: „1 024,90“, „−3,00“. */
export function amount2(h: number): string {
  const abs = Math.abs(h);
  const whole = numberFormat.format(Math.floor(abs / 100)).replace(/\s/g, NBSP);
  return `${h < 0 ? '−' : ''}${whole},${String(abs % 100).padStart(2, '0')}`;
}
