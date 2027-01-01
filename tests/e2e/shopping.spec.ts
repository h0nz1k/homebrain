import { editShoppingList, expectListLayout, shoppingListRoot } from './editable-list';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Nákupy page (#291) against the synthetic API (`?shopping=`): views, add + undo, the list
 * bar never covering the last row, no horizontal overflow, 44 px targets; screenshots of the
 * start and full state at 390 and 1280 px in both themes (desktop project only).
 */

async function noOverflow(page: Page) {
  const width = await page.evaluate(() => ({
    total: document.documentElement.scrollWidth,
    visible: document.documentElement.clientWidth,
  }));
  expect(width.total).toBeLessThanOrEqual(width.visible + 1);
}

test('hledá, filtruje, přidá na seznam a vrátí', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/homebrain-nakupy?shopping=full');
  const rows = page.getByTestId('sp-row');
  await expect(page.getByRole('heading', { name: 'Co kupujete' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bez lepku nebo bez laktózy' })).toBeVisible();
  await noOverflow(page);

  // Touch targets are at least 44 px high. The add button is drawn lower, so tap its edges:
  // 21 px above and below its middle must still hit it.
  const chip = page.getByRole('group', { name: 'Výběr' }).getByRole('button').first();
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const hits = await page.getByRole('button', { name: 'Na seznam: Vejce M' }).evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    const box = el.getBoundingClientRect();
    const root = el.getRootNode() as Document | ShadowRoot;
    return [-21, 0, 21].map((dy) => {
      const hit = root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2 + dy);
      return hit !== null && el.contains(hit);
    });
  });
  expect(hits).toEqual([true, true, true]);

  const dessert = rows.filter({ hasText: 'Čokoládový dezert bez laktózy a lepku' });
  await expect(dessert.getByRole('img', { name: 'bez lepku' })).toBeVisible();
  await expect(dessert.getByRole('img', { name: 'bez laktózy' })).toBeVisible();

  await page.getByRole('button', { name: 'Na seznam: Vejce M' }).click();
  const toast = page.getByTestId('hb-toast').filter({ hasText: 'Přidáno na seznam: Vejce M' });
  await expect(toast).toBeVisible();
  await expect(rows.filter({ hasText: 'Vejce M' })).toContainText('už na seznamu');
  await toast.getByRole('button', { name: 'Vrátit' }).click();
  await expect(page.getByRole('button', { name: 'Na seznam: Vejce M' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('maslo');
  await page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ }).click();
  await expect(rows.filter({ hasText: 'Máslo' })).toHaveCount(1);

  // The last row stays above the bottom bar (phone / tablet) once scrolled to the end.
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('');
  await expect(page.getByTestId('sp-row')).toHaveCount(20);
  // The shell scrolls an inner container: scroll every scrollable box to its end.
  await page.evaluate(() => {
    for (const el of [document.scrollingElement, ...Array.from(document.querySelectorAll('*'))]) {
      if (el && el.scrollHeight > el.clientHeight + 1) el.scrollTop = el.scrollHeight;
    }
  });
  const bar = page.getByTestId('sp-bar');
  const more = page.getByRole('button', { name: /^Načíst/ });
  await expect(more).toBeVisible();
  if (await bar.isVisible()) {
    const barBox = (await bar.boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(moreBox.y + moreBox.height).toBeLessThanOrEqual(barBox.y);
    await bar.click();
    await expect(page.getByRole('dialog', { name: 'Nákupní seznam' })).toBeVisible();
  } else {
    await expect(page.getByTestId('sp-panel')).toBeInViewport();
  }
});

test('stavy: bez účtenek, bez seznamu, chyba', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/homebrain-nakupy?shopping=start');
  await page
    .getByRole('group', { name: 'Výběr' })
    .getByRole('button', { name: /^Co kupujete/ })
    .click();
  await expect(page.getByText(/Naplní se po importu účtenek/)).toBeVisible();
  await page.goto('/homebrain-nakupy?shopping=nolist');
  await expect(page.getByTestId('sp-row').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^Na seznam:/ })).toHaveCount(0);
  await page.goto('/homebrain-nakupy?shopping=error');
  await page.getByRole('button', { name: 'Zkusit znovu' }).click();
  await expect(page.getByTestId('sp-row').first()).toBeVisible({ timeout: 15_000 });
  await noOverflow(page);
});

