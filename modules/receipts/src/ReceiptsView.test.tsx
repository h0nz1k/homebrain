// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, toastStore } from '@homebrain/ui';
import { afterEach, expect, it } from 'vitest';
import { setReceiptsApiFactory } from './api.js';
import { createMockReceiptsApi } from './mock.js';
import ReceiptsView from './ReceiptsView.js';

function setup(scenario?: string) {
  const api = createMockReceiptsApi(scenario, new Date(2026, 11, 30, 12, 0));
  setReceiptsApiFactory(() => api);
  render(
    <div data-theme="light">
      <ReceiptsView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  return api;
}

/** Open the add flow and choose manual entry (the receipt fields start open). */
function startManual() {
  fireEvent.click(screen.getByRole('button', { name: /Přidat účtenku/ }));
  fireEvent.click(
    within(screen.getByTestId('rc-start')).getByRole('button', { name: /Zadat ručně/ }),
  );
}

afterEach(() => {
  cleanup();
  toastStore.reset();
  setReceiptsApiFactory(null);
});

it('shows both month summaries, shop chips and a selected row detail', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  const december = screen.getByRole('heading', { name: 'Prosinec 2026' }).closest('section')!;
  expect(
    within(december)
      .getByTestId('rc-summary')
      .textContent?.replace(/\u00a0/g, ' '),
  ).toBe('6 účtenek · 5 680 Kč');
  expect(screen.getByRole('heading', { name: 'Listopad 2026' })).toBeTruthy();
  expect(screen.getAllByTestId('rc-summary')).toHaveLength(2);
  expect(screen.getByRole('heading', { name: 'Účtenky' })).toBeTruthy();
  expect(screen.getByText('Rodiče')).toBeTruthy();
  fireEvent.click(screen.getAllByTestId('rc-row')[1]!);
  await waitFor(() => expect(screen.getByTestId('rc-detail').textContent).toContain('Pivo Kozel'));
  expect(screen.getByTestId('rc-detail').textContent).toContain('159');
});

it('filters by shop and search, and shows matched lines', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: 'Lidl' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-row')).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'Lidl' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat zboží nebo obchod' }), {
    target: { value: 'pivo' },
  });
  await waitFor(() => expect(screen.getByText(/Pivo Kozel/)).toBeTruthy());
});

it('shows empty, error and no-access states', async () => {
  setup('empty');
  await waitFor(() => expect(screen.getByText('Zatím žádné účtenky')).toBeTruthy());
  cleanup();
  setup('error');
  await waitFor(() => expect(screen.getByText('Účtenky se nepodařilo načíst')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  cleanup();
  setup('noaccess');
  await waitFor(() => expect(screen.getByTestId('rc-noaccess')).toBeTruthy());
});

it('does not save a receipt before Uložit', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  startManual();
  await waitFor(() => expect(screen.getByTestId('rc-add')).toBeTruthy());
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: '12' } });
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'save')).toBe(true));
});

it('lists warranties in groups and opens the photo from the detail', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-warranty').length).toBeGreaterThan(0));
  for (const name of ['Brzy skončí', 'Platí', 'Skončily']) {
    expect(screen.getByRole('heading', { name })).toBeTruthy();
  }
  expect(screen.queryByRole('button', { name: 'Smazat' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Rychlovarná konvice/ }));
  const detail = await screen.findByTestId('rc-warranty-detail');
  fireEvent.click(within(detail).getByRole('button', { name: 'Fotka záruky 1' }));
  expect(screen.getByRole('dialog', { name: 'Fotka záruky' })).toBeTruthy();
});

async function typeKeys(input: HTMLElement, keys: string) {
  for (const ch of keys) {
    const current = (input as HTMLInputElement).value;
    fireEvent.change(input, { target: { value: current + ch } });
  }
}

it('keeps Czech decimals while typing amounts and quantities', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  startManual();
  await waitFor(() => expect(screen.getByTestId('rc-add')).toBeTruthy());
  const total = screen.getByLabelText('Celkem (Kč)');
  fireEvent.click(screen.getByRole('button', { name: /Nová položka/ }));
  await typeKeys(total, '12,50');
  expect((total as HTMLInputElement).value).toBe('12,50');
  const line = screen.getByLabelText('Cena řádku (Kč)');
  await typeKeys(line, '12,50');
  expect((line as HTMLInputElement).value).toBe('12,50');
  const qty = screen.getByLabelText('Množství');
  fireEvent.change(qty, { target: { value: '' } });
  await typeKeys(qty, '1,25');
  expect((qty as HTMLInputElement).value).toBe('1,25');
  fireEvent.change(screen.getByLabelText('Název'), { target: { value: 'Mouka' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'save')).toBe(true));
  const saved = api.calls.find((c) => c.type === 'save')!.payload as {
    total_h: number;
    items: Array<{ qty: number; total_h: number | null }>;
  };
  expect(saved.total_h).toBe(1250);
  expect(saved.items[0]!.qty).toBe(1.25);
  expect(saved.items[0]!.total_h).toBe(1250);
});

