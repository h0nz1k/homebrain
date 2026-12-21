import type { SkyScene } from './sky.js';

/**
 * Numbers of the glass over the page sky (#256), shared by the stylesheet and the palette
 * contrast test, so the test measures what the page paints. Alphas are CSS strings (the
 * stylesheet prints them verbatim). It holds no sky colours (those are the palettes in `sky.ts`)
 * and no theme tokens of the detail cards (those come from `@homebrain/ui`).
 */
export const GLASS = {
  /** Navy pane under white ink: night, twilight, the dark page, daytime rain and storm. */
  dark: { rgb: '10,20,36', alpha: '.66' },
  /** Daytime overcast on the dark page keeps more of its grey. */
  darkGreyAlpha: '.32',
  /** Daytime fog on the dark page: a silver pane under dark ink. */
  fog: { rgb: '134,151,159', alpha: '.2' },
  /** Bright day on the light page, under dark ink. */
  light: { rgb: '246,251,255', alpha: '.48' },
  /** Light fog: a near-neutral white, then the top sky colour at `tint` over it. */
  lightFog: { rgb: '247,247,245', tint: '88%' },
  /** Shade laid over every dark-palette sky before the pane. */
  shade: { rgb: '4,14,34', alpha: '.25' },
  /** Tint multiplied into the light daytime rain and storm skies, which keep white ink. */
  wetTint: { rain: '#8594a8', storm: '#c3cfe0' },
  /** Share of the theme surface (`--hb-s1`) in a detail card; the rest is the sky behind it. */
  card: '78%',
} as const;

/** Ink of the forecast on the sky: primary, secondary and tertiary text. */
export const INK = {
  light: ['#fff', '#f6faff', '#e3edfb'],
  dark: ['#031326', '#0a1d36', '#223952'],
  /** Tertiary ink on the silver fog pane of the dark page. */
  fogTertiary: '#0f2339',
} as const;

/**
 * Detail-card tokens that differ from the theme sheet under a sky that sets its own ink. They hold
 * only the overrides; every other token of the nested theme comes from `@homebrain/ui`.
 */
export const CARD_INK = {
  /** Dark cards let the sky through, so their secondary and tertiary text is a step lighter. */
  dark: { t2: '#bcc4cf', t3: '#a7b0bd' },
  /**
   * Daytime fog on the dark page: the cards are the same silver pane as the forecast instead of
   * white sheets on it, under darker ink and accents of the light theme.
   */
  fog: {
    s1: '#d3dce0',
    s2: '#c5cfd5',
    s3: '#bcc7cd',
    b1: '#b1bdc4',
    b2: '#a2afb7',
    t2: '#2c3643',
    t3: '#394350',
    ac: '#1a49b8',
    ok: '#035440',
    warn: '#7d3a05',
    crit: '#a51616',
    'weather-rain': '#0a528f',
  },
  /** Module inks on the silver fog cards (rain values, the best model). */
  fogModule: { 'rain-ink': '#0b4f8a', 'best-ink': '#7a3d02' },
} as const;

/**
 * Theme the detail cards take from the sky, so their ink matches the forecast above them: a sky
 * that is dark on every page (night, twilight, daytime rain and storm) gives 'dark', the silver
 * daytime fog gives 'light'. Other daytime skies follow the page theme and return undefined, as
 * does the stylesheet for the forecast ink. It mirrors those stylesheet rules and paints nothing.
 */
export function skyInk(
  scene: Pick<SkyScene, 'light' | 'group' | 'phase'>,
): 'dark' | 'light' | undefined {
  if (!scene.light) return 'dark';
  if (scene.group === 'fog') return 'light';
  return scene.phase === 'day' && (scene.group === 'rain' || scene.group === 'storm')
    ? 'dark'
    : undefined;
}

const SKY_COLORS = ['--sky-a', '--sky-b', '--sky-glow', '--sky-la', '--sky-lb', '--sky-lglow'];
let registered = false;

/**
 * Register the sky colours as typed custom properties, once per document, so the stylesheet can
 * ease them when the scene changes. Registration is global (it also reaches shadow trees, where
 * an `@property` rule would be ignored). Where it is unsupported the sky simply swaps at once.
 */
export function registerSkyColors() {
  if (registered || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function')
    return;
  registered = true;
  for (const name of SKY_COLORS) {
    try {
      CSS.registerProperty({
        name,
        syntax: '<color>',
        inherits: true,
        initialValue: 'transparent',
      });
    } catch {
      // Already registered by another bundle of this module.
    }
  }
}