// Screenshots go outside the repo when HB_SHOTS is set (Playwright wipes test-results).
const SHOTS = process.env.HB_SHOTS ?? 'test-results/shopping';

test('Nákupy upraví, přesunou, smažou a vrátí položku sdíleného seznamu', async ({ page }) => {
  await page.goto('/homebrain-nakupy?shopping=full');
  await expect(page.getByTestId('sp-panel')).toBeAttached();
  await editShoppingList(page, await shoppingListRoot(page));
});

for (const theme of ['dark', 'light']) {
  test(`snímky sdíleného seznamu – ${theme}`, async ({ page }, testInfo) => {
    test.skip(!process.env.HB_SHOTS || testInfo.project.name !== 'desktop', 'local visual review');
    test.setTimeout(240_000);
    for (const [width, height] of [
      [360, 800],
      [800, 1280],
      [1280, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      const photo = async (view: string, state: string) => {
        await page.screenshot({
          path: `${SHOTS}/shared-${view}-${theme}-${width}-${state}.png`,
        });
      };
      await page.goto(`/homebrain-nakupy?shopping=full&theme=${theme}`);
      await expect(page.getByTestId('sp-panel')).toBeAttached({ timeout: 20_000 });
      await editShoppingList(page, await shoppingListRoot(page), (state) => photo('nakupy', state));

      await page.goto(`/homebrain-rodina?role=adult&theme=${theme}`);
      const card = page.getByTestId('family-shopping');
      await expect(card.getByTestId('family-shop-colh')).toBeVisible({ timeout: 20_000 });
      const showCard = () => card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await showCard();
      await editShoppingList(page, card, async (state) => {
        if (state !== 'dragging') await showCard();
        await photo('rodina', state);
      });

      for (const [variant, query] of [
        ['child', 'role=child'],
        ['kiosk', 'kiosk=1'],
      ]) {
        await page.goto(`/homebrain-rodina?${query}&theme=${theme}`);
        await expect(card.getByRole('checkbox').first()).toBeVisible({ timeout: 20_000 });
        await showCard();
        await expect(card.getByTestId('editable-list-input')).toBeInViewport({ ratio: 1 });
        await expectListLayout(card);
        await photo('rodina', variant!);
      }
    }
  });
}

/** Gap under „Obvyklé“: page CSS used to zero the heading margin, so the chips sat on the title. */
async function expectUsualGap(root: Locator) {
  const heading = root.getByRole('heading', { name: 'Obvyklé' });
  await expect(heading).toBeVisible();
  const metrics = await heading.evaluate((el) => {
    const style = getComputedStyle(el);
    const chips = el.parentElement!.querySelector('[data-testid="shop-usual"]')!;
    return {
      marginTop: parseFloat(style.marginTop),
      marginBottom: parseFloat(style.marginBottom),
      gap: chips.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
    };
  });
  expect(metrics.marginTop).toBe(20);
  expect(metrics.marginBottom).toBe(8);
  expect(metrics.gap).toBeGreaterThanOrEqual(8);
}

test('řádky: symboly jako ikony za názvem, tlačítko u ceny, bez prázdného sloupce', async ({
  page,
}) => {
  await page.goto('/homebrain-nakupy?shopping=full');
  const rows = page.getByTestId('sp-row');
  const milk = rows.filter({ hasText: /^Mléko bez\slaktózy/ }).first();
  const icon = milk.getByRole('img', { name: 'bez laktózy' });
  await expect(icon).toBeVisible();
  const mark = (await icon.locator('svg').boundingBox())!;
  expect(mark.width).toBeGreaterThanOrEqual(16);
  expect(mark.width).toBeLessThanOrEqual(20);
  // The name starts at the row's left edge (no reserved symbol column) and the icon sits
  // on the name line, not under the detail.
  const rowBox = (await milk.boundingBox())!;
  const name = (await milk.locator('.sp-row-name').boundingBox())!;
  const detail = (await milk.locator('.sp-row-detail').boundingBox())!;
  expect(name.x - rowBox.x).toBeLessThanOrEqual(1);
  expect((await icon.boundingBox())!.y).toBeLessThan(detail.y + 2);
  await expect(milk.locator('.sp-row-tags')).toHaveCount(0);
  // The button is right of the product, under the price; rows from 700 px have it beside the
  // price. Its drawn part is lower than the 44 px it takes to touch it.
  const wide = rowBox.width >= 700;
  for (const name of [
    'Vejce M',
    'Toustový chléb celozrnný',
    'Čokoládový dezert bez laktózy a lepku',
  ]) {
    const offer = rows.filter({ hasText: name }).first();
    const row = (await offer.boundingBox())!;
    const price = (await offer.locator('.sp-row-price strong').boundingBox())!;
    const facts = (await offer.locator('.sp-row-facts').boundingBox())!;
    const add = offer.getByRole('button', { name: `Na seznam: ${name}` });
    const button = (await add.boundingBox())!;
    expect(Math.abs(button.x + button.width - (row.x + row.width))).toBeLessThanOrEqual(1);
    expect(button.x).toBeGreaterThanOrEqual(facts.x + facts.width - 1);
    if (wide) {
      expect(button.x).toBeGreaterThanOrEqual(price.x + price.width);
      const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
      expect(Math.abs(middle(button) - middle(price))).toBeLessThanOrEqual(3);
    } else {
      expect(button.y).toBeGreaterThanOrEqual(price.y + price.height - 1);
    }
    const touch = await add.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const after = getComputedStyle(el, '::after');
      return box.height - parseFloat(after.top) - parseFloat(after.bottom);
    });
    expect(touch).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole('searchbox', { name: 'Hledat v akcích' })).toHaveAttribute(
    'placeholder',
    /^Prohledat \d[\d\u00a0]*\s(akce|akcí|akci)$/,
  );
});

