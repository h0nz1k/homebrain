import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { editShoppingList, expectListLayout } from './editable-list';

// Rodina (dev mock: synthetic household „Ema“ + „Kuba“, `?role=` role, `?rodina=empty`).

async function open(page: Page, query = '') {
  await page.goto(`/homebrain-rodina${query}`);
  await expect(page.getByTestId('family')).toBeVisible({ timeout: 20_000 });
}

/** The form controls and summary remain clear of the footer at the end of the scrollport. */
async function expectLastControlClear(page: Page) {
  await expect(async () => {
    const r = await page.getByTestId('family-add-chore-sheet').evaluate(async (sheet) => {
      const body = sheet.querySelector<HTMLElement>('.hb-sheet-body')!;
      const foot = sheet.querySelector<HTMLElement>('.hb-sheet-foot')!;
      body.scrollTo({ top: body.scrollHeight, behavior: 'instant' });
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const controls = Array.from(
        sheet.querySelectorAll<HTMLElement>(
          '#fam-add-chore input, #fam-add-chore button, #fam-add-chore [role="radio"]',
        ),
      ).filter((el) => el.getClientRects().length > 0);
      const last = controls.at(-1)!;
      const summary = sheet.querySelector<HTMLElement>('[data-testid="family-chore-summary-box"]')!;
      const footTop = foot.getBoundingClientRect().top;
      const bodyTop = body.getBoundingClientRect().top;
      const covered = (el: HTMLElement) => {
        const b = el.getBoundingClientRect();
        return [b.top + 2, b.bottom - 2].some((y) => {
          const hit = document.elementFromPoint(b.left + b.width / 2, y);
          return !hit || !(el === hit || el.contains(hit));
        });
      };
      return {
        lastBottom: last.getBoundingClientRect().bottom,
        lastTop: last.getBoundingClientRect().top,
        summaryBottom: summary.getBoundingClientRect().bottom,
        footTop,
        bodyTop,
        lastCovered: covered(last),
      };
    });
    expect(r.lastTop).toBeGreaterThanOrEqual(r.bodyTop);
    expect(r.lastBottom).toBeLessThanOrEqual(r.footTop - 12);
    expect(r.summaryBottom).toBeLessThanOrEqual(r.footTop - 12);
    expect(r.lastCovered).toBe(false);
  }).toPass({ timeout: 3000 });
}

