import type { BlendPoint } from '../contract.js';
import { hourPosition, isCurrentHour } from './hourly.js';
import { skyScene, type SkyScene, type SunEvent } from './sky.js';

/** One stop per column. A transparent stop leaves the actual sky (including its texture) intact. */
interface SkyStop {
  scene: SkyScene;
  light: string;
  dark: string;
  edge?: { type: SunEvent['type']; x: number };
}

const DUSK = { light: '#ffb483', dark: '#975f77' };

/** Scale the HSL saturation of a `#rrggbb` colour by `keep`; hue and lightness stay. */
function desaturate(hex: string, keep: number): string {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const middle = (Math.max(...rgb) + Math.min(...rgb)) / 2;
  return `#${rgb
    .map((channel) =>
      Math.round(middle + (channel - middle) * keep)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/**
 * The glow of a sunrise or sunset as the strip paints it. Under fog or overcast the low sun only
 * reaches the ground diffused: 60 % less saturation and a thinner layer. Any other sky keeps the
 * full colour. Colours only; where the glow appears is decided in `hourlySky`.
 */
export function duskGlow(shown: Pick<SkyScene, 'group'>): { light: string; dark: string } {
  if (shown.group !== 'fog' && shown.group !== 'grey') return DUSK;
  const veiled = (color: string) => `color-mix(in srgb,${desaturate(color, 0.4)} 60%,transparent)`;
  return { light: veiled(DUSK.light), dark: veiled(DUSK.dark) };
}
/**
 * Storm on the dark surface: violet cloud lit by an amber flash, so a thunder hour no longer
 * reads as one more dark rain column.
 */
const STORM_DARK = 'color-mix(in srgb,#6b55a8 72%,#d9962e)';
/**
 * The light page lays its wash at 62 % opacity. Night, twilight and storm are dark, so cap their
 * alpha at 48 %: 0.48 × 0.62 ≈ 30 % coverage. Night stays recognisably blue, not a dark slab.
 */
const HEAVY_LIGHT_ALPHA = '48%';
/**
 * Night and twilight take their alpha from the stylesheet, which knows the surface under the
 * strip: pale fog and overcast cards lower it so the band stays a tint of the card.
 */
const NIGHT_LIGHT_ALPHA = `var(--wx-night-alpha,${HEAVY_LIGHT_ALPHA})`;
const fair = (scene: SkyScene) => scene.group === 'clear' || scene.group === 'partly';
const daylight = (scene: SkyScene) => scene.phase === 'day' || scene.phase === 'low';

/**
 * Sample the shared sky at the centre of each hour. At a steep crossing, twilight can fall
 * entirely between two samples. Give the nearest forecast hour its colour in that case.
 * The night edge and the clock marker share the exact crossing within that column.
 *
 * Hours that look like the header sky stay transparent, so its own sky and glass continue
 * unchanged. That sky is the observation (`current`) unless a picked moment is `shown` (#228);
 * the current-hour column always keeps the observed scene. Transparent means the same scene,
 * the same fog or overcast across daylight phases, or fair weather in the same light.
 * Only fair neighbours pick up the warm edges of a sunrise or sunset, muted while the shown sky
 * is fog or overcast (`duskGlow`). On the light page night, twilight and storm stay translucent
 * (≤ 30 % coverage, less through `--wx-night-alpha`); a picked later day opens on glass.
 * Colours only: the vertical fade and the opacity per theme live in weatherStyles.
 */
export function hourlySky(
  hours: Pick<BlendPoint, 't' | 'condition'>[],
  now: number,
  current: SkyScene,
  sun: SunEvent[],
  shown: SkyScene = current,
): SkyStop[] {
  // A picked later day starts at midnight. Its leading night hours keep the hero's glass, so the
  // first visible columns match the hero; night only shows from the evening on (or after scrolling).
  const leadingNight =
    hours.length > 0 &&
    Date.parse(hours[0]!.t) > now &&
    !isCurrentHour(Date.parse(hours[0]!.t), now);
  // Only while the header shows now: a picked moment already paints that day's own sky.
  let opening = leadingNight && shown === current;
  const glow = duskGlow(shown);
  const stops = hours.map(({ t, condition }) => {
    const time = Date.parse(t);
    const crossing = sun.find(
      ({ time: at }) => at > now && at >= time - 1_800_000 && at < time + 1_800_000,
    );
    const scene = isCurrentHour(time, now)
      ? current
      : skyScene(condition, new Date(crossing?.time ?? time));
    opening &&= scene.phase === 'night';
    const sameLight =
      opening || scene.phase === shown.phase || (daylight(scene) && daylight(shown));
    const continuousCover =
      (scene.group === 'fog' || scene.group === 'grey') && daylight(scene) && daylight(shown);
    if (
      (scene.group === shown.group && (scene.phase === shown.phase || continuousCover)) ||
      (sameLight && fair(scene) && fair(shown))
    )
      return { scene, light: 'transparent', dark: 'transparent' };

    // The daylight palette keeps snow icy even with low sun. At dusk only fair skies pick
    // up a strong warm tone. Rain and thunder keep the deeper colour of their clouds.
    const dusk = scene.phase === 'twilight' && fair(scene);
    // A dark surface uses white labels. Limit the silver tint when fog is only in the forecast.
    const dark = dusk
      ? glow.dark
      : scene.group === 'storm'
        ? STORM_DARK
        : scene.group === 'fog' && daylight(scene)
          ? `color-mix(in srgb,${scene.top} 55%,transparent)`
          : scene.top;
    // The light surface keeps dark labels across midnight. Use a deep, clear night blue
    // instead of putting the unmodified night palette behind that ink.
    const base = dusk
      ? glow.light
      : (scene.light?.top ?? `color-mix(in srgb,${scene.top} 62%,#4a6cd0)`);
    // Night, twilight and storm come from the dark palette. Cap them so they never form a slab.
    const heavy = !dusk && (!scene.light || scene.group === 'storm');
    const alpha = scene.light ? HEAVY_LIGHT_ALPHA : NIGHT_LIGHT_ALPHA;
    const light = heavy ? `color-mix(in srgb,${base} ${alpha},transparent)` : base;
    return { scene, light, dark };
  });
  const wash: SkyStop[] = stops.map((stop, i) => {
    if (isCurrentHour(Date.parse(hours[i]!.t), now)) return stop;
    // Only daylight warms towards the sun. The night side takes its share of the glow from the
    // ramp in `skyGradient` and is plain night again by its own column centre.
    if (!fair(stop.scene) || !daylight(stop.scene)) return stop;
    const lit = [stops[i - 1], stops[i + 1]].some(
      (n) => n?.scene.phase === 'twilight' && fair(n.scene),
    );
    if (!lit) return stop;
    const warm = (palette: 'light' | 'dark') =>
      `color-mix(in srgb,${stop[palette]},${glow[palette]} 45%)`;
    return { ...stop, light: warm('light'), dark: warm('dark') };
  });
  for (const { time, type } of sun) {
    const x = hourPosition(hours, time);
    const stop = wash[Math.floor(x)];
    if (stop) stop.edge = { type, x };
  }
  return wash;
}

