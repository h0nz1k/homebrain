/**
 * Wine cooler card and its settings dialog (WIN-018, WIN-028) against the synthetic cooler of
 * the dev mock (`?cooler=`): the card starts as a thin strip, expanded it is the overview
 * with the light quick toggle, the zone tile opens the dialog with target −/+, presets and
 * the light tile.
 */
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';
import { PANEL_PATHS_BY_MODULE } from '../../packages/ha-client/src/panels.generated.js';

/** The wine panel route, exactly as the integration registers it. */
/** Mock state lands asynchronously (command → HA state); slow Chromium needs more than 5 s. */
const expect = baseExpect.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 60_000 });
const URL = `/${PANEL_PATHS_BY_MODULE.wine}`;
const card = (page: Page) => page.getByTestId('wine-cellar-chip');
const sheet = (page: Page) => page.getByTestId('wine-cooler-sheet');
/** `on` / `off` of the light layer of a wine-cooler illustration inside `scope`. */
const lit = (scope: Locator) =>
  scope.locator('svg[data-kind="wine-cooler"] [data-light]').first().getAttribute('data-light');
type Box = { x: number; y: number; width: number; height: number };
/** Open the dialog from the tile of `zone` and wait for it. */
async function openSheet(page: Page, zone: 1 | 2) {
  await card(page).getByTestId(`wine-zone-${zone}-open`).click();
  await expect(sheet(page)).toBeVisible();
  return sheet(page);
}
const strip = (page: Page) => page.getByTestId('wine-cooler-strip');
/**
 * Open the wine page in a mock scenario and wait for the cooler card (cold dev server is slow).
 * The card starts collapsed into its strip; the scenarios of the full card expand it first.
 */
