import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTERS,
  catalogue,
  daysBetween,
  displayDate,
  duplicateCoffee,
  endDate,
  expiryStatus,
  firstPackage,
  kindCount,
  missingDates,
  openedHint,
  packageCount,
  parseDate,
  pricePer100,
} from './domain.js';
import { createMockCoffeeApi, MOCK_TODAY } from './mock.js';

describe('coffee calendar and inventory', () => {
  it('accepts Czech day and month inputs, including leap day and dates in ISO', () => {
    expect(parseDate(' 9. 2. 2028 ')).toBe('2028-02-09');
    expect(parseDate('29.02.2028')).toBe('2028-02-29');
    expect(parseDate('29.02.2026')).toBeUndefined();
    expect(parseDate('2/2028', true)).toBe('2028-02');
    expect(parseDate('02/2028')).toBeUndefined();
    expect(parseDate('2026-04-00')).toBeUndefined();
    expect(parseDate('2026-13', true)).toBeUndefined();
    expect(parseDate('')).toBeNull();
    expect(displayDate('2026-04')).toBe('04/2026');
    expect(endDate('2028-02')).toBe('2028-02-29');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
  });

  it('warns at 60 days and only after the last day of a month', async () => {
    const { coffees } = await createMockCoffeeApi().list();
    const pkg = coffees[0]!.packages[0]!;
    expect(expiryStatus({ ...pkg, bestBefore: '2026-06-30' }, '2026-05-01')).toBe('soon');
    expect(expiryStatus({ ...pkg, bestBefore: '2026-07-01' }, '2026-05-01')).toBe('ok');
    expect(expiryStatus({ ...pkg, bestBefore: '2026-04' }, '2026-04-30')).toBe('soon');
    expect(expiryStatus({ ...pkg, bestBefore: '2026-04' }, '2026-05-01')).toBe('expired');
    expect(expiryStatus({ ...pkg, bestBefore: null }, '2026-04-30')).toBe('unknown');
    expect(expiryStatus({ ...pkg, state: 'finished' }, '2026-05-01')).toBeNull();
    const opened = { ...pkg, state: 'opened' as const, openedOn: '2026-03-15' };
    expect(openedHint(opened, '2026-04-14')).toBeNull();
    expect(openedHint(opened, '2026-04-15')).toBe('Otevřená 31\u00a0dní');
  });

  it('orders by the earliest unfinished bag and composes catalogue filters', async () => {
    const { coffees } = await createMockCoffeeApi().list();
    const ids = catalogue(coffees, EMPTY_FILTERS, 'urgent', MOCK_TODAY).map((w) => w.id);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `demo-coffee-${n}`));
    const first = firstPackage(coffees[0]!, MOCK_TODAY);
    expect(first?.state).toBe('sealed');
    expect(first?.bestBefore).toBe('2026-04-13');
    expect(firstPackage(coffees[6]!, MOCK_TODAY)).toBeUndefined();
    expect(missingDates(coffees[6]!)).toEqual([]);
    expect(
      catalogue(coffees, { ...EMPTY_FILTERS, missing: true, form: 'beans' }, 'urgent', MOCK_TODAY),
    ).toHaveLength(3);
    expect(
      catalogue(
        coffees,
        { ...EMPTY_FILTERS, favourite: true, search: 'prazirna' },
        'rating',
        MOCK_TODAY,
      )[0]?.name,
    ).toBe('Ukázková směs');
    expect(
      catalogue(
        coffees,
        { ...EMPTY_FILTERS, expiry: 'expired', inStock: true },
        'purchase',
        MOCK_TODAY,
      ),
    ).toHaveLength(1);
    expect(
      catalogue(coffees, { ...EMPTY_FILTERS, archived: true }, 'name', MOCK_TODAY)[0]?.name,
    ).toBe('Starší směs');
    expect(duplicateCoffee(coffees, { brand: 'Prazirna vzor', name: 'ukazkova smes' })?.id).toBe(
      coffees[0]?.id,
    );
    expect(duplicateCoffee(coffees, { ean: '2000000000008' })?.id).toBe(coffees[0]?.id);
    expect(duplicateCoffee(coffees, { name: 'Ukázková směs' })).toBeUndefined();
    expect(pricePer100(coffees[0]!.packages[0]!)).toBe(98);
    expect(pricePer100(coffees[0]!.packages[2]!)).toBeNull();
  });

  it('formats Czech counts with non-breaking spaces', () => {
    expect([1, 2, 5].map(packageCount)).toEqual([
      '1\u00a0balení',
      '2\u00a0balení',
      '5\u00a0balení',
    ]);
    expect([1, 2, 5].map(kindCount)).toEqual(['1\u00a0druh', '2\u00a0druhy', '5\u00a0druhů']);
  });
});
