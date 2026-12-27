// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, toast, toastStore } from '@homebrain/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { setCoffeeApiFactory } from './api.js';
import CoffeeView from './CoffeeView.js';
import { CoffeeCard, PackArt, TasteScale } from './components.js';
import { EMPTY_COFFEE, createMockCoffeeApi } from './mock.js';

function setup(scenario?: string) {
  const api = createMockCoffeeApi(scenario);
  setCoffeeApiFactory(() => api);
  render(
    <div data-theme="light">
      <CoffeeView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  return api;
}

/** Toast titles sit next to a severity label, so assertions read the card text. */
async function expectToast(text: string) {
  await waitFor(() =>
    expect(screen.getByTestId('hb-toast').textContent?.replace(/\s+/g, ' ')).toContain(text),
  );
}

afterEach(() => {
  cleanup();
  toastStore.reset();
  setCoffeeApiFactory(null);
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

it.each([
  ['Jemný filtr', true, 'Do 06.05.2026'],
  ['Večerní kapsle', true, 'Do 05/2026'],
  ['Malá ochutnávka', true, 'Bez zásoby'],
  ['Výběrové zrno', false, 'Datum chybí'],
  ['Ukázková směs', false, 'Do 13.04.2026'],
  ['Ukázková směs', false, '1 balení bez data'],
  ['Jemný filtr', false, 'Do 06.05.2026'],
  ['Výběrové zrno', false, 'Otevřeno 11.04.2026'],
] as const)(
  'shows expiry facts in the footer of %s (writable: %s)',
  async (name, writable, text) => {
    const { coffees, today } = await createMockCoffeeApi().list();
    render(
      <CoffeeCard
        coffee={coffees.find((coffee) => coffee.name === name)!}
        today={today}
        busy={false}
        writable={writable}
        onOpen={vi.fn()}
        onPackage={vi.fn()}
        save={vi.fn()}
      />,
    );
    const card = screen.getByRole('listitem');
    const message = within(card).getByText(text);
    expect(message.closest('.cf-card-footer')).toBe(card.querySelector('.cf-card-footer'));
    expect(message.closest('.cf-card-footer')).not.toBeNull();
    expect(within(card).queryByRole('button', { name: 'Doplnit datum' })).toBeNull();
  },
);

it('offers the missing-date action in the footer alongside the card opener', async () => {
  const { coffees, today } = await createMockCoffeeApi().list();
  const coffee = coffees[0]!;
  const onPackage = vi.fn();
  render(
    <CoffeeCard
      coffee={coffee}
      today={today}
      busy={false}
      writable
      onOpen={vi.fn()}
      onPackage={onPackage}
      save={vi.fn()}
    />,
  );
  const fill = screen.getByRole('button', { name: 'Doplnit datum' });
  expect(fill.parentElement).toBe(screen.getByRole('listitem').querySelector('.cf-card-footer'));
  expect(screen.getByRole('button', { name: coffee.name }).contains(fill)).toBe(false);
  // An expired bag keeps its own date next to the action for the undated one.
  expect(within(fill.parentElement!).getByText('Po datu')).toBeTruthy();
  expect(within(fill.parentElement!).getByText('Do 13.04.2026')).toBeTruthy();
  fireEvent.click(fill);
  expect(onPackage).toHaveBeenCalledWith('date', coffee, coffee.packages[2]);
});

it('adds a decorative photo backdrop without adding an announced image', async () => {
  const { coffees } = await createMockCoffeeApi().list();
  const { container } = render(<PackArt coffee={coffees[2]!} />);
  const images = container.querySelectorAll('img');
  expect(images).toHaveLength(2);
  expect(images[0]?.getAttribute('src')).toBe(images[1]?.getAttribute('src'));
  expect(images[0]?.getAttribute('alt')).toBe('');
  expect(images[0]?.getAttribute('aria-hidden')).toBe('true');
  expect(screen.queryAllByRole('img').length).toBeLessThanOrEqual(1);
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
  await expectToast('Datum uloženo.');
  fireEvent.click(
    within(document.querySelector('.cf-cards') as HTMLElement).getByRole('button', {
      name: 'Ranní vzorek',
    }),
  );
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
  await expectToast('Přidána balení.');
});

it('opens and finishes a bag, undoes the finish and saves a shared half-star rating', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Jemný filtr' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Otevřít balení' }));
  await expectToast('Otevřeno balení.');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Dopito' }).getAttribute('disabled')).toBeNull(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Dopito' }));
  const result = await screen.findByTestId('hb-toast');
  expect(result.textContent).toContain('Dopito.');
  fireEvent.click(within(result).getByRole('button', { name: 'Vrátit' }));
  await expectToast('Změna vrácena.');
  await waitFor(() => expect(screen.getByTestId('cf-rate-2').getAttribute('disabled')).toBeNull());
  fireEvent.click(screen.getByTestId('cf-rate-2'));
  await expectToast('Hodnocení uloženo: 2 z 5');
  await waitFor(() => expect(screen.getByTestId('cf-rate-2').getAttribute('disabled')).toBeNull());
  fireEvent.click(screen.getByTestId('cf-rate-2'));
  await expectToast('Hodnocení uloženo: 1,5 z 5');
  expect(screen.getAllByRole('img', { name: 'Hodnocení 1,5 z 5' }).length).toBeGreaterThan(0);
});

