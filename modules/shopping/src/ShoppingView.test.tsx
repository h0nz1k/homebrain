// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, toastStore } from '@homebrain/ui';
import { afterEach, expect, it } from 'vitest';
import { setShoppingApiFactory } from './api.js';
import { createMockShoppingApi } from './mock.js';
import ShoppingView from './ShoppingView.js';
import { MarksDetails } from './MarksButton.js';

function setup(scenario?: string) {
  const api = createMockShoppingApi(scenario);
  setShoppingApiFactory(() => api);
  render(
    <div data-theme="light">
      <ShoppingView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  return api;
}

const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const label = (el: Element) => (el.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ');
const rows = () => screen.queryAllByTestId('sp-row');
const row = (name: string) =>
  rows().find((r) => r.textContent?.replace(/\u00a0/g, ' ').includes(name))!;
const chip = (name: RegExp) =>
  within(screen.getByRole('group', { name: 'Výběr' })).getByRole('button', { name });

afterEach(() => {
  cleanup();
  toastStore.reset();
  setShoppingApiFactory(null);
  localStorage.removeItem('homebrain.shopping.listSort');
});

it('opens on „Pro vás“ with both groups, counts and the legend', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(chip(/^Pro vás/).getAttribute('aria-pressed')).toBe('true');
  expect(text(chip(/^Pro vás/))).toMatch(/\d/);
  expect(text(chip(/^Co kupujete/))).toContain('6');
  expect(screen.getByRole('heading', { name: 'Co kupujete' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Bez lepku nebo bez laktózy' })).toBeTruthy();
  expect(text(document.querySelector('.sp-legend'))).toBe(
    'bez lepku / bez laktózy píše leták nebo název. obsahuje sóju. Sóju ukazujeme jen když ji obchod uvede. Bez symbolu nevíme, rozhoduje obal.',
  );
  // The usual row: saving, and „s kartou“ with the price without the card at the price.
  const bread = row('Toustový chléb celozrnný');
  // Both parts whole; the „·“ comes from CSS and vanishes where the line breaks.
  const usual = Array.from(bread.querySelectorAll('.sp-row-usual .sp-dots > span'));
  // Screen readers hear „ušetříš …, obvykle …“ (a hidden comma instead of the dot).
  expect(usual.map((el) => el.textContent?.replace(/\u00a0/g, ' '))).toEqual([
    'ušetříš 10 Kč s kartou',
    ', obvykle 39,90 Kč',
  ]);
  const coffee = row('Mletá káva').querySelector('.sp-row-when');
  expect(coffee?.textContent).toMatch(/^od \d+\.\u00a0\d+\.(\u00a0\d{4})?, konec\u00a0neuveden$/);
  const price = bread.querySelector('.sp-row-price')!;
  expect(price.querySelector('.sp-row-card')?.textContent).toBe('s kartou');
  expect(price.querySelector('.sp-row-nocard')?.textContent?.replace(/\u00a0/g, ' ')).toBe(
    'bez karty 34,90 Kč',
  );
  // One place for a missing leaflet, without a reason.
  expect(text(document.querySelector('.sp-leaflets summary'))).toBe(
    'Letáky: 3 ze 4 platné · Lidl neplatný',
  );
  expect(screen.getAllByText(/Lidl neplatný/)).toHaveLength(1);
  expect(screen.queryByText(/nenačetl|nenačten/)).toBeNull();
});

it('names diet symbols and never shows one for unlabelled products', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  const dessert = row('Čokoládový dezert bez laktózy a lepku');
  const names = within(dessert)
    .getAllByRole('img')
    .map((el) => el.getAttribute('aria-label'));
  expect(names).toEqual(['bez lepku', 'bez laktózy']);
  expect(within(row('Mléko bez laktózy 1,5 %')).getAllByRole('img')).toHaveLength(1);
  fireEvent.click(chip(/^Vše/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'MLÉ' },
  });
  await waitFor(() => expect(row('K-Free mléčný nápoj')).toBeTruthy());
  expect(within(row('Mléko se sníženým obsahem laktózy')).queryAllByRole('img')).toHaveLength(0);
  const kfree = row('K-Free mléčný nápoj');
  expect(within(kfree).getByRole('img', { name: 'možná bez lepku, ověř na obalu' })).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'fusilli' },
  });
  await waitFor(() => expect(row('Těstoviny fusilli')).toBeTruthy());
  const mixed = row('Těstoviny fusilli');
  expect(
    within(mixed).getByRole('img', { name: 'možná jen některé druhy, ověř na obalu' }),
  ).toBeTruthy();
});

