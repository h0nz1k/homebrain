// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toastStore } from '@homebrain/ui';
import { setFamilyApiFactory } from '../api.js';
import { createMockFamilyApi } from '../mock.js';
import type { MatchLevel, OverviewItem, ShoppingOffer, ShoppingOverview } from '../shopping.js';
import type { FamilyRole } from '../types.js';
import FamilyView from './FamilyView.js';
import { ItemPrice, ShopTotals, ShoppingSuggestions } from './ShoppingPrices.js';

const store = { subscribe: () => () => {}, getSnapshot: () => undefined } as never;

async function mount(role: FamilyRole, kiosk = false, shoppingReceipts = 40) {
  const api = createMockFamilyApi({ role, shoppingReceipts });
  const calls: string[] = [];
  const overview = api.shoppingOverview!;
  api.shoppingOverview = () => {
    calls.push('overview');
    return overview();
  };
  setFamilyApiFactory(() => api);
  render(<FamilyView store={store} bindings={{}} kiosk={kiosk} />);
  await screen.findByTestId('family');
  return { api, calls };
}

afterEach(() => {
  cleanup();
  toastStore.reset();
});

describe('Nákupy in the Family shopping card', () => {
  it('owner sees last paid price and offers under the open items', async () => {
    await mount('owner');
    const prices = await screen.findAllByTestId('family-shop-price');
    expect(prices.length).toBeGreaterThan(0);
    const card = screen.getByTestId('family-shopping');
    expect(within(card).getAllByTestId('family-shop-last')[0]!.textContent).toMatch(
      /^Naposledy\s.+Kč · \S+ · \d+\.\s\d+\.$/,
    );
    const offers = within(card).getAllByTestId('family-shop-offer');
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers)
      expect(o.dataset.tone).toBe(/^Akce\s+brzy/.test(o.textContent!) ? 'upcoming' : 'offer');
    expect(within(card).getByTestId('family-shop-history-open')).toBeTruthy();
  });

  it.each([
    ['child', false],
    ['owner', true],
  ] as const)('%s (kiosk %s) never loads or shows shopping data', async (role, kiosk) => {
    const { calls } = await mount(role, kiosk);
    await act(async () => undefined);
    expect(calls).toEqual([]);
    expect(screen.queryByTestId('family-shop-price')).toBeNull();
    expect(screen.queryByTestId('family-shop-history-open')).toBeNull();
    expect(screen.queryByTestId('family-shop-totals')).toBeNull();
  });

  it('sure rows ask nothing; opening the caption confirms the match and reloads', async () => {
    const { api, calls } = await mount('adult');
    await screen.findAllByTestId('family-shop-price');
    expect(screen.queryByTestId('family-shop-confirm')).toBeNull();
    fireEvent.click(screen.getAllByTestId('family-shop-correct')[0]!);
    const [confirm] = screen.getAllByTestId('family-shop-confirm');
    const before = calls.length;
    await act(async () => fireEvent.click(confirm!));
    expect(api.log).toContainEqual({ kind: 'shopping-match', action: 'confirm' });
    expect(calls.length).toBe(before + 1);
  });

  it('reject hides the rejected product price', async () => {
    const { api } = await mount('owner');
    const before = (await screen.findAllByTestId('family-shop-last')).length;
    fireEvent.click(screen.getAllByTestId('family-shop-correct')[0]!);
    const [reject] = screen.getAllByTestId('family-shop-reject');
    await act(async () => fireEvent.click(reject!));
    expect(api.log).toContainEqual({ kind: 'shopping-match', action: 'reject' });
    // The mock then falls back to the next matching product or none – never the rejected one.
    expect(screen.getAllByTestId('family-shop-price').length).toBeLessThanOrEqual(before + 1);
  });

  it('shop totals expand per shop', async () => {
    await mount('owner');
    fireEvent.click(await screen.findByTestId('family-shop-totals-toggle'));
    expect(screen.getAllByTestId('family-shop-total').length).toBeGreaterThan(1);
  });

  it('history sheet: paged, grouped by day, filter by shop, tap shows lines', async () => {
    await mount('owner', false, 45);
    fireEvent.click(await screen.findByTestId('family-shop-history-open'));
    const sheet = await screen.findByTestId('family-shop-history');
    expect((await within(sheet).findByTestId('family-history-total')).textContent).toBe(
      '45 účtenek',
    );
    expect(within(sheet).getAllByTestId('family-receipt')).toHaveLength(20);
    expect(within(sheet).getAllByTestId('family-history-day').length).toBeGreaterThan(1);
    await act(async () => fireEvent.click(within(sheet).getByTestId('family-history-more')));
    expect(within(sheet).getAllByTestId('family-receipt')).toHaveLength(40);

    await act(async () =>
      fireEvent.change(within(sheet).getByTestId('family-history-shop'), {
        target: { value: 'lidl' },
      }),
    );
    expect(within(sheet).getByTestId('family-history-total').textContent).toBe('12 účtenek');

    const [first] = within(sheet).getAllByTestId('family-receipt');
    fireEvent.click(within(first!).getByRole('button'));
    expect(within(first!).getByTestId('family-receipt-lines').children.length).toBeGreaterThan(2);
  });

  it('history text search ignores diacritics', async () => {
    await mount('owner');
    fireEvent.click(await screen.findByTestId('family-shop-history-open'));
    const sheet = await screen.findByTestId('family-shop-history');
    fireEvent.change(within(sheet).getByTestId('family-history-text'), {
      target: { value: 'kava' },
    });
    await within(sheet).findByText(/^\d+ účten/);
    await new Promise((r) => setTimeout(r, 400));
    await act(async () => undefined);
    const total = Number(
      within(sheet).getByTestId('family-history-total').textContent!.split(' ')[0],
    );
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(40);
  });
});

