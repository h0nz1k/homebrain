import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import { mockHeatingAdvisor } from '../../../../apps/panel/dev/mocks/heating/advisor.js';
import { FaultsTab } from './HeatingView/FaultsTab.js';
import HeatingView from './HeatingView/index.js';

const base = {} as ModuleViewProps;
import { setHeatingApiFactory } from '../api.js';
import { formatFaultTime } from '../faultHistory.js';
import {
  buildMockSnapshot,
  createMockHeatingApi,
  type HeatingFaultHistoryMode,
  type HeatingScenario,
} from '../mock.js';

function mount(scenario: HeatingScenario, rooms = 4, path = '') {
  const api = createMockHeatingApi({ scenario, rooms });
  setHeatingApiFactory(() => api);
  return render(<HeatingView {...base} route={{ path }} />);
}

afterEach(cleanup);

describe('HeatingView', () => {
  it('Teď: plain sentence + schematic with spinning pumps only while they run', async () => {
    mount('heating');
    await waitFor(() =>
      expect(screen.getByTestId('heating-headline').textContent).toContain('nahříváme nádrž'),
    );
    const sch = screen.getByTestId('heating-schematic');
    expect(sch.dataset.compressor).toBe('on');
    expect(sch.querySelector('[data-pump="charge"]')?.hasAttribute('data-on')).toBe(true);
    expect(sch.querySelector('[data-pump="circulation"]')).toBeNull(); // not mapped (null)
    expect(sch.querySelector('[data-pipe-id="collector"]')).not.toBeNull();
    expect(screen.queryByTestId('heating-backup')).toBeNull();
    expect(screen.getByTestId('heating-sch-collector').textContent).toBe('Zemní kolektor');
    expect(screen.queryByText(/Chlazení/)).toBeNull();
  });

  it('fault shows the critical pill and no backup heater (regulation has none)', async () => {
    mount('fault');
    await waitFor(() =>
      expect(screen.getByTestId('heating-pill').textContent).toContain('Porucha'),
    );
    expect(screen.queryByTestId('heating-backup')).toBeNull();
    expect(screen.getByTestId('heating-schematic').querySelector('[data-active]')).toBeNull();
  });

  it('Místnosti without bound sensors explains how to add them', async () => {
    mount('heating', 0, '/mistnosti');
    await waitFor(() =>
      expect(screen.getByTestId('heating-rooms-empty').textContent).toContain('Aqara'),
    );
    const ref = screen.getByTestId('heating-ref-room');
    expect(ref.contains(screen.getByTestId('heating-rooms-empty'))).toBe(true);
    expect(ref.textContent).toContain('řídí topení celého domu');
    expect(ref.textContent).toContain('cíl 22,5');
    expect(ref.textContent).toContain('Nastavení HomeBrain → Moduly → Topení');
  });

  it('unconfigured hides the tabs', async () => {
    mount('unconfigured');
    await waitFor(() => expect(screen.getByTestId('heating-unconfigured')).not.toBeNull());
    expect(screen.queryByRole('radiogroup', { name: 'Sekce' })).toBeNull();
  });

  it('kiosk gets no heating detail', () => {
    const api = createMockHeatingApi({ scenario: 'heating' });
    setHeatingApiFactory(() => api);
    render(<HeatingView {...base} kiosk />);
    expect(screen.getByText('Topení je na nástěnce jen ve Dnes')).not.toBeNull();
  });
});

it('unknown cooling is hidden in Modes', async () => {
  mount('heating', 0, '/rezimy');
  await waitFor(() => expect(screen.getByTestId('heating-modes')).not.toBeNull());
  expect(screen.queryByText('Chlazení')).toBeNull();
});

it('season run median is explicitly approximate hourly data', async () => {
  mount('heating', 0, '/sezony');
  await waitFor(() => expect(screen.getAllByTestId('heating-season')).toHaveLength(10));
  expect(screen.getAllByText('Medián délky běhu (hodinová data, orientační)')).toHaveLength(10);
});

