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
  missingDateNote,
  missingDates,
  openedHint,
  packageCount,
  packageLabel,
  parseDate,
  pricePer100,
  stockLabel,
  urgentReason,
  type Coffee,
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
    expect(openedHint(opened, '2026-04-15')).toBe('Otevřeno 31\u00a0dní');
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

  it('sorts stronger coffees first and puts unknown intensity last', async () => {
    const { coffees, today } = await createMockCoffeeApi().list();
    const intensities = catalogue(coffees, EMPTY_FILTERS, 'intensity', today).map(
      (coffee) => coffee.intensity,
    );
    expect(intensities).toEqual([4.5, 2.5, null, null, null, null, null]);
  });

  it('formats Czech counts with non-breaking spaces', () => {
    expect([1, 2, 5].map(packageCount)).toEqual([
      '1\u00a0balení',
      '2\u00a0balení',
      '5\u00a0balení',
    ]);
    expect([1, 2, 5].map(kindCount)).toEqual(['1\u00a0druh', '2\u00a0druhy', '5\u00a0druhů']);
  });

  it('agrees the stock line with „balení“ and leaves out empty states', async () => {
    const { coffees } = await createMockCoffeeApi().list();
    const base = coffees[0]!;
    const bags = (sealed: number, opened: number): Coffee => ({
      ...base,
      packages: [
        ...Array.from({ length: sealed }, () => ({
          ...base.packages[0]!,
          state: 'sealed' as const,
        })),
        ...Array.from({ length: opened }, () => ({
          ...base.packages[0]!,
          state: 'opened' as const,
        })),
        { ...base.packages[0]!, state: 'finished' as const },
      ],
    });
    expect([1, 2, 5].map((n) => stockLabel(bags(n, 0)))).toEqual([
      '1\u00a0zavřené',
      '2\u00a0zavřená',
      '5\u00a0zavřených',
    ]);
    expect([1, 2, 5].map((n) => stockLabel(bags(0, n)))).toEqual([
      '1\u00a0otevřené',
      '2\u00a0otevřená',
      '5\u00a0otevřených',
    ]);
    expect(stockLabel(bags(2, 1))).toBe('2\u00a0zavřená · 1\u00a0otevřené');
    expect(stockLabel(bags(0, 0))).toBe('Bez zásoby');
  });

  it('counts undated bags on the card only when some unfinished bags have a date', async () => {
    const { coffees } = await createMockCoffeeApi().list();
    expect(missingDateNote(coffees[0]!)).toBe('1\u00a0balení bez data');
    // All unfinished bags undated: the „Datum chybí“ tag already says it.
    expect(missingDates(coffees[3]!)).toHaveLength(2);
    expect(missingDateNote(coffees[3]!)).toBeNull();
    expect(missingDateNote(coffees[1]!)).toBeNull();
    const finishedUndated: Coffee = {
      ...coffees[1]!,
      packages: [
        coffees[1]!.packages[0]!,
        { ...coffees[1]!.packages[0]!, state: 'finished', bestBefore: null },
      ],
    };
    expect(missingDateNote(finishedUndated)).toBeNull();
  });

  it('names a bag and the reason it should be drunk first from recorded facts only', async () => {
    const { coffees } = await createMockCoffeeApi().list();
    const [expired, , opened] = coffees[0]!.packages;
    expect(packageLabel(expired!)).toBe('Zavřené · 250\u00a0g · nakoupeno 21.01.2026');
    expect(packageLabel({ ...opened!, weightG: null })).toBe('Otevřené');
    expect(urgentReason(expired!, MOCK_TODAY)).toBe('Po datu trvanlivosti od 13.04.2026');
    expect(urgentReason(coffees[2]!.packages[0]!, MOCK_TODAY)).toBe(
      'Minimální trvanlivost do 05/2026',
    );
    expect(urgentReason(opened!, MOCK_TODAY)).toBe('Otevřeno 11.03.2026');
    expect(urgentReason(coffees[4]!.packages[0]!, MOCK_TODAY)).toBe(
      'Minimální trvanlivost do 28.08.2026',
    );
    expect(urgentReason(coffees[5]!.packages[0]!, MOCK_TODAY)).toBe('Datum chybí');
  });
});
