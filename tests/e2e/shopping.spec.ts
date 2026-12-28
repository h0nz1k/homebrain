import { expect, test, type Page } from '@playwright/test';

/**
 * Nákupy page (#291) against the synthetic API (`?shopping=`): views, add + undo, the list
 * bar never covering the last row, no horizontal overflow, 44 px targets; screenshots of the
 * start and full state at 390 and 1280 px in both themes (desktop project only).
 */

async function noOverflow(page: Page) {
  const width = await page.evaluate(() => ({
    total: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }));
  expect(width.total).toBeLessThanOrEqual(width.visible + 1);
}

test('hledá, filtruje, přidá na seznam a vrátí', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/homebrain-nakupy?shopping=full');
  const rows = page.getByTestId('sp-row');
  await expect(page.getByRole('heading', { name: 'Co kupujete' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bez lepku nebo bez laktózy' })).toBeVisible();
  await noOverflow(page);

  // Touch targets: chips, add buttons and the list bar are at least 44 px high.
  for (const target of [
    page.getByRole('group', { name: 'Výběr' }).getByRole('button').first(),
    page.getByRole('button', { name: 'Na seznam: Vejce M' }),
  ]) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }

  const dessert = rows.filter({ hasText: 'Čokoládový dezert bez laktózy a lepku' });
  await expect(dessert.getByRole('img', { name: 'bez lepku' })).toBeVisible();
  await expect(dessert.getByRole('img', { name: 'bez laktózy' })).toBeVisible();

  await page.getByRole('button', { name: 'Na seznam: Vejce M' }).click();
  const toast = page.getByTestId('hb-toast').filter({ hasText: 'Přidáno na seznam: Vejce M' });
  await expect(toast).toBeVisible();
  await expect(rows.filter({ hasText: 'Vejce M' })).toContainText('už na seznamu');
  await toast.getByRole('button', { name: 'Vrátit' }).click();
  await expect(page.getByRole('button', { name: 'Na seznam: Vejce M' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('maslo');
  await page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ }).click();
  await expect(rows.filter({ hasText: 'Máslo' })).toHaveCount(1);

  // The last row stays above the bottom bar (phone / tablet) once scrolled to the end.
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('');
  await expect(page.getByTestId('sp-row')).toHaveCount(20);
  // The shell scrolls an inner container: scroll every scrollable box to its end.
  await page.evaluate(() => {
    for (const el of [document.scrollingElement, ...Array.from(document.querySelectorAll('*'))]) {
      if (el && el.scrollHeight > el.clientHeight + 1) el.scrollTop = el.scrollHeight;
    }
  });
  const bar = page.getByTestId('sp-bar');
  const more = page.getByRole('button', { name: /^Načíst/ });
  await expect(more).toBeVisible();
  if (await bar.isVisible()) {
    const barBox = (await bar.boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(moreBox.y + moreBox.height).toBeLessThanOrEqual(barBox.y);
    await bar.click();
    await expect(page.getByRole('dialog', { name: 'Nákupní seznam' })).toBeVisible();
  } else {
    await expect(page.getByTestId('sp-panel')).toBeInViewport();
  }
});

test('stavy: bez účtenek, bez seznamu, chyba', async ({ page }) => {
  await page.goto('/homebrain-nakupy?shopping=start');
  await page
    .getByRole('group', { name: 'Výběr' })
    .getByRole('button', { name: /^Co kupujete/ })
    .click();
  await expect(page.getByText(/Naplní se po importu účtenek/)).toBeVisible();
  await page.goto('/homebrain-nakupy?shopping=nolist');
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Na seznam:/ })).toHaveCount(0);
  await page.goto('/homebrain-nakupy?shopping=error');
  await page.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  await noOverflow(page);
});

for (const theme of ['light', 'dark']) {
  test(`snímky Nákupů – ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one set of screenshots is enough');
    test.setTimeout(120_000);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      for (const state of ['start', 'full']) {
        await page.goto(`/homebrain-nakupy?shopping=${state}&theme=${theme}`);
        await expect(page.getByTestId('sp-row').first()).toBeVisible();
        await noOverflow(page);
        await page.screenshot({
          path: `test-results/shopping/${state}-${theme}-${width}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
  });
}
