import type { BlendPoint } from '../contract.js';
import { isCurrentHour } from './hourly.js';
import { skyScene, type SkyScene, type SunEvent } from './sky.js';

/** One stop per column. A transparent stop leaves the actual sky (including its texture) intact. */
interface SkyStop {
  scene: SkyScene;
  light: string;
  dark: string;
}

/**
 * Sample the shared sky at the centre of each hour. At a steep crossing, twilight can fall
 * entirely between two samples. Give the nearest forecast hour its colour in that case.
 * The clock marker stays at the exact crossing, independent of the width of the colour ramp.
 */
export function hourlySky(
  hours: Pick<BlendPoint, 't' | 'condition'>[],
  now: number,
  current: SkyScene,
  sun: SunEvent[],
): SkyStop[] {
  return hours.map(({ t, condition }) => {
    const time = Date.parse(t);
    const crossing = sun.find(
      ({ time: at }) => at > now && at >= time - 1_800_000 && at < time + 1_800_000,
    );
    const scene = isCurrentHour(time, now)
      ? current
      : skyScene(condition, new Date(crossing?.time ?? time));
    if (scene.phase === current.phase && scene.group === current.group)
      return { scene, light: 'transparent', dark: 'transparent' };

    // The daylight palette keeps snow icy even with low sun. At dusk only fair skies pick
    // up a strong warm tone. Rain and thunder keep the deeper colour of their clouds.
    const fair = scene.group === 'clear' || scene.group === 'partly';
    const dusk = scene.phase === 'twilight' && fair;
    const dark = dusk ? '#975f77' : scene.top;
    // The light surface keeps dark labels across midnight. Use a cool, muted indigo
    // instead of putting the unmodified night palette behind that ink.
    const light = dusk
      ? '#ffb483'
      : (scene.light?.top ?? `color-mix(in srgb,${scene.top} 51%,#97b1ff)`);
    return { scene, light, dark };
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
