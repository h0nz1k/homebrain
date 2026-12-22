// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { afterEach, expect, it, vi } from 'vitest';
import { setCoffeeApiFactory } from './api.js';
import CoffeeView from './CoffeeView.js';
import { createMockCoffeeApi } from './mock.js';

function setup(scenario?: string) {
  const api = createMockCoffeeApi(scenario);
  setCoffeeApiFactory(() => api);
  render(
    <div data-theme="light">
      <CoffeeView store={createEntityStore()} bindings={{}} />
    </div>,
  );
  return api;
}

afterEach(() => {
  cleanup();
  setCoffeeApiFactory(null);
  window.history.replaceState(null, '', '/');
});

it('adds a kind and two bags without dates, then fills a date from the card', async () => {
  setup('empty');
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  const sheet = await screen.findByRole('dialog');
  expect(sheet.closest('[data-theme]')?.getAttribute('data-theme')).toBe('light');
  fireEvent.change(within(sheet).getByLabelText('Název'), { target: { value: 'Ranní vzorek' } });
  fireEvent.change(within(sheet).getByLabelText('Počet balení'), { target: { value: '2' } });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Uložit kávu' }));
  const fill = await screen.findByRole('button', { name: 'Doplnit datum' });
  fireEvent.click(fill);
  const dateSheet = await screen.findByRole('dialog');
  fireEvent.change(within(dateSheet).getByLabelText('Minimální trvanlivost'), {
    target: { value: '08/2026' },
  });
  fireEvent.click(within(dateSheet).getByRole('button', { name: 'Uložit' }));
  expect(await screen.findByText('Datum uloženo.')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('list')).getByRole('button', { name: 'Ranní vzorek' }));
  expect(await screen.findByText('08/2026')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Doplnit datum' })).toHaveLength(1);
});

it('offers stock-in for an existing brand and name and writes once per action', async () => {
  const api = setup();
  const write = vi.spyOn(api, 'write');
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  const sheet = await screen.findByRole('dialog');
  fireEvent.change(within(sheet).getByLabelText('Název'), { target: { value: 'Ukázková směs' } });
  fireEvent.change(within(sheet).getByLabelText('Značka / pražírna'), {
    target: { value: 'Pražírna Vzor' },
  });
  const button = within(sheet).getByRole('button', { name: 'Přidat balení' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0]?.[0]).toMatchObject({
    action: 'add_packages',
    coffee_id: 'demo-coffee-1',
  });
  expect(write.mock.calls[0]?.[1]).toMatch(/^coffee-/);
  expect(await screen.findByText('Přidána balení.')).toBeTruthy();
});

it('opens and finishes a bag, undoes the finish and saves a shared half-star rating', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Jemný filtr' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Otevřít balení' }));
  expect(await screen.findByText('Otevřeno balení.')).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Dopito' }).getAttribute('disabled')).toBeNull(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Dopito' }));
  const result = await screen.findByText('Dopito.');
  fireEvent.click(within(result).getByRole('button', { name: 'Vrátit zpět' }));
  expect(await screen.findByText('Změna vrácena.')).toBeTruthy();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Uložit hodnocení' }).getAttribute('disabled'),
    ).toBeNull(),
  );
  fireEvent.change(screen.getByLabelText('Počet hvězd'), { target: { value: '3.5' } });
  fireEvent.change(screen.getByLabelText('Poznámka'), { target: { value: 'Jemná chuť.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit hodnocení' }));
  expect(await screen.findByLabelText('Hodnocení 3,5 z 5')).toBeTruthy();
});

it('shows a retryable backend error', async () => {
  setup('error');
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeTruthy();
});

it('shows lookup facts for confirmation before writing the coffee', async () => {
  const api = setup('empty');
  const write = vi.spyOn(api, 'write');
  vi.spyOn(api, 'lookup').mockResolvedValue({
    proposals: [
      {
        provider: 'openfoodfacts',
        fields: { name: 'Ukázková směs', brand: 'Pražírna Vzor', ean: '2000000000008' },
      },
    ],
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  const sheet = await screen.findByRole('dialog');
  fireEvent.click(within(sheet).getByRole('button', { name: 'EAN' }));
  fireEvent.change(within(sheet).getByLabelText('Číslo EAN'), {
    target: { value: '2000000000008' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Vyhledat EAN' }));
  const useProposal = await within(sheet).findByRole('button', { name: 'Použít údaje' });
  expect(write).not.toHaveBeenCalled();
  expect((within(sheet).getByLabelText('Název') as HTMLInputElement).value).toBe('');
  fireEvent.click(useProposal);
  expect((within(sheet).getByLabelText('Název') as HTMLInputElement).value).toBe('Ukázková směs');
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(within(sheet).getByRole('button', { name: 'Uložit kávu' }));
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
});
