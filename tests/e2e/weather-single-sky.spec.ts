import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * One sky for the whole Počasí page (#256): the page sky under every card, detail cards in the
 * sky's ink, a strip with fixed columns and "Dnes" as the default view. Synthetic clocks only.
 * Opt-in evidence: `HB_WEATHER_SKY_DIR` receives full-page PNGs of the scenes.
 */
const OUT = process.env.HB_WEATHER_SKY_DIR;
/** 21:45 in Prague on a Sunday: the rest of the day would be two columns. */
const LATE = '2026-12-20T20:45:00Z';
const WINTER_NOON = '2026-12-20T11:00:00Z';
const SUMMER_NOON = '2026-07-15T11:00:00Z';

/** scene, clock, current condition, theme of the detail cards on a dark and on a light page */
const SCENES = [
  ['night-grey', '2026-12-20T20:00:00Z', 'overcast', 'dark', 'dark'],
  ['day-grey', WINTER_NOON, 'overcast', 'dark', 'light'],
  ['day-clear', SUMMER_NOON, 'clear', 'dark', 'light'],
  ['night-clear', '2026-12-23T22:00:00Z', 'clear', 'dark', 'dark'],
  ['day-rain', SUMMER_NOON, 'rain', 'dark', 'dark'],
  ['day-fog', WINTER_NOON, 'fog', 'light', 'light'],
  ['day-snow', SUMMER_NOON, 'snow', 'dark', 'light'],
  ['day-storm', SUMMER_NOON, 'thunder', 'dark', 'dark'],
] as const;

type Rgb = [number, number, number];

/** Rendered colours at viewport points, decoded from a screenshot in the page. */
async function pixels(page: Page, points: { x: number; y: number }[]): Promise<Rgb[]> {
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
      const scale = image.width / innerWidth;
      return points.map(({ x, y }) => {
        const [r, g, b] = context.getImageData(
          Math.round(x * scale),
          Math.round(y * scale),
          1,
          1,
        ).data;
        return [r!, g!, b!] as [number, number, number];
      });
    },
    { shot, points },
  );
}

function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
/** Sky colour transitions still running in the page. */
const skyTransitions = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a instanceof CSSTransition)
      .map((a) => (a as CSSTransition).transitionProperty)
      .filter((property) => property.startsWith('--sky-')),
  );
const parseRgb = (color: string) =>
  color
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number) as Rgb;

for (const theme of ['dark', 'light'] as const) {
  test(`Jedna obloha pod celou stránkou, karty v inkoustu oblohy (${theme})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const width = page.viewportSize()!.width;
    for (const [scene, at, sky, onDark, onLight] of SCENES) {
      await page.goto(`/homebrain-pocasi?weatherat=${at}&sky=${sky}&theme=${theme}`);
      const root = page.getByTestId('weather');
      const forecast = page.getByTestId('weather-forecast');
      const pageSky = page.getByTestId('weather-page-sky');
      // Vite loads the weather module lazily. On a busy local server the forecast can mount
      // after the 5 s assertion timeout. Wait for the element separately from the scene check.
      await forecast.waitFor({ state: 'attached', timeout: 20_000 });
      await expect(forecast, scene).toHaveAttribute('data-sky', scene);
      await expect(pageSky).toHaveAttribute('data-sky', scene);
      expect(await pageSky.getAttribute('data-wx-ink'), scene).toBe(
        onDark === onLight ? onDark : null,
      );
      await expect(forecast.getByTestId('weather-sky-moment')).toHaveCount(0);
      await expect(page.locator('.wx-hour-sky')).toHaveCount(0);
      // The sky spans the module: from the hero to the last detail card.
      const [whole, layer, last] = await Promise.all([
        root.boundingBox(),
        pageSky.boundingBox(),
        page.getByTestId('weather-sources').boundingBox(),
      ]);
      expect(layer!.y + layer!.height).toBeGreaterThanOrEqual(last!.y + last!.height);
      // The detail cards take the theme of the sky's ink.
      const details = page.locator('.wx-details');
      const expected = theme === 'dark' ? onDark : onLight;
      // A sky whose ink opposes the page theme also takes the frame around the module, so it is
      // not a dark card on a light page (or a silver one on a dark page).
      if (expected === theme) expect(layer, scene).toEqual(whole);
      else {
        const frame = (await page.locator('main').boundingBox())!;
        expect(layer!.x, `${scene} obloha přes rám`).toBe(frame.x);
        expect(layer!.width, `${scene} obloha přes rám`).toBe(frame.width);
        expect(layer!.y).toBe(frame.y);
        expect(layer!.y + layer!.height).toBe(frame.y + frame.height);
      }
      expect(
        await details.evaluate((el) => getComputedStyle(el).colorScheme),
        `${scene} motiv karet`,
      ).toBe(expected);
      const card = page.getByTestId('weather-station');
      const paint = await card.evaluate((el) => {
        const style = getComputedStyle(el);
        return { background: style.backgroundColor, blur: style.backdropFilter };
      });
      // Glass: a translucent pane of the theme surface with the sky behind it.
      expect(paint.background, scene).toMatch(/rgba\(.+, 0\.78\)|color\(srgb .+ \/ 0\.78\)/);
      expect(paint.blur).toContain('blur');
      // Text against the pixels really painted behind it: heading on the sky, labels on a card.
      await page.evaluate(() => document.fonts.ready);
      // The details follow the 10-day row at once; the forecast's fading tail is not a gap.
      const [daily, title] = await Promise.all([
        page.getByTestId('weather-10d').boundingBox(),
        page.locator('.wx-details-title').boundingBox(),
      ]);
      const gap = title!.y - (daily!.y + daily!.height);
      expect(gap, `${scene} mezera nad Podrobnostmi`).toBeGreaterThanOrEqual(8);
      expect(gap, `${scene} mezera nad Podrobnostmi`).toBeLessThanOrEqual(24);
      // Every probe has to be inside the screenshot: a tall viewport shows the heading without
      // scrolling while the card below it is still off screen.
      await card.locator('.wx-cs').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const probes = await page.evaluate(() => {
        const at = (selector: string) => {
          const el = document.querySelector(selector)!;
          const box = el.getBoundingClientRect();
          return {
            color: getComputedStyle(el).color,
            x: box.left + box.width / 2,
            y: box.top + box.height / 2,
          };
        };
        return [
          at('.wx-details-title'),
          at('[data-testid="weather-station"] .wx-ct'),
          at('[data-testid="weather-station"] .wx-cs'),
          at('[data-testid="weather-station"] .wx-spark-x span'),
        ];
      });
      const hide = await page.addStyleTag({
        content:
          '.wx-details *{-webkit-text-fill-color:transparent!important}.wx-details svg,.wx-spark-dot{visibility:hidden!important}',
      });
      const height = page.viewportSize()!.height;
      for (const probe of probes) {
        expect(probe.y, `${scene} sonda ve výřezu`).toBeGreaterThan(0);
        expect(probe.y, `${scene} sonda ve výřezu`).toBeLessThan(height);
      }
      const behind = await pixels(page, probes);
      await hide.evaluate((el) => el.parentNode!.removeChild(el));
      probes.forEach((probe, i) =>
        expect(
          contrast(parseRgb(probe.color), behind[i]!),
          `${scene} ${theme} text ${i} ${probe.color} na ${behind[i]}`,
        ).toBeGreaterThanOrEqual(4.5),
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      if (OUT) {
        mkdirSync(OUT, { recursive: true });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${OUT}/${scene}-${theme}-${width}.png`,
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
  });
}

