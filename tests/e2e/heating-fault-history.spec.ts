import { expect, test, type Page } from '@playwright/test';

// Topení – Historie poruch (dev mock, synthetic data): the regulation's own fault log and
// emergency counters on the "Poruchy a upozornění" tab; hidden for maps without the sections.

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('Topení – Historie poruch', () => {
  test('záznamy od nejnovějšího, čítače: nenulové výrazně, nulové sbalené', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/homebrain-topeni/poruchy?topeni=idle');
    const card = page.getByTestId('heating-fault-history');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator('h3')).toHaveText('Historie poruch');
    const rows = card.getByTestId('heating-fault-record');
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toHaveText(/^\d{1,2}\. \d{1,2}\. \d{4} 3:46 – Porucha napájení$/);
    await expect(rows.last()).toContainText('Porucha č. 17');
    const quiet = card.getByTestId('heating-fault-counters-quiet');
    await expect(quiet.locator('summary')).toHaveText('Bez výskytu: 2');
    await expect(quiet.getByTestId('heating-fault-counter').first()).toBeHidden();
    await quiet.locator('summary').click();
    await expect(quiet.getByTestId('heating-fault-counter')).toHaveCount(2);
    await expect(quiet.getByTestId('heating-fault-counter').first()).toBeVisible();
    await expect(card.locator('[data-key="max_discharge"]')).toContainText('2×');
    await noSidewaysScroll(page);
    expect(errors).toEqual([]);
  });

  test('bez záznamů: prázdný stav', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/homebrain-topeni/poruchy?topeni=idle&historie=prazdna');
    await expect(page.getByTestId('heating-fault-history-empty')).toHaveText(
      'Žádné zaznamenané poruchy',
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('heating-fault-record')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('stará mapa bez sekcí: karta se nezobrazí', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/homebrain-topeni/poruchy?topeni=idle&historie=stara');
    await expect(page.getByTestId('heating-faults-ok')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Co hlídáme')).toBeVisible();
    await expect(page.getByTestId('heating-fault-history')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('jedna porucha, jeden čas: Upozornění i karta poruchy ukazují stejný začátek', async ({
    page,
  }) => {
    const errors = watchConsole(page);
    await page.goto('/homebrain-topeni/poruchy?topeni=fault-warning');
    const faultSince = page.getByTestId('heating-fault-since');
    await expect(faultSince).toHaveText(/^od \d{1,2}\. \d{1,2}\. \d{4} [1-9]?\d:\d{2}$/, {
      timeout: 20_000,
    });
    const shown = await faultSince.textContent();
    await expect(page.getByTestId('heating-alert-since')).toHaveText(shown ?? '');
    await expect(page.getByTestId('heating-alerts-list')).toContainText(
      `Nízký tlak sání ${shown}.`,
    );
    expect(errors).toEqual([]);
  });

  test('telefon 390: aktivní záložka je v pruhu vidět (z URL i po klepnutí), stránka neskočí', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'own 390×844 viewport, run once');
    const errors = watchConsole(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const tabs = page.getByRole('radiogroup', { name: 'Sekce' });
    const faults = tabs.getByRole('radio', { name: 'Poruchy a upozornění' });
    // Fully inside the bar and left of its right-edge fade (unless the bar is scrolled to the end).
    const inView = () =>
      faults.evaluate((btn) => {
        const bar = btn.parentElement!;
        const b = btn.getBoundingClientRect();
        const c = bar.getBoundingClientRect();
        const fade = 'atEnd' in bar.dataset ? 0 : c.width * 0.15;
        return {
          overflows: bar.scrollWidth > bar.clientWidth,
          visible: b.left >= c.left - 0.5 && b.right <= c.right - fade + 0.5,
          pageY: window.scrollY,
        };
      });

    await page.goto('/homebrain-topeni/poruchy?topeni=fault-warning');
    await expect(faults).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
    await expect.poll(inView).toEqual({ overflows: true, visible: true, pageY: 0 });

    await page.goto('/homebrain-topeni?topeni=fault-warning');
    await expect(tabs.getByRole('radio', { name: 'Teď' })).toHaveAttribute('aria-checked', 'true', {
      timeout: 20_000,
    });
    expect((await inView()).visible).toBe(false); // off-screen before activation
    // DOM click: Playwright's own click would scroll the button into view first.
    await faults.evaluate((btn) => (btn as HTMLButtonElement).click());
    await expect(faults).toHaveAttribute('aria-checked', 'true');
    await expect.poll(inView).toEqual({ overflows: true, visible: true, pageY: 0 });
    await page.screenshot({ path: 'test-results/heating-fault-history/tabs-390.png' });
    expect(errors).toEqual([]);
  });

  // Screenshots for the PR (synthetic mock data only), desktop project only.
  for (const [theme, width, height] of [
    ['light', 390, 844],
    ['dark', 390, 844],
    ['light', 1280, 800],
    ['dark', 1280, 800],
  ] as const) {
    test(`snímky historie poruch ${theme} ${width}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'screenshots once');
      const errors = watchConsole(page);
      await page.setViewportSize({ width, height });
      const dir = 'test-results/heating-fault-history';
      for (const [variant, query] of [
        ['records', ''],
        ['empty', '&historie=prazdna'],
      ] as const) {
        await page.goto(`/homebrain-topeni/poruchy?topeni=fault-warning${query}&theme=${theme}`);
        const card = page.getByTestId('heating-fault-history');
        await expect(card).toBeVisible({ timeout: 20_000 });
        await page.evaluate(() => document.fonts.ready);
        if (variant === 'records') {
          await card.locator('summary').click();
          await page.screenshot({ path: `${dir}/tab-${theme}-${width}.png`, fullPage: true });
        }
        await card.screenshot({ path: `${dir}/card-${variant}-${theme}-${width}.png` });
        await noSidewaysScroll(page);
      }
      expect(errors).toEqual([]);
    });
  }
});
