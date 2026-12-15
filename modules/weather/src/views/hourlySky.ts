import type { BlendPoint } from '../contract.js';
import { isCurrentHour } from './hourly.js';
import { skyScene, type SkyScene, type SunEvent } from './sky.js';

/** One stop per column. A transparent stop leaves the actual sky (including its texture) intact. */
interface SkyStop {
  scene: SkyScene;
  light: string;
  dark: string;
}

const DUSK = { light: '#ffb483', dark: '#975f77' };
/**
 * Storm on the dark surface: violet cloud lit by an amber flash, so a thunder hour no longer
 * reads as one more dark rain column.
 */
const STORM_DARK = 'color-mix(in srgb,#6b55a8 72%,#d9962e)';
/**
 * The light page lays its wash at 62 % opacity. Night, twilight and storm are dark, so cap their
 * alpha at 48 %: 0.48 × 0.62 ≈ 30 % coverage. Night stays recognisably blue, not a dark slab.
 */
const HEAVY_LIGHT_ALPHA = 48;
const fair = (scene: SkyScene) => scene.group === 'clear' || scene.group === 'partly';
const daylight = (scene: SkyScene) => scene.phase === 'day' || scene.phase === 'low';

/**
 * Sample the shared sky at the centre of each hour. At a steep crossing, twilight can fall
 * entirely between two samples. Give the nearest forecast hour its colour in that case.
 * The clock marker stays at the exact crossing, independent of the width of the colour ramp.
 *
 * Hours that look like the observation stay transparent, so the hero's own sky and glass
 * continue unchanged: same scene, or fair weather (clear/partly) in the same light (day/low
 * sun, or night). Only a real change of weather or light tints the strip. A warm dusk spills
 * a weaker glow into both neighbours, so sunset spreads over about two columns. On the light
 * page night, twilight and storm stay translucent (≤ 30 % coverage); a picked later day opens on glass.
 * Colours only: the vertical fade and the opacity per theme live in weatherStyles.
 */
export function hourlySky(
  hours: Pick<BlendPoint, 't' | 'condition'>[],
  now: number,
  current: SkyScene,
  sun: SunEvent[],
): SkyStop[] {
  // A picked later day starts at midnight. Its leading night hours keep the hero's glass, so the
  // first visible columns match the hero; night only shows from the evening on (or after scrolling).
  const leadingNight =
    hours.length > 0 &&
    Date.parse(hours[0]!.t) > now &&
    !isCurrentHour(Date.parse(hours[0]!.t), now);
  let opening = leadingNight;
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
      opening || scene.phase === current.phase || (daylight(scene) && daylight(current));
    if (
      (scene.phase === current.phase && scene.group === current.group) ||
      (sameLight && fair(scene) && fair(current))
    )
      return { scene, light: 'transparent', dark: 'transparent' };

    // The daylight palette keeps snow icy even with low sun. At dusk only fair skies pick
    // up a strong warm tone. Rain and thunder keep the deeper colour of their clouds.
    const dusk = scene.phase === 'twilight' && fair(scene);
    const dark = dusk ? DUSK.dark : scene.group === 'storm' ? STORM_DARK : scene.top;
    // The light surface keeps dark labels across midnight. Use a clear, muted night blue
    // instead of putting the unmodified night palette behind that ink.
    const base = dusk
      ? DUSK.light
      : (scene.light?.top ?? `color-mix(in srgb,${scene.top} 40%,#6f8fe6)`);
    // Night, twilight and storm come from the dark palette. Cap them so they never form a slab.
    const heavy = !dusk && (!scene.light || scene.group === 'storm');
    const light = heavy ? `color-mix(in srgb,${base} ${HEAVY_LIGHT_ALPHA}%,transparent)` : base;
    return { scene, light, dark };
  });
  return stops.map((stop, i) => {
    if (isCurrentHour(Date.parse(hours[i]!.t), now)) return stop;
    if (stop.scene.phase === 'twilight' && fair(stop.scene)) return stop;
    const glow = [stops[i - 1], stops[i + 1]].some(
      (n) => n?.scene.phase === 'twilight' && fair(n.scene),
    );
    if (!glow) return stop;
    const warm = (palette: 'light' | 'dark') =>
      `color-mix(in srgb,${stop[palette]},${DUSK[palette]} 45%)`;
    return { ...stop, light: warm('light'), dark: warm('dark') };
  });
}

/**
 * One continuous horizontal wash, with no extra photos or edges between hours. Interpolate
 * from centre to centre (a full column on each side of sunset), extending into the gutters.
 */
export function skyGradient(stops: SkyStop[], palette: 'light' | 'dark'): string {
  if (stops.length < 2) return stops[0]?.[palette] ?? 'transparent';
  const colors = stops.map(
    (stop, i) =>
      `${stop[palette]} calc(var(--wx-hour-inset) + ${i + 0.5} * var(--wx-column-width))`,
  );
  return `linear-gradient(90deg, ${colors.join(', ')})`;
}
