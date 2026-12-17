import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/** Local, opt-in evidence for the unified sky. CI keeps all pixel probes in memory. */
const OUT = process.env.HB_WEATHER_UNIFIED_DIR;
const SCENARIOS = ['den', 'vecer', 'tmavy', 'snih', 'vyber', 'posun'];
const NIGHT = '2026-06-21T23:00:00Z';
const LOW = '2026-10-31T14:30:00Z';

const GROUPS = [
  { sky: 'clear', group: 'clear', file: 'sky-light-clear' },
  { sky: 'partly', group: 'partly', file: 'sky-light-partly' },
  { sky: 'fog', group: 'fog', file: 'sky-light-grey' },
  { sky: 'cloudy', group: 'grey', file: 'sky-light-grey' },
  { sky: 'rain', group: 'rain', file: 'sky-light-rain' },
  { sky: 'thunder', group: 'storm', file: 'sky-light-storm' },
  { sky: 'snow', group: 'snow', file: null },
] as const;

type ProbeResult = {
  group: string;
  width: number;
  text: string;
  part: string;
  x: number;
  y: number;
  p10: number;
  p90: number;
  line: number;
  ratio: number;
  min: number;
  large: boolean;
  color: string;
};

test('Počasí: fotka oblohy ve světlém dni, jinak dnešní přechod', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  // Include cold Vite navigation and screenshots on the shared runner.
  test.setTimeout(480_000);
  const results: ProbeResult[] = [];

  for (const width of [390, 1440] as const) {
    const height = width === 390 ? 844 : 900;
    await page.setViewportSize({ width, height });
    for (const row of GROUPS) {
      await openSky(page, { theme: 'light', sky: row.sky, colorScheme: 'light' });
      const hero = page.getByTestId('weather-hero');
      await expect(hero).toHaveAttribute('data-sky', `day-${row.group}`);
      await expect(hero).toHaveAttribute('data-wx-bright', 'true');
      const aspect = await skyAspect(page);
      if (width === 390 && row.file) expect(aspect, `${row.group} 390`).toBeLessThan(1);
      if (width === 1440) expect(aspect, `${row.group} 1440`).toBeGreaterThanOrEqual(1);
      const bg = await beforeImage(page);
      const expected = row.group === 'partly' && aspect < 1 ? 'sky-light-partly-mobile' : row.file;
      if (expected) {
        expect(bg, row.group).toContain(expected);
        expect(bg).toMatch(/^url\("[^"]+"\)$/);
        await expectPhotoLayers(page, width === 390);
        const summary = hero.locator('.wx-hero-summary');
        const darkScrim = row.group === 'rain' || row.group === 'storm';
        await expect(summary).toHaveCSS('--wx-scrim-alpha', darkScrim ? '.66' : '.48');
        if (expected === 'sky-light-partly') expect(bg).not.toContain('sky-light-partly-mobile');
        if (row.group === 'clear' || row.group === 'partly') {
          const position = await page
            .locator('.wx-sky')
            .evaluate((el) => getComputedStyle(el, '::before').backgroundPosition);
          const horizontal = expected === 'sky-light-partly-mobile' ? '0%' : '50%';
          expect(position, `${row.group} ${width}`).toBe(`${horizontal} 0%`);
        }
        expect(await naturalWidth(page, bg)).toBeGreaterThan(0);
      } else {
        expect(bg).not.toContain('sky-light');
        expect(await paintedBackground(page)).not.toContain('sky-light');
        await expect(hero.locator('.wx-hero-summary')).toHaveCSS('display', 'block');
      }
      results.push(...(await measure(page, row.group, width)));
      results.push(...(await measure(page, row.group, width, true)));
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openSky(page, { theme: 'dark', sky: 'clear', colorScheme: 'dark' });
  const dark = page.getByTestId('weather-hero');
  await expect(dark).toHaveAttribute('data-sky', 'day-clear');
  expect(await beforeImage(page)).not.toContain('sky-light');
  expect(await paintedBackground(page)).not.toContain('sky-light');
  await expect(dark.locator('.wx-hero-summary')).toHaveCSS('display', 'block');
  results.push(...(await measure(page, 'dark', 1440)));

  await openSky(page, { theme: 'light', sky: 'clear', at: NIGHT, colorScheme: 'light' });
  await expect(page.getByTestId('weather-hero')).toHaveAttribute('data-sky', 'night-clear');
  await expect(page.getByTestId('weather-hero')).not.toHaveAttribute('data-wx-bright');
  expect(await paintedBackground(page)).not.toContain('sky-light');

  await openSky(page, { theme: 'light', sky: 'clear', at: LOW, colorScheme: 'light' });
  await expect(page.getByTestId('weather-hero')).toHaveAttribute('data-sky', 'low-clear');
  expect(await paintedBackground(page)).not.toContain('sky-light');

  await openSky(page, { theme: 'system', sky: 'partly', colorScheme: 'light' });
  await expect(page.locator('.hb-shell')).toHaveAttribute('data-theme', 'system');
  const systemLight = await beforeImage(page);
  expect(systemLight).toContain('sky-light-partly');
  expect(await naturalWidth(page, systemLight)).toBeGreaterThan(0);

  await openSky(page, { theme: 'system', sky: 'partly', colorScheme: 'dark' });
  expect(await paintedBackground(page)).not.toContain('sky-light');

  // A missing file exposes the gradient, and reduced transparency makes the scrim solid.
  const stormAsset = '**/sky-light-storm.webp*';
  await page.route(stormAsset, (route) =>
    route.request().resourceType() === 'image' ? route.abort() : route.fallback(),
  );
  await Promise.all([
    page.waitForEvent(
      'requestfailed',
      (request) =>
        request.resourceType() === 'image' && request.url().includes('sky-light-storm.webp'),
    ),
    openSky(page, { theme: 'light', sky: 'thunder', colorScheme: 'light' }),
  ]);
  await expect(page.locator('.wx-sky')).toHaveCSS('background-image', /^linear-gradient/);
  results.push(...(await measure(page, 'storm-bez-fotky', 1440)));

  await page.unroute(stormAsset);
  await openSky(page, { theme: 'light', sky: 'thunder', colorScheme: 'light' });
  expect(await naturalWidth(page, await beforeImage(page))).toBeGreaterThan(0);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: 'light' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-reduced-transparency', value: 'reduce' },
    ],
  });
  expect(
    await page.evaluate(() => matchMedia('(prefers-reduced-transparency:reduce)').matches),
  ).toBe(true);
  const scrim = page.locator('.wx-sky > .wx-glass');
  await expect(scrim).toHaveCSS('background-color', 'rgb(10, 20, 36)');
  await expect(scrim).toHaveCSS('backdrop-filter', 'none');
  results.push(...(await measure(page, 'storm-omezená-průhlednost', 1440)));
  await cdp.detach();

  const failed = results.filter((r) => r.ratio < r.min);
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
});

