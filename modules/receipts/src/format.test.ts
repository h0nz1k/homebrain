import { expect, it } from 'vitest';
import {
  czk,
  items,
  lineTotalH,
  longDate,
  monthSummary,
  receipts,
  dayInput,
  parseCzk,
  parseDay,
  parseLocalStamp,
  parsePriceFilter,
  parseQty,
  unitPriceLabel,
  warrantyUntil,
} from './format.js';

const nb = (text: string) => text.replace(/\u00a0/g, ' ');

it('uses Czech plurals for receipts and items', () => {
  expect(nb(receipts(1))).toBe('1 účtenka');
  expect(nb(receipts(2))).toBe('2 účtenky');
  expect(nb(receipts(5))).toBe('5 účtenek');
  expect(nb(items(1))).toBe('1 položka');
  expect(nb(items(3))).toBe('3 položky');
  expect(nb(items(5))).toBe('5 položek');
});

it('formats amounts with a non-breaking space before Kč', () => {
  expect(czk(568000)).toBe('5\u00a0680\u00a0Kč');
  expect(czk(20300)).toBe('203\u00a0Kč');
});

it('builds the newest-month summary from backend totals', () => {
  expect(nb(monthSummary({ month: '2026-12', count: 6, sum_h: 568000 }))).toBe(
    '6 účtenek · Prosinec 2026 · 5 680 Kč',
  );
});

it('shows the line total after discount, else unit price times quantity', () => {
  expect(lineTotalH({ total_h: 15900, discount_h: 400, unit_price_h: 2650, qty: 6 })).toBe(15500);
  expect(lineTotalH({ total_h: null, discount_h: null, unit_price_h: 2000, qty: 3 })).toBe(6000);
  expect(lineTotalH({ total_h: null, discount_h: null, unit_price_h: null, qty: 1 })).toBeNull();
});

it('labels paid_h as a unit price', () => {
  expect(nb(unitPriceLabel(2650, 'ks')!)).toBe('26,50 Kč za kus');
  expect(nb(unitPriceLabel(19920, 'kg')!)).toBe('199,20 Kč za kg');
});

it('writes a long Czech date and a warranty badge', () => {
  expect(nb(longDate('2026-12-27'))).toBe('neděle 27. prosince 2026');
  expect(nb(warrantyUntil('2027-03-01'))).toBe('Záruka do 1. 3. 2027');
});

it('parses Czech amounts, quantities and a thousands space', () => {
  expect(parseCzk('12,50')).toBe(1250);
  expect(parseCzk('1 000')).toBe(100000);
  expect(parseCzk('abc')).toBeNull();
  expect(parseQty('1,25')).toBe(1.25);
  expect(parsePriceFilter('')).toBeUndefined();
  expect(parsePriceFilter('1 000')).toBe(100000);
  expect(parsePriceFilter('abc')).toBeNull();
});

it('rejects an impossible calendar day and clock time', () => {
  expect(parseLocalStamp('31. 2. 2026', '18:22').ok).toBe(false);
  expect(parseLocalStamp('28. 2. 2026', '25:99')).toEqual({ ok: false, reason: 'time' });
  const ok = parseLocalStamp('28. 2. 2026', '18:22');
  expect(ok.ok).toBe(true);
});

it('parses a Czech calendar day and rejects 31 February', () => {
  expect(parseDay('1. 6. 2027')).toBe('2027-06-01');
  expect(parseDay('31. 2. 2026')).toBeNull();
  expect(dayInput('2027-06-01')).toBe('1. 6. 2027');
});