/** WCAG contrast of an element's text (or fill) against its composited background. */
async function contrastOf(
  page: Page,
  selector: string,
  prop: 'color' | 'background' | 'underline' | 'borderColor' | 'placeholder' = 'color',
) {
  return page.evaluate(
    ({ selector, prop }) => {
      const ctx = Object.assign(document.createElement('canvas'), {
        width: 1,
        height: 1,
      }).getContext('2d', { willReadFrequently: true })!;
      const rgba = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#000';
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return [r!, g!, b!, a! / 255] as const;
      };
      const over = (top: readonly number[], under: readonly number[]) =>
        [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!));
      const bgOf = (el: Element | null): number[] => {
        const chain: (readonly number[])[] = [];
        for (let n = el; n; n = n.parentElement) {
          const c = rgba(getComputedStyle(n).backgroundColor);
          if (c[3] > 0) chain.push(c);
          if (c[3] >= 1) break;
        }
        let acc = [255, 255, 255];
        const root = rgba(getComputedStyle(document.body).backgroundColor);
        if (root[3] > 0) acc = over(root, acc);
        for (const c of chain.reverse()) acc = over(c, acc);
        return acc;
      };
      const lum = (c: number[]) => {
        const [r, g, b] = c.map((v) => {
          const x = v / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      return Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0)
        .map((el) => {
          const cs = getComputedStyle(
            el,
            prop === 'placeholder' ? '::placeholder' : prop === 'underline' ? '::after' : undefined,
          );
          const under = bgOf(prop === 'background' ? el.parentElement!.parentElement : el);
          const fg = over(
            rgba(
              prop === 'background' || prop === 'underline'
                ? cs.backgroundColor
                : prop === 'placeholder'
                  ? cs.color
                  : cs[prop],
            ),
            under,
          );
          const [a, b] = [lum(fg), lum(under)].sort((x, y) => y - x);
          return {
            text: el.textContent?.trim() ?? '',
            fontSize: parseFloat(cs.fontSize),
            ratio: (a! + 0.05) / (b! + 0.05),
          };
        });
    },
    { selector, prop },
  );
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('dospělý upraví, přesune, smaže a vrátí položku sdíleného seznamu', async ({ page }) => {
  await open(page, '?role=adult');
  await editShoppingList(page, page.getByTestId('family-shopping'));
});

for (const query of ['role=child', 'kiosk=1']) {
  test(`Rodina (${query}) nabízí pouze přidání a odškrtnutí`, async ({ page }) => {
    await open(page, `?${query}`);
    const card = page.getByTestId('family-shopping');
    await expect(card.getByTestId('editable-list-add')).toBeVisible();
    await expect(card.getByRole('checkbox').first()).toBeVisible();
    await expect(card.locator('.hb-editable-list-name[role="button"]')).toHaveCount(0);
    await expect(card.getByRole('button', { name: /^(Smazat|Posunout|Vymazat)/ })).toHaveCount(0);
    if (query === 'kiosk=1') {
      await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await expect(card.getByTestId('editable-list-input')).toBeInViewport({ ratio: 1 });
      await expect(card.getByTestId('family-shop-more')).toBeInViewport({ ratio: 1 });
    }
    await expectListLayout(card);
  });
}

test.describe('Rodina', () => {
  test('rodič: dnešek, 7 dní, povinnosti obou dětí a nákup', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('family-today')).toContainText('Dnes v rodině');
    await expect(page.getByTestId('family-event')).toHaveCount(4);
    await expect(page.getByTestId('family-day')).toHaveCount(7);
    await expect(page.getByTestId('family-kid')).toHaveCount(2);
    await expect(page.getByTestId('family-total').first()).toContainText('128');
    await expect(page.getByTestId('family-pending-points').first()).toHaveText(
      '+2\u00a0body čekají na schválení',
    );
    // The handover wait shows on its row only (not repeated in the kid header).
    await expect(page.getByTestId('family-pending-swaps')).toHaveCount(0);
    await expect(page.getByTestId('editable-list-item')).toHaveCount(6);
    await noSidewaysScroll(page);
  });

  test('rodič schválí povinnost, odškrtne a přidá nákup', async ({ page }) => {
    await open(page);
    const claimed = page.locator('[data-testid="family-chore"][data-state="claimed"]');
    await expect(claimed).toHaveCount(1);
    await page.getByTestId('family-approve').first().click();
    await expect(page.locator('[data-testid="family-chore"][data-state="claimed"]')).toHaveCount(0);
    await page.getByTestId('editable-list-input').fill('Chleba');
    await page.getByTestId('editable-list-add').click();
    await expect(page.getByTestId('family-shopping')).toContainText('Chleba');
    await expect(page.getByTestId('editable-list-input')).toHaveValue('');
    const first = page.getByTestId('editable-list-item').first();
    await first.getByTestId('editable-list-toggle').click();
    await expect(page.locator('[data-testid="editable-list-item"][data-done]')).toHaveCount(3);
  });

  test('dítě: jen vlastní povinnosti, bez schvalování a detailů událostí', async ({ page }) => {
    await open(page, '?role=child');
    await expect(page.getByTestId('family-kid')).toHaveCount(1);
    await expect(page.getByTestId('family-chores')).toContainText('Moje povinnosti');
    await expect(page.getByTestId('family-approve')).toHaveCount(0);
    await expect(page.getByTestId('family-event-detail')).toHaveCount(0);
    const todo = page.locator('[data-testid="family-chore"][data-state="todo"]').first();
    await todo.getByTestId('family-chore-check').click();
    await expect(page.locator('[data-testid="family-chore"][data-state="claimed"]')).toHaveCount(2);
  });

  test('kuchyňský tablet: tři sloupce bez scrollu, dítě odškrtne povinnost', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '?kiosk=1');
    await expect(page.getByTestId('family')).toHaveAttribute('data-kiosk', 'true');
    await expect(page.getByTestId('family-approve')).toHaveCount(0);
    await expect(page.getByTestId('family-clock')).toBeVisible();
    await expect(page.getByTestId('family-add-chore')).toHaveCount(0);
    await expect(page.getByTestId('family-total')).toHaveCount(0);
    await expect(page.getByTestId('family-chore-menu')).toHaveCount(0);
    await expect(page.getByTestId('family-day')).toHaveCount(7);
    await expect(
      page.locator('[data-testid="family-pending-pill"][data-pending="completion"]'),
    ).toHaveText('Čeká na schválení');
    // The chores card fits the 800 px kiosk: bottom edge (with its padding) inside the viewport.
    const card = await page.getByTestId('family-chores').boundingBox();
    expect(card!.y + card!.height).toBeLessThanOrEqual(800);
    await expect(page.getByTestId('family-done-summary').first()).toContainText('Hotovo: 2');
    // The last panel in each column fits the kiosk viewport.
    const bottoms = await Promise.all(
      ['family-free', 'family-chores', 'family-shopping'].map(async (id) => {
        const b = (await page.getByTestId(id).boundingBox())!;
        return Math.round(b.y + b.height);
      }),
    );
    expect(Math.max(...bottoms)).toBeLessThanOrEqual(800);
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
    const check = await page.getByTestId('family-chore-check').first().boundingBox();
    expect(check!.width).toBeGreaterThanOrEqual(48);
    const box = await page.locator('.hb-editable-list-check').first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const shopping = page.getByTestId('family-shopping');
    await expect(shopping).toContainText('4 položky');
    await expect(shopping.getByTestId('editable-list-item')).toHaveCount(3);
    const more = shopping.getByTestId('family-shop-more');
    await expect(more).toHaveText('Další 1 položka');
    const week = page.getByTestId('family-week');
    await expect(week.getByTestId('family-day').last()).toBeInViewport({ ratio: 1 });
    for (const panel of [
      week,
      page.getByTestId('family-shopping'),
      page.getByTestId('family-chores'),
    ]) {
      const clipping = await panel.evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(clipping, (await panel.getAttribute('data-testid')) ?? '').toBeLessThanOrEqual(1);
    }
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(shopping.getByTestId('editable-list-item')).toHaveCount(4);
    await noSidewaysScroll(page);
  });

  test('mobil: název obchodu u akce je vždy čitelný celý', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page);
    const row = page.getByTestId('family-shop-offer').filter({ has: page.locator('.fam-sp-tail') });
    await expect(row.first()).toBeVisible();
    // The layout has to hold for the longest texts, whatever the mock offers today.
    for (const [lead, price, tail] of [
      ['Akce', '24,90', 'Kaufland'],
      ['Možná akce', '24,90', 'Kaufland'],
      ['Možná od 29. 12.', '24,90', 'Kaufland'],
      ['Možná od 29. 12.', '149,90', 'Kaufland s kartou'],
    ]) {
      const r = await row.first().evaluate(
        (el, [lead, price, tail]) => {
          el.querySelector('.fam-sp-lead')!.firstChild!.textContent = lead!;
          el.querySelector('.fam-sp-lead b')!.textContent = `${price}\u00a0Kč`;
          const shop = el.querySelector<HTMLElement>('.fam-sp-tail')!;
          shop.lastChild!.textContent = shop.childNodes.length > 1 ? tail! : ` · ${tail}`;
          const button = el.closest('button')!;
          const box = shop.getBoundingClientRect();
          const outer = button.getBoundingClientRect();
          return {
            cut: shop.scrollWidth - shop.clientWidth,
            right: box.right - outer.right,
            bottom: box.bottom - outer.bottom,
            line: el.clientWidth,
            height: outer.height,
          };
        },
        [lead, price, tail],
      );
      const what = `${lead} ${price} · ${tail} ${JSON.stringify(r)}`;
      console.log(what);
      expect.soft(r.cut, what).toBeLessThanOrEqual(0);
      expect.soft(r.right, what).toBeLessThanOrEqual(0);
      expect.soft(r.bottom, what).toBeLessThanOrEqual(0);
    }
    await noSidewaysScroll(page);
  });

  test('mobil: nákup hned pod dneškem, před povinnostmi', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page);
    const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    expect(await top('family-shopping')).toBeLessThan(await top('family-chores'));
    expect(await top('family-today')).toBeLessThan(await top('family-shopping'));
    await noSidewaysScroll(page);
  });

  test('rodič: přidá úkol, otevře přehled bodů a schválí předání', async ({ page }) => {
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    await expect(page.getByTestId('family-add-chore-sheet')).toBeVisible();
    await page.locator('#fam-add-chore input').first().fill('Vytřít chodbu');
    await page.getByTestId('family-add-chore-save').click();
    await page.getByTestId('family-swap-approve').first().click();
    await expect(page.getByText('Převzato od Emy').first()).toBeVisible();
    await page.getByTestId('family-total').first().click();
    await expect(page.getByTestId('family-points-sheet')).toBeVisible();
  });

  test('předání: žádající, úkol, příjemce a čekající stav před rozhodnutím', async ({ page }) => {
    await open(page);
    const approval = page.locator('.fam-approval[data-kind="swap"]');
    await expect(approval).toContainText('Žádá Ema');
    await expect(approval).toContainText('Vyluxovat pokoj');
    await expect(approval.getByTestId('family-approval-points')).toHaveText('+4 body');
    await expect(approval).toContainText('Kuba');
    const original = page
      .locator('[data-kid="dcera"] [data-testid="family-chore"]')
      .filter({ hasText: 'Vyluxovat pokoj' });
    await expect(original).toHaveAttribute('data-swap', 'pending_give');
    await expect(original).not.toHaveAttribute('data-muted');
    await expect(original.getByTestId('family-pending-pill')).toHaveAttribute(
      'data-pending',
      'swap',
    );
    await expect(original.getByTestId('family-pending-pill')).toHaveText(
      'Předání Kubovi čeká na schválení',
    );
    await expect(
      page
        .locator('[data-kid="syn"] [data-testid="family-chore"]')
        .filter({ hasText: 'Uklidit boty' })
        .getByTestId('family-pending-pill'),
    ).toHaveText('Čeká na schválení');
    await approval.getByTestId('family-swap-approve').click();
    await expect(original).toHaveAttribute('data-swap', 'transferred_out');
    await expect(original.getByTestId('family-swap-note')).toHaveText('Předáno Kubovi');
    await expect(
      page
        .locator('[data-kid="syn"] [data-testid="family-chore"]')
        .filter({ hasText: 'Vyluxovat pokoj' }),
    ).toContainText('Převzato od Emy');
    await expect(approval).toHaveCount(0);
  });

  test('vybrané dny a živé shrnutí nového úkolu', async ({ page }) => {
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    // No error before the user touched the name; it appears inline after a submit attempt.
    await expect(page.getByTestId('family-name-error')).toHaveCount(0);
    await expect(page.getByTestId('family-icon-pick')).toHaveText(/Vybrat/);
    await page.getByRole('radio', { name: 'Týdně' }).click();
    await expect(page.getByRole('button', { name: 'Po', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Ne', exact: true })).toBeVisible();
    const summary = page.getByTestId('family-chore-summary');
    await expect(summary.locator(':scope > span').first()).toHaveText('2\u00a0body');
    await expect(summary.getByTestId('family-add-chore-when')).toContainText(
      'Po a Čt do\u00a018:00 · od\u00a0',
    );
    await page.getByRole('radio', { name: 'Denně', exact: true }).click();
    await expect(summary).toContainText('každý den do\u00a018:00');
    await page.getByRole('radio', { name: 'Týdně' }).click();
    await page.getByTestId('family-add-chore-save').click();
    await expect(page.getByTestId('family-name-error')).toHaveText('Doplň název úkolu.');
    await expect(page.getByTestId('family-add-chore-sheet')).toBeVisible();
    await page.locator('#fam-add-chore input').first().fill('Zalít květiny');
    await expect(page.getByTestId('family-name-error')).toHaveCount(0);
    // Nothing hides behind the pinned footer once the form is scrolled to the end.
    await expectLastControlClear(page);
  });

  test('body: graf je vidět po otevření na telefonu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByTestId('family-total').first().click();
    await expect(page.getByTestId('family-points-chart')).toBeVisible();
    const chart = await page.getByTestId('family-points-chart').boundingBox();
    expect(chart!.y).toBeGreaterThan(0);
    expect(chart!.y + chart!.height).toBeLessThan(844);
    await expect(page.getByTestId('family-points-month')).toHaveText(
      'Tento měsíc čistě +116\u00a0bodů',
    );
    await expect(page.getByTestId('family-points-sheet')).not.toContainText('k dispozici ·');
  });

  test('jedna barva osoby: přítomnost i povinnosti', async ({ page }) => {
    await open(page);
    const presence = await page
      .getByTestId('family-person-tile')
      .filter({ hasText: 'Kuba' })
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--person-color').trim());
    const chores = await page
      .locator('[data-kid="syn"]')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--fam-kid').trim());
    expect(presence).toMatch(/^#[a-f0-9]{6}$/i);
    expect(chores).toBe(presence);
  });

  test('dítě: má akci předání, menu správy nevidí', async ({ page }) => {
    await open(page, '?role=child');
    await expect(page.getByTestId('family-viewer')).toHaveText(/Kuba/);
    for (const state of ['done', 'claimed']) {
      await expect(
        page.locator(`[data-testid="family-chore"][data-state="${state}"]`).first(),
      ).toBeVisible();
      await expect(
        page.locator(
          `[data-testid="family-chore"][data-state="${state}"] [data-testid="family-chore-menu"]`,
        ),
      ).toHaveCount(0);
    }
    await expect(page.getByTestId('family-chore-menu')).toHaveCount(0);
    const menu = page.getByTestId('family-upcoming-give').first();
    const box = await menu.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test('čeština: skloněná jména, žádné „nevím“, štítky nepřelézají sloupec bodů', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page);
    const text = await page.getByTestId('family').innerText();
    expect(text).not.toContain('nevím');
    expect(text).not.toMatch(/Předáno: (Kuba|Ema)|Převzato od: (Kuba|Ema)/);
    expect(text).toContain('Předáno Kubovi');
    const pills = page.getByTestId('family-pending-pill');
    expect(await pills.count()).toBeGreaterThan(0);
    // Distinct labels („Předání…“ / „Čeká na schválení“): at most two lines, and
    // neither they nor the handover tags run under the points column (phone + tablet columns).
    for (const width of [360, 800]) {
      await page.setViewportSize({ width, height: 800 });
      const chips = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '[data-testid="family-pending-pill"], .fam-chore-meta [data-testid="family-swap-note"]',
          ),
        ).map((el) => {
          const box = el.getBoundingClientRect();
          const pts = el.closest('.fam-chore')!.querySelector('.fam-pts')!.getBoundingClientRect();
          return { text: el.textContent, height: box.height, gap: pts.left - box.right };
        }),
      );
      expect(chips.length).toBeGreaterThan(2);
      for (const c of chips) {
        expect(c.height, c.text!).toBeLessThanOrEqual(44);
        expect(c.gap, c.text!).toBeGreaterThanOrEqual(0);
      }
    }
    await expect(page.locator('.fam-free').first()).toHaveText('Nic v plánu');
  });

  test('barvy: děti mají vlastní barvu, odlišnou od kategorií kalendáře', async ({ page }) => {
    await open(page);
    const hex = await page.evaluate(() => {
      const v = (el: Element | null) =>
        el ? getComputedStyle(el).getPropertyValue('--fam-kid').trim() : '';
      const src = Array.from(document.querySelectorAll('[data-testid="family-legend"] > span')).map(
        (el) => getComputedStyle(el).getPropertyValue('--fam-src').trim(),
      );
      return {
        kids: ['dcera', 'syn'].map((k) => v(document.querySelector(`[data-kid="${k}"]`))),
        src,
      };
    });
    const lab = (h: string) => {
      const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      const [r, g, b] = c.map((x) => (x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92));
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const X = f((r! * 0.4124 + g! * 0.3576 + b! * 0.1805) / 0.95047);
      const Y = f(r! * 0.2126 + g! * 0.7152 + b! * 0.0722);
      const Z = f((r! * 0.0193 + g! * 0.1192 + b! * 0.9505) / 1.08883);
      return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
    };
    const dE = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));
    expect(hex.src).toHaveLength(2);
    expect(dE(hex.kids[0]!, hex.kids[1]!)).toBeGreaterThanOrEqual(20);
    for (const kid of hex.kids)
      for (const src of hex.src) expect(dE(kid, src)).toBeGreaterThanOrEqual(20);
    const adult = await page
      .getByTestId('family-person-tile')
      .filter({ hasText: 'Táta' })
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--person-color').trim());
    for (const kid of hex.kids) expect(dE(kid, adult)).toBeGreaterThanOrEqual(20);
  });

  for (const [label, query] of [
    ['rodič', ''],
    ['dítě', '?role=child'],
    ['kiosk', '?kiosk=1'],
  ] as const) {
    test(`kalendář (${label}): kategorie má vlastní značku`, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
      await page.setViewportSize(
        query === '?kiosk=1' ? { width: 1280, height: 800 } : { width: 360, height: 800 },
      );
      await open(page, query);
      const res = await page.evaluate(() => {
        const probe = document.createElement('i');
        document.body.append(probe);
        const rgb = (c: string) => ((probe.style.color = c), getComputedStyle(probe).color);
        const cats = Array.from(
          document.querySelectorAll('[data-testid="family-legend"] > span'),
        ).map((el) => rgb(getComputedStyle(el).getPropertyValue('--fam-src').trim()));
        const members = [
          ...Array.from(document.querySelectorAll('[data-kid], .fam-avatar')).map((el) =>
            getComputedStyle(el).getPropertyValue('--fam-kid').trim(),
          ),
          ...Array.from(document.querySelectorAll('[data-testid="presence-person"]')).map((el) =>
            getComputedStyle(el).getPropertyValue('--person-color').trim(),
          ),
        ]
          .filter(Boolean)
          .map(rgb);
        const dots = Array.from(
          document.querySelectorAll('[data-testid="family-week-event"] > i'),
        ).map((el) => getComputedStyle(el).backgroundColor);
        probe.remove();
        return { cats, members: [...new Set(members)], dots };
      });
      expect(res.cats).toHaveLength(2);
      expect(res.members.length).toBeGreaterThan(1);
      if (label === 'kiosk') {
        const week = page.getByTestId('family-week');
        const rows = week.getByTestId('family-week-event');
        await expect(rows.locator('.fam-category-icon')).toHaveCount(0);
        const school = rows.getByRole('img', { name: 'Škola' });
        expect(await school.count()).toBeGreaterThan(0);
        const legend = week.getByTestId('family-legend').locator('[data-category="school"]');
        const ink = await legend.evaluate((el) => getComputedStyle(el).color);
        for (const bar of await school.all()) await expect(bar).toHaveCSS('background-color', ink);
      } else {
        expect(res.dots.length).toBeGreaterThan(5);
        expect(
          await page.locator('.fam-wk-t > [data-testid="family-school-cap"] + em').count(),
        ).toBeGreaterThan(0);
      }
      for (const dot of res.dots) {
        expect(res.cats).toContain(dot);
        expect(res.members).not.toContain(dot);
      }
    });
  }

  for (const query of ['', '?role=child', '?kiosk=1']) {
    test(`čeká na rodiče: jedna (jantarová) barva pro všechny čekající stavy ${query}`, async ({
      page,
    }) => {
      await open(page, query);
      const res = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('[data-status="pending"]'));
        return {
          kinds: els.map((el) => el.getAttribute('data-testid') ?? el.tagName),
          colors: els.map((el) =>
            el.tagName === 'I' ? getComputedStyle(el).backgroundColor : getComputedStyle(el).color,
          ),
          done: Array.from(document.querySelectorAll('[data-testid="family-swap-note"]')).map(
            (el) => getComputedStyle(el).color,
          ),
        };
      });
      expect(res.kinds).toEqual(expect.arrayContaining(['family-pending-pill', 'I']));
      expect(new Set(res.colors).size).toBe(1);
      // Completed handover tags keep the blue accent, distinct from „needs a parent“.
      for (const c of res.done) expect(c).not.toBe(res.colors[0]);
    });
  }

  test('body: hlavička čistě a dlaždice získáno sedí s rozpisem (získáno − utraceno)', async ({
    page,
  }) => {
    await open(page);
    await page.getByTestId('family-total').first().click();
    await expect(page.getByTestId('family-points-month')).toHaveText(
      'Tento měsíc čistě +116\u00a0bodů',
    );
    await expect(page.getByTestId('family-points-month-earned')).toHaveText('+156 bodů');
    const sum = async (id: string) =>
      (await page.getByTestId(id).locator('strong').allInnerTexts())
        .map((t) => Number(t.replace(/[^\d]/g, '')))
        .reduce((a, b) => a + b, 0);
    expect(await sum('family-points-earned')).toBe(156);
    expect((await sum('family-points-earned')) - (await sum('family-points-spent'))).toBe(116);
  });

  for (const [label, query, width] of [
    ['dítě 360', '?role=child', 360],
    ['rodič 360', '', 360],
    ['rodič 1280', '', 1280],
    ['kiosk 1280', '?kiosk=1', 1280],
  ] as const) {
    test(`řádky úkolů (${label}): sloupec bodů končí na stejném místě`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, query);
      const points = await page
        .locator('.fam-chores .fam-pts, .fam-upcoming-row .fam-upcoming-pts')
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.getClientRects().length > 0)
            .map((node) => node.getBoundingClientRect().right),
        );
      expect(points.length).toBeGreaterThan(2);
      expect(Math.max(...points) - Math.min(...points)).toBeLessThanOrEqual(1);
    });
  }

  test('datum v souhrnu nového úkolu se nezalomí (360 px)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    await page.getByRole('radio', { name: 'Týdně' }).click();
    for (const d of ['St', 'Pá', 'So'])
      await page.getByRole('button', { name: d, exact: true }).click();
    const tokens = page.getByTestId('family-summary-token');
    await expect(
      tokens.filter({ hasText: /^od\u00a0(dneška|zítřka|\d{1,2}\.\u00a0\d{1,2}\.)$/ }),
    ).toHaveCount(1);
    for (let i = 0; i < (await tokens.count()); i += 1) {
      const rects = await tokens.nth(i).evaluate((el) => el.getClientRects().length);
      expect(rects).toBe(1);
    }
  });

  test('nic nenastaveno: neutrální text, žádná chyba', async ({ page }) => {
    await open(page, '?role=adult&rodina=empty');
    await expect(page.getByTestId('family-no-calendar')).toContainText('zatím není nastaven');
    await expect(page.getByTestId('family-chores')).toHaveCount(0);
  });
});

