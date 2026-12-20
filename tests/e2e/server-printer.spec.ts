import { expect, test } from '@playwright/test';

test('IPP karta, historie a varování v souhrnu', async ({ page }) => {
  await page.goto('/homebrain-server?server=printer-low');
  const card = page.getByTestId('server-printer-card');
  await expect(page.getByTestId('server-headline')).toHaveText('Dochází toner: Azurová (8\u00a0%)');
  const tile = page.getByTestId('server-device-tile-printer');
  await expect(tile).toContainText('Tiskne');
  await expect(tile).toContainText('Azurová 8\u00a0%');
  await tile.click();
  await expect(card).toBeFocused();
  await expect(card.getByTestId('server-printer-trend')).toBeVisible();
  await expect(card.getByText('142', { exact: true })).toBeVisible();
  await expect(card.getByRole('meter')).toHaveCount(4);
  await card.getByText('Podrobnosti').click();
  await expect(card.getByText('…0001')).toBeVisible();
  await expect(card.getByText('printer.example')).toBeVisible();
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

for (const width of [390, 1280]) {
  for (const theme of ['dark', 'light']) {
    test(`snímek tiskárny ${width} px (${theme})`, async ({ page }, testInfo) => {
      test.skip(
        (!process.env['CI'] && process.env['HB_PRINTER_SCREENSHOTS'] !== '1') ||
          testInfo.project.name !== 'desktop',
      );
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`/homebrain-server?server=printer-ok&theme=${theme}`);
      const card = page.getByTestId('server-printer-card');
      await expect(card.getByTestId('server-printer-trend')).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `test-results/printer/server-${width}-${theme}.png`,
        animations: 'disabled',
      });
    });
  }
}

test('snímek varování na 390 px', async ({ page }, testInfo) => {
  test.skip(
    (!process.env['CI'] && process.env['HB_PRINTER_SCREENSHOTS'] !== '1') ||
      testInfo.project.name !== 'desktop',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-server?server=printer-low&theme=light');
  const card = page.getByTestId('server-printer-card');
  await expect(card.getByTestId('server-printer-trend')).toBeVisible();
  await card.screenshot({
    path: 'test-results/printer/dochazi-toner-390-light.png',
    animations: 'disabled',
  });
});

test('snímky katalogu tiskárny v obou motivech', async ({ browser, baseURL }, testInfo) => {
  test.skip(
    (!process.env['CI'] && process.env['HB_PRINTER_SCREENSHOTS'] !== '1') ||
      testInfo.project.name !== 'desktop',
  );
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  try {
    await page.goto('/catalog.html');
    for (const theme of ['dark', 'light']) {
      const matrix = page
        .locator(`#device-icon-state [data-theme="${theme}"]`)
        .getByTestId('printer-icon-states');
      await expect(matrix.locator('svg[data-kind="printer"]')).toHaveCount(12);
      await matrix.screenshot({ path: `test-results/printer/katalog-${theme}.png` });
      const full = page.locator(
        `#device-icon [data-theme="${theme}"] svg[data-kind="printer"][width="64"]`,
      );
      await full.evaluate((icon: SVGElement) => {
        icon.style.width = '256px';
        icon.style.height = '256px';
      });
      await full.screenshot({ path: `test-results/printer/ikona-4x-${theme}.png` });
    }
  } finally {
    await context.close();
  }
});
