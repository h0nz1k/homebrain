import { expect, test, type Locator } from '@playwright/test';

/** Check the rendered reason's text bounds against the label, including when it wraps. */
async function expectAlignedReason(button: Locator, reason: Locator) {
  const label = await button.locator(':scope > span:not(.hb-icon)').boundingBox();
  const text = await reason.evaluate((text) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects());
    const bounds = text.getBoundingClientRect();
    return {
      left: lines[0]?.left,
      lines: lines.length,
      fits: lines.every(
        (line) =>
          line.right <= bounds.right && line.top >= bounds.top && line.bottom <= bounds.bottom,
      ),
    };
  });
  expect(Math.abs(text.left! - label!.x)).toBeLessThanOrEqual(2);
  expect(text.lines).toBeLessThanOrEqual(2);
  expect(text.fits).toBe(true);
}

/** Measure the visible reason's text contrast against its nearest solid surface. */
async function reasonContrast(reason: Locator) {
  return reason.evaluate((element) => {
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
    const foreground = getComputedStyle(element).color;
    for (let surface: Element | null = element; surface; surface = surface.parentElement) {
      const style = getComputedStyle(surface);
      if (style.backgroundImage !== 'none') break;
      if (style.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
      if (!style.backgroundColor.startsWith('rgb(')) break;
      const text = luminance(foreground);
      const background = luminance(style.backgroundColor);
      return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
    }
    throw new Error('Expected a solid background behind the dock action reason.');
  });
}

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
  const reasonText = 'Robot není v doku';
  const reason = page.getByTestId('robots-maint-dock').getByText(reasonText, { exact: true });
  await expect(reason).toHaveCount(1);
  await expect(dust).toBeDisabled();
  await expect(dust).toHaveAccessibleDescription(reasonText);
  await expectAlignedReason(dust, reason);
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
      for (const [scenario, state] of [
        ['docked', 'aktivni'],
        ['washing', 'bezi'],
        ['dock-error', 'neaktivni'],
      ] as const) {
        await page.goto(`/homebrain-roboti?robots=${scenario}&theme=${theme}`);
        await expect(dock).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const wash = dock.getByTestId('robots-dock_mop_washing');
        const largest = width >= 800;
        if (largest) expect((await wash.boundingBox())!.height).toBeGreaterThanOrEqual(48);
        if (scenario === 'docked') {
          const buttons = dock.getByRole('button');
          await expect(buttons).toHaveCount(3);
          for (const button of await buttons.all()) {
            await expect(button).toBeEnabled();
            await expect(button).toHaveCSS('opacity', '1');
          }
        }
        if (scenario === 'washing') {
          await expect(wash).toHaveText('Pere mop…Zastavit');
          await expect(wash).toBeEnabled();
          await expect(wash).toHaveCSS('opacity', '1');
          await expect(wash).toHaveCSS('border-top-style', 'solid');
          await expect(wash.locator('.hb-icon')).toHaveCSS('opacity', '1');
          await expect(wash).toHaveAccessibleDescription('');
          await expect(dry).toHaveAccessibleDescription('Dok právě pracuje');
          await expectAlignedReason(dry, page.getByText('Dok právě pracuje', { exact: true }));
        }
        if (scenario === 'dock-error') {
          const reasonText = 'Nejdřív vyřeš chybu doku';
          const reason = page
            .getByTestId('robots-maint-dock')
            .getByText(reasonText, { exact: true });
          await expect(reason).toHaveCount(1);
          const reasonIcon = page.locator('.rb-dock-action-reason > svg');
          await expect(reasonIcon).toBeVisible();
          await expect(reasonIcon).toHaveAttribute('aria-hidden', 'true');
          const errorNote = page.getByTestId('robots-maint-dock-note');
          await expect(errorNote).toBeVisible();
          await expect(reasonIcon).toHaveCSS(
            'color',
            await errorNote.evaluate((note) => getComputedStyle(note).color),
          );
          const buttons = dock.getByRole('button');
          await expect(buttons).toHaveCount(3);
          for (const button of await buttons.all()) {
            await expect(button).toBeDisabled();
            await expect(button).toHaveAccessibleDescription(reasonText);
            await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
            await expect(button).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
            await expect(button).not.toHaveCSS('border-top-style', 'dashed');
            await expect(button).toHaveCSS('box-shadow', 'none');
            await expect(button).toHaveCSS('cursor', 'not-allowed');
            await expect(button).toHaveCSS('font-weight', '400');
            await expect
              .poll(() => button.evaluate((element) => Number(getComputedStyle(element).opacity)))
              .toBeLessThanOrEqual(0.5);
            await expect(button.locator('.hb-icon')).toHaveCSS('opacity', '1');
            await expectAlignedReason(button, reason);
          }
          await expect(dry.getByText('Zapnout')).toHaveCSS('font-weight', '400');
          const contrast = await reasonContrast(reason);
          testInfo.annotations.push({
            type: 'Kontrast',
            description: `${theme} ${width}: ${contrast.toFixed(2)}:1`,
          });
          expect(contrast).toBeGreaterThanOrEqual(4.5);
        }
        await dock.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `test-results/robots-dock-actions/${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      }
    });
  }
}