describe('Historie poruch (Poruchy a upozornění)', () => {
  function mountFaults(faultHistory: HeatingFaultHistoryMode) {
    setHeatingApiFactory(() => createMockHeatingApi({ scenario: 'idle', faultHistory }));
    return render(<HeatingView {...base} route={{ path: '/poruchy' }} />);
  }

  it('lists the regulation log newest first and fired counters prominently', async () => {
    mountFaults('records');
    const card = await screen.findByTestId('heating-fault-history');
    expect(card.querySelector('h3')?.textContent).toBe('Historie poruch');
    const rows = screen.getAllByTestId('heating-fault-record');
    expect(rows).toHaveLength(4);
    expect(rows[0]?.textContent).toMatch(/^\d{1,2}\. \d{1,2}\. \d{4} 3:46 – Porucha napájení$/);
    expect(rows[3]?.textContent).toContain('Porucha č. 17');
    expect(rows[3]?.textContent).toMatch(/\d{4} 14:05/); // year always present
    const counters = screen.getByTestId('heating-fault-counters');
    const quiet = screen.getByTestId('heating-fault-counters-quiet');
    const fired = [...counters.querySelectorAll('[data-testid="heating-fault-counter"]')].filter(
      (li) => !quiet.contains(li),
    );
    expect(fired.map((li) => li.textContent)).toEqual([
      'MAX tlak výtlačných par2×',
      'MIN tlak sacích par1×',
    ]);
    expect(quiet.hasAttribute('open')).toBe(false);
    expect(quiet.querySelector('summary')?.textContent).toBe('Bez výskytu: 2');
    expect(screen.queryByTestId('heating-fault-history-empty')).toBeNull();
  });

  it('empty log says so and collapses the all-zero counters', async () => {
    mountFaults('empty');
    const empty = await screen.findByTestId('heating-fault-history-empty');
    expect(empty.textContent).toBe('Žádné zaznamenané poruchy');
    expect(screen.queryAllByTestId('heating-fault-record')).toHaveLength(0);
    expect(
      screen.getByTestId('heating-fault-counters-quiet').querySelector('summary')?.textContent,
    ).toBe('Žádný havarijní stav nenastal (4 čítače)');
  });

  it('active fault card shows the start with year, same formatter as the log', async () => {
    setHeatingApiFactory(() => createMockHeatingApi({ scenario: 'fault-warning' }));
    render(<HeatingView {...base} route={{ path: '/poruchy' }} />);
    const since = await screen.findByTestId('heating-fault-since');
    const iso = since.querySelector('time')?.getAttribute('datetime') ?? '';
    expect(since.textContent).toBe(`od ${formatFaultTime(iso)}`);
    expect(since.textContent).toMatch(/^od \d{1,2}\. \d{1,2}\. \d{4} [1-9]?\d:\d{2}$/);
  });

  it.each([
    ['winter evening', '2026-12-08T16:51:00Z', '8. 12. 2026 17:13'],
    ['DST change, first 2:30 (CEST)', '2026-10-25T01:08:00Z', '25. 10. 2026 2:30'],
    ['DST change, second 2:30 (CET)', '2026-10-25T02:08:00Z', '25. 10. 2026 2:30'],
  ])('one fault, one time: Upozornění and the fault card agree (%s)', (_c, now, shown) => {
    const snap = buildMockSnapshot('fault-warning', 0, Date.parse(now));
    render(<FaultsTab snap={snap} />);
    const alertSince = screen.getByTestId('heating-alert-since');
    const faultSince = screen.getByTestId('heating-fault-since');
    expect(faultSince.textContent).toBe(`od ${shown}`);
    expect(alertSince.textContent).toBe(`od ${shown}`);
    expect(alertSince.querySelector('time')?.getAttribute('datetime')).toBe(
      faultSince.querySelector('time')?.getAttribute('datetime'),
    );
    const body = screen.getByTestId('heating-alerts-list').querySelector('p')?.textContent;
    expect(body).toBe(`Nízký tlak sání od ${shown}. Potvrďte ji na panelu čerpadla.`);
  });

  it('older map without the sections: no card, the rest of the tab is unchanged', async () => {
    mountFaults('unmapped');
    await screen.findByTestId('heating-faults-ok');
    expect(screen.getByText('Co hlídáme')).not.toBeNull();
    expect(screen.queryByTestId('heating-fault-history')).toBeNull();
  });
});

describe('Doporučení', () => {
  it.each([
    ['suggest_lower', /Zkuste snížit teplotu vody v bodě křivky p3/],
    ['suggest_higher', /Zkuste zvýšit teplotu vody v bodě křivky p2/],
    ['ok', /doporučuji ponechat/],
    ['insufficient_data', /21 dní.*3 dny.*pod 8 °C/],
    ['recent_change', /Čerstvá změna křivky.*4 dny/],
  ])('renders %s with measured values and a separate heat loss card', async (status, text) => {
    const advisor = mockHeatingAdvisor(status, '2025-01-13T00:20:00Z');
    setHeatingApiFactory(() => createMockHeatingApi({ advisor }));
    render(<HeatingView {...base} />);
    const card = await screen.findByTestId('heating-advisor');
    expect(card.dataset.status).toBe(status);
    expect(card.textContent).toMatch(text);
    expect(card.textContent).toContain('Referenční místnost');
    expect(card.textContent).toContain('Změnu proveďte na displeji regulace.');
    expect(card.querySelector('button')).toBeNull();
    const heatLoss = screen.getByTestId('heating-heat-loss');
    expect(heatLoss.textContent).toContain('Celkem za 143\u00a0dní');
    expect(heatLoss.textContent).toContain('114–132\u00a0W/K');
  });

  it('shows the model without loss units when the nominal output is unset', async () => {
    const advisor = mockHeatingAdvisor('ok', '2025-01-13T00:20:00Z');
    Object.assign(advisor.model, {
      thermal_kw: null,
      heat_loss_wk_low: null,
      heat_loss_wk_high: null,
      design_loss_kw_low: null,
      design_loss_kw_high: null,
    });
    setHeatingApiFactory(() => createMockHeatingApi({ advisor }));
    render(<HeatingView {...base} />);
    const card = await screen.findByTestId('heating-heat-loss');
    expect(card.textContent).toContain('Odhad venkovní hranice topení');
    expect(card.textContent).toContain('Zadejte ho v nastavení HomeBrain → Topení.');
    expect(card.textContent).toContain('zahrnuje i ohřev teplé vody');
    expect(card.textContent).not.toContain('W/K');
  });

  it('shows an empty model state when there are zero usable days', async () => {
    const advisor = mockHeatingAdvisor('insufficient_data', '2025-01-13T00:20:00Z');
    Object.assign(advisor.model, { days: 0, slope_h_per_k: null });
    setHeatingApiFactory(() => createMockHeatingApi({ advisor }));
    render(<HeatingView {...base} />);
    const card = await screen.findByTestId('heating-heat-loss');
    expect(card.textContent).toContain('Pro odhad tepelné ztráty zatím chybí data.');
  });
});
