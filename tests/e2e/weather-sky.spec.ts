import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Light-theme daytime sky photos. Runs once (desktop project) and sets the viewport itself.
 * `?sky=` / `?skyat=` exist only on the dev server. Screenshots land outside the repo.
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
  name: string;
  ratio: number;
  min: number;
  large: boolean;
  color: string;
};

const results: ProbeResult[] = [];

test('Počasí: fotka oblohy ve světlém dni, jinak dnešní přechod', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  // 17 navigations plus contrast samples. 4 min runs out on a shared host before contrast.json is written.
  test.setTimeout(480_000);
  mkdirSync(OUT, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });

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
        if (expected === 'sky-light-partly') expect(bg).not.toContain('sky-light-partly-mobile');
        expect(await naturalWidth(page, bg)).toBeGreaterThan(0);
      } else {
        expect(bg).not.toContain('sky-light');
        expect(await paintedBackground(page)).not.toContain('sky-light');
      }
      await measure(page, row.group, width);
      await hero.screenshot({ path: `${OUT}/${row.group}-${width}.png` });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openSky(page, { theme: 'dark', sky: 'clear', colorScheme: 'dark' });
  const dark = page.getByTestId('weather-hero');
  await expect(dark).toHaveAttribute('data-sky', 'day-clear');
  expect(await beforeImage(page)).not.toContain('sky-light');
  expect(await paintedBackground(page)).not.toContain('sky-light');
  await dark.screenshot({ path: `${OUT}/dark-1440.png` });

  await openSky(page, { theme: 'light', sky: 'clear', at: NIGHT, colorScheme: 'light' });
  await expect(page.getByTestId('weather-hero')).toHaveAttribute('data-sky', 'night-clear');
  await expect(page.getByTestId('weather-hero')).not.toHaveAttribute('data-wx-bright');
  expect(await paintedBackground(page)).not.toContain('sky-light');

  await openSky(page, { theme: 'light', sky: 'clear', at: LOW, colorScheme: 'light' });
  await expect(page.getByTestId('weather-hero')).toHaveAttribute('data-sky', 'low-clear');
  expect(await paintedBackground(page)).not.toContain('sky-light');

  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await openSky(page, { theme: 'system', sky: 'partly', colorScheme: 'light' });
  await expect(page.locator('.hb-shell')).toHaveAttribute('data-theme', 'system');
  const systemLight = await beforeImage(page);
  expect(systemLight).toContain('sky-light-partly');
  expect(await naturalWidth(page, systemLight)).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await openSky(page, { theme: 'system', sky: 'partly', colorScheme: 'dark' });
  expect(await paintedBackground(page)).not.toContain('sky-light');

  writeFileSync(`${OUT}/contrast.json`, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.group !== 'snow' && r.ratio + 1e-6 < r.min);
  expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
});

async function openSky(
  page: Page,
  opts: { theme: string; sky: string; at?: string; colorScheme: 'light' | 'dark' },
) {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: opts.colorScheme });
  const q = new URLSearchParams({ theme: opts.theme, sky: opts.sky });
  if (opts.at) q.set('skyat', opts.at);
  await page.goto(`/homebrain-pocasi?${q}`);
  await expect(page.getByTestId('weather-now-temp')).toBeVisible();
  await expect(page.locator('.hb-shell')).toHaveAttribute(
    'data-theme',
    opts.theme === 'system' ? 'system' : opts.theme === 'light' ? 'light' : 'dark',
  );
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

const PROBES = [
  { name: 'teplota', sel: '[data-testid="weather-now-temp"]' },
  { name: 'jednotka', sel: '.wx-hero-u' },
  { name: 'popis', sel: '[data-testid="weather-hero-sentence"]' },
  { name: 'pocitove', sel: '.wx-hero-meta' },
  { name: 'pilulka', sel: '.wx-hw .hb-pill' },
  { name: 'varovani', sel: '.wx-hw-e' },
  { name: 'varovani-text', sel: '.wx-hw-d' },
  { name: 'hodiny', sel: '.wx-hours b' },
];

async function measure(page: Page, group: string, width: number) {
  for (const probe of PROBES) {
    const loc = page.locator(probe.sel).first();
    if ((await loc.count()) === 0) continue;
    const sample = await contrastOf(loc);
    if (!sample) continue;
    const min = sample.large ? 3 : 4.5;
    results.push({
      group,
      width,
      name: probe.name,
      ratio: Math.round(sample.ratio * 100) / 100,
      min,
      large: sample.large,
      color: sample.color,
    });
  }
}

async function contrastOf(
  loc: Locator,
): Promise<{ ratio: number; large: boolean; color: string } | null> {
  const meta = await loc.evaluate((el) => {
    const node = el as HTMLElement;
    const cs = getComputedStyle(node);
    // Read before the assignment: CSSStyleDeclaration is live and would report transparent.
    const color = cs.color;
    const fontSize = Number.parseFloat(cs.fontSize);
    const fontWeight = Number.parseInt(cs.fontWeight, 10);
    const nodes: HTMLElement[] = [node];
    node.querySelectorAll<HTMLElement>('*').forEach((n) => nodes.push(n));
    const prev = nodes.map((n) => n.style.color);
    for (const n of nodes) n.style.color = 'transparent';
    return { color, fontSize, fontWeight, prev };
  });
  const png = await loc.screenshot();
  await loc.evaluate((el, prev) => {
    const node = el as HTMLElement;
    const nodes: HTMLElement[] = [node];
    node.querySelectorAll<HTMLElement>('*').forEach((n) => nodes.push(n));
    nodes.forEach((n, i) => {
      n.style.color = prev[i] ?? '';
    });
  }, meta.prev);
  const bitmap = decodePng(png);
  if (!bitmap) return null;
  const fg = parseColor(meta.color);
  let worst = Infinity;
  const { w, h, data } = bitmap;
  // Stay off the rounded border and antialiased edge; those pixels are not behind the glyphs.
  const x0 = Math.min(w - 1, Math.max(0, Math.floor(w * 0.12)));
  const x1 = Math.max(x0 + 1, Math.ceil(w * 0.88));
  const y0 = Math.min(h - 1, Math.max(0, Math.floor(h * 0.2)));
  const y1 = Math.max(y0 + 1, Math.ceil(h * 0.8));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * w + x) * 4;
      if ((data[i + 3] ?? 0) < 250) continue;
      const bg = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
      worst = Math.min(worst, contrast(composite(fg, bg), bg));
    }
  }
  if (!Number.isFinite(worst)) return null;
  const pt = meta.fontSize * 0.75;
  const large = pt >= 18 || (pt >= 14 && meta.fontWeight >= 700);
  return { ratio: worst, large, color: meta.color };
}

function parseColor(color: string): { r: number; g: number; b: number; a: number } {
  const match = /rgba?\(([^)]+)\)/.exec(color);
  const parts = (match?.[1] ?? '12,26,46')
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  return { r: parts[0] ?? 12, g: parts[1] ?? 26, b: parts[2] ?? 46, a: parts[3] ?? 1 };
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