for (const width of [360, 700, 768, 800, 1024, 1280]) {
  test(`šířka ${width}: dlouhý název s poznámkou nezasahuje do obchodu`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'fixed viewports');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/homebrain-nakupy?shopping=full');
    await page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ }).click();
    await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('fusilli');
    const row = page.getByTestId('sp-row').filter({ hasText: 'Těstoviny fusilli' });
    await expect(row).toHaveCount(1);
    const overlap = await row.evaluate((el) => {
      const name = el.querySelector('.sp-row-name')!;
      name.childNodes[0]!.textContent = 'Kaše rýžová bez lepku Dr. Vzorek 50 g';
      const facts = el.querySelector('.sp-row-facts')!.getBoundingClientRect();
      return ['.sp-row-name'].filter((selector) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(selector)!);
        return [
          ...Array.from(range.getClientRects()),
          el.querySelector(selector)!.getBoundingClientRect(),
        ].some(
          (box) =>
            box.right > facts.left + 0.5 &&
            box.left < facts.right - 0.5 &&
            box.bottom > facts.top + 0.5 &&
            box.top < facts.bottom - 0.5,
        );
      });
    });
    expect(overlap).toEqual([]);
    await noOverflow(page);
  });
}

test('počítač: nadpis seznamu zůstane po odrolování pod horní lištou', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'fixed viewport');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/homebrain-nakupy?shopping=full');
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  await page.evaluate(() => {
    for (const el of [document.scrollingElement, ...Array.from(document.querySelectorAll('*'))]) {
      if (el && el.scrollHeight > el.clientHeight + 1) el.scrollTop = el.scrollHeight;
    }
  });
  const heading = page.getByTestId('sp-panel').getByRole('heading', { name: /Nákupní seznam/ });
  await expect(heading).toBeInViewport({ ratio: 1 });
  const visible = await heading.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const root = el.getRootNode() as Document | ShadowRoot;
    const hit = root.elementFromPoint(box.x + 8, box.y + 4);
    return hit !== null && (el.contains(hit) || hit.contains(el));
  });
  expect(visible).toBe(true);
});

