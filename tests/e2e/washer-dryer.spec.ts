import { expect, test } from '@playwright/test';

/** Verify the read-only laundry display, notices and shared icon art on synthetic data. */
test('Pračka a sušička v Energii, na Dnes a v katalogu', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'velikosti nastavuje test');
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date('2026-10-31T14:22:00+01:00'));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const washer = page.getByTestId('energy-appliance-washer');
  const dryer = page.getByTestId('energy-appliance-dryer');
  for (const [scene, washerState, dryerState] of [
    ['idle', 'idle', 'idle'],
    ['washer-running', 'running', 'idle'],
    ['dryer-running', 'idle', 'running'],
    ['unavailable', 'unknown', 'unknown'],
  ] as const) {
    await page.goto(`/homebrain-energie?laundry=${scene}`);
    await expect(washer).toHaveAttribute('data-state', washerState, { timeout: 20_000 });
    await expect(dryer).toHaveAttribute('data-state', dryerState);
    for (const [slot, row, state] of [
      ['washer', washer, washerState],
      ['dryer', dryer, dryerState],
    ] as const) {
      await expect(row.locator('svg[width="28"][data-detail="simple"]')).toBeVisible();
      await expect(row.locator('[aria-label^="Výkon teď"]')).toHaveAttribute('aria-label', / kW$/);
      if (state === 'running') {
        const flow = page.getByTestId(`energy-flow-consumer-${slot}`);
        await expect(flow.locator('svg[data-detail="simple"][data-state="running"]')).toBeVisible();
      }
    }
  }
  await expect(washer).toContainText('Bez dat');
  await page.goto('/homebrain-energie');
  await expect(page.getByTestId('energy-appliances')).toBeVisible();
  await expect(washer).toHaveCount(0);

  const laundryNotices = async () => {
    await expect(page.getByText('Pračka doprala', { exact: true })).toBeVisible();
    await expect(page.getByText('Sušička dosušila', { exact: true })).toBeVisible();
    await expect(page.getByText(/Program doběhl ve 14:09.*Prádlo můžeš vyndat\.$/)).toBeVisible();
  };
  for (const width of [360, 390, 800, 1280]) {
    await page.setViewportSize({ width, height: width <= 390 ? 800 : 900 });
    for (const theme of width === 390 || width === 1280 ? ['light', 'dark'] : ['light']) {
      const query = `theme=${theme}&laundry=finished&dishwasher=idle&pvwatch=ok`;
      await page.goto(`/homebrain-energie?${query}`);
      const card = page.getByTestId('energy-appliances');
      await expect(card.getByRole('listitem')).toHaveCount(6);
      await expect(card.getByRole('button')).toHaveCount(0);
      await expect(washer).toContainText('Dokončeno ve 14:05');
      await expect(dryer).toContainText('Dokončeno ve 14:09');
      await expect(washer).toContainText('% dne');
      expect(await card.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(
        await card.evaluate((node) => node.clientWidth),
      );
      if (width !== 390 && width !== 1280) continue;
      await page.screenshot({
        path: info.outputPath(`energie-${width}-${theme}.png`),
        fullPage: true,
      });
      await card.screenshot({ path: info.outputPath(`spotrebice-${width}-${theme}.png`) });
      await page.goto(`/homebrain-dnes?${query}`);
      await laundryNotices();
      await page.screenshot({
        path: info.outputPath(`dnes-${width}-${theme}.png`),
        fullPage: true,
      });
    }
  }

  await page.goto(
    '/homebrain-kiosk?session=kiosk&role=kiosk&laundry=finished&dishwasher=idle&pvwatch=ok',
  );
  await laundryNotices();

  await page.goto('/catalog.html#device-icon-state');
  for (const theme of ['light', 'dark']) {
    const gallery = page
      .locator(`#device-icon-state [data-theme="${theme}"]`)
      .getByTestId('laundry-icon-states');
    for (const size of [24, 28, 40, 96]) {
      const detail = size <= 32 ? 'simple' : 'full';
      await expect(gallery.locator(`svg[width="${size}"][data-detail="${detail}"]`)).toHaveCount(4);
    }
    const drum = gallery.locator('[data-anim="spin"]').first();
    await expect(drum).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(drum).toHaveCSS('animation-name', 'hb-dev-tumble');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gallery.screenshot({ path: info.outputPath(`katalog-${theme}.png`) });
  }
});
