import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Offer detail with a picture and shop logos on the Nákupy page (#303), against the synthetic
 * API (`?shopping=full`). The mock pictures are generated inline SVG; the allowed picture hosts
 * are intercepted and must never be hit, the logos are drawn here and served by a route. With
 * HB_SHOTS set, one project writes screenshots outside the repo.
 */
const SHOTS = process.env.HB_SHOTS;
const HOSTS = new Set([
  'cdn.rohlik.cz',
  'kaufland.media.schwarz',
  'images.cdn.europe-west1.gcp.commercetools.com',
  'view.publitas.com',
  'files.rewe.co.at',
  'imgproxy.leaflets.schwarz',
]);

/** Invented plates only (no real shop logo): a dark wordmark, a square badge, a wide one. */
function plate(w: number, h: number, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
}
const LOGOS: Record<string, string> = {
  albert: plate(
    160,
    48,
    '<text x="80" y="36" font-family="sans-serif" font-size="36" font-weight="800" text-anchor="middle" fill="#14213d">ALB</text>',
  ),
  kaufland: plate(
    48,
    48,
    '<rect width="48" height="48" rx="6" fill="#c8102e"/><rect x="12" y="12" width="24" height="24" fill="#fff"/>',
  ),
  penny: plate(
    120,
    40,
    '<rect width="120" height="40" rx="8" fill="#cd1719"/><text x="60" y="28" font-family="sans-serif" font-size="22" font-weight="800" text-anchor="middle" fill="#ffe500">PNY</text>',
  ),
};

async function guardPictureHosts(page: Page) {
  const hits: string[] = [];
  await page.route(
    (url) => HOSTS.has(url.hostname),
    (route) => {
      hits.push(route.request().url());
      return route.abort();
    },
  );
  return hits;
}

async function serveLogos(page: Page, on: boolean) {
  await page.route('**/local/homebrain/shops/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    if (!on) return route.fulfill({ status: 404, body: '' });
    if (file === 'manifest.json') {
      return route.fulfill({
        json: {
          schema: 1,
          logos: { albert: 'albert.svg', kaufland: 'kaufland.svg', penny: 'penny.svg' },
        },
      });
    }
    const svg = LOGOS[file.replace(/\.svg$/, '')];
    return svg
      ? route.fulfill({ contentType: 'image/svg+xml', body: svg })
      : route.fulfill({ status: 404, body: '' });
  });
}

async function findOffer(page: Page, text: string, name: string): Promise<Locator> {
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  const all = page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ });
  await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  const search = page.getByRole('searchbox', { name: 'Hledat v akcích' });
  await search.fill(text);
  await expect(search).toHaveValue(text);
  const row = page.getByTestId('sp-row').filter({ hasText: name });
  await expect(row).toHaveCount(1);
  return row;
}

/** Frame and cut-out of the leaflet picture, and where „Na seznam“ sits on screen. */
function measureLeaflet(page: Page) {
  return sheet(page).evaluate((el) => {
    const frame = el.querySelector('.sp-pic-frame')!.getBoundingClientRect();
    const crop = el.querySelector<HTMLElement>('.sp-pic-crop')!;
    const box = crop.getBoundingClientRect();
    const add = el.querySelector('.sp-od-actions button')!.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    return {
      frame: { w: frame.width, h: frame.height, top: frame.top, bottom: frame.bottom },
      crop: { w: box.width, h: box.height, top: box.top, bottom: box.bottom },
      ratio: Number(crop.style.getPropertyValue('--sp-crop-r')),
      add: { top: add.top, bottom: add.bottom },
      visibleBottom: Math.min(window.innerHeight, view.top + el.clientTop + el.clientHeight),
      scrollTop: el.scrollTop,
    };
  });
}

const opener = (row: Locator) => row.getByRole('button', { name: /^Detail akce:/ });
const sheet = (page: Page) => page.getByTestId('sp-offer-sheet');