// Owner test on rc.66: a chore due tomorrow was invisible, a second save failed with a generic
// error hidden under the sticky footer. Both must be visible without scrolling.
test.describe('Rodina – přidání úkolu', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`vytvoření: potvrzení a úkol je hned vidět (${theme})`, async ({ page }) => {
      await open(page, `?theme=${theme}`);
      await page.getByTestId('family-add-chore').first().click();
      const sheet = page.getByTestId('family-add-chore-sheet');
      await expect(sheet.getByTestId('family-add-chore-title-who')).toHaveText(' · Ema');
      await expect(sheet.getByTestId('family-add-chore-for')).toHaveCount(0);
      await sheet.locator('#fam-chore-name').fill('Vytřít chodbu');
      await sheet.getByRole('radio', { name: 'Jednou' }).click();
      const tomorrow = await page.evaluate(() =>
        new Date(Date.now() + 86_400_000).toLocaleDateString('cs-CZ'),
      );
      await sheet.getByTestId('family-first-date').fill(tomorrow);
      await expect(sheet.getByTestId('family-add-chore-when')).toHaveText('zítra do\u00a018:00');
      await sheet.getByTestId('family-add-chore-save').click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByTestId('hb-toast').last()).toContainText(
        'Úkol přidán: Ema · zítra do\u00a018:00',
      );
      const row = page
        .locator('[data-kid="dcera"] [data-testid="family-upcoming-chore"]')
        .filter({ hasText: 'Vytřít chodbu' });
      await expect(row).toHaveAttribute('data-highlight', 'true');
      await expect(row.getByTestId('family-upcoming-day')).toHaveText(/^zítra\u00a0·\u00a0/u);
      await expect(row).toContainText('18:00');
      await expect(row).toBeInViewport();
      await noSidewaysScroll(page);
    });

    test(`duplicitní název: chyba je vidět u tlačítka bez scrollu (${theme})`, async ({ page }) => {
      await open(page, `?theme=${theme}`);
      await page.getByTestId('family-add-chore').first().click();
      const sheet = page.getByTestId('family-add-chore-sheet');
      await sheet.locator('#fam-chore-name').fill('Vyskládat myčku');
      await sheet.getByTestId('family-add-chore-save').click();
      const alert = sheet.getByRole('alert');
      await expect(sheet.getByTestId('family-add-chore-error-text')).toHaveText(
        'Ema už má úkol „Vyskládat myčku“.',
      );
      await expect(alert).not.toContainText('Úkol s tímto názvem už existuje.');
      await expect(alert).toBeInViewport({ ratio: 1 });
      await expect(sheet.getByTestId('family-add-chore-save')).toBeInViewport({ ratio: 1 });
      const save = sheet.getByTestId('family-add-chore-save');
      await expect(save).toHaveText('Uložit úkol');
      // The same name would fail again: plain Save is visibly disabled, the panel leads.
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      await expect(save).toHaveAttribute('data-variant', 'primary');
      expect(Number(await save.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.7);
      await expect(sheet.getByTestId('family-add-chore-dup-wait')).toHaveText(
        'Uložit nejde: stejný název už existuje. Přidej další čas, ulož pod jiným názvem, nebo název změň.',
      );
      await expect(sheet.getByTestId('family-dup-hint')).toHaveText(
        'Tento název už Ema má – viz možnosti dole',
      );
      for (const action of await alert.getByRole('button').all())
        await expect(action).toHaveAttribute('data-variant', 'secondary');
      await expect(sheet.getByTestId('family-add-chore-dup-wait')).toBeInViewport({ ratio: 1 });
      // Playwright refuses to click an aria-disabled button; a real click event must not save.
      await save.dispatchEvent('click');
      await expect(alert).toBeVisible();
      await expect(sheet).toBeVisible();
      await expect(alert.getByRole('button')).toHaveText([
        'Přidat další čas (vícekrát denně)',
        'Uložit jako „Vyskládat myčku (2)“',
      ]);
      await expect(sheet.getByText('Změnit název')).toHaveCount(0);
      await expect(sheet.getByTestId('family-name-duplicate')).toHaveCount(0);
      const recurrence = sheet.getByRole('radiogroup', { name: 'Opakování' });
      await recurrence.scrollIntoViewIfNeeded();
      await expect(recurrence).toBeInViewport({ ratio: 1 });
      // Error sits directly above Save inside the pinned footer.
      const a = (await alert.boundingBox())!;
      const b = (await save.boundingBox())!;
      expect(a.y + a.height).toBeLessThanOrEqual(b.y);
      if ((page.viewportSize()?.width ?? 0) <= 400) expect(a.height).toBeLessThanOrEqual(132);
      await expectLastControlClear(page);
      await sheet.getByTestId('family-duplicate-rename').click();
      await expect(sheet).toHaveCount(0);
      await expect(
        page.locator('[data-testid="family-chore"], [data-testid="family-upcoming-chore"]', {
          hasText: 'Vyskládat myčku (2)',
        }),
      ).toHaveCount(1);
      await noSidewaysScroll(page);
    });
  }

  test('vícekrát denně: dva časy → dva úkoly s vlastním termínem', async ({ page }) => {
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    await sheet.locator('#fam-chore-name').fill('Myčka horní koš');
    await sheet.getByRole('radio', { name: 'Vícekrát' }).click();
    await expect(sheet.getByTestId('family-multi-time')).toHaveCount(2);
    const tomorrow = await page.evaluate(() =>
      new Date(Date.now() + 86_400_000).toLocaleDateString('cs-CZ'),
    );
    await sheet.getByTestId('family-first-date').fill(tomorrow);
    await expect(sheet.getByTestId('family-chore-summary')).toContainText(
      '2× denně (12:00 a 18:00) · od\u00a0zítřka',
    );
    await sheet.getByTestId('family-add-chore-save').click();
    await expect(sheet).toHaveCount(0);
    const rows = page.locator('[data-kid="dcera"] [data-testid="family-upcoming-chore"]', {
      hasText: 'Myčka horní koš',
    });
    await expect(rows).toHaveCount(2);
    for (const [i, time] of ['12:00', '18:00'].entries()) {
      await expect(rows.nth(i).getByTestId('family-upcoming-day')).toHaveText(/^zítra\u00a0·/u);
      await expect(rows.nth(i)).toContainText(time);
    }
  });

  test('duplicita → „Přidat další čas“: časy vidět, jméno zůstane, chyba zmizí', async ({
    page,
  }) => {
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    await sheet.locator('#fam-chore-name').fill('Vyskládat myčku');
    await sheet.getByTestId('family-add-chore-save').click();
    await sheet.getByTestId('family-duplicate-multi').click();
    await expect(sheet.getByRole('alert')).toHaveCount(0);
    await expect(sheet.locator('#fam-chore-name')).toHaveValue('Vyskládat myčku');
    await expect(sheet.getByRole('radio', { name: 'Vícekrát' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    const times = sheet.getByTestId('family-multi-times');
    await expect(times).toHaveAttribute('data-flash', 'true');
    await expect(times.getByTestId('family-multi-time')).toHaveCount(2);
    await expect(times.getByTestId('family-multi-time').first()).toBeInViewport({ ratio: 1 });
    // No input focus ring in this state: the group itself takes focus.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('FIELDSET');
    // ✕ targets ≥ 44 px, ≥ 3:1 even when disabled at the minimum of 2, with the reason.
    for (const f of await contrastOf(page, '[data-testid="family-multi-remove"]'))
      expect(f.ratio, 'remove ✕').toBeGreaterThanOrEqual(3);
    for (const box of await times
      .getByTestId('family-multi-remove')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(times.getByTestId('family-multi-remove').first()).toBeDisabled();
    await expect(times.getByTestId('family-multi-remove').first()).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(times.getByTestId('family-multi-note')).toHaveText('Aspoň 2 časy.');
    // Times panel shares the left inset of the other blocks.
    const insets = await sheet.evaluate((el) =>
      ['#fam-chore-name', '[data-testid="family-multi-times"]', '.fam-summary'].map((q) =>
        Math.round(el.querySelector(q)!.getBoundingClientRect().left),
      ),
    );
    expect(new Set(insets).size).toBe(1);
    await expect(sheet.getByText('Každé splnění má vlastní body')).toHaveCount(0);
    await expect(sheet.getByTestId('family-chore-summary')).toContainText(
      'za každé splnění (4\u00a0body denně)',
    );
    const tomorrow = await page.evaluate(() =>
      new Date(Date.now() + 86_400_000).toLocaleDateString('cs-CZ'),
    );
    await sheet.getByTestId('family-first-date').fill(tomorrow);
    await expect(sheet.getByTestId('family-add-chore-save')).toHaveAttribute(
      'data-variant',
      'primary',
    );
    await expectLastControlClear(page);
    await sheet.getByTestId('family-add-chore-save').click();
    await expect(sheet).toHaveCount(0);
    await expect(
      page.locator('[data-kid="dcera"] [data-testid="family-upcoming-chore"]', {
        hasText: /Vyskládat myčku \(\d{2}:\d{2}\)/,
      }),
    ).toHaveCount(2);
  });

  test('formulář: poslední pole nikdy pod patičkou (každý stav)', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    await expectLastControlClear(page); // empty, „Denně“
    await sheet.getByRole('radio', { name: 'Jednou' }).click();
    await expectLastControlClear(page);
    await sheet.getByRole('radio', { name: 'Týdně' }).click();
    await expectLastControlClear(page);
    await sheet.getByRole('radio', { name: 'Vícekrát' }).click();
    for (let i = 0; i < 4; i += 1) await sheet.getByTestId('family-multi-add').click();
    await expect(sheet.getByTestId('family-multi-time')).toHaveCount(6);
    await expectLastControlClear(page); // 6 times
    await sheet.getByTestId('family-icon-pick').click();
    await expectLastControlClear(page);
    await sheet.getByTestId('family-add-chore-save').click(); // invalid: errors inline
    await expectLastControlClear(page);
    await sheet.locator('#fam-chore-name').fill('Vyskládat myčku');
    await sheet.getByRole('radio', { name: 'Denně', exact: true }).click();
    await sheet.getByTestId('family-add-chore-save').click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    await expectLastControlClear(page); // duplicate panel in the footer
  });

  test('Opakování: jedna řada, žádná mřížka 2×2; titulek s počtem dětí', async ({ page }) => {
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    const tops = await sheet
      .getByRole('radiogroup', { name: 'Opakování' })
      .getByRole('radio')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    // Every label on one line (no wrapped segment) at this width.
    const wrapped = await sheet
      .getByRole('radiogroup', { name: 'Opakování' })
      .getByRole('radio')
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return r.getClientRects().length > 1 || el.scrollWidth > el.clientWidth + 1;
          })
          .map((el) => el.textContent),
      );
    expect(wrapped).toEqual([]);
    await expect(sheet.getByTestId('family-recurrence-hint')).toHaveText('Denně – jednou za den');
    await sheet.getByRole('radio', { name: 'Vícekrát' }).click();
    await expect(sheet.getByTestId('family-recurrence-hint')).toHaveText(
      'Vícekrát denně – každý čas zvlášť',
    );
    await sheet.getByTestId('family-who-chip').nth(1).click();
    await expect(sheet.getByTestId('family-add-chore-title-who')).toHaveText(' · 2 děti');
    const titleColor = await sheet
      .getByTestId('family-add-chore-title-who')
      .evaluate((el) => getComputedStyle(el).color);
    const accent = await sheet.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--hb-ac').trim(),
    );
    expect(titleColor).not.toBe(accent);
    await expect(sheet.getByTestId('family-points-value')).toHaveText('2body');
    await expect(sheet.locator('#fam-icon-label')).toHaveText('Ikona (nepovinná)');
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`kiosk: naplánované kompaktně pod dneškem, karta se vejde (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, `?kiosk=1&theme=${theme}`);
      const up = page.locator('[data-kid="dcera"] [data-testid="family-upcoming"]');
      await expect(up).toHaveAttribute('data-compact', 'kiosk');
      const upcoming = up.getByTestId('family-upcoming-chore');
      await expect(upcoming).toHaveCount(1);
      await expect(upcoming.locator('.fam-upcoming-name')).toHaveText('Zítra: Vyskládat myčku');
      await expect(up.getByTestId('family-upcoming-more')).toHaveCount(0);
      const edges = await page
        .locator('[data-kid] :is(.fam-pts, .fam-upcoming-pts)')
        .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().right));
      expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1);
      for (const f of await contrastOf(page, '.fam-upcoming-name')) {
        expect(f.ratio, f.text).toBeGreaterThanOrEqual(4.5);
      }
      await expect(page.getByTestId('family-pending-swaps')).toHaveCount(0);
      const card = (await page.getByTestId('family-chores').boundingBox())!;
      expect(card.y + card.height).toBeLessThanOrEqual(800);
      // Today's rows of the last kid still fit inside the card (the plan line must not push
      // them out of the fixed-height kiosk card).
      const last = (await page
        .locator('[data-kid="syn"] [data-testid="family-chore"]')
        .last()
        .boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(card.y + card.height);
      const line = (await page
        .locator('[data-kid="syn"] [data-testid="family-upcoming"]')
        .boundingBox())!;
      expect(line.y + line.height).toBeLessThanOrEqual(card.y + card.height);
    });
  }
});

test.describe('Rodina – seznam dětí', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`kontrast: vedlejší text ≥ 4,5:1, segmenty ≥ 3:1 (${theme})`, async ({ page }) => {
      await open(page, `?theme=${theme}`);
      const text = [
        '.fam-list-h',
        '.fam-list-h small',
        '.fam-upcoming-when',
        '.fam-upcoming-time',
        '.fam-upcoming-pts',
        '.fam-kid-h small',
        '.fam-chore-meta .fam-due',
        '.fam-chore[data-muted] .fam-chore-t b',
        '.fam-pts',
        '.fam-pts[data-out] s',
        '.fam-pts[data-out] span[aria-hidden]',
        '.fam-total-link',
        '.fam-done-sum small',
      ];
      for (const sel of text) {
        const found = await contrastOf(page, sel);
        // „Hotovo: N“ folds only on phones; every other selector exists in every layout.
        if (sel !== '.fam-done-sum small') expect(found.length, sel).toBeGreaterThan(0);
        for (const f of found) expect(f.ratio, `${sel} „${f.text}“`).toBeGreaterThanOrEqual(4.5);
      }
      for (const f of await contrastOf(page, '.fam-points strong'))
        expect(f.ratio, `points „${f.text}“`).toBeGreaterThanOrEqual(3);
      const segs = await contrastOf(page, '.fam-bar i', 'background');
      expect(segs.length).toBeGreaterThan(0);
      for (const f of segs) expect(f.ratio, 'progress segment').toBeGreaterThanOrEqual(3);
    });
  }

  test('předání: body přeškrtnuté s „→ jméno“, různé štítky čekání, rodič má menu správy', async ({
    page,
  }) => {
    await open(page);
    const out = page.locator(
      '[data-kid="dcera"] [data-testid="family-chore"][data-swap="transferred_out"]',
    );
    await expect(out.getByTestId('family-pts-out')).toContainText('→\u00a0Kuba');
    await expect(out.locator('.fam-pts s')).toHaveCSS('text-decoration-line', 'line-through');
    // Handed over = a swap state glyph (one glyph system), not the receiver's avatar.
    await expect(out.getByTestId('family-handed-mark')).toBeVisible();
    await expect(out.locator('.fam-avatar')).toHaveCount(0);
    await expect(out.getByTestId('family-swap-note')).toHaveText('Předáno Kubovi');
    await expect(
      page.locator('[data-testid="family-pending-pill"][data-pending="swap"]').first(),
    ).toHaveText('Předání Kubovi čeká na schválení');
    await expect(
      page.locator('[data-testid="family-pending-pill"][data-pending="completion"]').first(),
    ).toHaveText('Čeká na schválení');
    const rows = page.locator('[data-testid="family-chore"]');
    for (let i = 0; i < (await rows.count()); i += 1) {
      const row = rows.nth(i);
      await expect(row.getByTestId('family-chore-menu')).toHaveCount(1);
      // Deadline first in the meta line, the points vertically centred in the row.
      const geo = await row.evaluate((el) => {
        const meta = el.querySelector('.fam-chore-meta');
        const due = el.querySelector('.fam-due');
        const pts = el.querySelector('.fam-pts')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return {
          dueFirst: !due || meta?.firstElementChild === due,
          centre: Math.abs(pts.top + pts.height / 2 - (r.top + r.height / 2)),
        };
      });
      expect(geo.dueFirst).toBe(true);
      expect(geo.centre).toBeLessThanOrEqual(3);
    }
  });

  test('naplánované: „Dnes“ a „Naplánované“, pevný sloupec data, jeden styl data', async ({
    page,
  }) => {
    await open(page);
    const kid = page.locator('[data-kid="dcera"]');
    await expect(kid.getByTestId('family-today-h')).toHaveText('Dnes');
    await expect(kid.getByTestId('family-upcoming-h')).toContainText('Naplánované');
    const days = await kid.getByTestId('family-upcoming-day').allTextContents();
    expect(days.length).toBeGreaterThan(1);
    for (const d of days)
      expect(d).toMatch(
        /^(dnes|(zítra\u00a0·\u00a0)?(po|út|st|čt|pá|so|ne)\u00a0\d{1,2}\.\u00a0\d{1,2}\.)$/u,
      );
    await expect(kid.getByTestId('family-upcoming-h')).toHaveText(
      /^Naplánované · \d+ úkol(y|ů)?· další dny$/u,
    );
    // Upcoming titles share the left edge of today's titles.
    const lefts = await kid
      .locator('.fam-upcoming-name, [data-testid="family-chore"] .fam-chore-t > b')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
  });
});

const evidenceDir = process.env.HB_FAMILY_SCREENSHOT_DIR;
const evidenceSizes = [
  { width: 360, height: 800, label: '360x800' },
  { width: 800, height: 1280, label: '800x1280' },
  { width: 1440, height: 900, label: '1440x900' },
] as const;

test.describe('Rodina – vizuální důkaz (lokálně)', () => {
  test.skip(!evidenceDir, 'nastav HB_FAMILY_SCREENSHOT_DIR');

  for (const size of evidenceSizes) {
    test(`snímek ${size.label}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await open(page);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: join(evidenceDir!, `family-overview-${size.label}.png`),
        fullPage: true,
      });
      await page.getByTestId('family-total').first().click();
      await expect(page.getByTestId('family-points-sheet')).toBeVisible();
      await page.screenshot({
        path: join(evidenceDir!, `family-points-${size.label}.png`),
        fullPage: true,
      });
    });
  }
});

