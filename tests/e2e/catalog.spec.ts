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
    'DisclosureStrip',
  ]) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  // Hodnocení (#273): stavy v obou tématech, barva z vlastního tokenu, ne z --hb-warn.
  for (const theme of ['light', 'dark']) {
    const pane = page.locator(`#rating [data-theme="${theme}"]`);
    await expect(pane.getByRole('img', { name: 'Hodnocení 3,5 z 5' })).toHaveCount(3);
    const fill = await pane
      .locator('.hb-rating-star-f')
      .first()
      .evaluate((el) => getComputedStyle(el).fill);
    const warn = await pane.evaluate((el) => {
      const probe = el.appendChild(document.createElement('span'));
      probe.style.color = 'var(--hb-warn)';
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(fill).not.toBe('');
    expect(fill).not.toBe(warn);
    const input = page.locator(`#rating-input [data-theme="${theme}"]`);
    // busy blocks the five stars and Smazat
    await expect(input.locator('[aria-busy="true"] button[disabled]')).toHaveCount(6);
  }
  const strip = page.locator('#disclosure-strip [data-theme="light"]').getByRole('button');
  await expect(strip).toHaveAttribute('aria-expanded', 'false');
  await strip.click();
  await expect(strip).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.locator('#disclosure-strip [data-theme="light"]').getByText('Cílová teplota 12 °C'),
  ).toBeVisible();
  for (const sheet of await page.getByTestId('coffee-maker-icon-states').all()) {
    await expect(sheet.locator('[data-detail="simple"]')).toHaveCount(3);
    await expect(sheet.locator('[data-detail="full"]')).toHaveCount(3);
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

test('ikony chuti v katalogu: všechny čtyři a bez přetečení na 360 px', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-s21', 'jen telefon 360 px');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/catalog.html');
  const icons = page.locator('#icon');
  for (const name of ['bean', 'chocolate', 'citrus', 'sugar'])
    await expect(icons.getByRole('img', { name, exact: true }).first()).toBeVisible();
  expect(await page.locator('html').evaluate((root) => root.scrollWidth)).toBeLessThanOrEqual(360);
});
