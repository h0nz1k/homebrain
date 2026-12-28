// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toastStore } from '@homebrain/ui';
import { setFamilyApiFactory } from '../api.js';
import { createMockFamilyApi } from '../mock.js';
import type { MatchLevel, OverviewItem, ShoppingOffer } from '../shopping.js';
import type { FamilyRole } from '../types.js';
import FamilyView from './FamilyView.js';
import { ItemPrice } from './ShoppingPrices.js';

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

  it('one tap confirms the match and reloads the overview', async () => {
    const { api, calls } = await mount('adult');
    const [confirm] = await screen.findAllByTestId('family-shop-confirm');
    const before = calls.length;
    await act(async () => fireEvent.click(confirm!));
    expect(api.log).toContainEqual({ kind: 'shopping-match', action: 'confirm' });
    expect(calls.length).toBe(before + 1);
  });

  it('reject hides the rejected product price', async () => {
    const { api } = await mount('owner');
    const before = (await screen.findAllByTestId('family-shop-last')).length;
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

describe('ItemPrice: which match the ✓ / ✗ buttons decide', () => {
  function lines() {
    return [...screen.getByTestId('family-shop-price').querySelectorAll('.fam-price-line')].map(
      (el) => (el as HTMLElement).dataset.testid,
    );
  }

  it('an uncertain offer next to a sure last price is marked and is the target', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('sure', 'maybe')} busy={false} onMatch={onMatch} />);
    expect(screen.getByTestId('family-shop-maybe').textContent).toBe('Možná: Jablka test');
    expect(lines()).toEqual(['family-shop-last', 'family-shop-offer', 'family-shop-maybe']);
    const confirm = screen.getByTestId('family-shop-confirm');
    expect(confirm.getAttribute('aria-label')).toContain('Jablka test');
    fireEvent.click(confirm);
    expect(onMatch).toHaveBeenCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });
  });

  it('a confirmed product still leaves an uncertain offer to decide', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('confirmed', 'maybe')} busy={false} onMatch={onMatch} />);
    fireEvent.click(screen.getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reject',
        offer: { shop: 'kaufland', name: 'Jablka test' },
      }),
    );
  });

  it('both uncertain: the buttons decide the product, the offer is flagged as not decided', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('maybe', 'maybe')} busy={false} onMatch={onMatch} />);
    expect(screen.getByTestId('family-shop-maybe').textContent).toBe('Možná: Jablka červená test');
    expect(lines()).toEqual(['family-shop-last', 'family-shop-maybe', 'family-shop-offer']);
    expect(screen.getByTestId('family-shop-offer').textContent).toMatch(/ · nejisté$/);
    fireEvent.click(screen.getByTestId('family-shop-confirm'));
    expect(onMatch).toHaveBeenCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      product_id: 3,
    });
  });

  it('sure product and sure offer: the buttons decide the product, nothing says Možná', () => {
    const onMatch = vi.fn();
    render(<ItemPrice item={priced('sure', 'sure')} busy={false} onMatch={onMatch} />);
    expect(screen.queryByTestId('family-shop-maybe')).toBeNull();
    fireEvent.click(screen.getByTestId('family-shop-confirm'));
    expect(onMatch).toHaveBeenCalledWith(expect.objectContaining({ product_id: 3 }));
  });
});
