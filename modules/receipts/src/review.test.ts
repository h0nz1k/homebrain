import { expect, it } from 'vitest';
import type { ReceiptDraftItem } from './api.js';
import { amount2 } from './format.js';
import { itemsForSave, rowsOf, suggestion, sumStatus, type ItemRow } from './review.js';

const line = (
  name: string,
  qty: number,
  unit_price_h: number | null,
  total_h: number | null,
  discount_h: number | null = null,
): ReceiptDraftItem => ({ name, qty, unit: 'ks', unit_price_h, total_h, discount_h });

const rows = (...items: ReceiptDraftItem[]) => rowsOf(items);

it('says the sum matches when lines after discounts equal the total', () => {
  const list = rows(line('Máslo', 2, 4590, 9180), line('Kuřecí prsa', 0.8, 17900, 14320, 2000));
  expect(sumStatus(list, 9180 + 14320 - 2000)).toMatchObject({ kind: 'match' });
});

it('reports a higher or lower sum with exact amounts', () => {
  const list = rows(line('Jogurt', 6, 1490, 9840), line('Sůl', 1, 990, 990));
  expect(sumStatus(list, 9930)).toEqual({
    kind: 'over',
    items_h: 10830,
    total_h: 9930,
    diff_h: 900,
  });
  expect(sumStatus(list, 11000)).toMatchObject({ kind: 'under', diff_h: -170 });
});

it('counts a returned bottle as negative', () => {
  const list = rows(line('Pivo', 4, 2000, 8000), line('Vratná láhev', -4, 300, -1200));
  expect(sumStatus(list, 6800)).toMatchObject({ kind: 'match', items_h: 6800 });
});

it('never claims a match with a missing price or without items', () => {
  const list = rows(line('Pivo', 1, 2000, 2000), line('Chléb', 1, null, null));
  expect(sumStatus(list, 2000)).toEqual({ kind: 'unknown', missing: 1 });
  const typedBad: ItemRow[] = [{ ...rows(line('Pivo', 1, 2000, 2000))[0]!, price: 'abc' }];
  expect(sumStatus(typedBad, 2000)).toEqual({ kind: 'unknown', missing: 1 });
  expect(sumStatus([], 2000)).toEqual({ kind: 'empty' });
  expect(sumStatus(rows(line('', 1, null, 2000)), 2000)).toEqual({ kind: 'empty' });
  expect(sumStatus(rows(line('Pivo', 1, 2000, 2000)), null)).toEqual({ kind: 'nototal' });
});

it('recalculates from typed text', () => {
  const [row] = rows(line('Jogurt', 6, 1490, 9840));
  expect(sumStatus([{ ...row!, price: '89,40' }], 8940)).toMatchObject({ kind: 'match' });
});

it('offers quantity × unit price only when it differs from the line', () => {
  const [bad] = rows(line('Jogurt', 6, 1490, 9840));
  expect(suggestion(bad!)).toEqual({ typed_h: 9840, expected_h: 8940, qty: 6, unit_price_h: 1490 });
  const [ok] = rows(line('Máslo', 2, 4590, 9180));
  expect(suggestion(ok!)).toBeNull();
  // 1,5 kg × 60,87 = 91,305: either rounding of the product is fine
  const [weighed] = rows(line('Jablka', 1.5, 6087, 9130));
  expect(suggestion(weighed!)).toBeNull();
  const [discounted] = rows(line('Kuřecí prsa', 0.8, 17900, 14320, 2000));
  expect(suggestion(discounted!)).toBeNull();
  const [noUnit] = rows(line('Chléb', 1, null, 5500));
  expect(suggestion(noUnit!)).toBeNull();
  const [noPrice] = rows(line('Chléb', 2, 5500, null));
  expect(suggestion(noPrice!)).toBeNull();
});

it('follows a typed quantity without touching the line price', () => {
  const [row] = rows(line('Máslo', 2, 4590, 9180));
  const typed = { ...row!, qty: '3' };
  expect(suggestion(typed)).toMatchObject({ typed_h: 9180, expected_h: 13770 });
  const saved = itemsForSave([typed]);
  expect(saved).toMatchObject({ ok: true, items: [{ qty: 3, total_h: 9180 }] });
});

it('saves untouched values exactly and a typed unit price', () => {
  const stored = rows(
    line('Vrácená láhev', -1, 300, -300),
    line('Mouka', 1.2345678901234567, 2490, 3074),
    { ...line('Sýr', 1, 3990, 3990), unit: null, code: '123' },
  );
  stored[2] = { ...stored[2]!, unitPrice: '41,50' };
  const saved = itemsForSave(stored);
  expect(saved).toEqual({
    ok: true,
    items: [
      line('Vrácená láhev', -1, 300, -300),
      line('Mouka', 1.2345678901234567, 2490, 3074),
      { ...line('Sýr', 1, 4150, 3990), unit: null, code: '123' },
    ],
  });
});

it('names the first invalid row and field', () => {
  const list = rows(line('Pivo', 1, 2000, 2000), line('Chléb', 1, 5500, 5500));
  list[1] = { ...list[1]!, unitPrice: 'x' };
  expect(itemsForSave(list)).toEqual({ ok: false, key: 1, field: 'unitPrice' });
  list[0] = { ...list[0]!, qty: '0' };
  expect(itemsForSave(list)).toEqual({ ok: false, key: 0, field: 'qty' });
});

it('prints receipt amounts with two decimals', () => {
  expect(amount2(9840)).toBe('98,40');
  expect(amount2(-300)).toBe('−3,00');
  expect(amount2(102490)).toBe('1 024,90');
});