/** Exercise the real composite, including the photo animation, secondary ink and night columns. */
test('Fog stays readable through winter afternoons and daylight', async ({ page }) => {
  test.setTimeout(180_000);
  const width = page.viewportSize()!.width;
  const results: ProbeResult[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
    for (const [phase, sky, at] of [
      ['day', 'fog', '2026-06-21T11:00:00Z'],
      ['low', 'fog', '2026-12-17T13:00:00Z'],
      ['low', 'overcast', '2026-12-17T13:00:00Z'],
    ] as const) {
      const group = sky === 'fog' ? 'fog' : 'grey';
      const scene = `${phase}-${group}`;
      const block = page.getByTestId('weather-forecast');
      await page.goto(`/homebrain-pocasi?weatherat=${at}&sky=${sky}&theme=${theme}`);
      await expect(block).toHaveAttribute('data-sky', scene);
      await expect(page.getByTestId('weather-hero')).toHaveAttribute('data-sky', scene);
      await expect(block.locator('.wx-hour-column').first()).toHaveAttribute('data-sky', scene);
      await page.evaluate(() => document.fonts.ready);
      const bg = await beforeImage(page);
      if (theme === 'light') {
        expect(bg).toContain('sky-light-grey');
        expect(await naturalWidth(page, bg)).toBeGreaterThan(0);
        const opacity = await page.locator('.wx-sky').evaluate(async (el) => {
          await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
          return Number(getComputedStyle(el, '::before').opacity);
        });
        expect(opacity).toBe(group === 'fog' ? 0.22 : 1);
      } else {
        expect(bg).toBe('none');
      }
      const label = `${theme}-${scene}`;
      if (OUT && group === 'fog') {
        mkdirSync(OUT, { recursive: true });
        await page.screenshot({ path: `${OUT}/${label}-${width}.png`, animations: 'disabled' });
      }
      results.push(...(await measure(page, label, width)));
      const rows = await measure(page, label, width, true);
      for (const part of ['souhrn', 'hodiny', 'teploty', 'detail', 'dny'])
        expect(
          rows.some((r) => r.part === part),
          `${label} ${part}`,
        ).toBe(true);
      if (scene === 'low-fog') expect(rows.some((r) => r.part === 'noční ikona')).toBe(true);
      results.push(...rows);
    }
  }
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/fog-contrast-${width}.json`, JSON.stringify(results, null, 2) + '\n');
  }
  const failed = results.filter((r) => r.ratio < r.min);
  expect(failed, JSON.stringify(failed.slice(0, 12))).toEqual([]);
});

test('Světlá mlha má na mobilu zřetelně světlejší horní okraj', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-s21', 'měření na šířce 390 px');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-pocasi?weatherat=2026-12-17T13:00:00Z&sky=fog&theme=light');
  const block = page.getByTestId('weather-forecast');
  await expect(block).toHaveAttribute('data-sky', 'low-fog');
  expect(await naturalWidth(page, await beforeImage(page))).toBeGreaterThan(0);
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: `${OUT}/light-low-fog-390.png`, animations: 'disabled' });
  }
  const png = await block.screenshot({
    scale: 'css',
    animations: 'disabled',
    style: staticShell + '.wx-forecast > :not(.wx-sky){visibility:hidden!important}',
  });
  const { w, data } = decodePng(png)!;
  // Sample two 16px strips inside the hero, clear of the rounded corners and the card edge.
  const band = (y: number) => {
    let sum = 0;
    for (let row = y; row < y + 16; row++)
      for (let x = 24; x < w - 24; x++) {
        const i = (row * w + x) * 4;
        sum += luminance({ r: data[i]!, g: data[i + 1]!, b: data[i + 2]! });
      }
    return sum / (16 * (w - 48));
  };
  const top = band(4);
  const bottom = band(174);
  const gain = top / bottom - 1;
  if (OUT) writeFileSync(`${OUT}/fog-gradient-390.json`, JSON.stringify({ top, bottom, gain }));
  expect(gain).toBeGreaterThanOrEqual(0.25);
  expect(gain).toBeLessThanOrEqual(0.3);
});

async function openSky(
  page: Page,
  opts: { theme: string; sky: string; at?: string; colorScheme: 'light' | 'dark' },
) {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: opts.colorScheme });
  const q = new URLSearchParams({ theme: opts.theme, sky: opts.sky });
  if (opts.at) q.set('skyat', opts.at);
  await page.goto(`/homebrain-pocasi?${q}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('weather-now-temp')).toBeVisible();
  await expect(page.locator('.hb-shell')).toHaveAttribute(
    'data-theme',
    opts.theme === 'system' ? 'system' : opts.theme === 'light' ? 'light' : 'dark',
  );
  await page.evaluate(() => document.fonts.ready);
}

