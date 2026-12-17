/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';

/** Ambient kiosk for the wall tablet (#38): orientation, night, stale data, role-safe content. */
test.describe('Dnes – nástěnný kiosk', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright vyžaduje destrukturaci fixtures
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Kiosk e2e běží jednou v projektu desktop');
  });

  test('samostatný panel /homebrain-kiosk vždy zobrazí jen Dnes v kiosku', async ({ page }) => {
    for (const path of ['/homebrain-kiosk', '/homebrain-kiosk/wine']) {
      await page.goto(path);
      await expect(page.getByTestId('today')).toBeVisible();
      await expect(page.locator('.hb-shell')).toHaveAttribute('data-kiosk', 'true');
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.locator('.hb-topbar')).toHaveCount(0);
    }
  });

  async function open(page: Page, query: string) {
    await page.goto(`/homebrain-dnes?kiosk=1&${query}`);
    await expect(page.getByTestId('today')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
  }

  /** Everything fits the screen: no scroll and nothing hidden under the bottom edge. */
  async function assertFits(page: Page) {
    const result = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      w: innerWidth,
      h: innerHeight,
      clipped: Array.from(document.querySelectorAll('.today-content *'))
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.bottom > innerHeight || box.right > innerWidth;
        })
        .map((el) => el.className),
    }));
    expect(result.scrollW).toBe(result.w);
    expect(result.scrollH).toBeLessThanOrEqual(result.h);
    expect(result.clipped).toEqual([]);
  }

  async function minFontPx(page: Page) {
    return page.evaluate(() =>
      Math.min(
        ...Array.from(document.querySelectorAll('.today-content *'))
          .filter((el) => el.getClientRects().length > 0)
          .filter((el) =>
            Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim()),
          )
          .map((el) => parseFloat(getComputedStyle(el).fontSize)),
      ),
    );
  }

  async function noHealthData(page: Page) {
    const text = await page.getByTestId('today').innerText();
    expect(text).not.toMatch(/léky|Zdraví/i);
  }

  test.describe('na šířku 1280×800', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    for (const state of ['a', 'b', 'c'] as const) {
      test(`stav ${state} – vejde se, bez zdravotních dat`, async ({ page }) => {
        await open(page, `state=${state}`);
        await expect(page.getByTestId('today')).toHaveAttribute('data-orientation', 'landscape');
        await expect(page.getByTestId('ambient-sky')).toBeVisible();
        await assertFits(page);
        expect(await minFontPx(page)).toBeGreaterThanOrEqual(16);
        await noHealthData(page);
      });
    }

    test('čerstvá data – tichý stav „Aktuální“', async ({ page }) => {
      await open(page, 'state=a');
      const pill = page.getByTestId('ha-freshness');
      await expect(pill).toHaveText('Aktuální');
      await expect(pill).toHaveAttribute('data-freshness', 'fresh');
      await expect(page.getByTestId('today')).toHaveAttribute('data-freshness', 'fresh');
    });

    test('zastaralá data – viditelně označená a ztlumená', async ({ page }) => {
      await open(page, 'state=a&ha_age=900');
      const pill = page.getByTestId('ha-freshness');
      await expect(pill).toHaveText('Data nejsou aktuální · před 15 min');
      await expect(page.getByTestId('today')).toHaveClass(/today-stale/);
      const opacity = await page
        .locator('.today-temperature')
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(opacity).toBeLessThan(0.6);
      // The clock is local and stays at full brightness.
      const clock = await page
        .getByTestId('today-clock')
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(clock).toBe(1);
      await assertFits(page);
    });

    test('bez spojení – stav nekonkuruje kritické výstraze', async ({ page }) => {
      await open(page, 'state=c');
      await expect(page.getByTestId('ha-freshness')).toHaveText(/^Bez spojení s domácností/);
      await expect(page.getByTestId('hero-signal')).toHaveAttribute('data-severity', 'critical');
      await assertFits(page);
    });

    test('noc 22–6 h – jen hodiny, teplota a zítřek, žádný pohyb', async ({ page }) => {
      await open(page, 'state=a-night');
      const today = page.getByTestId('today');
      await expect(today).toHaveAttribute('data-night', 'true');
      await expect(page.getByTestId('signal-card')).toHaveCount(0);
      await expect(page.getByTestId('ribbon-card')).toHaveCount(0);
      await expect(page.locator('.today-tomorrow')).toBeVisible();
      const running = await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (a) =>
                a.playState === 'running' &&
                (a as CSSAnimation).animationName?.startsWith('today-drift'),
            ).length,
      );
      expect(running).toBe(0);
      const overlay = await page
        .locator('.today-night-overlay')
        .evaluate((el) => getComputedStyle(el).opacity);
      expect(Number(overlay)).toBeGreaterThan(0);
      // Night clock is centred (calm composition).
      const box = (await page.getByTestId('today-clock').boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(40);
      await assertFits(page);
    });

    test('noční hodiny lze nastavit nebo vypnout v URL', async ({ page }) => {
      await open(page, 'state=a-night&night=off');
      await expect(page.getByTestId('today')).toHaveAttribute('data-night', 'false');
      await open(page, 'state=a-night&night=23:30-6');
      await expect(page.getByTestId('today')).toHaveAttribute('data-night', 'false');
      await open(page, 'state=a-night&night=21-7');
      await expect(page.getByTestId('today')).toHaveAttribute('data-night', 'true');
    });
  });

  test.describe('na výšku 800×1280', () => {
    test.use({ viewport: { width: 800, height: 1280 } });

    for (const state of ['a', 'b', 'c'] as const) {
      test(`stav ${state} – portrét se vejde`, async ({ page }) => {
        await open(page, `state=${state}`);
        await expect(page.getByTestId('today')).toHaveAttribute('data-orientation', 'portrait');
        await expect(page.getByTestId('today')).toHaveClass(/today-portrait/);
        // The sun arc would cross the stacked clock and temperature.
        await expect(page.locator('.today-sun-band')).toHaveCount(0);
        await assertFits(page);
        expect(await minFontPx(page)).toBeGreaterThanOrEqual(16);
        await noHealthData(page);
      });
    }

    test('klidný den – velké hodiny nahoře, obsah vyplní výšku', async ({ page }) => {
      await open(page, 'state=a');
      const clock = (await page.getByTestId('today-clock').boundingBox())!;
      expect(clock.height).toBeGreaterThan(200);
      expect(Math.abs(clock.x + clock.width / 2 - 400)).toBeLessThan(30);
      const ribbon = (await page.getByTestId('ribbon-card').boundingBox())!;
      expect(ribbon.y).toBeGreaterThan(clock.y + clock.height);
    });

    test('noc na výšku', async ({ page }) => {
      await open(page, 'state=a-night');
      await expect(page.getByTestId('today')).toHaveAttribute('data-night', 'true');
      await assertFits(page);
    });
  });
});