// Owner visual check of the add-chore fix (outside git): HB_FAMILY_CHORE_SHOTS=<dir>.
const choreShots = process.env.HB_FAMILY_CHORE_SHOTS;

test.describe('Rodina – přidání úkolu, snímky (lokálně)', () => {
  test.skip(!choreShots, 'nastav HB_FAMILY_CHORE_SHOTS');
  for (const theme of ['dark', 'light'] as const) {
    test(`snímky ${theme}`, async ({ page }) => {
      test.setTimeout(120_000);
      test.skip(test.info().project.name !== 'desktop', 'snímky s pevnými rozměry');
      await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
      const shot = (name: string, fullPage = false) =>
        page.screenshot({ path: join(choreShots!, `${name}-${theme}.png`), fullPage });
      await page.setViewportSize({ width: 360, height: 800 });
      await open(page, `?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator('[data-kid="dcera"] [data-testid="family-upcoming"]')
        .scrollIntoViewIfNeeded();
      await shot('phone-list-upcoming');
      await page.getByTestId('family-add-chore').first().click();
      const sheet = page.getByTestId('family-add-chore-sheet');
      await shot('phone-form-empty');
      await sheet.locator('#fam-chore-name').fill('Vyskládat myčku');
      await sheet.getByTestId('family-add-chore-save').click();
      await expect(sheet.getByRole('alert')).toBeVisible();
      await sheet.locator('.hb-sheet-body').evaluate((el) => (el.scrollTop = 0));
      await page.waitForTimeout(200);
      await shot('phone-form-duplicate');
      await sheet.getByTestId('family-duplicate-multi').click();
      await page.waitForTimeout(1900);
      await shot('phone-form-multi');
      await sheet.locator('.hb-sheet-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
      await page.waitForTimeout(200);
      await shot('phone-form-bottom');
      await sheet.locator('#fam-chore-name').fill('Myčka horní koš');
      await sheet.getByTestId('family-add-chore-save').click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByTestId('hb-toast').last()).toBeVisible();
      await shot('phone-created-toast');

      await page.setViewportSize({ width: 800, height: 1280 });
      await open(page, `?theme=${theme}`);
      await shot('tablet-list', true);
      await page.getByTestId('family-add-chore').nth(1).click();
      await shot('tablet-form');

      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, `?kiosk=1&theme=${theme}`);
      await shot('kiosk');

      await page.setViewportSize({ width: 360, height: 800 });
      await open(page, `?role=child&theme=${theme}`);
      await page.getByTestId('family-upcoming').scrollIntoViewIfNeeded();
      await shot('phone-child');
    });
  }
});

test.describe('Rodina – detail osoby P1', () => {
  test('přehled a seznam otevřou detail, karty přepínají obsah', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await open(page);
    const tiles = page.getByTestId('family-person-tile');
    await expect(tiles).toHaveCount(4);
    const todayEvents = page.getByTestId('family-today').getByTestId('family-event');
    await expect(todayEvents).toHaveCount(4);
    const titles = await todayEvents.locator('b').allTextContents();
    expect(titles).toEqual([
      'Odvoz do školy',
      'Kroužek robotiky',
      'Trénink florbalu',
      'Rodinná večeře',
    ]);
    await expect(todayEvents.nth(1)).toContainText('teď');
    await expect(todayEvents.nth(2)).toContainText('další');
    await tiles.filter({ hasText: 'Ema' }).click();
    const detail = page.getByTestId('family-person');
    await expect(detail.getByRole('heading', { name: 'Ema', exact: true })).toBeVisible();
    await expect(detail.getByRole('tab', { name: 'Dnes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(detail.getByText('Večer', { exact: false }).first()).toBeVisible();
    await detail.getByRole('tab', { name: 'Týden' }).click();
    await expect(detail.getByRole('heading', { name: 'Tento týden' })).toBeVisible();
    await expect(detail.locator('.fam-person-week').getByText('Vyskládat myčku')).toBeVisible();
    await detail.getByRole('tab', { name: 'Historie' }).click();
    await expect(
      detail.getByTestId('family-history-row').filter({ hasText: 'Ustlat postel' }),
    ).toBeVisible();
    await page.goBack();
    await page.locator('[data-kid="syn"]').getByTestId('family-list-person').click();
    await expect(detail.getByRole('heading', { name: 'Kuba', exact: true })).toBeVisible();
  });

  test('tři další kalendářní dny, čtvrtý den Nesplněno', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-19T16:05:00+01:00') });
    await open(page);
    await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
    const detail = page.getByTestId('family-person');
    const task = detail.getByTestId('family-person-chore').filter({ hasText: 'Odvézt papír' });
    await expect(task.getByRole('checkbox')).toBeEnabled();
    const sections = detail.locator('.fam-person-group-head');
    await expect(sections.locator('.fam-person-group-label')).toHaveText([
      'Přeneseno',
      'Ráno',
      'Odpoledne',
      'Večer',
    ]);
    // Same affordance on every group: a chevron; „teď“ is the accent pill of the current part.
    await expect(sections.locator('.fam-person-chev')).toHaveCount(4);
    await expect(sections.locator('.fam-now-pill')).toHaveCount(1);
    await expect(sections.nth(2).locator('.fam-now-pill')).toHaveText('teď');
    await expect(detail.locator('details[data-finished]')).not.toHaveAttribute('open', '');
    await expect(sections.first().locator('..')).toHaveAttribute('data-carried', 'true');
    await expect(sections.first().locator('..')).not.toHaveAttribute('data-late', 'true');
    const ring = await task
      .locator('.fam-person-mark')
      .evaluate((el) => getComputedStyle(el).borderTopColor);
    const label = await sections
      .first()
      .locator('.fam-person-group-label')
      .evaluate((el) => getComputedStyle(el).color);
    expect(ring).not.toBe(label);
    await expect(task.getByTestId('family-carried-line')).toHaveCSS('color', ring);
    await expect(task).toContainText('Přeneseno · původně st');
    await expect(detail.getByText('18 bodů tento týden')).toBeVisible();
    await detail.getByRole('tab', { name: 'Týden' }).click();
    const origin = detail.getByRole('heading', { name: /Středa 18./ }).locator('..');
    await expect(origin).toContainText('Přeneseno\u00a0→ čt\u00a019.\u00a011.');
    await expect(origin).toContainText('+4\u00a0body');
    await expect(origin.locator('.fam-person-points')).toHaveText('+4\u00a0body');
    await expect(origin.locator('.fam-person-points')).toHaveCSS('text-decoration-line', 'none');
    await expect(origin.locator('small').first()).toHaveText('0 z 1 hotovo · 1 přeneseno');
    await expect(origin).not.toContainText('Bez úkolů');
    // Týden keeps the same neutral carry-over line and task marks.
    const todayBlock = detail.locator('.fam-person-day[data-today]');
    const carryOver = todayBlock.getByTestId('family-carried-line');
    await expect(carryOver).toContainText('Přeneseno · původně st');
    await expect(carryOver).toHaveCSS('color', ring);
    const marks = await detail
      .locator('.fam-person-day .fam-person-mark')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-mark')));
    expect(marks.length).toBeGreaterThan(3);
    for (const mark of marks)
      expect(['open', 'done', 'waiting', 'handed', 'carried', 'missed']).toContain(mark);
    const summary = detail.getByTestId('family-week-summary');
    await expect(summary.getByText('Zbývá splnit').locator('..')).toHaveText(
      'Zbývá splnit4Od dneška do neděle',
    );
    await expect(summary.locator('.fam-week-bars li[data-today] small')).toHaveText('Dnes');
    await expect(summary.locator('.fam-week-bars li[data-future] .fam-week-bar').first()).toHaveCSS(
      'border-top-style',
      'dashed',
    );
    await expect(summary.locator('.fam-week-bars b').nth(2)).toHaveText('0');
    await expect(
      summary.locator('dt', { hasText: 'Přeneseno' }).locator('..').locator('dd'),
    ).toHaveText('1');
    await detail.getByRole('tab', { name: 'Dnes' }).click();
    for (let days = 1; days <= 3; days++) {
      await expect(task).toHaveAttribute('data-carried-days', String(days));
      await page.clock.fastForward(86_400_000);
    }
    await expect(task).toHaveCount(0);
    await detail.getByRole('tab', { name: 'Historie' }).click();
    await expect(
      detail.getByTestId('family-history-row').filter({ hasText: 'Odvézt papír' }),
    ).toContainText('Nesplněno');
    await expect(
      detail.getByTestId('family-history-row').filter({ hasText: 'Odvézt papír' }),
    ).toContainText('0 bodů');
  });

  test('volný úkol: „Udělal jsem“ pošle ke schválení až po 5 s, „Vrátit“ ho vrátí', async ({
    page,
  }) => {
    await open(page, '?role=child');
    await page.getByTestId('family-person-tile').filter({ hasText: 'Ema' }).click();
    const detail = page.getByTestId('family-person');
    const free = detail.getByTestId('family-free');
    await expect(free).toContainText('Vyskládat myčku');
    await expect(free).toContainText(
      'Body dostane, kdo to udělá první · po\u00a0schválení rodičem',
    );
    await expect(detail.getByRole('button', { name: /Udělal jsem/ })).toHaveCount(0);
    await expect(page.getByText(/Beru|Vezmu si to|Úkol je tvůj/)).toHaveCount(0);
    await detail.getByRole('button', { name: /Zpět/ }).click();
    await page.getByTestId('family-person-tile').filter({ hasText: 'Kuba' }).click();
    const doneButton = detail.getByRole('button', { name: /Udělal jsem · \+3.*Vyskládat myčku/ });
    await doneButton.click();
    const toast = page.getByTestId('hb-toast').filter({
      hasText: 'Vyskládat myčku · posíláme ke schválení',
    });
    await expect(toast).toBeVisible();
    // Docked at the bottom, above the safe area; the list keeps room so nothing is covered.
    const box = (await toast.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(viewport.height - (box.y + box.height)).toBeLessThanOrEqual(40);
    const evening = detail
      .getByRole('heading', { name: /Večer/ })
      .locator('xpath=ancestor::details[1]');
    const placed = evening
      .getByTestId('family-person-chore')
      .filter({ hasText: 'Vyskládat myčku' });
    await expect(placed).toContainText('Čeká na schválení');
    await expect(placed).toContainText('+3\u00a0body');
    await expect(placed).toContainText('po schválení');
    await expect(placed).not.toContainText('Převzato');
    await expect(placed).toHaveAttribute('data-highlight', 'true');
    await expect(placed).toBeInViewport();
    await toast.getByRole('button', { name: 'Vrátit' }).click();
    await expect(free).toBeVisible();
    await expect(evening.getByText('Vyskládat myčku')).toHaveCount(0);
    await doneButton.click();
    await expect(toast).toBeHidden({ timeout: 8000 });
    await expect(detail.getByTestId('family-free')).toHaveCount(0);
    await expect(placed).toContainText('Čeká na schválení');
    await detail.getByRole('button', { name: /Zpět/ }).click();
    await page.getByTestId('family-person-tile').filter({ hasText: 'Ema' }).click();
    await expect(detail.getByText('Vyskládat myčku')).toHaveCount(0);
  });

  test('přehled: agenda má jeden formát času, sloupec avatarů a „teď“/„další“', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    for (const kiosk of [false, true]) {
      if (kiosk) await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, kiosk ? '?kiosk=1' : '');
      const rows = page.getByTestId('family-today').getByTestId('family-event');
      await expect(rows.getByTestId('family-event-time')).toHaveText([
        '7:45–8:15',
        '14:00–16:10',
        '16:30–18:00',
        '19:00–20:30',
      ]);
      await expect(rows.first()).toHaveAttribute('data-past', 'true');
      const opacity = Number(await rows.first().evaluate((el) => getComputedStyle(el).opacity));
      if (kiosk) expect(opacity).toBe(1);
      else expect(opacity).toBeLessThan(1);
      await expect(rows.first().getByTestId('family-avatar-family')).toBeVisible();
      const lefts = await rows
        .locator('b')
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
      expect(new Set(lefts).size).toBe(1);
      const now = rows.getByTestId('family-event-state').filter({ hasText: 'teď' });
      const next = rows.getByTestId('family-event-state').filter({ hasText: 'další' });
      const presence = page.locator('.fam-person-presence[data-home]').first();
      expect(await now.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
        await presence.evaluate((el) => getComputedStyle(el).backgroundColor),
      );
      expect(await next.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        'rgba(0, 0, 0, 0)',
      );
      const highlights = await rows
        .locator('xpath=self::*[@data-running or @data-next]')
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
      expect(highlights).toHaveLength(2);
      expect(highlights[0]).not.toBe(highlights[1]);
      expect(highlights[1]).toBe('rgba(0, 0, 0, 0)');
      if (kiosk) {
        await expect(page.getByTestId('family-free').locator('h2')).toHaveText('Volné úkoly');
        await expect(page.getByTestId('family-free')).toHaveClass(/fam-card/);
      }
    }
  });

  test('Týden na tabletu řadí dny od pondělí a využívá celou šířku', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 1280 });
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await open(page);
    await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
    const detail = page.getByTestId('family-person');
    await detail.getByRole('tab', { name: 'Týden' }).click();
    const days = detail.locator('.fam-person-day');
    await expect(days.locator('h3 > span')).toHaveText([
      /^Pondělí/,
      /^Úterý/,
      /^Středa/,
      /^Dnes · Čtvrtek/,
      /^Pátek/,
      /^Sobota/,
      /^Neděle/,
    ]);
    const layout = await days.evaluateAll((nodes) => {
      const flow = nodes[0]!.closest('.fam-person-flow')!.getBoundingClientRect();
      const days = nodes.map((node) => node.getBoundingClientRect());
      return {
        ordered: days.every((day, i) => i === 0 || day.top >= days[i - 1]!.bottom),
        minWidth: Math.min(...days.map((day) => day.width / flow.width)),
      };
    });
    expect(layout.ordered).toBe(true);
    expect(layout.minWidth).toBeGreaterThan(0.9);
    const today = (await detail.locator('.fam-person-day[data-today]').boundingBox())!;
    const surface = (await detail.locator('.fam-person-week .fam-person-surface').boundingBox())!;
    expect(today.x).toBe(surface.x);
    expect(today.width).toBe(surface.width);
    const edges = await days.evaluateAll((els) =>
      els.map((el) => {
        const { left, right } = el.getBoundingClientRect();
        return { left, right, radius: getComputedStyle(el).borderRadius };
      }),
    );
    expect(edges).toEqual(
      Array(7).fill({ left: surface.x, right: surface.x + surface.width, radius: '0px' }),
    );
    const head = (await detail
      .locator('.fam-person-week > .fam-person-section-head')
      .boundingBox())!;
    expect([head.x, head.width]).toEqual([surface.x, surface.width]);
  });

  test('Dnes na tabletu řadí široké skupiny nad kalendářem a zvýrazňuje čitelné stavy', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 1280 });
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await open(page, '?theme=dark');
    await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
    const detail = page.getByTestId('family-person');
    const groups = detail.locator('.fam-person-group');
    await expect(groups.locator('.fam-person-group-label')).toHaveText([
      'Přeneseno',
      'Ráno',
      'Odpoledne',
      'Večer',
    ]);
    const tasks = (await detail.locator('.fam-person-tasks').boundingBox())!;
    let bottom = 0;
    for (const group of await groups.all()) {
      const box = (await group.boundingBox())!;
      expect(box.width).toBeGreaterThan(tasks.width * 0.9);
      expect(box.y).toBeGreaterThanOrEqual(bottom);
      bottom = box.y + box.height;
    }
    const calendar = (await detail.locator('.fam-person-calendar').boundingBox())!;
    expect(calendar.y).toBeGreaterThan(bottom);
    expect(calendar.width).toBe(tasks.width);
    await expect(detail.locator('.fam-person-group[data-now]')).toHaveCount(1);
    await expect(detail.getByText('Teď 16:05')).toBeVisible();
    await expect(detail.getByText('proběhlo', { exact: true }).first()).toBeVisible();
    await expect(detail.getByRole('heading', { name: 'Shrnutí dne' })).toBeVisible();
    const stats = detail.locator('.fam-today-stats > div');
    await expect(stats.locator(':scope > small:first-child')).toHaveText([
      'Povinnosti',
      'Body dnes',
      'Nejbližší termín',
    ]);
    const widths = await stats.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().width),
    );
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    const groupDividers = await groups.evaluateAll((els) =>
      els.slice(1).map((el) => getComputedStyle(el).borderTopWidth),
    );
    expect(groupDividers).toEqual(['1px', '1px', '1px']);
    const past = detail.locator('.fam-person-event[data-past]').first();
    await expect(past.locator(':scope > span')).toHaveCSS(
      'color',
      await past.locator('time').evaluate((el) => getComputedStyle(el).color),
    );
    await expect(past.locator('small')).toHaveCSS('font-weight', '400');
    await expect(
      detail.locator('.fam-person-event[data-past] + .fam-person-calendar-now'),
    ).toBeVisible();
    expect(calendar.y + calendar.height).toBeGreaterThan(1080);
    for (const { ratio, text } of await contrastOf(
      page,
      '.fam-person-event[data-past] :is(time, small)',
    )) {
      expect(ratio, text).toBeGreaterThanOrEqual(4.5);
    }

    const openRings = await contrastOf(
      page,
      '.fam-person-task[data-state="todo"] .fam-person-mark[data-mark="open"]',
      'borderColor',
    );
    expect(openRings.length).toBeGreaterThan(0);
    for (const { ratio } of openRings) expect(ratio).toBeGreaterThanOrEqual(3);
    for (const tab of ['Dnes', 'Týden']) {
      await detail.getByRole('tab', { name: tab }).click();
      const carried = detail.getByTestId('family-carried-line');
      await expect(carried).toBeVisible();
      expect(
        await carried.evaluate((el) => {
          const host = el.parentElement!;
          const probe = document.createElement('span');
          probe.style.color = 'var(--hb-crit)';
          host.append(probe);
          const neutral = getComputedStyle(el).color !== getComputedStyle(probe).color;
          probe.remove();
          return neutral;
        }),
      ).toBe(true);
      for (const { ratio, text } of await contrastOf(page, '.fam-person-task-text small')) {
        expect(ratio, text).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('Historie na tabletu/desktopu nemá prázdný sloupec > 150 px', async ({ page }) => {
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    for (const [width, height, query] of [
      [800, 1280, ''],
      [1440, 900, ''],
      [1280, 800, '?kiosk=1'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await open(page, query);
      await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
      const detail = page.getByTestId('family-person');
      await detail.getByRole('tab', { name: 'Historie' }).click();
      const gap = await detail.locator('.fam-person-flow').evaluate((el) => {
        const box = el.getBoundingClientRect();
        const mid = box.left + box.width / 2;
        const bottoms = [0, 0];
        for (const child of Array.from(
          el.querySelectorAll(':scope section, :scope details, :scope .fam-person-section-head'),
        )) {
          const r = child.getBoundingClientRect();
          if (!r.height) continue;
          const col = r.left < mid - 4 ? 0 : 1;
          bottoms[col] = Math.max(bottoms[col]!, r.bottom);
        }
        return Math.abs(bottoms[0]! - bottoms[1]!);
      });
      expect(gap, `${width}px`).toBeLessThanOrEqual(150);
      await detail.getByRole('button', { name: /Zpět/ }).click();
    }
  });

  test('kiosk otevře dospělého a ukáže jen přítomnost z Wi-Fi', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '?kiosk=1');
    const family = page.getByTestId('family');
    await expect(family.locator('.fam-tile-points')).toHaveText([
      '6 bodů dnes',
      '4 body dnes',
      '5 bodů dnes',
      '4 body dnes',
    ]);
    const presence = await family.getByTestId('family-wifi-presence').allTextContents();
    expect(new Set(presence)).toEqual(new Set(['doma', 'pryč']));
    await family.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
    const detail = family.getByTestId('family-person');
    await expect(detail.getByRole('heading', { name: 'Táta', exact: true })).toBeVisible();
    await expect(detail.getByText(/bodů? tento týden/)).toBeVisible();
    const task = detail.getByTestId('family-person-chore').filter({ hasText: 'Odvézt papír' });
    await expect(task).toContainText('+4 body');
    await expect(task.locator('small')).toHaveCSS('font-size', '18px');
    await expect(detail).not.toContainText(
      /Kč|baterie|v práci|na kroužku|ve škole|Sportovní hala|Vzít dres/i,
    );
    await expect(detail.getByRole('button', { name: /Zpět/ })).toBeVisible();
    await task.getByRole('checkbox').click();
    await expect(task).toContainText('Čeká na schválení');
    await detail.getByRole('tab', { name: 'Týden' }).click();
    const origin = detail.getByRole('heading', { name: /Středa 18./ }).locator('..');
    await expect(origin).toContainText('Přeneseno');
    await expect(detail.getByText('18 bodů tento týden')).toBeVisible();
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`kiosk má čitelné úkoly, metadata a stavy (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
      await open(page, `?kiosk=1&theme=${theme}`);
      await expect(page.getByTestId('family-chores-more')).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByTestId('family-clock')).toHaveCSS('font-size', '76px');
      await expect(page.getByTestId('family-next-event')).toContainText('16:30');
      const agenda = page.getByTestId('family-today').getByTestId('family-event');
      await expect(agenda.locator('.fam-category-icon')).toHaveCount(0);
      for (const row of await agenda.all()) {
        const time = (await row.locator('time').boundingBox())!;
        const title = (await row.locator('.fam-ev-copy').boundingBox())!;
        expect(title.x - time.x - time.width).toBeGreaterThanOrEqual(12);
        const inset = await row.evaluate((el) => {
          const card = el.closest('.fam-card')!;
          return {
            actual: el.getBoundingClientRect().left - card.getBoundingClientRect().left,
            expected: parseFloat(getComputedStyle(card).paddingLeft) + 1,
          };
        });
        expect(inset.actual).toBe(inset.expected);
      }

      const week = page.getByTestId('family-week');
      await expect(week.getByTestId('family-week-event')).toHaveCount(7);
      const columns = await week.getByTestId('family-day').evaluateAll((days) =>
        days.flatMap((day) => {
          const date = day.firstElementChild!;
          const dateRight = date.getBoundingClientRect().right;
          return Array.from(day.querySelectorAll<HTMLElement>('.fam-wk-t')).map((title) => {
            const time = title.previousElementSibling!.getBoundingClientRect();
            const text = title.querySelector('em')!;
            const avatar = title.nextElementSibling!.getBoundingClientRect();
            const box = title.getBoundingClientRect();
            return {
              name: text.textContent,
              gaps: [time.left - dateRight, box.left - time.right, avatar.left - box.right],
              x: [time.left, box.left, avatar.left],
              dateFits: date.scrollWidth <= date.clientWidth,
              fits: text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight,
            };
          });
        }),
      );
      for (const row of columns) {
        expect(row.x, row.name ?? '').toEqual(columns[0]!.x);
        expect(Math.min(...row.gaps), row.name ?? '').toBeGreaterThanOrEqual(12);
        expect(row.dateFits, row.name ?? '').toBe(true);
        expect(row.fits, row.name ?? '').toBe(true);
      }

      for (const sel of [
        '.fam-person-avatar',
        '.fam-person-meter',
        '.fam-person-name',
        '.fam-tile-points',
      ]) {
        const ys = await page
          .getByTestId('family-person-tile')
          .locator(sel)
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
        expect(ys).toHaveLength(4);
        expect(Math.max(...ys) - Math.min(...ys), sel).toBeLessThanOrEqual(1);
      }

      const colors = await page
        .locator('.fam-person-wait, [data-status="pending"]:not(i)')
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
      expect(colors.length).toBeGreaterThanOrEqual(5);
      expect(new Set(colors).size).toBe(1);
      const school = week.locator('.fam-category-icon[data-category="school"]');
      expect(await school.evaluate((el) => getComputedStyle(el).color)).not.toBe(colors[0]);

      const [placeholder] = await contrastOf(page, '.hb-editable-list-add input', 'placeholder');
      expect(placeholder!.ratio).toBeGreaterThanOrEqual(4.5);
      expect(placeholder!.fontSize).toBeGreaterThanOrEqual(18);
      const verify = async (selectors: string[], minSize = 18) => {
        for (const selector of selectors) {
          const rows = await contrastOf(page, selector);
          expect(rows.length, selector).toBeGreaterThan(0);
          for (const row of rows) {
            expect(row.fontSize, row.text).toBeGreaterThanOrEqual(minSize);
            expect(row.ratio, row.text).toBeGreaterThanOrEqual(4.5);
          }
        }
      };
      await verify([
        '.fam-wk-time',
        '.fam-day small',
        '.fam-due',
        '.fam-pts',
        '.fam-person-presence',
        '.fam-person-progress',
        '.fam-swap-tag[data-kind="transferred_in"]',
        '.fam-pending-pill',
        '.fam-handover-pending',
        '.fam-free',
        '.fam-legend',
        '.fam-tile-points',
        '.fam-person-wait',
        '.fam-card-h .fam-meta',
        '.fam-kid-done',
        '.hb-editable-list-add button',
        '.fam-event-state[data-kind="now"]',
        '.fam-event-state[data-kind="next"]',
        '.fam-ev[data-past] b',
        '.fam-ev[data-past] time',
      ]);
      await verify(['.fam-who .fam-avatar-sm', '.fam-person-tile .fam-person-avatar'], 13);
      const away = page.locator('.fam-person-presence:not([data-home])').first();
      const awayBackground = await away.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(awayBackground).not.toBe('rgba(0, 0, 0, 0)');
      if (theme === 'dark') {
        await expect(page.getByTestId('family-clock')).toHaveCSS('color', 'rgb(230, 232, 235)');
        for (const card of await contrastOf(page, '.fam-grid .fam-card', 'background')) {
          expect(card.ratio).toBeGreaterThanOrEqual(1.15);
        }
      }
      await verify(
        [
          '.fam-chore-t b',
          '.fam-upcoming-name',
          '.fam-free-card .fam-person-task-text strong',
          '.hb-editable-list-text',
        ],
        20,
      );
      await page.getByTestId('family-person-tile').filter({ hasText: 'Kuba' }).click();
      await verify(['.fam-person-task-text small', '.fam-person-points', '.fam-person-presence']);
      await verify(['.fam-person-task-text strong'], 20);
      const selected = await contrastOf(
        page,
        '.fam-person-tabs button[aria-selected="true"]',
        'underline',
      );
      expect(selected).toHaveLength(1);
      expect(selected[0]!.ratio).toBeGreaterThanOrEqual(3);
      await noSidewaysScroll(page);
    });
  }

  test('kiosk: předání a zítřek neubírají dnešní místa, přetečení má čip pro každé dítě', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    await open(page, '?kiosk=1&rodina=busy');
    const [giver, receiver] = await page.getByTestId('family-kid').all();
    await expect(giver!.getByTestId('family-chore').locator('b')).toHaveText([
      'Vyluxovat pokoj',
      'Srovnat knihy',
      'Připravit batoh',
    ]);
    await expect(receiver!.getByTestId('family-chore').locator('b')).toHaveText([
      'Vynést koš',
      'Utřít stůl',
      'Uklidit boty',
    ]);
    await expect(page.getByTestId('family-upcoming')).toHaveCount(0);
    for (const row of await page.getByTestId('family-chore').all()) {
      await expect(row).toBeInViewport({ ratio: 1 });
    }
    const chips = page.getByTestId('family-chores-more');
    await expect(chips).toHaveText(['Další 2 dnes', 'Další 1 dnes · 1 čeká']);
    await expect(page.getByTestId('family-pending-badge')).toHaveText('3 čekají na schválení');
    const tiles = page.getByTestId('family-person-tile');
    await expect(tiles.filter({ hasText: 'Ema' }).locator('.fam-person-wait')).toHaveText(
      '1 předání čeká',
    );
    await expect(tiles.filter({ hasText: 'Kuba' }).locator('.fam-person-wait')).toHaveText(
      '2 čekají',
    );
    await expect(page.getByTestId('family-chores').getByTestId('family-pending-pill')).toHaveCount(
      2,
    );
    for (const chip of await chips.all()) {
      expect(await chip.evaluate((el) => el.previousElementSibling?.tagName)).toBe('UL');
      await expect(chip.locator('svg')).toBeVisible();
      const box = (await chip.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await expect(chip).toBeInViewport({ ratio: 1 });
    }
    for (const { fontSize, ratio } of await contrastOf(page, '.fam-overflow-chip')) {
      expect(fontSize).toBeGreaterThanOrEqual(18);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
    for (const id of ['family-chores-more', 'family-shop-more']) {
      const spacing = await page
        .getByTestId(id)
        .last()
        .evaluate((el) => {
          const card = el.closest('.fam-card')!;
          return {
            gap: card.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom,
            padding: parseFloat(getComputedStyle(card).paddingBottom),
          };
        });
      expect(spacing.gap).toBeGreaterThanOrEqual(spacing.padding);
    }
    await chips.first().click();
    const person = page.getByTestId('family-person');
    await expect(person.getByRole('tab', { name: 'Dnes', selected: true })).toBeVisible();
    await expect(person.getByText('Uklidit prádlo')).toBeVisible();
  });

  test('vlastník nastaví barvu osoby', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Nastavení osob' }).click();
    const settings = page.getByTestId('family-person-settings');
    await settings.getByRole('group', { name: 'Táta' }).getByLabel('Barva').selectOption('4');
    await settings.getByRole('button', { name: 'Uložit' }).click();
    await expect(
      page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }),
    ).toHaveAttribute('style', /--fam-person-4/);
  });
});