it('shows soy only from stated allergens and filters Bez sóji', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Vše/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'tofu' },
  });
  await waitFor(() => expect(row('Tofu natural')).toBeTruthy());
  expect(within(row('Tofu natural')).getByRole('img', { name: 'obsahuje sóju' })).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'omáčka' },
  });
  await waitFor(() => expect(row('Zeleninová omáčka')).toBeTruthy());
  expect(
    within(row('Zeleninová omáčka')).getByRole('img', { name: 'může obsahovat sóju' }),
  ).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: '' },
  });
  fireEvent.click(chip(/^Bez sóji/));
  expect(
    await screen.findByText(
      'Jen zboží, u kterého obchod uvádí alergeny a sója mezi nimi není. U letáků složení neznáme.',
    ),
  ).toBeTruthy();
  await waitFor(() => expect(row('Rýže jasmínová')).toBeTruthy());
  expect(row('Tofu natural')).toBeUndefined();
  fireEvent.click(chip(/^Vše/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'světlý' },
  });
  const bread = await waitFor(() => {
    const found = rows().find((r) =>
      r.textContent?.replace(/\u00a0/g, ' ').includes('Chléb bez lepku světlý'),
    );
    expect(found).toBeTruthy();
    return found!;
  });
  expect(within(bread).queryByRole('img', { name: 'bez lepku' })).toBeNull();
});

it('opens the offer detail with the composition from the icon group', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Vše/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'tofu' },
  });
  await waitFor(() => expect(row('Tofu natural')).toBeTruthy());
  // #303: the icons belong to the one detail button of the row; there is no second sheet.
  fireEvent.click(within(row('Tofu natural')).getByRole('img', { name: 'obsahuje sóju' }));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  expect(screen.queryByTestId('sp-marks-sheet')).toBeNull();
  expect(sheet.textContent).toContain('obsahuje sóju');
  expect(sheet.textContent).not.toContain('Obsahuje: sója');
  expect(sheet.querySelector('.sp-marks-lines li .hb-soy-icon')).toBeTruthy();
  expect(sheet.querySelector('.sp-marks-note')?.textContent).toBe(
    'Podle údajů obchodu. Rozhoduje obal.',
  );
});

it('composition details say each fact once and keep allergens no symbol names', () => {
  const { container } = render(
    <MarksDetails
      marks={['lactose_free', 'soy']}
      allergens={{ contains: ['soy', 'milk'], may: ['soy', 'nuts'] }}
    />,
  );
  const lines = Array.from(container.querySelectorAll('.sp-marks-lines li'));
  expect(lines.map((li) => li.textContent)).toEqual(['bez laktózy', 'obsahuje sóju']);
  lines.forEach((li) => expect(li.querySelector('[aria-hidden=true] svg')).toBeTruthy());
  expect(container.textContent).toContain('Obsahuje: mléko');
  expect(container.textContent).not.toContain('Obsahuje: sója');
  expect(container.textContent).toContain('Může obsahovat: sója, skořápkové plody');
});

it('says „zdroj Kupi“ only on rows from the Kupi search', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Vše/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'sušenky' },
  });
  await waitFor(() => expect(row('Sušenky bez cukru')).toBeTruthy());
  const meta = row('Sušenky bez cukru').querySelector('.sp-row-meta');
  expect(meta?.querySelector('.sp-row-source')?.textContent).toBe('zdroj Kupi');
  expect(rows().filter((r) => r.textContent?.includes('zdroj Kupi'))).toHaveLength(1);
});

it('filters by view, shop and accent-insensitive search, and loads more', async () => {
  const api = setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Bez laktózy/));
  await waitFor(() =>
    expect(rows().every((r) => within(r).queryByRole('img', { name: 'bez laktózy' }))).toBe(true),
  );
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Obchody' })).getByRole('button', { name: /^Penny/ }),
  );
  await waitFor(() =>
    expect(rows().map((r) => text(r.querySelector('.sp-row-name')))).toEqual([
      'Eidam 30 % plátky bez laktózy',
    ]),
  );
  expect(api.calls.filter((c) => c.type === 'offers').at(-1)?.payload).toMatchObject({
    view: 'lactose_free',
    shops: ['penny'],
  });

  fireEvent.click(chip(/^Vše/));
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Obchody' })).getByRole('button', { name: /^Penny/ }),
  );
  await waitFor(() => expect(rows()).toHaveLength(20));
  fireEvent.click(screen.getByRole('button', { name: 'Načíst dalších 20' }));
  await waitFor(() => expect(rows()).toHaveLength(40));

  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'CUKR KRYSTAL' },
  });
  await waitFor(() =>
    expect(rows().every((r) => r.textContent?.includes('Cukr krystal'))).toBe(true),
  );
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'zzz' },
  });
  expect(await screen.findByText('Pro „zzz“ tu nic není')).toBeTruthy();
});

