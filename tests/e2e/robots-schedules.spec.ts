import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Roboti – plány úklidu (dev mock: plány jen ukládá, žádný robot se nespouští).
type Call = { domain: string; service: string };
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __hbRobotCalls: Call[] }).__hbRobotCalls);

test('nový plán „každou středu vytřít“: dny, čas, předvolba, noční klid', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/homebrain-roboti?presets=demo');
  const card = page.getByTestId('robots-schedules');
  await expect(card).toContainText('Žádný plán');
  await page.getByTestId('robots-schedule-add').click();
  const editor = page.getByTestId('robots-schedule-editor');
  await page.getByTestId('robots-schedule-save').click();
  await expect(page.getByTestId('robots-schedule-error')).toContainText('název');
  await page.getByTestId('robots-schedule-name').fill('Středa vytřít');
  // Only Wednesday.
  for (const day of [0, 1, 3, 4, 5, 6])
    await page.getByTestId(`robots-schedule-day-${day}`).click();
  await page.getByTestId('robots-schedule-time').fill('23:00');
  await page.getByTestId('robots-schedule-save').click();
  await expect(page.getByTestId('robots-schedule-error')).toContainText('nočního klidu');
  await page.getByTestId('robots-schedule-time').fill('13:00');
  await editor.getByRole('button', { name: 'Důkladné vytření 2×' }).click();
  await page.getByTestId('robots-schedule-save').click();
  await expect(editor).toHaveCount(0);
  const row = card.locator('[data-testid^="robots-schedule-"][data-enabled]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Každou středu · Důkladné vytření 2×');
  await expect(row.getByTestId('robots-schedule-next')).toContainText('13:00');
  expect(await calls(page)).toHaveLength(0);
});

test('vlastní nastavení + místnost, vypnutí, smazání', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/homebrain-roboti?presets=demo&schedules=demo');
  const card = page.getByTestId('robots-schedules');
  await expect(card.getByTestId('robots-schedule-result').first()).toBeVisible();
  await expect(card).toContainText('Neproběhlo · slabá baterie');
  await page.getByTestId('robots-schedule-add').click();
  const editor = page.getByTestId('robots-schedule-editor');
  await page.getByTestId('robots-schedule-name').fill('Chodba tiše');
  await page.getByTestId('robots-schedule-preset-custom').click();
  await editor.getByRole('radio', { name: 'Vysát', exact: true }).click();
  await editor.getByRole('radio', { name: 'Tiché' }).click();
  await page.getByTestId('robots-schedule-room-2').click();
  await page.getByTestId('robots-schedule-save').click();
  await expect(editor).toHaveCount(0);
  const row = card.getByRole('listitem').filter({ hasText: 'Chodba tiše' });
  await expect(row).toContainText('Každý den · 1 místnost');
  await row.getByTestId('robots-schedule-toggle').click();
  await expect(row).toContainText('Vypnuto');
  await row.getByRole('button', { name: 'Upravit plán Chodba tiše' }).click();
  await page.getByTestId('robots-schedule-delete').click();
  await expect(row).toHaveCount(0);
  expect(await calls(page)).toHaveLength(0);
});

test('pozastavení plánů (dovolená) a noční klid', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/homebrain-roboti?presets=demo&schedules=demo');
  await page.getByTestId('robots-schedules-settings').click();
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await page.getByTestId('robots-schedules-pause-until').fill(until);
  await page.getByTestId('robots-quiet-start').fill('21:00');
  await page.getByTestId('robots-schedules-settings-save').click();
  await expect(page.getByTestId('robots-schedules-paused')).toBeVisible();
  await expect(page.getByTestId('robots-schedules')).toContainText('Noční klid 21:00–07:00');
  await page.getByTestId('robots-schedules-settings').click();
  await page.getByTestId('robots-schedules-resume').click();
  await expect(page.getByTestId('robots-schedules-paused')).toHaveCount(0);
  expect(await page.locator('html').evaluate((root) => root.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
});

// Štítek posledního běhu na úzkém displeji nesmí vytlačit přepínač z karty (#277): každý důvod
// zrušeného vytírání z backendu (`two_phase.REASONS`) na 360, 800 i 1280 px.
const MOP_REASONS = [
  .../^REASONS: Final = \(([^)]*)\)/m
    .exec(readFileSync('custom_components/homebrain/robots/two_phase.py', 'utf8'))![1]!
    .matchAll(/"(\w+)"/g),
].map((m) => m[1]!);

test('štítek plánu se zalomí, přepínač zůstane celý v kartě', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-s21', 'Viewports are set by the test.');
  test.setTimeout(240_000);
  expect(MOP_REASONS).toContain('completion_unknown');
  let wrapped = 0;
  for (const reason of MOP_REASONS) {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/homebrain-roboti?presets=demo&schedules=demo&nevytreno=${reason}`);
    const card = page.getByTestId('robots-schedules');
    await expect(card.getByText('Nevytřeno', { exact: false })).toBeVisible();
    for (const width of [360, 800, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const geometry = await card.evaluate((root) => {
        const box = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll<HTMLElement>('.rb-sched-item'), (item) => {
          const toggle = item.querySelector('[data-testid="robots-schedule-toggle"]')!;
          const pill = item.querySelector<HTMLElement>('[data-testid="robots-schedule-result"]');
          const t = toggle.getBoundingClientRect();
          const p = pill?.getBoundingClientRect();
          const css = pill && getComputedStyle(pill);
          return {
            label: pill?.textContent ?? '',
            toggleInside: t.left >= box.left && t.right <= box.right + 0.5,
            toggleRight: Math.round(t.right),
            pillFits:
              !pill ||
              (pill.scrollWidth <= pill.clientWidth + 1 &&
                (p!.right <= t.left || p!.top >= t.bottom)),
            pillVisible: !pill || p!.width > 0,
            wrapped: !!p && p.height > 36,
            pillRadius: css ? parseFloat(css.borderTopLeftRadius) : 0,
            pillPadding: css
              ? Math.min(parseFloat(css.paddingLeft), parseFloat(css.paddingRight))
              : 0,
          };
        });
      });
      const where = `${reason} @ ${width}px`;
      expect(geometry.length, where).toBe(3);
      for (const row of geometry) {
        expect(row.toggleInside, `${where}: přepínač u „${row.label}“`).toBe(true);
        expect(row.pillFits, `${where}: štítek „${row.label}“ přetéká`).toBe(true);
        expect(row.pillVisible, where).toBe(true);
        // Fully round corners would cut the first and last line of a wrapped label.
        if (row.wrapped) {
          expect(row.pillRadius, `${where}: rohy štítku „${row.label}“`).toBeLessThanOrEqual(12);
          expect(row.pillPadding, `${where}: okraj štítku „${row.label}“`).toBeGreaterThanOrEqual(
            12,
          );
        }
      }
      expect(new Set(geometry.map((row) => row.toggleRight)).size, `${where}: sloupec`).toBe(1);
      wrapped += geometry.filter((row) => row.wrapped).length;
      for (const item of await card.locator('.rb-sched-item').all()) {
        const text = (await item.locator('.rb-sched-main').boundingBox())!;
        const toggle = (await item.getByTestId('robots-schedule-toggle').boundingBox())!;
        expect(toggle.y, `${where}: přepínač vedle textu`).toBeLessThan(text.y + text.height);
      }
    }
  }
  expect(wrapped, 'aspoň jeden dlouhý štítek se zalomí').toBeGreaterThan(0);
});