/** Price and name are primary text: `.hb-sheet-body` would otherwise turn the price line grey. */
async function expectPrimaryPrice(page: Page, rgb: string) {
  const colours = await sheet(page).evaluate((el) =>
    ['.sp-od-name', '.sp-od-price', '.sp-od-price strong'].map(
      (sel) => getComputedStyle(el.querySelector(sel)!).color,
    ),
  );
  expect(colours).toEqual([rgb, rgb, rgb]);
}

/**
 * Without a picture the close button sits beside the first line(s) instead of its own row:
 * a 44 px target, right edge on the content edge, and no text runs under it.
 */
async function expectCloseBeside(page: Page) {
  const m = await sheet(page).evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    const close = el.querySelector('.hb-sheet-close')!.getBoundingClientRect();
    const body = el.querySelector('.hb-sheet-body')!.getBoundingClientRect();
    const lines = ['.sp-od > :first-child', '.sp-od-name'].flatMap((sel) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector(sel)!);
      return Array.from(range.getClientRects()).map((r) => ({
        top: r.top,
        bottom: r.bottom,
        right: r.right,
      }));
    });
    const first = el.querySelector('.sp-od > :first-child')!.getBoundingClientRect();
    return { top, close, bodyRight: body.right, firstTop: first.top - top, lines };
  });
  const phone = (page.viewportSize()?.width ?? 0) <= 600;
  expect(m.firstTop).toBeLessThanOrEqual(phone ? 36 : 26);
  expect(m.close.width).toBeCloseTo(44, 1);
  expect(m.close.height).toBeCloseTo(44, 1);
  expect(Math.abs(m.close.right - m.bodyRight)).toBeLessThanOrEqual(1);
  for (const line of m.lines) {
    if (line.bottom > m.close.top && line.top < m.close.bottom) {
      expect(line.right).toBeLessThanOrEqual(m.close.left);
    }
  }
}

