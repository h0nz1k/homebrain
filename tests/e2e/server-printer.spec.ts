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
  const trend = card.getByTestId('server-printer-trend');
  await expect(trend.getByRole('img')).toHaveCSS('height', '160px');
  const startLabel = trend.locator('.srv-chart-times > :first-child');
  expect(await startLabel.evaluate((label) => getComputedStyle(label, '::before').content)).toBe(
    '"před 30 dny"',
  );
  await expect(card.getByText('142', { exact: true })).toBeVisible();
  await expect(card.getByRole('meter')).toHaveCount(4);
  await expect(card.locator('.srv-printer-toners [data-warning]')).toHaveText(/Azurová/);
  await expect(card.locator('.srv-printer-head')).toHaveCSS('align-items', 'center');
  const counts = card.locator('.srv-printer-counts');
  const monthlyCount = counts.locator('[data-wide]');
  await expect(monthlyCount).toBeVisible();
  await expect(counts.locator(':scope > div:not([data-wide])')).toHaveCount(4);
  const viewport = page.viewportSize()!;
  // The tile click starts a smooth scroll to the card, so separate boundingBox() calls can see
  // different scroll offsets. One evaluate reads every rect in the same frame, relative to the grid.
  const measureCounts = () =>
    counts.evaluate((grid) => {
      const origin = grid.getBoundingClientRect();
      const rect = (el: Element) => {
        const box = el.getBoundingClientRect();
        return { x: box.x - origin.x, y: box.y - origin.y, width: box.width };
      };
      return {
        width: origin.width,
        tiles: Array.from(grid.querySelectorAll(':scope > div'), (tile) => ({
          ...rect(tile),
          wide: tile.hasAttribute('data-wide'),
        })),
        monthlyValue: rect(grid.querySelector('[data-wide] dd')!),
      };
    });
  for (const width of [viewport.width, 390]) {
    await page.setViewportSize({ width, height: viewport.height });
    const grid = await measureCounts();
    const monthly = grid.tiles.find((tile) => tile.wide)!;
    if (width >= 1280) {
      // Desktop: five equal tiles fill the row, the 30-day one is no longer full width.
      expect(monthly.width).toBeLessThan(grid.width * 0.4);
      expect(grid.tiles).toHaveLength(5);
      for (const tile of grid.tiles) {
        expect(Math.abs(tile.width - (grid.width - 4 * 8) / 5)).toBeLessThan(1);
        expect(tile.y).toBeCloseTo(monthly.y, 0);
      }
      const last = grid.tiles.at(-1)!;
      expect(last.x + last.width).toBeCloseTo(grid.width, 0);
      continue;
    }
    if (width > 390) continue;
    expect(monthly.width).toBeCloseTo(grid.width, 1);
    expect(grid.monthlyValue.x + grid.monthlyValue.width).toBeGreaterThan(grid.width * 0.75);
  }
  // Magenta and yellow share a level here, cyan does not: only the pair is called out.
  await expect(trend.locator('.srv-chart-note')).toHaveText(
    /^Purpurová a Žlutá: shodně \d+\u00a0%$/,
  );
  await page.setViewportSize(viewport);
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
      const trend = card.getByTestId('server-printer-trend');
      await expect(trend).toBeVisible();
      const cyan = trend.locator('[data-supply-color="cyan"] polyline');
      const magenta = trend.locator('[data-supply-color="magenta"] polyline');
      const yellow = trend.locator('[data-supply-color="yellow"] polyline');
      const points = await cyan.getAttribute('points');
      expect(points).toBeTruthy();
      await expect(magenta).toHaveAttribute('points', points!);
      await expect(yellow).toHaveAttribute('points', points!);
      await expect(cyan).toHaveCSS('stroke-dasharray', 'none');
      await expect(magenta).toHaveCSS('stroke-dasharray', '8px, 16px');
      await expect(magenta).toHaveCSS('stroke-dashoffset', '0px');
      await expect(yellow).toHaveCSS('stroke-dasharray', '8px, 16px');
      await expect(yellow).toHaveCSS('stroke-dashoffset', '-8px');
      await expect(trend.locator('.srv-chart-note')).toHaveText(
        /^Azurová, Purpurová a Žlutá: shodně \d+\u00a0%$/,
      );
      const counts = card.locator('.srv-printer-counts');
      const countsBox = await counts.boundingBox();
      const monthlyBox = await counts.locator('[data-wide]').boundingBox();
      if (width === 390) expect(monthlyBox!.width).toBeCloseTo(countsBox!.width, 1);
      else expect(monthlyBox!.width).toBeLessThan(countsBox!.width * 0.4);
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
      const idle = matrix.locator('svg[data-state="idle"][width="24"]');
      const running = matrix.locator('svg[data-state="running"][width="24"]');
      await expect(running).toHaveAttribute('data-detail', 'simple');
      const paper = running.locator('[data-anim="paper"]');
      await expect(paper).toHaveCSS('animation-name', 'none');
      await expect(idle.locator('[data-anim="paper"]')).toHaveCount(0);
      const idleDotFill = await idle.locator('.hb-dev-printer-dot').evaluate((dot) => {
        return getComputedStyle(dot).fill;
      });
      await expect(running.locator('.hb-dev-printer-dot')).not.toHaveCSS('fill', idleDotFill);
      const runningDotBox = await running.locator('.hb-dev-printer-dot').boundingBox();
      expect(runningDotBox!.width).toBeGreaterThanOrEqual(4);
      for (const size of [40, 64]) {
        const detailed = (state: string) =>
          matrix.locator(`svg[data-state="${state}"][width="${size}"]`);
        const badge = detailed('running').locator('[data-badge="running"] circle');
        const errorBadge = detailed('error').locator('[data-badge="error"] circle').first();
        await expect(badge).toBeVisible();
        const badgeFill = await badge.evaluate((circle) => getComputedStyle(circle).fill);
        await expect(errorBadge).not.toHaveCSS('fill', badgeFill);
        expect((await badge.boundingBox())!.width).toBeGreaterThanOrEqual(7);
        await expect(detailed('idle').locator('[data-badge]')).toHaveCount(0);
        await expect(detailed('error').locator('[data-badge="running"]')).toHaveCount(0);
      }
      await expect(running.locator('[data-badge="running"]')).toHaveCount(0);
      await matrix.screenshot({ path: `test-results/printer/katalog-${theme}.png` });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(paper).toHaveCSS('animation-name', 'hb-dev-paper');
      await page.emulateMedia({ reducedMotion: 'reduce' });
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
