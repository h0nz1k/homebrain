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

  await page.goto('/homebrain-roboti?robots=default');
  const reason = 'Robot není v doku';
  await expect(
    page.getByTestId('robots-maint-dock').getByText(reason, { exact: true }),
  ).toHaveCount(1);
  await expect(dust).toBeDisabled();
  await expect(dust).toHaveAccessibleDescription(reason);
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
      const dry = dock.getByTestId('robots-dock_mop_drying');
      let enabledColor = '';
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
        if (scenario === 'docked') {
          enabledColor = await dry.evaluate((button) => getComputedStyle(button).color);
        }
        if (scenario === 'washing') {
          await expect(wash).toHaveText('Pere mop…Zastavit');
          await expect(wash).toBeEnabled();
          await expect(wash).toHaveAccessibleDescription('');
          await expect(dry).toHaveAccessibleDescription('Dok právě pracuje');
        }
        if (scenario === 'dock-error') {
          const reason = 'Nejdřív vyřeš chybu doku';
          await expect(
            page.getByTestId('robots-maint-dock').getByText(reason, { exact: true }),
          ).toHaveCount(1);
          const buttons = dock.getByRole('button');
          await expect(buttons).toHaveCount(3);
          for (const button of await buttons.all()) {
            await expect(button).toBeDisabled();
            await expect(button).toHaveAccessibleDescription(reason);
            await expect(button).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
          }
          const disabledColor = await dry.evaluate((button) => getComputedStyle(button).color);
          expect(disabledColor).not.toBe(enabledColor);
          await expect(dry.getByText('Zapnout')).toHaveCSS('color', disabledColor);
          await expect(dry.getByText('Zapnout')).toHaveCSS('font-weight', '400');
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
