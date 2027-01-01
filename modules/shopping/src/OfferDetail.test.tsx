// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEntityStore } from '@homebrain/ha-client';
import { Toaster, clearAssetManifestCache, toastStore } from '@homebrain/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { setShoppingApiFactory } from './api.js';
import { fold } from './format.js';
import { createMockShoppingApi } from './mock.js';
import { MOCK_PICTURES } from './mockPictures.js';
import { LEAFLET_CAPTION, PICTURE_ERROR, PRODUCT_CAPTION } from './OfferPicture.js';
import { SHOP_LOGO_ROOT, parseShopLogoManifest } from './shopLogos.js';
import ShoppingView from './ShoppingView.js';

/** #303: offer detail sheet, picture states, crop styles, one sheet, focus and shop logos. */

function setup() {
  const api = createMockShoppingApi('full');
  setShoppingApiFactory(() => api);
  render(
    <div data-theme="light">
      <ShoppingView store={createEntityStore()} bindings={{}} />
      <Toaster />
    </div>,
  );
  return api;
}

const rows = () => screen.queryAllByTestId('sp-row');
const row = (name: string) =>
  rows().find((r) => r.textContent?.replace(/\u00a0/g, ' ').includes(name))!;
const opener = (name: string) =>
  within(row(name)).getByRole('button', {
    name: (label) => label.replace(/\u00a0/g, ' ').startsWith(`Detail akce: ${name}`),
  });
const pictures = () =>
  Array.from(document.querySelectorAll('img')).filter((img) =>
    Object.values(MOCK_PICTURES).some((p) => img.getAttribute('src') === p.url),
  );

async function search(text: string, name: string) {
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Výběr' })).getByRole('button', { name: /^Vše/ }),
  );
  fireEvent.change(screen.getByRole('searchbox', { name: 'Hledat v akcích' }), {
    target: { value: text },
  });
  // The search is debounced: wait until only matching rows are left.
  const word = fold(text.split(' ')[0]!);
  await waitFor(() => {
    expect(row(name)).toBeTruthy();
    expect(rows().every((r) => fold(r.textContent ?? '').includes(word))).toBe(true);
  });
}

function loadPicture(width: number, height: number) {
  const img = screen.getByTestId('sp-pic-img') as HTMLImageElement;
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true });
  fireEvent.load(img);
  return img;
}

afterEach(() => {
  cleanup();
  toastStore.reset();
  setShoppingApiFactory(null);
  clearAssetManifestCache();
  vi.unstubAllGlobals();
});

