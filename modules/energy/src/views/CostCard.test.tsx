// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EnergyModel } from '../contract.js';
import { computeCosts, type CostHour, type TariffSettings } from '../costs.js';
import { CostCard, type CostView } from './EnergyView/CostCard.js';

const TZ = 'Europe/Prague';
const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-05T12:00:00+01:00');
const SETTINGS: TariffSettings = {
  priceVt: 5,
  priceNt: 4,
  fixedMonthly: 900,
  correction: 1,
  spotDistVt: 1.2,
  spotDistNt: 0.5,
  spotMarkup: 0.3,
  spotFixedMonthly: 800,
  vat: 1.21,
};

/** Synthetic hourly import/house/spot rows from `from` up to NOW. */
function view(from: string): CostView {
  const hours: CostHour[] = [];
  for (let t = Date.parse(from); t < NOW; t += HOUR)
    hours.push({ start: t, importKwh: 0.5, houseKwh: 1, spot: 2 });
  const costs = computeCosts({ hours, settings: SETTINGS, schedule: null, now: NOW, timeZone: TZ });
  return { costs, settings: SETTINGS, hdo: null, status: 'ready' };
}
const show = (from: string) => {
  render(<CostCard cost={view(from)} model={{ now: NOW, timeZone: TZ } as EnergyModel} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Rok' }));
};

afterEach(cleanup);

describe('CostCard coverage', () => {
  it('says since when the year is counted when older statistics are missing', () => {
    show('2026-11-01T00:00:00+01:00');
    const total = screen.getByTestId('energy-cost-total');
    const sub = total.querySelector('.en-sub')!;
    expect(sub.textContent).toContain('od 1. 11. (starší data chybí)');
    expect(sub.textContent!.toLowerCase().includes('letos zatím')).toBe(false);
    expect(sub.getAttribute('data-complete')).toBe('false');
    expect(screen.getByTestId('energy-cost-savings').textContent).toContain(
      'od 1. 11. (starší data chybí)',
    );
    expect(screen.getByTestId('energy-cost-spot-diff').textContent).toContain(
      'by to od 1. 11. vyšlo',
    );
    expect(screen.getByTestId('energy-cost-coverage').textContent).toContain('vazbu historie');
  });

  it('keeps „letos zatím“ for a year covered from 1 January', () => {
    show('2026-01-01T00:00:00+01:00');
    const sub = screen.getByTestId('energy-cost-total').querySelector('.en-sub')!;
    expect(sub.textContent).toContain('letos zatím od 1. 1.');
    expect(sub.getAttribute('data-complete')).toBe('true');
    expect(screen.getByTestId('energy-cost-total').textContent!.includes('chybí')).toBe(false);
    expect(screen.getByTestId('energy-cost-savings').textContent!.includes('chybí')).toBe(false);
    expect(screen.getByTestId('energy-cost-spot-diff').textContent).toContain('by to vyšlo');
    expect(screen.queryByTestId('energy-cost-coverage')).toBeNull();
  });

  it('month and day stay without a caveat when only the year is incomplete', () => {
    show('2026-11-01T00:00:00+01:00');
    fireEvent.click(screen.getByRole('radio', { name: 'Měsíc' }));
    const sub = screen.getByTestId('energy-cost-total').querySelector('.en-sub')!;
    expect(sub.textContent).toContain('tento měsíc zatím od 1. 11.');
    expect(screen.queryByTestId('energy-cost-coverage')).toBeNull();
  });

  it('flags an incomplete year with a warning chip next to the amount', () => {
    show('2026-11-01T00:00:00+01:00');
    const chip = screen.getByTestId('energy-cost-partial');
    expect(chip.textContent).toContain('jen od\u00a01.\u00a011.');
    expect(chip.parentElement!.querySelector('.en-cost-v')).not.toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Měsíc' }));
    expect(screen.queryByTestId('energy-cost-partial')).toBeNull();
    cleanup();
    show('2026-01-01T00:00:00+01:00');
    expect(screen.queryByTestId('energy-cost-partial')).toBeNull();
  });

  it('headline equals the sum of the breakdown rows and the spot difference matches', () => {
    show('2026-01-01T00:00:00+01:00');
    const amount = (text: string | null | undefined) =>
      Number((text ?? '').replace(/[^\d,]/g, '').replace(',', '.'));
    const card = screen.getByTestId('energy-costs');
    const rows = [...card.querySelectorAll('.hb-breakdown-row')].map((row) =>
      amount(/([\d\s\u00a0\u202f]+)\u00a0Kč$/u.exec(row.textContent ?? '')?.[1]),
    );
    expect(rows).toHaveLength(3);
    const hero = amount(card.querySelector('.en-cost-v')!.textContent);
    expect(hero).toBe(rows[0]! + rows[1]! + rows[2]!);
    const line = screen.getByTestId('energy-cost-spot-diff');
    const spot = amount(line.querySelector('b')!.textContent);
    const diff = /o\u00a0([\d\s\u00a0\u202f]+)\u00a0Kč (dráž|levněji)/u.exec(
      line.textContent ?? '',
    );
    if (diff) expect(amount(diff[1])).toBe(Math.abs(spot - hero));
    else expect(line.textContent).toContain('stejně jako teď');
    expect(line.textContent).toMatch(/\u00a0– (o\u00a0|stejně)/u);
    expect(screen.getByTestId('energy-cost-basis').textContent).toContain(
      'energie + distribuce VT/NT',
    );
  });
});
