import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fmtPct, fmtRate } from '../format.js';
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
    const label = screen.getByText(/^limit 90\s%$/);
    expect(label.closest('.srv-chart-plot')).toBeTruthy();
    expect(label.style.top).toBe(`${((10 / 68) * 100).toFixed(2)}%`);
    expect(screen.getByText(/^100\s%$/).parentElement!.children).toHaveLength(1);
    expect(screen.getAllByText(/^špička /)).toHaveLength(1);
    expect(chart.querySelectorAll('.srv-chart-grid')[1]?.getAttribute('y1')).toBe('34');
  });

  it('čára končí přesně na aktuální hodnotě a bez svislé čáry uprostřed', () => {
    render(
      <Trend
        title="Procesor"
        history={{
          hours: 24,
          series: {
            cpu: [
              [END - 10 * MINUTE, 35],
              [END - 5 * MINUTE, 40],
              [END, 45],
            ],
          },
        }}
        metrics={[{ series: 'cpu', current: 50 }]}
        format={fmtPct}
        updatedAt={new Date(END).toISOString()}
      />,
    );

    const chart = screen.getByRole('img', { name: /Procesor/ });
    const points = chart.querySelector('polyline')!.getAttribute('points')!.split(' ');
    expect(points).toHaveLength(3);
    expect(points.at(-1)).toBe('1000.00,34.00');
    expect(chart.querySelector('path')?.getAttribute('d')).toBe('M1000.00,34.00h0');
    const grid = Array.from(chart.querySelectorAll('.srv-chart-grid'));
    expect(grid).toHaveLength(3);
    expect(grid.every((line) => line.getAttribute('y1') === line.getAttribute('y2'))).toBe(true);
  });

  it('síť: horní mez je hezký krok nad 1,2 × špičkou, žádná čára se nedotkne stropu', () => {
    render(
      <Trend
        title="Síť"
        history={{
          hours: 24,
          series: {
            rx: [
              [END - 10 * MINUTE, 1_900_000],
              [END - 5 * MINUTE, 800_000],
            ],
            tx: [[END - 5 * MINUTE, 200_000]],
          },
        }}
        metrics={[
          { series: 'rx', current: 1_284_000, label: 'stahování' },
          { series: 'tx', current: 212_000, label: 'odesílání' },
        ]}
        format={fmtRate}
        updatedAt={new Date(END).toISOString()}
      />,
    );

    expect(screen.getByText(/^2,5\sMB\/s$/)).toBeTruthy();
    expect(screen.getByText(/^špička 1,9\sMB\/s$/)).toBeTruthy();
  });
});
