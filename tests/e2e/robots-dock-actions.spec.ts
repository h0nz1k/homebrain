/** Exercise dock controls and compare their rendered states against synthetic robot scenarios. */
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

/** Check the grouped reason and return the panel edges for measuring each button's inset. */
async function expectGroupedReason(reason: Locator, dock: Locator) {
  const layout = await reason.evaluate((text) => {
    const row = text.closest('p')!;
    const block = row.parentElement!;
    const list = block.querySelector('[data-testid="robots-dock-actions"]')!;
    const actions = list.getBoundingClientRect();
    const panel = block.getBoundingClientRect();
    const grid = block.parentElement!.querySelector('.rb-maint-grid')!.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(text);
    const line = range.getClientRects()[0]!;
    const icon = row.querySelector('svg')!.getBoundingClientRect();
    return {
      blocked: block.getAttribute('data-blocked'),
      panelEdges: [panel.left, panel.right] as const,
      gridEdges: [grid.left, grid.right] as const,
      topInset: rowBox.top - panel.top,
      bottomInset: panel.bottom - actions.bottom,
      children: block.children.length,
      gap: actions.top - row.getBoundingClientRect().bottom,
      rowGap: parseFloat(getComputedStyle(list).rowGap),
      iconOffset: (icon.top + icon.bottom) / 2 - (line.top + line.bottom) / 2,
    };
  });
  const block = dock.locator('xpath=..');
  await expect(block).toHaveClass('rb-dock-action-block');
  // A spread shadow paints outside the bounding box even when both edges match.
  await expect(block).toHaveCSS('box-shadow', 'none');
  expect(layout.panelEdges[0]).toBeGreaterThanOrEqual(layout.gridEdges[0]);
  expect(layout.panelEdges[1]).toBeLessThanOrEqual(layout.gridEdges[1]);
  expect(layout.topInset).toBe(12);
  expect(layout.bottomInset).toBe(12);
  expect(layout.blocked).toBe('true');
  expect(layout.children).toBe(2);
  expect(layout.gap).toBe(layout.rowGap);
  expect(Math.abs(layout.iconOffset)).toBeLessThanOrEqual(1);
  return layout.panelEdges;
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
      test.setTimeout(60_000); // Four full panel loads and screenshots share one test timeout.
      await page.setViewportSize({ width, height });
      const section = page.getByTestId('robots-maint-dock');
      const reasonIcon = section.locator('.rb-dock-action-reason > svg');
      const dock = page.getByTestId('robots-dock-actions');
      const dry = dock.getByTestId('robots-dock_mop_drying');
      const enabledBoxes: Array<{ width: number; height: number }> = [];
      let enabledRadius = '';
      for (const [scenario, state] of [
        ['docked', 'aktivni'],
        ['washing', 'bezi'],
        ['dock-error', 'neaktivni'],
        ['default', 'neaktivni-nodock'],
      ] as const) {
        await page.goto(`/homebrain-roboti?robots=${scenario}&theme=${theme}`);
        await expect(dock).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        // Bring the tiles into view before the checks so their icons paint before capture.
        await dock.evaluate((list) =>
          list.scrollIntoView({ block: 'center', behavior: 'instant' }),
        );
        await expect(section).toBeInViewport({ ratio: 1 });
        const wash = dock.getByTestId('robots-dock_mop_washing');
        const washBox = (await wash.boundingBox())!;
        if (width >= 800) expect(washBox.height).toBeGreaterThanOrEqual(48);
        if (scenario === 'docked') {
          const buttons = dock.getByRole('button');
          await expect(buttons).toHaveCount(3);
          for (const button of await buttons.all()) {
            await expect(button).toBeEnabled();
            await expect(button).toHaveCSS('opacity', '1');
            enabledBoxes.push((await button.boundingBox())!);
            enabledRadius = await button.evaluate((b) => getComputedStyle(b).borderRadius);
          }
        }
        if (scenario === 'washing') {
          await expect(wash).toHaveText('Pere mop…Zastavit');
          await expect(wash).toBeEnabled();
          expect(washBox.width).toBe(enabledBoxes[1]!.width);
          await expect(wash).toHaveCSS('opacity', '1');
          await expect(wash).toHaveCSS('border-top-style', 'solid');
          await expect(wash.locator('.hb-icon')).toHaveCSS('opacity', '1');
          await expect(wash).toHaveAccessibleDescription('');
          await expect(dry).toHaveAccessibleDescription('Dok právě pracuje');
          await expectAlignedReason(dry, page.getByText('Dok právě pracuje', { exact: true }));
        }
        if (scenario !== 'docked') {
          const colorSource =
            scenario === 'dock-error'
              ? section.getByTestId('robots-maint-dock-note')
              : section.getByRole('heading', { name: 'Dok', exact: true });
          await expect(colorSource).toBeVisible();
          await expect(reasonIcon).toHaveCSS(
            'color',
            await colorSource.evaluate((element) => getComputedStyle(element).color),
          );
        }
        if (scenario === 'dock-error') {
          await expect(section.getByTestId('robots-maint-dock-note')).toHaveText(
            'Došla čistá voda',
          );
          await expect(section.getByTestId('robots-part-clean_water')).toContainText('Doplnit');
        }
        if (scenario === 'dock-error' || scenario === 'default') {
          const reasonText =
            scenario === 'dock-error' ? 'Nejdřív vyřeš chybu doku' : 'Robot není v doku';
          const reason = section.getByText(reasonText, { exact: true });
          await expect(reason).toHaveCount(1);
          await expect(reasonIcon).toBeVisible();
          await expect(reasonIcon).toHaveAttribute('aria-hidden', 'true');
          // Outlined "i": the ring must not be filled by the shared icon rule.
          await expect(reasonIcon.locator('circle').first()).toHaveCSS('fill', 'none');
          await expect(reasonIcon.locator('circle').first()).not.toHaveCSS('stroke', 'none');
          const [panelLeft, panelRight] = await expectGroupedReason(reason, dock);
          const buttons = dock.getByRole('button');
          await expect(buttons).toHaveCount(3);
          for (const [index, button] of (await buttons.all()).entries()) {
            await expect(button).toBeDisabled();
            await expect(button).toHaveAccessibleDescription(reasonText);
            // Inset the buttons on both sides while preserving their height and shape.
            const box = (await button.boundingBox())!;
            const enabled = enabledBoxes[index]!;
            expect(box.x - panelLeft).toBe(12);
            expect(panelRight - (box.x + box.width)).toBe(12);
            expect(box.width).toBeGreaterThanOrEqual(enabled.width - 24);
            expect(box.height).toBe(enabled.height);
            await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
            await expect(button).toHaveCSS('border-top-style', 'dashed');
            await expect(button).toHaveCSS('border-top-width', '1px');
            await expect(button).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
            await expect(button).toHaveCSS('border-radius', enabledRadius);
            await expect(button).toHaveCSS('box-shadow', 'none');
            await expect(button).toHaveCSS('cursor', 'not-allowed');
            await expect(button).toHaveCSS('font-weight', '400');
            await expect
              .poll(() => button.evaluate((element) => Number(getComputedStyle(element).opacity)))
              .toBeLessThanOrEqual(0.5);
            await expect(button.locator('.hb-icon')).toHaveCSS('opacity', '1');
            await expectAlignedReason(button, reason);
          }
          // „Zapnout" stays inside the button, at its trailing edge, and dims with it.
          const toggle = dry.getByText('Zapnout');
          await expect(toggle).toHaveCSS('font-weight', '400');
          await expect(toggle).toHaveCSS(
            'color',
            await dry.evaluate((b) => getComputedStyle(b).color),
          );
          const dryBox = (await dry.boundingBox())!;
          const toggleBox = (await toggle.boundingBox())!;
          expect(dryBox.x + dryBox.width - (toggleBox.x + toggleBox.width)).toBeLessThanOrEqual(14);
          const contrast = await reasonContrast(reason);
          testInfo.annotations.push({
            type: 'Kontrast',
            description: `${state} ${theme} ${width}: ${contrast.toFixed(2)}:1`,
          });
          expect(contrast).toBeGreaterThanOrEqual(4.5);
        }
        await page.screenshot({
          path: `test-results/robots-dock-actions/${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      }
    });
  }
}