/** Open the detail of a mock coffee and spy on its writes. */
async function openDetail(name: string) {
  const api = setup();
  const write = vi.spyOn(api, 'write');
  fireEvent.click(
    (await screen.findAllByRole('button', { name })).find((b) => b.matches('.cf-card-main'))!,
  );
  await screen.findByRole('group', { name: 'Hodnocení' });
  return { api, write };
}

it('saves stars on tap with only the rating and keeps the note draft', async () => {
  const { write } = await openDetail('Jemný filtr');
  const section = screen.getByRole('region', { name: /^Hodnocení/ });
  expect(within(section).getByRole('heading', { level: 2 }).textContent).toBe('Hodnocení 4 z 5');
  const note = within(section).getByLabelText('Poznámka') as HTMLTextAreaElement;
  fireEvent.change(note, { target: { value: 'Rozepsaná poznámka' } });
  fireEvent.click(screen.getByTestId('cf-rate-2'));
  await expectToast('Hodnocení uloženo: 2 z 5');
  expect(write.mock.calls[0]?.[0]).toEqual({
    action: 'update',
    coffee_id: expect.any(String),
    changes: { rating: 2 },
  });
  expect(within(section).getByRole('heading', { level: 2 }).textContent).toBe('Hodnocení 2 z 5');
  expect(note.value).toBe('Rozepsaná poznámka');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Smazat' }).getAttribute('disabled')).toBeNull(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Smazat' }));
  await expectToast('Hodnocení smazáno');
  expect(write.mock.calls[1]?.[0]).toMatchObject({ changes: { rating: null } });
  expect(note.value).toBe('Rozepsaná poznámka');
});

it('saves the note with its own button and only the note field', async () => {
  const { write } = await openDetail('Jemný filtr');
  fireEvent.change(screen.getByLabelText('Poznámka'), { target: { value: '  Jemná chuť.  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit poznámku' }));
  await expectToast('Poznámka uložena');
  expect(write.mock.calls[0]?.[0]).toEqual({
    action: 'update',
    coffee_id: expect.any(String),
    changes: { note: 'Jemná chuť.' },
  });
  // stars stay as stored
  expect(screen.getByRole('heading', { name: /^Hodnocení 4 z 5$/, level: 2 })).toBeTruthy();
});

it('shows a failed star save and returns to the stored value', async () => {
  const { write } = await openDetail('Jemný filtr');
  write.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByTestId('cf-rate-1'));
  expect(await screen.findByTestId('hb-toast')).toBeTruthy();
  expect(screen.getByTestId('hb-toast').getAttribute('data-kind')).toBe('error');
  await waitFor(() =>
    expect(screen.getByTestId('cf-rate-4').getAttribute('aria-pressed')).toBe('true'),
  );
  expect(screen.getByTestId('cf-rate-1').getAttribute('disabled')).toBeNull();
  expect(screen.getByRole('heading', { name: /^Hodnocení 4 z 5$/, level: 2 })).toBeTruthy();
});

