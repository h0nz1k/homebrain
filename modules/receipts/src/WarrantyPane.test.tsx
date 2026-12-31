// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, toastStore } from '@homebrain/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setReceiptsApiFactory, type WarrantyRow } from './api.js';
import { createMockReceiptsApi, type MockReceiptsApi } from './mock.js';
import ReceiptsView from './ReceiptsView.js';

const NOW = new Date('2026-12-31T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  toastStore.reset();
  setReceiptsApiFactory(null);
  vi.useRealTimers();
});

const sp = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ');

async function openWarranties(api: MockReceiptsApi = createMockReceiptsApi('full', NOW)) {
  setReceiptsApiFactory(() => api);
  render(
    <div data-theme="light">
      <ReceiptsView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-warranty').length).toBeGreaterThan(0));
  return api;
}

it('orders running warranties by the nearest end and ended ones last', async () => {
  await openWarranties();
  const names = screen
    .getAllByTestId('rc-warranty')
    .map((row) => row.querySelector('.rc-wr-main b')?.textContent);
  expect(names).toEqual([
    'Mixér',
    'Stolní lampa',
    'Pivo Kozel',
    'Sluchátka',
    'Rychlovarná konvice',
    'Topinkovač',
  ]);
  const mixer = screen.getByRole('button', { name: /Mixér/ });
  expect(sp(mixer.textContent)).toContain('12 dní');
  expect(sp(mixer.textContent)).toContain('do 12. 1. 2027');
  expect(sp(screen.getByRole('button', { name: /Rychlovarná/ }).textContent)).toContain(
    '1 rok 11 měs.',
  );
  expect(screen.getByRole('button', { name: /Topinkovač/ }).textContent).toContain('Skončila');
});

it('shows everything stored in the detail and links the receipt', async () => {
  await openWarranties();
  // wide layout: the nearest end is open beside the list
  expect(within(screen.getByTestId('rc-warranty-detail')).getByText('Mixér')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Rychlovarná konvice/ }));
  const detail = screen.getByTestId('rc-warranty-detail');
  const text = sp(detail.textContent);
  for (const part of [
    'Rychlovarná konvice',
    'Albert',
    '1 rok 11 měs.',
    'zbývá do konce záruky',
    'Koupeno 23. 12. 2026',
    'Konec 23. 12. 2028',
    'SN-TEST-4421',
    '2 490 Kč',
    'Účtenka z nákupu',
  ]) {
    expect(text).toContain(part);
  }
  expect(detail.querySelector('.rc-tl')).toBeTruthy();
  expect(within(detail).getByRole('button', { name: 'Fotka záruky 1' })).toBeTruthy();
  fireEvent.click(within(detail).getByRole('button', { name: /Účtenka z nákupu/ }));
  await waitFor(() =>
    expect(screen.getByTestId('rc-detail').textContent).toContain('Rychlovarná konvice'),
  );
  expect(screen.getByRole('radio', { name: 'Účtenky' }).getAttribute('aria-checked')).toBe('true');
});

it('keeps a warranty without a purchase date neutral and without a timeline', async () => {
  await openWarranties();
  fireEvent.click(screen.getByRole('button', { name: /Sluchátka/ }));
  const detail = screen.getByTestId('rc-warranty-detail');
  expect(detail.querySelector('.rc-tl')).toBeNull();
  expect(sp(detail.textContent)).toContain('Datum nákupu');
  expect(sp(detail.textContent)).toContain('Neuvedeno');
  expect(sp(detail.textContent)).toContain('Doklad v krabici');
  const ring = screen.getByRole('button', { name: /Sluchátka/ }).querySelector('.hb-ring')!;
  expect(ring.getAttribute('data-tone')).toBe('muted');
  expect(ring.getAttribute('data-value')).toBe('0.000');
  // dashed, so it does not look like an ended warranty
  expect(ring.hasAttribute('data-held')).toBe(true);
  const ended = screen.getByRole('button', { name: /Topinkovač/ }).querySelector('.hb-ring')!;
  expect(ended.hasAttribute('data-held')).toBe(false);
  const lamp = screen.getByRole('button', { name: /Stolní lampa/ }).querySelector('.hb-ring')!;
  expect(lamp.getAttribute('data-tone')).toBe('ok');
  expect(Number(lamp.getAttribute('data-value'))).toBeGreaterThan(0);
});

it('says „Končí dnes“ on the last day', async () => {
  const api = createMockReceiptsApi('full', NOW);
  const list = api.warranties.bind(api);
  api.warranties = async (query) => {
    const page = await list(query);
    const last: WarrantyRow = {
      ...page.rows[0]!,
      id: 'w-last',
      name: 'Varná konvice',
      until: '2026-12-31',
      state: 'ends_soon',
    };
    return { rows: [last, ...page.rows] };
  };
  await openWarranties(api);
  const row = screen.getByRole('button', { name: /Varná konvice/ });
  expect(row.textContent).toContain('Končí dnes');
  fireEvent.click(row);
  expect(screen.getByTestId('rc-warranty-detail').textContent).toContain('poslední den záruky');
});

it('edits and deletes only from the detail, and delete still asks', async () => {
  const api = await openWarranties();
  for (const row of screen.getAllByTestId('rc-warranty')) {
    expect(within(row).queryByRole('button')).toBeNull();
  }
  fireEvent.click(screen.getByRole('button', { name: /Stolní lampa/ }));
  const detail = screen.getByTestId('rc-warranty-detail');
  fireEvent.click(within(detail).getByRole('button', { name: 'Další akce' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Smazat' }));
  expect(api.calls.some((c) => c.type === 'deleteWarranty')).toBe(false);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Smazat' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'deleteWarranty')).toBe(true));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Stolní lampa/ })).toBeNull());
});

it('never invents an end date and keeps every field of the form', async () => {
  const api = await openWarranties();
  fireEvent.click(screen.getByRole('button', { name: 'Přidat záruku' }));
  const form = await screen.findByTestId('rc-warranty-form');
  for (const label of [
    'Název',
    'Datum nákupu',
    'Konec záruky',
    'Obchod',
    'Cena (Kč)',
    'Sériové číslo',
  ]) {
    expect(within(form).getByLabelText(label)).toBeTruthy();
  }
  fireEvent.change(within(form).getByLabelText('Název'), { target: { value: 'Robot' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Uložit záruku' }));
  expect(screen.getByRole('alert').textContent).toBe('Doplňte název a konec záruky');
  expect(document.activeElement).toBe(within(form).getByLabelText('Konec záruky'));
  fireEvent.change(within(form).getByLabelText('Konec záruky'), {
    target: { value: '1. 6. 2028' },
  });
  fireEvent.change(within(form).getByLabelText('Cena (Kč)'), { target: { value: '1 299,50' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Uložit záruku' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'saveWarranty')).toBe(true));
  expect(api.calls.find((c) => c.type === 'saveWarranty')!.payload).toMatchObject({
    name: 'Robot',
    until: '2028-06-01',
    bought_on: null,
    price_h: 129950,
  });
});