it('offers „Hledat ve všech akcích“ when a view has no result', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: 'rohlik' },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Hledat ve všech akcích' }));
  await waitFor(() => expect(row('Rohlík')).toBeTruthy());
  expect(chip(/^Vše/).getAttribute('aria-pressed')).toBe('true');
});

it('adds to the list, undoes it and marks rows already on the list', async () => {
  const api = setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(text(row('Banány'))).toContain('už na seznamu');
  expect(within(row('Banány')).queryByRole('button', { name: /Na seznam/ })).toBeNull();
  fireEvent.click(within(row('Vejce M')).getByRole('button', { name: 'Na seznam: Vejce M' }));
  await waitFor(() => expect(text(row('Vejce M'))).toContain('už na seznamu'));
  const panel = screen.getByTestId('sp-panel');
  expect(within(panel).getByRole('button', { name: 'Vejce M', hidden: true })).toBeTruthy();
  expect(label(screen.getByTestId('sp-bar'))).toBe('Nákupní seznam, 6 položek');
  const toastEl = await screen.findByTestId('hb-toast');
  expect(text(toastEl)).toContain('Přidáno na seznam: Vejce M');
  fireEvent.click(within(toastEl).getByRole('button', { name: 'Vrátit' }));
  await waitFor(() =>
    expect(within(panel).queryByRole('button', { name: 'Vejce M', hidden: true })).toBeNull(),
  );
  expect(api.calls.filter((c) => c.type === 'add' || c.type === 'undo')).toEqual([
    { type: 'add', payload: 'Vejce M' },
    { type: 'undo', payload: 'm10' },
  ]);
  expect(within(row('Vejce M')).getByRole('button', { name: 'Na seznam: Vejce M' })).toBeTruthy();
});

it('keeps the label in the item text, marks the row and undoes it', async () => {
  const api = setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Bez lepku/));
  const name = 'Kukuřičné chlebíčky';
  await waitFor(() => expect(row(name)).toBeTruthy());
  fireEvent.click(within(row(name)).getByRole('button', { name: `Na seznam: ${name}` }));
  await waitFor(() => expect(text(row(name))).toContain('už na seznamu'));
  const panel = screen.getByTestId('sp-panel');
  const item = within(panel).getByRole('button', {
    name: 'Kukuřičné chlebíčky (bez lepku)',
    hidden: true,
  });
  const symbols = within(item.closest('li')!).getAllByRole('img', { hidden: true });
  expect(symbols.map((el) => el.getAttribute('aria-label'))).toEqual(['bez lepku']);
  const toastEl = await screen.findByTestId('hb-toast');
  expect(text(toastEl)).toContain('Přidáno na seznam: Kukuřičné chlebíčky (bez lepku)');
  fireEvent.click(within(toastEl).getByRole('button', { name: 'Vrátit' }));
  await waitFor(() => expect(within(panel).queryByText(/Kukuřičné chlebíčky/)).toBeNull());
  expect(api.calls.filter((c) => c.type === 'undo')).toHaveLength(1);
  expect(within(row(name)).getByRole('button', { name: `Na seznam: ${name}` })).toBeTruthy();
});

it('usual chips sit under the list, add with undo and hide what is already open', async () => {
  const api = setup();
  const panel = await screen.findByTestId('sp-panel');
  await waitFor(() =>
    expect(within(panel).getByRole('heading', { name: 'Obvyklé', hidden: true })).toBeTruthy(),
  );
  expect(
    within(panel).queryByRole('button', { name: 'Přidat na seznam: Mléko', hidden: true }),
  ).toBeNull();
  expect(
    within(panel).queryByRole('button', { name: 'Přidat na seznam: Banány', hidden: true }),
  ).toBeNull();
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Přidat na seznam: Máslo', hidden: true }),
  );
  await waitFor(() =>
    expect(
      within(panel).getByRole('checkbox', { name: 'Koupeno: Máslo', hidden: true }),
    ).toBeTruthy(),
  );
  const toastEl = await screen.findByTestId('hb-toast');
  expect(text(toastEl)).toContain('Přidáno na seznam: Máslo');
  fireEvent.click(within(toastEl).getByRole('button', { name: 'Vrátit' }));
  await waitFor(() =>
    expect(
      within(panel).getByRole('button', { name: 'Přidat na seznam: Máslo', hidden: true }),
    ).toBeTruthy(),
  );
  expect(api.calls.filter((c) => c.type === 'add' || c.type === 'undo').at(-1)).toEqual({
    type: 'undo',
    payload: 'm10',
  });
});