const polishShots = process.env.HB_FAMILY_POLISH4_SHOTS;
test.describe('Rodina – snímky doladění', () => {
  test.use({ deviceScaleFactor: 1 });
  test('tablet a kiosk', async ({ page }, testInfo) => {
    test.skip(
      !polishShots || testInfo.project.name !== 'desktop',
      'nastav HB_FAMILY_POLISH4_SHOTS a projekt desktop',
    );
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
    const shot = async (name: string, fullPage = false) => {
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1);
      await page.screenshot({
        path: join(polishShots!, `${name}.png`),
        animations: 'disabled',
        fullPage,
      });
    };

    await page.setViewportSize({ width: 800, height: 1280 });
    await open(page, '?theme=dark');
    await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
    const detail = page.getByTestId('family-person');
    await expect(detail.getByTestId('family-carried-line')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await shot('person-today-tablet', true);
    await detail.getByRole('tab', { name: 'Týden' }).click();
    await expect(detail.getByText('0 z 1 hotovo · 1 přeneseno')).toBeVisible();
    await expect(detail.locator('.fam-person-week .fam-person-surface')).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(detail.getByRole('heading', { name: /^Neděle/ })).toBeVisible();
    await shot('person-week-tablet', true);

    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ['dark', 'light']) {
      await open(page, `?kiosk=1&rodina=busy&theme=${theme}`);
      const more = page.getByTestId('family-chores-more');
      await expect(more).toHaveCount(2);
      await page.evaluate(() => document.fonts.ready);
      for (const chip of await more.all()) await expect(chip).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('family-shop-more')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('family-day').last()).toBeInViewport({ ratio: 1 });
      await shot(`kiosk-${theme}`);
    }
  });
});