test('Výběr okamžiku přebarví celou stránku plynule, bez animace při omezení pohybu', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.goto(`/homebrain-pocasi?weatherat=${WINTER_NOON}&sky=overcast&theme=dark`);
  const root = page.getByTestId('weather');
  const forecast = page.getByTestId('weather-forecast');
  const pageSky = page.getByTestId('weather-page-sky');
  await expect(forecast).toHaveAttribute('data-sky', 'day-grey');
  const transition = await root.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      properties: style.transitionProperty.split(',').map((p) => p.trim()),
      longest: Math.max(...style.transitionDuration.split(',').map((d) => parseFloat(d) * 1000)),
    };
  });
  expect(transition.properties).toEqual(
    expect.arrayContaining(['--sky-a', '--sky-b', '--sky-la', '--sky-lb']),
  );
  expect(transition.longest).toBeGreaterThan(0);
  expect(transition.longest).toBeLessThanOrEqual(600);
  const before = await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--sky-a'));
  // Registered as colours: an unregistered custom property cannot ease, it flips.
  const registered = await page.evaluate(() => {
    try {
      CSS.registerProperty({ name: '--sky-a', syntax: '<color>', inherits: true });
      return false;
    } catch (error) {
      return (error as DOMException).name === 'InvalidModificationError';
    }
  });
  expect(registered).toBe(true);
  // 12:00 in Prague; column 7 is 19:00, after dark. The sky transitions the pick starts are
  // collected from their events in the same round trip, so a busy machine cannot miss them.
  const pick = () =>
    page.evaluate(async () => {
      const started = new Set<string>();
      const note = (event: TransitionEvent) => {
        if (event.propertyName.startsWith('--sky-')) started.add(event.propertyName);
      };
      document.addEventListener('transitionrun', note);
      document.querySelectorAll<HTMLElement>('.wx-hour-column')[7]!.click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      document.removeEventListener('transitionrun', note);
      return [...started];
    });
  expect(await pick()).toEqual(expect.arrayContaining(['--sky-a', '--sky-b']));
  await expect(forecast).toHaveAttribute('data-sky', /^night-/);
  await expect(pageSky).toHaveAttribute('data-sky', /^night-/);
  await expect(page.getByTestId('weather-sky-moment')).toHaveText('Náhled oblohy: dnes 19:00');
  await expect(page.locator('.wx-details')).toHaveAttribute('data-theme', 'dark');
  // The whole page has reached the night palette within the 600 ms budget.
  await page.waitForTimeout(650);
  expect(await skyTransitions(page)).toEqual([]);
  const after = await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--sky-a'));
  expect(after).not.toBe(before);
  // And back to now.
  await page.getByRole('button', { name: 'Zpět na Teď' }).click();
  await expect(pageSky).toHaveAttribute('data-sky', 'day-grey');
  await expect(page.getByTestId('weather-sky-moment')).toHaveCount(0);
  await page.waitForTimeout(650);
  expect(await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--sky-a'))).toBe(
    before,
  );

  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  expect(await pick()).toEqual([]);
  expect(await skyTransitions(page)).toEqual([]);
  await expect(pageSky).toHaveAttribute('data-sky', /^night-/);
  expect(await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--sky-a'))).toBe(after);
});