it('shows list diet symbols from the item text and opens the list sheet', async () => {
  setup();
  const panel = await screen.findByTestId('sp-panel');
  await waitFor(() =>
    expect(
      within(panel).getByRole('button', { name: 'Chléb bez lepku', hidden: true }),
    ).toBeTruthy(),
  );
  const symbols = within(panel).getAllByRole('img', { hidden: true });
  expect(symbols.map((el) => el.getAttribute('aria-label'))).toContain('bez lepku');
  fireEvent.click(screen.getByTestId('sp-bar'));
  const sheet = await screen.findByRole('dialog', { name: 'Nákupní seznam' });
  expect(
    within(sheet).getByRole('button', { name: 'Dárek pro babičku', hidden: true }),
  ).toBeTruthy();
});

it('adds, ticks, edits and deletes a list item', async () => {
  setup();
  const panel = await screen.findByTestId('sp-panel');
  const input = within(panel).getByRole('textbox', { name: 'Přidat položku', hidden: true });
  fireEvent.change(input, { target: { value: 'Čaj' } });
  fireEvent.submit(input.closest('form')!);
  await waitFor(() =>
    expect(within(panel).getByRole('button', { name: 'Čaj', hidden: true })).toBeTruthy(),
  );
  fireEvent.click(within(panel).getByRole('checkbox', { name: 'Koupeno: Čaj', hidden: true }));
  await waitFor(() => expect(within(panel).getByText(/Koupeno/)).toBeTruthy());
  fireEvent.click(within(panel).getByRole('button', { name: 'Mléko', hidden: true }));
  const edit = within(panel).getByRole('textbox', { name: 'Upravit položku', hidden: true });
  fireEvent.change(edit, { target: { value: 'Mléko 1 l' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Uložit', hidden: true }));
  await waitFor(() =>
    expect(within(panel).getByRole('button', { name: 'Mléko 1 l', hidden: true })).toBeTruthy(),
  );
  fireEvent.click(within(panel).getByRole('button', { name: 'Smazat Banány', hidden: true }));
  expect(await within(panel).findByText(/Smazáno/)).toBeTruthy();
  fireEvent.click(within(panel).getByRole('button', { name: 'Vrátit', hidden: true }));
  await waitFor(() =>
    expect(within(panel).getByRole('button', { name: 'Banány', hidden: true })).toBeTruthy(),
  );
});

it('says when the list is unavailable and hides the add buttons', async () => {
  setup('nolist');
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(screen.getAllByText(/Nákupní seznam teď není dostupný/).length).toBeGreaterThan(0);
  expect(screen.queryAllByRole('button', { name: /^Na seznam/ })).toHaveLength(0);
  expect(label(screen.getByTestId('sp-bar'))).toBe('Nákupní seznam, nedostupný');
});

it('reports a failed add without marking the row', async () => {
  setup('listfail');
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(within(row('Vejce M')).getByRole('button', { name: 'Na seznam: Vejce M' }));
  expect(text(await screen.findByTestId('hb-toast'))).toContain('Nákupní seznam je nedostupný');
  expect(text(row('Vejce M'))).not.toContain('už na seznamu');
});

it('without receipts „Pro vás“ has no empty section; „Co kupujete“ explains', async () => {
  setup('start');
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(screen.queryByRole('heading', { name: 'Co kupujete' })).toBeNull();
  expect(screen.queryByText(/po importu účtenek/)).toBeNull();
  fireEvent.click(chip(/^Co kupujete/));
  expect(await screen.findByText(/Naplní se po importu účtenek/)).toBeTruthy();
  expect(
    screen.getByText('Seznam je prázdný. Přidej něco z akcí.', { selector: '.sp-panel *' }),
  ).toBeTruthy();
});

it('shows loading, then error with a working retry', async () => {
  setup('error');
  const alert = await screen.findByRole('alert');
  expect(text(alert)).toContain('Akce se nepodařilo načíst');
  fireEvent.click(within(alert).getByRole('button', { name: 'Zkusit znovu' }));
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  cleanup();
  setup('loading');
  expect(await screen.findByText('Načítám akce…')).toBeTruthy();
});

it('a failed view loads again after switching away and back', async () => {
  setup('error');
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(chip(/^Vše/));
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(chip(/^Pro vás/));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Co kupujete' })).toBeTruthy());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(rows().length).toBeGreaterThan(0);
});

it('stale leaflets: no offers, one warning line, no invented reason', async () => {
  setup('stale');
  expect(await screen.findByText('Teď tu nejsou žádné platné akce')).toBeTruthy();
  expect(text(document.querySelector('.sp-leaflets summary'))).toContain('Letáky: 0 ze 4 platné');
});

it('child without access to offers gets an explanation', async () => {
  setup('noaccess');
  expect(await screen.findByText('Akce z letáků vidí jen dospělí')).toBeTruthy();
  expect(screen.queryByTestId('sp-bar')).toBeNull();
});

it('keeps legend icon+label pairs together and uses a crossed soy chip', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  const pairs = Array.from(document.querySelectorAll('.sp-legend-pair')).map((el) =>
    (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
  );
  expect(pairs).toEqual(['bez lepku', 'bez laktózy', 'obsahuje sóju']);
  const soyChip = chip(/^Bez sóji/);
  expect(soyChip.querySelector('.hb-soy-icon[data-crossed]')).toBeTruthy();
  expect(soyChip.querySelector('.hb-diet-icon')).toBeTruthy();
});

it('does not start editing when the marks sheet is closed or the icon is activated', async () => {
  setup();
  const panel = await screen.findByTestId('sp-panel');
  await waitFor(() =>
    expect(
      within(panel).getByRole('button', { name: 'Chléb bez lepku', hidden: true }),
    ).toBeTruthy(),
  );
  const marks = within(panel).getByRole('button', {
    name: 'Chléb bez lepku: bez lepku',
    hidden: true,
  });
  fireEvent.keyDown(marks, { key: 'Enter' });
  expect(
    within(panel).queryByRole('textbox', { name: 'Upravit položku', hidden: true }),
  ).toBeNull();
  fireEvent.click(marks);
  const sheet = await screen.findByTestId('sp-marks-sheet');
  fireEvent.click(within(sheet).getByRole('button', { name: 'Zavřít', hidden: true }));
  await waitFor(() => expect(screen.queryByTestId('sp-marks-sheet')).toBeNull());
  expect(
    within(panel).queryByRole('textbox', { name: 'Upravit položku', hidden: true }),
  ).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Chléb bez lepku', hidden: true }));
  expect(
    within(panel).getByRole('textbox', { name: 'Upravit položku', hidden: true }),
  ).toBeTruthy();
  expect(
    within(panel).queryByRole('button', { name: 'Smazat Chléb bez lepku', hidden: true }),
  ).toBeNull();
});

it('restores a deleted item to its manual place and keeps a completed item done', async () => {
  const api = setup();
  const panel = await screen.findByTestId('sp-panel');
  await waitFor(() =>
    expect(within(panel).getByRole('button', { name: 'Banány', hidden: true })).toBeTruthy(),
  );
  fireEvent.click(within(panel).getByRole('button', { name: 'A–Z', hidden: true }));
  fireEvent.click(within(panel).getByRole('button', { name: 'Smazat Banány', hidden: true }));
  expect(await within(panel).findByText(/Smazáno/)).toBeTruthy();
  fireEvent.click(within(panel).getByRole('button', { name: 'Vrátit', hidden: true }));
  await waitFor(() =>
    expect(api.calls.filter((c) => c.type === 'move').at(-1)?.payload).toEqual({
      uid: 'm10',
      previousUid: 'm2',
    }),
  );
  fireEvent.click(within(panel).getByRole('button', { name: 'Ručně', hidden: true }));
  await waitFor(() => {
    const names = within(panel)
      .getAllByRole('button', { hidden: true })
      .map((el) => el.getAttribute('aria-label'))
      .filter((name) =>
        ['Mléko', 'Chléb bez lepku', 'Banány', 'Prací gel', 'Dárek pro babičku'].includes(
          name ?? '',
        ),
      );
    expect(names).toEqual(['Mléko', 'Chléb bez lepku', 'Banány', 'Prací gel', 'Dárek pro babičku']);
  });

  fireEvent.click(within(panel).getByText(/Koupeno/));
  fireEvent.click(within(panel).getByRole('button', { name: 'Smazat Máslo', hidden: true }));
  fireEvent.click(await within(panel).findByRole('button', { name: 'Vrátit', hidden: true }));
  await waitFor(() =>
    expect(
      api.calls.some((c) => c.type === 'update' && (c.payload as { done?: boolean }).done),
    ).toBe(true),
  );
  fireEvent.click(within(panel).getByText(/Koupeno/));
  expect(within(panel).getByRole('checkbox', { name: 'Vrátit Máslo', hidden: true })).toBeTruthy();
});

it('reorders by the handle buttons and by drag, and closes the nudge menu', async () => {
  const api = setup();
  const panel = await screen.findByTestId('sp-panel');
  await waitFor(() =>
    expect(
      within(panel).getByRole('button', { name: 'Posunout Mléko', hidden: true }),
    ).toBeTruthy(),
  );
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  const handle = within(panel).getByRole('button', { name: 'Posunout Mléko', hidden: true });
  fireEvent.pointerDown(handle, { pointerId: 1, clientY: 12 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 12 });
  expect(within(panel).getByRole('button', { name: 'Posunout dolů', hidden: true })).toBeTruthy();
  fireEvent.pointerDown(handle, { pointerId: 1, clientY: 12 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 12 });
  expect(within(panel).queryByRole('button', { name: 'Posunout dolů', hidden: true })).toBeNull();

  // Keyboard / screen reader activation has no pointer: click with detail 0 toggles the menu.
  fireEvent.click(handle, { detail: 0 });
  expect(within(panel).getByRole('button', { name: 'Posunout nahoru', hidden: true })).toBeTruthy();
  fireEvent.click(handle, { detail: 0 });
  expect(within(panel).queryByRole('button', { name: 'Posunout nahoru', hidden: true })).toBeNull();
  // A tap's own click (detail 1) after pointerup must not toggle it a second time.
  fireEvent.pointerDown(handle, { pointerId: 1, clientY: 12 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 12 });
  fireEvent.click(handle, { detail: 1 });
  fireEvent.click(within(panel).getByRole('button', { name: 'Posunout dolů', hidden: true }));
  await waitFor(() =>
    expect(api.calls.filter((c) => c.type === 'move').at(-1)?.payload).toEqual({
      uid: 'm1',
      previousUid: 'm2',
    }),
  );

  fireEvent.click(within(panel).getByRole('button', { name: 'A–Z', hidden: true }));
  expect(within(panel).queryByRole('button', { name: 'Posunout dolů', hidden: true })).toBeNull();
  expect(within(panel).queryByRole('button', { name: 'Posunout Mléko', hidden: true })).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Ručně', hidden: true }));

  const items = Array.from(panel.querySelectorAll<HTMLElement>('[data-list-uid]'));
  items.forEach((row, index) => {
    row.getBoundingClientRect = () =>
      ({
        top: index * 50,
        bottom: index * 50 + 44,
        left: 0,
        right: 200,
        width: 200,
        height: 44,
        x: 0,
        y: index * 50,
        toJSON() {
          return {};
        },
      }) as DOMRect;
  });
  const milk = within(panel).getByRole('button', { name: 'Posunout Mléko', hidden: true });
  const moves = () => api.calls.filter((c) => c.type === 'move').length;
  const before = moves();
  // A gesture taken over by the system puts the row back and saves nothing.
  fireEvent.pointerDown(milk, { pointerId: 1, clientY: 80 });
  fireEvent.pointerMove(milk, { pointerId: 1, clientY: 30 });
  expect(milk.closest('li')!.hasAttribute('data-held')).toBe(true);
  fireEvent.pointerCancel(milk, { pointerId: 1 });
  expect(milk.closest('li')!.hasAttribute('data-held')).toBe(false);
  fireEvent.pointerUp(milk, { pointerId: 1, clientY: 30 });
  expect(moves()).toBe(before);
  fireEvent.pointerDown(milk, { pointerId: 1, clientY: 80 });
  fireEvent.pointerUp(milk, { pointerId: 1, clientY: 10 });
  await waitFor(() => expect(api.calls.filter((c) => c.type === 'move').length).toBeGreaterThan(1));
});
