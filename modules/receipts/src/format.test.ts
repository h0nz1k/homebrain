import { expect, it } from 'vitest';
import {
  czk,
  items,
  lineTotalH,
  longDate,
  monthSummary,
  receipts,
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
