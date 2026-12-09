import { expect, test, type Page } from '@playwright/test';

const screenshotDir = process.env.HB_WEATHER_HOURLY_SCREENSHOT_DIR;

async function screenshot(page: Page, name: string) {
  if (!screenshotDir) return;
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '.hb-topbar{position:static !important}' });
  await page.getByTestId('weather-hourly').screenshot({
    path: `${screenshotDir}/${name}.png`,
    animations: 'disabled',
  });
}

for (const theme of ['light', 'dark']) {
  test(`Hodinová předpověď v motivu ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const layouts: Record<string, { width: number; height: number }[]> = {
      'mobile-s21': [
        { width: 360, height: 800 },
        { width: 390, height: 844 },
      ],
      tablet: [{ width: 800, height: 1280 }],
      desktop: [
        { width: 1200, height: 900 },
        { width: 1280, height: 900 },
      ],
    };
    const viewports = layouts[testInfo.project.name];
    expect(viewports).toBeDefined();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    for (const viewport of viewports!) {
      const { width } = viewport;
      await page.setViewportSize(viewport);
      await page.goto(`/homebrain-pocasi?weather=default&theme=${theme}`);
      const card = page.getByTestId('weather-hourly');
      const viewportMask = card.locator('.wx-hour-viewport');
      const scroll = card.getByTestId('weather-hour-scroll');
      const detail = card.getByTestId('weather-hour-detail');
      const hours = scroll.getByRole('button');
      const first = hours.first();
      await expect(page.locator(`[data-theme="${theme}"]`).first()).toBeVisible();
      await expect(hours).toHaveCount(24);
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await expect(detail.locator('strong')).toHaveText('Teď');
      await expect(card.locator('.wx-hour-peak')).toHaveText(['1,6 mm', '2,4 mm']);
      await expect(card.locator('.wx-hour-curve')).toHaveAttribute('d', /C/);
      expect(await card.locator('.wx-hour-night').count()).toBeGreaterThan(0);
      expect(await card.locator('.wx-hour-probability').count()).toBeGreaterThan(0);

      const layout = await scroll.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const card = el.closest('.wx-hour-card')!;
        const cardBounds = card.getBoundingClientRect();
        const titleBounds = card.querySelector('.wx-ch')!.getBoundingClientRect();
        const nowTile = el.querySelector('.wx-hour-tile')!.getBoundingClientRect();
        const cols = Array.from(el.querySelectorAll('button')).map((e) =>
          e.getBoundingClientRect(),
        );
        const dots = Array.from(el.querySelectorAll('.wx-hour-dot')).map((e) =>
          e.getBoundingClientRect(),
        );
        const bars = Array.from(el.querySelectorAll('.wx-hour-bar')).map((e) =>
          e.getBoundingClientRect(),
        );
        const peaks = Array.from(el.querySelectorAll('.wx-hour-peak')).map((e) =>
          e.getBoundingClientRect(),
        );
        const visible = (box: DOMRect) => box.left >= bounds.left && box.right <= bounds.right;
        const precipTop = Math.min(
          ...[...bars, ...peaks].filter(visible).map((precip) => precip.top),
        );
        const visibleDots = dots.filter(visible);
        const curve = el.querySelector('.wx-hour-curve')!;
        const halfStroke = parseFloat(getComputedStyle(curve).strokeWidth) / 2;
        const curveBottom =
          Math.max(...visibleDots.map((dot) => dot.y + dot.height / 2)) + halfStroke;
        return {
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          scrollOverflow: el.scrollWidth - el.clientWidth,
          right: bounds.right,
          rightLast: cols.at(-1)!.right,
          nowInset: nowTile.left - cardBounds.left,
          alignment: Math.max(
            Math.abs(bounds.left - titleBounds.left),
            Math.abs(bounds.right - titleBounds.right),
          ),
          rightSix: cols[5]!.right,
          step: cols[0]!.width,
          snap: getComputedStyle(el).scrollSnapType,
          maxDotOffset: Math.max(
            ...dots.map((dot, i) =>
              Math.abs(dot.left + dot.width / 2 - (cols[i]!.left + cols[i]!.width / 2)),
            ),
          ),
          barBaselineSpread:
            Math.max(...bars.map((bar) => bar.bottom)) - Math.min(...bars.map((bar) => bar.bottom)),
          precipGap: precipTop - curveBottom,
          dotClearance: precipTop - Math.max(...visibleDots.map((dot) => dot.bottom)),
        };
      });
      expect(layout.pageOverflow).toBeLessThanOrEqual(0);
      expect(layout.nowInset).toBeGreaterThanOrEqual(12);
      expect(layout.alignment).toBeLessThan(1);
      expect(layout.maxDotOffset).toBeLessThan(1);
      expect(layout.barBaselineSpread).toBeLessThan(1);
      if (width === 390 || width === 1280) {
        expect(layout.dotClearance).toBeGreaterThan(0);
        expect(layout.precipGap).toBeLessThanOrEqual(12);
      }
      const tiny = await card.evaluate((el) =>
        Array.from(el.querySelectorAll('span, button, strong, b, h2'))
          .filter(
            (node) =>
              node.getClientRects().length && parseFloat(getComputedStyle(node).fontSize) < 11,
          )
          .map((node) => node.textContent),
      );
      expect(tiny).toEqual([]);

      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('.wx-hour-peak').first()).toBeInViewport({ ratio: 1 });
      if (width <= 390) {
        expect(layout.snap).toBe('x mandatory');
        await expect(viewportMask).toHaveCSS('mask-image', /linear-gradient/);
        const nextHourVisible = (layout.right - layout.rightSix) / layout.step;
        expect(nextHourVisible).toBeGreaterThanOrEqual(0.3);
        expect(nextHourVisible).toBeLessThanOrEqual(0.45);
        await expect(hours.nth(6).locator('.wx-hour-time')).toBeHidden();
        await expect(hours.nth(5).locator('.wx-hour-time')).toBeVisible();
        if (width === 390) await screenshot(page, `mobil-start-${theme}`);
        const referenceDot = card.locator('.wx-hour-dot').nth(6);
        const initialY = await referenceDot.evaluate((el) => el.getBoundingClientRect().y);
        await scroll.evaluate((el, step) => el.scrollTo({ left: 3.2 * step }), layout.step);
        await expect
          .poll(() => scroll.evaluate((el) => el.scrollLeft))
          .toBeCloseTo(3 * layout.step, 0);
        expect(await referenceDot.evaluate((el) => el.getBoundingClientRect().y)).toBeCloseTo(
          initialY,
          0,
        );
        await card.getByRole('button', { name: 'Zpět na Teď' }).click();
        await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBe(0);
      } else if (width >= 1200) {
        expect(layout.scrollOverflow).toBe(0);
        await expect(viewportMask).toHaveCSS('mask-image', 'none');
        expect(layout.rightLast).toBeLessThanOrEqual(layout.right + 1);
        expect(layout.step).toBeGreaterThanOrEqual(44);
        await expect(card.locator('.wx-hour-peak').last()).toBeInViewport({ ratio: 1 });
        await expect(card.getByRole('button', { name: 'Pozdější hodiny' })).toHaveCount(0);
      } else {
        const next = card.getByRole('button', { name: 'Pozdější hodiny' });
        await expect(next).toBeEnabled();
        await next.click();
        await expect(viewportMask).toHaveAttribute('data-start', 'false');
        await card.getByRole('button', { name: 'Zpět na Teď' }).click();
      }
      await hours.nth(3).click();
      await expect(hours.nth(3)).toHaveAttribute('aria-pressed', 'true');
      await expect(detail.locator('strong')).toHaveText('13 h');
      await expect(first.locator('.wx-hour-tile')).toHaveCSS('box-shadow', 'none');
      await expect(first.locator('.wx-hour-time')).toHaveCSS('text-decoration-line', 'underline');
      const guide = card.locator('.wx-hour-guide');
      await expect(guide).toHaveCount(1);
      const guideX = await guide.evaluate((el) => el.getBoundingClientRect().x);
      const picked = (await hours.nth(3).boundingBox())!;
      expect(Math.abs(guideX - (picked.x + picked.width / 2))).toBeLessThan(1);
      if (width === 390) await screenshot(page, `mobil-vyber-${theme}`);
      if (width === 1280) await screenshot(page, `desktop-${theme}`);
      await hours.nth(3).press('ArrowRight');
      await expect(hours.nth(4)).toBeFocused();
      await expect(detail.locator('strong')).toHaveText('14 h');
      await hours.nth(4).press('End');
      await expect(hours.last()).toBeFocused();
      await expect(viewportMask).toHaveAttribute('data-end', 'true');

      const day = page
        .getByTestId('weather-10d')
        .getByRole('button', { name: /Dnes .* po hodinách/ });
      await day.click();
      await expect(day).toHaveAttribute('aria-pressed', 'true');
      await expect(hours).toHaveCount(14);
      await expect(detail.locator('strong')).toHaveText('Teď');
      await card.getByRole('button', { name: 'Zpět na Teď' }).click();
      await expect(hours).toHaveCount(24);
      await expect(day).toHaveAttribute('aria-pressed', 'false');

      if (width === 390) {
        const rainFill = await card
          .locator('.wx-hour-bar')
          .first()
          .evaluate((el) => getComputedStyle(el).fill);
        await page.goto(`/homebrain-pocasi?weather=frost&theme=${theme}`);
        await expect(card.locator('.wx-hour-peak')).toHaveText('0,5 mm');
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator('.wx-hour-peak')).toBeInViewport({ ratio: 1 });
        await expect(card.locator('.wx-hour-zero-label')).toHaveText('0 °C');
        const tomorrow = page
          .getByTestId('weather-10d')
          .getByRole('button', { name: /Ne .* po hodinách/ });
        await tomorrow.click();
        await expect(tomorrow).toHaveAttribute('aria-pressed', 'true');
        await expect(hours).toHaveCount(24);
        const snow = card.getByRole('button', { name: /^zítra 15 h, Sněžení,/ });
        await snow.click();
        await expect(snow.locator('.wx-ic-snow')).toBeVisible();
        const snowFill = await card
          .locator('.wx-hour-bar--snow')
          .evaluate((el) => getComputedStyle(el).fill);
        expect(snowFill).not.toBe(rainFill);
        await expect(detail.locator('strong')).toHaveText('zítra 15 h');
        await expect(detail).toContainText('Sníh 0,5 mm');
        await expect(detail).toContainText(/−\d,\d °C/);
        await expect(card.locator('.wx-hour-zero-label')).toBeInViewport();
        await expect(card.locator('.wx-hour-peak')).toBeInViewport({ ratio: 1 });
        await screenshot(page, `mraz-${theme}`);
      }
    }
    expect(errors).toEqual([]);
  });
}