async function skyAspect(page: Page): Promise<number> {
  const box = await page.locator('[data-testid="weather-forecast"] .wx-sky').boundingBox();
  expect(box?.height ?? 0).toBeGreaterThan(80);
  return box!.width / box!.height;
}

async function beforeImage(page: Page): Promise<string> {
  return page.locator('.wx-sky').evaluate((el) => getComputedStyle(el, '::before').backgroundImage);
}

async function paintedBackground(page: Page): Promise<string> {
  return page.locator('.wx-sky').evaluate((el) => {
    const hero = el.parentElement!;
    return [
      getComputedStyle(el, '::before').backgroundImage,
      getComputedStyle(el).backgroundImage,
      getComputedStyle(hero).backgroundImage,
    ].join(' ');
  });
}

async function naturalWidth(page: Page, background: string): Promise<number> {
  const url = firstUrl(background);
  expect(url, background).toBeTruthy();
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img.naturalWidth;
  }, url!);
}

function firstUrl(background: string): string | null {
  const match = /url\((?:"([^"]+)"|'([^']+)'|([^)]+))\)/.exec(background);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

/** Check the photo layers and the scrim layout at each breakpoint. */
async function expectPhotoLayers(page: Page, narrow: boolean) {
  const hero = page.getByTestId('weather-hero');
  const summary = hero.locator('.wx-hero-summary');
  const sky = page.locator('.wx-sky');
  await expect(summary).toHaveCSS('display', 'block');
  const bounds = await summary.boundingBox();
  const heroBounds = await hero.boundingBox();
  expect(bounds!.width).toBeLessThan(heroBounds!.width);
  expect(bounds!.height).toBeLessThan(heroBounds!.height);
  const overlay = await sky.evaluate((el) => getComputedStyle(el, '::after').content);
  expect(overlay).toBe('none');
  const photo = await sky.boundingBox();
  const block = await page.getByTestId('weather-forecast').boundingBox();
  expect(photo).toEqual(block);
  if (narrow) expect(bounds!.y - photo!.y).toBeGreaterThan(60);
  const first = page.locator('.wx-hour-column').first();
  await expect(first).toHaveAttribute('data-sky', (await hero.getAttribute('data-sky'))!);
  await expect(page.locator('.wx-hour-sky')).toHaveCSS(
    'background-image',
    /^linear-gradient\(90deg, rgba\(0, 0, 0, 0\)/,
  );
}

/** The block is taller than the phone. Keep the sticky shell out of locator captures only. */
const staticShell = '.hb-topbar { position: static !important }';

test('Počasí: obloha zůstává plná až pod poslední řádek deseti dnů', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/homebrain-pocasi?weatherat=2026-12-23T22:00:00Z&sky=clear&theme=light');
  const block = page.getByTestId('weather-forecast');
  const sky = block.locator('.wx-sky');
  const days = block.locator('.wx-days');
  await expect(block).toHaveAttribute('data-sky', 'night-clear');
  await expect(days.locator('.wx-day')).toHaveCount(10);
  await page.evaluate(() => document.fonts.ready);
  const layer = (await sky.boundingBox())!;
  const row = (await days.boundingBox())!;
  expect(layer.y).toBeLessThanOrEqual(row.y);
  expect(layer.y + layer.height).toBeGreaterThanOrEqual(row.y + row.height);
  // A full-height element can still fade behind the tiles. Check its rendered mask stop too.
  const mask = await sky.evaluate((el) => getComputedStyle(el).maskImage);
  const fade = Number(mask.match(/calc\(100% - ([\d.]+)px\)/)?.[1]);
  expect(fade, mask).toBeGreaterThanOrEqual(80);
  expect(layer.y + layer.height - fade).toBeGreaterThanOrEqual(row.y + row.height);
  if (page.viewportSize()!.width <= 760)
    await expect(days).toHaveCSS('mask-image', /^linear-gradient/);
});

test('Teď a dál: souvislá obloha a kontrast každého řádku', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  test.setTimeout(480_000);
  if (OUT) mkdirSync(OUT, { recursive: true });
  const results: ProbeResult[] = [];
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const group of SCENARIOS) {
      const theme = group === 'tmavy' ? 'dark' : 'light';
      const weather = group === 'vecer' ? 'evening' : group === 'snih' ? 'snow' : 'unified';
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await page.goto(
        `/homebrain-pocasi?weather=${weather}&theme=${theme}${width === 1280 ? '&kiosk=1' : ''}`,
      );
      const block = page.getByTestId('weather-forecast');
      const scroll = block.getByTestId('weather-hour-scroll');
      const sky = scroll.locator('.wx-hour-sky');
      const columns = scroll.locator('.wx-hour-column');
      const hero = block.getByTestId('weather-hero');
      await expect(scroll.getByRole('button')).toHaveCount(24);
      await expect(columns.first()).toHaveAttribute(
        'data-sky',
        (await hero.getAttribute('data-sky'))!,
      );
      if (group === 'den') {
        await expect(hero.getByTestId('weather-hero-sentence')).toHaveText(
          'Jasno. Kolem 19 h bouřky.',
        );
        await expect(hero.getByTestId('weather-alert-banner')).toContainText('Bouřky');
        await expect(block.getByTestId('weather-hour-summary')).toHaveText(
          'Silný déšť 17–19 h · celkem 8,4 mm',
        );
      }
      if (group === 'vecer') {
        await expect(hero.getByTestId('weather-warnings')).toContainText('Bez výstrah');
        await expect(block.getByTestId('weather-hour-summary')).toHaveText('Bez srážek');
      }
      if (width === 1280) {
        await expect(page.locator('.hb-shell')).toHaveAttribute('data-kiosk', 'true');
        expect(await scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      }
      if (group === 'vyber') {
        const day = block.getByTestId('weather-10d').getByRole('button').nth(1);
        await day.click();
        await expect(day).toHaveAttribute('aria-pressed', 'true');
        await expect(columns.first()).toHaveAttribute('data-sky', /^night-/);
      } else if (group === 'posun') {
        const first = await sky.boundingBox();
        await scroll.getByRole('button').nth(5).click();
        await scroll.evaluate((el) =>
          el.scrollTo({ left: el.querySelector('button')!.getBoundingClientRect().width * 4 }),
        );
        // On wide screens all 24 hours fit. Select the same storm without forcing overflow.
        if (width === 390)
          await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(180);
        else expect(await scroll.evaluate((el) => el.scrollLeft)).toBe(0);
        await expect(columns.nth(5)).toHaveAttribute('aria-pressed', 'true');
        // The header sky follows the picked storm hour (#228) and says so.
        await expect(block.getByTestId('weather-sky-moment')).toHaveText('Obloha: dnes 19:00');
        await expect(block).toHaveAttribute('data-sky', /-storm$/);
        expect(first!.x - (await sky.boundingBox())!.x).toBeCloseTo(
          await scroll.evaluate((el) => el.scrollLeft),
          0,
        );
      }
      await page.evaluate(() => document.fonts.ready);
      await expect(block.locator('.wx-sky')).toHaveCount(1);
      const photo = await beforeImage(page);
      if (group === 'tmavy' || group === 'snih' || group === 'vecer') expect(photo).toBe('none');
      else expect(await naturalWidth(page, photo)).toBeGreaterThan(0);
      await expect(sky).toHaveCSS('background-image', /^linear-gradient\(90deg/);
      const colors = await block.evaluate((root) => {
        const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);
        return {
          // Only the shared pane paints a background, including behind the day tiles.
          glass: style('.wx-glass').backgroundColor,
          sections: ['.wx-hero-summary', '.wx-hour-card', '.wx-daily > .wx-ch', '.wx-day'].map(
            (sel) => style(sel).backgroundColor,
          ),
          temperature: [
            style('.wx-hero-t').color,
            style('.wx-hour-tile b').color,
            style('.wx-hour-curve').stroke,
          ],
        };
      });
      expect(colors.glass).not.toBe('rgba(0, 0, 0, 0)');
      expect([...new Set(colors.sections)]).toEqual(['rgba(0, 0, 0, 0)']);
      expect(new Set(colors.temperature).size).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      if (OUT) {
        await page.getByTestId('weather-radar-img').locator('canvas.on').waitFor();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.mouse.move(0, 0);
        await page.screenshot({
          path: `${OUT}/${group}-${width}.png`,
          fullPage: true,
          animations: 'disabled',
        });
        await block.screenshot({
          path: `${OUT}/${group}-blok-${width}.png`,
          style: staticShell,
          animations: 'disabled',
        });
        if (width === 390) {
          const fixed = await page.addStyleTag({ content: staticShell });
          await page.evaluate(() => window.scrollTo(0, 0));
          const top = await hero.locator('.wx-hero-summary').boundingBox();
          const first = await columns.first().locator('.wx-hour-tile').boundingBox();
          const y = Math.floor(top!.y + top!.height / 2);
          await page.screenshot({
            path: `${OUT}/sev-${group}-390.png`,
            animations: 'disabled',
            clip: { x: 0, y, width, height: Math.ceil(first!.y + first!.height) - y },
          });
          await fixed.evaluate((el) => el.parentNode?.removeChild(el));
        }
      }
      const rows = await measure(page, group, width, true);
      for (const part of ['souhrn', 'hodiny', 'teploty', 'detail', 'dny', 'křivka']) {
        expect(
          rows.some((r) => r.part === part),
          `${group} ${width} ${part}`,
        ).toBe(true);
      }
      results.push(...rows);
    }
  }
  if (OUT) writeFileSync(`${OUT}/contrast.json`, JSON.stringify(results, null, 2) + '\n');
  const failed = results.filter((r) => r.ratio < r.min);
  expect(failed, JSON.stringify(failed.slice(0, 12))).toEqual([]);
});