it('keeps an existing 0 rating visible and erasable', async () => {
  const api = setup();
  const list = api.list.bind(api);
  vi.spyOn(api, 'list').mockImplementation(async () => {
    const result = await list();
    return { ...result, coffees: result.coffees.map((c) => ({ ...c, rating: 0 })) };
  });
  cleanup();
  render(
    <>
      <CoffeeView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </>,
  );
  const opener = (await screen.findAllByRole('button', { name: 'Jemný filtr' })).find((b) =>
    b.matches('.cf-card-main'),
  )!;
  expect(opener.closest('li')!.querySelector('[aria-label="Hodnocení 0 z 5"]')).not.toBeNull();
  fireEvent.click(opener);
  expect(await screen.findByRole('button', { name: 'Smazat' })).toBeTruthy();
});

it('read-only role sees the stars and note without any rating controls', async () => {
  const api = createMockCoffeeApi();
  setCoffeeApiFactory(() => api);
  render(
    <CoffeeView
      store={createEntityStore()}
      bindings={{}}
      session={{ modules: { coffee: 'read' } } as never}
    />,
  );
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Jemný filtr' })).find((b) =>
      b.matches('.cf-card-main'),
    )!,
  );
  const section = await screen.findByRole('region', { name: /^Hodnocení/ });
  expect(within(section).getByRole('img', { name: 'Hodnocení 4 z 5' })).toBeTruthy();
  expect(within(section).queryByRole('group')).toBeNull();
  expect(within(section).queryByRole('button')).toBeNull();
  expect(within(section).queryByLabelText('Poznámka')).toBeNull();
});

