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

afterEach(() => {
  cleanup();
  toastStore.reset();
  setReceiptsApiFactory(null);
});

it('shows the newest month summary, shop chips and a selected row detail', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  expect(screen.getByTestId('rc-summary').textContent?.replace(/\u00a0/g, ' ')).toBe(
    '6 účtenek · Prosinec 2026 · 5 680 Kč',
  );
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
  fireEvent.click(screen.getByRole('button', { name: /Přidat účtenku/ }));
  await waitFor(() => expect(screen.getByTestId('rc-add')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Zadat ručně' }));
  fireEvent.change(screen.getByLabelText('Celkem (Kč)'), { target: { value: '12' } });
  expect(api.calls.some((c) => c.type === 'save')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Uložit' }));
  await waitFor(() => expect(api.calls.some((c) => c.type === 'save')).toBe(true));
});

it('lists warranties with state text and icon', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('radio', { name: 'Záruky' }));
  await waitFor(() => expect(screen.getAllByTestId('rc-warranty').length).toBeGreaterThan(0));
  expect(screen.getAllByText('Platí').length).toBeGreaterThan(0);
  expect(screen.getByText('Skončila')).toBeTruthy();
});

it('hides edit and delete on an imported receipt', async () => {
  setup();
  await waitFor(() => expect(screen.getAllByTestId('rc-row').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByTestId('rc-row')[0]!);
  await waitFor(() => expect(screen.getByTestId('rc-detail')).toBeTruthy());
  const detail = screen.getByTestId('rc-detail');
  expect(within(detail).queryByRole('button', { name: 'Upravit' })).toBeNull();
  expect(within(detail).queryByRole('button', { name: 'Smazat' })).toBeNull();
});
