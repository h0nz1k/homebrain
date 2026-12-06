import { expect, test, type Page } from '@playwright/test';

/**
 * E2e tests for the Internetová brána (internet gateway) card in the Network module.
 * Four mock scenarios: gw-ok, gw-internet-down, gw-warn, gw-off.
 * Screenshots: test-results/network-gateway-r7/<state>-<theme>-<w>x<h>.png
 */

const SCREENSHOT_DIR = 'test-results/network-gateway-r7';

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
    // Router row: plain „Router“ label, hostname apart and muted
    await expect(card.locator('.gw-row-label').first()).toHaveText('RouterRouter-TEST');
    await expect(card.getByTestId('gateway-router-host')).toHaveText('Router-TEST');
    await expect(card.getByText('Router (Router-TEST)')).toHaveCount(0);
    await expect(card.locator('.gw-row-label').nth(2)).toHaveText('Provoz teď');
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
    // Monthly stats: same row structure and size as the speed test
    const month = page.getByTestId('gateway-month');
    await expect(month.locator('.gw-stat-label')).toHaveText('Přeneseno tento měsíc');
    await expect(month.locator('.gw-speedtest-items')).toHaveText('↓ 185,0 GB·↑ 42,0 GB');
    const sizes = await page.evaluate(() =>
      ['gateway-month', 'gateway-speedtest'].map((id) => {
        const row = document.querySelector(`[data-testid="${id}"]`)!;
        const value = getComputedStyle(row.querySelector('.gw-speedtest-items > span')!);
        return [getComputedStyle(row).fontSize, value.fontWeight];
      }),
    );
    expect(sizes[0]).toEqual(sizes[1]);
    expect(sizes[0]![1]).toBe('400');
    // Availability: short label, „Bez výpadků“ without outages
    await expect(page.getByTestId('gateway-outages').locator('.gw-stat-label')).toHaveText(
      'Dostupnost za 7 dní',
    );
    await expect(page.getByTestId('gateway-outages').locator('.gw-outage-counts')).toHaveText(
      'Bez výpadků',
    );
    // Router facts
    await expect(page.getByTestId('gateway-facts')).toContainText('Průměrná zátěž0,42 · nízká');
    await expect(page.getByTestId('gateway-facts')).toContainText('Doba běhu');
    await expect(page.getByTestId('gateway-facts-title')).toHaveText('Router');
    await expect(page.getByTestId('gateway-router-only-slow')).toHaveCount(0);
    // Public IP shown (admin)
    await expect(page.getByTestId('gateway-public-ip')).toContainText('203.0.113');
    // Network hero still present
    await expect(page.getByTestId('network-hero')).toBeVisible();
  });

  for (const theme of THEMES) {
    for (const width of [360, 1440]) {
      test(`all charts fit at ${width} px in ${theme} mode`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await gotoGw(page, 'gw-ok', theme);
        const card = page.getByTestId('gateway-card');
        const charts = card.locator('.gw-trend');
        await expect(charts).toHaveCount(4, { timeout: 20_000 });
        if (width === 360) {
          // All OK: the phone fold starts closed; open it to check the charts.
          const fold = card.getByTestId('gateway-charts-fold');
          await expect(fold).not.toHaveAttribute('open');
          await expect(charts.first()).toBeHidden();
          await fold.getByText('Grafy za 24 h').click();
          await expect(fold).toHaveAttribute('open');
        }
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
          await expect(chart.getByText(/^(?:limit|tarif) .+ \(mimo graf\)$/)).toBeVisible();
          await expect(image.getByText(/mimo graf/)).toHaveCount(0);
          await expect(image.getByTestId('gateway-chart-reference')).toHaveCount(0);
          const layout = await chart.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const svg = element.querySelector<SVGSVGElement>('svg.gw-chart')!;
            const { left, right, top, bottom, height, width } = svg.getBoundingClientRect();
            const plotLeft = left + 0.02 * width;
            const titleGroup = element.querySelector('.gw-trend-title')!.getBoundingClientRect();
            const peak = element.querySelector('.gw-trend-peak')!.getBoundingClientRect();
            const note = element.querySelector('.gw-trend-note')!.getBoundingClientRect();
            const text = Array.from(svg.querySelectorAll('text'), (label) =>
              label.getBoundingClientRect(),
            );
            const labelRect = (match: (text: string) => boolean) =>
              Array.from(svg.querySelectorAll('text'))
                .find((label) => match(label.textContent ?? ''))!
                .getBoundingClientRect();
            const zero = labelRect((value) => value === '0');
            const oldest = labelRect((value) => value.startsWith('před'));
            const axis = svg.querySelector('.gw-chart-axis')!.getBoundingClientRect().top;
            return {
              zeroClearOfTime: zero.right <= oldest.left || zero.bottom <= oldest.top,
              zeroLeftOfPlot: zero.right <= plotLeft && zero.left >= box.left - 0.5,
              zeroOnBaseline: zero.top < axis && zero.bottom > axis,
              noteAbovePlot: note.bottom <= top + 0.5 && note.right <= peak.left,
              height,
              fillsWidth: right === box.right && left > box.left,
              titleFits: titleGroup.right < peak.left && peak.right <= box.right,
              labelsFit: text.every(
                (label) =>
                  label.left >= box.left - 0.5 &&
                  label.right <= right + 0.5 &&
                  label.top >= top - 0.5 &&
                  label.bottom <= bottom + 0.5,
              ),
            };
          });
          expect(layout).toEqual({
            zeroClearOfTime: true,
            zeroLeftOfPlot: true,
            zeroOnBaseline: true,
            noteAbovePlot: true,
            height: width === 360 ? 92 : 96,
            fillsWidth: true,
            titleFits: true,
            labelsFit: true,
          });
        }
      });
    }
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
    await expect(card.getByTestId('gateway-chart-outage')).toHaveCount(4);
    // Router latency shows the same band, but keeps its samples: the router still answers.
    const routerChart = card.getByTestId('gateway-chart-latency');
    const routerBand = routerChart.getByTestId('gateway-chart-outage');
    await expect(routerBand).toHaveCount(1);
    await expect(routerChart.getByText('06:13')).toBeVisible();
    expect(await routerBand.getAttribute('class')).toBe(
      await card
        .getByTestId('gateway-chart-internet-latency')
        .getByTestId('gateway-chart-outage')
        .getAttribute('class'),
    );
    const routerBandX = parseFloat((await routerBand.getAttribute('x'))!);
    expect(
      parseFloat((await routerChart.getByTestId('gateway-chart-end').getAttribute('cx'))!),
    ).toBeGreaterThan(routerBandX);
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
    await expect(page.getByTestId('gateway-reachable')).toHaveText(
      '⚠Pomalá odezva · 140 ms (limit 50 ms) · od 03:58',
    );
    // Past outages are named, not hidden behind „v pořádku“.
    await expect(page.getByTestId('network-hero')).toContainText(
      'Internet teď funguje, za 24 h 2× vypadl (nejdelší 15 min).',
    );
    await expect(page.getByTestId('network-hero')).not.toContainText('Internet je v pořádku');
    await expect(page.getByTestId('network-ok-strip')).toHaveText(
      'Ostatní v pořádku: zátěž, switche, důležitá zařízení. Internet teď funguje (2 výpadky za 24 h).',
    );
    const problem = page.getByTestId('network-problem');
    await expect(problem).toContainText('Od 03:58 (asi 3 h). Internet tím není ovlivněn (18 ms).');
    await expect(problem.locator('.net-fix p')).toHaveText(
      'Restartujte router. Pokud odezva zůstane vysoká, podívejte se v kartě Internetová brána na jeho zátěž a volnou paměť.',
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
    // Two outages on each of the four charts, router latency included.
    await expect(page.getByTestId('gateway-chart-outage')).toHaveCount(8);
    await expect(router.getByTestId('gateway-chart-outage')).toHaveCount(2);
    await expect(page.getByTestId('gateway-outages')).not.toContainText('Bez výpadků');
  });
});

