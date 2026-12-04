import { expect, test, type Page } from '@playwright/test';

/**
 * E2e tests for the Internetová brána (internet gateway) card in the Network module.
 * Four mock scenarios: gw-ok, gw-internet-down, gw-warn, gw-off.
 * Screenshots: test-results/network-gateway-r6/<state>-<theme>-<w>x<h>.png
 */

const SCREENSHOT_DIR = 'test-results/network-gateway-r6';

function screenshotPath(state: string, theme: string, w: number, h: number): string {
  return `${SCREENSHOT_DIR}/${state}-${theme}-${w}x${h}.png`;
}

async function gotoGw(page: Page, state: string, theme = 'dark') {
  // 06:53 in Prague gives the synthetic 40-minute outage a fixed 06:13 start.
  await page.clock.setFixedTime(new Date('2026-06-30T04:53:00Z'));
  const themeParam = theme === 'light' ? '&theme=light' : '';
  await page.goto(`/homebrain-sit?network=${state}${themeParam}&sit=ok`);
}

const VIEWPORTS = [
  { w: 360, h: 800, label: '360x800' },
  { w: 1440, h: 900, label: '1440x900' },
] as const;

const GW_STATES = ['gw-ok', 'gw-internet-down', 'gw-warn', 'gw-off'] as const;
const THEMES = ['dark', 'light'] as const;

// --- Functional tests per scenario ---