const personShots = process.env.HB_FAMILY_P1_SHOTS;
test.describe('Rodina P1 – snímky (lokálně)', () => {
  test.skip(!personShots, 'nastav HB_FAMILY_P1_SHOTS');
  for (const theme of ['dark', 'light'] as const) {
    test(`P1 snímky ${theme}`, async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop',
        'stejné rozměry se pořizují v projektu desktop',
      );
      test.setTimeout(120_000);
      await page.clock.setFixedTime(new Date('2026-11-19T16:05:00+01:00'));
      for (const [device, width, height] of [
        ['phone', 360, 800],
        ['tablet', 800, 1280],
        ['kiosk', 1280, 800],
        ['desktop', 1440, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await open(page, `?theme=${theme}${device === 'kiosk' ? '&kiosk=1' : ''}`);
        await page.evaluate(() => document.fonts.ready);
        const shot = (view: string) =>
          page.screenshot({ path: join(personShots!, `${view}-${device}-${theme}.png`) });
        await shot('overview');
        await page.getByTestId('family-person-tile').filter({ hasText: 'Táta' }).click();
        const detail = page.getByTestId('family-person');
        await expect(detail.getByRole('button', { name: /Zpět/ })).toBeInViewport({ ratio: 1 });
        await shot('person-today');
        await detail.getByRole('tab', { name: 'Týden' }).click();
        await expect(detail.getByText('18 bodů tento týden')).toBeVisible();
        await shot('person-week');
        await detail.getByRole('tab', { name: 'Historie' }).click();
        await expect(detail.getByTestId('family-history-row').first()).toBeVisible();
        await shot('person-history');
        await detail.getByRole('button', { name: /Zpět/ }).click();
        await page.getByTestId('family-person-tile').filter({ hasText: 'Kuba' }).click();
        await expect(detail.getByRole('button', { name: /Udělal jsem/ })).toBeVisible();
        await expect(detail.getByRole('button', { name: /Zpět/ })).toBeInViewport({ ratio: 1 });
        await shot('person-claim');
        if (device === 'phone') {
          await detail.getByRole('button', { name: /Udělal jsem/ }).click();
          const toast = page.getByTestId('hb-toast').filter({ hasText: 'posíláme ke schválení' });
          await expect(toast).toBeVisible();
          await page.waitForTimeout(400);
          await shot('person-claim-toast');
          await toast.getByRole('button', { name: 'Vrátit' }).click();
        }
        if (device !== 'kiosk') {
          await detail.getByRole('button', { name: /Zpět/ }).click();
          await page.getByRole('button', { name: 'Nastavení osob' }).click();
          await expect(page.getByRole('group', { name: 'Táta' })).toBeVisible();
          await expect(
            page.getByTestId('family-person-settings').getByRole('button', { name: /Zpět/ }),
          ).toBeInViewport({ ratio: 1 });
          await shot('persons-settings');
        }
      }
    });
  }
});

