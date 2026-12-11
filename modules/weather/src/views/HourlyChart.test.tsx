// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMockSnapshot } from '../fixtures.js';
import { HourlyChart, precipitationBar } from './HourlyChart.js';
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

  it('kreslí srážky jako pilulky na jedné pevné škále, bez plochy pravděpodobnosti', () => {
    const hours = [
      hour(0, 0.9, 0.05),
      hour(1, 0.4, 0.3),
      hour(2, 0.6, 1),
      hour(3, 0.8, 6),
      hour(4, 0.9, 20),
      hour(5, 0.5, 0),
    ];
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    expect(container.querySelector('.wx-hour-probability')).toBeNull();
    const bars = [...container.querySelectorAll('.wx-hour-bar')];
    // A trace and a merely likely hour draw nothing; their chance is the percentage in the tile.
    expect(bars).toHaveLength(4);
    const heights = bars.map((bar) => Number(bar.getAttribute('height')));
    heights.slice(1).forEach((height, i) => expect(height).toBeGreaterThan(heights[i]! + 3));
    expect(heights.at(-1)).toBe(36);
    // All pills stand on one baseline and are equally wide.
    expect(
      new Set(
        bars.map((bar) => Number(bar.getAttribute('y')) + Number(bar.getAttribute('height'))),
      ),
    ).toEqual(new Set([110]));
    expect(new Set(bars.map((bar) => bar.getAttribute('width')))).toEqual(new Set(['44']));
    expect(precipitationBar(0.1)).toBeCloseTo(3 + 33 * Math.sqrt(0.1 / 16), 5);
    expect(precipitationBar(null)).toBe(0);
  });

  it('popisuje úhrn jen jednou: u maxima, nebo u vybrané mokré hodiny', () => {
    const hours = [hour(0, 0, 0), hour(1, 0.6, 0.4), hour(2, 0.8, 3), hour(3, 0.6, 0.4)];
    const nights = [false, false, true, true];
    const view = render(<HourlyChart hours={hours} nights={nights} selected={0} />);
    const peak = () => [...view.container.querySelectorAll<HTMLElement>('.wx-hour-peak')];
    expect(peak().map((label) => label.textContent)).toEqual(['3,0 mm']);
    expect(peak()[0]!.style.left).toBe('62.5%');
    expect(peak()[0]!.hasAttribute('data-wx-night')).toBe(true);
    const guide = () => view.container.querySelector('.wx-hour-guide')!.getAttribute('d')!;
    // The guide of a dry hour runs through the whole plot.
    expect(guide()).toBe('M50,0V112');
    view.rerender(<HourlyChart hours={hours} nights={nights} selected={1} />);
    expect(peak().map((label) => label.textContent)).toEqual(['0,4 mm']);
    expect(peak()[0]!.style.left).toBe('37.5%');
    // It leaves a gap for the amount label of its own hour and continues to the bottom.
    expect(guide()).toMatch(/^M150,0V[\d.]+M150,[\d.]+V112$/);
  });

  it('na suchém pásu nechá křivce celou výšku plotu a nekreslí žádný popisek úhrnu', () => {
    const hours = [20, 16, 12].map((t2m, i) => ({ ...hour(i, 0.1, 0), t2m }));
    const { container } = render(
      <HourlyChart hours={hours} nights={hours.map(() => false)} selected={0} />,
    );
    const tops = [...container.querySelectorAll<HTMLElement>('.wx-hour-dot')].map((dot) =>
      parseFloat(dot.style.top),
    );
    expect(tops).toEqual([6, 56.5, 107]);
    expect(container.querySelector('.wx-hour-peak')).toBeNull();
    expect(container.querySelector('.wx-hour-bar')).toBeNull();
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
    // Both edges are a real sunset and sunrise inside the strip, so both fade.
    expect(bands[0]!.dataset.softStart).toBe('true');
    expect(bands[0]!.dataset.softEnd).toBe('true');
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
    // The night goes on beyond both ends of the strip: no fade there.
    expect(band.dataset.softStart).toBeUndefined();
    expect(band.dataset.softEnd).toBeUndefined();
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
});
