import { expect, test, type Locator, type Page } from '@playwright/test';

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

type Point = { x: number; y: number };

/**
 * Read rendered colours at viewport points. Computed styles cannot tell whether a layer really
 * covers another one, so the probes decode a screenshot in the page; it reads nothing but RGB.
 */
async function pixels(page: Page, points: Point[]) {
  const shot = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  return page.evaluate(
    async ({ shot, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return points.map(({ x, y }) =>
        Array.from(context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)),
      );
    },
    { shot, points },
  );
}

/**
 * Measure the right-edge fade of the strip as rendered: an opaque sheet is put under the viewport
 * mask for one screenshot and its remaining share of colour is the mask alpha. Returns alpha at
 * the given distances from the right edge.
 */
async function rightFade(
  page: Page,
  card: Locator,
  offsets: number[],
  layer: '.wx-hour-viewport' | '.wx-hour-chart' = '.wx-hour-viewport',
) {
  const viewport = card.locator('.wx-hour-viewport');
  // In the chart layer the sheet sits above the SVG, so it fades only if the plot is masked too.
  const box = await viewport.evaluate((el: HTMLElement, layer) => {
    const host = el.matches(layer) ? el : el.querySelector<HTMLElement>(layer)!;
    const sheet = document.createElement('div');
    sheet.dataset.probe = 'fade';
    sheet.style.cssText = 'position:absolute;inset:0;z-index:5;background:rgb(255 0 255)';
    if (host === el) el.style.position = 'relative';
    host.append(sheet);
    const bounds = el.getBoundingClientRect();
    const plot = host.getBoundingClientRect();
    return { right: bounds.right, y: plot.top + plot.height / 2 };
  }, layer);
  // The underlying sky varies with x. Compare two opaque sheets through the same mask.
  const points = offsets.map((offset) => ({ x: box.right - offset, y: box.y }));
  const magenta = await pixels(page, points);
  await viewport.locator('[data-probe]').evaluate((el: HTMLElement) => {
    el.style.background = 'black';
  });
  const black = await pixels(page, points);
  await viewport.evaluate((el: HTMLElement) => {
    el.querySelector('[data-probe]')!.remove();
    el.style.position = '';
  });
  return magenta.map((rgb, i) => (rgb[0]! - black[i]![0]!) / 255);
}

/** Probe distances from the right edge: the wide desktop ramp and the 16 px one of the phone. */
const WIDE_FADE = [60, 46, 38, 30, 22, 14, 6, 1];
const PHONE_FADE = [24, 18, 13, 10, 7, 4, 1];

/**
 * Pixel probe of the phone's right edge: alpha 2 px in is under 40 % of the alpha 60 px in.
 * The sheet sits on the tiles and, separately, on the SVG plot, so both layers have to fade.
 */
async function expectEdgeDim(page: Page, card: Locator) {
  for (const layer of ['.wx-hour-viewport', '.wx-hour-chart'] as const) {
    const [far, near] = await rightFade(page, card, [60, 2], layer);
    expect(far).toBeGreaterThan(0.9);
    expect(near).toBeLessThan(far! * 0.4);
  }
}

/** The fade must be one smooth ramp: solid before it, monotonic inside, no step above 35 %. */
async function expectSmoothFade(page: Page, card: Locator, offsets = WIDE_FADE) {
  const mask = await card
    .locator('.wx-hour-viewport')
    .evaluate((el) => getComputedStyle(el).maskImage);
  expect(mask.match(/gradient/g)).toEqual(['gradient']);
  expect(mask).toMatch(/^linear-gradient/);
  // The same ramp must hold over the columns and over the SVG plot (curve, area, bars).
  for (const layer of ['.wx-hour-viewport', '.wx-hour-chart'] as const) {
    const [solid, ...ramp] = await rightFade(page, card, offsets, layer);
    expect(solid).toBeGreaterThan(0.98);
    expect(ramp[0]).toBeGreaterThan(0.85);
    expect(ramp.at(-1)).toBeLessThan(0.1);
    [solid!, ...ramp].reduce((previous, alpha) => {
      expect(alpha).toBeLessThanOrEqual(previous);
      expect(previous - alpha).toBeLessThanOrEqual(0.35);
      return alpha;
    });
  }
}

