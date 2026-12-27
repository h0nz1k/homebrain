import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const today = '/homebrain-dnes';
const changelog = `${today}/changelog`;
const screenshots = 'test-results/changelog';

function changelogNav(page: Page) {
  return page.getByRole('navigation', { name: 'Informace o HomeBrainu' });
}

async function openChangelog(page: Page, query = '') {
  await page.goto(`${today}${query}`);
  const navigation = changelogNav(page);
  await expect(navigation.getByText(/^Verze /)).toBeVisible();
  await navigation.getByRole('link', { name: /Co je nového/ }).click();
  await expect(page.getByRole('heading', { name: 'Co je nového', exact: true })).toBeVisible();
}

/**
 * Open the releases folded behind "Zobrazit starší verze" when there are any. The default view
 * shows only the newest releases, so a fixed older PR moves out of it with every new release
 * (#271); expanding keeps the checks independent of how many releases exist.
 */
async function expandOlder(page: Page) {
  await expect(page.getByRole('link', { name: /Pull request #/ }).first()).toBeVisible();
  const older = page.getByRole('button', { name: 'Zobrazit starší verze' });
  if (await older.isVisible()) {
    await older.click();
    await expect(page.getByRole('button', { name: 'Skrýt starší verze' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  }
}

test('otevře historii, označí nainstalovanou verzi a skryje odznak Nové', async ({ page }) => {
  await page.goto(today);
  const navigation = changelogNav(page);
  await expect(navigation.getByText('Nové', { exact: true })).toBeVisible();
  await expect(navigation.getByRole('link')).toHaveAttribute('href', changelog);
  await navigation.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Co je nového' })).toBeVisible();
  await expect(page.getByText('Nainstalováno')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zobrazit starší verze' })).toBeVisible();

  await page.goBack();
  await expect(navigation.getByText('Nové', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(navigation.getByText('Nové', { exact: true })).toHaveCount(0);
});

test('vyhledá skloňovaný český text a odkáže na původní PR a issue', async ({ page }) => {
  await openChangelog(page);
  const search = page.getByRole('searchbox', { name: 'Hledat změny' });
  await search.fill('chladnicka');
  await expect(page.locator('mark', { hasText: 'chladničky' }).first()).toBeVisible();
  await expect(page).toHaveURL(/[?&]q=chladnicka/);
  const pull = page.getByRole('link', { name: /Pull request #235/ });
  await expect(pull).toHaveAttribute('href', 'https://github.com/h0nz1k/homebrain/pull/235');
  await expect(pull).toHaveAttribute('target', '_blank');
  await expect(pull).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('link', { name: /Issue #234/ })).toHaveAttribute(
    'href',
    'https://github.com/h0nz1k/homebrain/issues/234',
  );
  await expect(page.getByRole('button', { name: 'Zobrazit starší verze' })).toHaveCount(0);
  await page.reload();
  await expect(search).toHaveValue('chladnicka');
  await expect(pull).toBeVisible();
});

test('kombinuje typ s modulem, vrátí filtr Zpět a umí zrušit prázdný výsledek', async ({
  page,
}) => {
  await openChangelog(page);
  const improved = page.getByRole('button', { name: 'Vylepšení' });
  await improved.click();
  const module = page.getByRole('combobox', { name: 'Modul' });
  await module.selectOption('weather');
  await expect(improved).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/type=improved&module=weather/);
  await expect(page.getByRole('link', { name: /Pull request #231/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Pull request #235/ })).toHaveCount(0);

  await page.goBack();
  await expect(module).toHaveValue('');
  await expect(improved).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('searchbox').fill('žádná taková změna');
  await expect(
    page.getByRole('heading', { name: 'Žádné změny neodpovídají výběru' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Zrušit filtry' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page).toHaveURL(new RegExp(`${changelog}$`));
  await expandOlder(page);
  await expect(page.getByRole('link', { name: /Pull request #235/ })).toBeVisible();
});

test('běžné role stránku otevřou a režimy kiosku ji nenačtou', async ({ page }) => {
  await page.goto(`${changelog}?session=guest`);
  await expect(page.getByRole('heading', { name: 'Co je nového' })).toBeVisible();

  const historyRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/changelog.json'))
      historyRequests.push(request.url());
  });
  for (const address of [
    `${changelog}?kiosk=1`,
    `${changelog}?session=kiosk`,
    '/homebrain-kiosk/changelog',
  ]) {
    await page.goto(address);
    await expect(page.locator('.hb-shell')).toHaveAttribute('data-kiosk', 'true');
    await expect(changelogNav(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Co je nového' })).toHaveCount(0);
  }
  expect(historyRequests).toHaveLength(0);
});

for (const theme of ['dark', 'light']) {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 1280 },
    { width: 1280, height: 900 },
  ]) {
    test(`snímky changelogu ${theme} ${viewport.width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop');
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await mkdir(screenshots, { recursive: true });

      async function capture(state: string) {
        await expect(page.locator('.hb-shell')).toHaveAttribute('data-theme', theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          viewport.width,
        );
        await page.screenshot({
          path: `${screenshots}/${state}-${theme}-${viewport.width}.png`,
          animations: 'disabled',
        });
      }

      await page.goto(`${today}?theme=${theme}`);
      const navigation = changelogNav(page);
      await expect(navigation.getByText('Nové', { exact: true })).toBeVisible();
      await capture('odznak');

      await navigation.getByRole('link').click();
      await expect(page.getByText('Nainstalováno')).toBeVisible();
      const controls = page.getByRole('region', { name: 'Filtry změn' });
      for (const control of await controls.locator('input, select, button').all()) {
        expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
      await capture('vychozi');

      const search = page.getByRole('searchbox', { name: 'Hledat změny' });
      await search.fill('chladnicka');
      await expect(page.locator('mark', { hasText: 'chladničky' }).first()).toBeVisible();
      await capture('hledani');

      await search.clear();
      await page.getByRole('button', { name: 'Vylepšení' }).click();
      await page.getByRole('combobox', { name: 'Modul' }).selectOption('weather');
      await expect(page.getByRole('link', { name: /Pull request #231/ })).toBeVisible();
      await capture('filtry');

      await search.fill('žádná taková změna');
      await expect(page.getByRole('button', { name: 'Zrušit filtry' })).toBeVisible();
      await capture('prazdno');
    });
  }
}

test('výchozí pohled při 1440 × 900 pro vizuální kontrolu v obou tématech', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await page.setViewportSize({ width: 1440, height: 900 });
  await mkdir(screenshots, { recursive: true });
  for (const theme of ['dark', 'light']) {
    await page.goto(`${changelog}?theme=${theme}`);
    await expect(page.getByText('Nainstalováno')).toBeVisible();
    await page.screenshot({
      path: `${screenshots}/vychozi-${theme}-1440.png`,
      animations: 'disabled',
    });
  }
});