/** Opt-in evidence for the Moon and the picked-moment sky (#227, #228). */
const MOON_OUT = process.env.HB_WEATHER_MOON_DIR;
/** Synthetic clocks (UTC) for the calm fixture; phases checked against the USNO table. */
const MOON_STATES = [
  { state: 'noc-dorusta', at: '2026-12-14T17:00:00Z', sky: 'night-clear', fraction: 0.26 },
  { state: 'noc-uplnek', at: '2026-12-23T22:00:00Z', sky: 'night-clear', fraction: 1 },
  { state: 'noc-nov', at: '2026-12-08T21:00:00Z', sky: 'night-clear', fraction: null },
  { state: 'soumrak-mesic', at: '2026-12-17T15:20:00Z', sky: 'twilight-clear', fraction: 0.54 },
  { state: 'vyber-hodina', at: '2026-12-18T19:05:00Z', sky: 'night-clear', fraction: 0.66 },
  { state: 'vyber-den', at: '2026-12-18T19:05:00Z', sky: 'night-clear', fraction: 0.66 },
  { state: 'zpet-ted', at: '2026-12-18T19:05:00Z', sky: 'night-clear', fraction: 0.66 },
] as const;

test('Počasí: Měsíc v noci a obloha podle zvolené hodiny a dne', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  test.setTimeout(480_000);
  if (MOON_OUT) mkdirSync(MOON_OUT, { recursive: true });
  const results: (ProbeResult & { theme: string })[] = [];
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ['light', 'dark'] as const) {
      for (const { state, at, sky, fraction } of MOON_STATES) {
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
        const q = new URLSearchParams({ weatherat: at, sky: 'clear', theme });
        if (width === 1280) q.set('kiosk', '1');
        await page.goto(`/homebrain-pocasi?${q}`);
        const block = page.getByTestId('weather-forecast');
        const hero = block.getByTestId('weather-hero');
        const moon = block.getByTestId('weather-moon');
        const badge = hero.getByTestId('weather-sky-moment');
        const reset = block
          .getByTestId('weather-hourly')
          .getByRole('button', { name: 'Zpět na Teď' });
        const temp = await page.getByTestId('weather-now-temp').textContent();
        await expect(block).toHaveAttribute('data-sky', sky);
        await expect(badge).toHaveText('Obloha: teď');
        if (fraction == null) await expect(moon).toHaveCount(0);
        else {
          await expect(moon).toBeVisible();
          await expect(moon).not.toHaveAttribute('data-hidden');
          await expect(moon).toHaveAttribute('data-moon-waxing', 'true');
          const lit = Number(await moon.getAttribute('data-moon-fraction'));
          expect(Math.abs(lit - fraction), state).toBeLessThan(0.03);
          // The disc stays in the header, above the hourly strip.
          const disc = (await moon.boundingBox())!;
          const strip = (await block.getByTestId('weather-hourly').boundingBox())!;
          expect(disc.y + disc.height).toBeLessThan(strip.y);
          // No glass panel covers the disc (r1: the full moon hid behind the summary).
          for (const glass of await block.locator('.wx-hero-summary,.wx-hw').all()) {
            const g = (await glass.boundingBox())!;
            const apart =
              disc.x + disc.width <= g.x ||
              g.x + g.width <= disc.x ||
              disc.y + disc.height <= g.y ||
              g.y + g.height <= disc.y;
            expect(apart, `${state} ${width}: Měsíc pod sklem`).toBe(true);
          }
          // The sky's moonlight is centred on the disc at every width (r2: it aimed elsewhere).
          const halo = (await block.getByTestId('weather-moon-halo').boundingBox())!;
          expect(Math.abs(halo.x + halo.width / 2 - (disc.x + disc.width / 2))).toBeLessThan(2);
          expect(Math.abs(halo.y + halo.height / 2 - (disc.y + disc.height / 2))).toBeLessThan(2);
          // The halo grows with the lit fraction.
          expect(await moon.evaluate((el) => el.style.getPropertyValue('--wx-moon-glow'))).toBe(
            `${Math.round(10 + lit * 30)}px`,
          );
        }
        await expect(hero.getByTestId('weather-moon-phase')).toContainText('%');
        if (state === 'vyber-hodina' || state === 'zpet-ted') {
          const column = block.locator('.wx-hour-column[aria-label^="zítra 14:00"]');
          await column.click();
          await expect(column).toHaveAttribute('aria-pressed', 'true');
          await expect(badge).toHaveText('Obloha: zítra 14:00');
          await expect(block).toHaveAttribute('data-sky', /^(day|low)-/);
          await expect(block).toHaveAttribute('data-wx-moment', 'picked');
          await expect(moon).toHaveAttribute('data-hidden', 'true');
          await expect(column).toHaveAttribute('data-sky', (await block.getAttribute('data-sky'))!);
          const now = (await reset.boundingBox())!;
          expect(Math.min(now.width, now.height)).toBeGreaterThanOrEqual(44);
          // Measured values stay "now": same temperature, still the night icon and sentence.
          await expect(page.getByTestId('weather-now-temp')).toHaveText(temp!);
          await expect(hero.getByTestId('weather-hero-sentence')).toHaveText(/^Jasná noc/);
        }
        if (state === 'vyber-den') {
          await block.getByTestId('weather-10d').getByRole('button').nth(2).click();
          await expect(badge).toHaveText('Obloha: ne 12:00');
          await expect(block.getByRole('button', { name: /zpět na teď/i })).toHaveCount(1);
          await expect(reset).toBeVisible();
          await expect(block).toHaveAttribute('data-sky', /^(day|low)-/);
        }
        if (state === 'zpet-ted') {
          await reset.click();
          await expect(badge).toHaveText('Obloha: teď');
          await expect(block).toHaveAttribute('data-sky', sky);
          await expect(block).toHaveAttribute('data-wx-moment', 'now');
          await expect(moon).not.toHaveAttribute('data-hidden');
          await expect(block.locator('.wx-hour-column').first()).toHaveAttribute(
            'aria-pressed',
            'true',
          );
        }
        // Reduced motion swaps the sky at once.
        expect(
          await block
            .locator('.wx-sky')
            .evaluate((el) => getComputedStyle(el, '::before').animationName),
        ).toBe('none');
        if (width === 390)
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            `${state} přetéká`,
          ).toBeLessThanOrEqual(0);
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        for (const r of await measure(page, state, width)) results.push({ ...r, theme });
        if (MOON_OUT)
          await block.screenshot({
            path: `${MOON_OUT}/${state}-${theme === 'dark' ? 'tmavy-' : ''}${width}.png`,
            animations: 'disabled',
            style: staticShell,
          });
      }
    }
  }
  // Check the duration on the animated photo itself, including its composited opacity.
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.goto('/homebrain-pocasi?weather=unified&theme=light');
  const fade = await page.locator('.wx-sky').evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return { name: style.animationName, duration: parseFloat(style.animationDuration) };
  });
  expect(fade.name).toBe('wx-fade');
  expect(fade.duration).toBeGreaterThan(0);
  expect(fade.duration).toBeLessThanOrEqual(0.4);
  if (MOON_OUT) writeFileSync(`${MOON_OUT}/contrast.json`, JSON.stringify(results, null, 2) + '\n');
  const failed = results.filter((r) => r.ratio < r.min);
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
});