// --- G13: phones fold the charts; open only when the gateway has something to show ---
test.describe('Gateway charts fold at 360 px', () => {
  for (const [state, open] of [
    ['gw-ok', false],
    ['gw-warn', true],
    ['gw-internet-down', true],
  ] as const) {
    test(`${state}: „Grafy za 24 h“ is ${open ? 'open' : 'closed'}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await gotoGw(page, state);
      const fold = page.getByTestId('gateway-charts-fold');
      await expect(fold).toBeVisible({ timeout: 20_000 });
      await expect(fold.locator('summary')).toHaveText('Grafy za 24 h');
      expect(await fold.evaluate((details) => (details as HTMLDetailsElement).open)).toBe(open);
      const chart = page.getByTestId('gateway-chart-latency');
      if (open) await expect(chart).toBeVisible();
      else await expect(chart).toBeHidden();
    });
  }

  test('desktop keeps the charts always shown', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoGw(page, 'gw-ok');
    await expect(page.getByTestId('gateway-chart-latency')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('gateway-charts-fold')).toHaveCount(0);
  });
});

// --- G10: chart micro text ≥ 11 px and ≥ 4.5:1 against the card, both themes ---
test.describe('Gateway chart text size and contrast', () => {
  for (const theme of THEMES) {
    for (const width of [360, 1440]) {
      test(`${theme} ${width} px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await gotoGw(page, 'gw-internet-down', theme);
        await expect(page.getByTestId('gateway-chart-legend')).toBeVisible({ timeout: 20_000 });
        const probe = await page.getByTestId('gateway-card').evaluate((card) => {
          const ctx = document.createElement('canvas').getContext('2d')!;
          const rgba = (css: string): [number, number, number, number] => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = '#000';
            ctx.fillStyle = css;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return [r!, g!, b!, a! / 255];
          };
          const over = (top: number[], below: number[]) =>
            [0, 1, 2].map((i) => top[i]! * top[3]! + below[i]! * (1 - top[3]!));
          // Card background: its ancestors' colours composited from the page canvas up.
          const layers: string[] = [];
          for (let el: Element | null = card; el; el = el.parentElement) {
            layers.unshift(getComputedStyle(el).backgroundColor);
          }
          let background = [255, 255, 255];
          for (const layer of layers) background = over(rgba(layer), background);
          const luminance = (rgb: number[]) => {
            const [r, g, b] = rgb.map((c) => {
              const s = c / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const contrast = (fg: number[]) => {
            const [a, b] = [luminance(fg), luminance(background)].sort((x, y) => y - x);
            return (a! + 0.05) / (b! + 0.05);
          };
          const all = (selector: string) => Array.from(card.querySelectorAll(selector));
          const groups: Record<string, Element[]> = {
            axis: all('.gw-chart-scale'),
            xLabels: all('svg.gw-chart > text:not([class])').filter(
              (t) => !t.querySelector('[data-testid="gateway-chart-legend"]'),
            ),
            outageTime: all('.gw-chart-outage-label'),
            notes: all('.gw-trend-note'),
            legend: all('[data-testid="gateway-chart-legend"]'),
          };
          return Object.fromEntries(
            Object.entries(groups).map(([name, elements]) => {
              const stats = elements.map((el) => {
                const style = getComputedStyle(el);
                const paint = el instanceof SVGElement ? style.fill : style.color;
                return {
                  size: parseFloat(style.fontSize),
                  ratio: contrast(over(rgba(paint), background)),
                };
              });
              return [
                name,
                {
                  n: stats.length,
                  minPx: Math.min(...stats.map((s) => s.size)),
                  minRatio: Math.round(Math.min(...stats.map((s) => s.ratio)) * 100) / 100,
                },
              ];
            }),
          );
        });
        console.log(`G10 ${theme} ${width}px ${JSON.stringify(probe)}`);
        await testInfo.attach('g10-probe', {
          body: JSON.stringify(probe),
          contentType: 'application/json',
        });
        for (const [name, group] of Object.entries(probe)) {
          expect(group.n, name).toBeGreaterThan(0);
          expect(group.minPx, name).toBeGreaterThanOrEqual(11);
          expect(group.minRatio, name).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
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
          // Phones fold the charts when the gateway is fine: open the fold before measuring.
          const fold = page.getByTestId('gateway-charts-fold');
          if (
            (await fold.count()) > 0 &&
            !(await fold.evaluate((d) => (d as HTMLDetailsElement).open))
          )
            await fold.locator('summary').click();
          for (const chart of await charts.all()) {
            // Charts size themselves after layout; poll instead of reading the first frame.
            await expect
              .poll(async () => (await chart.boundingBox())?.height ?? 0)
              .toBeGreaterThanOrEqual(64);
          }
        }
        await page.screenshot({ path: screenshotPath(state, theme, w, h), fullPage: true });
      });
    }
  }
}