/** WCAG relative luminance of an sRGB triple. */
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** WCAG contrast ratio of two sRGB triples. */
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/**
 * Resolve CSS colours (including color-mix and alpha) to the sRGB they paint over the page canvas
 * colour behind them; a translucent colour is composited over `under` (default: opaque card).
 */
async function rgb(page: Page, colors: string[], under = '#111418') {
  return page.evaluate(
    ({ colors, under }) => {
      const context = document.createElement('canvas').getContext('2d')!;
      return colors.map((color) => {
        context.fillStyle = under;
        context.fillRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
      });
    },
    { colors, under },
  );
}
/** CIE L* (0–100), the scale for "a few percent lighter". */
const lightness = (rgb: number[]) => {
  const y = luminance(rgb);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
};
const distance = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

for (const theme of ['light', 'dark']) {
  test(`Hodinová předpověď v motivu ${theme}`, async ({ page }, testInfo) => {
    // The phone project walks two viewports and the frost day: about 50 s alone, three times the
    // tablet's share, and past 90 s when the machine runs other suites alongside.
    test.setTimeout(testInfo.project.name === 'mobile-s21' ? 240_000 : 90_000);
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
      // The header is a small spaced caption in capitals with a "when and how much" summary.
      const title = card.getByRole('heading', { level: 2 });
      await expect(title).toHaveText('Po hodinách · příštích 24 h');
      await expect(title).toHaveCSS('text-transform', 'uppercase');
      await expect(title).toHaveCSS('font-size', '11px');
      expect(
        parseFloat(await title.evaluate((el) => getComputedStyle(el).letterSpacing)),
      ).toBeGreaterThan(1);
      // Two spells separated by a dry afternoon, one on each date.
      await expect(card.getByTestId('weather-hour-summary')).toHaveText(
        'Déšť dnes i zítra · celkem 17,6 mm',
      );
      // The detail row has three slots with a glyph each: whole degrees with the apparent
      // temperature, whole metres per second, and the amount or "bez srážek".
      await expect(detail.locator('[data-slot]')).toHaveCount(3);
      await expect(detail.locator('[data-slot] > svg:first-child')).toHaveCount(3);
      await expect(detail.locator('[data-slot="temp"]')).toHaveText(
        /^8\s°C\s?\(pocitově\s\d+\s°C\)$/,
      );
      await expect(detail.locator('[data-slot="wind"]')).toHaveText(
        /^4\sm\/s\s?JZ\s?nárazy\s8\sm\/s$/,
      );
      await expect(detail.locator('[data-slot="wind"] .wx-hour-arrow')).toHaveCount(1);
      await expect(detail.locator('[data-slot="precip"]')).toHaveText(/^0,1 mm\s?58\s%$/);
      // Tiles carry bare hour numbers; the detail row gives the full clock time ("13:00").
      await expect(first.locator('.wx-hour-time')).toHaveText('Teď');
      await expect(hours.nth(3).locator('.wx-hour-time')).toHaveText('13');
      await expect(hours.nth(10).locator('.wx-hour-time')).toHaveText('20');
      // Midnight names the new day in bold instead of "0".
      const midnight = hours.nth(14).locator('.wx-hour-time');
      await expect(midnight).toHaveText('Ne');
      await expect(midnight).toHaveCSS('font-weight', '700');
      await expect(hours.nth(13).locator('.wx-hour-time')).toHaveCSS('font-weight', '500');
      // Temperatures are set light, icons are filled and coloured (night clouds cooler).
      await expect(hours.nth(5).locator('b')).toHaveCSS('font-weight', '400');
      await expect(scroll.locator('.wx-hi')).toHaveCount(24);
      await expect(scroll.locator('.wx-ic')).toHaveCount(0);
      const iconInk = await scroll.evaluate((el) => {
        const fill = (selector: string) => getComputedStyle(el.querySelector(selector)!).fill;
        return [fill('.wx-hi-moon'), fill('.wx-hi-cloud'), fill('.wx-hi--night .wx-hi-cloud')];
      });
      const [moonInk, cloudInk, nightCloudInk] = await rgb(page, iconInk);
      expect(moonInk).not.toEqual(cloudInk);
      expect(cloudInk).not.toEqual(nightCloudInk);
      // One amount label only, on the wettest hour; no probability area behind the pills.
      await expect(card.locator('.wx-hour-peak')).toHaveText(['2,4 mm']);
      await expect(card.locator('.wx-hour-curve')).toHaveAttribute('d', /C/);
      await expect(card.locator('.wx-hour-night')).toHaveCount(0);
      await expect(card.locator('.wx-hour-probability')).toHaveCount(0);

      const layout = await scroll.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const card = el.closest('.wx-hour-card')!;
        const cardBounds = card.getBoundingClientRect();
        // The header shares the card's glass; compare with its content box (inside the padding).
        const header = card.querySelector('.wx-ch')!;
        const headerBox = header.getBoundingClientRect();
        const headerStyle = getComputedStyle(header);
        const titleBounds = {
          left: headerBox.left + parseFloat(headerStyle.paddingLeft),
          right: headerBox.right - parseFloat(headerStyle.paddingRight),
        };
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
        const overlaps = (a: DOMRect, b: DOMRect) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const dotCenters = dots.map((dot) => dot.y + dot.height / 2);
        return {
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          scrollOverflow: el.scrollWidth - el.clientWidth,
          right: bounds.right,
          rightLast: cols.at(-1)!.right,
          nowInset: nowTile.left - cardBounds.left,
          alignment: Math.abs(cols[0]!.left - titleBounds.left),
          rightGap:
            titleBounds.right -
            (bounds.right - parseFloat(getComputedStyle(el).scrollPaddingRight)),
          cardGap: cardBounds.right - bounds.right,
          rightSix: cols[5]!.right,
          rightSeven: cols[6]!.right,
          step: cols[0]!.width,
          snap: getComputedStyle(el).scrollSnapType,
          maxDotOffset: Math.max(
            ...dots.map((dot, i) =>
              Math.abs(dot.left + dot.width / 2 - (cols[i]!.left + cols[i]!.width / 2)),
            ),
          ),
          barBaselineSpread:
            Math.max(...bars.map((bar) => bar.bottom)) - Math.min(...bars.map((bar) => bar.bottom)),
          curveRise: Math.max(...dotCenters) - Math.min(...dotCenters),
          // Pills and the amount label never cover a temperature dot.
          covered: dots.filter((dot) => [...bars, ...peaks].some((box) => overlaps(dot, box)))
            .length,
          barWidths: new Set(bars.map((bar) => Math.round(bar.width))).size,
          barMax: Math.max(...bars.map((bar) => bar.height)),
          barMin: Math.min(...bars.map((bar) => bar.height)),
        };
      });
      expect(layout.pageOverflow).toBeLessThanOrEqual(0);
      expect(layout.nowInset).toBeGreaterThanOrEqual(12);
      expect(layout.alignment).toBeLessThan(1);
      if (width > 760) expect(Math.abs(layout.rightGap)).toBeLessThan(1);
      expect(layout.maxDotOffset).toBeLessThan(1);
      expect(layout.barBaselineSpread).toBeLessThan(1);
      // The fitted scale spreads the day's coldest and warmest hour at least 15 px apart.
      expect(layout.curveRise).toBeGreaterThanOrEqual(15);
      expect(layout.covered).toBe(0);
      // Calm pills: one width, 3 px at the least, never taller than a third of the plot.
      expect(layout.barWidths).toBe(1);
      expect(layout.barMin).toBeGreaterThanOrEqual(3);
      expect(layout.barMax).toBeLessThanOrEqual(36);
      const tiny = await card.evaluate((el) =>
        Array.from(el.querySelectorAll('span, button, strong, b, h2'))
          .filter(
            (node) =>
              node.getClientRects().length && parseFloat(getComputedStyle(node).fontSize) < 11,
          )
          .map((node) => node.textContent),
      );
      expect(tiny).toEqual([]);
      // Text contrast is measured against rendered sky pixels in weather-sky.spec.
      await card.scrollIntoViewIfNeeded();
      await expect(detail).toBeInViewport({ ratio: 1 });
      const night = await scroll.evaluate((el) => {
        const chart = el.querySelector('.wx-hour-chart')!;
        const plot = chart.getBoundingClientRect();
        const cols = Array.from(el.querySelectorAll('button'));
        const center = (col: Element) => {
          const box = col.getBoundingClientRect();
          return box.left + box.width / 2;
        };
        const step = cols[0]!.getBoundingClientRect().width;
        const edges = Array.from(el.querySelectorAll('.wx-hour-sun'), center);
        const labels = Array.from(el.querySelectorAll('.wx-hour-sun-label'), (label) => {
          const box = label.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const [hour, minute] = label.textContent!.split(':').map(Number);
          // The column of the label's hour: the marker lies minute/60 of a step right of its centre.
          const column = cols.find((col) => {
            const offset = (x - center(col)) / step;
            return offset >= -0.01 && offset < 1;
          })!;
          return {
            text: label.textContent!,
            offEdge: Math.min(...edges.map((edge) => Math.abs(edge - x))),
            share: (x - center(column)) / step,
            minute: minute!,
            hour: hour!,
            size: parseFloat(getComputedStyle(label).fontSize),
            color: getComputedStyle(label).color,
            background: getComputedStyle(label).backgroundColor,
            radius: parseFloat(getComputedStyle(label).borderTopLeftRadius),
          };
        });
        return {
          groups: cols.map((col) => col.getAttribute('data-sky')),
          // The strip paints no sky of its own (#256): no wash layer, no column backgrounds.
          washes: el.querySelectorAll('.wx-hour-sky').length,
          painted: cols.filter(
            (col) => getComputedStyle(col).backgroundColor !== 'rgba(0, 0, 0, 0)',
          ).length,
          labels,
          lines: el.querySelectorAll('.wx-hour-sun').length,
          nights: cols.map((col) => col.hasAttribute('data-wx-night')),
          firstMoon: cols.findIndex((col) => col.querySelector('.wx-hi--night')),
          firstAfterDusk: cols.findIndex((col) => center(col) >= edges[0]!),
          day: { x: center(cols[4]!), y: plot.bottom - 16 },
          night: { x: center(cols[10]!), y: plot.bottom - 16 },
        };
      });
      expect(night.washes).toBe(0);
      expect(night.painted).toBe(0);
      await expect(scroll).toHaveCSS('overflow-y', 'hidden');
      expect(night.groups).toContain(
        await page.getByTestId('weather-hero').getAttribute('data-sky'),
      );
      for (const phase of ['day', 'twilight', 'night'])
        expect(night.groups.some((g) => g!.startsWith(phase + '-'))).toBe(true);
      // Sunset and sunrise of the mock day (31. 10., centre of Czechia) with their clock times,
      // each on its marker and on the real minute, not on a whole hour.
      expect(night.labels.map(({ text }) => text)).toEqual(['16:37', '6:46']);
      expect(night.lines).toBe(2);
      for (const label of night.labels) {
        expect(label.offEdge).toBeLessThan(1);
        expect(Math.abs(label.share - label.minute / 60)).toBeLessThan(0.03);
        expect(label.size).toBeGreaterThanOrEqual(11);
      }
      for (const label of night.labels) {
        expect(label.radius).toBeGreaterThanOrEqual(7);
        const [pill, ink] = await rgb(page, [label.background, label.color]);
        expect(lightness(pill!)).toBeLessThan(22);
        expect(contrast(ink!, pill!)).toBeGreaterThanOrEqual(4.5);
      }
      if (width === 1280) {
        expect(night.nights.slice(5, 11)).toEqual([false, false, true, true, true, true]);
        expect(night.firstAfterDusk).toBe(night.firstMoon);
        // Probe the actual sky below the dry parts of the curve, in both themes.
        const hide = await page.addStyleTag({ content: '.wx-hour-chart{visibility:hidden}' });
        const [day, dark] = await pixels(page, [night.day, night.night]);
        await hide.evaluate((el) => el.parentNode!.removeChild(el));
        // Day and night columns lie on the same neutral pane: no band, no vertical edge (#256).
        expect(Math.abs(lightness(day!) - lightness(dark!))).toBeLessThan(6);
        const ink = await card.evaluate((el) => {
          const style = (selector: string) => getComputedStyle(el.querySelector(selector)!);
          return {
            curve: style('.wx-hour-curve').stroke,
            width: parseFloat(style('.wx-hour-curve').strokeWidth),
            dot: style('.wx-hour-dot').backgroundColor,
            ring: style('.wx-hour-dot').borderTopColor,
            dotSize: parseFloat(style('.wx-hour-dot:not(.is-selected)').width),
            selectedSize: parseFloat(style('.wx-hour-dot.is-selected').width),
          };
        });
        const [curve, dot, ring] = await rgb(page, [ink.curve, ink.dot, ink.ring]);
        for (const backdrop of [day, dark])
          expect(contrast(curve!, backdrop!)).toBeGreaterThanOrEqual(3);
        expect(ink.width).toBeLessThanOrEqual(2);
        expect(dot).toEqual([255, 255, 255]);
        expect(ring).toEqual(curve);
        expect(ink.dotSize).toBeGreaterThanOrEqual(6);
        expect(ink.selectedSize).toBeGreaterThanOrEqual(ink.dotSize + 3);
      }
      if (width <= 390) {
        expect(layout.snap).toBe('x mandatory');
        await expect(viewportMask).toHaveCSS('mask-image', /linear-gradient/);
        // The strip runs to the card's right edge. Six hours fit whole; the seventh is cut by the
        // edge of the glass card about half-way, which shows that the strip scrolls.
        expect(layout.cardGap).toBeGreaterThanOrEqual(0);
        expect(layout.cardGap).toBeLessThanOrEqual(1);
        expect(layout.rightSeven).toBeGreaterThan(layout.right + layout.step / 3);
        expect(layout.rightSix).toBeLessThanOrEqual(layout.right - 16);
        const nextHourVisible = (layout.right - layout.rightSix) / layout.step;
        expect(nextHourVisible).toBeGreaterThanOrEqual(0.4);
        expect(nextHourVisible).toBeLessThanOrEqual(0.65);
        // 48 px, not 52: inside the glass card a column is narrower because of the card's inner
        // padding (owner-approved in r4). The 44 px minimum touch target is still met.
        if (width === 390) {
          expect(layout.step).toBeGreaterThanOrEqual(48);
          expect(layout.step).toBeLessThanOrEqual(54);
        }
        const labels = await scroll.evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          return Array.from(el.querySelectorAll('.wx-hour-time'), (label) => {
            const box = label.getBoundingClientRect();
            return {
              shown: getComputedStyle(label).visibility === 'visible',
              whole: box.left >= bounds.left && box.right <= bounds.right,
            };
          });
        });
        // Six whole captions. Keep the next icon visible but suppress cut-off numbers.
        expect(labels.slice(0, 6).every(({ shown, whole }) => shown && whole)).toBe(true);
        expect(labels[6]).toEqual({ shown: false, whole: false });
        await expectSmoothFade(page, card, PHONE_FADE);
        if (width === 390) {
          await expectEdgeDim(page, card);
          await screenshot(page, `mobil-start-${theme}`);
        }
        const referenceDot = card.locator('.wx-hour-dot').nth(6);
        const skyLayer = card.locator('.wx-hour-chart');
        const initialX = (await skyLayer.boundingBox())!.x;
        const initialY = await referenceDot.evaluate((el) => el.getBoundingClientRect().y);
        await scroll.evaluate((el, step) => el.scrollTo({ left: 3.2 * step }), layout.step);
        await expect
          .poll(() => scroll.evaluate((el) => el.scrollLeft))
          .toBeCloseTo(3 * layout.step, 0);
        expect(await referenceDot.evaluate((el) => el.getBoundingClientRect().y)).toBeCloseTo(
          initialY,
          0,
        );
        expect(initialX - (await skyLayer.boundingBox())!.x).toBeCloseTo(3 * layout.step, 0);
        if (width === 390) await expectEdgeDim(page, card);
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
      if (width === 1280 && theme === 'dark') {
        await hours.nth(2).hover();
        await expect(hours.nth(2).locator('.wx-hour-tile')).not.toHaveCSS(
          'background-color',
          'rgba(0, 0, 0, 0)',
        );
      }
      await hours.nth(3).click();
      await expect(hours.nth(3)).toHaveAttribute('aria-pressed', 'true');
      await expect(hours.nth(3).locator('.wx-hour-tile')).toHaveCSS('box-shadow', /inset/);
      await expect(detail.locator('strong')).toHaveText('13:00');
      // The picked wet hour takes over the single amount label; the detail names the same amount.
      await expect(card.locator('.wx-hour-peak')).toHaveCount(1);
      await expect(detail).toContainText((await card.locator('.wx-hour-peak').textContent())!);
      await expect(card.locator('.wx-hour-peak')).toHaveAttribute('data-selected', 'true');
      // A soft translucent tile, not a solid accent fill; "Teď" keeps only a hairline outline.
      await expect(hours.nth(3).locator('.wx-hour-tile')).toHaveCSS(
        'background-color',
        /color\(srgb [\d. ]+ \/ 0\.\d+\)|rgba\(.*, 0\.\d+\)/,
      );
      await expect(first.locator('.wx-hour-tile')).toHaveCSS(
        'box-shadow',
        / 0px 0px 0px 1px inset$/,
      );
      await expect(first.locator('.wx-hour-time')).toHaveCSS('text-decoration-line', 'underline');
      const guide = card.locator('.wx-hour-guide');
      await expect(guide).toHaveCount(1);
      const guideX = await guide.evaluate((el) => el.getBoundingClientRect().x);
      const picked = (await hours.nth(3).boundingBox())!;
      expect(Math.abs(guideX - (picked.x + picked.width / 2))).toBeLessThan(1);
      // The guide runs through the whole plot, from the tiles down to the detail row.
      const reach = await card.evaluate((el) => {
        const guide = el.querySelector('.wx-hour-guide')!.getBoundingClientRect();
        const plot = el.querySelector('.wx-hour-chart')!.getBoundingClientRect();
        const detail = el.querySelector('.wx-hour-detail')!.getBoundingClientRect();
        return {
          top: guide.top - plot.top,
          bottom: plot.bottom - guide.bottom,
          gap: detail.top - guide.bottom,
        };
      });
      expect(reach.top).toBeLessThan(1);
      expect(reach.bottom).toBeLessThan(1);
      expect(reach.gap).toBeLessThan(8);
      expect(await card.locator('.wx-hour-chart').evaluate((el) => el.clientHeight)).toBe(112);
      if (width === 390) await screenshot(page, `mobil-vyber-${theme}`);
      if (width === 1280) await screenshot(page, `desktop-${theme}`);
      await hours.nth(3).press('ArrowRight');
      await expect(hours.nth(4)).toBeFocused();
      await expect(detail.locator('strong')).toHaveText('14:00');
      // 16 h is dry: its slot says so instead of "0,0 mm".
      await hours.nth(6).click();
      await expect(detail.locator('[data-slot="precip"]')).toHaveText('bez srážek');
      await hours.nth(6).press('End');
      await expect(hours.last()).toBeFocused();
      await expect(viewportMask).toHaveAttribute('data-end', 'true');

      const day = page
        .getByTestId('weather-10d')
        .getByRole('button', { name: /Dnes .* po hodinách/ });
      await day.scrollIntoViewIfNeeded();
      const pageTop = await page.evaluate(() => scrollY);
      await day.click();
      await expect(day).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(pageTop);
      await expect(day).toHaveAttribute('aria-pressed', 'true');
      // "Dnes" is the default strip of the next 24 hours (#256), back at "Teď".
      await expect(hours).toHaveCount(24);
      await expect(title).toHaveText('Po hodinách · příštích 24 h');
      await expect(detail.locator('strong')).toHaveText('Teď');
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      const reset = card.locator('header').getByRole('button', { name: 'Zpět na Teď' });
      await expect(reset).toHaveCount(0);
      // A later day opens its own 0–23 h and offers the way back.
      const tomorrow = page.getByTestId('weather-10d').getByRole('button').nth(1);
      await tomorrow.click();
      await expect(tomorrow).toHaveAttribute('aria-pressed', 'true');
      await expect(day).toHaveAttribute('aria-pressed', 'false');
      await expect(title).toHaveText('Po hodinách · neděle 1. 11.');
      await expect(hours).toHaveCount(24);
      await expect(page.getByRole('button', { name: /zpět na teď/i })).toHaveCount(1);
      await reset.click();
      await expect(title).toHaveText('Po hodinách · příštích 24 h');
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('weather-sky-moment')).toHaveText('Obloha: teď');
      await expect(reset).toHaveCount(0);
      await expect(hours).toHaveCount(24);
      await expect(day).toHaveAttribute('aria-pressed', 'true');
      await expect(tomorrow).toHaveAttribute('aria-pressed', 'false');
      await expect(first).toBeFocused();

      if (width === 390) {
        const rainFill = await card
          .locator('.wx-hour-bar')
          .first()
          .evaluate((el) => getComputedStyle(el).fill);
        await page.goto(`/homebrain-pocasi?weather=frost&theme=${theme}`);
        await expect(card.locator('.wx-hour-peak')).toHaveText('0,5 mm');
        await page.evaluate(() => document.fonts.ready);
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator('.wx-hour-peak')).toBeInViewport({ ratio: 1 });
        await expect(card.locator('.wx-hour-zero-label')).toHaveText('0°');
        const tomorrow = page
          .getByTestId('weather-10d')
          .getByRole('button', { name: /Ne .* po hodinách/ });
        await tomorrow.click();
        await expect(tomorrow).toHaveAttribute('aria-pressed', 'true');
        await expect(hours).toHaveCount(24);
        const snow = card.getByRole('button', { name: /^zítra 15:00, Sněžení,/ });
        await snow.click();
        await expect(snow.locator('.wx-hi-snow')).toBeVisible();
        const snowFill = await card
          .locator('.wx-hour-bar--snow')
          .evaluate((el) => getComputedStyle(el).fill);
        expect(snowFill).not.toBe(rainFill);
        await expect(detail.locator('strong')).toHaveText('zítra 15:00');
        await expect(detail).toContainText('Sníh 0,5 mm');
        await expect(detail.locator('[data-slot="temp"]')).toHaveText(/^−\d+\s°C/);
        await expect(card.locator('.wx-hour-zero-label')).toBeInViewport();
        // Frost is no flat line: the day's range spans 15 px and the shown hours visibly descend
        // through the 0 °C line.
        const slope = await scroll.evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          const centers = Array.from(el.querySelectorAll('.wx-hour-dot'), (dot) => {
            const box = dot.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          });
          const shown = centers.filter(({ x }) => x > bounds.left && x < bounds.right);
          const ys = centers.map(({ y }) => y);
          const zero = el.querySelector('.wx-hour-zero')!.getBoundingClientRect();
          return {
            rise: Math.max(...ys) - Math.min(...ys),
            shownDrop: shown.at(-1)!.y - shown[0]!.y,
            crossesZero: shown[0]!.y < zero.y && shown.at(-1)!.y > zero.y,
          };
        });
        expect(slope.rise).toBeGreaterThanOrEqual(15);
        expect(slope.shownDrop).toBeGreaterThanOrEqual(7);
        expect(slope.crossesZero).toBe(true);
        await expect(card.locator('.wx-hour-peak')).toBeInViewport({ ratio: 1 });
        // The frost day is scrolled mid-strip: same ramp on the right, no block or hard edge.
        await expectSmoothFade(page, card, PHONE_FADE);
        await expectEdgeDim(page, card);
        // Scrolled columns snap to the left edge; the left ramp must not dim the first label.
        const leftLabel = await scroll.evaluate((el) => {
          const left = el.getBoundingClientRect().left;
          const fade = parseFloat(
            getComputedStyle(el.parentElement!).getPropertyValue('--wx-hour-fade-left'),
          );
          const labels = Array.from(el.querySelectorAll('.wx-hour-time'), (label) =>
            label.getBoundingClientRect(),
          ).filter((box) => box.right > left);
          return { scrolled: el.scrollLeft > 0, clearance: labels[0]!.left - left - fade };
        });
        expect(leftLabel.scrolled).toBe(true);
        expect(leftLabel.clearance).toBeGreaterThanOrEqual(0);
        const dusk = await scroll.evaluate((el) => {
          const plot = el.querySelector('.wx-hour-chart')!.getBoundingClientRect();
          return {
            plot: { top: plot.top, bottom: plot.top + plot.height * 0.6 },
            right: el.getBoundingClientRect().right,
          };
        });
        // The drawn temperature curve itself dissolves over the last 16 px, like the tiles do.
        const offsets = [48, 36, 24, 18, 14, 10, 6, 2];
        const rows = Math.ceil(dusk.plot.bottom - dusk.plot.top);
        const points = offsets.flatMap((offset) =>
          Array.from({ length: rows }, (_, i) => ({
            x: dusk.right - offset,
            y: dusk.plot.top + i,
          })),
        );
        // Compare with the identical plot without the mask: cloud texture and curve slope
        // change across the sample, so raw colour deltas are not proportional to opacity.
        const ink = async () => {
          const plotPixels = await pixels(page, points);
          const hide = await page.addStyleTag({ content: '.wx-hour-chart{visibility:hidden}' });
          const paper = await pixels(page, points);
          await hide.evaluate((el) => el.parentNode!.removeChild(el));
          return offsets.map((_, i) =>
            Math.max(
              ...plotPixels
                .slice(i * rows, (i + 1) * rows)
                .map((rgb, j) => distance(rgb, paper[i * rows + j]!)),
            ),
          );
        };
        const masked = await ink();
        const clear = await page.addStyleTag({
          content: '.wx-hour-viewport{mask-image:none!important}',
        });
        const solid = await ink();
        await clear.evaluate((el) => el.parentNode!.removeChild(el));
        expect(Math.min(...solid)).toBeGreaterThan(60);
        offsets.forEach((offset, i) => {
          const alpha = masked[i]! / solid[i]!;
          expect(Math.abs(alpha - Math.min(1, (offset - 0.5) / 16))).toBeLessThan(0.1);
        });
        await screenshot(page, `mraz-${theme}`);
      }
    }
    expect(errors).toEqual([]);
  });
}

test('Denní přeháňky 18–21 h mají slunce, noční ikona ne', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-pocasi?weather=showers&theme=light');
  const hours = page.getByTestId('weather-hour-scroll').getByRole('button');
  await expect(hours).toHaveCount(24);
  for (const clock of ['18:00', '19:00', '20:00', '21:00']) {
    const tile = page.getByRole('button', { name: new RegExp(`^${clock}, Déšť,`) });
    await expect(tile.locator('.wx-hi-sun')).toBeVisible();
    await expect(tile.locator('.wx-hi-drop')).toHaveCount(2);
    await expect(tile.locator('.wx-hi--night')).toHaveCount(0);
    await expect(tile.locator('.wx-hi')).toHaveAttribute('data-icon', 'rain');
  }
  const night = page.getByRole('button', { name: /^23:00, Polojasno,/ });
  await expect(night.locator('.wx-hi-sun')).toHaveCount(0);
  await expect(night.locator('.wx-hi--night')).toBeVisible();
});