/** Half of the 10 px ramp that brings the night in, centred on the sunrise or sunset. */
const EDGE = 5;

/**
 * Blend weather between column centres. At the sun marker the night comes in over a 10 px ramp
 * centred on the marker: no hard seam, and no blur that starts before the sunset. A warm
 * day side carries 40 % of its glow across the ramp and lets it fade into the night by the next
 * column centre, so orange never meets night blue at a vertical line. Horizontal only; the
 * vertical ends of the wash are a mask in weatherStyles.
 */
export function skyGradient(stops: SkyStop[], palette: 'light' | 'dark'): string {
  if (stops.length < 2) return stops[0]?.[palette] ?? 'transparent';
  const colors = stops.map((stop, i) => {
    if (!stop.edge) return `${stop[palette]} calc(${i + 0.5} * var(--wx-column-width))`;
    const { type, x } = stop.edge;
    const direction = type === 'set' ? 1 : -1;
    const onDaySide = daylight(stop.scene) || (stop.scene.phase === 'twilight' && fair(stop.scene));
    const day = onDaySide ? stop : (stops[i - direction] ?? stop);
    const night = onDaySide ? (stops[i + direction] ?? stop) : stop;
    const lit = day[palette] !== 'transparent' && fair(day.scene);
    const dusk = lit ? `color-mix(in srgb,${night[palette]},${day[palette]} 40%)` : night[palette];
    const at = `${x} * var(--wx-column-width)`;
    return type === 'set'
      ? `${day[palette]} calc(${at} - ${EDGE}px), ${dusk} calc(${at} + ${EDGE}px)`
      : `${dusk} calc(${at} - ${EDGE}px), ${day[palette]} calc(${at} + ${EDGE}px)`;
  });
  return `linear-gradient(90deg, ${colors.join(', ')})`;
}
