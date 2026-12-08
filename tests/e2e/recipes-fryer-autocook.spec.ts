import { expect, test as base, type Page } from '@playwright/test';

const test = base.extend<{ consoleErrors: void }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

const FRYER = '/homebrain-recepty/friteza?friteza=1';
const VIEWPORTS = {
  'mobile-s21': { width: 390, height: 844 },
  tablet: { width: 800, height: 1280 },
  desktop: { width: 1280, height: 800 },
};

const writes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __hbRecipesLog: unknown[] }).__hbRecipesLog);

test.beforeEach(async ({ page }, { project }) => {
  await page.setViewportSize(VIEWPORTS[project.name as keyof typeof VIEWPORTS]);
});

type Box = { x: number; y: number; width: number; height: number };

/** WCAG relative-luminance contrast of two computed CSS colours (`rgb()` or `color(srgb …)`). */
const contrast = (page: Page, a: string, b: string) =>
  page.evaluate(
    ([first, second]: [string, string]) => {
      const channels = (css: string) => {
        const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(css);
        if (srgb) return srgb.slice(1, 4).map(Number);
        return css
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((value) => Number(value) / 255);
      };
      const luminance = (css: string) => {
        const [r, g, b] = channels(css).map((c) =>
          c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const [hi, lo] = [luminance(first), luminance(second)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    },
    [a, b] as [string, string],
  );

for (const theme of ['light', 'dark']) {
  test(`AutoCook: výběr, potvrzení a historie (${theme})`, async ({ page }) => {
    // One flow over 110 rows, two dialogs and a reload; a cold dev server needs the headroom.
    test.setTimeout(60_000);
    await page.goto(`${FRYER}&autocook=present&theme=${theme}`);
    await expect(page.locator(`[data-theme="${theme}"]`).first()).toBeVisible();
    const presets = page.getByRole('radio', { name: 'Předvolby' });
    await presets.click();
    const all = page.getByRole('list', { name: 'Všechny programy' });
    await expect(all.getByRole('listitem')).toHaveCount(110);
    await expect(page.getByRole('heading', { name: 'Oblíbené' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Naposledy' })).toHaveCount(0);
    // The page scrolls; the list itself never clips a row.
    expect(await all.evaluate((list) => list.scrollHeight - list.clientHeight)).toBe(0);

    const favourite = all.getByRole('button', { name: 'Oblíbený program Žitné toasty' });
    await favourite.click();
    await expect(favourite).toHaveAttribute('aria-pressed', 'true');
    const favourites = page.getByRole('list', { name: 'Oblíbené' });
    await expect(favourites.getByRole('listitem')).toHaveCount(1);
    await expect(favourites).toContainText('Žitné toasty');

    const row = all.getByRole('listitem').filter({ hasText: 'Kuřecí kousky' });
    const heart = row.getByRole('button', { name: 'Oblíbený program Kuřecí kousky' });
    const run = row.getByRole('button', { name: 'Spustit Kuřecí kousky' });
    const [heartBox, runBox, rowBox] = (await Promise.all(
      [heart, run, row].map(async (target) => (await target.boundingBox())!),
    )) as [Box, Box, Box];
    expect(heartBox.width).toBeGreaterThanOrEqual(48);
    expect(heartBox.height).toBeGreaterThanOrEqual(48);
    expect(heartBox.x).toBeGreaterThan(rowBox.x);
    expect(heartBox.x + heartBox.width).toBeLessThanOrEqual(runBox.x);
    expect(rowBox.height).toBeGreaterThanOrEqual(56);
    await expect(heart).toHaveAttribute('aria-pressed', 'false');

    const search = page.getByRole('searchbox', { name: 'Vyhledat program AutoCook' });
    await expect(search).toHaveAttribute('placeholder', 'Hledat program…');
    const [border, panel] = await Promise.all([
      search.evaluate((input) => getComputedStyle(input).borderTopColor),
      page
        .getByTestId('fryer-presets')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    ]);
    expect(await contrast(page, border, panel)).toBeGreaterThanOrEqual(3);

    const width = page.viewportSize()!.width;
    if (width >= 1200) {
      const [first, second] = (await Promise.all(
        [0, 1].map(async (n) => (await all.getByRole('listitem').nth(n).boundingBox())!),
      )) as [Box, Box];
      expect(second.y).toBe(first.y);
      const searchBox = (await search.boundingBox())!;
      expect(searchBox.x).toBe(first.x);
      expect(searchBox.x + searchBox.width).toBeCloseTo(second.x + second.width, 0);
      expect(searchBox.x + searchBox.width).toBeGreaterThan(width * 0.9);
    }

    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await heart.evaluate((button) => getComputedStyle(button).backgroundColor)).toBe(
      'rgba(0, 0, 0, 0)',
    );
    await page.screenshot({
      path: `test-results/fryer-programs/${width}-${theme}-programy.png`,
    });

    await search.fill('pecene');
    const results = page.getByRole('list', { name: 'Výsledky hledání' });
    await expect(results.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Oblíbené' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Vymazat hledání' }).click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(all.getByRole('listitem')).toHaveCount(110);
    await search.fill('pecene');

    const program = results.getByRole('button', { name: 'Spustit Pečené brambory' });
    await expect(program).toBeEnabled();
    await program.click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Fritéza začne hned hřát.');
    await expect(dialog.locator('strong')).toHaveText('Zkontrolujte, že je koš zasunutý.');
    await expect(dialog).toContainText('pokud program začíná předehřevem');
    const confirm = dialog.getByRole('button', { name: 'Spustit program' });
    await expect(confirm).toHaveAttribute('data-variant', 'primary');
    const padding = await dialog.evaluate((sheet) =>
      parseFloat(getComputedStyle(sheet).paddingBottom),
    );
    expect(padding).toBeGreaterThanOrEqual(24);
    await expect.poll(() => writes(page)).toEqual([]);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `test-results/fryer-programs/${width}-${theme}-potvrzeni.png`,
    });
    await dialog.getByRole('button', { name: 'Zrušit' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await writes(page)).toEqual([]);

    await program.click();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(await writes(page)).toEqual([
      {
        kind: 'select.select_option',
        payload: { entity_id: 'select.demo_fryer_autocook_program', option: 'Pečené brambory' },
      },
      {
        kind: 'button.press',
        payload: { entity_id: 'button.demo_fryer_send_autocook_program' },
      },
    ]);

    await page.reload();
    await presets.click();
    await expect(page.getByRole('list', { name: 'Oblíbené' })).toContainText('Žitné toasty');
    await expect(page.getByRole('list', { name: 'Naposledy' })).toContainText('Pečené brambory');
  });
}

for (const scenario of ['missing', 'offline']) {
  test(`AutoCook: zachová stávající Předvolby (${scenario})`, async ({ page }) => {
    await page.goto(`${FRYER}&autocook=${scenario}`);
    await page.getByRole('radio', { name: 'Předvolby' }).click();
    await expect(page.getByTestId('fryer-presets')).toContainText(
      'Vestavěné programy spustíte jen na fritéze',
    );
    await expect(page.getByRole('searchbox', { name: 'Vyhledat program AutoCook' })).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
  });
}

test('AutoCook: se zhasnutým displejem vyzve k probuzení panelu', async ({ page }) => {
  await page.goto(`${FRYER}&autocook=asleep`);
  await page.getByRole('radio', { name: 'Předvolby' }).click();
  const presets = page.getByTestId('fryer-presets');
  await expect(presets.getByRole('status')).toHaveText('Probuďte fritézu na panelu (hlavní menu)');
  await expect(presets.getByRole('button', { name: 'Spustit Pečené brambory' })).toBeDisabled();
  expect(await writes(page)).toEqual([]);
});

test('AutoCook: spuštění během pečení je zamčené', async ({ page }) => {
  await page.goto(`${FRYER}&autocook=running`);
  const presets = page.getByTestId('fryer-presets');
  await expect(presets.getByRole('status')).toContainText('Fritéza právě peče');
  await expect(presets.getByRole('button', { name: 'Spustit Pečené brambory' })).toBeDisabled();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});