it('requests no picture in the list, only after the detail opens', async () => {
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(row('Polotučné mléko 1,5 %')).toBeTruthy();
  expect(pictures()).toHaveLength(0);
  fireEvent.click(opener('Polotučné mléko 1,5 %'));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  const img = within(sheet).getByTestId('sp-pic-img') as HTMLImageElement;
  expect(pictures()).toEqual([img]);
  expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(img.getAttribute('decoding')).toBe('async');
  expect(img.alt.replace(/\u00a0/g, ' ')).toBe('Polotučné mléko 1,5 %');
  expect(sheet.querySelector('.sp-pic')?.getAttribute('data-state')).toBe('loading');
  expect(sheet.querySelector('.sp-pic-wait')).toBeTruthy();
  loadPicture(600, 800);
  expect(sheet.querySelector('.sp-pic')?.getAttribute('data-state')).toBe('ready');
  expect(sheet.querySelector('.sp-pic-wait')).toBeNull();
  expect(within(sheet).getByText(PRODUCT_CAPTION)).toBeTruthy();
  const link = within(sheet).getByRole('link', { name: 'Otevřít u obchodu' });
  expect(link.getAttribute('href')).toBe('https://example.org/akce/mleko');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

it('lists the detail in the agreed order', async () => {
  setup();
  await search('mléko 1,5', 'Mléko bez laktózy 1,5 %');
  fireEvent.click(opener('Mléko bez laktózy 1,5 %'));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  const order = Array.from(sheet.querySelector('.sp-od')!.children).map((el) => el.className);
  expect(order).toEqual([
    'sp-od-name',
    'sp-od-price',
    'sp-od-detail',
    'sp-od-shop',
    'sp-od-when',
    'sp-marks-sheet sp-od-marks',
    'sp-od-actions',
  ]);
  // No picture: no empty frame, the sheet starts with the name.
  expect(sheet.querySelector('.sp-pic, .sp-pic-frame')).toBeNull();
  const price = sheet.querySelector('.sp-od-price')!.textContent!.replace(/\u00a0/g, ' ');
  expect(price).toContain('s kartou');
  expect(price).toContain('bez karty 25,90 Kč');
  expect(within(sheet).queryByRole('link', { name: 'Otevřít u obchodu' })).toBeNull();
});

it('shows only the leaflet box of a portrait page and enlarges it on a tap', async () => {
  setup();
  await search('káva', 'Mletá káva');
  fireEvent.click(opener('Mletá káva'));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  const img = within(sheet).getByTestId('sp-pic-img') as HTMLImageElement;
  expect(img.alt).toBe('Výřez z letáku: Mletá káva');
  expect(within(sheet).getByText(LEAFLET_CAPTION)).toBeTruthy();
  const zoom = within(sheet).getByRole('button', { name: 'Ukázat výřez s okolím' });
  expect((zoom as HTMLButtonElement).disabled).toBe(true);
  loadPicture(800, 1130);
  const [x, y, w, h] = MOCK_PICTURES.portrait.box!;
  const cropEl = screen.getByTestId('sp-pic-crop');
  expect(Number(cropEl.style.getPropertyValue('--sp-crop-r'))).toBeCloseTo(
    (w * 800) / (h * 1130),
    6,
  );
  expect(parseFloat(img.style.width)).toBeCloseTo(100 / w, 4);
  expect(parseFloat(img.style.left)).toBeCloseTo((-100 * x) / w, 4);
  expect(parseFloat(img.style.top)).toBeCloseTo((-100 * y) / h, 4);
  fireEvent.click(zoom);
  expect(zoom.getAttribute('aria-pressed')).toBe('true');
  expect(zoom.getAttribute('aria-label')).toBe('Zpět na výřez');
  expect(parseFloat(img.style.width)).toBeLessThan(100 / w);
  expect(sheet.querySelector('.sp-pic-mark')).toBeTruthy();
  fireEvent.click(zoom);
  expect(zoom.getAttribute('aria-pressed')).toBe('false');
  expect(parseFloat(img.style.width)).toBeCloseTo(100 / w, 4);
  expect(sheet.querySelector('.sp-pic-mark')).toBeNull();
});

it('crops a landscape page with its aspect ratio', async () => {
  setup();
  await search('jogurt', 'Bílý jogurt');
  fireEvent.click(opener('Bílý jogurt'));
  await screen.findByTestId('sp-offer-sheet');
  loadPicture(1400, 900);
  const [, , w, h] = MOCK_PICTURES.landscape.box!;
  expect(
    Number(screen.getByTestId('sp-pic-crop').style.getPropertyValue('--sp-crop-r')),
  ).toBeCloseTo((w * 1400) / (h * 900), 6);
});

it('drops a picture that fails to load; the name stays first, the note sits above the actions', async () => {
  setup();
  await search('eidam', 'Eidam 30 % plátky bez laktózy');
  fireEvent.click(opener('Eidam 30 % plátky bez laktózy'));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  fireEvent.error(within(sheet).getByTestId('sp-pic-img'));
  const note = within(sheet).getByTestId('sp-pic-error');
  expect(note.textContent).toBe(PICTURE_ERROR);
  expect(sheet.querySelector('.sp-pic, .sp-pic-frame, img')).toBeNull();
  expect(sheet.querySelector('.sp-od > :first-child')!.className).toBe('sp-od-name');
  expect(note.nextElementSibling!.className).toBe('sp-od-actions');
});

it('opens one sheet from the name, the detail line and the icons; „Na seznam“ stays apart', async () => {
  const api = setup();
  const add = vi.spyOn(api, 'add');
  await search('penne', 'Těstoviny penne bez lepku');
  const penne = row('Těstoviny penne bez lepku');
  // The icons have no button of their own.
  expect(
    within(penne)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label')?.replace(/\u00a0/g, ' ')),
  ).toEqual([
    'Detail akce: Těstoviny penne bez lepku, bez lepku',
    'Na seznam: Těstoviny penne bez lepku',
  ]);
  fireEvent.click(
    within(penne).getByRole('button', { name: 'Na seznam: Těstoviny penne bez lepku' }),
  );
  await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId('sp-offer-sheet')).toBeNull();
  fireEvent.click(within(penne).getByRole('img', { name: 'bez lepku' }));
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByTestId('sp-offer-sheet')).toBeNull());
  fireEvent.click(penne.querySelector('.sp-row-detail')!);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByTestId('sp-offer-sheet').textContent).toContain('bez lepku');
});

