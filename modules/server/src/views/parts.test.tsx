import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fmtPct } from '../format.js';
import { Trend } from './parts.js';

const END = Date.parse('2026-01-02T00:00:00Z');
const MINUTE = 60_000;

afterEach(cleanup);

describe('Trend', () => {
  it('umístí vzorky podle času, rozdělí výpadek a označí poslední vzorek', () => {
    render(
      <Trend
        title="Procesor"
        history={{
          hours: 24,
          series: {
            cpu: [
              [END - 10 * MINUTE, 35],
              [(END - 720 * MINUTE) / 1000, 20],
              [(END - 730 * MINUTE) / 1000, 10],
              [END - 15 * MINUTE, 65],
              [END - 1450 * MINUTE, 99],
            ],
          },
        }}
        metrics={[{ series: 'cpu' }]}
        format={fmtPct}
        updatedAt={new Date(END).toISOString()}
      />,
    );

    const chart = screen.getByRole('img', { name: /Procesor, vývoj za 24\sh\. špička 65\s%/ });
    expect(
      Array.from(chart.querySelectorAll('polyline'), (line) => line.getAttribute('points')),
    ).toEqual(['493.06,58.00 500.00,52.00', '989.58,25.00 993.06,43.00']);
    expect(chart.querySelector('path')?.getAttribute('d')).toBe('M993.06,43.00h0');
    expect(chart.querySelector('.srv-chart-limit')).toBeNull();
    expect(screen.getByText(/^před 24\sh$/)).toBeTruthy();
    expect(screen.getByText(/^před 12\sh$/)).toBeTruthy();
    expect(screen.getByText('teď')).toBeTruthy();
  });

  it('vykreslí skutečný limit na pevné procentní stupnici a zahrne ho do popisu', () => {
    render(
      <Trend
        title="Paměť"
        history={{ hours: 24, series: { memory: [[END, 40]] } }}
        metrics={[{ series: 'memory' }]}
        format={fmtPct}
        updatedAt={new Date(END).toISOString()}
        warnLimit={90}
      />,
    );

    const chart = screen.getByRole('img', { name: /Paměť.*špička 40\s%\. limit 90\s%/ });
    const limit = chart.querySelector('.srv-chart-limit');
    expect(limit?.getAttribute('stroke-dasharray')).toBe('4 3');
    expect(limit?.getAttribute('y1')).toBe('10');
    expect(screen.getByText(/^limit 90\s%$/)).toBeTruthy();
    expect(screen.getByText(/^100\s%$/)).toBeTruthy();
    expect(chart.querySelectorAll('.srv-chart-grid')[1]?.getAttribute('y1')).toBe('34');
  });
});