async function openCooler(page: Page, query = '', { expand = true } = {}) {
  await page.goto(`${URL}${query}`);
  await expect(card(page)).toBeVisible({ timeout: 20_000 });
  await expect(strip(page)).toHaveAttribute('aria-expanded', 'false');
  if (!expand) return;
  await strip(page).click();
  await expect(strip(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('wine-cooler-body')).toBeVisible();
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

/** Geometry of the collapsed strip: its box, the card's box, overflow and the zone columns. */
async function stripGeometry(page: Page) {
  return strip(page).evaluate((node) => {
    const box = (element: Element) => {
      const r = element.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const zones = Array.from(node.querySelectorAll('.wine-strip-zone'));
    return {
      strip: box(node),
      card: box(node.closest('.wine-cooler')!),
      art: box(node.querySelector('.wine-strip-art')!),
      zoneRow: box(node.querySelector('.wine-strip-zones')!),
      state: box(node.querySelector('.wine-strip-state')!),
      chevron: box(node.querySelector('.wine-strip-chev')!),
      zones: zones.map((zone) => ({
        ...box(zone),
        valueRight: zone.querySelector('strong')!.getBoundingClientRect().right,
      })),
      clipped: node.scrollWidth > node.clientWidth + 1,
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
      titleShown: getComputedStyle(node.querySelector('.wine-strip-title')!).display !== 'none',
    };
  });
}
/** Limits of the strip: ≤ 56 px from 600 px up, ≤ 64 px on a phone; always a 44 px target. */
function expectThinStrip(g: Awaited<ReturnType<typeof stripGeometry>>, width: number) {
  const limit = width < 600 ? 64 : 56;
  expect(g.strip.height, `výška pruhu ${width}`).toBeLessThanOrEqual(limit);
  expect(g.card.height, `výška sbalené karty ${width}`).toBeLessThanOrEqual(limit);
  expect(g.strip.height).toBeGreaterThanOrEqual(44);
  expect(g.pageOverflow, `přetečení stránky ${width}`).toBe(false);
  expect(g.clipped, `přetečení pruhu ${width}`).toBe(false);
  // The whole card is the button (only the card's own border is outside it).
  expect(g.strip.width).toBeGreaterThanOrEqual(g.card.width - 6);
  expect(g.titleShown).toBe(width >= 600);
  // Zone values never run into the next column or the state icon.
  g.zones.forEach((zone, i) => {
    const next = g.zones[i + 1]?.left ?? g.state.left;
    expect(zone.valueRight, `hodnota zóny ${i + 1} na ${width}`).toBeLessThanOrEqual(next + 0.5);
  });
  expect(g.chevron.right).toBeLessThanOrEqual(g.strip.right + 0.5);
}

test('Chladnička: výchozí je tenký pruh, klik i klávesnice ho rozbalí a sbalí', async ({
  page,
}) => {
  await openCooler(page, '', { expand: false });
  const bar = strip(page);
  const full = page.getByTestId('wine-cooler-body');
  await expect(full).toHaveCount(0);
  await expect(card(page).getByTestId('wine-zone-1-open')).toHaveCount(0);
  await expect(bar.getByTestId('wine-strip-zone-z1')).toContainText('11,8 °C');
  await expect(bar.getByTestId('wine-strip-zone-z1')).toContainText('Horní');
  await expect(bar.getByTestId('wine-strip-zone-z2')).toContainText('15,6 °C');
  await expect(bar.getByTestId('wine-strip-zone-cellar')).toContainText('16,4 °C');
  await expect(bar).toHaveAttribute(
    'aria-label',
    /^Chladnička na víno: horní 11,8 °C, .*Rozbalit\.$/,
  );
  // The cellar of the mock is above the ideal range: icon at the zone, icon + word as the state.
  await expect(bar.getByTestId('wine-strip-zone-cellar').locator('svg')).toBeVisible();
  await expect(bar.getByTestId('wine-strip-zone-z1').locator('svg')).toHaveCount(0);
  const state = bar.getByTestId('wine-strip-state');
  await expect(state).toHaveAttribute('aria-label', 'Pozor');
  await expect(state).toHaveAttribute('title', 'Pozor');
  await expect(state.locator('svg')).toBeVisible();
  const width = page.viewportSize()!.width;
  // The word is shown from 600 px up; a phone keeps the icon (the name stays in aria-label).
  if (width >= 600) await expect(state.locator('.wine-strip-state-t')).toBeVisible();
  else await expect(state.locator('.wine-strip-state-t')).toBeHidden();
  const badge = bar.getByTestId('wine-strip-signals');
  await expect(badge).toHaveAttribute('aria-label', /^\d+ upozornění$/);
  if (width >= 600) await expect(badge).toBeVisible();
  else await expect(badge).toBeHidden();
  expect(await lit(bar)).toBe('off');
  expectThinStrip(await stripGeometry(page), width);

  const chevron = () =>
    bar.locator('.wine-strip-chev').evaluate((node) => getComputedStyle(node).transform);
  const down = await chevron();
  // Keyboard: Enter expands, Space collapses, the focus ring is visible.
  await bar.focus();
  await page.keyboard.press('Enter');
  await expect(bar).toHaveAttribute('aria-expanded', 'true');
  await expect(full).toBeVisible();
  await expect(bar).toBeFocused();
  const ring = await bar.evaluate((node) => {
    const style = getComputedStyle(node);
    return [style.outlineStyle, parseFloat(style.outlineWidth)];
  });
  expect(ring[0]).toBe('solid');
  expect(ring[1]).toBeGreaterThanOrEqual(2);
  await expect(bar).toHaveAttribute('aria-label', /Sbalit\.$/);
  await expect(card(page).getByTestId('wine-zone-1-temp')).toHaveText('11,8 °C');
  await expect(card(page).getByTestId('wine-cooler-light-switch')).toBeVisible();
  // The name is not repeated under the strip.
  await expect(full.locator('.wine-cooler-head')).toHaveText('Pozor');
  await expect.poll(chevron).not.toBe(down);
  // The strip stays on top as the header and keeps its height.
  const header = await stripGeometry(page);
  expect(header.strip.height).toBeLessThanOrEqual(width < 600 ? 64 : 57);
  expect(header.pageOverflow).toBe(false);
  await page.keyboard.press('Space');
  await expect(bar).toHaveAttribute('aria-expanded', 'false');
  await expect(full).toHaveCount(0);
  await bar.click();
  await expect(full).toBeVisible();

  // Reduced motion: neither the expansion nor the chevron animate.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(
    await full.evaluate((node) => [
      getComputedStyle(node.parentElement!).animationName,
      getComputedStyle(node).animationName,
    ]),
  ).toEqual(['none', 'none']);
  expect(
    await bar
      .locator('.wine-strip-chev')
      .evaluate((node) => parseFloat(getComputedStyle(node).transitionDuration)),
  ).toBe(0);
});

for (const [width, height] of [
  [360, 800],
  [390, 844],
  [800, 1280],
  [1280, 800],
] as const) {
  test(`Chladnička: pruh na ${width} px – výška, bez přetečení, zóny přes celou šířku`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Šířky si test nastavuje sám.');
    test.setTimeout(120_000); // Four panel loads.
    await page.setViewportSize({ width, height });
    for (const query of ['', '?cellar=13', '?cooler=fault', '?cooler=lightreset']) {
      await openCooler(page, query, { expand: false });
      const g = await stripGeometry(page);
      expectThinStrip(g, width);
      if (width >= 600) continue;
      // Phone: the zone columns fill everything between the illustration and the state icon…
      expect(g.zoneRow.left - g.art.right, query).toBeLessThanOrEqual(12);
      expect(g.state.left - g.zoneRow.right, query).toBeLessThanOrEqual(12);
      expect(g.strip.right - g.chevron.right, query).toBeLessThanOrEqual(12);
      expect(g.zoneRow.width / g.strip.width, query).toBeGreaterThanOrEqual(0.6);
      // …as equal columns.
      const widths = g.zones.map((zone) => zone.width);
      expect(Math.max(...widths) - Math.min(...widths), query).toBeLessThanOrEqual(1);
    }
    // All well: the state is a bare check, no word.
    await openCooler(page, '?cellar=13', { expand: false });
    const state = strip(page).getByTestId('wine-strip-state');
    await expect(state).toHaveAttribute('aria-label', 'V pořádku');
    await expect(state).toHaveText('');
    await expect(state.locator('svg')).toBeVisible();
    await expect(card(page)).toHaveAttribute('data-tone', 'ok');
  });
}

test('Chladnička: pruh při chybě spotřebiče a bez konfigurace', async ({ page }) => {
  test.setTimeout(90_000); // Two cold panel loads.
  await openCooler(page, '?cooler=fault', { expand: false });
  const state = strip(page).getByTestId('wine-strip-state');
  await expect(state).toHaveAttribute('aria-label', 'Chyba: E5');
  await expect(state).toHaveAttribute('data-tone', 'crit');
  await expect(state.locator('svg')).toBeVisible();
  if (page.viewportSize()!.width >= 600) await expect(state).toHaveText('Chyba');
  await strip(page).click();
  await expect(page.getByTestId('wine-cooler-body')).toContainText('Chyba: E5');

  await openCooler(page, '?cooler=unconfigured', { expand: false });
  await expect(strip(page)).toHaveText('Chladnička nenakonfigurována');
  await expect(strip(page).locator('svg[data-kind="wine-cooler"]')).toBeVisible();
  const box = (await strip(page).boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(page.viewportSize()!.width < 600 ? 64 : 56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await strip(page).click();
  await expect(page.getByTestId('wine-cooler-unconfigured')).toBeVisible();
});

test('Chladnička: varování po světle zůstane vidět i pod sbaleným pruhem', async ({ page }) => {
  await openCooler(page, '?cooler=lightreset');
  await card(page).getByTestId('wine-cooler-light-switch').click();
  await expect(card(page).getByTestId('wine-cooler-reset-1')).toBeVisible();
  await strip(page).click();
  await expect(strip(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('wine-cooler-body')).toHaveCount(0);
  await expect(card(page).getByTestId('wine-cooler-resets')).toBeVisible();
  // The lit illustration of the strip follows the light as well.
  expect(await lit(strip(page))).toBe('on');
  await card(page).getByRole('button', { name: 'Vrátit 12 °C' }).click();
  await expect(card(page).getByTestId('wine-cooler-reset-1')).toHaveCount(0);
  await expect(card(page).getByTestId('wine-cooler-reset-2')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const theme of ['light', 'dark']) {
  test(`Chladnička: texty pruhu mají kontrast aspoň 4,5:1 (${theme})`, async ({ page }) => {
    await openCooler(page, `?theme=${theme}`, { expand: false });
    const bar = strip(page);
    const wide = page.viewportSize()!.width >= 600;
    const texts = [
      bar.locator('.wine-strip-zl').first(),
      bar.locator('.wine-strip-zone strong').first(),
      ...(wide ? [bar.locator('.wine-strip-title'), bar.locator('.wine-strip-state-t')] : []),
      ...(wide ? [bar.getByTestId('wine-strip-signals')] : []),
    ];
    for (const item of texts) expect(await contrast(item)).toBeGreaterThanOrEqual(4.5);
    // Icons (state, zone alert, chevron) against the card: at least 3:1.
    for (const icon of [
      bar.getByTestId('wine-strip-state').locator('svg'),
      bar.locator('.wine-strip-zl svg').first(),
      bar.locator('.wine-strip-chev'),
    ])
      expect(await contrast(icon)).toBeGreaterThanOrEqual(3);
  });
}

test('Chladnička: karta je přehled, dialog mění cíl, předvolbu a světlo až podle stavu HA', async ({
  page,
}) => {
  test.setTimeout(90_000); // A cold panel load plus five commands round-tripping the mock.
  await openCooler(page);
  const cooler = card(page);
  await expect(cooler.getByTestId('wine-zone-1-temp')).toHaveText('11,8 °C');
  await expect(cooler.getByTestId('wine-zone-1-goal')).toHaveText('cíl 12 °C');
  await expect(cooler.getByTestId('wine-zone-1-readonly')).toHaveCount(0);
  // The card has no −/+ any more; the light quick toggle is a 48 px icon button.
  await expect(cooler.getByTestId('wine-zone-1-plus')).toHaveCount(0);
  const quick = cooler.getByTestId('wine-cooler-light-switch');
  await expect(quick).toHaveAttribute('aria-pressed', 'false');
  for (const id of ['wine-cooler-light-switch', 'wine-zone-1-open', 'wine-zone-2-open']) {
    const b = (await cooler.getByTestId(id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(44);
    expect(b.height, id).toBeGreaterThanOrEqual(44);
  }
  expect(await lit(cooler)).toBe('off');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const dialog = await openSheet(page, 1);
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog.getByTestId('wine-zone-tab-1')).toHaveAttribute('aria-selected', 'true');
  const target = dialog.getByTestId('wine-zone-1-target');
  await expect(target).toHaveText('12 °C');
  await expect(dialog.getByTestId('wine-zone-1-current')).toHaveText('aktuálně 11,8 °C');
  for (const id of ['wine-zone-1-minus', 'wine-zone-1-plus']) {
    const b = (await dialog.getByTestId(id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(56);
    expect(b.height, id).toBeGreaterThanOrEqual(56);
  }
  for (const id of ['wine-zone-tab-1', 'wine-zone-tab-2', 'wine-preset-red', 'wine-light-toggle'])
    expect((await dialog.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
  const close = dialog.getByRole('button', { name: 'Zavřít' });
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // „Zapnout“ / „Vypnout“ inside the light tile is a full 44 px target on its own.
  const pill = dialog.getByTestId('wine-light-toggle').locator('.wine-light-tile-pill');
  expect((await pill.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await dialog.getByRole('button', { name: 'Zvýšit cíl na 13 °C' }).click();
  await expect(target).toHaveText('13 °C');
  await expect(dialog.getByTestId('wine-zone-1-note')).toHaveText('');
  // Keyboard: the value is a spinbutton, arrows step it.
  const spin = dialog.getByRole('spinbutton');
  await expect(spin).toHaveAttribute('aria-valuenow', '13');
  await spin.focus();
  await page.keyboard.press('ArrowDown');
  await expect(target).toHaveText('12 °C');
  await expect(spin).toHaveAttribute('aria-valuetext', 'Cíl 12 °C');

  await dialog.getByTestId('wine-zone-tab-2').click();
  await dialog.getByTestId('wine-preset-iot_champagne').click();
  await expect(dialog.getByTestId('wine-preset-iot_champagne')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(dialog.getByTestId('wine-preset-red')).toHaveAttribute('aria-checked', 'false');

  // Light from the dialog: the illustration on top lights up once HA reports it.
  expect(await lit(dialog)).toBe('off');
  await dialog.getByTestId('wine-light-toggle').click();
  await expect(dialog.getByTestId('wine-light-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => lit(dialog)).toBe('on');
  await expect(dialog.getByTestId('wine-cooler-resets')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(cooler.getByTestId('wine-zone-1-open')).toBeFocused();
  await expect(cooler.getByTestId('wine-zone-2-goal')).toHaveText('cíl 16 °C');
  await expect(cooler).toContainText('Šampaňské');
  expect(await lit(cooler)).toBe('on');
  // …and the quick toggle on the card switches it back off.
  await quick.click();
  await expect(quick).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => lit(cooler)).toBe('off');
  await expect(cooler.getByTestId('wine-cooler-light')).toContainText('Světlo vypnuto');
});

test('Chladnička: na 390 px karta i dialog bez vodorovného přetečení, dlaždice na celou šířku', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCooler(page);
  const cooler = card(page);
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await noOverflow()).toBe(true);
  // Zone tiles use the content width of the expanded card (no empty space on the right).
  const full = page.getByTestId('wine-cooler-body');
  const [box, padding, tiles] = (await Promise.all([
    full.boundingBox(),
    full.evaluate((node) => {
      const style = getComputedStyle(node);
      return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    }),
    cooler.locator('.wine-zones > li').evaluateAll((items) =>
      items.map((item) => {
        const r = item.getBoundingClientRect();
        return [r.left, r.right];
      }),
    ),
  ])) as [Box, number, number[][]];
  const content = box.width - padding;
  const span = Math.max(...tiles.map((t) => t[1]!)) - Math.min(...tiles.map((t) => t[0]!));
  expect(span / content).toBeGreaterThanOrEqual(0.9);
  for (const [left, right] of tiles) {
    expect(left!).toBeGreaterThanOrEqual(box.x - 0.5);
    expect(right!).toBeLessThanOrEqual(box.x + box.width + 0.5);
  }
  const dialog = await openSheet(page, 1);
  expect(await noOverflow()).toBe(true);
  const [frame, body] = (await Promise.all([
    dialog.boundingBox(),
    dialog.evaluate((node) => [node.scrollWidth, node.clientWidth]),
  ])) as [Box, number[]];
  expect(frame.x).toBeGreaterThanOrEqual(-0.5);
  expect(frame.x + frame.width).toBeLessThanOrEqual(390.5);
  expect(body[0]!).toBeLessThanOrEqual(body[1]! + 1);
  // Content is centred: −/+ sit symmetrically around the value.
  const [minus, plus] = (await Promise.all([
    dialog.getByTestId('wine-zone-1-minus').boundingBox(),
    dialog.getByTestId('wine-zone-1-plus').boundingBox(),
  ])) as [Box, Box];
  const left = minus.x - frame.x;
  const right = frame.x + frame.width - (plus.x + plus.width);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(4);
  // The dialog scrolls inside, the close button stays visible.
  const close = dialog.getByRole('button', { name: 'Zavřít' });
  await dialog.getByTestId('wine-preset-iot_whisky').scrollIntoViewIfNeeded();
  await expect(close).toBeInViewport();
  for (const id of ['wine-preset-iot_whisky', 'wine-light-toggle', 'wine-zone-tab-2']) {
    const b = (await dialog.getByTestId(id).boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(44);
    expect(b.x + b.width, id).toBeLessThanOrEqual(390.5);
  }
  await close.click();
  await expect(sheet(page)).toHaveCount(0);
});

test('Chladnička: během odesílání je vše vypnuté a další ťuknutí nic nepošle', async ({ page }) => {
  await openCooler(page, '?cooler=sending');
  const dialog = await openSheet(page, 1);
  await dialog.getByTestId('wine-zone-1-plus').click();
  await expect(dialog.getByTestId('wine-zone-1-note')).toHaveText('Odesílám…');
  for (const id of [
    'wine-zone-1-plus',
    'wine-zone-1-minus',
    'wine-preset-red',
    'wine-light-toggle',
  ])
    await expect(dialog.getByTestId(id)).toBeDisabled();
  await dialog.getByTestId('wine-zone-tab-2').click();
  await expect(dialog.getByTestId('wine-zone-2-plus')).toBeDisabled();
  await dialog.getByTestId('wine-zone-tab-1').click();
  // Nothing optimistic: the reported target stays.
  await expect(dialog.getByTestId('wine-zone-1-target')).toHaveText('12 °C');
  await page.keyboard.press('Escape');
  await expect(card(page).getByTestId('wine-cooler-light-switch')).toBeDisabled();
  await expect(card(page).getByTestId('wine-zone-1-goal')).toHaveText('cíl 12 °C');
});

test('Chladnička: po světle změněný cíl → varování a „Vrátit“', async ({ page }) => {
  await openCooler(page, '?cooler=lightreset');
  const cooler = card(page);
  await cooler.getByTestId('wine-cooler-light-switch').click();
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
  // The dialog shows the same warning (once) and the reason for the disabled −.
  const dialog = await openSheet(page, 1);
  await expect(page.getByTestId('wine-cooler-resets')).toHaveCount(1);
  await expect(dialog.getByTestId('wine-zone-1-note')).toHaveText('minimum 5 °C');
  await page.keyboard.press('Escape');
  await warning.getByRole('button', { name: 'Vrátit 12 °C' }).click();
  await expect(cooler.getByTestId('wine-zone-1-goal')).toHaveText('cíl 12 °C');
  await expect(warning).toHaveCount(0);
  await cooler.getByRole('button', { name: 'Ponechat 5 °C' }).click();
  await expect(cooler.getByTestId('wine-cooler-resets')).toHaveCount(0);
});

for (const theme of ['light', 'dark']) {
  test(`Chladnička: odesílaná a čekající zóna se liší i barvou (${theme})`, async ({
    page,
  }, testInfo) => {
    await openCooler(page, `?cooler=sending&theme=${theme}`);
    const dialog = await openSheet(page, 1);
    /** Computed paint of an element: what the eye gets apart from opacity. */
    const paint = (id: string) =>
      dialog.getByTestId(id).evaluate((node) => {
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
      preset: await paint('wine-preset-red'),
    });
    const tab = (zone: number) => dialog.getByTestId(`wine-zone-tab-${zone}`).click();
    const block = (zone: number) => dialog.getByTestId(`wine-zone-${zone}-controls`);
    const height = async (zone: number) => (await block(zone).boundingBox())!.height;
    await expect(block(1)).toHaveAttribute('data-state', 'idle');
    const idle = await zonePaint(1);
    const idleHeight = await height(1);

    await tab(2);
    const idleHeight2 = await height(2);
    await dialog.getByTestId('wine-zone-2-plus').click();
    await expect(block(2)).toHaveAttribute('data-state', 'sending');
    await expect(block(2)).toHaveAttribute('aria-busy', 'true');
    await expect(block(2).locator('.wine-zone-spin')).toBeVisible();
    // Spinner (16 px) and „Odesílám…“ are one inline element; the space for it is reserved.
    const note = dialog.getByTestId('wine-zone-2-note');
    await expect(note).toHaveText('Odesílám…');
    // Layout size, not boundingBox(): the box of a rotating square grows mid-turn.
    const spin = await note
      .locator('.wine-zone-spin')
      .evaluate((node: HTMLElement) => [node.offsetWidth, node.offsetHeight]);
    expect(spin).toEqual([16, 16]);
    expect(await note.evaluate((node) => getComputedStyle(node).display)).toMatch(/flex$/);
    expect(await note.evaluate((node) => getComputedStyle(node).flexDirection)).toBe('row');
    expect(Math.abs((await height(2)) - idleHeight2)).toBeLessThanOrEqual(1);
    const sending = await zonePaint(2);
    const sendingBar = await barContrast(block(2));

    await tab(1);
    await expect(block(1)).toHaveAttribute('data-state', 'locked');
    await expect(block(1)).not.toHaveAttribute('aria-busy');
    await expect(block(1).locator('.wine-zone-spin')).toHaveCount(0);
    expect(Math.abs((await height(1)) - idleHeight)).toBeLessThanOrEqual(1);
    const locked = await zonePaint(1);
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
    expect(locked.minus.background).toBe('rgba(0, 0, 0, 0)');
    // The grey bar is visible on the block, the accent bar of the sending zone more so.
    const bars = { locked: await barContrast(block(1)), sending: sendingBar };
    testInfo.annotations.push({
      type: 'Kontrast pruhu zóny',
      description: `${theme}: ${JSON.stringify(bars)}`,
    });
    expect(bars.locked).toBeGreaterThanOrEqual(1.5);
    expect(bars.sending).toBeGreaterThan(bars.locked);
    // Muted, but readable: target and disabled controls keep 4.5:1 and their size.
    for (const id of ['wine-zone-1-target', 'wine-zone-1-minus', 'wine-preset-red'])
      expect(await contrast(dialog.getByTestId(id)), id).toBeGreaterThanOrEqual(4.5);
    expect(
      (await dialog.getByTestId('wine-zone-1-minus').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(56);

    // Reduced motion: the spinner stays as a static mark.
    await tab(2);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(
      await block(2)
        .locator('.wine-zone-spin')
        .evaluate((node) => getComputedStyle(node).animationName),
    ).toBe('none');
  });
}

test('Chladnička: bez termostatů jen čtení bez dialogu, chyba služby u prvku', async ({ page }) => {
  test.setTimeout(90_000); // Two cold panel loads (up to 20 s each) in one test.
  await openCooler(page, '?cooler=readonly');
  await expect(card(page)).toContainText('cíl 12 °C');
  await expect(card(page).getByTestId('wine-zone-1-open')).toHaveCount(0);
  for (const zone of [1, 2])
    await expect(card(page).getByTestId(`wine-zone-${zone}-readonly`)).toHaveText('Jen čtení');
  await expect(card(page).getByTestId('wine-cooler-light-switch')).toBeEnabled();
  await card(page).getByTestId('wine-zone-1-temp').click();
  await expect(sheet(page)).toHaveCount(0);

  await openCooler(page, '?cooler=error');
  const dialog = await openSheet(page, 2);
  await dialog.getByTestId('wine-zone-2-minus').click();
  await expect(dialog.getByTestId('wine-zone-2-note')).toHaveText('Chladnička příkaz nepřijala.');
  await expect(dialog.getByTestId('wine-zone-2-target')).toHaveText('16 °C');
  await dialog.getByTestId('wine-light-toggle').click();
  await expect(dialog.getByTestId('wine-sheet-light-note')).toHaveText(
    'Chladnička příkaz nepřijala.',
  );
  await expect(dialog.getByTestId('wine-light-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.hb-toast')).toHaveCount(0);
});

test('Chladnička: nepotvrzená změna do 15 s', async ({ page }) => {
  await page.clock.install();
  await openCooler(page, '?cooler=unconfirmed');
  const dialog = await openSheet(page, 1);
  await dialog.getByTestId('wine-zone-1-plus').click();
  await expect(dialog.getByTestId('wine-zone-1-note')).toHaveText('Odesílám…');
  await page.clock.fastForward(15_500);
  await expect(dialog.getByTestId('wine-zone-1-note')).toHaveText(
    'Chladnička zatím nepotvrdila změnu',
  );
  await expect(dialog.getByTestId('wine-zone-1-target')).toHaveText('12 °C');
});

for (const theme of ['light', 'dark']) {
  for (const [width, height] of [
    [390, 844],
    [800, 1280],
    [1280, 800],
  ] as const) {
    test(`snímky chladničky ${theme} ${width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'Snímky se pořizují jednou.');
      test.setTimeout(240_000); // Seven panel loads and screenshots share one test.
      await page.setViewportSize({ width, height });
      const cooler = card(page);
      const dir = process.env.HB_WINE_UX_DIR ?? 'test-results/wine-ux';
      const shotCard = async (state: string) => {
        await cooler.scrollIntoViewIfNeeded();
        await cooler.screenshot({
          path: `${dir}/karta-${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      };
      const shotSheet = (state: string) =>
        page.screenshot({
          path: `${dir}/dialog-${state}-${theme}-${width}.png`,
          animations: 'disabled',
        });
      const open = (scenario: string) => openCooler(page, `?cooler=${scenario}&theme=${theme}`);

      await openCooler(page, `?cooler=normal&theme=${theme}`, { expand: false });
      await shotCard('pruh');
      await strip(page).click();
      await expect(cooler.getByTestId('wine-zone-1-goal')).toHaveText('cíl 12 °C');
      await shotCard('svetlo-vyp');
      await cooler.getByTestId('wine-cooler-light-switch').click();
      await expect(cooler.getByTestId('wine-cooler-light-switch')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await shotCard('svetlo-zap');
      const dialog = await openSheet(page, 1);
      await shotSheet('zona-1');
      await dialog.getByTestId('wine-zone-tab-2').click();
      await expect(dialog.getByTestId('wine-zone-2-target')).toHaveText('16 °C');
      await shotSheet('zona-2');

      await open('sending');
      await (await openSheet(page, 2)).getByTestId('wine-zone-2-plus').click();
      await expect(sheet(page).getByTestId('wine-zone-2-note')).toHaveText('Odesílám…');
      await shotSheet('odesilani');

      await open('error');
      await (await openSheet(page, 1)).getByTestId('wine-zone-1-plus').click();
      await expect(sheet(page).getByTestId('wine-zone-1-note')).toHaveText(
        'Chladnička příkaz nepřijala.',
      );
      await shotSheet('chyba');

      await open('lightreset');
      await cooler.getByTestId('wine-cooler-light-switch').click();
      await expect(cooler.getByTestId('wine-cooler-reset-2')).toBeVisible();
      await shotCard('varovani-po-svetle');

      await open('readonly');
      await expect(cooler.getByTestId('wine-zone-1-readonly')).toBeVisible();
      await expect(cooler.getByTestId('wine-zone-1-open')).toHaveCount(0);
      await shotCard('jen-cteni');
    });
  }
}