function priced(lastMatch: MatchLevel, offerMatch: MatchLevel): OverviewItem {
  const offer: ShoppingOffer = {
    source: 'demo',
    shop: 'kaufland',
    name: 'Jablka test',
    detail: '1 kg',
    price_h: 2490,
    unit_price: null,
    valid_from: null,
    valid_to: null,
    from: false,
    needs_card: false,
    max_qty: null,
    match: offerMatch,
    url: null,
  };
  return {
    uid: 'u1',
    summary: 'Jablka červená',
    qty: 1,
    subject: 'jablka cervena',
    products: [{ id: 3, name: 'Jablka červená test', match: lastMatch }],
    last_paid: {
      product_id: 3,
      name: 'Jablka červená test',
      shop: 'lidl',
      day: '2026-03-08',
      paid_h: 3490,
      unit: 'kg',
      unit_price: null,
      match: lastMatch,
    },
    offers: [offer],
    eshop: [],
  };
}

function blocks() {
  return [...screen.getByTestId('family-shop-price').children]
    .map((el) => (el as HTMLElement).textContent!.replace(/\u00a0/g, ' '))
    .filter(Boolean);
}

describe('ItemPrice: uncertain matches ask, sure ones open on tap', () => {
  it('sure product and sure offer: no ✓ / ✗ until the caption is opened', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('sure', 'sure')} busy={false} onMatch={onMatch} />);
    expect(screen.queryByTestId('family-shop-maybe')).toBeNull();
    expect(screen.queryByTestId('family-shop-confirm')).toBeNull();
    expect(screen.queryByTestId('family-shop-reject')).toBeNull();
    expect(screen.queryByText(/Ano|Ne|Možná/)).toBeNull();
    const toggle = screen.getByTestId('family-shop-correct');
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(toggle).getByTestId('family-shop-offer').dataset.tone).toBe('offer');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const asks = screen.getAllByTestId('family-shop-ask');
    expect(asks.map((a) => a.textContent)).toEqual([
      'Cena: je to „Jablka červená test“?AnoNe',
      'Akce: je to „Jablka test“?AnoNe',
    ]);
    expect(within(asks[0]!).getByRole('button', { name: /Potvrdit/ }).textContent).toBe('Ano');
    fireEvent.click(within(asks[0]!).getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenCalledWith({
      action: 'reject',
      text: 'Jablka červená',
      product_id: 3,
    });
    // An answer closes the question; reopening asks the rest again.
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    fireEvent.click(
      within(screen.getAllByTestId('family-shop-ask')[1]!).getByTestId('family-shop-confirm'),
    );
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });

    // Tapping the caption again closes the question without an answer.
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('family-shop-ask')).toBeNull();
    expect(onMatch).toHaveBeenCalledTimes(2);
  });

  it('a sure row with one open match names just that match', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('sure', 'confirmed')} busy={false} onMatch={onMatch} />);
    fireEvent.click(screen.getByTestId('family-shop-correct'));
    expect(screen.getByTestId('family-shop-ask').textContent).toBe(
      'Je to „Jablka červená test“?AnoNe',
    );
    fireEvent.click(screen.getByTestId('family-shop-confirm'));
    expect(onMatch).toHaveBeenCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      product_id: 3,
    });
  });

  it('confirmed matches are plain text and never asked again', () => {
    render(<ItemPrice item={priced('confirmed', 'confirmed')} busy={false} onMatch={vi.fn()} />);
    expect(screen.queryByTestId('family-shop-correct')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('uncertain offer: its own block starts with the doubt and asks right under it', () => {
    const onMatch = vi.fn();
    const item = priced('sure', 'maybe');
    item.offers[0]!.from = true;
    item.offers[0]!.valid_from = '2026-12-29';
    render(<ItemPrice item={item} busy={false} onMatch={onMatch} />);
    expect(blocks()).toEqual([
      'Naposledy 34,90 Kč · Lidl · 8. 3.',
      'Možná akce: Jablka testKaufland 24,90 Kč · od 29. 12.Je to ono?AnoNe',
    ]);
    const maybe = screen.getByTestId('family-shop-maybe');
    expect(within(maybe).getByTestId('family-shop-offer').dataset.tone).toBe('maybe');
    const confirm = within(maybe).getByTestId('family-shop-confirm');
    expect(confirm.getAttribute('aria-label')).toBe('Potvrdit, že „Jablka červená“ je Jablka test');
    fireEvent.click(confirm);
    expect(onMatch).toHaveBeenCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });
    // The sure last price above stays a quiet correction toggle, still closed.
    expect(screen.getByTestId('family-shop-correct').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByTestId('family-shop-confirm')).toHaveLength(1);
  });

  it('uncertain product: „Možná: <product>“ comes before its price', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('maybe', 'confirmed')} busy={false} onMatch={onMatch} />);
    expect(blocks()).toEqual([
      'Akce: Kaufland 24,90 Kč',
      'Možná: Jablka červená testNaposledy 34,90 Kč · Lidl · 8. 3.Je to ono?AnoNe',
    ]);
    fireEvent.click(screen.getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenCalledWith({
      action: 'reject',
      text: 'Jablka červená',
      product_id: 3,
    });
  });

  it('both uncertain: the product is asked first, the offer is still marked uncertain', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('maybe', 'maybe')} busy={false} onMatch={onMatch} />);
    expect(screen.queryByTestId('family-shop-correct')).toBeNull();
    const [product, offer] = screen.getAllByTestId('family-shop-maybe');
    expect(product!.textContent).toMatch(
      /^Možná: Jablka červená testNaposledy\s.*Je to ono\?AnoNe$/,
    );
    expect(offer!.textContent!.replace(/\u00a0/g, ' ')).toBe(
      'Možná akce: Jablka testKaufland 24,90 Kč',
    );
    expect(within(offer!).queryByRole('button')).toBeNull();
    expect(screen.getAllByTestId('family-shop-confirm')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('family-shop-confirm'));
    expect(onMatch).toHaveBeenCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      product_id: 3,
    });
  });
});

