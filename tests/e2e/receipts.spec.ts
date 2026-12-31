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
        if (!(box.height > 8 && box.top < body.bottom - 1 && box.bottom > body.bottom + 1)) {
          return false;
        }
        // a control cut by a scroll column that can still scroll further is reachable
        for (let up = el.parentElement; up && up !== sheet; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (/(auto|scroll)/.test(style.overflowY) && up.scrollHeight > up.clientHeight + 1) {
            if (up.scrollTop + up.clientHeight < up.scrollHeight - 1) return false;
          }
        }
        return true;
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

/** Verify the title and close button share an inset with the body content and sit above it. */
async function sheetHeader(page: Page, testId: string) {
  const sheet = page.getByTestId(testId);
  const title = (await sheet.getByRole('heading', { level: 2 }).first().boundingBox())!;
  const close = (await sheet.getByRole('button', { name: 'Zavřít' }).boundingBox())!;
  const body = await sheet.locator('.hb-sheet-body').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const left = parseFloat(style.paddingLeft);
    const right = parseFloat(style.paddingRight);
    // a full-bleed photo may sit at the edge; the data column keeps its own inset
    const data = el.querySelector('.rc-review-data');
    const inset = data && left === 0 ? parseFloat(getComputedStyle(data).paddingLeft) : 0;
    return { x: box.x + left + inset, right: box.right - right - inset, y: box.y };
  });
  expect(Math.abs(title.x - body.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(close.x + close.width - body.right)).toBeLessThanOrEqual(1);
  expect(close.y + close.height).toBeLessThanOrEqual(body.y + 1);
  if (page.viewportSize()!.width === 1280) {
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeCloseTo(page.viewportSize()!.height - box.y - box.height, 0);
  }
}