/**
 * Measure individual lines with the glyphs hidden and the actual scrims, photos and gradients
 * still painted. Use the adverse luminance decile for text on the moving sky. The original hero
 * regression also checks the worst pixel. Include curve and precipitation samples separately.
 */
async function measure(
  page: Page,
  group: string,
  width: number,
  full = false,
): Promise<ProbeResult[]> {
  const block = page.getByTestId(full ? 'weather-forecast' : 'weather-hero');
  const probes = await block.evaluate((root) => {
    const origin = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const runs = [];
    const relative = (r: DOMRect, clip: DOMRect) => ({
      left: Math.max(r.left, clip.left) - origin.left,
      right: Math.min(r.right, clip.right) - origin.left,
      top: Math.max(r.top, clip.top) - origin.top,
      bottom: Math.min(r.bottom, clip.bottom) - origin.top,
    });
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const el = text.parentElement!;
      const value = text.textContent ?? '';
      if (!value.trim() || !(el instanceof HTMLElement) || el.closest('.wx-sr')) continue;
      if (el.closest('details:not([open])') && !el.closest('summary')) continue;
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible') continue;
      const clip =
        el.closest('.wx-days,.wx-hour-scroll,.wx-hw-d')?.getBoundingClientRect() ?? origin;
      const range = document.createRange();
      range.setStart(text, value.length - value.trimStart().length);
      range.setEnd(text, value.trimEnd().length);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 14 / 0.75 && parseInt(style.fontWeight) >= 700);
      const part = el.closest('.wx-hw')
        ? 'výstrahy'
        : el.closest('.wx-hero')
          ? 'souhrn'
          : el.closest('.wx-daily')
            ? 'dny'
            : el.closest('.wx-hour-detail')
              ? 'detail'
              : el.closest('.wx-hour-pop')
                ? 'pravděpodobnost'
                : el.closest('.wx-hour-tile b')
                  ? 'teploty'
                  : el.closest('.wx-hour-peak')
                    ? 'úhrn'
                    : el.closest('.wx-hour-sun-label')
                      ? 'slunce'
                      : el.closest('.wx-hour-time')
                        ? 'hodiny'
                        : 'záhlaví';
      Array.from(range.getClientRects()).forEach((r, line) => {
        const rect = relative(r, clip);
        if (rect.right - rect.left >= 1 && rect.bottom - rect.top >= 1)
          runs.push({
            text: value.trim(),
            part,
            color: style.color,
            large,
            rect,
            line,
            graphic: false,
          });
      });
    }
    const plot = root.querySelector('.wx-hour-chart');
    if (plot) {
      const clip = root.querySelector('.wx-hour-scroll')!.getBoundingClientRect();
      if (root.matches('[data-sky$="-fog"]')) {
        const nightIcons = root.querySelectorAll(
          '.wx-hour-column:not([data-clipped]) .wx-hi--night :is(path,circle)',
        );
        for (const el of Array.from(nightIcons)) {
          const rect = relative(el.getBoundingClientRect(), clip);
          if (rect.right - rect.left < 1 || rect.bottom - rect.top < 1) continue;
          const { fill, stroke } = getComputedStyle(el);
          runs.push({
            text: el.getAttribute('class') ?? '',
            part: 'noční ikona',
            line: 0,
            large: false,
            graphic: true,
            rect,
            color: fill === 'none' ? stroke : fill,
          });
        }
      }
      const curve = plot.querySelector('.wx-hour-curve')!;
      for (const [line, el] of Array.from(
        plot.querySelectorAll('.wx-hour-dot,.wx-hour-bar'),
      ).entries()) {
        const bar = el.matches('.wx-hour-bar');
        const rect = relative(el.getBoundingClientRect(), clip);
        if (rect.right - rect.left < 3 || rect.bottom - rect.top < 2) continue;
        runs.push({
          text: '',
          part: bar ? 'sloupec' : 'křivka',
          line,
          large: false,
          graphic: true,
          rect,
          color: bar ? getComputedStyle(el).fill : getComputedStyle(curve).stroke,
        });
      }
    }
    return runs;
  });
  const png = await block.screenshot({
    scale: 'css',
    animations: 'disabled',
    style:
      staticShell +
      `
      .wx-forecast *{-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}
      .wx-hour-curve,.wx-hour-bar,.wx-hour-dot,.wx-hour-guide,.wx-hour-sun,.wx-hi--night{visibility:hidden!important}
    `,
  });
  const bitmap = decodePng(png);
  expect(bitmap).not.toBeNull();
  const { w, h, data } = bitmap!;
  expect(probes.length).toBeGreaterThan(0);
  // The seam check is about the sky gradient behind the strip. A picked storm hour (#228) puts
  // the storm photo behind the block, whose cloud texture is not a seam.
  const now =
    (await page.getByTestId('weather-forecast').getAttribute('data-wx-moment')) !== 'picked';
  if (full && width === 390 && SCENARIOS.includes(group) && now) {
    // At x=6 the shared glass has no labels. A full-range linear
    // fade over 250px changes a channel by about 10 per 10px, plus raster rounding.
    const from = Math.max(...probes.filter((p) => p.part === 'výstrahy').map((p) => p.rect.top));
    const to = Math.min(...probes.filter((p) => p.part === 'hodiny').map((p) => p.rect.bottom));
    expect(Number.isFinite(from) && Number.isFinite(to) && to > from + 10).toBe(true);
    let jump = 0;
    for (let y = Math.round(from); y <= to - 10; y++) {
      const offset = (y * w + 6) * 4;
      for (let c = 0; c < 3; c++)
        jump = Math.max(jump, Math.abs(data[offset + c]! - data[offset + 10 * w * 4 + c]!));
    }
    expect(jump, `Přechod oblohy: ${group}`).toBeLessThanOrEqual(12);
  }
  return probes.map(({ text, part, color, large, rect, line, graphic }) => {
    const fg = parseColor(color);
    const pixels = [];
    for (let y = Math.max(0, Math.ceil(rect.top - 0.5)); y < Math.min(h, rect.bottom - 0.5); y++)
      for (
        let x = Math.max(0, Math.ceil(rect.left - 0.5));
        x < Math.min(w, rect.right - 0.5);
        x++
      ) {
        const i = (y * w + x) * 4;
        const bg = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
        pixels.push({ lum: luminance(bg), ratio: contrast(composite(fg, bg), bg) });
      }
    expect(pixels.length, text).toBeGreaterThan(0);
    pixels.sort((a, b) => a.lum - b.lum);
    const low = pixels[Math.floor(pixels.length * 0.1)]!;
    const high = pixels[Math.floor(pixels.length * 0.9)]!;
    const ratio = full ? Math.min(low.ratio, high.ratio) : Math.min(...pixels.map((p) => p.ratio));
    return {
      group,
      width,
      part,
      text,
      line,
      large,
      color,
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      p10: +low.lum.toFixed(5),
      p90: +high.lum.toFixed(5),
      ratio: Math.floor(ratio * 100) / 100,
      min: graphic || (large && !group.includes('fog')) ? 3 : 4.5,
    };
  });
}