it('shows a retryable backend error', async () => {
  setup('error');
  const alert = await screen.findByRole('alert');
  expect(alert.className).toContain('hb-error-state');
  expect(
    screen.getByRole('heading', { name: 'Připojení ke katalogu není k dispozici' }),
  ).toBeTruthy();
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

it('keeps the date format hint under the field while typing', async () => {
  setup();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Doplnit datum' }))[0]!);
  const sheet = await screen.findByRole('dialog');
  const field = within(sheet).getByLabelText('Minimální trvanlivost');
  expect(field.getAttribute('placeholder')).toBeNull();
  fireEvent.change(field, { target: { value: '15.08' } });
  const hint = sheet.ownerDocument.getElementById(field.getAttribute('aria-describedby')!);
  expect(hint?.textContent).toBe('Např. 15.08.2027 nebo 08/2027');
  expect(sheet.contains(hint)).toBe(true);
});

it('names the edited bag and saves one date to every undated bag as separate writes', async () => {
  const api = setup();
  const write = vi.spyOn(api, 'write');
  const card = (await screen.findByRole('button', { name: 'Výběrové zrno' })).closest('li')!;
  fireEvent.click(within(card).getByRole('button', { name: 'Doplnit datum' }));
  const sheet = await screen.findByRole('dialog');
  expect(within(sheet).getByText('Balení: Otevřené · 250 g')).toBeTruthy();
  const all = within(sheet).getByLabelText(
    'Použít pro všechna balení bez data (2)',
  ) as HTMLInputElement;
  expect(all.checked).toBe(false);
  fireEvent.click(all);
  fireEvent.change(within(sheet).getByLabelText('Minimální trvanlivost'), {
    target: { value: '08/2027' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Uložit' }));
  await expectToast('Datum uloženo u 2 balení.');
  expect(write.mock.calls.map(([input]) => input)).toEqual(
    ['demo-coffee-4-1', 'demo-coffee-4-2'].map((package_id) => ({
      action: 'update_package',
      coffee_id: 'demo-coffee-4',
      package_id,
      changes: { bestBefore: '2027-08' },
    })),
  );
  expect(new Set(write.mock.calls.map(([, operation]) => operation)).size).toBe(2);
  expect(within(card).queryByRole('button', { name: 'Doplnit datum' })).toBeNull();
});

it('reports how many bags were saved after a partial failure and retries only the rest', async () => {
  const api = setup();
  const original = api.write.bind(api);
  const write = vi
    .spyOn(api, 'write')
    .mockImplementationOnce(original)
    .mockRejectedValueOnce({ code: 'PACKAGE_NOT_FOUND' })
    .mockImplementation(original);
  const card = (await screen.findByRole('button', { name: 'Výběrové zrno' })).closest('li')!;
  fireEvent.click(within(card).getByRole('button', { name: 'Doplnit datum' }));
  const sheet = await screen.findByRole('dialog');
  fireEvent.click(within(sheet).getByLabelText('Použít pro všechna balení bez data (2)'));
  fireEvent.change(within(sheet).getByLabelText('Minimální trvanlivost'), {
    target: { value: '15.08.2027' },
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Uložit' }));
  expect(
    await within(sheet).findByText('Datum je uložené u 1 balení. Zbývá 1, zkuste to znovu.'),
  ).toBeTruthy();
  await expectToast('Balení už v katalogu není.');
  expect(screen.getByRole('dialog')).toBe(sheet);
  expect(within(sheet).getByLabelText('Použít pro všechna balení bez data (1)')).toBeTruthy();
  await waitFor(() =>
    expect(
      within(sheet).getByRole('button', { name: 'Uložit' }).getAttribute('disabled'),
    ).toBeNull(),
  );
  fireEvent.click(within(sheet).getByRole('button', { name: 'Uložit' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(write).toHaveBeenCalledTimes(3);
  expect(write.mock.calls.map(([input]) => 'package_id' in input && input.package_id)).toEqual([
    'demo-coffee-4-1',
    'demo-coffee-4-2',
    'demo-coffee-4-2',
  ]);
});

it('shows the scale of the roast level and the reason for the first coffee to drink', async () => {
  setup();
  const summary = await screen.findByRole('region', { name: 'Přehled zásoby' });
  expect(within(summary).getByText('Po datu (13.04.2026)')).toBeTruthy();
  expect(screen.getByLabelText('Řadit podle')).toBeTruthy();
  expect(screen.getAllByText('1 balení bez data')).toHaveLength(1);
  fireEvent.click(within(summary).getByRole('button', { name: 'Ukázková směs' }));
  expect(await screen.findByText('Pražení 3 z 5')).toBeTruthy();
  const hero = document.querySelector('.cf-hero [role=img]')!;
  expect(hero.getAttribute('aria-label')).toBe('Hodnocení 4,5 z 5');
  expect(hero.querySelectorAll('.hb-rating-star')[4]?.getAttribute('data-kind')).toBe('half');
  expect(hero.querySelector('.hb-rating-num')?.textContent).toBe('4,5');
});

const CARD_ORDER = ['intensity', 'bitterness', 'acidity', 'sweetness'];
const rowsOf = (scale: Element | null) =>
  Array.from(scale?.querySelectorAll('.cf-scale-row') ?? []).map((row) => ({
    field: row.getAttribute('data-field'),
    spoken: row.querySelector('.cf-visually-hidden')?.textContent,
    shown: row.querySelector('.cf-scale-num')?.textContent,
    fills: Array.from(row.querySelectorAll('.cf-scale-dots>span')).map((dot) =>
      dot.getAttribute('data-fill'),
    ),
  }));

it.each([
  [
    'Ukázková směs',
    'Hodnocení 4,5 z 5',
    ['Síla 4,5 z 5', 'Hořkost 3 z 5', 'Kyselost 2 z 5', 'Sladkost 3,5 z 5'],
    6,
    'Podle výrobce',
  ],
  [
    'Jemný filtr',
    'Hodnocení 4 z 5',
    ['Síla 2,5 z 5', 'Hořkost neuvedena', 'Kyselost 4 z 5', 'Sladkost neuvedena'],
    2,
    'Podle obchodu',
  ],
  ['Výběrové zrno', null, [], 0, null],
] as const)(
  'shows rating and the four taste scales on the card and the full profile in the detail for %s',
  async (name, rating, spoken, count, source) => {
    setup();
    const opener = (await screen.findAllByRole('button', { name })).find((button) =>
      button.matches('.cf-card-main'),
    )!;
    const card = opener.closest('li')!;
    const stars = card.querySelector('.hb-rating');
    expect(stars?.getAttribute('aria-label') ?? null).toBe(rating);
    expect(stars?.querySelectorAll('.hb-rating-star').length ?? 0).toBe(rating ? 5 : 0);
    // The button keeps the coffee name; rating and taste only describe it.
    expect(opener.getAttribute('aria-label')).toBe(name);
    const scale = card.querySelector('.cf-scale');
    const rows = rowsOf(scale);
    expect(rows.map((row) => row.spoken)).toEqual(spoken);
    if (spoken.length) expect(rows.map((row) => row.field)).toEqual(CARD_ORDER);
    expect(opener.getAttribute('aria-describedby')?.split(' ') ?? []).toEqual(
      [stars?.id, scale?.id].filter(Boolean),
    );
    // Stock comes after the taste block.
    if (scale) expect(scale.nextElementSibling?.matches('.cf-stock')).toBe(true);
    for (const hidden of scale?.querySelectorAll('.cf-scale-row>:not(.cf-visually-hidden)') ?? [])
      expect(hidden.getAttribute('aria-hidden')).toBe('true');
    expect(stars?.querySelector('.hb-rating-num')?.textContent ?? null).toBe(
      rating?.replace(/^Hodnocení (\S+) z 5$/, '$1') ?? null,
    );
    expect(card.querySelector('.hb-rating-none')?.textContent ?? null).toBe(
      rating ? null : 'Bez hodnocení',
    );
    fireEvent.click(opener);
    const region = await screen.findByRole('region', { name: 'Chuťový profil' });
    const detail = region.querySelector('.cf-scale[data-size="detail"]');
    expect(rowsOf(detail)).toHaveLength(count);
    expect(region.querySelector('.cf-taste-values, .cf-taste-scale')).toBeNull();
    const profile = within(region);
    if (source) expect(profile.getByText(source)).toBeTruthy();
    else expect(profile.getByRole('button', { name: 'Doplnit profil' })).toBeTruthy();
  },
);

it('lists the detail in card order with body and roast last, sharing the card icons', async () => {
  setup();
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Ukázková směs' })).find((button) =>
      button.matches('.cf-card-main'),
    )!,
  );
  const region = await screen.findByRole('region', { name: 'Chuťový profil' });
  const rows = rowsOf(region.querySelector('.cf-scale'));
  expect(rows.map((row) => row.field)).toEqual([...CARD_ORDER, 'body', 'roastLevel']);
  expect(rows.map((row) => row.spoken).slice(4)).toEqual(['Plnost 4 z 5', 'Pražení 3 z 5']);
  const icons = Array.from(region.querySelectorAll('.cf-scale-icon')).map(
    (slot) => slot.querySelectorAll('svg').length,
  );
  expect(icons).toEqual([1, 1, 1, 1, 0, 0]);
});

it('renders 5, 1, a half point and null as dots and Czech numbers', () => {
  const values = { intensity: 5, bitterness: 1, acidity: 1.5, sweetness: null };
  const { container } = render(
    <TasteScale
      coffee={{ ...EMPTY_COFFEE, ...values } as never}
      rows={[
        ['intensity', 'bean'],
        ['bitterness', 'chocolate'],
        ['acidity', 'citrus'],
        ['sweetness', 'sugar'],
      ]}
    />,
  );
  const rows = rowsOf(container.querySelector('.cf-scale'));
  expect(rows).toEqual([
    {
      field: 'intensity',
      spoken: 'Síla 5 z 5',
      shown: '5',
      fills: ['1', '1', '1', '1', '1'],
    },
    {
      field: 'bitterness',
      spoken: 'Hořkost 1 z 5',
      shown: '1',
      fills: ['1', '0', '0', '0', '0'],
    },
    {
      field: 'acidity',
      spoken: 'Kyselost 1,5 z 5',
      shown: '1,5',
      fills: ['1', '0.5', '0', '0', '0'],
    },
    { field: 'sweetness', spoken: 'Sladkost neuvedena', shown: '–', fills: [] },
  ]);
  expect(container.querySelector('[data-field="sweetness"] .cf-scale-num')).toHaveProperty(
    'dataset.empty',
    'true',
  );
  expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(4);
});

it('hides the taste block on a card whose four scales are all empty', async () => {
  const { coffees, today } = await createMockCoffeeApi().list();
  const coffee = coffees.find((item) => item.name === 'Ukázková směs')!;
  render(
    <CoffeeCard
      coffee={{ ...coffee, intensity: null, bitterness: null, acidity: null, sweetness: null }}
      today={today}
      busy={false}
      writable={false}
      onOpen={vi.fn()}
      onPackage={vi.fn()}
      save={vi.fn()}
    />,
  );
  // Body and roast alone do not bring the block back.
  expect(document.querySelector('.cf-scale')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Ukázková směs' }).getAttribute('aria-describedby'),
  ).toBe(document.querySelector('.hb-rating')?.id);
});

it('calls intensity Síla in the sort and the form', async () => {
  setup();
  const sort = (await screen.findByLabelText('Řadit podle')) as HTMLSelectElement;
  expect(Array.from(sort.options).map((option) => option.textContent)).toContain('Síla');
  expect(sort.textContent).not.toContain('Intenzita');
  fireEvent.click(screen.getByRole('button', { name: 'Přidat kávu' }));
  const form = within(await screen.findByRole('dialog'));
  expect(form.getByLabelText('Síla')).toBeTruthy();
  expect(form.queryByLabelText('Intenzita')).toBeNull();
});

it('saves an untouched profile as null and clears an existing value', async () => {
  const api = setup('empty');
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  const form = within(await screen.findByRole('dialog'));
  fireEvent.change(form.getByLabelText('Název'), { target: { value: 'Ranní vzorek' } });
  fireEvent.click(form.getByRole('button', { name: 'Uložit kávu' }));
  await waitFor(async () =>
    expect((await api.list()).coffees[0]).toMatchObject({
      intensity: null,
      acidity: null,
      bitterness: null,
      body: null,
      sweetness: null,
      roastLevel: null,
      tasteSource: null,
    }),
  );
  fireEvent.click((await screen.findAllByRole('button', { name: 'Ranní vzorek' })).at(-1)!);
  fireEvent.click(await screen.findByRole('button', { name: 'Doplnit profil' }));
  fireEvent.change(screen.getByLabelText('Síla'), { target: { value: '2.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit' }));
  await waitFor(async () => expect((await api.list()).coffees[0]?.intensity).toBe(2.5));
  fireEvent.click(await screen.findByRole('button', { name: 'Upravit kávu' }));
  expect((screen.getByLabelText('Síla') as HTMLSelectElement).value).toBe('2.5');
  fireEvent.change(screen.getByLabelText('Síla'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit' }));
  await waitFor(async () => expect((await api.list()).coffees[0]?.intensity).toBeNull());
});

it('displays the product thumbnail on the card and the full photo in the detail without a backdrop', async () => {
  const api = setup();
  const { coffees } = await api.list();
  const coffee = coffees[0]!;
  const opener = (await screen.findAllByRole('button', { name: coffee.name })).find((button) =>
    button.matches('.cf-card-main'),
  )!;
  expect(opener.querySelectorAll('img')).toHaveLength(1);
  expect(opener.querySelector('[data-product] img')?.getAttribute('src')).toBe(coffee.image?.url);
  fireEvent.click(opener);
  const zoom = await screen.findByRole('button', { name: 'Zvětšit fotku etikety' });
  expect(zoom.querySelectorAll('img')).toHaveLength(1);
  expect(zoom.querySelector('[data-product] img')?.getAttribute('src')).toBe(coffee.image?.fullUrl);
});

it.each([false, true])('saves the proposed photo only if confirmed (%s)', async (confirmed) => {
  const api = setup('empty');
  const write = vi.spyOn(api, 'write');
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  fireEvent.click(screen.getByRole('button', { name: 'Odkaz' }));
  fireEvent.change(screen.getByRole('textbox', { name: /odkaz/i }), {
    target: { value: 'https://example.org/product' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Načíst údaje' }));
  expect(await screen.findByRole('img', { name: 'Produktová fotka kávy' })).toBeTruthy();
  expect(screen.getByText('1800 × 2000 px')).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
  if (confirmed) fireEvent.click(screen.getByLabelText('Použít produktovou fotku'));
  fireEvent.click(screen.getByRole('button', { name: 'Použít údaje' }));
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Uložit kávu' }));
  await waitFor(async () => {
    const { coffees } = await api.list();
    expect(coffees).toHaveLength(1);
    expect(Boolean(coffees[0]?.image)).toBe(confirmed);
  });
  expect(write).toHaveBeenCalledTimes(1);
});

it('calls toast.success after a save without undo', async () => {
  const success = vi.spyOn(toast, 'success');
  setup('empty');
  fireEvent.click(await screen.findByRole('button', { name: 'Přidat kávu' }));
  fireEvent.change(within(await screen.findByRole('dialog')).getByLabelText('Název'), {
    target: { value: 'Ranní vzorek' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Uložit kávu' }));
  await waitFor(() => expect(success).toHaveBeenCalledWith('Přidána káva.', { id: 'cf-save' }));
});

it('calls toast.error when a save fails', async () => {
  const error = vi.spyOn(toast, 'error');
  const { write } = await openDetail('Jemný filtr');
  write.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByTestId('cf-rate-1'));
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith('Změnu se nepodařilo načíst nebo uložit. Zkuste to znovu.', {
      id: 'cf-save',
    }),
  );
});

it('calls toast.undo when a reversible package action is saved', async () => {
  const undo = vi.spyOn(toast, 'undo');
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Jemný filtr' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Otevřít balení' }));
  await waitFor(() => expect(undo).toHaveBeenCalledTimes(1));
  expect(undo.mock.calls[0]?.[0]).toBe('Otevřeno balení.');
  expect(undo.mock.calls[0]?.[2]).toEqual({ id: 'cf-save' });
});

it('retries the catalogue from ErrorState', async () => {
  const api = createMockCoffeeApi('error');
  const list = vi.spyOn(api, 'list');
  setCoffeeApiFactory(() => api);
  render(
    <>
      <CoffeeView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Zkusit znovu' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
});

it('shows a compact ErrorState when the detail cannot be loaded', async () => {
  const api = setup();
  vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Jemný filtr' })).find((button) =>
      button.matches('.cf-card-main'),
    )!,
  );
  const alert = await screen.findByRole('alert');
  expect(alert.className).toContain('hb-error-state');
  expect(alert.getAttribute('data-compact')).toBe('');
});

it('shows a skeleton while the catalogue is loading', async () => {
  const api = createMockCoffeeApi();
  let release: (value: Awaited<ReturnType<typeof api.list>>) => void = () => undefined;
  vi.spyOn(api, 'list').mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  setCoffeeApiFactory(() => api);
  render(
    <>
      <CoffeeView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </>,
  );
  const status = screen.getByRole('status');
  expect(status.className).toContain('hb-skeleton');
  expect(status.querySelectorAll('.hb-skeleton-line')).toHaveLength(4);
  release(await createMockCoffeeApi().list());
  expect(await screen.findByRole('heading', { name: 'Káva' })).toBeTruthy();
});

it('shows EmptyState for missing packages, prices, events and taste values', async () => {
  const api = createMockCoffeeApi();
  const list = api.list.bind(api);
  vi.spyOn(api, 'list').mockImplementation(async () => {
    const result = await list();
    return {
      ...result,
      coffees: result.coffees.map((coffee) =>
        coffee.name === 'Malá ochutnávka' ? { ...coffee, packages: [] } : coffee,
      ),
    };
  });
  setCoffeeApiFactory(() => api);
  render(
    <>
      <CoffeeView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </>,
  );
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Malá ochutnávka' })).find((button) =>
      button.matches('.cf-card-main'),
    )!,
  );
  expect(
    await screen.findByRole('heading', { name: 'Tato káva zatím nemá žádné balení.' }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '‹ Zpět do katalogu' }));
  fireEvent.click(
    (await screen.findAllByRole('button', { name: 'Výběrové zrno' })).find((button) =>
      button.matches('.cf-card-main'),
    )!,
  );
  expect(await screen.findByRole('heading', { name: 'Zatím bez záznamu ceny.' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Zatím bez zaznamenaných změn.' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Hodnoty zatím nejsou uvedené.' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Doplnit profil' })).toBeTruthy();
});
