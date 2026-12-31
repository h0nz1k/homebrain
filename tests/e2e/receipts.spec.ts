import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Účtenky page (#296) against the synthetic API (`?uctenky=`). One Playwright project;
 * each test sets its own viewport. Checks overflow, overlays inside the viewport and 44 px
 * targets. Screenshots go to HB_SHOTS when set.
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAPAAAAFACAIAAAANimYEAAADF0lEQVR42u3bMRHFIBRFQbRgAesRQBkltGkiIAYoUt7H7J1VwD/Vh7RhdtCaIzBBmwnaTNBmgjZBmwnarEzQ77MglqARNAgaBA2CRtCCRtAgaBA0CBpBCxpBg6BB0CBoBC1oBA2CBkFDRtDddlOhoAWNoAUtaEELWtCCFrSgBY2gBY2gBS1oQQta0IIWtKAFjaAFjaAFLWiv7RA0CBoEDYJG0CBoEDQIGkELGkGDoEHQIGgELWgEDYIGQYOgEbSgETQIGgQNIUHf8wJBI2hBI2hBI2hBI2gELWgELWgE7WIFFysgaBA0CBpBCxpBg6BB0CBoBC1oBA2CBkGDoBG0oBG0B/74YgVBCxpBCxpBCxpBCxpBI2hBI2gXK7hYAUGDoEHQCFrQCBoEDYIGQSNoQSNoEDQIGgSNoAWNoD3wxxcrCFrQCFrQCFrQCFrQCBpBCxpBu1jBxYqgETQIGgQNgkbQgkbQIGgQNAgaQTs1BA2CBkEjaEEjaA/88cWKnxNBI2hBI2hBI2hBI2gELWgE7WIFFyuCRtAgaBA0CBpBCxpBg6BB0CBoBC1oBA2CBkGDoBG0oBE0CBoEDYJG0IJG0CBoiA96mP2boE3QgjZBC9oEDf7lAEEjaEEjaBA0CBoEjaAFjaBB0CBoEDSCFjSCBkFD8aB75WlF0IJG0IJG0IJG0IIWtKARtKARtKARtKAFLWhBC1rQCFrQCFrQeG2HoAWNoEHQIGgQNIIWNIIGQYOgQdAIWtAIGgQNggZBI2hBI2gQNAgaBI2gBY2gQdAgaBA0ghY0ggZBg6BB0AjaqSFoEDQIGkELGkGDoEHQIGgELWgEDYIGQYOgEbSgETQIGgQNgkbQgkbQIGgQNAgaQQsaQYOgQdAgaAQtaAQNggZBg6ARtKARNAgaBA2CRtAgaBA0CBpBCxpBg6BB0CBoBC1oBA2CBkGDoBG0oBE0CBoEDYJG0IJG0CBoEDQIGkELGkGDoEHQIGgELWgEDYIGQYOgEbQjQ9AgaBA0ghY0ggZBQ1zQZhUnaBO0maDNBG0maBO0maDN4vYBNSoySUW47uwAAAAASUVORK5CYII=',
  'base64',
);

async function noOverflow(page: Page) {
  const width = await page.evaluate(() => ({
    total: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }));
  expect(width.total).toBeLessThanOrEqual(width.visible + 1);
}

async function overlayInside(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box).toBeTruthy();
  const view = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(view.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(view.height + 1);
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

async function targetAtLeast(page: Page, name: string | RegExp, px = 44) {
  const box = await page.getByRole('button', { name }).first().boundingBox();
  expect(box, String(name)).toBeTruthy();
  expect(box!.height).toBeGreaterThanOrEqual(px);
  expect(box!.width).toBeGreaterThanOrEqual(px);
}

function luminance([r, g, b]: [number, number, number]) {
  const lin = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

async function formClearsFooter(page: Page, testId: string) {
  const clear = await page.getByTestId(testId).evaluate((sheet) => {
    const body = sheet.querySelector('.hb-sheet-body')?.getBoundingClientRect();
    const foot = sheet.querySelector('.hb-sheet-foot')?.getBoundingClientRect();
    return !!body && !!foot && body.bottom <= foot.top + 1;
  });
  expect(clear).toBe(true);
}

async function noClippedFormControls(page: Page, testId: string) {
  const clipped = await page.getByTestId(testId).evaluate((sheet) => {
    const body = sheet.querySelector('.hb-sheet-body')?.getBoundingClientRect();
    if (!body) return ['missing-body'];
    return Array.from(
      sheet.querySelectorAll(
        '.hb-sheet-body input, .hb-sheet-body select, .hb-sheet-body textarea, .hb-sheet-body button',
      ),
    )
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.height > 8 && box.top < body.bottom - 1 && box.bottom > body.bottom + 1;
      })
      .map(
        (el) =>
          (el as HTMLElement).getAttribute('aria-label') ||
          (el as HTMLInputElement).labels?.[0]?.textContent ||
          el.tagName,
      );
  });
  expect(clipped).toEqual([]);
}