for (const width of [360, 390]) {
  test(`telefon ${width}: čipy celé, první akce nad lištou`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'fixed phone viewports');
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await page.goto('/homebrain-nakupy?shopping=full&theme=light');
    const first = page.getByTestId('sp-row').first();
    await expect(first).toBeVisible();
    // Every view chip is whole: inside its group and the viewport, nothing to scroll.
    const group = page.getByRole('group', { name: 'Výběr' });
    const groupBox = (await group.boundingBox())!;
    const chips = group.getByRole('button');
    for (let i = 0; i < (await chips.count()); i++) {
      const box = (await chips.nth(i).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(groupBox.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(groupBox.x + groupBox.width + 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await group.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(chips.filter({ hasText: 'Bez lepku' })).toBeInViewport({ ratio: 1 });
    await expect(chips.filter({ hasText: 'Bez laktózy' })).toBeInViewport({ ratio: 1 });
    // The leaflet warning is one line.
    const summary = page.locator('.sp-leaflets summary > span');
    const lines = await summary.evaluate(
      (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(lines).toBeLessThan(1.5);
    await noOverflow(page);
    if (width === 390) {
      // The first offer is completely visible above the list bar.
      const row = (await first.boundingBox())!;
      const bar = (await page.getByTestId('sp-bar').boundingBox())!;
      expect(row.y + row.height).toBeLessThanOrEqual(bar.y);
    }
    await page.screenshot({
      path: `${SHOTS}/full-light-${width}-viewport.png`,
      animations: 'disabled',
    });
  });
}

test('obvyklé čipy v seznamu: přidání, vrácení, bez vodorovného posunu', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'fixed viewports');
  test.setTimeout(90_000);
  for (const width of [360, 390, 800, 1280]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.goto('/homebrain-nakupy?shopping=full&theme=light');
    await expect(page.getByTestId('sp-row').first()).toBeVisible();
    if (width >= 900) {
      await expect(
        page.getByTestId('sp-panel').getByRole('heading', { name: 'Obvyklé' }),
      ).toBeVisible();
    } else {
      await page.getByTestId('sp-bar').click();
      await expect(page.getByRole('dialog', { name: 'Nákupní seznam' })).toBeVisible();
      await expect(
        page
          .getByRole('dialog', { name: 'Nákupní seznam' })
          .getByRole('heading', { name: 'Obvyklé' }),
      ).toBeVisible();
    }
    await noOverflow(page);
    const usualRoot =
      width >= 900
        ? page.getByTestId('sp-panel')
        : page.getByRole('dialog', { name: 'Nákupní seznam' });
    await expectUsualGap(usualRoot);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-nakupy?shopping=full&theme=light');
  await page.getByTestId('sp-bar').click();
  const sheet = page.getByRole('dialog', { name: 'Nákupní seznam' });
  const chip = sheet.getByRole('button', { name: 'Přidat na seznam: Máslo' });
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await chip.click();
  const toast = page.getByTestId('hb-toast').filter({ hasText: 'Přidáno na seznam: Máslo' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Vrátit' }).click();
  await expect(sheet.getByRole('button', { name: 'Přidat na seznam: Máslo' })).toBeVisible();
});

for (const theme of ['light', 'dark']) {
  test(`snímky Obvyklé – ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one set of screenshots is enough');
    test.setTimeout(90_000);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.goto(`/homebrain-nakupy?shopping=full&theme=${theme}`);
      await expect(page.getByTestId('sp-row').first()).toBeVisible();
      if (width < 900) {
        await page.getByTestId('sp-bar').click();
        await expect(page.getByRole('dialog', { name: 'Nákupní seznam' })).toBeVisible();
      } else {
        await expect(
          page.getByTestId('sp-panel').getByRole('heading', { name: 'Obvyklé' }),
        ).toBeVisible();
      }
      await noOverflow(page);
      const usualRoot =
        width < 900
          ? page.getByRole('dialog', { name: 'Nákupní seznam' })
          : page.getByTestId('sp-panel');
      await expectUsualGap(usualRoot);
      await page.screenshot({
        path: `${SHOTS}/usual-${theme}-${width}.png`,
        fullPage: true,
        animations: 'disabled',
      });
    }
  });
}

for (const theme of ['light', 'dark']) {
  test(`snímky Rodina nákup – ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one set of screenshots is enough');
    test.setTimeout(90_000);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.goto(`/homebrain-rodina?theme=${theme}`);
      const card = page.getByTestId('family-shopping');
      await expect(card).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      await expect(card.getByRole('heading', { name: 'Obvyklé' })).toBeVisible();
      await expectUsualGap(card);
      await noOverflow(page);
      await card.screenshot({
        path: `${SHOTS}/family-${theme}-${width}.png`,
        animations: 'disabled',
      });
    }
  });
}

test('alergeny: sója, Bez sóji, sheet a název bez lepku s lepkem', async ({ page }) => {
  await page.goto('/homebrain-nakupy?shopping=full');
  await page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ }).click();
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('tofu');
  const tofu = page.getByTestId('sp-row').filter({ hasText: 'Tofu natural' });
  await expect(tofu.getByRole('img', { name: 'obsahuje sóju' })).toBeVisible();
  await tofu.getByRole('img', { name: 'obsahuje sóju' }).click();
  await expect(page.getByTestId('sp-offer-sheet')).toContainText('obsahuje sóju');
  await expect(page.getByTestId('sp-offer-sheet')).not.toContainText('Obsahuje: sója');
  await page.getByRole('button', { name: 'Zavřít' }).click();
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('omáčka');
  await expect(
    page.getByTestId('sp-row').filter({ hasText: 'Zeleninová omáčka' }).getByRole('img', {
      name: 'může obsahovat sóju',
    }),
  ).toBeVisible();
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('světlý');
  const bread = page.getByTestId('sp-row').filter({ hasText: 'Chléb bez lepku světlý' });
  await expect(bread).toHaveCount(1);
  await expect(bread.getByRole('img', { name: 'bez lepku' })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('');
  await page
    .getByRole('group', { name: 'Výběr' })
    .getByRole('button', { name: /^Bez sóji/ })
    .click();
  await expect(
    page.getByText(
      'Jen zboží, u kterého obchod uvádí alergeny a sója mezi nimi není. U letáků složení neznáme.',
    ),
  ).toBeVisible();
  await expect(page.getByTestId('sp-row').filter({ hasText: 'Tofu natural' })).toHaveCount(0);
});

test('seznam: přidá, upraví, odškrtne a smaže s vrácením', async ({ page }) => {
  // Ten steps in a row: a busy machine needs more than the default 30 s.
  test.setTimeout(90_000);
  await page.goto('/homebrain-nakupy?shopping=full');
  await expect(page.getByTestId('sp-row').first()).toBeVisible();
  const bar = page.getByTestId('sp-bar');
  const sheet = page.getByRole('dialog', { name: 'Nákupní seznam' });
  if (await bar.isVisible()) await bar.click();
  const root = (await sheet.isVisible()) ? sheet : page.getByTestId('sp-panel');
  await root.getByRole('textbox', { name: 'Přidat položku' }).fill('Čaj');
  await root.getByRole('button', { name: 'Přidat', exact: true }).click();
  await expect(root.getByText('Čaj')).toBeVisible();
  await root.getByRole('checkbox', { name: 'Koupeno: Čaj' }).click();
  await expect(root.getByText(/Koupeno/)).toBeVisible();
  await root.getByRole('button', { name: 'Mléko', exact: true }).click();
  await expect(root.getByRole('textbox', { name: 'Upravit položku' })).toBeVisible();
  await expect(root.getByRole('button', { name: 'Smazat Mléko' })).toHaveCount(0);
  await expect(root.getByRole('button', { name: 'Uložit' })).toBeVisible();
  await expect(root.getByRole('button', { name: 'Zrušit' })).toBeVisible();
  await root.getByRole('textbox', { name: 'Upravit položku' }).fill('Mléko 1 l');
  await root.getByRole('button', { name: 'Uložit' }).click();
  await expect(root.getByText('Mléko 1 l')).toBeVisible();
  await root.getByRole('button', { name: 'Smazat Banány' }).click();
  await expect(root.getByText(/Smazáno/)).toBeVisible();
  await root.getByRole('button', { name: 'Vrátit' }).click();
  await expect(root.getByText('Banány')).toBeVisible();
});

test('úprava řádku: vstup nahoře, Uložit a Zrušit spolu, koš schovaný', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'šířky 360/800/1280 stačí jednou');
  for (const width of [360, 800, 1280]) {
    await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
    await page.goto('/homebrain-nakupy?shopping=full');
    await expect(page.getByTestId('sp-row').first()).toBeVisible();
    const bar = page.getByTestId('sp-bar');
    const sheet = page.getByRole('dialog', { name: 'Nákupní seznam' });
    if (await bar.isVisible()) await bar.click();
    const root = (await sheet.isVisible()) ? sheet : page.getByTestId('sp-panel');
    await root.getByRole('button', { name: 'Mléko', exact: true }).click();
    const input = root.getByRole('textbox', { name: 'Upravit položku' });
    const save = root.getByRole('button', { name: 'Uložit' });
    const cancel = root.getByRole('button', { name: 'Zrušit' });
    await expect(input).toBeVisible();
    await expect(root.getByRole('button', { name: 'Smazat Mléko' })).toHaveCount(0);
    const handle = root.getByRole('button', { name: 'Posunout Mléko' });
    const check = root.getByRole('checkbox', { name: 'Koupeno: Mléko' });
    const inputBox = (await input.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    const cancelBox = (await cancel.boundingBox())!;
    const handleBox = (await handle.boundingBox())!;
    const checkBox = (await check.boundingBox())!;
    const mid = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(Math.abs(mid(handleBox) - mid(inputBox))).toBeLessThan(8);
    expect(Math.abs(mid(checkBox) - mid(inputBox))).toBeLessThan(8);
    expect(saveBox.y).toBeGreaterThan(inputBox.y + inputBox.height - 4);
    expect(Math.abs(saveBox.y - cancelBox.y)).toBeLessThan(4);
    // Buttons start at the input's left edge, clear of the row divider below.
    expect(Math.abs(saveBox.x - inputBox.x)).toBeLessThanOrEqual(1);
    const rowBox = (await root
      .locator('li[data-list-uid]:has(input[aria-label="Upravit položku"])')
      .boundingBox())!;
    expect(rowBox.y + rowBox.height - (saveBox.y + saveBox.height)).toBeGreaterThanOrEqual(8);
    // The input stays inside its row: nothing scrolls the list sideways.
    expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
    const sideways = await root
      .locator('.hb-editable-list-edit-root')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBeLessThanOrEqual(1);
    const saveBg = await save.evaluate((el) => getComputedStyle(el).backgroundColor);
    const cancelBg = await cancel.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(saveBg).not.toBe(cancelBg);
    await cancel.click();
  }
});

test('legenda: slova na účaří věty, sója v dlaždici jako v řádcích', async ({ page }) => {
  await page.goto('/homebrain-nakupy?shopping=full');
  await page.getByRole('group', { name: 'Výběr' }).getByRole('button', { name: /^Vše/ }).click();
  await page.getByRole('searchbox', { name: 'Hledat v akcích' }).fill('tofu');
  const legend = page.locator('.sp-legend');
  await expect(legend).toBeVisible();
  // Each label against the sentence text right beside it (on phones the legend wraps).
  const offsets = await legend.evaluate((el) => {
    const rects = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
    };
    const isText = (node: Node | null): node is Text => node?.nodeType === Node.TEXT_NODE;
    return Array.from(el.querySelectorAll('.sp-legend-pair')).map((pair) => {
      const label = rects(Array.from(pair.childNodes).find(isText)!);
      const before = isText(pair.previousSibling) ? rects(pair.previousSibling).at(-1) : null;
      const after = isText(pair.nextSibling) ? rects(pair.nextSibling)[0] : null;
      const near = [before?.top, after?.top]
        .filter((top): top is number => top !== undefined)
        .map((top) => Math.abs(top - label.at(-1)!.top));
      return Math.min(...near);
    });
  });
  expect(offsets).toHaveLength(3);
  for (const offset of offsets) expect(offset).toBeLessThanOrEqual(1);
  const tile = (locator: Locator) =>
    locator.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  const rowTile = page
    .getByTestId('sp-row')
    .filter({ hasText: 'Tofu natural' })
    .locator('.hb-diet-soy');
  expect(await tile(legend.locator('.hb-diet-soy'))).toEqual(await tile(rowTile));
});

