import { expect, test } from '@playwright/test';

test('ruční akce doku vyžaduje potvrzení a zobrazí stav u tlačítka', async ({ page }) => {
  await page.goto('/homebrain-roboti?robots=docked');
  const dock = page.getByTestId('robots-dock-actions');
  const dust = dock.getByRole('button', { name: 'Vysypat prach' });
  await expect(dust).toBeEnabled();
  await expect(dock.getByRole('button', { name: 'Umýt mop' })).toBeEnabled();
  await expect(dock.getByRole('button', { name: 'Sušit mop Zapnout' })).toBeEnabled();

  await dust.click();
  const confirm = page.getByRole('dialog', { name: 'Vysypat prach?' });
  await expect(confirm.getByText('Dok vysype prachovou nádobku robota.')).toBeVisible();
  await confirm.getByRole('button', { name: 'Odeslat' }).click();
  await expect(dock.getByRole('status')).toHaveText('Příkaz odeslán.');

  const stop = dock.getByRole('button', { name: 'Vysypává… Zastavit' });
  await expect(stop).toBeEnabled();
  await stop.click();
  await expect(confirm).toHaveCount(0);
  const stopConfirm = page.getByRole('dialog', { name: 'Zastavit?' });
  await expect(stopConfirm.getByText('Dok zastaví vysypávání prachu.')).toBeVisible();
  await stopConfirm.getByRole('button', { name: 'Odeslat' }).click();
  await expect(dust).toBeEnabled();
  await expect(dock.getByRole('status')).toHaveText('Příkaz odeslán.');
});

for (const theme of ['light', 'dark']) {
  for (const [width, height] of [
    [360, 800],
    [800, 1280],
    [1280, 900],
  ] as const) {
    test(`snímky akcí doku ${theme} ${width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Snímky se pořizují jednou.');
      await page.setViewportSize({ width, height });
      const dock = page.getByTestId('robots-dock-actions');
      for (const [scenario, state] of [
        ['docked', 'pripraveno'],
        ['washing', 'bezi'],
        ['dock-error', 'neaktivni'],
      ] as const) {
        await page.goto(`/homebrain-roboti?robots=${scenario}&theme=${theme}`);
        await expect(dock).toBeVisible();
        const wash = dock.getByTestId('robots-dock_mop_washing');
        const largest = width >= 800;
        if (largest) expect((await wash.boundingBox())!.height).toBeGreaterThanOrEqual(48);
        if (scenario === 'washing') await expect(wash).toHaveText('Pere mop…Zastavit');
        if (scenario === 'dock-error') {
          await expect(wash).toBeDisabled();
          await expect(wash).toHaveAccessibleDescription('Nejdřív vyřeš chybu doku');
          const contrast = await wash.evaluate((button) => {
            const style = getComputedStyle(button);
            const luminance = (color: string) => {
              const channels = color
                .match(/\d+/g)!
                .slice(0, 3)
                .map((value) => {
                  const channel = Number(value) / 255;
                  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
                });
              return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
            };
            const text = luminance(style.color);
            const background = luminance(style.backgroundColor);
            return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
          });
          expect(contrast).toBeGreaterThanOrEqual(4);
        }
        await page.evaluate(() => document.fonts.ready);
        await dock.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `test-results/robots-dock-actions/${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      }
    });
  }
}
