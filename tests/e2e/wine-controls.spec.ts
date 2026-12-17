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
  await expect(warning).toContainText(
    'Po přepnutí světla se změnila cílová teplota zóny 1 (z 12 na 5 °C)',
  );
  await expect(cooler.getByTestId('wine-cooler-reset-2')).toContainText('zóny 2 (z 16 na 5 °C)');
  await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('minimum 5 °C');
  await warning.getByRole('button', { name: 'Vrátit 12 °C' }).click();
  await expect(cooler.getByTestId('wine-zone-1-target')).toHaveText('Cíl 12 °C');
  await expect(warning).toHaveCount(0);
  await cooler.getByRole('button', { name: 'Ponechat 5 °C' }).click();
  await expect(cooler.getByTestId('wine-cooler-resets')).toHaveCount(0);
});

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

      await open('sending');
      await cooler.getByTestId('wine-zone-1-plus').click();
      await expect(cooler.getByTestId('wine-zone-1-note')).toHaveText('Odesílám…');
      const disabled = cooler.getByTestId('wine-zone-2-minus');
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
      await shot('varovani-po-svetle');

      await open('readonly');
      await expect(cooler.getByTestId('wine-cooler-light')).toBeVisible();
      await expect(cooler.getByTestId('wine-zone-1-controls')).toHaveCount(0);
      await expect(cooler.getByTestId('wine-zone-1-readonly')).toBeVisible();
      await shot('jen-cteni');
    });
  }
}
