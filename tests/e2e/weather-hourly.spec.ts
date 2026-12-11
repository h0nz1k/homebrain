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
  const [background, ...samples] = await pixels(page, [
    { x: box.right + 6, y: box.y },
    ...offsets.map((offset) => ({ x: box.right - offset, y: box.y })),
  ]);
  await viewport.evaluate((el: HTMLElement) => {
    el.querySelector('[data-probe]')!.remove();
    el.style.position = '';
  });
  // Use the channel where the magenta sheet differs most from the light or dark card.
  const sheet = [255, 0, 255];
  const channel = [0, 1, 2].reduce((best, c) =>
    Math.abs(sheet[c]! - background![c]!) > Math.abs(sheet[best]! - background![best]!) ? c : best,
  );
  const range = sheet[channel]! - background![channel]!;
  return samples.map((rgb) => (rgb[channel]! - background![channel]!) / range);
}

/** The fade must be one smooth ramp: solid before it, monotonic inside, no step above 35 %. */
async function expectSmoothFade(page: Page, card: Locator) {
  const mask = await card
    .locator('.wx-hour-viewport')
    .evaluate((el) => getComputedStyle(el).maskImage);
  expect(mask.match(/gradient/g)).toEqual(['gradient']);
  expect(mask).toMatch(/^linear-gradient/);
  // The same ramp must hold over the columns and over the SVG plot (curve, area, bars).
  for (const layer of ['.wx-hour-viewport', '.wx-hour-chart'] as const) {
    const [solid, ...ramp] = await rightFade(page, card, [60, 46, 38, 30, 22, 14, 6, 1], layer);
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
      // The strip and the detail share one wording: "Teď", then hours with their unit.
      await expect(first.locator('.wx-hour-time')).toHaveText('Teď');
      await expect(hours.nth(3).locator('.wx-hour-time')).toHaveText('13 h');
      await expect(hours.nth(10).locator('.wx-hour-time')).toHaveText('20 h');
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
        // The scale is fitted to the whole strip, so its coldest hour marks the foot of the curve.
        const curveBottom = Math.max(...dots.map((dot) => dot.y + dot.height / 2)) + halfStroke;
        const dotCenters = dots.map((dot) => dot.y + dot.height / 2);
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
          curveRise: Math.max(...dotCenters) - Math.min(...dotCenters),
          dotClearance: precipTop - Math.max(...visibleDots.map((dot) => dot.bottom)),
        };
      });
      expect(layout.pageOverflow).toBeLessThanOrEqual(0);
      expect(layout.nowInset).toBeGreaterThanOrEqual(12);
      expect(layout.alignment).toBeLessThan(1);
      expect(layout.maxDotOffset).toBeLessThan(1);
      expect(layout.barBaselineSpread).toBeLessThan(1);
      // The fitted scale spreads the day's coldest and warmest hour at least 15 px apart.
      expect(layout.curveRise).toBeGreaterThanOrEqual(15);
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
      // Secondary text (summary, hour labels, detail extras) meets WCAG AA on the card.
      const secondary = await card.evaluate((el) => ({
        card: getComputedStyle(el).backgroundColor,
        texts: Array.from(
          el.querySelectorAll('.wx-ch .wx-cs, .wx-hour-time, .wx-hour-detail .wx-t2'),
          (node) => getComputedStyle(node).color,
        ),
      }));
      expect(secondary.texts.length).toBeGreaterThan(3);
      const [cardInk, ...texts] = await rgb(page, [secondary.card, ...secondary.texts]);
      expect(Math.min(...texts.map((text) => contrast(text, cardInk!)))).toBeGreaterThanOrEqual(
        4.5,
      );
      // Night columns keep the same texts readable over the band tone.
      const onNight = await card.evaluate((el) => ({
        band: getComputedStyle(el.querySelector('.wx-hour-night')!).backgroundColor,
        texts: Array.from(
          el.querySelectorAll('[data-wx-night] :is(.wx-hour-time, .wx-hour-pop, b)'),
          (node) => getComputedStyle(node).color,
        ),
      }));
      expect(onNight.texts.length).toBeGreaterThan(3);
      const [bandInk, ...nightTexts] = await rgb(page, [onNight.band, ...onNight.texts]);
      expect(
        Math.min(...nightTexts.map((text) => contrast(text, bandInk!))),
      ).toBeGreaterThanOrEqual(4.5);

      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('.wx-hour-peak').first()).toBeInViewport({ ratio: 1 });
      const night = await scroll.evaluate((el) => {
        const chart = el.querySelector('.wx-hour-chart')!;
        const plot = chart.getBoundingClientRect();
        const cols = Array.from(el.querySelectorAll('button'));
        const bands = Array.from(el.querySelectorAll('.wx-hour-night'));
        const boxes = bands.map((band) => band.getBoundingClientRect());
        // Dusk and dawn ramps are centred on a column edge; the band is half strength there.
        const ramp = parseFloat(
          getComputedStyle(bands[0]!).getPropertyValue('--wx-hour-night-ramp'),
        );
        const half = (band: Element, side: 'start' | 'end') =>
          band.hasAttribute(side === 'start' ? 'data-from-start' : 'data-to-end') ? 0 : ramp / 2;
        const dusk = bands.map((band, i) => boxes[i]!.left + half(band, 'start'));
        const dawn = bands.map((band, i) => boxes[i]!.right - half(band, 'end'));
        const edges = cols.flatMap((col) => {
          const box = col.getBoundingClientRect();
          return [box.left, box.right];
        });
        const center = (col: Element) => {
          const box = col.getBoundingClientRect();
          return box.left + box.width / 2;
        };
        const offGrid = (x: number) => Math.min(...edges.map((edge) => Math.abs(edge - x)));
        const y = plot.top + plot.height * 0.8;
        return {
          // A column is shaded exactly when it is a night hour.
          mismatched: cols.filter(
            (col) =>
              boxes.some((box) => box.left <= center(col) && center(col) <= box.right) !==
              col.hasAttribute('data-wx-night'),
          ).length,
          overhang: Math.max(...[...dusk, ...dawn].map(offGrid)),
          ramp,
          belowPlot: Math.max(...boxes.map((box) => box.bottom - plot.bottom)),
          // The band rises behind the hour tiles, so the moon icons sit inside it.
          aboveColumns: Math.max(
            ...boxes.map((box) => Math.abs(cols[0]!.getBoundingClientRect().top - box.top)),
          ),
          // Painted before the SVG and the dots, so the curve, bars and labels stay on top.
          behind: bands.every(
            (band) =>
              band.compareDocumentPosition(chart.querySelector('svg')!) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ),
          nights: cols.map((col) => col.hasAttribute('data-wx-night')),
          // The band and the moon icons read the same sun data, so they begin in the same column.
          firstBand: cols.findIndex(
            (col) => Math.abs(col.getBoundingClientRect().left - dusk[0]!) < 1,
          ),
          firstMoon: cols.findIndex((col) => col.querySelector('.wx-ic-moon')),
          dusk: dusk[0]!,
          dawn: dawn[0]!,
          fill: getComputedStyle(bands[0]!).backgroundColor,
          card: getComputedStyle(el.closest('.wx-hour-card')!).backgroundColor,
          plotTop: plot.top,
          plotHeight: plot.height,
          background: { x: el.closest('.wx-hour-card')!.getBoundingClientRect().left + 5, y },
          centers: cols.map((col) => ({ x: center(col), y })),
          curveTop: plot.top,
          curveBottom: plot.top + plot.height * 0.5,
        };
      });
      expect(night.mismatched).toBe(0);
      expect(night.overhang).toBeLessThan(1);
      expect(night.belowPlot).toBeLessThanOrEqual(0);
      expect(night.aboveColumns).toBeLessThan(1);
      expect(night.ramp).toBeGreaterThanOrEqual(24);
      // The tone is plainly apart from the card (10–14 L* on dark, 8–11 on light), yet still a tint.
      const [nightFill, nightCard] = await rgb(page, [night.fill, night.card]);
      const tone = Math.abs(lightness(nightFill!) - lightness(nightCard!));
      const [toneMin, toneMax] = theme === 'dark' ? [10, 14] : [8, 11];
      expect(tone).toBeGreaterThanOrEqual(toneMin);
      expect(tone).toBeLessThanOrEqual(toneMax);
      if (theme === 'dark') expect(nightFill![2]! - nightFill![0]!).toBeGreaterThan(12);
      expect(night.behind).toBe(true);
      if (width === 1280) {
        // 16 h is a dry day hour and 20 h a dry night hour in the default mock.
        expect(night.nights.slice(5, 11)).toEqual([false, false, true, true, true, true]);
        const strip = (x: number) =>
          Array.from({ length: Math.ceil(night.curveBottom - night.curveTop) }, (_, i) => ({
            x,
            y: night.curveTop + i,
          }));
        const dayCurve = strip((night.centers[5]!.x + night.centers[6]!.x) / 2);
        const nightCurve = strip((night.centers[9]!.x + night.centers[10]!.x) / 2);
        const [background, day, shaded, ...curves] = await pixels(page, [
          night.background,
          night.centers[6]!,
          night.centers[10]!,
          ...dayCurve,
          ...nightCurve,
        ]);
        expect(distance(day!, background!)).toBeLessThanOrEqual(1);
        // Night is a tint, not a block: the rendered band matches its declared tone.
        const nightLift = Math.abs(lightness(shaded!) - lightness(background!));
        expect(Math.abs(nightLift - tone)).toBeLessThan(1);
        expect(night.firstBand).toBe(night.firstMoon);
        // Dusk and dawn are ramps at three heights of the plot: no hard step between neighbouring
        // pixels, a visible gradient at least 20 px wide, half strength on the column edge.
        const span = night.ramp + 4;
        // Dusk falls in dry hours; dawn is probed inside the level precipitation area.
        for (const [edgeX, direction, shares] of [
          [night.dusk, 1, [0.45, 0.62, 0.8]],
          [night.dawn, -1, [0.76, 0.82, 0.88]],
        ] as const) {
          for (const y of shares.map((share) => night.plotTop + night.plotHeight * share)) {
            const edge = (
              await pixels(
                page,
                Array.from({ length: span }, (_, i) => ({
                  x: edgeX + direction * (i - span / 2),
                  y,
                })),
              )
            ).map(lightness);
            const [day, full] = [edge[0]!, edge.at(-1)!];
            edge.slice(1).forEach((value, i) => {
              expect(Math.abs(value - edge[i]!)).toBeLessThanOrEqual(1.5);
            });
            // Under the translucent precipitation area the band keeps most of its lift.
            expect(Math.abs(full - day)).toBeGreaterThan(nightLift * 0.6);
            const between = edge.filter(
              (value) => Math.abs(value - day) > 0.1 && Math.abs(value - full) > 0.1,
            );
            expect(between.length).toBeGreaterThanOrEqual(20);
            const middle = Math.abs(edge[span / 2]! - day) / Math.abs(full - day);
            expect(middle).toBeGreaterThan(0.35);
            expect(middle).toBeLessThan(0.65);
          }
        }
        // Dusk and dawn mirror each other: in the clear gap between the tiles and the plot both
        // ramps carry the same lightness pixel for pixel, so neither edge reads harder.
        const mirrored = (
          await pixels(
            page,
            (
              [
                [night.dusk, 1],
                [night.dawn, -1],
              ] as const
            ).flatMap(([edgeX, direction]) =>
              Array.from({ length: span }, (_, i) => ({
                x: edgeX + direction * (i - span / 2),
                y: night.plotTop - 2,
              })),
            ),
          )
        ).map(lightness);
        const duskRamp = mirrored.slice(0, span);
        const dawnRamp = mirrored.slice(span);
        expect(Math.abs(duskRamp.at(-1)! - duskRamp[0]!)).toBeGreaterThan(nightLift * 0.9);
        duskRamp.forEach((value, i) => {
          expect(Math.abs(value - dawnRamp[i]!)).toBeLessThanOrEqual(1.2);
        });
        // A precipitation label beside the edge wears a translucent halo, not a card-coloured patch.
        const halo = await card
          .locator('.wx-hour-peak')
          .last()
          .evaluate((el) => getComputedStyle(el).textShadow);
        expect(halo).toMatch(/rgba\(|\/ 0?\.\d/);
        const chroma = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);
        const strongest = (column: number[][]) =>
          column.reduce((best, rgb) => (chroma(rgb) > chroma(best) ? rgb : best));
        const dayStroke = strongest(curves.slice(0, dayCurve.length));
        const nightStroke = strongest(curves.slice(dayCurve.length));
        expect(chroma(dayStroke)).toBeGreaterThan(60);
        expect(distance(nightStroke, dayStroke)).toBeLessThanOrEqual(8);
        // Temperature is a calm line in the blue family of the theme accent, legible on the card
        // and on the night band; its dots are white with a ring of the same blue.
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
        const under = theme === 'dark' ? '#111418' : '#ffffff';
        const [curve, dot, ring, paper, band] = await rgb(
          page,
          [ink.curve, ink.dot, ink.ring, night.card, night.fill],
          under,
        );
        expect(curve![2]! - curve![0]!).toBeGreaterThan(80);
        expect(contrast(curve!, paper!)).toBeGreaterThanOrEqual(3);
        expect(contrast(curve!, band!)).toBeGreaterThanOrEqual(3);
        expect(ink.width).toBeLessThanOrEqual(2);
        expect(dot).toEqual([255, 255, 255]);
        expect(ring).toEqual(curve);
        expect(ink.dotSize).toBeGreaterThanOrEqual(6);
        expect(ink.selectedSize).toBeGreaterThanOrEqual(ink.dotSize + 3);
        if (theme === 'dark') {
          // Bars stand out from the probability area painted over the same card.
          const fills = await card.evaluate((el) =>
            ['.wx-hour-bar', '.wx-hour-probability'].map(
              (selector) => getComputedStyle(el.querySelector(selector)!).fill,
            ),
          );
          const [bar, area] = await rgb(page, fills);
          expect(contrast(bar!, area!)).toBeGreaterThanOrEqual(3);
        }
      }
      if (width <= 390) {
        expect(layout.snap).toBe('x mandatory');
        await expect(viewportMask).toHaveCSS('mask-image', /linear-gradient/);
        // At rest the seventh hour fits whole under the fade, so its label is never cut.
        const nextHourVisible = (layout.right - layout.rightSix) / layout.step;
        expect(nextHourVisible).toBeGreaterThanOrEqual(0.98);
        expect(nextHourVisible).toBeLessThanOrEqual(1.01);
        expect(layout.right - layout.rightSix).toBeGreaterThanOrEqual(40);
        expect(layout.right - layout.rightSix).toBeLessThanOrEqual(52);
        const labels = await scroll.evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          return Array.from(el.querySelectorAll('.wx-hour-time'), (label) => {
            const box = label.getBoundingClientRect();
            return {
              shown: getComputedStyle(label).visibility === 'visible',
              whole: box.left >= bounds.left && box.right <= bounds.right,
              outside: box.left >= bounds.right || box.right <= bounds.left,
            };
          });
        });
        expect(labels.filter(({ shown, whole, outside }) => shown && !whole && !outside)).toEqual(
          [],
        );
        await expect(hours.nth(6).locator('.wx-hour-time')).toBeVisible();
        await expect(hours.nth(5).locator('.wx-hour-time')).toBeVisible();
        await expectSmoothFade(page, card);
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
      const tile = async (column: Locator) => {
        const [fill, cardInk, pop] = await rgb(page, [
          await column
            .locator('.wx-hour-tile')
            .evaluate((el) => getComputedStyle(el).backgroundColor),
          secondary.card,
          await column.locator('.wx-hour-pop').evaluate((el) => getComputedStyle(el).color),
        ]);
        return {
          lift: Math.abs(lightness(fill!) - lightness(cardInk!)),
          pop: contrast(pop!, fill!),
        };
      };
      if (width === 1280 && theme === 'dark') {
        // On the dark card a hovered tile is clearly apart from it, not a barely visible shade.
        await hours.nth(2).hover();
        expect((await tile(hours.nth(2))).lift).toBeGreaterThanOrEqual(10);
      }
      await hours.nth(3).click();
      await expect(hours.nth(3)).toHaveAttribute('aria-pressed', 'true');
      // The selected tile is ringed in both themes; its percentage stays readable on the new fill.
      const picked3 = await tile(hours.nth(3));
      if (theme === 'dark') expect(picked3.lift).toBeGreaterThanOrEqual(10);
      expect(picked3.pop).toBeGreaterThanOrEqual(4.5);
      await expect(hours.nth(3).locator('.wx-hour-tile')).toHaveCSS('box-shadow', /inset/);
      await expect(detail.locator('strong')).toHaveText('13 h');
      await expect(first.locator('.wx-hour-tile')).toHaveCSS('box-shadow', 'none');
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
        await expect(card.locator('.wx-hour-zero-label')).toHaveText('0°');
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
        await expectSmoothFade(page, card);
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
        // Night starts with the first moon icon, not an hour or two later.
        const dusk = await scroll.evaluate((el) => {
          const cols = Array.from(el.querySelectorAll('button'));
          // Evening dusk of the selected day: the first moon after a daytime column.
          const moon = cols
            .find(
              (col, i) =>
                i > 0 &&
                col.hasAttribute('data-wx-night') &&
                !cols[i - 1]!.hasAttribute('data-wx-night'),
            )!
            .getBoundingClientRect();
          const band = el.querySelector('.wx-hour-night:not([data-from-start])')!;
          const box = band.getBoundingClientRect();
          const plot = el.querySelector('.wx-hour-chart')!.getBoundingClientRect();
          const ramp = parseFloat(getComputedStyle(band).getPropertyValue('--wx-hour-night-ramp'));
          const y = plot.top + plot.height * 0.8;
          return {
            offset: box.left + ramp / 2 - moon.left,
            points: [
              { x: moon.left - moon.width / 2, y },
              { x: moon.left - ramp / 2 - 2, y },
              { x: moon.left + moon.width / 2, y },
            ],
            plot: { top: plot.top, bottom: plot.top + plot.height * 0.5 },
            right: el.getBoundingClientRect().right,
            cardEdge: { x: el.closest('.wx-hour-card')!.getBoundingClientRect().left + 5, y },
          };
        });
        expect(Math.abs(dusk.offset)).toBeLessThan(1);
        const [dayBefore, justBefore, moonHour, cardInk] = (
          await pixels(page, [...dusk.points, dusk.cardEdge])
        ).map(lightness);
        expect(Math.abs(dayBefore! - cardInk!)).toBeLessThan(0.5);
        expect(Math.abs(justBefore! - cardInk!)).toBeLessThan(0.5);
        expect(Math.abs(moonHour! - cardInk!)).toBeGreaterThanOrEqual(4);
        // The drawn temperature curve itself dissolves over the last 48 px, like the tiles do.
        const offsets = [48, 42, 36, 30, 24, 18, 12, 6, 2];
        const rows = Math.ceil(dusk.plot.bottom - dusk.plot.top);
        const [paper, ...plotPixels] = await pixels(page, [
          dusk.cardEdge,
          ...offsets.flatMap((offset) =>
            Array.from({ length: rows }, (_, i) => ({
              x: dusk.right - offset,
              y: dusk.plot.top + i,
            })),
          ),
        ]);
        const ink = offsets.map((_, i) =>
          Math.max(
            ...plotPixels.slice(i * rows, (i + 1) * rows).map((rgb) => distance(rgb, paper!)),
          ),
        );
        expect(ink[0]).toBeGreaterThan(60);
        expect(ink.at(-1)!).toBeLessThan(ink[0]! * 0.15);
        ink.slice(1).forEach((value, i) => expect(value).toBeLessThanOrEqual(ink[i]! + 12));
        await screenshot(page, `mraz-${theme}`);
      }
    }
    expect(errors).toEqual([]);
  });
}
