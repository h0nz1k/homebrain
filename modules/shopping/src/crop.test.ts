import { expect, it } from 'vitest';
import { crop, fit, inner, widen } from './crop.js';

it('shows the box of a portrait page with its own aspect ratio', () => {
  // 800 × 1130 page, the product in the upper left third.
  const geometry = crop([0.1, 0.2, 0.3, 0.25], 800, 1130);
  expect(geometry.ratio).toBeCloseTo(240 / 282.5, 6);
  expect(geometry.width).toBeCloseTo(100 / 0.3, 6);
  expect(geometry.left).toBeCloseTo(-100 / 3, 6);
  expect(geometry.top).toBeCloseTo(-80, 6);
  // A tall cut-out fills the 220 px height and is narrower than a 328 px frame.
  const size = fit(geometry.ratio, 328, 220);
  expect(size.height).toBeCloseTo(220, 6);
  expect(size.width).toBeCloseTo(220 * geometry.ratio, 6);
});

it('shows the box of a landscape page with its own aspect ratio', () => {
  const geometry = crop([0.5, 0.1, 0.5, 0.2], 1400, 900);
  expect(geometry.ratio).toBeCloseTo(700 / 180, 6);
  expect(geometry.width).toBeCloseTo(200, 6);
  expect(geometry.left).toBeCloseTo(-100, 6);
  expect(geometry.top).toBeCloseTo(-50, 6);
  // A wide cut-out fills the width and leaves room above and below.
  const size = fit(geometry.ratio, 328, 220);
  expect(size.width).toBeCloseTo(328, 6);
  expect(size.height).toBeCloseTo(328 / geometry.ratio, 6);
});

it('keeps a box that ends within the tolerance inside the page', () => {
  const geometry = crop([0.5, 0, 0.5005, 1], 1000, 1000);
  expect(geometry.ratio).toBeCloseTo(0.5, 6);
  expect(geometry.width).toBeCloseTo(200, 6);
});

it('widens the cut-out with surroundings, clamped to the page', () => {
  const [x, y, w, h] = widen([0.4, 0.4, 0.2, 0.1]);
  expect(x).toBeCloseTo(0.28, 6);
  expect(y).toBeCloseTo(0.34, 6);
  expect(w).toBeCloseTo(0.44, 6);
  expect(h).toBeCloseTo(0.22, 6);
  expect(widen([0, 0, 0.5, 1])).toEqual([0, 0, 0.8, 1]);
  const mark = inner([0.4, 0.4, 0.2, 0.1], [x, y, w, h]);
  expect(mark.left).toBeCloseTo((0.12 / 0.44) * 100, 6);
  expect(mark.width).toBeCloseTo((0.2 / 0.44) * 100, 6);
});
