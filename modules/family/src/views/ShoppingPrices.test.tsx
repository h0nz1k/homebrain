// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toastStore } from '@homebrain/ui';
import { setFamilyApiFactory } from '../api.js';
import { createMockFamilyApi } from '../mock.js';
import type { MatchLevel, OverviewItem, ShoppingOffer, ShoppingOverview } from '../shopping.js';
import type { FamilyRole } from '../types.js';
import FamilyView from './FamilyView.js';
import { PriceCell, ShopTotals, ShoppingItemSheet } from './ShoppingPrices.js';
import { UsualChips } from '../UsualChips.js';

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
  it('owner sees two-line priced rows under a „Položka a akce / Naposledy“ head', async () => {
    await mount('owner');
    const rows = await screen.findAllByTestId('family-shop-price');
    expect(rows.length).toBeGreaterThan(0);
    const card = screen.getByTestId('family-shopping');
    expect(within(card).getByTestId('family-shop-colh').textContent).toBe(
      'Položka a akceNaposledy',
    );
    for (const row of rows) {
      expect(row.children).toHaveLength(3); // line 1, chevron, line 2 – nothing else
      expect(row.getAttribute('aria-label')).toMatch(/\. Podrobnosti$/);
    }
    const tones = within(card)
      .getAllByTestId('family-shop-offer')
      .map((o) => o.dataset.tone);
    expect(tones).toContain('offer');
    expect(tones).toContain('upcoming');
    expect(within(card).queryByTestId('family-shop-confirm')).toBeNull();
    expect(within(card).getByTestId('family-shop-history-open').textContent).toMatch(
      /^Historie nákupů40 účtenek$/,
    );
  });

  it('the row opens the detail sheet, the checkbox only ticks the item', async () => {
    const { api } = await mount('owner');
    const [first] = await screen.findAllByTestId('family-shop-price');
    const item = first!.closest('li')!;
    await act(async () =>
      fireEvent.click(within(item as HTMLElement).getByTestId('editable-list-toggle')),
    );
    expect(screen.queryByTestId('family-shop-detail')).toBeNull();
    expect(api.log.some((e) => (e as { kind: string }).kind === 'shopping-match')).toBe(false);

    const [row] = await screen.findAllByTestId('family-shop-price');
    const name = row!.closest('li')!.querySelector('.hb-editable-list-name')!.textContent;
    fireEvent.click(row!);
    const sheet = await screen.findByTestId('family-shop-detail');
    expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(name);
  });

  it('an answer in the sheet saves, reloads and keeps the sheet open with focus inside', async () => {
    const { api, calls } = await mount('adult');
    const row = (await screen.findAllByTestId('family-shop-price')).find((r) =>
      /Mléko/.test(r.getAttribute('aria-label')!),
    )!;
    fireEvent.click(row);
    const sheet = await screen.findByTestId('family-shop-detail');
    const before = calls.length;
    const [wrong] = within(sheet).getAllByTestId('family-shop-reject');
    expect(wrong!.textContent).toBe('Není to ono');
    await act(async () => fireEvent.click(wrong!));
    expect(api.log).toContainEqual({ kind: 'shopping-match', action: 'reject' });
    expect(calls.length).toBe(before + 1);
    expect(screen.getByTestId('family-shop-detail')).toBeTruthy();
    expect(sheet.contains(document.activeElement)).toBe(true);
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

  it('adult edits the name, undoes deletion and restores manual order through shopping commands', async () => {
    const { api } = await mount('adult');
    const card = within(screen.getByTestId('family-shopping'));
    const first = card.getAllByTestId('editable-list-item')[0]!;
    const name = first.querySelector('.hb-editable-list-name')!.textContent!;
    const uid = first.dataset.listUid!;
    fireEvent.click(card.getByRole('button', { name, exact: true }));
    expect(screen.queryByTestId('family-shop-detail')).toBeNull();
    const input = card.getByRole('textbox', { name: 'Upravit položku' });
    fireEvent.change(input, { target: { value: 'Rýžové vločky' } });
    await act(async () => fireEvent.click(card.getByRole('button', { name: 'Uložit' })));
    expect(api.log).toContainEqual({ kind: 'shopping-update', uid, summary: 'Rýžové vločky' });
    expect(within(first).queryByTestId('family-shop-price')).toBeNull();
    await act(async () =>
      fireEvent.click(card.getByRole('button', { name: 'Smazat Rýžové vločky' })),
    );
    expect(api.log).toContainEqual({ kind: 'shopping-remove', uid });
    await act(async () =>
      fireEvent.click(card.getByRole('button', { name: 'Vrátit', exact: true })),
    );
    const restored = card.getByRole('button', { name: 'Rýžové vločky' }).closest('li')!;
    expect(card.getAllByTestId('editable-list-item')[0]).toBe(restored);
    const secondUid = card.getAllByTestId('editable-list-item')[1]!.dataset.listUid;
    const handle = card.getByRole('button', { name: 'Posunout Rýžové vločky' });
    await act(async () => fireEvent.keyDown(handle, { key: 'ArrowDown' }));
    expect(card.getAllByTestId('editable-list-item')[1]).toBe(restored);
    expect(api.log).toContainEqual({
      kind: 'shopping-move',
      uid: restored.dataset.listUid,
      previousUid: secondUid,
    });
  });

  it.each([
    ['child', false],
    ['owner', true],
    ['kiosk', false],
  ] as const)('%s (kiosk %s) only adds and ticks through family commands', async (role, kiosk) => {
    const { api } = await mount(role, kiosk);
    const card = within(screen.getByTestId('family-shopping'));
    const first = card.getAllByTestId('editable-list-item')[0]!;
    const uid = first.dataset.listUid!;
    expect(within(first).queryByRole('button')).toBeNull();
    expect(card.queryByRole('button', { name: /Smazat|Posunout|Vymazat/ })).toBeNull();
    expect(card.queryByRole('group', { name: 'Řazení seznamu' })).toBeNull();
    await act(async () => fireEvent.click(within(first).getByRole('checkbox')));
    expect(api.log).toContainEqual({ kind: 'update', uid, done: true });
    fireEvent.change(card.getByTestId('editable-list-input'), { target: { value: 'Čaj' } });
    await act(async () => fireEvent.click(card.getByTestId('editable-list-add')));
    expect(card.getByText('Čaj')).toBeTruthy();
    expect(api.log).toContainEqual({ kind: 'add', summary: 'Čaj' });
  });

  it('usual chips add to the list, undo, and hide what is already open', async () => {
    const { api } = await mount('owner');
    const card = screen.getByTestId('family-shopping');
    const chips = await within(card).findByTestId('shop-usual');
    expect(within(card).getByRole('heading', { name: 'Obvyklé' })).toBeTruthy();
    expect(within(chips).queryByRole('button', { name: 'Přidat na seznam: Rohlíky' })).toBeNull();
    const chip = within(chips).getAllByRole('button', { name: /^Přidat na seznam:/ })[0]!;
    const name = chip.getAttribute('aria-label')!.replace('Přidat na seznam: ', '');
    await act(async () => fireEvent.click(chip));
    expect(api.log).toContainEqual({ kind: 'add', summary: name });
    const toast = toastStore.getSnapshot().toasts.at(-1);
    expect(toast?.kind).toBe('undo');
    await act(async () => toast!.action!.onAction());
    expect(api.log.some((e) => (e as { kind: string }).kind === 'undo')).toBe(true);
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

function line2(item: OverviewItem) {
  cleanup();
  render(<PriceCell item={item} onOpen={vi.fn()} />);
  const row = screen.getByTestId('family-shop-price');
  const [l1, , l2] = [...row.children] as HTMLElement[];
  const text = (el: Element | null | undefined) => el?.textContent!.replace(/\u00a0/g, ' ') ?? '';
  return {
    last: text(l1!.querySelector('.fam-sp-last')),
    line2: text(l2),
    bold: text(l2!.querySelector('b')),
    tone: l2!.dataset.tone,
    label: row.getAttribute('aria-label')!.replace(/\u00a0/g, ' '),
  };
}

describe('PriceCell: two lines for every case', () => {
  // Day labels drop the year only inside the current one: pin the clock to 28. 12. 2026.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 28, 12));
  });
  afterEach(() => vi.useRealTimers());

  it('running offer with a card: green „Akce … · Albert s kartou“', () => {
    const item = priced('sure', 'sure');
    Object.assign(item.offers[0]!, { shop: 'albert', price_h: 1590, needs_card: true });
    item.offers[0]!.valid_to = '2026-12-31';
    const r = line2(item);
    expect(r).toMatchObject({
      last: '34,90 Kč',
      line2: 'Akce 15,90 Kč · Albert s kartou',
      bold: '15,90 Kč',
      tone: 'offer',
    });
    expect(r.label).toBe(
      'Jablka červená. Naposledy 34,90 Kč, Lidl, 8. 3.. Akce 15,90 Kč, Albert, s kartou, do 31. 12.. Podrobnosti',
    );
  });

  it('offer not started yet: amber „Od 29. 12. …“', () => {
    const item = priced('sure', 'sure');
    Object.assign(item.offers[0]!, { from: true, valid_from: '2026-12-29' });
    expect(line2(item)).toMatchObject({
      line2: 'Od 29. 12. 24,90 Kč · Kaufland',
      tone: 'upcoming',
    });
  });

  it('uncertain offer: „Možná akce …“ in accent, never green', () => {
    const r = line2(priced('sure', 'maybe'));
    expect(r).toMatchObject({ line2: 'Možná akce 24,90 Kč · Kaufland', tone: 'maybe' });
    expect(r.last).toBe('34,90 Kč');
  });

  it('uncertain offer not started yet: „Možná od 29. 12. …“, never as if valid today', () => {
    const item = priced('sure', 'maybe');
    Object.assign(item.offers[0]!, {
      from: true,
      valid_from: '2026-12-29',
      valid_to: '2027-01-04',
    });
    const r = line2(item);
    expect(r).toMatchObject({ line2: 'Možná od 29. 12. 24,90 Kč · Kaufland', tone: 'maybe' });
    expect(r.label).toBe(
      'Jablka červená. Naposledy 34,90 Kč, Lidl, 8. 3.. Možná od 29. 12. 24,90 Kč, Kaufland, do 4. 1. 2027. Podrobnosti',
    );
    // Without a known start it still never reads as running today.
    item.offers[0]!.valid_from = null;
    expect(line2(item)).toMatchObject({
      line2: 'Možná brzy akce 24,90 Kč · Kaufland',
      tone: 'maybe',
    });
  });

  it('uncertain last price: „Ověřit cenu“ without an offer, „asi“ before the price', () => {
    const item = priced('maybe', 'sure');
    item.offers = [];
    expect(line2(item)).toMatchObject({
      last: 'asi 34,90 Kč',
      line2: 'Ověřit cenu',
      tone: 'verify',
    });
    // With an offer line the offer wins; the doubt stays on the price.
    expect(line2(priced('maybe', 'sure'))).toMatchObject({
      last: 'asi 34,90 Kč',
      line2: 'Akce 24,90 Kč · Kaufland',
      tone: 'offer',
    });
  });

  it('last price without an offer: muted „Bez akce“; an offer without a last price', () => {
    const item = priced('sure', 'sure');
    item.offers = [];
    expect(line2(item)).toMatchObject({ last: '34,90 Kč', line2: 'Bez akce', tone: 'none' });
    const noLast = priced('sure', 'sure');
    noLast.last_paid = null;
    expect(line2(noLast)).toMatchObject({ last: '', line2: 'Akce 24,90 Kč · Kaufland' });
  });
});

describe('diet symbols on offers (#291)', () => {
  it('row and sheet show the named symbols and the row label says them', () => {
    const item = priced('sure', 'sure');
    item.offers[0]!.diet = ['lactose_free'];
    render(<PriceCell item={item} onOpen={vi.fn()} />);
    const row = screen.getByTestId('family-shop-price');
    const symbol = row.querySelector('[role=img][aria-label]');
    expect(symbol?.getAttribute('aria-label')).toBe('bez laktózy');
    expect(row.getAttribute('aria-label')).toContain('Kaufland, bez laktózy');
    cleanup();
    render(<ShoppingItemSheet item={item} busy={false} onMatch={vi.fn()} onClose={vi.fn()} />);
    const offer = screen.getByTestId('family-shop-detail-offer');
    expect(within(offer).getByRole('img', { name: 'bez laktózy' })).toBeTruthy();
  });

  it('an offer without labels has no symbol', () => {
    render(<PriceCell item={priced('sure', 'sure')} onOpen={vi.fn()} />);
    expect(screen.getByTestId('family-shop-price').querySelector('.hb-diet')).toBeNull();
  });
});

function sheet(item: OverviewItem) {
  const onMatch = vi.fn();
  render(<ShoppingItemSheet item={item} busy={false} onMatch={onMatch} onClose={vi.fn()} />);
  return {
    onMatch,
    offer: screen.queryByTestId('family-shop-detail-offer'),
    last: screen.queryByTestId('family-shop-detail-last'),
  };
}

describe('ShoppingItemSheet: offer and last purchase blocks', () => {
  // Day labels drop the year only inside the current one: pin the clock to 28. 12. 2026.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 28, 12));
  });
  afterEach(() => vi.useRealTimers());

  it('sure matches: one quiet „Není to ono“ per block, same reject payloads', () => {
    const item = priced('sure', 'sure');
    Object.assign(item.offers[0]!, { needs_card: true, valid_to: '2026-12-31' });
    const { onMatch, offer, last } = sheet(item);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Jablka červená');
    const text = (el: Element) => el.textContent!.replace(/\u00a0/g, ' ');
    expect(text(offer!)).toBe(
      'Akce do 31. 12.24,90 KčJablka test 1 kgKaufland · s kartouNení to ono',
    );
    expect(text(last!)).toBe('Naposledy 8. 3.34,90 KčJablka červená testLidl · za 1 kgNení to ono');
    expect(screen.queryByTestId('family-shop-confirm')).toBeNull();
    fireEvent.click(within(offer!).getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'reject',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });
    fireEvent.click(within(last!).getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'reject',
      text: 'Jablka červená',
      product_id: 3,
    });
  });

  it('confirmed matches show no action', () => {
    sheet(priced('confirmed', 'confirmed'));
    expect(screen.queryByTestId('family-shop-reject')).toBeNull();
    expect(screen.queryByTestId('family-shop-ask')).toBeNull();
  });

  it('uncertain offer: dates on the meta line, „Je to ono?“ Ne / Ano inside its block', () => {
    const item = priced('sure', 'maybe');
    Object.assign(item.offers[0]!, {
      from: true,
      valid_from: '2026-12-29',
      valid_to: '2027-01-04',
    });
    const { onMatch, offer, last } = sheet(item);
    expect(within(offer!).getByText('Možná akce').dataset.tone).toBe('maybe');
    expect(offer!.querySelector('.fam-sd-meta')!.textContent!.replace(/\u00a0/g, ' ')).toBe(
      'Kaufland · od 29. 12. do 4. 1. 2027',
    );
    const ask = within(offer!).getByTestId('family-shop-ask');
    expect(ask.textContent).toBe('Je to ono?NeAno');
    const yes = within(ask).getByTestId('family-shop-confirm');
    expect(yes.dataset.variant).toBe('primary');
    expect(yes.dataset.contrast).toBe('high');
    fireEvent.click(yes);
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });
    expect(within(last!).queryByTestId('family-shop-ask')).toBeNull();
    expect(within(last!).getByTestId('family-shop-reject').textContent).toBe('Není to ono');
  });

  it('both uncertain: each block asks its own question', () => {
    const { onMatch, offer, last } = sheet(priced('maybe', 'maybe'));
    expect(screen.getAllByTestId('family-shop-ask')).toHaveLength(2);
    fireEvent.click(within(last!).getByTestId('family-shop-confirm'));
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'confirm',
      text: 'Jablka červená',
      product_id: 3,
    });
    fireEvent.click(within(offer!).getByTestId('family-shop-reject'));
    expect(onMatch).toHaveBeenLastCalledWith({
      action: 'reject',
      text: 'Jablka červená',
      offer: { shop: 'kaufland', name: 'Jablka test' },
    });
  });

  it('more offers: the others below, smaller and without actions', () => {
    const item = priced('sure', 'sure');
    item.offers.push({ ...item.offers[0]!, shop: 'billa', price_h: 2990 });
    sheet(item);
    const [other] = screen.getAllByTestId('family-shop-detail-other');
    expect(other!.dataset.size).toBe('sm');
    expect(other!.textContent).toMatch(/^Akce29,90\sKčJablka test 1 kgBilla$/);
    expect(within(other!).queryByRole('button')).toBeNull();
  });
});

function overviewWith(shops: Array<[string, number, number]>): ShoppingOverview {
  return {
    list: { available: true, items: [] },
    frequent: [],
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

describe('ShopTotals row', () => {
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
    expect(best).toBe('Lidl 250,20 Kč · oceněno 4 z 5');
  });
});

describe('UsualChips', () => {
  const item = (key: string, name: string) => ({
    key,
    name,
    times: 4,
    product_ids: [1],
  });

  it('chips with the name only under „Obvyklé“; one tap adds', () => {
    const onAdd = vi.fn();
    render(<UsualChips items={[item('g:maslo', 'Máslo')]} busy={false} onAdd={onAdd} />);
    expect(screen.getByRole('heading', { name: 'Obvyklé' })).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Obvyklé' });
    const chip = within(list).getByRole('button');
    expect(chip.textContent).toBe('Máslo');
    expect(chip.getAttribute('aria-label')).toBe('Přidat na seznam: Máslo');
    fireEvent.click(chip);
    expect(onAdd).toHaveBeenCalledWith('Máslo');
  });

  it('is hidden when empty', () => {
    const { container } = render(<UsualChips items={[]} busy={false} onAdd={() => undefined} />);
    expect(container.textContent).toBe('');
  });
});