test('seznam 1280: poslední slovo a ikona se zalomí spolu, Koupeno má šipku', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'panel jen na počítači');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/homebrain-nakupy?shopping=full');
  const panel = page.getByTestId('sp-panel');
  const name = panel.getByRole('button', { name: 'Chléb bez lepku', exact: true });
  await expect(name).toBeVisible();
  const marks = panel.getByRole('button', { name: 'Chléb bez lepku: bez lepku' });
  // Siblings: the icon button is not inside the name that starts editing.
  await expect(name.locator('.sp-marks')).toHaveCount(0);
  const lastWord = await name.evaluate((el) => {
    const range = document.createRange();
    const [head, tail] = [el.querySelector('.hb-editable-list-head')!.firstChild!, el.lastChild!];
    range.setStart(head, head.textContent!.lastIndexOf('le'));
    range.setEnd(tail, tail.textContent!.length);
    const boxes = Array.from(range.getClientRects()).filter((box) => box.width > 0);
    // One line: the word itself is not broken.
    return {
      top: Math.max(...boxes.map((box) => box.top)),
      bottom: Math.min(...boxes.map((box) => box.bottom)),
    };
  });
  const icon = (await marks.locator('svg').boundingBox())!;
  const mid = icon.y + icon.height / 2;
  expect(mid).toBeGreaterThan(lastWord.top);
  expect(mid).toBeLessThan(lastWord.bottom);
  await marks.click();
  await expect(page.getByTestId('sp-marks-sheet')).toBeVisible();
  await page.getByRole('button', { name: 'Zavřít' }).click();
  await expect(panel.getByRole('textbox', { name: 'Upravit položku' })).toHaveCount(0);

  const handle = (await panel.getByRole('button', { name: 'Posunout Mléko' }).boundingBox())!;
  const check = (await panel.getByRole('checkbox', { name: 'Koupeno: Mléko' }).boundingBox())!;
  const label = (await panel.locator('.hb-editable-list-check').first().boundingBox())!;
  expect(handle.width).toBeGreaterThanOrEqual(44);
  expect(label.width).toBeGreaterThanOrEqual(44);
  expect(check.x - (handle.x + handle.width)).toBeLessThan(16);

  const summary = panel.locator('.hb-editable-list-done summary');
  const turn = () => summary.locator('svg').evaluate((el) => getComputedStyle(el).transform);
  const closed = await turn();
  await summary.click();
  await expect(panel.locator('.hb-editable-list-done')).toHaveAttribute('open', '');
  await expect.poll(turn).not.toBe(closed);
});