async function fieldFullyAboveFooter(page: Page, testId: string, label: string) {
  const field = page.getByTestId(testId).getByLabel(label).first();
  const box = await field.boundingBox();
  const body = await page.locator(`[data-testid="${testId}"] .hb-sheet-body`).boundingBox();
  const footer = await page.locator(`[data-testid="${testId}"] .hb-sheet-foot`).boundingBox();
  expect(box && body && footer).toBeTruthy();
  expect(box!.y + box!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(footer!.y + 1);
}

/** Verify the title and close button share an inset and the body starts below them. */
async function sheetHeader(page: Page, testId: string) {
  const sheet = page.getByTestId(testId);
  const title = (await sheet.getByRole('heading', { level: 2 }).boundingBox())!;
  const close = (await sheet.getByRole('button', { name: 'Zavřít' }).boundingBox())!;
  const body = (await sheet.locator('.hb-sheet-body').boundingBox())!;
  expect(title.x).toBe(body.x);
  expect(close.x + close.width).toBeCloseTo(body.x + body.width, 0);
  expect(close.y + close.height).toBeLessThanOrEqual(body.y);
  if (page.viewportSize()!.width === 1280) {
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeCloseTo(page.viewportSize()!.height - box.y - box.height, 0);
  }
}

/** Check the item fields form one full-width name row and one three-column row. */
async function itemFields(page: Page) {
  const name = (await page.getByLabel('Název').first().boundingBox())!;
  const [qty, unit, price] = await Promise.all(
    ['Množství', 'Jednotka', 'Cena řádku (Kč)'].map(
      async (label) => (await page.getByLabel(label).first().boundingBox())!,
    ),
  );
  expect(qty!.y).toBeGreaterThan(name.y + name.height);
  expect(qty!.y).toBe(unit!.y);
  expect(unit!.y).toBe(price!.y);
  expect(qty!.x).toBeLessThan(unit!.x);
  expect(unit!.x).toBeLessThan(price!.x);
}

/** Measure computed foregrounds over the painted stack, including translucent row fills. */
async function textContrast(elements: Locator, includeDescendants = false) {
  const samples = await elements.evaluateAll((roots, scan) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const paint = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const pixel = () =>
      Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3) as [number, number, number];
    const nodes = scan
      ? roots.flatMap((root) => [root, ...Array.from(root.querySelectorAll('*'))])
      : roots;
    return nodes.flatMap((node) => {
      const { width, height } = node.getBoundingClientRect();
      if (width < 2 || height < 2 || !node.checkVisibility({ checkVisibilityCSS: true })) return [];
      const field = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;
      const label = field
        ? node.value || node.placeholder
        : node instanceof HTMLSelectElement
          ? node.selectedOptions[0]?.textContent
          : Array.from(node.childNodes)
              .filter((child) => child.nodeType === Node.TEXT_NODE)
              .map((child) => child.textContent)
              .join('')
              .trim();
      if (!label || node instanceof HTMLOptionElement) return [];
      const layers = [];
      for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
        layers.push(getComputedStyle(ancestor).backgroundColor);
      }
      paint('#fff');
      layers.reverse().forEach(paint);
      const background = pixel();
      const placeholder = field && !node.value ? '::placeholder' : null;
      paint(getComputedStyle(node, placeholder).color);
      return [{ label, foreground: pixel(), background }];
    });
  }, includeDescendants);
  expect(samples.length).toBeGreaterThan(0);
  for (const { label, foreground, background } of samples) {
    const fg = luminance(foreground);
    const bg = luminance(background);
    expect((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05), label).toBeGreaterThanOrEqual(
      4.5,
    );
  }
}