it('works from the keyboard and returns focus to the row on close', async () => {
  setup();
  await search('penne', 'Těstoviny penne bez lepku');
  const button = opener('Těstoviny penne bez lepku');
  button.focus();
  fireEvent.click(button);
  const sheet = await screen.findByTestId('sp-offer-sheet');
  expect(sheet.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByTestId('sp-offer-sheet')).toBeNull());
  expect(document.activeElement).toBe(button);
  // A pointer tap on the detail line also hands focus back to the name button.
  (document.activeElement as HTMLElement).blur();
  fireEvent.click(row('Těstoviny penne bez lepku').querySelector('.sp-row-detail')!);
  fireEvent.click(
    within(await screen.findByTestId('sp-offer-sheet')).getByRole('button', { name: 'Zavřít' }),
  );
  await waitFor(() => expect(screen.queryByTestId('sp-offer-sheet')).toBeNull());
  expect(document.activeElement).toBe(button);
});

function stubManifest(body: unknown, ok = true) {
  const fetch = vi.fn(async () => ({ ok, json: async () => body }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('shows shop logos beside the names in rows, chips and the detail', async () => {
  const fetch = stubManifest({ schema: 1, logos: { albert: 'albert.svg', penny: 'p-logo.png' } });
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(fetch).toHaveBeenCalledWith(`${SHOP_LOGO_ROOT}manifest.json`, {
    credentials: 'same-origin',
  });
  const milk = row('Polotučné mléko 1,5 %');
  const logo = milk.querySelector('.sp-shop-logo img') as HTMLImageElement;
  expect(logo.getAttribute('src')).toBe(`${SHOP_LOGO_ROOT}albert.svg`);
  expect(logo.getAttribute('alt')).toBe('');
  expect(milk.querySelector('.sp-shop-name')?.textContent).toBe('Albert');
  const chips = screen.getByRole('group', { name: 'Obchody' });
  expect(
    within(chips)
      .getByRole('button', { name: /^Albert/ })
      .querySelector('img'),
  ).toBeTruthy();
  // Unknown shop: only the name, no empty plate.
  const kaufland = within(chips).getByRole('button', { name: /^Kaufland/ });
  expect(kaufland.querySelector('.sp-shop-logo')).toBeNull();
  fireEvent.click(opener('Polotučné mléko 1,5 %'));
  const sheet = await screen.findByTestId('sp-offer-sheet');
  expect(sheet.querySelector('.sp-shop[data-size=detail] img')?.getAttribute('src')).toBe(
    `${SHOP_LOGO_ROOT}albert.svg`,
  );
  // A broken file drops the plate, the name stays.
  const meta = milk.querySelector('.sp-row-meta')!;
  act(() => {
    fireEvent.error(meta.querySelector('.sp-shop-logo img')!);
  });
  expect(meta.querySelector('.sp-shop-logo')).toBeNull();
  expect(meta.querySelector('.sp-shop')?.hasAttribute('data-logo')).toBe(false);
  expect(meta.querySelector('.sp-shop-name')?.textContent).toBe('Albert');
});

it('shows only names without a manifest or with an invalid one', async () => {
  stubManifest(null, false);
  setup();
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  expect(document.querySelector('.sp-shop-logo')).toBeNull();
  expect(row('Polotučné mléko 1,5 %').querySelector('.sp-shop-name')?.textContent).toBe('Albert');
  expect(parseShopLogoManifest({ schema: 2, logos: {} })).toBeNull();
  expect(parseShopLogoManifest({ schema: 1, logos: { albert: '../x.svg' } })).toBeNull();
  expect(parseShopLogoManifest({ schema: 1, logos: { Albert: 'a.svg' } })).toBeNull();
  expect(parseShopLogoManifest({ schema: 1, logos: { albert: 'a.svg' } })).toEqual({
    albert: 'a.svg',
  });
});
