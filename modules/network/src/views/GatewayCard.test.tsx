import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setNetworkApiFactory } from '../api.js';
import { createMockNetworkApi } from '../mock.js';
import NetworkView from './NetworkView.js';

afterEach(cleanup);

/**
 * GatewayCard component tests: rendered via NetworkView (admin owner, ?network= scenario).
 * Checks that the card shows gateway status, router/internet rows, WAN, outages, month stats
 * and respects configured=false (card hidden).
 */
describe('GatewayCard', () => {
  it('shows gateway card for gw-ok scenario (admin)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const card = await screen.findByTestId('gateway-card');
    expect(card).toBeTruthy();
    expect(card.getAttribute('data-gw-status')).toBe('ok');
    // Status pill shows "V pořádku"
    expect(screen.getByTestId('gateway-status-pill').textContent).toContain('pořádku');
  });

  it('shows gateway reachable and internet rows', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-reachable').textContent).toContain('Dostupný');
    expect(screen.getByTestId('gateway-internet-reachable').textContent).toContain('Funguje');
  });

  it('gw-internet-down: shows internet nefunguje + ongoing outage with duration', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-internet-down' }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    // Internet row shows nefunguje
    expect(screen.getByTestId('gateway-internet-reachable').textContent).toContain('Nefunguje');
    // Ongoing outage shown with duration
    expect(screen.getByTestId('gateway-ongoing-outage')).toBeTruthy();
    expect(screen.getByTestId('gateway-ongoing-outage').textContent).toContain('výpadek od');
    expect(screen.getByTestId('gateway-ongoing-outage').textContent).toContain('min');
    // Network hero also shows the problem (rolled up)
    const headline = await screen.findByTestId('network-headline');
    expect(headline.textContent).toContain('Výpadek internetu od');
    await screen.findByTestId('gateway-chart-legend');
    const card = within(screen.getByTestId('gateway-card'));
    // Same outage band on all four charts, router latency included; one shared legend.
    expect(card.getAllByTestId('gateway-chart-outage')).toHaveLength(4);
    expect(card.getAllByTestId('gateway-chart-legend')).toHaveLength(1);
    const router = within(card.getByTestId('gateway-chart-latency'));
    expect(router.getAllByTestId('gateway-chart-outage')).toHaveLength(1);
    expect(router.getByRole('img').getAttribute('aria-label')).toContain('vyznačený výpadek');
    const internet = within(card.getByTestId('gateway-chart-internet-latency'));
    expect(internet.getByRole('img').getAttribute('aria-label')).toContain('vyznačený výpadek');
    expect(card.getByTestId('gateway-chart-wan-down').textContent).toContain(
      'tarif 100\u00a0Mbit/s',
    );
  });

  it('gw-warn: shows warning status and 2 outages', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-warn' }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-card').getAttribute('data-gw-status')).toBe('warn');
    // Availability shown
    expect(screen.getByTestId('gateway-availability').textContent).toContain('99,6');
    // 2 outages shown
    expect(screen.getByTestId('gateway-outages').textContent).toContain('2');
    expect(screen.getByTestId('gateway-router-only-slow').textContent).toBe(
      'Provoz do internetu přes router běží normálně (18\u00a0ms) – pomalu odpovídá jen samotný router.',
    );
  });

  it('gw-warn: router row and „Co řešit“ name the onset; advice stays on the card', async () => {
    const now = 1_782_795_180; // 2026-06-30 06:53 in Europe/Prague
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-warn', now: () => now }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    const plain = (el: HTMLElement) => el.textContent?.replaceAll('\u00a0', ' ');
    expect(plain(screen.getByTestId('gateway-reachable'))).toBe(
      '⚠Pomalá odezva · 140 ms (limit 50 ms) · od 03:58',
    );
    const problem = screen.getByTestId('network-problem');
    expect(plain(problem)).toContain('Od 03:58 (asi 3 h). Internet tím není ovlivněn (18 ms).');
    expect(plain(problem)).not.toContain('překračuje limit');
    expect(plain(problem)).toContain(
      'Restartujte router. Pokud odezva zůstane vysoká, podívejte se v kartě Internetová brána na jeho zátěž a volnou paměť.',
    );
    expect(plain(screen.getByTestId('network-ok-strip'))).toBe(
      'Ostatní v pořádku: zátěž, switche, důležitá zařízení. Internet teď funguje (2 výpadky za 24 h).',
    );
  });

  it('gw-ok: no onset and internet listed as plainly OK without outages', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-ok' }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-reachable').textContent).not.toMatch(/od\u00a0\d/);
    expect(screen.getByTestId('network-ok-strip').textContent).toBe(
      'Vše v pořádku: router, internet, zátěž, switche, důležitá zařízení.',
    );
  });

  it('explains router-only slowness only when the router is slow and the internet is fine', async () => {
    for (const gateway of ['gw-ok', 'gw-internet-down'] as const) {
      setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway }));
      render(<NetworkView store={{} as never} bindings={{}} />);
      await screen.findByTestId('gateway-card');
      expect(screen.queryByTestId('gateway-router-only-slow')).toBeNull();
      cleanup();
    }
  });

  it('phones fold the charts into „Grafy za 24 h“, open only with a problem', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(max-width: 600px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      for (const [gateway, open] of [
        ['gw-ok', false],
        ['gw-warn', true],
        ['gw-internet-down', true],
      ] as const) {
        setNetworkApiFactory(() =>
          createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway }),
        );
        render(<NetworkView store={{} as never} bindings={{}} />);
        const fold = await screen.findByTestId('gateway-charts-fold');
        expect(fold.tagName).toBe('DETAILS');
        expect(fold.querySelector('summary')?.textContent).toBe('Grafy za\u00a024\u00a0h');
        expect((fold as HTMLDetailsElement).open).toBe(open);
        expect(within(fold).getByTestId('gateway-chart-latency')).toBeTruthy();
        cleanup();
      }
    } finally {
      window.matchMedia = original;
    }
  });

  it('desktop shows the charts without a fold', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-chart-latency');
    expect(screen.queryByTestId('gateway-charts-fold')).toBeNull();
  });

  it('gw-off: gateway card is NOT rendered', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-off' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    // Wait for the page to load
    await screen.findByTestId('network-hero');
    expect(screen.queryByTestId('gateway-card')).toBeNull();
  });

  it('no gateway scenario: gateway card is NOT rendered', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('network-hero');
    expect(screen.queryByTestId('gateway-card')).toBeNull();
  });

  it('gw-ok shows WAN speeds and monthly traffic', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-wan').textContent).toContain('Mbit/s');
    const month = screen.getByTestId('gateway-month');
    expect(month.querySelector('.gw-stat-label')?.textContent).toBe('Přeneseno tento měsíc');
    expect(month.querySelector('.gw-speedtest-items')?.textContent).toBe(
      '↓\u00a0185,0\u00a0GB·↑\u00a042,0\u00a0GB',
    );
    // Same row structure as the speed test.
    expect(month.className).toContain('gw-speedtest');
  });

  it('row labels: plain „Router“ with the hostname apart, „Provoz teď“, short outage box', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const card = within(await screen.findByTestId('gateway-card'));
    const labels = Array.from(
      screen.getByTestId('gateway-rows').querySelectorAll('.gw-row-label'),
      (label) => label.firstChild?.textContent,
    );
    expect(labels).toEqual(['Router', 'Internet', 'Provoz teď']);
    expect(card.getByTestId('gateway-router-host').textContent).toBe('Router-TEST');
    expect(card.queryByText(/Router \(/)).toBeNull();
    const outages = screen.getByTestId('gateway-outages');
    expect(outages.querySelector('.gw-stat-label')?.textContent).toBe(
      'Dostupnost za\u00a07\u00a0dní',
    );
    expect(outages.querySelector('.gw-outage-counts')?.textContent).toBe('Bez výpadků');
  });

  it('gw-warn: outage counts instead of „Bez výpadků“', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-warn' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-outages').textContent).not.toContain('Bez výpadků');
  });

  it('gw-ok shows speedtest line', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-speedtest').textContent).toContain('Test rychlosti linky');
    expect(screen.getByTestId('gateway-speedtest').textContent).toContain('Mbit/s');
  });

  it('gw-internet-down: speedtest label is muted prefix (before outage)', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-internet-down' }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    // Speedtest was before the outage → shows muted label
    const speedtest = screen.getByTestId('gateway-speedtest');
    expect(speedtest.textContent).toContain('před výpadkem');
    expect(speedtest.getAttribute('data-muted')).not.toBeNull();
  });

  it('gw-ok shows router facts (uptime, memory, load)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    const facts = screen.getByTestId('gateway-facts');
    expect(screen.getByRole('region', { name: 'Router' }).contains(facts)).toBe(true);
    expect(facts.textContent).toContain('Doba běhu');
    expect(facts.textContent).toContain('Volná paměť');
    expect(facts.textContent).toContain('Průměrná zátěž0,42 · nízká');
    expect(facts.textContent).toContain('Volná paměť256\u00a0MiB');
  });

  it('gw-ok: public IP shown admin-only', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    const ipEl = screen.getByTestId('gateway-public-ip');
    expect(ipEl.textContent).toContain('203.0.113');
  });

  it('loads four distinct history charts with their configured references', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const card = within(await screen.findByTestId('gateway-card'));
    const charts = [
      ['latency', 'Odezva routeru', 'limit 50 ms'],
      ['internet-latency', 'Odezva internetu', 'limit 100 ms'],
      ['wan-down', 'Stahování', 'tarif 100 Mbit/s'],
      ['wan-up', 'Odesílání', 'tarif 20 Mbit/s'],
    ];
    for (const [id, title, reference] of charts) {
      const chart = within(await card.findByTestId(`gateway-chart-${id}`));
      const image = chart.getByRole('img');
      const name = image.getAttribute('aria-label')?.replaceAll('\u00a0', ' ');
      expect(name).toContain(`${title} za 24 h, špička`);
      expect(name).toContain(reference);
      expect(chart.getByText(`${reference} (mimo graf)`)).toBeTruthy();
      expect(chart.queryByTestId('gateway-chart-reference')).toBeNull();
    }
    expect(card.queryByTestId('gateway-chart-legend')).toBeNull();
  });
});