function parseColor(color: string): { r: number; g: number; b: number; a: number } {
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!match) throw new Error(`Unsupported text color ${color}`);
  const [r, g, b, a = 1] = match[1]!
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  return { r: r!, g: g!, b: b!, a };
}

function composite(
  fg: { r: number; g: number; b: number; a: number },
  bg: { r: number; g: number; b: number },
) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}

function channel(c: number): number {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: { r: number; g: number; b: number }): number {
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function contrast(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function decodePng(png: Buffer): { w: number; h: number; data: Uint8Array } | null {
  if (png.length < 8 || png[0] !== 0x89) return null;
  let pos = 8;
  let w = 0;
  let h = 0;
  let color = 6;
  const idat: Buffer[] = [];
  while (pos + 8 <= png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('ascii', pos + 4, pos + 8);
    const chunk = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = chunk.readUInt32BE(0);
      h = chunk.readUInt32BE(4);
      color = chunk[9]!;
    } else if (type === 'IDAT') idat.push(chunk);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = color === 6 ? 4 : 3;
  const stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const data = new Uint8Array(w * h * 4);
  let i = 0;
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y += 1) {
    const filter = raw[i]!;
    i += 1;
    const row = Uint8Array.from(raw.subarray(i, i + stride));
    i += stride;
    for (let x = 0; x < row.length; x += 1) {
      const left = x >= bpp ? row[x - bpp]! : 0;
      const up = prev[x]!;
      const ul = x >= bpp ? prev[x - bpp]! : 0;
      if (filter === 1) row[x] = (row[x]! + left) & 255;
      else if (filter === 2) row[x] = (row[x]! + up) & 255;
      else if (filter === 3) row[x] = (row[x]! + ((left + up) >> 1)) & 255;
      else if (filter === 4) row[x] = (row[x]! + paeth(left, up, ul)) & 255;
    }
    prev = row;
    for (let x = 0; x < w; x += 1) {
      const s = x * bpp;
      const d = (y * w + x) * 4;
      data[d] = row[s]!;
      data[d + 1] = row[s + 1]!;
      data[d + 2] = row[s + 2]!;
      data[d + 3] = bpp === 4 ? row[s + 3]! : 255;
    }
  }
  return { w, h, data };
}
