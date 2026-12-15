import type { BlendPoint } from '../contract.js';
import { isCurrentHour } from './hourly.js';
import { skyScene, type SkyScene, type SunEvent } from './sky.js';

/** Coordinates in column widths. Each layer fades in over the previous, still opaque layer. */
interface SkyLayer {
  scene: SkyScene;
  start: number;
  solid: number;
  end: number;
}

/**
 * Compose the sky in track coordinates. Each centre shows its own scene, including the observed
 * sky at Teď. The same solar elevation as the hero drives twilight. If a whole-hour sample misses
 * twilight, add the actual horizon crossing between the two centres, without adding a column.
 * Later layers paint last, so a crossfade never exposes the page between adjacent textures.
 */
export function hourlySky(
  hours: Pick<BlendPoint, 't' | 'condition'>[],
  now: number,
  current: SkyScene,
  sun: SunEvent[],
): SkyLayer[] {
  const layers: SkyLayer[] = [];
  let previousCenter = 0;
  function paint(scene: SkyScene, center: number) {
    const last = layers.at(-1);
    if (!last || last.scene.group !== scene.group || last.scene.phase !== scene.phase) {
      if (last) last.end = center;
      layers.push({ scene, start: previousCenter, solid: last ? center : 0, end: hours.length });
    }
    previousCenter = center;
  }

  hours.forEach(({ t, condition }, i) => {
    const time = Date.parse(t);
    const scene = isCurrentHour(time, now) ? current : skyScene(condition, new Date(time));
    const previous = hours[i - 1];
    if (previous && scene.phase !== 'twilight' && layers.at(-1)?.scene.phase !== 'twilight') {
      const before = Date.parse(previous.t);
      const event = sun.find(({ time: at }) => at > before && at < time && at > now);
      if (event) {
        const fraction = (event.time - before) / (time - before);
        const sky = skyScene(fraction < 0.5 ? previous.condition : condition, new Date(event.time));
        paint(sky, i - 0.5 + fraction);
      }
    }
    paint(scene, i + 0.5);
  });
  return layers;
}
