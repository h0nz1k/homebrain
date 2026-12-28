import { describe, expect, it } from 'vitest';
import {
  bestOffer,
  canSeeShopping,
  czk,
  dayHeading,
  dayLabel,
  groupByDay,
  offerValidity,
  shopName,
  suggestionHint,
  unitPriceLabel,
  type Receipt,
  type ShoppingOffer,
} from './shopping.js';

const NB = ' ';
const offer = (over: Partial<ShoppingOffer>): ShoppingOffer => ({
  source: 'demo',
  shop: 'albert',
  name: 'Máslo test',
  detail: null,
  price_h: 2290,
  unit_price: null,
  valid_from: '2026-03-01',
  valid_to: '2026-03-07',
  from: false,
  needs_card: false,
  max_qty: null,
  match: 'sure',
  url: null,
  ...over,
});

describe('shopping format', () => {
  it('role gate: only owner and adult outside the kiosk', () => {
    expect(canSeeShopping('owner', false)).toBe(true);
    expect(canSeeShopping('adult', false)).toBe(true);
    expect(canSeeShopping('owner', true)).toBe(false);
    for (const role of ['child', 'kiosk', 'guest', 'custom'] as never[])
      expect(canSeeShopping(role, false)).toBe(false);
  });

  it('formats haléře as Czech crowns', () => {
    expect(czk(2000)).toBe(`20${NB}Kč`);
    expect(czk(1590)).toBe(`15,90${NB}Kč`);
    expect(czk(123450)).toBe(`1${NB}234,50${NB}Kč`);
    expect(unitPriceLabel({ value_h: 1590, per: 'l', reason: null })).toBe(`15,90${NB}Kč/l`);
    expect(unitPriceLabel({ value_h: null, per: null, reason: 'size_unknown' })).toBeNull();
  });

  it('shop names and days', () => {
    expect(shopName('lidl')).toBe('Lidl');
    expect(shopName('dm_drogerie')).toBe('Dm drogerie');
    const now = new Date(2026, 2, 10, 12);
    expect(dayLabel('2026-03-02', now)).toBe(`2.${NB}3.`);
    expect(dayLabel('2025-12-24', now)).toBe(`24.${NB}12.${NB}2025`);
    expect(dayHeading('2026-03-10', now)).toBe('Dnes');
    expect(dayHeading('2026-03-09', now)).toBe('Včera');
    expect(dayHeading('2026-03-02', now)).toBe(`pondělí 2.${NB}3.`);
  });

  it('best offer: running before upcoming, cheapest, maybe only without a better match', () => {
    const cheapLater = offer({ price_h: 900, from: true, valid_from: '2026-03-12' });
    const running = offer({ price_h: 1900 });
    const maybe = offer({ price_h: 500, match: 'maybe' });
    expect(bestOffer([cheapLater, running, maybe])).toBe(running);
    expect(bestOffer([maybe])).toBe(maybe);
    expect(bestOffer([])).toBeNull();
    const now = new Date(2026, 2, 10);
    expect(offerValidity(running, now)).toBe(`do 7.${NB}3.`);
    expect(offerValidity(cheapLater, now)).toBe(`od 12.${NB}3.`);
  });

  it('groups receipts by day in backend order', () => {
    const r = (id: string, day: string) => ({ id, day }) as Receipt;
    const groups = groupByDay([r('a', '2026-03-02'), r('b', '2026-03-02'), r('c', '2026-03-01')]);
    expect(groups.map((g) => [g.day, g.receipts.map((x) => x.id)])).toEqual([
      ['2026-03-02', ['a', 'b']],
      ['2026-03-01', ['c']],
    ]);
  });

  it('suggestion hint', () => {
    expect(
      suggestionHint({ product_id: 1, name: 'X', every_days: 7, last_days_ago: 8, times: 4 }),
    ).toBe(`každých 7${NB}dní · naposledy před 8${NB}dny`);
    expect(
      suggestionHint({ product_id: 1, name: 'X', every_days: 3, last_days_ago: 1, times: 4 }),
    ).toBe(`každé 3${NB}dny · naposledy včera`);
    expect(
      suggestionHint({ product_id: 1, name: 'X', every_days: 1, last_days_ago: 2, times: 4 }),
    ).toBe(`každý den · naposledy před 2${NB}dny`);
  });

  it('suggestion hint rounds a median interval to whole days', () => {
    const hint = (every_days: number) =>
      suggestionHint({ product_id: 1, name: 'X', every_days, last_days_ago: 9, times: 4 });
    expect(hint(6.5)).toBe(`každých 7${NB}dní · naposledy před 9${NB}dny`);
    expect(hint(4.5)).toBe(`každých 5${NB}dní · naposledy před 9${NB}dny`);
    expect(hint(3.5)).toBe(`každé 4${NB}dny · naposledy před 9${NB}dny`);
    expect(hint(1.5)).toBe(`každé 2${NB}dny · naposledy před 9${NB}dny`);
    expect(hint(1.4)).toBe(`každý den · naposledy před 9${NB}dny`);
  });
});