for (const width of [360, 1280]) {
  test(`seznam ${width}: dlouhé slovo nezasahuje do koše a ikona drží u názvu`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'obě šířky stačí jednou');
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/homebrain-nakupy?shopping=full');
    await expect(page.getByTestId('sp-row').first()).toBeVisible();
    if (width < 900) await page.getByTestId('sp-bar').click();
    const root =
      width < 900
        ? page.getByRole('dialog', { name: 'Nákupní seznam' })
        : page.getByTestId('sp-panel');
    const names = [
      'Pomeranče/mandarinky',
      'Pomeranče/mandarinky (bez lepku)',
      'Jogurt pomerančovomandarinkový bezlaktózový',
      'Mouka bezlepková bezlaktózová',
      'Sušenky bezlepkové WWWWWWWWWWWWWWWW',
    ];
    for (const name of names) {
      await root.getByRole('textbox', { name: 'Přidat položku' }).fill(name);
      await root.getByRole('button', { name: 'Přidat', exact: true }).click();
      const row = root.locator('li').filter({
        has: page.getByRole('button', { name: `Smazat ${name}`, exact: true }),
      });
      await expect(row).toBeVisible();
      const box = await row.evaluate((li) => {
        const range = document.createRange();
        range.selectNodeContents(li.querySelector('.hb-editable-list-name')!);
        const text = Array.from(range.getClientRects()).filter((r) => r.width > 0);
        const icons = Array.from(li.querySelectorAll('.sp-marks svg'), (svg) =>
          svg.getBoundingClientRect(),
        );
        const last = text[text.length - 1]!;
        return {
          right: Math.max(...[...text, ...icons].map((r) => r.right)),
          bin: li.querySelector('.hb-editable-list-bin')!.getBoundingClientRect().left,
          icons: icons.length,
          together: icons.every((r) => {
            const mid = (r.top + r.bottom) / 2;
            return mid > last.top && mid < last.bottom;
          }),
        };
      });
      expect(box.right, name).toBeLessThanOrEqual(box.bin);
      expect(box.together, name).toBe(true);
      if (name !== names[0]) expect(box.icons, name).toBeGreaterThan(0);
    }
    await root.screenshot({ path: `${SHOTS}/list-long-${width}.png`, animations: 'disabled' });
  });
}

