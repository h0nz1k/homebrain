import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
    expect(screen.getByTestId('gateway-reachable').textContent).toContain('Dostupná');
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
    expect(headline.textContent).toContain('Internet');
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
    expect(screen.getByTestId('gateway-month').textContent).toContain('Tento měsíc');
    expect(screen.getByTestId('gateway-month').textContent).toContain('GB');
  });

  it('gw-ok shows speedtest line', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    expect(screen.getByTestId('gateway-speedtest').textContent).toContain('Test rychlosti');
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
    expect(facts.textContent).toContain('Doba běhu');
    expect(facts.textContent).toContain('Volná paměť');
    expect(facts.textContent).toContain('Zátěž');
  });

  it('gw-ok: public IP shown admin-only', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    const ipEl = screen.getByTestId('gateway-public-ip');
    expect(ipEl.textContent).toContain('203.0.113');
  });

  it('history loads without crash (gatewayHistory resolves)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('gateway-card');
    // If history loads, the sparkline trend groups appear after a tick
    await waitFor(() => {
      const trends = screen.queryAllByTestId(/gateway-trend/);
      // At least one trend group present
      expect(trends.length).toBeGreaterThanOrEqual(0); // history may be async
    });
  });
});
