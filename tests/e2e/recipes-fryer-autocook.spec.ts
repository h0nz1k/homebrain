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

for (const theme of ['light', 'dark']) {
  test(`AutoCook: výběr, potvrzení a historie (${theme})`, async ({ page }) => {
    await page.goto(`${FRYER}&autocook=present&theme=${theme}`);
    await expect(page.locator(`[data-theme="${theme}"]`).first()).toBeVisible();
    const presets = page.getByRole('radio', { name: 'Předvolby' });
    await presets.click();
    const programs = page.getByRole('list', { name: 'Programy AutoCook' });
    await expect(programs.getByRole('listitem')).toHaveCount(110);
    const favourite = page.getByRole('button', { name: 'Oblíbený program Žitné toasty' });
    await favourite.click();
    expect((await favourite.boundingBox())?.width).toBeGreaterThanOrEqual(48);
    await expect(favourite).toHaveAttribute('aria-pressed', 'true');
    await expect(programs.getByRole('listitem').first()).toContainText('Žitné toasty');
    const width = page.viewportSize()!.width;
    await page.screenshot({
      path: `test-results/fryer-programs/${width}-${theme}-programy.png`,
    });

    const search = page.getByRole('searchbox', { name: 'Vyhledat program AutoCook' });
    await search.fill('pecene');
    await expect(programs.getByRole('listitem')).toHaveCount(1);
    const program = page.getByRole('button', { name: 'Spustit Pečené brambory' });
    await expect(program).toBeEnabled();
    expect((await program.boundingBox())?.height).toBeGreaterThanOrEqual(48);
    await program.click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Koš musí být zasunutý');
    await expect(dialog).toContainText('cloud Philips');
    await expect.poll(() => writes(page)).toEqual([]);
    await page.screenshot({
      path: `test-results/fryer-programs/${width}-${theme}-potvrzeni.png`,
    });
    await dialog.getByRole('button', { name: 'Zrušit' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await writes(page)).toEqual([]);

    await program.click();
    await dialog.getByRole('button', { name: 'Spustit program' }).click();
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
    await expect(programs.getByRole('listitem').nth(0)).toContainText('Žitné toasty');
    await expect(programs.getByRole('listitem').nth(1)).toContainText('Pečené brambory');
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

test('AutoCook: spuštění během pečení je zamčené', async ({ page }) => {
  await page.goto(`${FRYER}&autocook=running`);
  const presets = page.getByTestId('fryer-presets');
  await expect(presets.getByRole('status')).toContainText('Fritéza právě peče');
  await expect(presets.getByRole('button', { name: 'Spustit Pečené brambory' })).toBeDisabled();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});