for (const theme of ['light', 'dark']) {
  test(`snímky Nákupů – ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'one set of screenshots is enough');
    test.setTimeout(120_000);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      for (const state of ['start', 'full']) {
        await page.goto(`/homebrain-nakupy?shopping=${state}&theme=${theme}`);
        await expect(page.getByTestId('sp-row').first()).toBeVisible();
        await noOverflow(page);
        await page.screenshot({
          path: `${SHOTS}/${state}-${theme}-${width}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
  });
}

for (const width of [360, 1280]) {
  test(`seznam ${width}: tažený řádek jede za prstem, ostatní uhnou a pořadí zůstane`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'obě šířky stačí jednou');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/homebrain-nakupy?shopping=full');
    await expect(page.getByTestId('sp-row').first()).toBeVisible();
    if (width < 900) await page.getByTestId('sp-bar').click();
    const root =
      width < 900
        ? page.getByRole('dialog', { name: 'Nákupní seznam' })
        : page.getByTestId('sp-panel');
    const list = root.locator('.hb-editable-list-items').first();
    const names = () => list.locator('.hb-editable-list-name').allTextContents();
    const handle = root.getByRole('button', { name: 'Posunout Mléko' });
    await expect(handle).toBeVisible();
    // The sheet slides in; measure only once it stands still.
    let last = -1;
    await expect
      .poll(async () => {
        const y = (await handle.boundingBox())!.y;
        const still = y === last;
        last = y;
        return still;
      })
      .toBe(true);
    const order = await names();
    expect(order[0]).toBe('Mléko');
    const row = list.locator('li').first();
    const second = list.locator('li').nth(1);
    const third = list.locator('li').nth(2);
    const rowStart = (await row.boundingBox())!;
    const secondStart = (await second.boundingBox())!;
    const thirdStart = (await third.boundingBox())!;
    const grip = (await handle.boundingBox())!;
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    const travel = thirdStart.y - rowStart.y;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + travel, { steps: 8 });
    await expect(row).toHaveAttribute('data-held', 'true');
    expect(Math.abs((await row.boundingBox())!.y - rowStart.y - travel)).toBeLessThan(2);
    await expect
      .poll(async () => Math.round((await second.boundingBox())!.y - secondStart.y))
      .toBeLessThan(-40);
    await page.mouse.up();
    await expect.poll(names).toEqual([order[1], order[2], order[0], ...order.slice(3)]);
    await expect(list).not.toHaveAttribute('data-sorting', /.+/);
  });
}
