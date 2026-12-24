import { expect, test } from '@playwright/test';

test('přidá kávu, doplní datum, otevře, dopije, vrátí a ohodnotí', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/homebrain-kava?coffee=empty');
  const app = page.getByRole('region', { name: 'Katalog kávy' });
  await expect(app.getByText('Katalog je prázdný')).toBeVisible();
  await app.getByRole('button', { name: 'Přidat kávu' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Název', { exact: true }).fill('Ranní vzorek');
  await sheet.getByLabel('Značka / pražírna').fill('Pražírna Vzor');
  await sheet.getByLabel('Počet balení').fill('2');
  await sheet.getByLabel('Intenzita').selectOption('4.5');
  await sheet.getByLabel('Kyselost').selectOption('2');
  await sheet.getByLabel('Zdroj profilu').selectOption('own');
  await sheet.getByRole('button', { name: 'Uložit kávu' }).click();

  await page.getByRole('button', { name: 'Doplnit datum' }).click();
  await sheet.getByLabel('Minimální trvanlivost').fill('08/2026');
  await sheet.getByRole('button', { name: 'Uložit', exact: true }).click();
  await expect(page.getByText('Datum uloženo.')).toBeVisible();

  await expect(page.locator('.cf-card')).not.toContainText('Intenzita');
  await page.getByRole('button', { name: 'Ranní vzorek', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Ranní vzorek' })).toBeVisible();
  const profile = page.getByRole('region', { name: 'Chuťový profil' });
  await expect(profile.getByText('4,5 z 5')).toBeVisible();
  await expect(profile.getByText('2 z 5')).toBeVisible();
  await expect(profile.getByText('Vlastní hodnocení')).toBeVisible();
  await expect(profile.getByText('Hořkost')).toHaveCount(0);
  const bag = page.locator('.cf-package').filter({ hasText: '08/2026' });
  await bag.getByRole('button', { name: 'Otevřít balení' }).click();
  await expect(bag.getByText('Otevřené', { exact: true })).toBeVisible();
  await bag.getByRole('button', { name: 'Dopito', exact: true }).click();
  await expect(bag.getByText('Dopité', { exact: true })).toBeVisible();
  await page
    .getByRole('status')
    .filter({ hasText: 'Dopito.' })
    .getByRole('button', { name: 'Vrátit zpět' })
    .click();
  await expect(bag.getByText('Otevřené', { exact: true })).toBeVisible();
  // Stars save on tap like wine (#273); the note draft survives and has its own button.
  const rating = page.getByRole('group', { name: 'Hodnocení' });
  await page.getByLabel('Poznámka').fill('Jemná chuť.');
  await rating.getByRole('button', { name: '5 z 5' }).click();
  await expect(page.getByText('Hodnocení uloženo: 5 z 5')).toBeVisible();
  await rating.getByRole('button', { name: '5 z 5' }).click();
  await expect(page.getByText('Hodnocení uloženo: 4,5 z 5')).toBeVisible();
  await expect(rating.getByRole('button', { name: '5 z 5' })).toHaveAttribute(
    'aria-pressed',
    'mixed',
  );
  await expect(page.getByLabel('Poznámka')).toHaveValue('Jemná chuť.');
  await page.getByRole('button', { name: 'Uložit poznámku' }).click();
  await expect(page.getByText('Poznámka uložena')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Hodnocení 4,5 z 5' }).first()).toBeVisible();
  for (const button of await rating.getByRole('button').all()) {
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test('z přehledu otevře balení bez data a zavře list tlačítkem Zpět', async ({ page }) => {
  await page.goto('/homebrain-kava');
  const missing = page.getByRole('button', { name: /Datum chybí.*balení/ });
  await missing.click();
  await expect(missing).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cf-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Doplnit datum' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Doplnit datum' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('xpath=ancestor::*[@data-theme][1]')).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(missing).toHaveAttribute('aria-pressed', 'true');
});

test('doplní jedno datum oběma balením bez data a nápověda formátu zůstává vidět', async ({
  page,
}) => {
  await page.goto('/homebrain-kava');
  const card = page.locator('.cf-card').filter({ hasText: 'Výběrové zrno' });
  await expect(card.getByText('1 zavřené · 1 otevřené')).toBeVisible();
  await card.getByRole('button', { name: 'Doplnit datum' }).click();
  const dialog = page.getByRole('dialog', { name: 'Doplnit datum' });
  await expect(dialog.getByText('Balení: Otevřené · 250 g')).toBeVisible();
  const field = dialog.getByLabel('Minimální trvanlivost');
  await field.fill('08/20');
  await expect(field).toHaveAccessibleDescription('Např. 15.08.2027 nebo 08/2027');
  await expect(dialog.getByText('Např. 15.08.2027 nebo 08/2027')).toBeVisible();
  const all = dialog.getByLabel('Použít pro všechna balení bez data (2)');
  await expect(all).not.toBeChecked();
  await all.check();
  await field.fill('08/2027');
  await dialog.getByRole('button', { name: 'Uložit', exact: true }).click();
  await expect(page.getByText('Datum uloženo u 2 balení.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Doplnit datum' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Výběrové zrno', exact: true }).click();
  await expect(page.locator('.cf-package').filter({ hasText: '08/2027' })).toHaveCount(2);
});

test('karty v řadě mají patičky ve stejné výšce a text se vejde celý', async ({ page }) => {
  await page.goto('/homebrain-kava');
  const cards = page.locator('.cf-card');
  await expect(cards).toHaveCount(7);
  const boxes = await cards.evaluateAll((nodes) =>
    nodes.map((node) => ({
      row: Math.round(node.getBoundingClientRect().top),
      footer: Math.round(node.querySelector('.cf-card-footer')!.getBoundingClientRect().top),
    })),
  );
  for (const { row, footer } of boxes)
    expect(footer).toBe(boxes.find((box) => box.row === row)!.footer);
  // A rating must not make the roaster line taller than on the unrated cards.
  const brands = await page
    .locator('.cf-card-brand')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
  expect(new Set(brands.map((height) => height.toFixed(1))).size).toBe(1);
  // The plain and the clickable summary tile share their text lines.
  const lines = await page
    .locator('.cf-summary .cf-metric:not(.cf-metric-urgent)')
    .evaluateAll((tiles) =>
      tiles.map((tile) =>
        Array.from(tile.children).map((line) => Math.round(line.getBoundingClientRect().top)),
      ),
    );
  expect(lines).toHaveLength(2);
  expect(lines[1]).toEqual(lines[0]);
  const clipped = await page
    .locator('.cf-card-copy, .cf-card-copy *')
    .evaluateAll(
      (nodes) =>
        nodes.filter(
          (node) =>
            node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline',
        ).length,
    );
  expect(clipped).toBe(0);
});

if (process.env.HB_COFFEE_SCREENSHOTS === '1') {
  for (const theme of ['light', 'dark']) {
    test(`snímky pro kontrolu Kávy – ${theme}`, async ({ page }, testInfo) => {
      test.setTimeout(60_000);
      const screenshot = async (stage: string) => {
        await expect(page.locator('.cf-page')).toBeVisible();
        const width = await page
          .locator('.cf-page')
          .evaluate((node) => ({ total: node.scrollWidth, visible: node.clientWidth }));
        expect(width.total).toBeLessThanOrEqual(width.visible + 1);
        await page.screenshot({
          path: `test-results/coffee-r2/${testInfo.project.name}-${theme}-${stage}.png`,
          animations: 'disabled',
        });
      };
      await page.goto(`/homebrain-kava?theme=${theme}`);
      await expect(page.locator('.cf-card')).toHaveCount(7);
      await screenshot('katalog');
      await page.locator('.cf-card-main').first().click();
      await expect(page.getByRole('heading', { name: 'Ukázková směs' })).toBeVisible();
      await screenshot('detail');
      // Half star at 200 % zoom (rating 4,5 in the detail header).
      await page.locator('.cf-hero .cf-rating').evaluate((node) => {
        (node as HTMLElement).style.zoom = '2';
      });
      await page.locator('.cf-hero .cf-rating').screenshot({
        path: `test-results/coffee-r2/${testInfo.project.name}-${theme}-hvezdy-200.png`,
      });
      await page.goto(`/homebrain-kava?theme=${theme}`);
      await page.getByRole('button', { name: 'Přidat kávu' }).click();
      await expect(page.getByRole('dialog', { name: 'Přidat kávu' })).toBeVisible();
      await screenshot('pridani');
      await page.getByRole('button', { name: 'Zavřít', exact: true }).click();
      await page
        .locator('.cf-card')
        .filter({ hasText: 'Výběrové zrno' })
        .getByRole('button', { name: 'Doplnit datum' })
        .click();
      const dateSheet = page.getByRole('dialog', { name: 'Doplnit datum' });
      await dateSheet.getByLabel('Minimální trvanlivost').fill('08/20');
      await screenshot('datum');
      await page.goto(`/homebrain-kava?theme=${theme}&coffee=empty`);
      await expect(page.getByText('Katalog je prázdný')).toBeVisible();
      await screenshot('prazdny');
    });
  }
}

if (process.env.HB_COFFEE_R5_SCREENSHOTS === '1') {
  for (const theme of ['light', 'dark']) {
    test(`snímky chuťového profilu – ${theme}`, async ({ page }, testInfo) => {
      const screenshot = async (stage: string) => {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: `test-results/coffee-r5/${testInfo.project.name}-${theme}-${stage}.png`,
          animations: 'disabled',
        });
      };
      await page.goto(`/homebrain-kava?theme=${theme}`);
      const cards = page.locator('.cf-cards');
      await expect(cards.locator('.cf-card')).toHaveCount(7);
      await expect(cards.locator('.cf-art[data-product] img')).toHaveJSProperty('complete', true);
      await screenshot('katalog');

      await cards.getByRole('button', { name: 'Ukázková směs', exact: true }).click();
      const profile = page.getByRole('region', { name: 'Chuťový profil' });
      await expect(profile.getByRole('term')).toHaveCount(6);
      await expect(page.locator('.cf-hero .cf-art[data-product] img')).toHaveJSProperty(
        'complete',
        true,
      );
      await screenshot('detail-plny');
      await page.getByRole('button', { name: 'Upravit kávu' }).click();
      const form = page.getByRole('dialog');
      await expect(form.getByLabel('Intenzita')).toHaveValue('4.5');
      await screenshot('uprava');

      await page.goto(`/homebrain-kava?theme=${theme}`);
      await cards.getByRole('button', { name: 'Jemný filtr', exact: true }).click();
      await expect(profile.getByRole('term')).toHaveCount(2);
      await screenshot('detail-castecny');
    });
  }
}

test('karta v katalogu ukáže pět hvězd celých, bez oříznutí', async ({ page }) => {
  await page.goto('/homebrain-kava');
  const card = page.locator('.cf-card').filter({ hasText: 'Ukázková směs' });
  const stars = card.getByRole('img', { name: 'Hodnocení 4,5 z 5' });
  await expect(stars).toBeVisible();
  await expect(stars.locator('.hb-rating-star')).toHaveCount(5);
  const cardBox = (await card.boundingBox())!;
  const last = (await stars.locator('.hb-rating-star').last().boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
});

test('hodnocení a tlačítka v detailu nepřesahují odsazení karty', async ({ page }) => {
  await page.goto('/homebrain-kava');
  await page
    .locator('.cf-cards')
    .getByRole('button', { name: 'Ukázková směs', exact: true })
    .click();
  const hero = page.locator('.cf-hero');
  await expect(hero.getByRole('img', { name: 'Hodnocení 4,5 z 5' })).toBeVisible();
  const overflow = await hero.evaluate((node) => {
    const inner =
      node.getBoundingClientRect().right - parseFloat(getComputedStyle(node).paddingRight);
    return Math.max(
      ...Array.from(
        node.querySelectorAll('.hb-rating, .cf-actions button'),
        (child) => child.getBoundingClientRect().right - inner,
      ),
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
});
