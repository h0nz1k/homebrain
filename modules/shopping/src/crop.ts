/**
 * Geometry of a leaflet cut-out (#303): which part of the page the detail shows and how.
 *
 * Why: the importer marks the product on a whole leaflet page (`box`, shares 0–1). The detail
 * shows only that part, scaled to fit a fixed-height frame with the right aspect ratio, which
 * depends on the natural size of the page (known after the picture loads).
 *
 * Where it ends: pure numbers for CSS (ratio and percentages), no DOM, no measuring. It does not
 * decide whether the cut-out shows the right product; the caption says it may not.
 */

export type Box = readonly [number, number, number, number];

/** Extra page around the cut-out in the enlarged view, as a share of the box size per side. */
export const ZOOM_MARGIN = 0.6;

export interface Crop {
  /** Width / height of the shown part in pixels of the page. */
  ratio: number;
  /** Image width as % of the viewport width. */
  width: number;
  /** Image offset as % of the viewport width / height (negative = page moved left / up). */
  left: number;
  top: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** The box with a margin of page around it, clamped to the page. */
export function widen(box: Box, margin = ZOOM_MARGIN): Box {
  const [x, y, w, h] = box;
  const x0 = clamp01(x - w * margin);
  const y0 = clamp01(y - h * margin);
  const x1 = clamp01(x + w * (1 + margin));
  const y1 = clamp01(y + h * (1 + margin));
  return [x0, y0, x1 - x0, y1 - y0];
}

/**
 * CSS numbers that show `box` of a page `naturalWidth` × `naturalHeight` in a viewport whose
 * aspect ratio is `ratio`: the image is `width`% of the viewport, moved by `left`/`top` %.
 */
export function crop(box: Box, naturalWidth: number, naturalHeight: number): Crop {
  const [x, y, w, h] = box;
  const cw = Math.min(w, 1 - x) || w;
  const ch = Math.min(h, 1 - y) || h;
  return {
    ratio: (cw * naturalWidth) / (ch * naturalHeight),
    width: 100 / cw,
    left: (-100 * x) / cw,
    top: (-100 * y) / ch,
  };
}

/** Size in px of a viewport with `ratio` fitted into `frameWidth` × `frameHeight` (contain). */
export function fit(ratio: number, frameWidth: number, frameHeight: number) {
  const width = Math.min(frameWidth, frameHeight * ratio);
  return { width, height: width / ratio };
}

/** Where the original box lies inside the widened one, in % (the outline of the enlarged view). */
export function inner(box: Box, outer: Box) {
  const [x, y, w, h] = box;
  const [ox, oy, ow, oh] = outer;
  return {
    left: ((x - ox) / ow) * 100,
    top: ((y - oy) / oh) * 100,
    width: (w / ow) * 100,
    height: (h / oh) * 100,
  };
}
