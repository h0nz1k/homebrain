import { expect, test, type Page } from '@playwright/test';
import path from 'path';
import fs from 'fs';

/**
 * E2e tests for the Internetová brána (internet gateway) card in the Network module.
 * Four mock scenarios: gw-ok, gw-internet-down, gw-warn, gw-off.
 * Screenshots: test-results/network-gateway/<state>-<theme>-<w>x<h>.png
 */

const SCREENSHOT_DIR = path.join(__dirname, '../../test-results/network-gateway');

function screenshotPath(state: string, theme: string, w: number, h: number): string {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return path.join(SCREENSHOT_DIR, `${state}-${theme}-${w}x${h}.png`);
}

async function gotoGw(page: Page, state: string, theme = 'dark') {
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
    // Router row says Dostupná
    await expect(page.getByTestId('gateway-reachable')).toContainText('Dostupná');
    // Internet row says Funguje
    await expect(page.getByTestId('gateway-internet-reachable')).toContainText('Funguje');
    // WAN shows Mbit/s
    await expect(page.getByTestId('gateway-wan')).toContainText('Mbit/s');
    // Monthly stats
    await expect(page.getByTestId('gateway-month')).toContainText('staženo');
    // Router facts
    await expect(page.getByTestId('gateway-facts')).toContainText('Doba běhu');
    // Public IP shown (admin)
    await expect(page.getByTestId('gateway-public-ip')).toContainText('203.0.113');
    // Network hero still present
    await expect(page.getByTestId('network-hero')).toBeVisible();
  });

  test('no sideways scroll at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await gotoGw(page, 'gw-ok');
    await expect(page.getByTestId('gateway-card')).toBeVisible({ timeout: 20_000 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('Gateway card – gw-internet-down', () => {
  test('shows internet nefunguje, ongoing outage', async ({ page }) => {
    await gotoGw(page, 'gw-internet-down');
    await expect(page.getByTestId('gateway-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('gateway-card')).toHaveAttribute('data-gw-status', 'crit');
    await expect(page.getByTestId('gateway-reachable')).toContainText('Dostupná');
    await expect(page.getByTestId('gateway-internet-reachable')).toContainText('Nefunguje');
    // Ongoing outage shown
    await expect(page.getByTestId('gateway-ongoing-outage')).toBeVisible();
    await expect(page.getByTestId('gateway-ongoing-outage')).toContainText('výpadek od');
    // Network hero shows the problem
    await expect(page.getByTestId('network-headline')).toContainText('Internet');
    // No Czech-only colour: status text visible (not just colour)
    await expect(page.getByTestId('gateway-status-pill')).toContainText('Problém');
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
    // Availability 98.9 %
    await expect(page.getByTestId('gateway-availability')).toContainText('98');
    // Warning problem note shown
    await expect(page.getByTestId('gateway-problem-note').first()).toContainText('Odezva');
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
      test(`screenshot: ${state} ${theme} ${w}x${h}`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await gotoGw(page, state, theme);
        // Wait for gateway card or hero (gw-off has no card)
        if (state === 'gw-off') {
          await expect(page.getByTestId('network-hero')).toBeVisible({ timeout: 20_000 });
        } else {
          await expect(page.getByTestId('gateway-card')).toBeVisible({ timeout: 20_000 });
        }
        // Let trends load
        await page.waitForTimeout(500);
        const imgPath = screenshotPath(state, theme, w, h);
        await page.screenshot({ path: imgPath, fullPage: true });
        // Verify the screenshot was saved
        expect(fs.existsSync(imgPath)).toBe(true);
      });
    }
  }
}
