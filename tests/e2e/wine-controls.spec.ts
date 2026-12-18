/** Wine cooler controls (WIN-028) against the synthetic cooler of the dev mock (`?cooler=`). */
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';
import { PANEL_PATHS_BY_MODULE } from '../../packages/ha-client/src/panels.generated.js';

/** The wine panel route, exactly as the integration registers it. */
/** Mock state lands asynchronously (command → HA state); slow Chromium needs more than 5 s. */
const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 60_000 });
const URL = `/${PANEL_PATHS_BY_MODULE.wine}`;
const card = (page: Page) => page.getByTestId('wine-cellar-chip');
/** Open the wine page in a mock scenario and wait for the cooler card (cold dev server is slow). */
async function openCooler(page: Page, query = '') {
  await page.goto(`${URL}${query}`);
  await expect(card(page)).toBeVisible({ timeout: 20_000 });
}

/**
 * Text contrast of an element against its nearest solid surface, as seen: the text colour is
 * blended with the surface by the element's effective opacity (dimmed disabled controls).
 */
async function contrast(element: Locator) {
  return element.evaluate((node) => {
    const rgb = (color: string) =>
      color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number);
    const luminance = (color: number[]) => {
      const channels = color.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    const foreground = rgb(getComputedStyle(node).color);
    let opacity = 1;
    for (let surface: Element | null = node; surface; surface = surface.parentElement) {
      const style = getComputedStyle(surface);
      if (!style.backgroundColor.startsWith('rgb(')) {
        opacity *= Number(style.opacity);
        continue;
      }
      const background = rgb(style.backgroundColor);
      const seen = foreground.map((value, i) => value * opacity + background[i]! * (1 - opacity));
      const [a, b] = [luminance(seen), luminance(background)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }
    throw new Error('Expected a solid background behind the control.');
  });
}

/**
 * Contrast of a zone block's left bar against the block's own background, both composited
 * (translucent `color-mix` tints) over the nearest solid surface behind the block.
 */
async function barContrast(block: Locator) {
  return block.evaluate((node) => {
    /** `rgb()`/`rgba()` in 0–255 or `color(srgb …)` in 0–1 → [r, g, b, a] in 0–255. */
    const rgba = (color: string) => {
      const n = color.match(/[\d.]+/g)!.map(Number);
      if (color.startsWith('color(')) return [n[0]! * 255, n[1]! * 255, n[2]! * 255, n[3] ?? 1];
      return [n[0]!, n[1]!, n[2]!, n[3] ?? 1];
    };
    const over = (top: number[], bottom: number[]) =>
      bottom.slice(0, 3).map((value, i) => top[i]! * top[3]! + value * (1 - top[3]!));
    const luminance = (color: number[]) => {
      const channels = color.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    let surface: Element | null = node.parentElement;
    while (surface && rgba(getComputedStyle(surface).backgroundColor)[3] !== 1)
      surface = surface.parentElement;
    if (!surface) throw new Error('Expected a solid surface behind the zone block.');
    const style = getComputedStyle(node);
    const background = over(rgba(style.backgroundColor), [
      ...rgba(getComputedStyle(surface).backgroundColor).slice(0, 3),
      1,
    ]);
    const bar = over(rgba(style.borderLeftColor), [...background, 1]);
    const [a, b] = [luminance(bar), luminance(background)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test('Chladnička: cíl zóny, předvolba a světlo se mění až podle stavu HA', async ({ page }) => {
  await openCooler(page);
  const cooler = card(page);
  const target = cooler.getByTestId('wine-zone-1-target');
  await expect(target).toHaveText('Cíl 12 °C');
  // Touch targets: at least 48 px, inside the card, no horizontal overflow.
  const box = (await cooler.boundingBox())!;
  await expect(cooler.getByTestId('wine-zone-1-readonly')).toHaveCount(0);
  for (const id of ['wine-zone-1-minus', 'wine-zone-1-plus', 'wine-zone-2-plus']) {
    const b = (await cooler.getByTestId(id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(48);
    expect(b.height, id).toBeGreaterThanOrEqual(48);
    expect(b.x + b.width, id).toBeLessThanOrEqual(box.x + box.width + 0.5);
  }
  const light = cooler.getByRole('switch', { name: 'Světlo' });
  expect((await light.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // The switch is bare (no boxed button around it) and the whole „Světlo“ row toggles it.
  expect(
    await light.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.borderTopWidth, style.backgroundColor];
    }),
  ).toEqual(['0px', 'rgba(0, 0, 0, 0)']);
  expect(
    (await cooler.getByTestId('wine-zone-1-preset').boundingBox())!.height,
  ).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await cooler.getByRole('button', { name: 'Zvýšit cíl na 13\u00a0°C' }).click();
  await expect(target).toHaveText('Cíl 13\u00a0°C');
  await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('');

  await cooler.getByTestId('wine-zone-2-preset').selectOption({ label: 'Šampaňské' });
  await expect(cooler.getByTestId('wine-zone-2-preset')).toHaveValue('iot_champagne');

  await expect(light).toHaveAttribute('aria-checked', 'false');
  await cooler.getByTestId('wine-cooler-light').getByText('vypnuto').click();
  await expect(light).toHaveAttribute('aria-checked', 'true');
  await expect(cooler.getByTestId('wine-cooler-light')).toContainText('zapnuto');
  await expect(cooler.getByTestId('wine-cooler-resets')).toHaveCount(0);
});

test('Chladnička: během odesílání je vše vypnuté a další ťuknutí nic nepošle', async ({ page }) => {
  await openCooler(page, '?cooler=sending');
  const cooler = card(page);
  await cooler.getByTestId('wine-zone-1-plus').click();
  await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('Odesílám…');
  for (const id of [
    'wine-zone-1-plus',
    'wine-zone-1-minus',
    'wine-zone-2-plus',
    'wine-zone-2-preset',
  ])
    await expect(cooler.getByTestId(id)).toBeDisabled();
  await expect(cooler.getByRole('switch', { name: 'Světlo' })).toBeDisabled();
  // Nothing optimistic: the reported target stays.
  await expect(cooler.getByTestId('wine-zone-1-target')).toHaveText('Cíl 12\u00a0°C');
});

test('Chladnička: po světle změněný cíl → varování a „Vrátit“', async ({ page }) => {
  await openCooler(page, '?cooler=lightreset');
  const cooler = card(page);
  await cooler.getByRole('switch', { name: 'Světlo' }).click();
  const warning = cooler.getByTestId('wine-cooler-reset-1');
  // One alert with one heading, a row per zone; „Vrátit“ is the filled primary action.
  const resets = cooler.getByTestId('wine-cooler-resets');
  await expect(resets).toHaveAttribute('role', 'alert');
  await expect(resets.getByRole('heading')).toHaveText(
    'Po přepnutí světla se změnily cílové teploty zón',
  );
  await expect(warning).toContainText('Zóna 1: 12 → 5 °C');
  await expect(cooler.getByTestId('wine-cooler-reset-2')).toContainText('Zóna 2: 16 → 5 °C');
  for (const id of ['wine-cooler-restore-1', 'wine-cooler-keep-1']) {
    const b = (await cooler.getByTestId(id).boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(48);
  }
  const fill = (id: string) =>
    cooler.getByTestId(id).evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await fill('wine-cooler-restore-1')).toMatch(/^rgb\(/);
  expect(await fill('wine-cooler-keep-1')).toBe('rgba(0, 0, 0, 0)');
  await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('minimum 5 °C');
  await warning.getByRole('button', { name: 'Vrátit 12 °C' }).click();
  await expect(cooler.getByTestId('wine-zone-1-target')).toHaveText('Cíl 12 °C');
  await expect(warning).toHaveCount(0);
  await cooler.getByRole('button', { name: 'Ponechat 5 °C' }).click();
  await expect(cooler.getByTestId('wine-cooler-resets')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`Chladnička: odesílaná a čekající zóna se liší i barvou (${theme})`, async ({
    page,
  }, testInfo) => {
    await openCooler(page, `?cooler=sending&theme=${theme}`);
    const cooler = card(page);
    /** Computed paint of an element: what the eye gets apart from opacity. */
    const paint = (id: string) =>
      cooler.getByTestId(id).evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          border: style.borderLeftColor,
          background: style.backgroundColor,
          color: style.color,
          opacity: style.opacity,
        };
      });
    const zonePaint = async (zone: number) => ({
      block: await paint(`wine-zone-${zone}-controls`),
      minus: await paint(`wine-zone-${zone}-minus`),
      preset: await paint(`wine-zone-${zone}-preset`),
    });
    const height = async (zone: number) =>
      (await cooler.getByTestId(`wine-zone-${zone}-controls`).boundingBox())!.height;
    const blocks = [1, 2].map((zone) => cooler.getByTestId(`wine-zone-${zone}-controls`));
    for (const block of blocks) await expect(block).toHaveAttribute('data-state', 'idle');
    const idle = await zonePaint(1);
    const idleHeights = [await height(1), await height(2)];

    await cooler.getByTestId('wine-zone-2-plus').click();
    await expect(blocks[1]!).toHaveAttribute('data-state', 'sending');
    await expect(blocks[1]!).toHaveAttribute('aria-busy', 'true');
    await expect(blocks[0]!).toHaveAttribute('data-state', 'locked');
    await expect(blocks[0]!).not.toHaveAttribute('aria-busy');
    await expect(blocks[1]!.locator('.wine-zone-spin')).toBeVisible();
    await expect(blocks[0]!.locator('.wine-zone-spin')).toHaveCount(0);
    // Spinner (16 px) and „Odesílám…“ are one inline element; the space for it is reserved.
    const note = cooler.getByTestId('wine-zone-2-note');
    await expect(note).toHaveText('Odesílám…');
    // Layout size, not boundingBox(): the box of a rotating square grows mid-turn.
    const spin = await note
      .locator('.wine-zone-spin')
      .evaluate((node: HTMLElement) => [node.offsetWidth, node.offsetHeight]);
    expect(spin).toEqual([16, 16]);
    // One flex row (a flex item of the block is blockified to `flex`): spinner left of the text.
    expect(await note.evaluate((node) => getComputedStyle(node).display)).toMatch(/flex$/);
    expect(await note.evaluate((node) => getComputedStyle(node).flexDirection)).toBe('row');
    expect(Math.abs((await height(1)) - idleHeights[0]!)).toBeLessThanOrEqual(1);
    expect(Math.abs((await height(2)) - idleHeights[1]!)).toBeLessThanOrEqual(1);

    const locked = await zonePaint(1);
    const sending = await zonePaint(2);
    testInfo.annotations.push({
      type: 'Barvy stavů zóny',
      description: `${theme}: ${JSON.stringify({ idle, locked, sending })}`,
    });
    // The zone being sent stands out from the waiting one by the block itself…
    expect([sending.block.border, sending.block.background]).not.toEqual([
      locked.block.border,
      locked.block.background,
    ]);
    expect([sending.minus.border, sending.minus.background]).not.toEqual([
      locked.minus.border,
      locked.minus.background,
    ]);
    // …and a locked button differs from an idle one by colour, not by opacity alone.
    expect(locked.minus.border).not.toBe(idle.minus.border);
    expect(locked.minus.background).not.toBe(idle.minus.background);
    expect(locked.minus.color).not.toBe(idle.minus.color);
    expect(locked.block.border).not.toBe(idle.block.border);
    expect(locked.block.background).not.toBe(idle.block.background);
    expect(locked.preset.color).not.toBe(idle.preset.color);
    expect(locked.preset.opacity).toBe('1');
    // Locked buttons and preset are outlined only (no heavier fill than the sending zone).
    expect(locked.minus.background).toBe('rgba(0, 0, 0, 0)');
    expect(locked.preset.background).toBe('rgba(0, 0, 0, 0)');
    // The grey bar is visible on the block, the accent bar of the sending zone more so.
    const bars = { locked: await barContrast(blocks[0]!), sending: await barContrast(blocks[1]!) };
    testInfo.annotations.push({
      type: 'Kontrast pruhu zóny',
      description: `${theme}: ${JSON.stringify(bars)}`,
    });
    expect(bars.locked).toBeGreaterThanOrEqual(1.5);
    expect(bars.sending).toBeGreaterThan(bars.locked);
    // Muted, but readable: targets and disabled controls of both zones keep 4:1 and 48 px.
    for (const id of [
      'wine-zone-1-target',
      'wine-zone-2-target',
      'wine-zone-1-minus',
      'wine-zone-2-minus',
      'wine-zone-1-preset',
      'wine-zone-2-preset',
    ])
      expect(await contrast(cooler.getByTestId(id)), id).toBeGreaterThanOrEqual(4);
    expect(
      (await cooler.getByTestId('wine-zone-1-minus').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(48);

    // Reduced motion: the spinner stays as a static mark.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(
      await blocks[1]!
        .locator('.wine-zone-spin')
        .evaluate((node) => getComputedStyle(node).animationName),
    ).toBe('none');
  });
}

test('Chladnička: bez termostatů jen čtení, chyba služby u prvku', async ({ page }) => {
  test.setTimeout(90_000); // Two cold panel loads (up to 20 s each) in one test.
  await openCooler(page, '?cooler=readonly');
  await expect(card(page)).toContainText('cíl 12 °C');
  await expect(card(page).getByTestId('wine-zone-1-controls')).toHaveCount(0);
  for (const zone of [1, 2])
    await expect(card(page).getByTestId(`wine-zone-${zone}-readonly`)).toHaveText('Jen čtení');
  await expect(card(page).getByRole('switch', { name: 'Světlo' })).toBeEnabled();

  await openCooler(page, '?cooler=error');
  await card(page).getByTestId('wine-zone-2-minus').click();
  await expect(card(page).getByTestId('wine-zone-2-note')).toHaveText(
    'Chladnička příkaz nepřijala.',
  );
  await expect(card(page).getByTestId('wine-zone-2-target')).toHaveText('Cíl 16 °C');
  await expect(page.locator('.hb-toast')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  for (const [width, height] of [
    [360, 800],
    [800, 1280],
    [1280, 800],
  ] as const) {
    test(`snímky ovládání chladničky ${theme} ${width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Snímky se pořizují jednou.');
      test.setTimeout(180_000); // Six panel loads and screenshots share one test.
      await page.setViewportSize({ width, height });
      await page.clock.install();
      const cooler = card(page);
      const shot = async (state: string) => {
        await cooler.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `test-results/wine-controls/${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      };
      const open = async (scenario: string) => {
        await openCooler(page, `?cooler=${scenario}&theme=${theme}`);
      };

      await open('normal');
      await expect(cooler.getByTestId('wine-zone-1-target')).toHaveText('Cíl 12 °C');
      await shot('bezny');

      // Zone 2 is being sent, zone 1 only waits (locked).
      await open('sending');
      await cooler.getByTestId('wine-zone-2-plus').click();
      await expect(cooler.getByTestId('wine-zone-2-note')).toHaveText('Odesílám…');
      const disabled = cooler.getByTestId('wine-zone-1-minus');
      await expect(disabled).toBeDisabled();
      const ratio = await contrast(disabled);
      testInfo.annotations.push({
        type: 'Kontrast vypnutého tlačítka',
        description: `${theme} ${width}: ${ratio.toFixed(2)}:1`,
      });
      expect(ratio).toBeGreaterThanOrEqual(4);
      await shot('odesilani');

      await open('unconfirmed');
      await cooler.getByTestId('wine-zone-1-plus').click();
      await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('Odesílám…');
      await page.clock.fastForward(15_500);
      await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText(
        'Chladnička zatím nepotvrdila změnu',
      );
      await expect(cooler.getByTestId('wine-zone-1-target')).toHaveText('Cíl 12 °C');
      await shot('nepotvrzeno');

      await open('error');
      await cooler.getByRole('switch', { name: 'Světlo' }).click();
      await expect(cooler.getByTestId('wine-cooler-light-note')).toHaveText(
        'Chladnička příkaz nepřijala.',
      );
      await shot('chyba');

      await open('lightreset');
      await cooler.getByRole('switch', { name: 'Světlo' }).click();
      await expect(cooler.getByTestId('wine-cooler-reset-2')).toBeVisible();
      // „Vrátit“ follows the zone text right away; on a phone the actions wrap under it.
      const [text, restore] = (await Promise.all([
        cooler.getByTestId('wine-cooler-reset-1').locator('.wine-resets-text').boundingBox(),
        cooler.getByTestId('wine-cooler-restore-1').boundingBox(),
      ])) as [
        { x: number; y: number; width: number; height: number },
        { x: number; y: number; height: number },
      ];
      const gap = restore.x - (text.x + text.width);
      testInfo.annotations.push({
        type: 'Mezera text → Vrátit',
        description: `${theme} ${width}: ${gap.toFixed(1)} px`,
      });
      if (width === 360) expect(restore.y).toBeGreaterThanOrEqual(text.y + text.height);
      else expect(gap).toBeLessThanOrEqual(48);
      for (const id of ['wine-cooler-restore-1', 'wine-cooler-keep-1'])
        expect((await cooler.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(48);
      await shot('varovani-po-svetle');

      await open('readonly');
      await expect(cooler.getByTestId('wine-cooler-light')).toBeVisible();
      await expect(cooler.getByTestId('wine-zone-1-controls')).toHaveCount(0);
      await expect(cooler.getByTestId('wine-zone-1-readonly')).toBeVisible();
      await shot('jen-cteni');
    });
  }
}
