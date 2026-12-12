import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/**
 * Light-theme daytime sky photos. Runs once (desktop project) and sets the viewport itself.
 * Synthetic dev-server scenes only. The PNGs use the requested viewport rather than a hero crop.
 */
const OUT = '/home/agentops/.local/share/lana/hb-weather-parity/lightsky';
const NIGHT = '2026-06-21T23:00:00Z';
const LOW = '2026-10-31T14:30:00Z';

const GROUPS = [
  { sky: 'clear', group: 'clear', file: 'sky-light-clear' },
  { sky: 'partly', group: 'partly', file: 'sky-light-partly' },
  { sky: 'cloudy', group: 'grey', file: 'sky-light-grey' },
  { sky: 'rain', group: 'rain', file: 'sky-light-rain' },
  { sky: 'thunder', group: 'storm', file: 'sky-light-storm' },
  { sky: 'snow', group: 'snow', file: null },
] as const;

type ProbeResult = {
  group: string;
  width: number;
  text: string;
  part: 'souhrn' | 'hodiny' | 'výstrahy';
  ratio: number;
  min: number;
  large: boolean;
  color: string;
};

test('Počasí: fotka oblohy ve světlém dni, jinak dnešní přechod', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  // Include cold Vite navigation and screenshots on the shared runner.
  test.setTimeout(480_000);
  mkdirSync(OUT, { recursive: true });
  const results: ProbeResult[] = [];

  for (const width of [390, 1440] as const) {
    const height = width === 390 ? 844 : 900;
    await page.setViewportSize({ width, height });
    for (const row of GROUPS) {
      await openSky(page, { theme: 'light', sky: row.sky, colorScheme: 'light' });
      const hero = page.getByTestId('weather-hero');
      await expect(hero).toHaveAttribute('data-sky', `day-${row.group}`);
      await expect(hero).toHaveAttribute('data-wx-bright', 'true');
      const aspect = await heroAspect(page);
      if (width === 390) expect(aspect, `${row.group} 390`).toBeLessThan(1);
      else expect(aspect, `${row.group} 1440`).toBeGreaterThanOrEqual(1);
      const bg = await beforeImage(page);
      const expected = row.group === 'partly' && aspect < 1 ? 'sky-light-partly-mobile' : row.file;
      if (expected) {
        expect(bg, row.group).toContain(expected);
        expect(bg).toMatch(/^url\("[^"]+"\)$/);
        await expectPhotoLayers(page, width === 390);
        const summary = hero.locator('.wx-hero-summary');
        const darkScrim = row.group === 'rain' || row.group === 'storm';
        await expect(summary).toHaveCSS('--wx-scrim-alpha', darkScrim ? '.66' : '.45');
        if (expected === 'sky-light-partly') expect(bg).not.toContain('sky-light-partly-mobile');
        if (row.group === 'clear' || row.group === 'partly') {
          const position = await hero
            .locator('.wx-sky')
            .evaluate((el) => getComputedStyle(el, '::before').backgroundPosition);
          const horizontal = expected === 'sky-light-partly-mobile' ? '0%' : '50%';
          expect(position, `${row.group} ${width}`).toBe(`${horizontal} 0%`);
        }
        expect(await naturalWidth(page, bg)).toBeGreaterThan(0);
      } else {
        expect(bg).not.toContain('sky-light');
        expect(await paintedBackground(page)).not.toContain('sky-light');
        await expect(hero.locator('.wx-hero-summary')).toHaveCSS('display', 'contents');
      }
      await page.screenshot({ path: `${OUT}/${row.group}-${width}.png` });
      results.push(...(await measure(page, row.group, width)));
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openSky(page, { theme: 'dark', sky: 'clear', colorScheme: 'dark' });
  const dark = page.getByTestId('weather-hero');
  await expect(dark).toHaveAttribute('data-sky', 'day-clear');
  expect(await beforeImage(page)).not.toContain('sky-light');
  expect(await paintedBackground(page)).not.toContain('sky-light');
  await expect(dark.locator('.wx-hero-summary')).toHaveCSS('display', 'contents');
  await page.screenshot({ path: `${OUT}/dark-1440.png` });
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
  const scrim = page.locator('.wx-hero-summary');
  await expect(scrim).toHaveCSS('background-color', 'rgb(10, 20, 36)');
  await expect(scrim).toHaveCSS('backdrop-filter', 'none');
  results.push(...(await measure(page, 'storm-omezená-průhlednost', 1440)));
  await cdp.detach();

  writeFileSync(`${OUT}/contrast.json`, JSON.stringify(results, null, 2) + '\n');
  const failed = results.filter((r) => r.ratio < r.min);
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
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

async function heroAspect(page: Page): Promise<number> {
  const box = await page.locator('[data-testid="weather-hero"] .wx-sky').boundingBox();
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
  const sky = hero.locator('.wx-sky');
  await expect(summary).toHaveCSS('display', 'block');
  const bounds = await summary.boundingBox();
  const heroBounds = await hero.boundingBox();
  expect(bounds!.width).toBeLessThan(heroBounds!.width);
  expect(bounds!.height).toBeLessThan(heroBounds!.height);
  const overlay = await sky.evaluate((el) => getComputedStyle(el, '::after').content);
  expect(overlay).toBe('none');
  const forecast = await hero.locator('.wx-hero-forecast').boundingBox();
  if (narrow) {
    const photoBounds = await sky.boundingBox();
    expect(photoBounds!.y + photoBounds!.height).toBeLessThan(forecast!.y);
    expect(photoBounds!.y + photoBounds!.height - (bounds!.y + bounds!.height)).toBeCloseTo(16);
    expect((bounds!.y - photoBounds!.y) / photoBounds!.height).toBeGreaterThanOrEqual(0.6);
  } else {
    expect(forecast!.x).toBeCloseTo(bounds!.x);
    expect(forecast!.width).toBeCloseTo(bounds!.width);
  }
}

/**
 * Sample each text run against the same screenshot with glyph paint suppressed.
 * Range rectangles cover wrapped text while preserving the original layout and CSS backgrounds.
 */
async function measure(page: Page, group: string, width: number): Promise<ProbeResult[]> {
  const hero = page.getByTestId('weather-hero');
  const { probes, capture } = await hero.evaluate((root) => {
    const origin = root.getBoundingClientRect();
    const x = Math.floor(origin.left + window.scrollX);
    const y = Math.floor(origin.top + window.scrollY);
    const capture = {
      x,
      y,
      width: Math.ceil(origin.right + window.scrollX) - x,
      height: Math.ceil(origin.bottom + window.scrollY) - y,
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const runs = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const element = text.parentElement!;
      const value = text.textContent ?? '';
      if (!value.trim() || !(element instanceof HTMLElement) || element.closest('.wx-sr')) continue;
      const details = element.closest('details:not([open])');
      if (details && !element.closest('summary')) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== 'visible') continue;

      // Clip horizontally scrolling hours to the visible area and clamped descriptions to their box.
      const clip = element.closest('.wx-hours,.wx-hw-d')?.getBoundingClientRect() ?? origin;
      const range = document.createRange();
      range.setStart(text, value.length - value.trimStart().length);
      range.setEnd(text, value.trimEnd().length);
      const rects = Array.from(range.getClientRects(), (rect) => ({
        left: Math.max(rect.left, clip.left) + window.scrollX - x,
        top: Math.max(rect.top, clip.top) + window.scrollY - y,
        right: Math.min(rect.right, clip.right) + window.scrollX - x,
        bottom: Math.min(rect.bottom, clip.bottom) + window.scrollY - y,
      })).filter(({ left, top, right, bottom }) => right - left >= 1 && bottom - top >= 1);
      if (rects.length === 0) continue;
      const fontSize = Number.parseFloat(style.fontSize);
      const fontWeight = Number.parseInt(style.fontWeight, 10);
      runs.push({
        text: value.trim(),
        part: element.closest('.wx-hw')
          ? ('výstrahy' as const)
          : element.closest('.wx-hours')
            ? ('hodiny' as const)
            : ('souhrn' as const),
        color: style.color,
        large: fontSize >= 24 || (fontSize >= 14 / 0.75 && fontWeight >= 700),
        rects,
      });
    }
    return { probes: runs, capture };
  });
  // Capture in document coordinates so auto-scrolling cannot put the sticky topbar over the hero.
  const png = await page.screenshot({
    fullPage: true,
    clip: capture,
    style: '.wx-hero, .wx-hero * { -webkit-text-fill-color: transparent !important; }',
  });
  const bitmap = decodePng(png);
  expect(bitmap, 'RGB/RGBA PNG from the hero').not.toBeNull();
  const { w, h, data } = bitmap!;
  expect({ width: w, height: h }).toEqual({ width: capture.width, height: capture.height });
  expect(probes.length).toBeGreaterThan(0);

  return probes.map(({ text, part, color, large, rects }) => {
    const fg = parseColor(color);
    let worst = Infinity;
    for (const { left, top, right, bottom } of rects) {
      // Take every pixel whose centre falls inside the text rectangle, including its edges.
      for (let y = Math.max(0, Math.ceil(top - 0.5)); y < Math.min(h, bottom - 0.5); y += 1) {
        for (let x = Math.max(0, Math.ceil(left - 0.5)); x < Math.min(w, right - 0.5); x += 1) {
          const i = (y * w + x) * 4;
          const bg = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
          worst = Math.min(worst, contrast(composite(fg, bg), bg));
        }
      }
    }
    expect(Number.isFinite(worst), text).toBe(true);
    return {
      group,
      width,
      text,
      part,
      ratio: Math.floor(worst * 100) / 100,
      min: large ? 3 : 4.5,
      large,
      color,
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
