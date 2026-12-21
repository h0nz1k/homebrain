import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Condition } from '../contract.js';
import { skyScene } from './sky.js';
import { CARD_INK, GLASS, INK, skyInk } from './skyGlass.js';
import { weatherStyles } from './weatherStyles.js';

type Rgb = [number, number, number];
type Layer = { rgb: Rgb; alpha: number };

function parse(color: string): Layer {
  if (color === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  if (color.startsWith('#')) {
    const hex = color.length === 4 ? color.replace(/[0-9a-f]/gi, '$&$&') : color;
    return { rgb: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb, alpha: 1 };
  }
  const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number);
  return { rgb: [r!, g!, b!], alpha: a };
}
const over = (top: Layer, under: Rgb): Rgb =>
  under.map((v, i) => top.alpha * top.rgb[i]! + (1 - top.alpha) * v) as Rgb;
const multiply = (a: Rgb, b: Rgb): Rgb => a.map((v, i) => (v * b[i]!) / 255) as Rgb;
const mix = (a: Rgb, b: Rgb): Rgb => a.map((v, i) => (v + b[i]!) / 2) as Rgb;
const pane = ({ rgb, alpha }: { rgb: string; alpha: string }): Layer => ({
  rgb: rgb.split(',').map(Number) as Rgb,
  alpha: parseFloat(alpha.endsWith('%') ? `${parseFloat(alpha) / 100}` : alpha),
});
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

/** Text and surface tokens of a theme, read from the shared token sheet. */
function themeTokens(theme: 'dark' | 'light') {
  const css = readFileSync(
    fileURLToPath(new URL('../../../../packages/ui/src/tokens.css', import.meta.url)),
    'utf8',
  );
  const block = css.split(`[data-theme='${theme}']`)[1]!.split('}')[0]!;
  const token = (name: string) =>
    parse(block.match(new RegExp(`--hb-${name}:\\s*(#[0-9a-f]+)`, 'i'))![1]!).rgb;
  return { surface: token('s1'), ink: [token('t1'), token('t2'), token('t3')] };
}

const DAY = new Date('2026-07-15T11:00:00Z');
const NIGHT = new Date('2026-12-20T22:00:00Z');
const SCENES: [name: string, condition: Condition, at: Date][] = [
  ['night-grey', 'overcast', NIGHT],
  ['day-grey', 'overcast', DAY],
  ['day-clear', 'clear', DAY],
  ['night-clear', 'clear', NIGHT],
  ['day-rain', 'rain', DAY],
  ['day-fog', 'fog', DAY],
  ['day-snow', 'snow', DAY],
  ['day-storm', 'thunder', DAY],
  ['night-storm', 'thunder', NIGHT],
];

/**
 * What the stylesheet paints for a scene on a page theme, composed from the palette and the glass
 * tokens: the forecast pane, the page pane under the details, and the inks on them. Photos of the
 * light day are left to the pixel test in e2e; they sit under the same pane.
 */
function painted(condition: Condition, at: Date, theme: 'dark' | 'light') {
  const scene = skyScene(condition, at);
  const bright = scene.light != null;
  const fog = bright && scene.group === 'fog';
  const wet = scene.phase === 'day' && (scene.group === 'rain' || scene.group === 'storm');
  const lightPalette = theme === 'light' && bright;
  const palette = lightPalette ? scene.light! : scene;
  const [top, bottom] = [parse(palette.top).rgb, parse(palette.bottom).rgb];
  const glow = parse(palette.glow);
  const darkInk = fog || (lightPalette && !wet);
  // Layers between the palette and the ink, bottom to top.
  const layers: Layer[] = [];
  if (!lightPalette && !fog) layers.push(pane(GLASS.shade));
  if (lightPalette && fog)
    layers.push(
      { ...pane({ ...GLASS.lightFog, alpha: GLASS.light.alpha }) },
      { rgb: top, alpha: parseFloat(GLASS.lightFog.tint) / 100 },
    );
  else if (fog) layers.push(pane(GLASS.fog));
  else if (darkInk) layers.push(pane(GLASS.light));
  else
    layers.push(
      pane(
        theme === 'dark' && bright && scene.group === 'grey'
          ? { ...GLASS.dark, alpha: GLASS.darkGreyAlpha }
          : GLASS.dark,
      ),
    );
  const tint =
    lightPalette && wet ? parse(GLASS.wetTint[scene.group as 'rain' | 'storm']).rgb : null;
  const through = (sky: Rgb) =>
    layers.reduce((under, layer) => over(layer, under), tint ? multiply(sky, tint) : sky);
  const ink = darkInk
    ? [INK.dark[0], INK.dark[1], theme === 'dark' ? INK.fogTertiary : INK.dark[2]]
    : INK.light;
  return {
    scene,
    ink: ink.map((color) => parse(color).rgb),
    // The forecast runs from the top stop to the bottom one, with the glow at its strongest.
    forecast: [top, bottom, over(glow, top), over(glow, bottom)].map(through),
    // The page continues from the bottom stop towards the middle of the palette.
    page: [bottom, mix(top, bottom)].map(through),
    cards: cardTokens(skyInk(scene) ?? theme, theme === 'dark' && fog),
  };
}