async function openEdit() {
  // the loading pane is replaced once its receipt arrives, so look the pane up again on every try
  const more = await waitFor(() =>
    within(screen.getByTestId('rc-detail')).getByRole('button', { name: 'Další akce' }),
  );
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Upravit' }));
  await screen.findByTestId('rc-add');
}

it.each([false, true])('preserves stored quantities when editing (photo: %s)', async (photo) => {
  const api = setup();
  const get = api.get;
  api.get = async (id) => {
    const detail = await get(id);
    return {
      ...detail,
      origin: 'manual',
      photos: photo ? (await get('r-albert-23')).photos : [],
      items: [
        { ...detail.items[0]!, name: 'Vrácená láhev', qty: -1 },
        { ...detail.items[0]!, name: 'Mouka', qty: 1.2345678901234567 },
        { ...detail.items[0]!, name: 'Vrácená přepravka', qty: -2 },
      ],
    };
  };
  fireEvent.click(await screen.findAllByTestId('rc-row').then((rows) => rows[0]!));
  await openEdit();
  fireEvent.click(screen.getByRole('button', { name: /Vrácená láhev/ }));
  fireEvent.change(screen.getByLabelText('Množství'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Hotovo' }));
  expect(screen.queryByLabelText('Množství')).toBeNull();
  const save = () => fireEvent.click(screen.getByRole('button', { name: /^Uložit/ }));
  save();
  expect(screen.getByRole('alert').textContent).toBe('Zadejte platné množství');
  expect(api.calls.some((call) => call.type === 'save')).toBe(false);
  // the invalid value sat in a closed row: the row opens and its field gets focus
  const returned = screen.getByLabelText('Množství');
  expect(document.activeElement).toBe(returned);
  fireEvent.change(returned, { target: { value: '-1,23456' } });
  save();
  await waitFor(() =>
    expect(api.calls.find((call) => call.type === 'save')?.payload).toMatchObject({
      items: [{ qty: -1.23456 }, { qty: 1.2345678901234567 }, { qty: -2 }],
    }),
  );
});

it('rejects an impossible date or time and invalid amounts', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  startManual();
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: '12,50' } });
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '31. 2. 2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
  expect(screen.getByRole('alert').textContent).toMatch(/datum/i);
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '28. 2. 2026' } });
  fireEvent.change(screen.getByLabelText('Čas'), { target: { value: '25:99' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
  expect(screen.getByRole('alert').textContent).toMatch(/čas/i);
  fireEvent.change(screen.getByLabelText('Čas'), { target: { value: '18:22' } });
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
  expect(screen.getByRole('alert').textContent).toMatch(/částk/i);
});

it('parses a thousands space in the price filter and never sends NaN', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByText('Filtry'));
  fireEvent.change(screen.getByLabelText('Cena od (Kč)'), { target: { value: '1 000' } });
  await waitFor(() =>
    expect(
      api.calls.some(
        (c) =>
          c.type === 'receipts' &&
          (c.payload as { price_from_h?: number }).price_from_h === 100_000,
      ),
    ).toBe(true),
  );
  fireEvent.change(screen.getByLabelText('Cena od (Kč)'), { target: { value: 'abc' } });
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  expect(screen.queryByText('Účtenky se nepodařilo načíst')).toBeNull();
  for (const call of api.calls.filter((c) => c.type === 'receipts')) {
    const query = call.payload as { price_from_h?: number; price_to_h?: number };
    expect(Number.isNaN(query.price_from_h)).toBe(false);
    expect(Number.isNaN(query.price_to_h)).toBe(false);
  }
});