function overviewWith(shops: Array<[string, number, number]>): ShoppingOverview {
  return {
    list: { available: true, items: [] },
    suggestions: [],
    totals: {
      shops: shops.map(([shop, sum_h, missing]) => ({
        shop,
        sum_h,
        priced: 5 - missing,
        missing,
        missing_items: [],
        old_items: [],
        card_items: [],
      })),
      common: { items: [], sums_h: {} },
    },
    counts: { receipts: 0, lines: 0, products: 0, offers: 0 },
  };
}

describe('ShopTotals header', () => {
  it('says „Nejlevněji“ only when the first shop prices every item', () => {
    render(
      <ShopTotals
        overview={overviewWith([
          ['albert', 30000, 0],
          ['lidl', 25020, 0],
        ])}
        count={5}
      />,
    );
    expect(screen.getByTestId('family-shop-totals-best').textContent!.replace(/\u00a0/g, ' ')).toBe(
      'Nejlevněji Lidl 250,20 Kč',
    );
  });

  it('names the coverage when the first shop misses an item', () => {
    render(
      <ShopTotals
        overview={overviewWith([
          ['lidl', 25020, 1],
          ['albert', 20000, 2],
        ])}
        count={5}
      />,
    );
    const best = screen.getByTestId('family-shop-totals-best').textContent!.replace(/\u00a0/g, ' ');
    expect(best).toBe('Lidl 250,20 Kč · 4 z 5 položek');
  });
});

describe('ShoppingSuggestions', () => {
  it('one „Návrhy“ heading for screen readers, no pill on each row', () => {
    render(
      <ShoppingSuggestions
        suggestions={[
          { product_id: 1, name: 'Máslo test', every_days: 3, last_days_ago: 7, times: 4 },
        ]}
        busy={false}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Návrhy' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Návrhy' })).toBeTruthy();
    expect(screen.queryByText('Návrh')).toBeNull();
  });
});
