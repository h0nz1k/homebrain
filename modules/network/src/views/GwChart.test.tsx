import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GATEWAY_SAMPLE_S, GATEWAY_WINDOW_S, GwChart } from './GwChart.js';

const now = 100_000;
const start = now - GATEWAY_WINDOW_S;
const chartProps = {
  title: 'Odezva routeru',
  now,
  format: (value: number) => `${value}\u00a0ms`,
  tone: 'ok',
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
    expect(coordinates[0]).toEqual(['0,75', `${(600 / 86_400) * 100},50`]);
    expect(coordinates[1]?.[1]).toBe('100,0');
    expect(screen.getByTestId('gateway-chart-end').getAttribute('cx')).toBe('98%');
  });

  it('keeps the dashed reference within the axis and summarizes it in Czech', () => {
    render(
      <GwChart {...chartProps} reference={{ kind: 'limit', value: 50 }} points={[[now, 10]]} />,
    );

    const image = screen.getByRole('img', {
      name: 'Odezva routeru za 24\u00a0h, špička\u00a010\u00a0ms, limit 50\u00a0ms',
    });
    expect(image.textContent).toContain('60\u00a0ms');
    expect(image.textContent).toContain('před\u00a024\u00a0h');
    expect(image.textContent).toContain('před\u00a012\u00a0h');
    expect(image.textContent).toContain('teď');
    const line = screen.getByTestId('gateway-chart-reference');
    expect(line.getAttribute('stroke-dasharray')).toBe('4 3');
    expect(parseFloat(line.getAttribute('y1')!)).toBeGreaterThan(24);
    expect(parseFloat(line.getAttribute('y1')!)).toBeLessThan(76);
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
});