test.describe('Rodina – mazání a přeřazování úkolů', () => {
  const shots = process.env.HB_FAMILY_DELETE_SHOTS;

  async function capture(page: Page, project: string, name: string, theme: string) {
    if (!shots || project !== 'mobile-s21') return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(shots, `${name}-${theme}.png`), animations: 'disabled' });
  }

  for (const theme of ['dark', 'light'] as const) {
    test(`jen dnes přesune termín mezi naplánované a Zpět jej obnoví (${theme})`, async ({
      page,
    }, info) => {
      await page.clock.setFixedTime(new Date('2026-11-19T09:00:00+01:00'));
      await open(page, `?theme=${theme}`);
      await page.getByTestId('family-add-chore').first().click();
      const form = page.getByTestId('family-add-chore-sheet');
      await form.locator('#fam-chore-name').fill('Utřít stůl');
      await form.getByTestId('family-add-chore-save').click();
      await expect(form).toHaveCount(0);
      const creationToast = page.getByTestId('hb-toast').filter({ hasText: 'Úkol přidán:' });
      await expect(creationToast).toBeVisible();
      const today = page.getByTestId('family-chore').filter({ hasText: 'Utřít stůl' });
      await today.getByTestId('family-chore-menu').click();
      const menu = page.getByTestId('family-chore-menu-sheet');
      await expect(creationToast).toBeHidden();
      const rows = menu.locator('li > button');
      await expect(rows).toHaveCount(3);
      for (const row of await rows.all()) {
        await expect(row).toBeInViewport({ ratio: 1 });
        await expect(row.locator('svg')).toBeVisible();
        expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      }
      await expect(rows.nth(1)).toHaveAttribute('data-variant', 'danger');
      await expect(rows.nth(2)).toHaveAttribute('data-variant', 'danger');
      await expect(menu.locator('li').nth(1)).toHaveCSS('border-top-width', '1px');
      await expect(creationToast).toHaveCount(0);
      await capture(page, info.project.name, 'skip-today-menu', theme);
      await menu.getByRole('button', { name: 'Smazat jen dnes' }).click();
      const toast = page.getByTestId('hb-toast').filter({ hasText: 'Dnešní termín smazán' });
      await expect(toast).toBeVisible();
      await expect(today).toHaveCount(0);
      const upcoming = page.getByTestId('family-upcoming-chore').filter({ hasText: 'Utřít stůl' });
      await expect(upcoming).toBeVisible();
      await upcoming.evaluate((row) => row.scrollIntoView({ block: 'center' }));
      await capture(page, info.project.name, 'skip-today-undo', theme);
      await toast.getByRole('button', { name: 'Zpět' }).click();
      await expect(today).toBeVisible();
    });

    test(`potvrzení řady umožní smazat libovolný čas i všechny časy (${theme})`, async ({
      page,
    }, info) => {
      test.slow();
      await page.clock.setFixedTime(new Date('2026-11-19T09:00:00+01:00'));
      await open(page, `?theme=${theme}`);
      const createSeries = async (name: string) => {
        await page.getByTestId('family-add-chore').first().click();
        const form = page.getByTestId('family-add-chore-sheet');
        await form.locator('#fam-chore-name').fill(name);
        await form.getByRole('radio', { name: 'Vícekrát' }).click();
        await form.getByTestId('family-add-chore-save').click();
        await expect(form).toHaveCount(0);
        const rows = page.getByTestId('family-chore').filter({ hasText: name });
        await expect(rows).toHaveCount(2);
        return rows;
      };
      const confirm = page.getByTestId('family-delete-chore-sheet');
      const openConfirm = async (slot: '12:00' | '18:00') => {
        await page
          .getByTestId('family-chore')
          .filter({ hasText: `Zalít záhon (${slot})` })
          .getByTestId('family-chore-menu')
          .click();
        await page.getByRole('button', { name: 'Smazat celou řadu' }).click();
        await expect(page.getByTestId('hb-toast')).toHaveCount(0);
        await expect(confirm.getByRole('heading', { name: 'Smazat úkol' })).toBeVisible();
        await expect(confirm.getByRole('button', { name: 'Zrušit' })).toBeFocused();
        await expect(
          confirm.getByText('Body, které už za něj někdo dostal, zůstanou.'),
        ).toBeInViewport({ ratio: 1 });
        await expect(confirm.getByRole('radio', { name: `Jen ${slot}` })).toBeChecked();
      };

      const rows = await createSeries('Zalít záhon');
      await openConfirm('18:00');
      await expect(confirm.getByRole('radio', { name: 'Jen 12:00' })).toBeVisible();
      await expect(confirm.getByRole('button', { name: 'Smazat 18:00' })).toBeVisible();
      await capture(page, info.project.name, 'delete-series-confirm-single', theme);
      await confirm.getByRole('radio', { name: 'Všechny časy (2)' }).check();
      await expect(confirm.getByRole('button', { name: 'Smazat všechny časy' })).toBeVisible();
      await capture(page, info.project.name, 'delete-series-confirm-all', theme);

      await confirm.getByRole('radio', { name: 'Jen 12:00' }).check();
      await confirm.getByRole('button', { name: 'Smazat 12:00' }).click();
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText('18:00');

      await open(page, `?theme=${theme}`);
      await createSeries('Zalít záhon');
      await openConfirm('12:00');
      await confirm.getByRole('radio', { name: 'Všechny časy (2)' }).check();
      await confirm.getByRole('button', { name: 'Smazat všechny časy' }).click();
      await expect(rows).toHaveCount(0);
      await expect(page.getByTestId('hb-toast').filter({ hasText: 'Řada smazána.' })).toBeVisible();
      await capture(page, info.project.name, 'delete-series-success', theme);
    });

    for (const outcome of ['overdue', 'error'] as const) {
      test(`přeřazení úkolu po termínu (${theme}, ${outcome})`, async ({ page }, info) => {
        await page.clock.setFixedTime(new Date('2026-11-19T09:00:00+01:00'));
        await open(page, `?theme=${theme}&reassign=${outcome}`);
        const chore = page.getByTestId('family-chore').filter({ hasText: 'Utřít stůl' });
        await expect(chore).toContainText('Přeneseno · původně');
        await chore.getByTestId('family-chore-menu').click();
        await page.getByRole('button', { name: 'Přeřadit…' }).click();
        const swap = page.getByTestId('family-swap-sheet');
        await expect(swap.getByTestId('family-swap-recipient')).toContainText('Kuba');
        // Overdue since yesterday 18:00: the copy gets a new deadline, by default 18:00 today.
        await expect(swap.getByTestId('family-swap-time')).toHaveValue('18:00');
        const submit = swap.getByTestId('family-swap-submit');
        await submit.dblclick();
        if (outcome === 'error') {
          await expect(swap.getByRole('alert')).toHaveText(
            'Přeřazení se nepovedlo, zkus to znovu.',
          );
          await expect(swap.getByRole('alert')).toBeInViewport({ ratio: 1 });
          await expect(submit).toBeEnabled();
          // Answered inline in the sheet, no extra toast.
          await expect(page.getByTestId('hb-toast')).toHaveCount(0);
          await capture(page, info.project.name, 'reassign-error', theme);
        } else {
          await expect(swap).toHaveCount(0);
          const calls = await page.evaluate(
            () =>
              (
                window as Window & { __hbFamilyLog?: Array<{ kind: string }> }
              ).__hbFamilyLog?.filter((event) => event.kind === 'swapReassign').length,
          );
          expect(calls).toBe(1);
          await expect(chore.and(page.locator('[data-swap="transferred_out"]'))).toHaveCount(1);
          const reassigned = chore.and(page.locator('[data-swap="transferred_in"]'));
          await expect(reassigned).toContainText('do 18:00');
          await reassigned.scrollIntoViewIfNeeded();
          await expect(page.getByTestId('hb-toast')).toContainText('Přeřazeno na Kubu na dnes');
          await capture(page, info.project.name, 'reassign-success', theme);
        }
      });
    }
  }
});

