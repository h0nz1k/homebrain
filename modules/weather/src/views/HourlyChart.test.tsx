// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMockSnapshot } from '../fixtures.js';
import { HourlyChart } from './HourlyChart.js';
import { wet } from './hourly.js';

afterEach(cleanup);

const base = buildMockSnapshot().hourly[0]!;
const hour = (i: number, pop: number, precip: number) => ({
  ...base,
  t: new Date(Date.parse(base.t) + i * 3_600_000).toISOString(),
  pop,
  precip,
  condition: 'cloudy' as const,
});

describe('graf hodinového pásu', () => {
  it('považuje za mokrou hodinu tu, která ukazuje procento srážek', () => {
    expect(wet({ pop: 0.1, precip: 0 })).toBe(false);
    expect(wet({ pop: 0.2, precip: 0 })).toBe(true);
    expect(wet({ pop: 0, precip: 0.1 })).toBe(true);
    expect(wet({ pop: null, precip: null })).toBe(false);
  });

  it('kreslí výplň jen nad mokrými hodinami a nevyhlazuje ji do suchých', () => {
    const hours = [
      hour(0, 0.1, 0),
      hour(1, 0.1, 0),
      hour(2, 0.6, 0.4),
      hour(3, 0.8, 1),
      hour(4, 0, 0),
    ];
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    const areas = container.querySelectorAll('.wx-hour-probability');
    expect(areas).toHaveLength(1);
    // The area starts at the left edge of the first wet column (x = 200 in viewBox units).
    const xs = [
      ...areas[0]!.getAttribute('d')!.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g),
    ].map((m) => Number(m[1]));
    expect(Math.min(...xs)).toBe(200);
    expect(Math.max(...xs)).toBe(400);
  });

  it('zvedá výplň od základny vedle suché hodiny a na okraji pásu ji drží v úrovni', () => {
    const hours = [
      hour(0, 0.6, 0.4),
      hour(1, 0.8, 1),
      hour(2, 0, 0),
      hour(3, 0.5, 0.2),
      hour(4, 0, 0),
    ];
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    const [edge, island] = [...container.querySelectorAll('.wx-hour-probability')].map((area) =>
      area.getAttribute('d')!,
    );
    // The first spell continues before the strip: level at its own height (110 − 0.6 × 24).
    expect(edge).toMatch(/^M0,95\.6C/);
    expect(edge).toMatch(/ 200,110L200,110H0Z$/);
    // An isolated wet hour is a hill inside its own column, from baseline to baseline.
    expect(island).toMatch(/^M300,110C/);
    expect(island).toMatch(/ 400,110L400,110H300Z$/);
  });

  it('klade noční pás na skutečný západ a východ slunce a popíše jeho hrany časem', () => {
    const hours = [hour(0, 0, 0), hour(1, 0, 0), hour(2, 0, 0), hour(3, 0, 0)];
    const start = Date.parse(hours[0]!.t);
    const sun = [
      { time: start + 1.25 * 3_600_000, type: 'set' as const },
      { time: start + 2.5 * 3_600_000, type: 'rise' as const },
    ];
    const { container } = render(
      <HourlyChart hours={hours} nights={[false, false, true, false]} selected={0} sun={sun} />,
    );
    const bands = container.querySelectorAll<HTMLElement>('.wx-hour-night');
    expect(bands).toHaveLength(1);
    // A column centre is the hour itself: 1 h 15 min lies a quarter step right of the second centre.
    expect(parseFloat(bands[0]!.style.left)).toBeCloseTo(((1.5 + 0.25) / 4) * 100, 5);
    expect(parseFloat(bands[0]!.style.width)).toBeCloseTo((1.25 / 4) * 100, 5);
    const labels = [...container.querySelectorAll<HTMLElement>('.wx-hour-sun-label')];
    expect(labels.map((label) => label.textContent)).toEqual(['11:15', '12:30']);
    expect(labels.map((label) => label.dataset.sun)).toEqual(['set', 'rise']);
    expect(labels[0]!.style.left).toBe(bands[0]!.style.left);
    expect(container.querySelectorAll('.wx-hour-sun')).toHaveLength(2);
  });

  it('bez událostí slunce stíní celý pás v noci a nic ve dne', () => {
    const hours = [hour(0, 0, 0), hour(1, 0, 0)];
    const night = render(<HourlyChart hours={hours} nights={[true, true]} selected={0} />);
    const band = night.container.querySelector<HTMLElement>('.wx-hour-night')!;
    expect([band.style.left, band.style.width]).toEqual(['0%', '100%']);
    night.unmount();
    const day = render(<HourlyChart hours={hours} nights={[false, false]} selected={0} />);
    expect(day.container.querySelector('.wx-hour-night')).toBeNull();
  });

  it('uhne popiskem času slunce pod křivku, když křivka vede horním okrajem', () => {
    const hours = [9, 9, 2, 2].map((t2m, i) => ({ ...hour(i, 0, 0), t2m }));
    const start = Date.parse(hours[0]!.t);
    const sun = [
      { time: start + 0.5 * 3_600_000, type: 'set' as const },
      { time: start + 3 * 3_600_000, type: 'rise' as const },
    ];
    const { container } = render(
      <HourlyChart hours={hours} nights={[false, true, true, false]} selected={0} sun={sun} />,
    );
    const tops = [...container.querySelectorAll<HTMLElement>('.wx-hour-sun-label')].map((label) =>
      parseFloat(label.style.top),
    );
    // The warm start runs along the top lane, the cold end leaves it free.
    expect(tops[0]).toBeGreaterThan(13);
    expect(tops[1]).toBe(1);
  });

  it('kreslí ochlazení přes nulu šikmo a čáru 0 °C mezi kladné a záporné tečky', () => {
    const hours = [1.6, 0.7, 0.2, -0.6, -1.4].map((t2m, i) => ({ ...hour(i, 0, 0), t2m }));
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    const tops = [...container.querySelectorAll<HTMLElement>('.wx-hour-dot')].map((dot) =>
      parseFloat(dot.style.top),
    );
    // Labels read 2°, 1°, 0°, −1°, −1°: every whole degree is one equal, visible step.
    const step = tops[1]! - tops[0]!;
    expect(step).toBeGreaterThan(4);
    expect(tops[2]! - tops[1]!).toBeCloseTo(step, 5);
    expect(tops[3]! - tops[2]!).toBeCloseTo(step, 5);
    expect(tops[4]).toBe(tops[3]);
    const zero = parseFloat(container.querySelector<HTMLElement>('.wx-hour-zero-level')!.style.top);
    expect(zero).toBeCloseTo(tops[2]!, 5);
    expect(tops[1]).toBeLessThan(zero);
    expect(tops[3]).toBeGreaterThan(zero);
  });

  it('označí popisek úhrnu v nočním sloupci, aby jeho halo ladilo s nočním pásem', () => {
    const hours = [hour(0, 0.6, 0.4), hour(1, 0, 0), hour(2, 0.8, 1)];
    const { container } = render(
      <HourlyChart hours={hours} nights={[false, true, true]} selected={0} />,
    );
    const peaks = [...container.querySelectorAll('.wx-hour-peak')];
    expect(peaks.map((peak) => peak.hasAttribute('data-wx-night'))).toEqual([false, true]);
  });

  it('dává pravděpodobné hodině viditelný sloupec i při nepatrném úhrnu', () => {
    const hours = [hour(0, 0.35, 0), hour(1, 0.25, 0), hour(2, 0.9, 2)];
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    const bars = [...container.querySelectorAll('.wx-hour-bar')].map((bar) =>
      Number(bar.getAttribute('height')),
    );
    expect(bars).toHaveLength(2);
    expect(bars[0]).toBeGreaterThanOrEqual(4);
    expect(bars[1]).toBe(24);
  });
});