/** The open item editor: name row on top, then quantity, unit, unit price and line price. */
async function itemFields(page: Page) {
  const sheet = page.getByTestId('rc-add');
  const name = (await sheet.getByLabel('Název').boundingBox())!;
  const [qty, unit, each, price] = await Promise.all(
    ['Množství', 'Jednotka', /^Cena za /, 'Cena řádku (Kč)'].map(
      async (label) => (await sheet.getByLabel(label).boundingBox())!,
    ),
  );
  expect(qty!.y).toBeGreaterThan(name.y + name.height);
  expect(qty!.y).toBe(unit!.y);
  expect(each!.y).toBe(price!.y);
  expect(qty!.x).toBeLessThan(unit!.x);
  expect(each!.x).toBeLessThan(price!.x);
  if (page.viewportSize()!.width === 1280) expect(unit!.y).toBe(price!.y);
  else expect(each!.y).toBeGreaterThan(qty!.y + qty!.height);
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

async function openList(page: Page, theme: string, scenario = 'full') {
  await page.goto(`/homebrain-uctenky?uctenky=${scenario}&theme=${theme}`);
  await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
}

// Long walks with many measurements on a dev server: only the total budget is larger.
test.describe.configure({ timeout: 90_000 });

/** Start → camera → read proposal; resolves when the sum check is shown. */
async function openReview(page: Page, theme: string) {
  await openList(page, theme);
  await page.getByRole('button', { name: /Přidat účtenku/ }).click();
  await expect(page.getByTestId('rc-start')).toBeVisible();
  await page.getByTestId('rc-camera-input').setInputFiles({
    name: 'uctenka.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(page.locator('.rc-check')).toContainText('Součet položek sedí');
}

for (const viewport of VIEWPORTS) {
  for (const theme of ['dark', 'light'] as const) {
    test(`seznam ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openList(page, theme);
      await settle(page);
      const title = page.getByRole('heading', { name: 'Účtenky' });
      await expect(title).toHaveCSS(
        'color',
        theme === 'dark' ? 'rgb(232, 235, 240)' : 'rgb(14, 17, 22)',
      );
      await textContrast(page.getByTestId('receipts'), true);
      await noOverflow(page);
      await targetAtLeast(page, /Přidat účtenku/);
      await targetAtLeast(page, 'Filtry');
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
      // shop marks are decorative and their initial stays readable on the fill
      await expect(page.locator('.rc-row .rc-mark').first()).toHaveAttribute('aria-hidden', 'true');
      await textContrast(page.locator('.rc-row .rc-mark'));
      const tabs = page.locator('.rc-tabs');
      const receiptsTab = (await tabs.boundingBox())!;
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranties')).toBeVisible();
      const warrantiesTab = (await tabs.boundingBox())!;
      expect(warrantiesTab.y).toBe(receiptsTab.y);
      expect(warrantiesTab.x).toBe(receiptsTab.x);
    });

    test(`detail ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openList(page, theme);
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
      await targetAtLeast(page, 'Fotka účtenky');
      await targetAtLeast(page, 'Další akce');
      await page.screenshot({
        path: `${SHOTS}/detail-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Další akce' }).click();
      await expect(page.getByRole('menuitem', { name: 'Smazat' })).toBeVisible();
      await textContrast(page.getByRole('menu'), true);
      const item = (await page.getByRole('menuitem', { name: 'Smazat' }).boundingBox())!;
      expect(item.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await page.getByRole('button', { name: 'Fotka účtenky' }).click();
      await expect(page.getByTestId('rc-viewer')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('rc-viewer')).toHaveCount(0);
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
      await openList(page, theme);
      await page.getByTestId('rc-row').nth(1).click();
      const code = page.getByTestId('rc-barcode');
      await expect(code).toBeVisible();
      expect(await code.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const number = page.getByTestId('rc-number');
      await expect(number).toContainText('09990012320261227012345');
      expect((await number.boundingBox())!.height, 'the number stays on one line').toBeLessThan(28);
      // the page clips its overflow, so noOverflow() does not see a card that is too wide
      const body = page.locator('.rc-dbody');
      expect(
        await body.evaluate((el) => {
          const pane = el.closest('.rc-detail-pane')!.getBoundingClientRect();
          return el.getBoundingClientRect().right - pane.right;
        }),
      ).toBeLessThanOrEqual(0.5);
      expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await settle(page);
      await page.screenshot({ path: `${SHOTS}/number-${viewport.width}-${theme}.png` });
      await code.click();
      await expect(page.getByTestId('rc-barcode-full')).toBeVisible();
      await expect(page.getByTestId('rc-barcode-full')).toContainText('Lidl');
      await overlayInside(page, 'rc-barcode-full');
      await settle(page);
      await textContrast(page.getByRole('dialog', { name: 'Čárový kód' }), true);
      await noOverflow(page);
      await page.screenshot({ path: `${SHOTS}/barcode-${viewport.width}-${theme}.png` });
    });

    test(`start ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openList(page, theme);
      await page.getByRole('button', { name: /Přidat účtenku/ }).click();
      await expect(page.getByTestId('rc-start')).toBeVisible();
      await settle(page);
      await overlayInside(page, 'rc-start');
      await textContrast(page.getByTestId('rc-start'), true);
      await noOverflow(page);
      for (const name of [/Vyfotit/, /Vybrat z galerie/, /Zadat ručně/]) {
        await targetAtLeast(page, name);
      }
      await page.screenshot({ path: `${SHOTS}/start-${viewport.width}-${theme}.png` });
    });

    test(`návrh po přečtení ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openReview(page, theme);
      const sheet = page.getByTestId('rc-add');
      await expect(sheet.getByRole('heading', { name: 'Zkontroluj účtenku' })).toBeVisible();
      await expect(sheet.getByTestId('rc-photo')).toBeVisible();
      await settle(page);
      await textContrast(sheet, true);
      await noOverflow(page);
      await overlayInside(page, 'rc-add');
      await sheetHeader(page, 'rc-add');
      await formClearsFooter(page, 'rc-add');
      await noClippedFormControls(page, 'rc-add');
      await targetAtLeast(page, 'Uložit účtenku');
      await targetAtLeast(page, 'Vyfotit znovu');
      await targetAtLeast(page, 'Odebrat fotku 1');
      await targetAtLeast(page, /Mouka hladká/);
      await page.screenshot({ path: `${SHOTS}/add-review-${viewport.width}-${theme}.png` });
      if (viewport.width === 1280) {
        // desktop: the photo sits left of the data and zoom grows the picture
        const photo = (await sheet.getByTestId('rc-photo').boundingBox())!;
        const data = (await sheet.locator('.rc-review-data').boundingBox())!;
        expect(photo.x + photo.width).toBeLessThan(data.x);
        // the controls sit below the picture, never over the printed total
        const view = (await sheet.locator('.rc-zoom').boundingBox())!;
        for (const part of ['.rc-zoom-tools', '.rc-pages']) {
          const box = (await sheet.locator(part).boundingBox())!;
          expect(view.y + view.height, part).toBeLessThanOrEqual(box.y);
        }
        const img = sheet.getByTestId('rc-photo').locator('.rc-zoom img');
        const before = (await img.boundingBox())!.width;
        await sheet.getByRole('button', { name: 'Přiblížit' }).click();
        await expect.poll(async () => (await img.boundingBox())!.width).toBeGreaterThan(before);
        await targetAtLeast(page, 'Přiblížit');
      }
      // the summary card opens every receipt field
      await sheet.locator('.rc-sum').click();
      for (const label of ['Obchod', 'Prodejna', 'Datum', 'Čas', 'Celkem (Kč)']) {
        await sheet.getByLabel(label).scrollIntoViewIfNeeded();
        await fieldFullyAboveFooter(page, 'rc-add', label);
      }
      await noClippedFormControls(page, 'rc-add');
      await sheet.getByRole('button', { name: 'Hotovo' }).click();
      await sheet.getByRole('button', { name: /Číslo a čárový kód/ }).click();
      for (const label of ['Číslo účtenky', 'Čárový kód', 'Typ kódu']) {
        await sheet.getByLabel(label).scrollIntoViewIfNeeded();
        await fieldFullyAboveFooter(page, 'rc-add', label);
      }
      // one item opens its inline editor
      await sheet.getByRole('button', { name: /Jogurt bílý/ }).click();
      await expect(sheet.getByLabel('Název')).toBeFocused();
      await itemFields(page);
      await sheet.getByLabel('Cena řádku (Kč)').fill('98,40');
      await expect(sheet.locator('.rc-check')).toContainText('Součet položek je o 9 Kč vyšší');
      await expect(sheet.getByRole('button', { name: 'Uložit i s rozdílem' })).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'Použít 89,40' })).toBeVisible();
      await sheet.getByRole('button', { name: 'Použít 89,40' }).scrollIntoViewIfNeeded();
      await fieldFullyAboveFooter(page, 'rc-add', 'Cena řádku (Kč)');
      await settle(page);
      await textContrast(sheet, true);
      await noOverflow(page);
      await targetAtLeast(page, 'Použít 89,40');
      await targetAtLeast(page, 'Nechat 98,40');
      await targetAtLeast(page, 'Odebrat položku');
      await page.screenshot({ path: `${SHOTS}/add-review-bad-${viewport.width}-${theme}.png` });
      await sheet.getByRole('button', { name: 'Použít 89,40' }).click();
      await expect(sheet.locator('.rc-check')).toContainText('Součet položek sedí');
      // full-screen photo: Escape closes only the viewer
      await page
        .getByRole('button', { name: 'Fotka na celou obrazovku' })
        .locator('visible=true')
        .first()
        .click();
      await expect(page.getByTestId('rc-viewer')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('rc-viewer')).toHaveCount(0);
      await expect(sheet).toBeVisible();
    });

    test(`ruční přidání ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openList(page, theme);
      await page.getByRole('button', { name: /Přidat účtenku/ }).click();
      await page.getByRole('button', { name: /Zadat ručně/ }).click();
      const sheet = page.getByTestId('rc-add');
      await expect(sheet.getByLabel('Celkem (Kč)')).toBeVisible();
      await expect(sheet.getByTestId('rc-photo')).toHaveCount(0);
      await settle(page);
      await noOverflow(page);
      await sheetHeader(page, 'rc-add');
      await formClearsFooter(page, 'rc-add');
      await noClippedFormControls(page, 'rc-add');
      await textContrast(sheet, true);
      await targetAtLeast(page, 'Uložit účtenku');
      await targetAtLeast(page, 'Přidat položku');
      await page.screenshot({ path: `${SHOTS}/add-manual-${viewport.width}-${theme}.png` });
      await sheet.getByRole('button', { name: /Nová položka/ }).click();
      await itemFields(page);
      await sheet.getByLabel('Cena řádku (Kč)').scrollIntoViewIfNeeded();
      await fieldFullyAboveFooter(page, 'rc-add', 'Cena řádku (Kč)');
      await noOverflow(page);
    });

    test(`úprava ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openList(page, theme);
      await page.getByTestId('rc-row').nth(1).click();
      await expect(page.getByTestId('rc-detail')).toContainText('Pivo Kozel');
      await page.getByRole('button', { name: 'Další akce' }).click();
      await page.getByRole('menuitem', { name: 'Upravit' }).click();
      const sheet = page.getByTestId('rc-add');
      await expect(sheet.getByRole('heading', { name: 'Upravit účtenku' })).toBeVisible();
      // the stored photo is shown and cannot be removed here
      await expect(sheet.getByTestId('rc-photo')).toBeVisible();
      await expect(sheet.getByRole('button', { name: /Odebrat fotku/ })).toHaveCount(0);
      await settle(page);
      await noOverflow(page);
      await sheetHeader(page, 'rc-add');
      await textContrast(sheet, true);
      await page.screenshot({ path: `${SHOTS}/edit-${viewport.width}-${theme}.png` });
    });

    test(`záruky ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranty').first()).toBeVisible();
      await settle(page);
      await noOverflow(page);
      await expect(page.getByRole('heading', { name: 'Brzy skončí' })).toBeVisible();
      await textContrast(page.getByTestId('rc-warranties'), true);
      await targetAtLeast(page, /Přidat záruku/);
      const overlap = await page.locator('[data-testid="rc-warranty"]').evaluateAll((rows) =>
        rows.some((row) => {
          const rem = row.querySelector('.rc-wr-rem')?.getBoundingClientRect();
          const main = row.querySelector('.rc-wr-main')?.getBoundingClientRect();
          if (!rem || !main) return true;
          return !(rem.left >= main.right || rem.right <= main.left);
        }),
      );
      expect(overlap).toBe(false);
      await page.screenshot({
        path: `${SHOTS}/warranties-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      await page.getByRole('button', { name: /Rychlovarná konvice/ }).click();
      const detail = page.getByTestId('rc-warranty-detail');
      await expect(detail).toContainText('SN-TEST-4421');
      await settle(page);
      await noOverflow(page);
      await textContrast(detail, true);
      await targetAtLeast(page, 'Upravit');
      await targetAtLeast(page, 'Další akce');
      await targetAtLeast(page, /Účtenka z nákupu/);
      await page.screenshot({
        path: `${SHOTS}/warranty-detail-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
      if (viewport.width === 360) {
        await expect(page.getByRole('radio', { name: 'Záruky' })).toBeHidden();
        await detail.getByRole('button', { name: 'Zpět' }).click();
        await expect(page.getByRole('button', { name: /Rychlovarná konvice/ })).toBeVisible();
      } else {
        const list = (await page.locator('.rc-warr .rc-list-pane').boundingBox())!;
        const box = (await detail.boundingBox())!;
        expect(list.x + list.width).toBeLessThan(box.x);
      }
    });

    test(`formulář záruky ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await page.getByRole('radio', { name: 'Záruky' }).click();
      await expect(page.getByTestId('rc-warranty').first()).toBeVisible();
      await page.getByRole('button', { name: /Přidat záruku/ }).click();
      const form = page.getByTestId('rc-warranty-form');
      await expect(form).toBeVisible();
      await settle(page);
      await noOverflow(page);
      await sheetHeader(page, 'rc-warranty-form');
      await textContrast(form, true);
      await formClearsFooter(page, 'rc-warranty-form');
      await noClippedFormControls(page, 'rc-warranty-form');
      await targetAtLeast(page, 'Uložit záruku');
      await targetAtLeast(page, 'Vyfotit doklad');
      await page.getByTestId('rc-warranty-camera-input').setInputFiles({
        name: 'zaruka.png',
        mimeType: 'image/png',
        buffer: PNG,
      });
      await expect(form.getByTestId('rc-photo')).toBeVisible();
      await expect(form.getByText('Konec záruky na dokladu není – doplňte datum.')).toBeVisible();
      await expect(form.getByLabel('Konec záruky')).toHaveValue('');
      await settle(page);
      await noOverflow(page);
      await sheetHeader(page, 'rc-warranty-form');
      await formClearsFooter(page, 'rc-warranty-form');
      await textContrast(form, true);
      await page.screenshot({ path: `${SHOTS}/warranty-form-${viewport.width}-${theme}.png` });
    });

    test(`prázdný stav ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=empty&theme=${theme}`);
      await expect(page.getByText('Zatím žádné účtenky')).toBeVisible({ timeout: 20_000 });
      await settle(page);
      await noOverflow(page);
      await textContrast(page.getByTestId('receipts'), true);
      await targetAtLeast(page, 'Přidat první účtenku');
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
      await textContrast(page.getByTestId('receipts'), true);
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

test('klávesnice v kontrole účtenky', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openReview(page, 'light');
  const sheet = page.getByTestId('rc-add');
  await sheet.getByRole('button', { name: /Máslo/ }).focus();
  await page.keyboard.press('Enter');
  await expect(sheet.getByLabel('Název')).toBeFocused();
  await sheet.getByLabel('Množství').fill('3');
  await expect(sheet.getByLabel('Cena řádku (Kč)')).toHaveValue('91,80');
  await sheet.getByRole('button', { name: 'Nechat 91,80' }).focus();
  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('button', { name: /Máslo/ })).toBeFocused();
  // the line price stayed, so the sum still matches and the row is not flagged
  await expect(sheet.locator('.rc-check')).toContainText('Součet položek sedí');
  await expect(sheet.getByRole('button', { name: /Máslo/ })).not.toHaveAttribute('data-flag');
  await expect(sheet.getByRole('button', { name: /Máslo/ })).toContainText('3 ks');
});