const SHOTS = process.env.HB_SHOTS ?? 'test-results/receipts';
mkdirSync(SHOTS, { recursive: true });

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one project, viewport per test');
  await page.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
});

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1280, height: 900 },
] as const;

for (const viewport of VIEWPORTS) {
  for (const theme of ['dark', 'light'] as const) {
    test(`seznam ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
      await settle(page);
      const title = page.getByRole('heading', { name: 'Účtenky' });
      await expect(title).toHaveCSS(
        'color',
        theme === 'dark' ? 'rgb(232, 235, 240)' : 'rgb(14, 17, 22)',
      );
      await textContrast(page.getByTestId('receipts'), true);
      await noOverflow(page);
      await targetAtLeast(page, /Přidat účtenku/);
      await page.screenshot({
        path: `${SHOTS}/list-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      for (const chip of await page.locator('.rc-chip').all()) {
        await chip.click();
        await expect(chip).toHaveAttribute('aria-pressed', 'true');
        await expect(chip.locator('svg')).toBeVisible();
        await textContrast(chip);
        await chip.click();
      }
      const tabs = page.locator('.rc-tabs');
      const receiptsTabPosition = (await tabs.boundingBox())!.y;
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranties')).toBeVisible();
      expect((await tabs.boundingBox())!.y).toBe(receiptsTabPosition);
    });

    test(`detail ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('rc-row').nth(1).click();
      await expect(page.getByTestId('rc-detail')).toContainText('Pivo Kozel');
      await settle(page);
      await noOverflow(page);
      await textContrast(page.getByTestId('rc-detail'), true);
      await textContrast(page.getByTestId('rc-detail').locator('.rc-war'));
      if (viewport.width === 1280) {
        await textContrast(page.locator('.rc-row[aria-current="true"] .rc-war'));
      }
      await targetAtLeast(page, 'Hlídat záruku');
      await targetAtLeast(page, 'Smazat');
      await page.screenshot({
        path: `${SHOTS}/detail-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Hlídat záruku', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Které zboží?' })).toBeVisible();
      await settle(page);
      await overlayInside(page, 'rc-warranty-picker');
      await textContrast(page.getByTestId('rc-warranty-picker'), true);
      await page.screenshot({ path: `${SHOTS}/warranty-picker-${viewport.width}-${theme}.png` });
      await page.getByRole('button', { name: 'Zavřít' }).click();
      if (viewport.width === 360) {
        await page.getByTestId('rc-detail').getByRole('button', { name: 'Zpět' }).click();
        await expect(page.getByTestId('rc-row').nth(1)).toBeVisible();
        await expect(page.getByTestId('rc-row').nth(1)).not.toHaveAttribute('aria-current');
      }
    });

    test(`čárový kód ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('rc-row').nth(1).click();
      await expect(page.getByTestId('rc-barcode')).toBeVisible();
      await page.getByTestId('rc-barcode').click();
      await expect(page.getByTestId('rc-barcode-full')).toBeVisible();
      await expect(page.getByTestId('rc-barcode-full')).toContainText('Lidl');
      await overlayInside(page, 'rc-barcode-full');
      await settle(page);
      await textContrast(page.getByRole('dialog', { name: 'Čárový kód' }), true);
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/barcode-${viewport.width}-${theme}.png` });
    });

    test(`návrh po přečtení ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: /Přidat účtenku/ }).click();
      await expect(page.getByTestId('rc-add')).toBeVisible();
      await page.locator('[data-testid="rc-add"] input[type=file]').setInputFiles({
        name: 'uctenka.png',
        mimeType: 'image/png',
        buffer: PNG,
      });
      await expect(page.getByRole('button', { name: 'Odebrat fotku 1' })).toBeVisible();
      await page.getByRole('button', { name: 'Přečíst fotky' }).click();
      await expect(page.getByLabel('Celkem (Kč)')).toBeVisible();
      await expect(page.getByLabel('Název').first()).toHaveValue('Mouka');
      await settle(page);
      await textContrast(page.getByTestId('rc-add'), true);
      await noOverflow(page);
      await sheetHeader(page, 'rc-add');
      await itemFields(page);
      await formClearsFooter(page, 'rc-add');
      await noClippedFormControls(page, 'rc-add');
      if (viewport.width === 360) {
        await fieldFullyAboveFooter(page, 'rc-add', 'Čas');
        await fieldFullyAboveFooter(page, 'rc-add', 'Celkem (Kč)');
        await fieldFullyAboveFooter(page, 'rc-add', 'Číslo účtenky');
        await fieldFullyAboveFooter(page, 'rc-add', 'Čárový kód');
        await fieldFullyAboveFooter(page, 'rc-add', 'Typ kódu');
        await fieldFullyAboveFooter(page, 'rc-add', 'Název');
      }
      if (viewport.width === 1280) {
        await fieldFullyAboveFooter(page, 'rc-add', 'Čárový kód');
        await fieldFullyAboveFooter(page, 'rc-add', 'Typ kódu');
        await fieldFullyAboveFooter(page, 'rc-add', 'Název');
        await fieldFullyAboveFooter(page, 'rc-add', 'Množství');
        await fieldFullyAboveFooter(page, 'rc-add', 'Cena řádku (Kč)');
      }
      await page.getByLabel('Cena řádku (Kč)').first().scrollIntoViewIfNeeded();
      const reviewPrice = await page.getByLabel('Cena řádku (Kč)').first().boundingBox();
      const reviewFooter = await page
        .locator('[data-testid="rc-add"] .hb-sheet-foot')
        .boundingBox();
      expect(
        reviewPrice && reviewFooter && reviewPrice.y + reviewPrice.height <= reviewFooter.y + 1,
      ).toBe(true);
      await page.locator('[data-testid="rc-add"] .hb-sheet-body').evaluate((body) => {
        body.scrollTop = 0;
      });
      await targetAtLeast(page, 'Uložit');
      await page.screenshot({
        path: `${SHOTS}/add-review-${viewport.width}-${theme}.png`,
      });
    });

    test(`ruční přidání ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await page.getByRole('button', { name: /Přidat účtenku/ }).click();
      await expect(page.getByTestId('rc-add')).toBeVisible();
      await expect(page.getByText('Nejdřív vyberte fotku účtenky.')).toBeVisible();
      await settle(page);
      await textContrast(page.getByTestId('rc-add'), true);
      const photoMode = page.getByRole('button', { name: 'Vyfotit', exact: true });
      const manualMode = page.getByRole('button', { name: 'Zadat ručně' });
      await expect(photoMode).toHaveAttribute('aria-pressed', 'true');
      await manualMode.click();
      await expect(manualMode).toHaveAttribute('aria-pressed', 'true');
      await expect(photoMode).toHaveAttribute('aria-pressed', 'false');
      expect((await manualMode.boundingBox())!.width).toBe((await photoMode.boundingBox())!.width);
      await expect(page.getByRole('button', { name: 'Přečíst fotky' })).toHaveCount(0);
      await expect(page.getByText('Nejdřív vyberte fotku účtenky.')).toHaveCount(0);
      await expect(page.getByLabel('Celkem (Kč)')).toBeVisible();
      await page.getByLabel('Cena řádku (Kč)').scrollIntoViewIfNeeded();
      await settle(page);
      await noOverflow(page);
      const last = await page.getByLabel('Cena řádku (Kč)').boundingBox();
      const footer = await page.locator('[data-testid="rc-add"] .hb-sheet-foot').boundingBox();
      expect(last && footer && last.y + last.height <= footer.y + 1).toBe(true);
      await page.locator('[data-testid="rc-add"] .hb-sheet-body').evaluate((body) => {
        body.scrollTop = 0;
      });
      await sheetHeader(page, 'rc-add');
      await itemFields(page);
      await formClearsFooter(page, 'rc-add');
      await noClippedFormControls(page, 'rc-add');
      if (viewport.width === 360) {
        await fieldFullyAboveFooter(page, 'rc-add', 'Čárový kód');
        await fieldFullyAboveFooter(page, 'rc-add', 'Typ kódu');
        await fieldFullyAboveFooter(page, 'rc-add', 'Název');
        await fieldFullyAboveFooter(page, 'rc-add', 'Množství');
      }
      if (viewport.width === 1280) {
        await fieldFullyAboveFooter(page, 'rc-add', 'Typ kódu');
        await fieldFullyAboveFooter(page, 'rc-add', 'Název');
        await fieldFullyAboveFooter(page, 'rc-add', 'Cena řádku (Kč)');
      }
      await targetAtLeast(page, 'Uložit');
      await textContrast(page.getByTestId('rc-add'), true);
      await page.screenshot({
        path: `${SHOTS}/add-manual-${viewport.width}-${theme}.png`,
      });
    });

    test(`záruky ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranty').first()).toBeVisible();
      await settle(page);
      await noOverflow(page);
      await expect(page.getByText('Brzy skončí')).toBeVisible();
      await textContrast(page.getByTestId('rc-warranties'), true);
      if (viewport.width === 1280) {
        const search = (await page
          .getByRole('searchbox', { name: 'Hledat záruku' })
          .boundingBox())!;
        const add = (await page.getByRole('button', { name: 'Přidat záruku' }).boundingBox())!;
        expect(add.height).toBe(search.height);
        expect(add.y).toBe(search.y);
      }
      await targetAtLeast(page, 'Upravit');
      const overlap = await page
        .locator('[data-testid="rc-warranty"]')
        .first()
        .evaluate((row) => {
          const price = row.querySelector('.rc-price')?.getBoundingClientRect();
          const meta = row.querySelector('.rc-muted')?.getBoundingClientRect();
          if (!price || !meta) return false;
          return !(
            price.right <= meta.left ||
            price.left >= meta.right ||
            price.bottom <= meta.top ||
            price.top >= meta.bottom
          );
        });
      expect(overlap).toBe(false);
      await page.screenshot({
        path: `${SHOTS}/warranties-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    });

    test(`formulář záruky ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranty').first()).toBeVisible();
      await page.getByRole('button', { name: 'Přidat záruku' }).click();
      await expect(page.getByTestId('rc-warranty-form')).toBeVisible();
      await settle(page);
      await noOverflow(page);
      await sheetHeader(page, 'rc-warranty-form');
      await textContrast(page.getByTestId('rc-warranty-form'), true);
      await formClearsFooter(page, 'rc-warranty-form');
      await noClippedFormControls(page, 'rc-warranty-form');
      await targetAtLeast(page, 'Uložit');
      await page.screenshot({
        path: `${SHOTS}/warranty-form-${viewport.width}-${theme}.png`,
      });
    });

    test(`prázdný stav ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=empty&theme=${theme}`);
      await expect(page.getByText('Zatím žádné účtenky')).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await noOverflow(page);
      await page.screenshot({
        path: `${SHOTS}/empty-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      await page.getByRole('radio', { name: 'Záruky' }).click();
      const empty = page.getByRole('status').filter({ hasText: 'Zatím žádné záruky' });
      await empty.getByRole('button', { name: 'Přidat záruku' }).click();
      await expect(page.getByTestId('rc-warranty-form')).toBeVisible();
    });

    test(`chyba ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=error&theme=${theme}`);
      await expect(page.getByText('Účtenky se nepodařilo načíst')).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await noOverflow(page);
      await page.screenshot({
        path: `${SHOTS}/error-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    });
  }
}

test('hledání a čipy obchodů', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/homebrain-uctenky?uctenky=full');
  await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Lidl', exact: true }).click();
  await expect(page.getByTestId('rc-row')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Albert', exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Hledat zboží nebo obchod' }).fill('pivo');
  await expect(page.getByTestId('rc-row').getByText(/Pivo Kozel/)).toBeVisible();
  await noOverflow(page);
});