test.describe('Gateway card – gw-ok', () => {
  test('shows gateway card with ok status and stats', async ({ page }) => {
    await gotoGw(page, 'gw-ok');
    const card = page.getByTestId('gateway-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toHaveAttribute('data-gw-status', 'ok');
    // Status pill
    await expect(page.getByTestId('gateway-status-pill')).toContainText('pořádku');
    // Router row says Dostupný
    await expect(card.getByText('Router (Router-TEST)')).toBeVisible();
    await expect(page.getByTestId('gateway-reachable')).toContainText('Dostupný');
    // Internet row says Funguje
    await expect(page.getByTestId('gateway-internet-reachable')).toContainText('Funguje');
    // WAN shows Mbit/s
    const wan = page.getByTestId('gateway-wan');
    await expect(wan.getByText('↓ 38 Mbit/s (38 % tarifu)')).toBeVisible();
    await expect(wan.getByText('↑ 6 Mbit/s (30 % tarifu)')).toBeVisible();
    await expect(page.getByTestId('gateway-speedtest')).toContainText('Test rychlosti linky');
    await expect(
      page.getByText('Vše v pořádku: router, internet,', { exact: false }),
    ).toBeVisible();
    // Monthly stats
    await expect(page.getByTestId('gateway-month')).toContainText('Tento měsíc');
    await expect(page.getByTestId('gateway-month')).toContainText('GB');
    // Router facts
    await expect(page.getByTestId('gateway-facts')).toContainText('Doba běhu');
    await expect(page.getByTestId('gateway-facts-title')).toHaveText('Router');
    await expect(page.getByTestId('gateway-router-only-slow')).toHaveCount(0);
    // Public IP shown (admin)
    await expect(page.getByTestId('gateway-public-ip')).toContainText('203.0.113');
    // Network hero still present
    await expect(page.getByTestId('network-hero')).toBeVisible();
  });

  for (const theme of THEMES) {
    test(`all charts fit at 360 px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await gotoGw(page, 'gw-ok', theme);
      const card = page.getByTestId('gateway-card');
      const charts = card.locator('.gw-trend');
      await expect(charts).toHaveCount(4, { timeout: 20_000 });
      await expect(card.getByTestId('gateway-chart-legend')).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      for (const chart of await charts.all()) {
        const image = chart.getByRole('img');
        await expect(image.getByText('před 24 h')).toBeVisible();
        await expect(image.getByText('před 12 h')).toBeVisible();
        await expect(image.getByText('teď')).toBeVisible();
        await expect(image.getByText('0', { exact: true })).toBeVisible();
        await expect(image.getByText(/^(?:limit|tarif) .+ \(mimo graf\)$/)).toBeVisible();
        await expect(image.getByTestId('gateway-chart-reference')).toHaveCount(0);
        const layout = await chart.evaluate((element) => {
          const svg = element.querySelector<SVGSVGElement>('svg.gw-chart')!;
          const { left, right, top, bottom, height, width } = svg.getBoundingClientRect();
          const title = Array.from(element.querySelectorAll('.gw-trend-heading > span'), (span) =>
            span.getBoundingClientRect(),
          );
          const text = Array.from(svg.querySelectorAll('text'), (label) =>
            label.getBoundingClientRect(),
          );
          const labelRect = (match: (text: string) => boolean) =>
            Array.from(svg.querySelectorAll('text'))
              .find((label) => match(label.textContent ?? ''))!
              .getBoundingClientRect();
          const zero = labelRect((value) => value === '0');
          const oldest = labelRect((value) => value.startsWith('před'));
          const hint = labelRect((value) => value.endsWith('(mimo graf)'));
          const [topGrid, midGrid] = Array.from(
            svg.querySelectorAll('.gw-chart-grid'),
            (line) => line.getBoundingClientRect().top,
          );
          return {
            zeroClearOfTime: zero.right <= oldest.left || zero.bottom <= oldest.top,
            hintBetweenGrids: hint.top > topGrid! + 1 && hint.bottom < midGrid! - 1,
            height,
            fillsWidth: width === element.getBoundingClientRect().width,
            titleFits: title[0]!.right < title[1]!.left && title[1]!.right <= right,
            labelsFit: text.every(
              (label) =>
                label.left >= left - 0.5 &&
                label.right <= right + 0.5 &&
                label.top >= top - 0.5 &&
                label.bottom <= bottom + 0.5,
            ),
          };
        });
        expect(layout).toEqual({
          zeroClearOfTime: true,
          hintBetweenGrids: true,
          height: 92,
          fillsWidth: true,
          titleFits: true,
          labelsFit: true,
        });
      }
    });
  }
});

test.describe('Gateway card – gw-internet-down', () => {
  test('shows internet nefunguje, ongoing outage with duration', async ({ page }) => {
    await gotoGw(page, 'gw-internet-down');
    await expect(page.getByTestId('gateway-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('gateway-card')).toHaveAttribute('data-gw-status', 'crit');
    await expect(page.getByTestId('gateway-reachable')).toContainText('Dostupný');
    await expect(page.getByTestId('gateway-internet-reachable')).toContainText('Nefunguje');
    // Ongoing outage shown with clock time and duration in parens
    await expect(page.getByTestId('gateway-ongoing-outage')).toBeVisible();
    await expect(page.getByTestId('gateway-ongoing-outage')).toContainText('výpadek od');
    await expect(page.getByTestId('gateway-ongoing-outage')).toHaveText(
      'Probíhá výpadek od 06:13 (40 min)',
    );
    await expect(
      page.getByTestId('gateway-outages').locator(':scope > :first-child'),
    ).toHaveAttribute('data-testid', 'gateway-ongoing-outage');
    // Network hero shows the problem
    await expect(page.getByTestId('network-headline')).toHaveText('Výpadek internetu od 06:13');
    await expect(page.getByTestId('network-hero')).toContainText(
      'Router běží, porucha je za ním – modem/ONT nebo poskytovatel.',
    );
    await expect(page.getByTestId('network-problem').getByRole('heading', { level: 4 })).toHaveText(
      'Výpadek internetu od 06:13',
    );
    await expect(page.getByTestId('gateway-wan')).toHaveText('bez spojení');
    await expect(page.getByText('Ostatní v pořádku: router,', { exact: false })).toBeVisible();
    await expect(page.locator('.net-ok-strip')).not.toContainText('internet');
    // No Czech-only colour: status text visible (not just colour)
    await expect(page.getByTestId('gateway-status-pill')).toContainText('Problém');
    const card = page.getByTestId('gateway-card');
    await expect(card.getByTestId('gateway-chart-legend')).toHaveText('výpadek');
    await expect(card.getByTestId('gateway-chart-outage')).toHaveCount(3);
    for (const id of ['internet-latency', 'wan-down', 'wan-up']) {
      const chart = card.getByTestId(`gateway-chart-${id}`);
      const band = chart.getByTestId('gateway-chart-outage');
      await expect(band).toHaveCount(1);
      await expect(chart.getByText('06:13')).toBeVisible();
      const start = parseFloat((await band.getAttribute('x'))!);
      const width = parseFloat((await band.getAttribute('width'))!);
      expect(start + width).toBeCloseTo(98, 4);
      const end = parseFloat((await chart.getByTestId('gateway-chart-end').getAttribute('cx'))!);
      expect(end).toBeLessThan(start);
    }
    // Gateway card comes after the hero
    const heroBox = await page.getByTestId('network-hero').boundingBox();
    const cardBox = await page.getByTestId('gateway-card').boundingBox();
    expect(heroBox).toBeTruthy();
    expect(cardBox).toBeTruthy();
    expect(cardBox!.y).toBeGreaterThan(heroBox!.y);
  });
});

test.describe('Gateway card – gw-warn', () => {
  test('shows warning status and outage stats', async ({ page }) => {
    await gotoGw(page, 'gw-warn');
    await expect(page.getByTestId('gateway-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('gateway-card')).toHaveAttribute('data-gw-status', 'warn');
    await expect(page.getByTestId('gateway-status-pill')).toContainText('Upozornění');
    // 2 outages today
    await expect(page.getByTestId('gateway-outages')).toContainText('2');
    // Availability 99.6 %
    await expect(page.getByTestId('gateway-availability')).toContainText('99,6');
    // Warning problem is shown once, in the page hero (card suppresses its own note)
    await expect(page.getByTestId('gateway-problem-note')).toHaveCount(0);
    await expect(page.getByTestId('gateway-reachable')).toContainText(
      'Pomalá odezva · 140 ms (limit 50 ms)',
    );
    await expect(page.getByTestId('gateway-router-only-slow')).toHaveText(
      'Provoz do internetu přes router běží normálně (18 ms) – pomalu odpovídá jen samotný router.',
    );
    await expect(page.getByTestId('network-problem').getByRole('heading', { level: 4 })).toHaveText(
      'Odezva routeru 140 ms, limit 50 ms',
    );
    await expect(page.getByTestId('gateway-status-pill').locator('.hb-dot')).toHaveCSS(
      'background-color',
      await page
        .getByTestId('network-hero')
        .locator('.hb-dot')
        .evaluate((dot) => getComputedStyle(dot).backgroundColor),
    );
    const router = page.getByTestId('gateway-chart-latency');
    await expect(router.getByText('limit 50 ms')).toBeVisible();
    await expect(router.locator('polyline.gw-chart-warn')).toHaveCount(1);
    await expect(router.getByTestId('gateway-chart-segment')).not.toHaveClass(/gw-chart-warn/);
    const reference = parseFloat(
      (await router.getByTestId('gateway-chart-reference').getAttribute('y1'))!,
    );
    const endpoint = parseFloat(
      (await router.getByTestId('gateway-chart-end').getAttribute('cy'))!,
    );
    expect(endpoint).toBeLessThan(reference);
    await expect(page.getByTestId('gateway-chart-outage')).toHaveCount(6);
    await expect(page.getByText('Ostatní v pořádku: internet,', { exact: false })).toBeVisible();
  });
});

test.describe('Gateway card – gw-off', () => {
  test('gateway card is NOT shown when configured=false', async ({ page }) => {
    await gotoGw(page, 'gw-off');
    // Network hero loads
    await expect(page.getByTestId('network-hero')).toBeVisible({ timeout: 20_000 });
    // No gateway card
    await expect(page.getByTestId('gateway-card')).toHaveCount(0);
  });
});

// --- Screenshots: all 4 states × 2 themes × 2 viewports ---
for (const state of GW_STATES) {
  for (const theme of THEMES) {
    for (const { w, h } of VIEWPORTS) {
      test(`screenshot: ${state} ${theme} ${w}x${h}`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'screenshots: desktop project only');
        await page.setViewportSize({ width: w, height: h });
        await gotoGw(page, state, theme);
        // Wait for gateway card or hero (gw-off has no card)
        if (state === 'gw-off') {
          await expect(page.getByTestId('network-hero')).toBeVisible({ timeout: 20_000 });
        } else {
          const charts = page.getByTestId('gateway-card').locator('.gw-chart');
          await expect(charts).toHaveCount(4, { timeout: 20_000 });
          for (const chart of await charts.all()) {
            const box = await chart.boundingBox();
            expect(box?.height).toBeGreaterThanOrEqual(64);
          }
        }
        await page.screenshot({ path: screenshotPath(state, theme, w, h), fullPage: true });
      });
    }
  }
}
