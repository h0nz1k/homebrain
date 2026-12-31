import { expect, test } from '@playwright/test';

/**
 * Screenshots of the Nákupy allergen icons and the editable list (#302). Runs in one
 * Playwright project and only when HB_SHOTS is set; files stay outside the repo.
 */
const SHOTS = process.env.HB_SHOTS;

test.describe('snímky alergenů a seznamu', () => {
  test.skip(!SHOTS, 'HB_SHOTS není nastavené');

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [360, 800, 1280]) {
      test(`snímky ${theme} ${width}`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'one project');
        test.setTimeout(90_000);
        await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
        await page.goto(`/homebrain-nakupy?shopping=full&theme=${theme}`);
        await expect(page.getByTestId('sp-row').first()).toBeVisible();
        await page.screenshot({
          path: `${SHOTS}/offers-${theme}-${width}.png`,
          animations: 'disabled',
        });

        await page
          .getByRole('group', { name: 'Výběr' })
          .getByRole('button', { name: /^Vše/ })
          .click();
        await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('tofu');
        await page
          .getByTestId('sp-row')
          .filter({ hasText: 'Tofu natural' })
          .getByRole('button', { name: 'Tofu natural: obsahuje sóju' })
          .click();
        await expect(page.getByTestId('sp-marks-sheet')).toBeVisible();
        await page.screenshot({
          path: `${SHOTS}/sheet-${theme}-${width}.png`,
          animations: 'disabled',
        });
        await page.getByRole('button', { name: 'Zavřít' }).click();

        const bar = page.getByTestId('sp-bar');
        if (await bar.isVisible()) await bar.click();
        const root =
          width < 900
            ? page.getByRole('dialog', { name: 'Nákupní seznam' })
            : page.getByTestId('sp-panel');
        await expect(root.getByRole('button', { name: /Posunout Mléko/ })).toBeVisible();
        await page.screenshot({
          path: `${SHOTS}/list-manual-${theme}-${width}.png`,
          animations: 'disabled',
        });

        await root.getByRole('button', { name: 'Mléko', exact: true }).click();
        await expect(root.getByRole('textbox', { name: 'Upravit položku' })).toBeVisible();
        await page.screenshot({
          path: `${SHOTS}/list-edit-${theme}-${width}.png`,
          animations: 'disabled',
        });
        await root.getByRole('button', { name: 'Zrušit' }).click();

        await root.getByRole('button', { name: 'A–Z' }).click();
        await page.screenshot({
          path: `${SHOTS}/list-az-${theme}-${width}.png`,
          animations: 'disabled',
        });

        await root.getByText(/Koupeno/).click();
        await expect(root.getByRole('button', { name: 'Máslo', exact: true })).toBeVisible();
        await page.screenshot({
          path: `${SHOTS}/list-done-${theme}-${width}.png`,
          animations: 'disabled',
        });
      });
    }
  }
});
