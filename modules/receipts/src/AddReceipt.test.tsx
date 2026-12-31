// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, toastStore } from '@homebrain/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { setReceiptsApiFactory, type ReceiptItem, type ReceiptSave } from './api.js';
import { createMockReceiptsApi, type MockReceiptsApi } from './mock.js';
import ReceiptsView from './ReceiptsView.js';

vi.mock('@homebrain/catalogue-media', () => ({
  preparePhoto: async () => 'data:image/png;base64,iVBORw0KGgo=',
}));

afterEach(() => {
  cleanup();
  toastStore.reset();
  setReceiptsApiFactory(null);
});

const NOW = new Date(2026, 11, 30, 12, 0);

function mount(api: MockReceiptsApi) {
  setReceiptsApiFactory(() => api);
  render(
    <div data-theme="light">
      <ReceiptsView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
}

const item = (
  name: string,
  qty: number,
  unit_price_h: number | null,
  total_h: number | null,
  discount_h: number | null = null,
): ReceiptItem => ({
  position: 0,
  product_id: null,
  name,
  code: null,
  qty,
  unit: 'ks',
  unit_price_h,
  total_h,
  discount_h,
  paid_h: null,
  returned: qty < 0,
});

/** Edit the manual Lidl receipt with these items and this total. */
async function editWith(items: ReceiptItem[], total_h: number) {
  const api = createMockReceiptsApi('full', NOW);
  const get = api.get.bind(api);
  api.get = async (id) => ({ ...(await get(id)), origin: 'manual', items, total_h });
  mount(api);
  const slow = { timeout: 10_000 };
  fireEvent.click((await screen.findAllByTestId('rc-row', {}, slow))[1]!);
  await waitFor(
    () => expect(screen.getByTestId('rc-detail').textContent).toContain(items[0]!.name),
    slow,
  );
  const detail = screen.getByTestId('rc-detail');
  const more = within(detail).queryByRole('button', { name: 'Další akce' });
  if (more) fireEvent.click(more);
  fireEvent.click(screen.getByRole(more ? 'menuitem' : 'button', { name: 'Upravit' }));
  await screen.findByTestId('rc-add', {}, slow);
  return api;
}

const check = () =>
  (document.querySelector('.rc-check')?.textContent ?? '').replace(/\u00a0/g, ' ');
const saved = (api: MockReceiptsApi) =>
  api.calls.filter((c) => c.type === 'save').at(-1)?.payload as ReceiptSave | undefined;

it('recalculates the sum live and applies an offered line price only on a tap', async () => {
  const api = await editWith(
    [item('Jogurt bílý', 6, 1490, 9840), item('Sůl jedlá', 1, 990, 990)],
    9930,
  );
  expect(check()).toContain('Součet položek je o 9 Kč vyšší');
  expect(check()).toContain('108,30 místo 99,30 Kč');
  const row = screen.getByRole('button', { name: /Jogurt bílý/ });
  expect(row.getAttribute('data-flag')).not.toBeNull();
  expect(screen.getByRole('button', { name: /Sůl jedlá/ }).getAttribute('data-flag')).toBeNull();
  expect(screen.getByRole('button', { name: 'Uložit i s rozdílem' })).toBeTruthy();
  fireEvent.click(row);
  expect(document.activeElement).toBe(screen.getByLabelText('Název'));
  expect(
    screen.getByText(/Zadáno 98,40, ale 6 × 14,90 je/).textContent?.replace(/\u00a0/g, ' '),
  ).toBe('Zadáno 98,40, ale 6 × 14,90 je 89,40');
  // the offer does not change anything by itself
  expect((screen.getByLabelText('Cena řádku (Kč)') as HTMLInputElement).value).toBe('98,40');
  fireEvent.click(screen.getByRole('button', { name: 'Použít 89,40' }));
  expect(check()).toContain('Součet položek sedí');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Jogurt bílý/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await waitFor(() => expect(saved(api)).toBeTruthy());
  expect(saved(api)!.items).toEqual([
    {
      name: 'Jogurt bílý',
      qty: 6,
      unit: 'ks',
      code: null,
      unit_price_h: 1490,
      total_h: 8940,
      discount_h: null,
    },
    {
      name: 'Sůl jedlá',
      qty: 1,
      unit: 'ks',
      code: null,
      unit_price_h: 990,
      total_h: 990,
      discount_h: null,
    },
  ]);
});

it('keeps the typed line price when the offer is declined', async () => {
  const api = await editWith([item('Jogurt bílý', 6, 1490, 9840)], 8940);
  fireEvent.click(screen.getByRole('button', { name: /Jogurt bílý/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Nechat 98,40' }));
  expect(check()).toContain('o 9 Kč vyšší');
  fireEvent.click(screen.getByRole('button', { name: 'Uložit i s rozdílem' }));
  await waitFor(() => expect(saved(api)).toBeTruthy());
  expect(saved(api)!.items![0]!.total_h).toBe(9840);
});

it('reports a lower sum and counts discounts and returned bottles', async () => {
  await editWith(
    [item('Kuřecí prsa', 0.8, 17900, 14320, 2000), item('Vratná láhev', -2, 300, -600)],
    12000,
  );
  expect(check()).toContain('Součet položek je o 2,80 Kč nižší');
  expect(check()).toContain('117,20 místo 120,00 Kč');
  expect(screen.getByText('sleva 20 Kč')).toBeTruthy();
});

it('never claims a match with a missing price', async () => {
  await editWith([item('Pivo', 1, 2000, 2000), item('Chléb', 1, null, null)], 2000);
  expect(check()).toContain('Součet nejde ověřit');
  expect(check()).toContain('U 1 položky chybí cena');
  expect(check()).not.toContain('sedí');
  expect(screen.getByRole('button', { name: /Chléb/ }).textContent).toContain('bez ceny');
});

it('never rewrites the line price when quantity or unit price change, and saves the unit price', async () => {
  const api = await editWith([item('Máslo', 2, 4590, 9180)], 9180);
  expect(check()).toContain('sedí');
  fireEvent.click(screen.getByRole('button', { name: /Máslo/ }));
  fireEvent.change(screen.getByLabelText('Množství'), { target: { value: '3' } });
  expect((screen.getByLabelText('Cena řádku (Kč)') as HTMLInputElement).value).toBe('91,80');
  expect(screen.getByRole('button', { name: 'Použít 137,70' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Cena za kus'), { target: { value: '30,60' } });
  expect(screen.queryByRole('button', { name: /^Použít/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Hotovo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await waitFor(() => expect(saved(api)).toBeTruthy());
  expect(saved(api)!.items![0]).toMatchObject({ qty: 3, unit_price_h: 3060, total_h: 9180 });
});

it('opens the closed summary and focuses an invalid total', async () => {
  const api = createMockReceiptsApi('full', NOW);
  mount(api);
  fireEvent.click(await screen.findByRole('button', { name: /Přidat účtenku/ }));
  fireEvent.click(screen.getByRole('button', { name: /Zadat ručně/ }));
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: '12,5x' } });
  fireEvent.click(screen.getByRole('button', { name: 'Hotovo' }));
  expect(screen.queryByLabelText('Celkem (Kč)')).toBeNull();
  expect(document.activeElement?.classList.contains('rc-sum')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /^Uložit/ }));
  expect(screen.getByRole('alert').textContent).toBe('Zadejte platnou částku');
  expect(document.activeElement).toBe(screen.getByLabelText('Celkem (Kč)'));
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
});

function pickPhoto(testId: 'rc-camera-input' | 'rc-gallery-input') {
  const input = document.querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
  const file = new File(['x'], 'uctenka.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
}

it('reads a photo into a proposal with reader warnings and the duplicate notice', async () => {
  const api = createMockReceiptsApi('readwarn', NOW);
  mount(api);
  fireEvent.click(await screen.findByRole('button', { name: /Přidat účtenku/ }));
  pickPhoto('rc-camera-input');
  await screen.findByText('Podobná účtenka už v přehledu je. Uložit můžete i tak.');
  expect(screen.getByRole('heading', { name: 'Zkontroluj účtenku' })).toBeTruthy();
  expect(screen.getByText('Některou položku se nepodařilo přečíst.')).toBeTruthy();
  // the reader's sum warning never contradicts the live check below
  expect(screen.queryByText('Součet položek nesedí s celkovou částkou.')).toBeNull();
  expect(screen.getByTestId('rc-photo')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Odebrat fotku 1' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /Mouka hladká|Prací gel/ })).toHaveLength(2);
  expect(check()).toContain('Součet položek sedí');
  // one client_request_id for every attempt of this form
  const save = api.save.bind(api);
  let failed = false;
  api.save = async (payload) => {
    if (!failed) {
      failed = true;
      api.calls.push({ type: 'save', payload });
      throw { code: 'unknown_error', message: 'boom' };
    }
    return save(payload);
  };
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await screen.findByText('Nepodařilo se uložit – zkusit znovu');
  fireEvent.click(screen.getByRole('button', { name: 'Uložit účtenku' }));
  await waitFor(() => expect(api.calls.filter((c) => c.type === 'save')).toHaveLength(2));
  const [first, second] = api.calls.filter((c) => c.type === 'save') as Array<{
    payload: ReceiptSave;
  }>;
  expect(first!.payload.client_request_id).toBe(second!.payload.client_request_id);
  expect(second!.payload.photo_ids).toHaveLength(1);
});

it('falls back to manual entry when reading times out or is off', async () => {
  mount(createMockReceiptsApi('readfail', NOW));
  fireEvent.click(await screen.findByRole('button', { name: /Přidat účtenku/ }));
  pickPhoto('rc-gallery-input');
  await screen.findByText('Čtení trvalo příliš dlouho – vyplňte účtenku ručně');
  expect(screen.getByLabelText('Celkem (Kč)')).toBeTruthy();
  expect(screen.getByTestId('rc-photo')).toBeTruthy();
  cleanup();
  const api = createMockReceiptsApi('noai', NOW);
  mount(api);
  fireEvent.click(await screen.findByRole('button', { name: /Přidat účtenku/ }));
  await screen.findByText('Čtení fotek není v Home Assistantu nastavené.');
  pickPhoto('rc-camera-input');
  await screen.findByTestId('rc-photo');
  expect(screen.getByText('Čtení fotek není v Home Assistantu nastavené.')).toBeTruthy();
  expect(screen.getByLabelText('Celkem (Kč)')).toBeTruthy();
  expect(api.calls.some((c) => c.type === 'read')).toBe(false);
});

it('shows a manual receipt in one column without a photo area', async () => {
  mount(createMockReceiptsApi('full', NOW));
  fireEvent.click(await screen.findByRole('button', { name: /Přidat účtenku/ }));
  fireEvent.click(screen.getByRole('button', { name: /Zadat ručně/ }));
  expect(screen.queryByTestId('rc-photo')).toBeNull();
  expect(document.querySelector('.rc-review')?.hasAttribute('data-photo')).toBe(false);
  for (const label of ['Obchod', 'Prodejna', 'Datum', 'Čas', 'Celkem (Kč)']) {
    expect(screen.getByLabelText(label)).toBeTruthy();
  }
  fireEvent.click(screen.getByRole('button', { name: /Číslo a čárový kód/ }));
  for (const label of ['Číslo účtenky', 'Čárový kód', 'Typ kódu']) {
    expect(screen.getByLabelText(label)).toBeTruthy();
  }
  expect(check()).toContain('Doplňte celkovou částku');
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: '10' } });
  expect(check()).toContain('Součet nejde ověřit');
  expect(check()).toContain('Bez položek');
});