test('detail: obrázek až po otevření, výřez letáku, zvětšení a fokus zpět', async ({ page }) => {
  const hits = await guardPictureHosts(page);
  await page.goto('/homebrain-nakupy?shopping=full&theme=light');
  const row = await findOffer(page, 'káva', 'Mletá káva');
  await expect(page.getByTestId('sp-pic-img')).toHaveCount(0);

  await opener(row).focus();
  await page.keyboard.press('Enter');
  await expect(sheet(page)).toBeVisible();
  const figure = sheet(page).locator('.sp-pic');
  await expect(figure).toHaveAttribute('data-state', 'ready');
  await expect(sheet(page)).toContainText('Výřez z letáku, může být vidět i vedlejší zboží.');
  await expect(page.getByRole('img', { name: 'Výřez z letáku: Mletá káva' })).toBeVisible();

  // The cut-out keeps its aspect ratio and fits the fixed-height frame with 8 px of plate.
  const measure = () => measureLeaflet(page);
  const small = await measure();
  expect(small.frame.h).toBeCloseTo((page.viewportSize()?.width ?? 0) < 600 ? 220 : 260, 1);
  expect(small.crop.w / small.crop.h).toBeCloseTo(small.ratio, 1);
  expect(small.crop.top - small.frame.top).toBeGreaterThanOrEqual(7.5);
  expect(small.frame.bottom - small.crop.bottom).toBeGreaterThanOrEqual(7.5);
  expect(small.crop.w).toBeLessThanOrEqual(small.frame.w + 0.5);
  expect(Math.max(small.frame.h - small.crop.h, small.frame.w - small.crop.w)).toBeGreaterThan(0);

  const zoom = sheet(page).getByRole('button', { name: 'Ukázat výřez s okolím' });
  await zoom.click();
  await expect(sheet(page).getByRole('button', { name: 'Zpět na výřez' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(sheet(page).locator('.sp-pic-mark')).toBeVisible();
  const big = await measure();
  expect(big.frame.h).toBeGreaterThan(small.frame.h);
  await sheet(page).getByRole('button', { name: 'Zpět na výřez' }).click();
  await expect(sheet(page).locator('.sp-pic-mark')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(opener(row)).toBeFocused();
  expect(hits).toEqual([]);
});

test('zvětšený leták: celé „Na seznam“ bez posunu, rám vyšší než výřez', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'sizes set here');
  await guardPictureHosts(page);
  for (const [width, height] of [
    [360, 800],
    [800, 1280],
    [1280, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/homebrain-nakupy?shopping=full&theme=light');
    const row = await findOffer(page, 'káva', 'Mletá káva');
    await opener(row).click();
    await expect(sheet(page).locator('.sp-pic')).toHaveAttribute('data-state', 'ready');
    const small = await measureLeaflet(page);
    await sheet(page).getByRole('button', { name: 'Ukázat výřez s okolím' }).click();
    await expect(sheet(page).locator('.sp-pic-mark')).toBeVisible();
    const big = await measureLeaflet(page);
    expect(big.frame.h, `${width}×${height}`).toBeGreaterThan(small.frame.h);
    expect(big.scrollTop, `${width}×${height}`).toBe(0);
    expect(big.add.top, `${width}×${height}`).toBeGreaterThanOrEqual(0);
    expect(big.add.bottom, `${width}×${height}`).toBeLessThanOrEqual(big.visibleBottom + 0.5);
  }
});

test('detail: fotka od obchodu, bez obrázku a chyba načtení', async ({ page }) => {
  const hits = await guardPictureHosts(page);
  await page.goto('/homebrain-nakupy?shopping=full&theme=light');
  const milk = await findOffer(page, 'polotučné', 'Polotučné mléko 1,5 %');
  // „Na seznam“ in the row never opens the detail.
  await milk.getByRole('button', { name: /^Na seznam:/ }).click();
  await expect(milk).toContainText('už na seznamu');
  await expect(sheet(page)).toHaveCount(0);
  await milk.locator('.sp-row-detail').click();
  await expect(sheet(page).locator('.sp-pic')).toHaveAttribute('data-state', 'ready');
  await expect(sheet(page)).toContainText('Fotka od obchodu');
  await expectPrimaryPrice(page, 'rgb(14, 17, 22)');
  const link = sheet(page).getByRole('link', { name: 'Otevřít u obchodu' });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await sheet(page).getByRole('button', { name: 'Zavřít' }).click();
  await expect(opener(milk)).toBeFocused();

  const penne = await findOffer(page, 'penne', 'Těstoviny penne bez lepku');
  await penne.getByRole('img', { name: 'bez lepku' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(sheet(page).locator('.sp-pic')).toHaveCount(0);
  await expect(sheet(page).locator('.sp-od > :first-child')).toHaveClass('sp-od-name');
  await expectCloseBeside(page);
  await page.keyboard.press('Escape');

  const eidam = await findOffer(page, 'eidam', 'Eidam 30 % plátky bez laktózy');
  await opener(eidam).click();
  await expect(sheet(page).getByText('Obrázek se nepodařilo načíst.')).toBeVisible();
  await expect(sheet(page).locator('.sp-pic-frame')).toHaveCount(0);
  // Nothing precedes the name; the error is a muted note after the offer's data, above the actions.
  await expect(sheet(page).locator('.sp-od > :first-child')).toHaveClass('sp-od-name');
  const note = sheet(page).getByTestId('sp-pic-error');
  await expect(note.locator('xpath=following-sibling::*[1]')).toHaveClass('sp-od-actions');
  await expect(note.locator('xpath=preceding-sibling::*[1]')).not.toHaveClass('sp-od-name');
  const [noteColour, nameColour, mutedColour] = await sheet(page).evaluate((el) =>
    ['.sp-pic-error', '.sp-od-name', '.sp-od-detail'].map(
      (sel) => getComputedStyle(el.querySelector(sel)!).color,
    ),
  );
  expect(noteColour).toBe(mutedColour);
  expect(noteColour).not.toBe(nameColour);
  await expectCloseBeside(page);
  expect(hits).toEqual([]);
});

test('detail: cena v tmavém vzhledu jako název', async ({ page }) => {
  await guardPictureHosts(page);
  await page.goto('/homebrain-nakupy?shopping=full&theme=dark');
  const penne = await findOffer(page, 'penne', 'Těstoviny penne bez lepku');
  await opener(penne).click();
  await expect(sheet(page)).toBeVisible();
  await expectPrimaryPrice(page, 'rgb(232, 235, 240)');
});

test('loga obchodů: řádky neposkočí ani nezvýší, bez manifestu jen názvy', async ({ page }) => {
  const heights = () =>
    page
      .getByTestId('sp-row')
      .evaluateAll((rows) =>
        rows
          .slice(0, 12)
          .map(
            (r) =>
              `${r.querySelector('.sp-row-name')?.textContent}: ${r.getBoundingClientRect().height.toFixed(1)}`,
          ),
      );
  await serveLogos(page, false);
  await page.goto('/homebrain-nakupy?shopping=full&theme=dark');
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  await expect(page.locator('.sp-shop-logo')).toHaveCount(0);
  const without = await heights();

  await page.unroute('**/local/homebrain/shops/**');
  await serveLogos(page, true);
  await page.reload();
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  const logo = page.getByTestId('sp-row').first().locator('.sp-shop-logo img');
  await expect(logo).toHaveAttribute('alt', '');
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole('group', { name: 'Obchody' }).locator('.sp-shop-logo').first(),
  ).toBeVisible();
  const withLogos = await heights();
  expect(withLogos).toHaveLength(without.length);
  expect(withLogos).toEqual(without);
  // In the row the plate is about 20 px high, and shown wherever it fits.
  const plates = page.getByTestId('sp-row').locator('.sp-shop-logo:not([hidden])');
  expect(await plates.count()).toBeGreaterThan(0);
  expect((await plates.first().boundingBox())!.height).toBeCloseTo(20, 1);
});

test.describe('snímky detailu a log', () => {
  test.skip(!SHOTS, 'HB_SHOTS není nastavené');

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [360, 800, 1280]) {
      test(`snímky ${theme} ${width}`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'one project');
        test.setTimeout(90_000);
        await guardPictureHosts(page);
        await serveLogos(page, true);
        await page.setViewportSize({
          width,
          height: width < 600 ? 800 : width < 1000 ? 1280 : 900,
        });
        await page.goto(`/homebrain-nakupy?shopping=full&theme=${theme}`);
        await expect(page.getByTestId('sp-row').first().locator('.sp-shop-logo')).toBeVisible();
        const shot = (name: string) =>
          page.screenshot({
            path: `${SHOTS}/${name}-${theme}-${width}.png`,
            animations: 'disabled',
          });
        await shot('logos');

        const open = async (text: string, name: string) => {
          const row = await findOffer(page, text, name);
          await opener(row).click();
          await expect(sheet(page)).toBeVisible();
        };
        const close = async () => {
          await page.keyboard.press('Escape');
          await expect(sheet(page)).toHaveCount(0);
        };
        await open('polotučné', 'Polotučné mléko 1,5 %');
        await expect(sheet(page).locator('.sp-pic')).toHaveAttribute('data-state', 'ready');
        await shot('detail-photo');
        await close();
        await open('káva', 'Mletá káva');
        await expect(sheet(page).locator('.sp-pic')).toHaveAttribute('data-state', 'ready');
        await shot('detail-leaflet');
        await sheet(page).getByRole('button', { name: 'Ukázat výřez s okolím' }).click();
        await shot('detail-leaflet-zoom');
        await close();
        await open('penne', 'Těstoviny penne bez lepku');
        await shot('detail-none');
        await close();
        await open('eidam', 'Eidam 30 % plátky bez laktózy');
        await expect(sheet(page).getByText('Obrázek se nepodařilo načíst.')).toBeVisible();
        await shot('detail-error');
      });
    }
  }
});
