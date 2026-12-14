// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { adaptEnergyEntities } from '../adapter';
import { createEnergyDemo } from '../fixtures';
import { PV_WATCH_COPY, pvWatchDemo } from '../pvWatch';
import { EnergyScreen } from './EnergyView';
import { PvWatchCard } from './PvWatchCard';

const NOW = Date.parse('2026-12-14T10:40:00+01:00');
afterEach(cleanup);

describe('PvWatchCard', () => {
  it.each([
    ['ok', PV_WATCH_COPY.produces],
    ['night', PV_WATCH_COPY.night],
    ['no_production', PV_WATCH_COPY.noProduction],
    ['string_dead', PV_WATCH_COPY.stringDead],
    ['no_data', PV_WATCH_COPY.noData],
    ['fault', PV_WATCH_COPY.fault],
    ['off', PV_WATCH_COPY.unset],
  ] as const)('renders %s', (kind, text) => {
    render(<PvWatchCard watch={pvWatchDemo(kind, NOW)} />);
    const card = screen.getByTestId('pv-watch');
    expect(card.textContent).toContain('Hlídání výroby');
    expect(card.textContent).toContain(text);
    expect(card.textContent).not.toContain('oba řetězce vyrábí');
    expect(card.textContent).not.toContain('normální provoz');
    expect(card.querySelectorAll('li')).toHaveLength(4);
  });

  it('keeps every rule state explicit', () => {
    const { container } = render(<PvWatchCard watch={pvWatchDemo('no_production', NOW)} />);
    const states = [...container.querySelectorAll('li')].map((li) => li.getAttribute('data-state'));
    expect(states).toEqual(['ok', 'active', 'ok', 'ok']);
    expect(container.textContent).toContain('✓ řetězce bez výpadku');
    expect(container.textContent).toContain('✓ střídač OK');
    expect(container.querySelector('[data-state="active"]')?.textContent).toContain(
      'Příčinou může být sníh na panelech nebo závada.',
    );
  });

  it('hides the card on the kiosk and still emits the signal', () => {
    const demo = createEnergyDemo(NOW);
    const model = adaptEnergyEntities({
      bindings: demo.bindings,
      getState: (id) => demo.states[id],
      now: NOW,
    });
    const watch = pvWatchDemo('fault', NOW);
    const { rerender } = render(
      <EnergyScreen
        model={model}
        history={{ hourly: {}, daily: {}, status: 'ready' }}
        pvWatch={watch}
      />,
    );
    expect(screen.getByTestId('pv-watch').textContent).toContain(PV_WATCH_COPY.fault);
    expect(screen.getByTestId('energy-signals').textContent).toContain(PV_WATCH_COPY.fault);
    rerender(
      <EnergyScreen
        model={model}
        history={{ hourly: {}, daily: {}, status: 'ready' }}
        pvWatch={watch}
        kiosk
      />,
    );
    expect(screen.queryByTestId('pv-watch')).toBeNull();
    expect(screen.getByTestId('energy-signals').textContent).toContain(PV_WATCH_COPY.fault);
  });
});