test('„Dnes“ v 10 dnech je příštích 24 h a sloupec pásu má pevnou šířku', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto(`/homebrain-pocasi?weatherat=${LATE}&sky=overcast&theme=dark`);
    const hourly = page.getByTestId('weather-hourly');
    const days = page.getByTestId('weather-10d').getByRole('button');
    const columns = hourly.locator('.wx-hour-column');
    const strip = () =>
      hourly.evaluate((el) => {
        const cols = Array.from(el.querySelectorAll('.wx-hour-column'), (col) =>
          col.getBoundingClientRect(),
        );
        const tiles = Array.from(el.querySelectorAll('.wx-hour-tile'), (tile) =>
          tile.getBoundingClientRect(),
        );
        return {
          title: el.querySelector('.wx-ct')!.textContent,
          times: Array.from(el.querySelectorAll('.wx-hour-time'), (time) => time.textContent),
          widths: [...new Set(cols.map((col) => Math.round(col.width * 10) / 10))],
          widest: Math.max(...tiles.map((tile) => tile.width)),
          card: el.getBoundingClientRect().width,
        };
      });
    await expect(days.first()).toHaveText('Dnes');
    // The section headings and the frame of the pressed day start on one line.
    const lefts = await page.evaluate(() => {
      const text = (selector: string) => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector(selector)!);
        return range.getBoundingClientRect().left;
      };
      return [
        text('.wx-hour-card .wx-ct'),
        text('.wx-daily .wx-ct'),
        text('.wx-details-title'),
        document.querySelector('.wx-day')!.getBoundingClientRect().left,
      ];
    });
    expect(Math.max(...lefts) - Math.min(...lefts), `levé hrany ${lefts}`).toBeLessThan(1);
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');
    await days.first().click();
    await expect(columns).toHaveCount(24);
    const today = await strip();
    expect(today.title).toBe('Po hodinách · příštích 24 h');
    expect(today.times.slice(0, 4)).toEqual(['Teď', '22', '23', 'Po']);
    expect(today.widths).toHaveLength(1);
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('weather-sky-moment')).toHaveCount(0);
    // The trend in the hero is the station's now, like the rest of the hero.
    await expect(page.getByTestId('weather-hero')).toContainText(/Otepluje se|Ochlazuje se/);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: `${OUT}/vyber-dnes-${width}.png`, animations: 'disabled' });
    }

    await days.nth(1).click();
    await expect(days.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(days.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(columns).toHaveCount(24);
    const monday = await strip();
    expect(monday.title).toBe('Po hodinách · pondělí 21. 12.');
    expect(monday.times).toEqual(Array.from({ length: 24 }, (_, hour) => String(hour)));
    expect(monday.widths).toEqual(today.widths);
    await expect(page.getByTestId('weather-sky-moment')).toHaveText('Náhled oblohy: zítra 12:00');
    // No mega-column: a tile never grows beyond one step of the strip.
    for (const view of [today, monday]) {
      expect(view.widest).toBeLessThanOrEqual(view.widths[0]!);
      expect(view.widths[0]!).toBeLessThanOrEqual(width === 390 ? 62 : view.card / 24);
    }
    if (OUT)
      await page.screenshot({ path: `${OUT}/vyber-po-${width}.png`, animations: 'disabled' });

    await days.first().click();
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');
    expect((await strip()).title).toBe('Po hodinách · příštích 24 h');
  }
});

test('Krátký pás se neroztahuje: méně hodin zůstane vlevo', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto(`/homebrain-pocasi?weatherat=${LATE}&sky=overcast&theme=dark`);
  const hourly = page.getByTestId('weather-hourly');
  const full = (await hourly.locator('.wx-hour-column').first().boundingBox())!.width;
  // Keep only two columns, as a horizon that ends early would.
  const short = await hourly.evaluate((el) => {
    const track = el.querySelector<HTMLElement>('.wx-hour-track')!;
    Array.from(track.querySelectorAll('.wx-hour-column'))
      .slice(2)
      .forEach((col) => col.remove());
    track.style.setProperty('--wx-hour-count', '2');
    const cols = Array.from(track.querySelectorAll('.wx-hour-column'), (col) =>
      col.getBoundingClientRect(),
    );
    return {
      widths: cols.map((col) => col.width),
      right: cols[1]!.right - el.getBoundingClientRect().left,
      card: el.getBoundingClientRect().width,
    };
  });
  expect(short.widths[0]).toBeCloseTo(full, 1);
  expect(short.widths[1]).toBeCloseTo(full, 1);
  expect(short.right).toBeLessThan(short.card / 4);
});