test.describe('Rodina – výběr termínu a zítřejší předání', () => {
  test.beforeEach(async ({ page }, info) => {
    await page.clock.setFixedTime(new Date('2026-11-18T18:40:00+01:00'));
    if (info.project.name === 'desktop') await page.setViewportSize({ width: 1280, height: 800 });
  });

  async function evidence(page: Page, name: string) {
    const size = page.viewportSize()!;
    await page.screenshot({
      path: join('test-results', 'chore-dates-r3', `${size.width}x${size.height}-${name}.png`),
      animations: 'disabled',
    });
  }

  test('kalendář nastaví dnešní termín a večerní formulář úkol uloží', async ({ page }) => {
    // The rendered fallback can be exercised and captured in headless Chromium.
    await page.addInitScript(() =>
      Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { value: undefined }),
    );
    await open(page, '?rodina=evening');
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    await expect(sheet.getByLabel(/Název/)).toBeInViewport({ ratio: 1 });
    expect(await sheet.locator('.hb-sheet-body').evaluate((el) => el.scrollTop)).toBe(0);
    await sheet.getByRole('radio', { name: 'Jednou' }).click();
    await sheet.getByLabel(/Název/).fill('Připravit kartičky');
    const icon = sheet.getByRole('button', { name: 'Vybrat datum' });
    const bounds = await icon.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    await icon.click();
    const calendar = sheet.getByRole('group', { name: 'Vybrat datum' });
    await calendar.scrollIntoViewIfNeeded();
    await expect(
      calendar.getByRole('button', { name: '17. 11. 2026', exact: true }),
    ).toBeDisabled();
    const today = calendar.getByRole('button', { name: '18. 11. 2026', exact: true });
    await expect(today).toHaveAttribute('aria-current', 'date');
    const cell = await today.boundingBox();
    expect(cell?.width).toBeGreaterThanOrEqual(44);
    expect(cell?.height).toBeGreaterThanOrEqual(44);
    const dateWidth = (await sheet.getByTestId('family-first-date').boundingBox())?.width;
    expect((await calendar.boundingBox())?.width).toBe(dateWidth);
    await evidence(page, 'kalendar');
    await today.click();
    await expect(sheet.getByTestId('family-first-date')).toHaveValue(/^Dnes \(18\.\s+11\.\)$/u);
    await expect(sheet.getByTestId('family-due-time')).toHaveValue('20:00');
    await expect(sheet.getByText('Dnes už je po 18:00, čas jsem posunul na 20:00.')).toBeVisible();
    await sheet
      .getByText('Dnes už je po 18:00, čas jsem posunul na 20:00.')
      .scrollIntoViewIfNeeded();
    await evidence(page, 'automaticky-cas');
    const timeButton = sheet.getByRole('button', { name: 'Vybrat čas' });
    const timeBounds = await timeButton.boundingBox();
    expect(timeBounds?.width).toBeGreaterThanOrEqual(44);
    expect(timeBounds?.height).toBeGreaterThanOrEqual(44);
    await timeButton.click();
    const times = sheet.getByRole('group', { name: 'Vybrat čas' });
    await times.scrollIntoViewIfNeeded();
    await expect(times.getByRole('button', { name: /18:45 Nejbližší čas/u })).toBeInViewport();
    await evidence(page, 'vyber-casu');
    await timeButton.click();
    await sheet.getByTestId('family-add-chore-save').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('hb-toast')).toContainText('dnes do 20:00');
  });

  test('rodič přeřadí zítřejší opakovaný úkol z Týdne osoby', async ({ page }) => {
    await open(page, '?rodina=evening');
    await page.getByTestId('family-person-tile').filter({ hasText: 'Ema' }).click();
    await page.getByRole('tab', { name: 'Týden' }).click();
    await page.getByRole('button', { name: 'Další akce: Vyskládat myčku' }).click();
    await page.getByRole('button', { name: 'Přeřadit…' }).click();
    const sheet = page.getByTestId('family-swap-sheet');
    const day = sheet.getByRole('radio', { name: /čt.*19.*11/u });
    await expect(day).toBeChecked();
    await expect(sheet.getByTestId('family-swap-chore-meta')).toHaveText('Ema · 3 body');
    await expect(sheet.getByTestId('family-swap-submit')).toHaveText('Přeřadit na Kubu');
    await expect(sheet.getByTestId('family-swap-recipient')).toContainText('Kuba');
    await evidence(page, 'prirazeni');
    await sheet.getByTestId('family-swap-submit').click();
    const row = page.getByTestId('family-person-chore').filter({ hasText: 'Vyskládat myčku' });
    await expect(row).toContainText('Přeřazeno na Kubu · zítra');
    await row.scrollIntoViewIfNeeded();
    await evidence(page, 'naplanovane-prirazeni');
    await row.getByRole('button', { name: 'Další akce: Vyskládat myčku' }).click();
    const cancel = page.getByRole('button', { name: 'Zrušit přeřazení' });
    await expect(cancel).toBeVisible();
    await evidence(page, 'zruseni-prirazeni');
    await cancel.click();
    await expect(row).not.toContainText('Přeřazeno na Kubu');
  });

  test('rodič vidí přerušené přeřazení po půlnoci', async ({ page }) => {
    await open(page, '?rodina=evening&reassign=needs-repair');
    await expect(page.getByTestId('family-swap-issue')).toContainText(
      'Přeřazení se nepodařilo dokončit – úkol zůstal u Emy.',
    );
    await evidence(page, 'nedokoncene-prirazeni');
  });

  test('opakované neúspěšné přeřazení je jedno upozornění a Skrýt jej schová', async ({
    page,
  }, info) => {
    test.slow(info.project.name !== 'desktop', 'four themed screenshots');
    await open(page, '?rodina=evening&reassign=needs-repair');
    const issue = page.getByTestId('family-swap-issue');
    await expect(issue).toHaveCount(1);
    await expect(issue).toContainText('Vyskládat myčku');
    await expect(issue.getByTestId('family-swap-issue-count')).toHaveText('3 pokusy');
    const hide = issue.getByRole('button', { name: 'Skrýt upozornění: Vyskládat myčku' });
    const box = (await hide.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    if (info.project.name !== 'desktop') {
      const size = page.viewportSize()!;
      for (const demo of ['needs-repair', 'needs-repair-multi'] as const) {
        for (const theme of ['light', 'dark'] as const) {
          await open(page, `?rodina=evening&reassign=${demo}&theme=${theme}`);
          await expect(issue.first()).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          const suffix = demo === 'needs-repair-multi' ? '-2-ukoly' : '';
          await page.screenshot({
            path: join(
              'test-results',
              'family-swap-issues-r1',
              `${size.width}x${size.height}-${theme}${suffix}.png`,
            ),
            animations: 'disabled',
          });
        }
      }
      await open(page, '?rodina=evening&reassign=needs-repair');
    }
    await hide.click();
    await expect(issue).toHaveCount(0);
  });

  test('dvě různá neúspěšná přeřazení jsou dvě karty pod sebou', async ({ page }) => {
    await open(page, '?rodina=evening&reassign=needs-repair-multi');
    const issues = page.getByTestId('family-swap-issue');
    await expect(issues).toHaveCount(2);
    await expect(issues.nth(1)).toContainText('Probíhá obnova');
    const [a, b] = [(await issues.nth(0).boundingBox())!, (await issues.nth(1).boundingBox())!];
    expect(b.y).toBeGreaterThan(a.y + a.height);
    await issues.nth(1).getByRole('button', { name: 'Skrýt upozornění: Vynést koš' }).click();
    await expect(issues).toHaveCount(1);
  });

  test('po změně času večerní termín přeskočí na další kalendářní den', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-25T23:01:00+01:00'));
    await open(page);
    await page.getByTestId('family-add-chore').first().click();
    const sheet = page.getByTestId('family-add-chore-sheet');
    const date = sheet.getByTestId('family-first-date');
    await date.fill('25. 10. 2026');
    await expect(date).toHaveValue('25. 10. 2026');
    await date.blur();
    await expect(date).toHaveAttribute('data-date', '2026-10-26');
    await expect(sheet.getByText(/Termín je zítra/u)).toBeVisible();
  });

  test('dítě požádá rodiče o předání svého zítřejšího úkolu', async ({ page }) => {
    await open(page, '?rodina=evening&role=child');
    const undated = page.getByTestId('family-chore').filter({ hasText: 'Doplnit mýdlo' });
    await expect(undated).toContainText('Úkol nemá termín.');
    await expect(undated.getByRole('button', { name: /Předat/u })).toHaveCount(0);
    const row = page
      .getByTestId('family-upcoming-chore')
      .filter({ hasText: 'Vynést tříděný odpad' });
    await row.getByRole('button', { name: 'Předat: Vynést tříděný odpad' }).click();
    const sheet = page.getByTestId('family-swap-sheet');
    await expect(sheet.getByRole('radio', { name: /čt.*19.*11/u })).toBeChecked();
    await sheet.getByRole('button', { name: 'Poslat rodiči ke schválení' }).click();
    await expect(row).toContainText('Předání čeká na schválení');
    await expect(page.getByTestId('hb-toast')).toContainText('Žádost byla odeslána rodiči.');
    expect(
      await page.evaluate(
        () =>
          (
            window as Window & {
              __hbFamilyLog?: Array<{ kind: string; input?: { local_date: string } }>;
            }
          ).__hbFamilyLog?.find((event) => event.kind === 'swapRequest')?.input?.local_date,
      ),
    ).toBe('2026-11-19');
  });
});
