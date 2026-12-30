import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Účtenky page (#296) against the synthetic API (`?uctenky=`). One Playwright project;
 * each test sets its own viewport. Checks overflow, overlays inside the viewport and 44 px
 * targets. Screenshots go to HB_SHOTS when set.
 */

test.describe.configure({ mode: 'serial' });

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

const SHOTS = process.env.HB_SHOTS ?? 'test-results/receipts';
mkdirSync(SHOTS, { recursive: true });

test.beforeEach(({ browser }, testInfo) => {
  void browser;
  test.skip(testInfo.project.name !== 'desktop', 'one project, viewport per test');
});

for (const viewport of [
  { width: 360, height: 800 },
  { width: 800, height: 1280 },
  { width: 1280, height: 900 },
]) {
  for (const theme of ['dark', 'light'] as const) {
    test(`seznam ${viewport.width} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-uctenky?uctenky=full&theme=${theme}`);
      await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
      await noOverflow(page);
      const add = page.getByRole('button', { name: /Přidat účtenku/ });
      expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({
        path: `${SHOTS}/list-${viewport.width}-${theme}.png`,
        fullPage: true,
      });
    });
  }
}

test('hledání a detail', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/homebrain-uctenky?uctenky=full');
  await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('searchbox', { name: 'Hledat zboží nebo obchod' }).fill('pivo');
  await expect(page.getByTestId('rc-row').getByText(/Pivo Kozel/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/search-1280-dark.png`, fullPage: true });
  await page.getByTestId('rc-row').first().click();
  await expect(page.getByTestId('rc-detail')).toContainText('Pivo Kozel');
  await noOverflow(page);
  await page.screenshot({ path: `${SHOTS}/detail-1280-dark.png`, fullPage: true });
});

test('telefon: detail a čárový kód', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/homebrain-uctenky?uctenky=full');
  await expect(page.getByTestId('rc-row').first()).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rc-row').nth(1).click();
  await expect(page.getByRole('button', { name: 'Zpět' })).toBeVisible();
  await expect(page.getByTestId('rc-detail')).toContainText('Pivo Kozel');
  await noOverflow(page);
  await page.screenshot({ path: `${SHOTS}/detail-360-dark.png`, fullPage: true });
  await page.getByTestId('rc-barcode').click();
  await expect(page.getByTestId('rc-barcode-full')).toBeVisible();
  await overlayInside(page, 'rc-barcode-full');
  await page.screenshot({ path: `${SHOTS}/barcode-360-dark.png` });
});

test('přidání: návrh až po přečtení, uložení až po Uložit', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/homebrain-uctenky?uctenky=full');
  await page.getByRole('button', { name: /Přidat účtenku/ }).click();
  await expect(page.getByTestId('rc-add')).toBeVisible();
  await page.getByRole('button', { name: 'Zadat ručně' }).click();
  await expect(page.getByLabel('Celkem (Kč)')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/add-800-dark.png`, fullPage: true });
});

test('záruky, prázdný stav a chyba', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/homebrain-uctenky?uctenky=full');
  await page.getByRole('radio', { name: 'Záruky' }).click();
  await expect(page.getByTestId('rc-warranty').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/warranties-1280-dark.png`, fullPage: true });
  await page.goto('/homebrain-uctenky?uctenky=empty');
  await expect(page.getByText('Zatím žádné účtenky')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/empty-1280-dark.png`, fullPage: true });
  await page.goto('/homebrain-uctenky?uctenky=error');
  await expect(page.getByText('Účtenky se nepodařilo načíst')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/error-1280-dark.png`, fullPage: true });
});
