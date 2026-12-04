import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GATEWAY_SAMPLE_S, GATEWAY_WINDOW_S, GwChart } from './GwChart.js';

const now = 100_000;
const start = now - GATEWAY_WINDOW_S;
const chartProps = {
  title: 'Odezva routeru',
  now,
  format: (value: number) => `${value}\u00a0ms`,
  testId: 'chart',
} as const;

afterEach(cleanup);

describe('GwChart', () => {
  it('uses timestamp positions and splits gaps longer than two sample intervals', () => {
    render(
      <GwChart
        {...chartProps}
        points={[
          [start - 1, 200],
          [start, 10],
          [start + 2 * GATEWAY_SAMPLE_S, 20],
          [now - GATEWAY_SAMPLE_S, 30],
          [now, 40],
          [now + 1, 200],
        ]}
      />,
    );

    const segments = screen.getAllByTestId('gateway-chart-segment');
    expect(segments).toHaveLength(2);
    const coordinates = segments.map((segment) => segment.getAttribute('points')?.split(' '));
    expect(coordinates[0]).toEqual(['0,80', `${(600 / 86_400) * 100},60`]);
    expect(coordinates[1]?.[1]).toBe('100,20');
    expect(screen.getByTestId('gateway-chart-end').getAttribute('cx')).toBe('98%');
  });

  it('names off-scale references in words in the header row, never over the plot', () => {
    render(
      <GwChart {...chartProps} reference={{ kind: 'limit', value: 50 }} points={[[now, 10]]} />,
    );

    const image = screen.getByRole('img', {
      name: 'Odezva routeru za 24\u00a0h, špička\u00a010\u00a0ms, limit 50\u00a0ms (mimo graf)',
    });
    expect(image.textContent).toContain('15\u00a0ms');
    expect(image.textContent).toContain('před\u00a024\u00a0h');
    expect(image.textContent).toContain('před\u00a012\u00a0h');
    expect(image.textContent).toContain('teď');
    expect(image.textContent).not.toContain('↑');
    expect(image.textContent).not.toContain('mimo graf');
    const hint = screen.getByText('limit 50 ms (mimo graf)');
    expect(hint.getAttribute('data-off-scale')).toBe('true');
    expect(hint.closest('.gw-trend-title')?.textContent).toBe(
      'Odezva routerulimit 50\u00a0ms (mimo graf)',
    );
    expect(screen.queryByTestId('gateway-chart-reference')).toBeNull();
  });

  it('puts the zero label on the baseline, left of the plot', () => {
    render(<GwChart {...chartProps} points={[[now, 10]]} />);

    const zero = screen.getByText('0', { exact: true });
    expect(zero.getAttribute('y')).toBe('86%');
    expect(zero.getAttribute('x')).toBe('0');
    expect(zero.getAttribute('text-anchor')).toBe('end');
    expect(screen.getByText('před 24 h').getAttribute('x')).toBe('2%');
  });

  it('draws the limit on the axis and clips the warning stroke to the area above it', () => {
    render(
      <GwChart
        {...chartProps}
        reference={{ kind: 'limit', value: 50 }}
        points={[
          [now - 300, 10],
          [now, 140],
        ]}
      />,
    );

    const line = screen.getByTestId('gateway-chart-reference');
    expect(line.getAttribute('stroke-dasharray')).toBe('4 3');
    expect(parseFloat(line.getAttribute('y1')!)).toBeGreaterThan(16);
    expect(parseFloat(line.getAttribute('y1')!)).toBeLessThan(86);
    const note = screen.getByText('limit 50 ms');
    expect(note.getAttribute('data-off-scale')).toBeNull();
    expect(screen.getByRole('img').contains(note)).toBe(false);
    const warning = screen.getByRole('img').querySelector('polyline.gw-chart-warn');
    expect(warning?.getAttribute('clip-path')).toMatch(/^url\(#.+\)$/);
    expect(screen.getByTestId('gateway-chart-segment').classList.contains('gw-chart-warn')).toBe(
      false,
    );
  });

  it('clips outage bands to the window and breaks a line even across a short outage', () => {
    render(
      <GwChart
        {...chartProps}
        points={[
          [now - 900, 12],
          [now - 600, 14],
          [now - 300, 12],
          [now, 14],
        ]}
        outages={[
          [start - 300, start + 300],
          [now - 550, now - 400],
          [now + 1, now + 300],
        ]}
      />,
    );

    const bands = screen.getAllByTestId('gateway-chart-outage');
    expect(bands).toHaveLength(2);
    expect(bands[0]?.getAttribute('x')).toBe('2%');
    expect(screen.getAllByTestId('gateway-chart-segment')).toHaveLength(2);
    expect(screen.getByRole('img', { name: /vyznačený výpadek/ })).toBeTruthy();
  });

  it('can keep samples inside outage bands (router latency during an internet outage)', () => {
    render(
      <GwChart
        {...chartProps}
        hideSamplesInOutages={false}
        points={[
          [now - 900, 1.2],
          [now - 600, 1.4],
          [now - 300, 1.2],
          [now, 1.3],
        ]}
        outages={[[now - 700, now]]}
      />,
    );

    expect(screen.getAllByTestId('gateway-chart-outage')).toHaveLength(1);
    expect(screen.getAllByTestId('gateway-chart-segment')).toHaveLength(1);
    expect(screen.getByTestId('gateway-chart-end').getAttribute('cx')).toBe('98%');
  });
});