/** Tokens of the detail cards: the nested theme with the overrides the stylesheet lays on it. */
function cardTokens(cards: 'dark' | 'light', silver: boolean) {
  const { surface, ink } = themeTokens(cards);
  const rgb = (color: string) => parse(color).rgb;
  if (silver)
    return {
      surface: rgb(CARD_INK.fog.s1),
      ink: [ink[0]!, rgb(CARD_INK.fog.t2), rgb(CARD_INK.fog.t3)],
    };
  if (cards === 'dark')
    return { surface, ink: [ink[0]!, rgb(CARD_INK.dark.t2), rgb(CARD_INK.dark.t3)] };
  return { surface, ink };
}

describe('sklo nad oblohou stránky (#256)', () => {
  const cases = SCENES.flatMap(([name, condition, at]) =>
    (['dark', 'light'] as const).map((theme) => [name, theme, condition, at] as const),
  );

  it.each(cases)('%s v motivu %s: text má kontrast aspoň 4,5 : 1', (name, theme, condition, at) => {
    const { scene, ink, forecast, page, cards } = painted(condition, at, theme);
    expect(`${scene.phase}-${scene.group}`).toBe(name);
    for (const background of forecast)
      for (const color of ink)
        expect(
          contrast(color, background),
          `předpověď ${color} na ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
    const share = parseFloat(GLASS.card) / 100;
    for (const background of page) {
      // The "Podrobnosti" heading stands on the page pane itself.
      expect(contrast(cards.ink[0]!, background), `nadpis na ${background}`).toBeGreaterThanOrEqual(
        4.5,
      );
      const card = over({ rgb: cards.surface, alpha: share }, background);
      for (const color of cards.ink)
        expect(contrast(color, card), `karta ${color} na ${card}`).toBeGreaterThanOrEqual(4.5);
      // The silver fog cards carry their own accents; they have to hold on the pane as well.
      if (theme === 'dark' && name === 'day-fog')
        for (const color of [
          ...(['ac', 'ok', 'warn', 'crit', 'weather-rain'] as const).map((k) => CARD_INK.fog[k]),
          ...Object.values(CARD_INK.fogModule),
        ])
          expect(contrast(parse(color).rgb, card), `akcent ${color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('karty podrobností berou inkoust oblohy: tmavá obloha tmavý motiv, denní mlha světlý', () => {
    const ink = (condition: Condition, at: Date) => skyInk(skyScene(condition, at));
    expect(ink('overcast', NIGHT)).toBe('dark');
    expect(ink('clear', NIGHT)).toBe('dark');
    expect(ink('rain', DAY)).toBe('dark');
    expect(ink('thunder', DAY)).toBe('dark');
    expect(ink('fog', DAY)).toBe('light');
    // Other daytime skies follow the page theme, like the forecast ink in the stylesheet.
    expect(ink('clear', DAY)).toBeUndefined();
    expect(ink('overcast', DAY)).toBeUndefined();
    expect(ink('snow', DAY)).toBeUndefined();
  });

  it('stylesheet maluje sklo z těchto čísel a přebarví oblohu nejdéle za 600 ms', () => {
    expect(weatherStyles).toContain(`--wx-scrim-rgb:${GLASS.dark.rgb}`);
    expect(weatherStyles).toContain(`--wx-opacity:${GLASS.light.alpha}`);
    expect(weatherStyles).toContain(`color-mix(in srgb,var(--hb-s1) ${GLASS.card},transparent)`);
    expect(weatherStyles).toContain(`--hb-t3:${CARD_INK.dark.t3}`);
    expect(weatherStyles).toContain(`--hb-s1:${CARD_INK.fog.s1}`);
    const fade = weatherStyles.match(/transition:--sky-a (\d+)ms/);
    expect(Number(fade?.[1])).toBeGreaterThan(0);
    expect(Number(fade?.[1])).toBeLessThanOrEqual(600);
    const still = weatherStyles.split('@media (prefers-reduced-motion:reduce){').at(-1)!;
    expect(still).toMatch(/\.wx,\.wx-page-sky::after[^{]*\{transition:none\}/);
  });

  it('hodinový pás nemaluje vlastní oblohu a sloupec má pevnou šířku', () => {
    expect(weatherStyles).not.toContain('wx-hour-sky');
    expect(weatherStyles).not.toContain('--wx-hours-');
    expect(weatherStyles).toContain(
      'grid-template-columns:repeat(var(--wx-hour-count),var(--wx-hour-step))',
    );
    expect(weatherStyles).not.toMatch(/wx-hour-step[^;}]*var\(--wx-hour-count\)/);
  });
});
