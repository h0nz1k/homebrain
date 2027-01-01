import { expect, it } from 'vitest';
import { dragOffsets, dropIndex } from './reorder.js';

// The third row is taller: a long name wraps to two lines.
const boxes = [
  { top: 100, height: 50 },
  { top: 150, height: 50 },
  { top: 200, height: 80 },
  { top: 280, height: 50 },
];

it('takes a row over at its middle, in both directions', () => {
  expect(dropIndex(boxes, 0, 0)).toBe(0);
  expect(dropIndex(boxes, 0, 24)).toBe(0);
  expect(dropIndex(boxes, 0, 26)).toBe(1);
  expect(dropIndex(boxes, 0, 900)).toBe(3);
  expect(dropIndex(boxes, 3, -39)).toBe(3);
  expect(dropIndex(boxes, 3, -41)).toBe(2);
  expect(dropIndex(boxes, 3, -900)).toBe(0);
});

it('moves passed rows aside and keeps the held row inside the list', () => {
  expect(dragOffsets(boxes, 0, 2, 110)).toEqual([110, -50, -50, 0]);
  expect(dragOffsets(boxes, 0, 3, 900)).toEqual([180, -50, -50, -50]);
  expect(dragOffsets(boxes, 2, 0, -900)).toEqual([80, 80, -100, 0]);
});

it('rests exactly where the row will be after the save', () => {
  expect(dragOffsets(boxes, 0, 2, null)).toEqual([130, -50, -50, 0]);
  expect(dragOffsets(boxes, 2, 0, null)).toEqual([80, 80, -100, 0]);
});
