import { expect, test } from '@playwright/test';

// Živý katalog komponent (apps/panel/catalog.html) – jen dev, ale musí se vykreslit bez chyb.
test('katalog: všechny sdílené prvky, tokeny a oznámení naživo', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/catalog.html');
  await expect(page.getByRole('heading', { name: 'Katalog prvků a komponent' })).toBeVisible();
  const components = page.getByTestId('cat-component');
  expect(await components.count()).toBeGreaterThanOrEqual(13);
  for (const name of [
    'Toast',
    'SaveState',
    'Card',
    'Pill',
    'Sparkline',
    'ErrorState',
    'Skeleton',
    'ConfirmDialog',
  ]) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  // Tokeny se čtou z computed style v obou tématech.
  const value = page.locator('#colors .cat-pane[data-theme="dark"] .cat-val').first();
  await expect(value).not.toHaveText('—');
  await page.getByTestId('cat-toast-stack').click();
  await expect(page.locator('.cat-toaster [data-testid="hb-toast"]')).toHaveCount(3);
  expect(await page.locator('html').evaluate((root) => root.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  expect(errors).toEqual([]);
});

test('oznámení: všechny tóny v obou motivech, bez pohybu a bez čtení náhledů', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/catalog.html');
  const matrix = page.locator('#notifications');
  const labels = ['Informace', 'V pořádku', 'Upozornění', 'Kritické'];
  for (const theme of ['light', 'dark']) {
    const pane = matrix.locator(`[data-theme="${theme}"]`);
    for (const placement of ['.hb-toast', '.hb-inline', '[role="region"]']) {
      await expect(pane.locator(placement + ' .hb-notice-label')).toHaveText(labels);
    }
  }
  await expect(page.locator('[data-hb-live]')).toHaveText(['', '']);
  const trigger = page.getByRole('button', { name: 'notify.show · Upozornění' });
  await trigger.click();
  await trigger.click();
  const toast = page.locator('.cat-toaster .hb-toast');
  await expect(toast).toHaveCount(1);
  await expect(page.locator('[data-hb-live="polite"]')).toHaveText(
    'Upozornění. Část dat se nepřenesla',
  );
  await expect(toast).toHaveCSS('animation-name', 'none');
  await expect(toast).toHaveCSS('transition-duration', '0s');
  await toast.getByRole('button', { name: 'Zavřít oznámení' }).click();
  await expect(toast).toHaveCount(0);
  await expect(matrix.getByRole('region')).toHaveCount(8);
});