it('keeps the warranty price when editing and stores the line total from a receipt', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getByText('Rychlovarná konvice')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: /Rychlovarná konvice/ }));
  const detail = await screen.findByTestId('rc-warranty-detail');
  fireEvent.click(within(detail).getByRole('button', { name: 'Upravit' }));
  await waitFor(() => expect(screen.getByTestId('rc-warranty-form')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Přidat poznámku' }));
  expect(document.activeElement).toBe(screen.getByLabelText('Poznámka'));
  fireEvent.change(screen.getByLabelText('Poznámka'), { target: { value: 'Doklad v šuplíku' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit záruku' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'saveWarranty')).toBe(true));
  const edited = api.calls.find((c) => c.type === 'saveWarranty')!.payload as { price_h?: number };
  expect(edited.price_h).toBe(249000);
  const kept = (await api.warranties()).rows.find((w) => w.id === 'w-kettle')!;
  expect(kept.price_h).toBe(249000);

  fireEvent.click(screen.getByRole('radio', { name: 'Účtenky' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByTestId('rc-row')[1]!);
  await waitFor(() => expect(screen.getByTestId('rc-detail').textContent).toContain('Pivo Kozel'));
  fireEvent.click(
    within(screen.getByTestId('rc-detail')).getByRole('button', { name: 'Hlídat záruku' }),
  );
  const picker = within(screen.getByRole('dialog', { name: 'Které zboží?' }));
  expect(picker.queryByRole('button', { name: 'Pivo Kozel' })).toBeNull();
  fireEvent.click(picker.getByRole('button', { name: 'Brambůrky paprika' }));
  const form = await screen.findByTestId('rc-warranty-form');
  expect((within(form).getByLabelText('Název') as HTMLInputElement).value).toBe(
    'Brambůrky paprika',
  );
  fireEvent.change(screen.getByLabelText('Konec záruky'), { target: { value: '1. 6. 2027' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit záruku' }));
  await waitFor(() =>
    expect(api.calls.filter((c) => c.type === 'saveWarranty').length).toBeGreaterThan(1),
  );
  const created = api.calls.filter((c) => c.type === 'saveWarranty').at(-1)!.payload as {
    price_h?: number;
    line_name?: string;
  };
  expect(created.line_name).toBe('Brambůrky paprika');
  expect(created.price_h).toBe(5000);
});

it('keeps every shop chip after a shop filter and after an empty result', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: 'Lidl' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-row')).toHaveLength(1));
  expect(screen.getByRole('button', { name: 'Albert' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Kaufland' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Albert' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(1));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat zboží nebo obchod' }), {
    target: { value: 'xyzzy-no-match' },
  });
  await waitFor(() => expect(screen.getByText('Nic nevyhovuje hledání')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Lidl' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Albert' }).getAttribute('aria-pressed')).toBe('true');
});

it('shows an inline error when loading more receipts fails', async () => {
  const api = createMockReceiptsApi('full', new Date(2026, 11, 30, 12, 0));
  const original = api.receipts.bind(api);
  let loads = 0;
  api.receipts = async (query) => {
    loads += 1;
    if (loads > 1) throw { code: 'unknown_error', message: 'boom' };
    const page = await original(query);
    return { ...page, total: page.total + 3 };
  };
  setReceiptsApiFactory(() => api);
  render(
    <div data-theme="light">
      <ReceiptsView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: 'Načíst další' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/načíst/i));
});

it('marks warranty rows with the backend state', async () => {
  setup();
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-warranty').length).toBeGreaterThan(0));
  const state = (name: string) =>
    screen.getByRole('button', { name: new RegExp(name) }).getAttribute('data-state');
  expect(state('Mixér')).toBe('ends_soon');
  expect(state('Topinkovač')).toBe('ended');
  expect(state('Rychlovarná konvice')).toBe('active');
});

it('explains why photo reading is off on add and warranty forms', async () => {
  setup('noai');
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: /Přidat účtenku/ }));
  await waitFor(() =>
    expect(screen.getByText('Čtení fotek není v Home Assistantu nastavené.')).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Zavřít' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Přidat záruku' })).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Přidat záruku' }));
  await waitFor(() =>
    expect(screen.getByText('Čtení fotek není v Home Assistantu nastavené.')).toBeTruthy(),
  );
});

it('hides edit and delete on an imported receipt', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByTestId('rc-row')[0]!);
  await waitFor(() => expect(screen.getByTestId('rc-detail')).toBeTruthy());
  const detail = screen.getByTestId('rc-detail');
  expect(within(detail).queryByRole('button', { name: 'Upravit' })).toBeNull();
  expect(within(detail).queryByRole('button', { name: 'Smazat' })).toBeNull();
  const digits = detail.querySelector('.rc-barcode-digits');
  expect(digits?.textContent).toBe('8590000000282');
  expect(within(detail).getByTestId('rc-number').textContent).toBe('č. A-10028');
  expect(detail.querySelector('.rc-ident')?.textContent).not.toContain('A-10028');
});

it('keeps Upravit/Smazat behind one more button and shows the photo button only with a photo', async () => {
  const api = setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  await waitFor(() => expect(screen.getByTestId('rc-detail').textContent).toContain('Rohlík'));
  let detail = screen.getByTestId('rc-detail');
  expect(within(detail).queryByRole('button', { name: 'Fotka účtenky' })).toBeNull();
  expect(within(detail).queryByRole('button', { name: 'Další akce' })).toBeNull();
  fireEvent.click(screen.getAllByTestId('rc-row')[1]!);
  await waitFor(() => expect(screen.getByTestId('rc-detail').textContent).toContain('Pivo Kozel'));
  detail = screen.getByTestId('rc-detail');
  expect(within(detail).queryByRole('button', { name: 'Upravit' })).toBeNull();
  fireEvent.click(within(detail).getByRole('button', { name: 'Fotka účtenky' }));
  expect(screen.getByRole('dialog', { name: 'Fotka účtenky' })).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Fotka účtenky' })).toBeNull();
  const more = within(detail).getByRole('button', { name: 'Další akce' });
  fireEvent.click(more);
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Upravit',
    'Smazat',
  ]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Smazat' }));
  expect(screen.getByRole('alertdialog', { name: 'Smazat účtenku?' })).toBeTruthy();
  expect(api.calls.some((c) => c.type === 'remove')).toBe(false);
});
