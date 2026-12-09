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

  it('klade noční pás přesně přes noční sloupce až k základně grafu', () => {
    const hours = [hour(0, 0, 0), hour(1, 0, 0), hour(2, 0, 0), hour(3, 0, 0)];
    const { container } = render(
      <HourlyChart hours={hours} nights={[false, true, true, false]} selected={0} />,
    );
    const bands = container.querySelectorAll<HTMLElement>('.wx-hour-night');
    expect(bands).toHaveLength(1);
    expect(bands[0]!.style.left).toBe('25%');
    expect(bands[0]!.style.width).toBe('50%');
    expect(parseFloat(bands[0]!.style.bottom)).toBeCloseTo((6 / 76) * 100, 3);
    expect(bands[0]!.hasAttribute('data-from-start')).toBe(false);
    expect(bands[0]!.hasAttribute('data-to-end')).toBe(false);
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