/**
 * Kiosk responsiveness (narrow phone → wide wall screen): geometry only, at times when the bold
 * „now“ label sits next to a fixed hour (8:55, 11:40, 17:55) and at the fixture time (10:40).
 * Portrait screens under 800 px also hold the whole page without scrolling, in the calm (a),
 * busy (b) and critical (c) state.
 */
test.describe('Dnes – kiosk na úzkých i širokých displejích', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright vyžaduje destrukturaci fixtures
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Vlastní velikosti viewportu');
  });

  type Overlap = { a: string; b: string };
  /** Layout problems on the page: overlapping text lines, boxes, clipped text, the clock. */
  function inspect() {
    const viewport = { w: innerWidth, h: innerHeight };
    const root = document.querySelector('.today-content')!;
    type Box = { name: string; r: DOMRect; el?: Element };
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).join('.')}`;
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      return el.getClientRects().length > 0 && style.visibility !== 'hidden';
    };
    const hits = (a: DOMRect, b: DOMRect, tolerance = 1) =>
      a.left < b.right - tolerance &&
      b.left < a.right - tolerance &&
      a.top < b.bottom - tolerance &&
      b.top < a.bottom - tolerance;
    const pairs = (boxes: Box[]) => {
      const found: { a: string; b: string }[] = [];
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          // A container and its own child (home row → tile) are nesting, not a collision.
          const nested = a.el && b.el && (a.el.contains(b.el) || b.el.contains(a.el));
          if (!nested && hits(a.r, b.r)) found.push({ a: a.name, b: b.name });
        }),
      );
      return found;
    };
    // Every rendered text line (per text node, per line box).
    const lines: Box[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.textContent?.trim() || !(parent instanceof HTMLElement) || !visible(parent))
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // Glyphs stay within the em box. The line's content area (~1.2 em of Inter) is taller: for
      // a 220 px clock it reaches into the temperature below although no glyphs touch.
      const em = parseFloat(getComputedStyle(parent).fontSize);
      for (const line of Array.from(range.getClientRects())) {
        if (line.width <= 0) continue;
        const inset = Math.max(0, (line.height - em) / 2);
        const r = new DOMRect(line.x, line.y + inset, line.width, line.height - 2 * inset);
        lines.push({ name: `${name(parent)} „${node.textContent}“`, r });
      }
    }
    const boxes = (selector: string) =>
      Array.from(root.querySelectorAll(selector))
        .filter(visible)
        .map((el) => ({ name: name(el), r: el.getBoundingClientRect(), el }));
    // Text nodes of one element touch on the same line („10“ „:“ „40“), they never overlap.
    const textOverlaps = pairs(lines);
    const blocks = [
      ...boxes(':scope > :not(.today-hero)'),
      ...boxes('.today-hero > :not(.today-sun-band)'),
      ...boxes('.today-home-tile'),
      ...boxes('.hb-presence-person'),
      ...boxes('.today-chips > *'),
      ...boxes('.today-cards > *'),
    ];
    const blockOverlaps = pairs(blocks);
    const clipped = Array.from(root.querySelectorAll<HTMLElement>('*'))
      .filter(visible)
      .filter((el) =>
        Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim()),
      )
      .filter((el) => getComputedStyle(el).overflowX !== 'visible')
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map(name);
    const outside = lines
      .filter(({ r }) => r.left < 0 || r.right > viewport.w + 0.5)
      .map(({ name }) => name);
    const clockRange = document.createRange();
    clockRange.selectNodeContents(document.querySelector('[data-testid="today-clock"]')!);
    const clock = clockRange.getBoundingClientRect();
    const header = document.querySelector('.today-header')?.getBoundingClientRect();
    return {
      viewport,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      // A forecast slot needs its hour label: visible, or hidden right next to „now“ (≤ 1 h).
      slotsWithoutLabel: Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid="ribbon-hourly"]'),
      )
        .filter(visible)
        .filter((slot) => {
          const tick = document.querySelector<HTMLElement>(
            `[data-testid="ribbon-tick"][data-hour="${slot.dataset.hour}"]`,
          );
          const [hours, minutes] = (document.querySelector('.hb-ribbon-current')?.textContent ?? '')
            .split(':')
            .map(Number);
          const now = (hours ?? NaN) + (minutes ?? NaN) / 60;
          return (!tick || !visible(tick)) && !(Math.abs(Number(slot.dataset.hour) - now) <= 1);
        })
        .map((slot) => slot.dataset.hour),
      clock: { left: clock.left, right: clock.right, top: clock.top, bottom: clock.bottom },
      clockUnderHeader: !header || clock.top >= header.bottom - 1,
      textOverlaps,
      blockOverlaps,
      clipped,
      outside,
      ticks: Array.from(document.querySelectorAll<HTMLElement>('[data-testid="ribbon-tick"]'))
        .filter(visible)
        .map((el) => el.textContent),
    };
  }

  const viewports = [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
  ];
  for (const viewport of viewports) {
    test(`${viewport.width}×${viewport.height} – hodiny, osa, předpověď a karty bez kolizí`, async ({
      page,
    }) => {
      // Four page loads per viewport.
      test.setTimeout(120_000);
      await page.setViewportSize(viewport);
      for (const at of ['08:55', '10:40', '11:40', '17:55']) {
        await page.goto(`/homebrain-dnes?kiosk=1&state=a&at=${at}`);
        const clock = page.getByTestId('today-clock');
        await expect(clock).toHaveText(at);
        await page.evaluate(() => document.fonts.ready);
        // The ribbon measures its labels after layout (ResizeObserver, fonts).
        await expect
          .poll(() => page.evaluate(inspect), { message: `${at}: ${viewport.width} px` })
          .toMatchObject({
            textOverlaps: [] as Overlap[],
            blockOverlaps: [] as Overlap[],
            clipped: [],
            outside: [],
            clockUnderHeader: true,
            slotsWithoutLabel: [],
          });
        const result = await page.evaluate(inspect);
        expect(result.scrollW, `${at}: vodorovný posuvník`).toBe(viewport.width);
        if (viewport.width < 800)
          expect(result.scrollH, `${at}: svislý posuvník`).toBeLessThanOrEqual(viewport.height);
        expect(result.clock.left, `${at}: hodiny vlevo`).toBeGreaterThanOrEqual(8);
        expect(result.clock.right, `${at}: hodiny vpravo`).toBeLessThanOrEqual(viewport.width - 8);
        // The hour labels thin out but never vanish.
        expect(result.ticks.length, `${at}: popisky osy`).toBeGreaterThanOrEqual(2);
        await expect(page.getByTestId('ribbon-hourly').first()).toBeVisible();
      }
    });
  }

  // Busy (b) and critical (c) day on the narrow portrait screens.
  for (const viewport of viewports.filter(({ width }) => width < 800)) {
    for (const state of ['b', 'c'] as const) {
      test(`${viewport.width}×${viewport.height} – stav ${state} bez kolizí a bez posuvníku`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(`/homebrain-dnes?kiosk=1&state=${state}`);
        await expect(page.getByTestId('today')).toHaveAttribute('data-orientation', 'portrait');
        await expect(page.getByTestId('hero-signal')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect
          .poll(() => page.evaluate(inspect), { message: `${state}: ${viewport.width} px` })
          .toMatchObject({
            textOverlaps: [] as Overlap[],
            blockOverlaps: [] as Overlap[],
            clipped: [],
            outside: [],
            clockUnderHeader: true,
            slotsWithoutLabel: [],
          });
        const result = await page.evaluate(inspect);
        expect(result.scrollW, 'vodorovný posuvník').toBe(viewport.width);
        expect(result.scrollH, 'svislý posuvník').toBeLessThanOrEqual(viewport.height);
        expect(result.clock.left, 'hodiny vlevo').toBeGreaterThanOrEqual(8);
        expect(result.clock.right, 'hodiny vpravo').toBeLessThanOrEqual(viewport.width - 8);
        // Next to „now“ a 320 px ribbon keeps a single fixed hour label.
        expect(result.ticks.length, 'popisky osy').toBeGreaterThanOrEqual(1);
        // The alert and the ribbon are on the screen, not under its bottom edge.
        for (const id of ['hero-signal', 'ribbon-card']) {
          const box = (await page.getByTestId(id).boundingBox())!;
          expect(box.y + box.height, id).toBeLessThanOrEqual(viewport.height);
        }
      });
    }
  }
});

test.describe('Škola na Dnes, ne na kiosku', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright vyžaduje destrukturaci fixtures
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Vlastní velikosti viewportu');
  });

  test('kuchyňský kiosk školu neukazuje (rozhodnutí vlastníka)', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 1280 });
    await page.clock.setFixedTime(new Date('2026-11-23T14:00:00+01:00'));
    await page.goto('/homebrain-kuchyn?skola=full&role=kiosk');
    await page.getByRole('radio', { name: 'Vaření', exact: true }).click();
    await expect(page.getByTestId('school-lunch')).toHaveCount(0);
  });

  for (const viewport of [
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
  ]) {
    test(`Kiosk ${viewport.width} px školu neukazuje`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/homebrain-dnes?state=b&skola=full&role=kiosk&kiosk=1');
      await expect(page.locator('.hb-today')).toBeVisible();
      await expect(page.getByTestId('today-school')).toHaveCount(0);
    });
  }

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
  ]) {
    test(`Dnes ${viewport.width} px zobrazí školní údaje`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/homebrain-dnes?state=b&skola=full&role=adult');
      const school = page.getByTestId('today-school');
      await expect(school).toBeVisible();
      await expect(school.getByRole('heading', { name: 'Škola' })).toBeVisible();
      await expect(school.getByTestId('school-lunch')).toHaveText(
        /^K obědu: .+ · polévka [a-zěščřžýáíéůú]/,
      );
      await expect(school.getByTestId('school-when')).toHaveText(['Dnes', 'Zítra', 'Dále']);
      await expect(school.getByTestId('school-event')).toHaveText([
        'Školní výstava',
        '4. třída – divadlo',
      ]);
      await expect(school.getByTestId('school-date')).toHaveText(
        /^(po|út|st|čt|pá|so|ne) \d+\. \d+\. · Třídní schůzky$/,
      );
      await expect(school.getByText(/^načteno (dnes|\d+\. \d+\.) \d+:\d\d$/)).toBeVisible();
      await expect(school.getByText(/9. ročník/)).toHaveCount(0);
      const box = (await school.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(await school.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    });
  }
});
