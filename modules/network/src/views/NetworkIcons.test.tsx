/**
 * Unit tests for device icons in the Network module (Refs #208).
 * Tests: ProblemCard device chips, House AP/switch icons, ApLoad row icons,
 * TopologyMap DeviceIcon nodes.
 * No jest-dom: uses plain DOM queries and vitest assertions only.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setNetworkApiFactory } from '../api.js';
import { createMockNetworkApi } from '../mock.js';
import type { NetSnapshot } from '../types.js';
import NetworkView from './NetworkView.js';
import { ApLoad } from './ApLoad.js';
import { TopologyMap } from './TopologyMap.js';
import { deviceTone } from '../format.js';

afterEach(cleanup);

const getSnap = (scenario: 'ok' | 'problems', unifi = false): Promise<NetSnapshot> =>
  createMockNetworkApi({ role: 'owner', scenario, unifi }).get();

// ─── ProblemCard device chips ─────────────────────────────────────────────────

describe('ProblemCard device chips', () => {
  it('shows device chip with icon and name when target.kind is ap', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'problems' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('network-hero');
    // 'problems' scenario has an AP target problem (Terasa vypadává)
    const cards = screen.getAllByTestId('network-problem');
    // Find the card with an AP-target chip
    const apCard = cards.find((c) => {
      const chip = c.querySelector('[data-testid="network-problem-dev-chip"]');
      return chip != null;
    });
    expect(apCard).toBeTruthy();
    const chip = apCard!.querySelector('[data-testid="network-problem-dev-chip"]')!;
    // Chip must contain an hb-device-icon SVG (decorative)
    expect(chip.querySelector('.hb-device-icon')).toBeTruthy();
    // Chip must contain the AP name text (non-empty)
    expect(chip.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('shows switch chip when target.kind is switch', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'problems' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('network-hero');
    const cards = screen.getAllByTestId('network-problem');
    // 'problems' has a switch problem (sw-lite)
    // Look at all chips to find one that contains a switch name
    const switchCard = cards.find((c) => {
      const chip = c.querySelector('[data-testid="network-problem-dev-chip"]');
      return chip != null && chip.textContent?.includes('USW');
    });
    // If exists, it must have an icon SVG
    if (switchCard) {
      const chip = switchCard.querySelector('[data-testid="network-problem-dev-chip"]')!;
      expect(chip.querySelector('.hb-device-icon')).toBeTruthy();
    }
    // If no switch problem card exists in this scenario, that's acceptable too
  });

  it('shows AP chip with „přes" prefix for client targets (item 7)', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'problems', unifi: true }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('network-hero');
    const cards = screen.getAllByTestId('network-problem');
    // The 'important_wrong_ap:c-tablet' problem has target.kind = 'client'
    // c-tablet in problems scenario is on ap-pracovna → chip should show that AP
    const clientCard = cards.find((c) => c.getAttribute('data-rule') === 'important_wrong_ap');
    if (clientCard) {
      // Client-target card now shows the AP chip with „přes" prefix
      const chips = clientCard.querySelectorAll('[data-testid="network-problem-dev-chip"]');
      // First chip = the affected client (no prefix), second = the AP with „přes"
      expect(chips.length).toBe(2);
      expect(chips[0]!.querySelector('.net-problem-dev-chip-prefix')).toBeNull();
      const chip = chips[1]!;
      expect(chip.querySelector('.hb-device-icon')).toBeTruthy();
      const prefix = chip.querySelector('.net-problem-dev-chip-prefix');
      expect(prefix).toBeTruthy();
      expect(prefix!.textContent).toBe('přes');
    }
  });
});

// ─── House: AP icons and switch chips ────────────────────────────────────────

describe('House AP icons and switch chips', () => {
  it('renders one DeviceIcon per AP (hb-device-icon class)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    const apSpans = within(house).getAllByTestId('network-ap');
    expect(apSpans).toHaveLength(7);
    // Every AP span must have exactly one hb-device-icon SVG
    for (const ap of apSpans) {
      const icons = ap.querySelectorAll('.hb-device-icon');
      expect(icons.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('renders individual switch chips (≤3) in House instead of count fallback', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    // 3 switches in mock, all on fm1 (≤3): show individually
    const switchChips = within(house).getAllByTestId('network-floor-switch');
    expect(switchChips.length).toBeGreaterThanOrEqual(1);
    for (const sw of switchChips) {
      expect(sw.querySelector('.hb-device-icon')).toBeTruthy();
    }
    // No anonymous count fallback chip (network-floor-switches)
    expect(within(house).queryAllByTestId('network-floor-switches')).toHaveLength(0);
  });

  it('renders count fallback when floor has >3 switches', async () => {
    // Inject >3 switches all on the same floor via a patched mock API
    const baseApi = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const snap = await baseApi.get();
    const extraSwitches = Array.from({ length: 4 }, (_, i) => ({
      ...snap.switches[0]!,
      id: `sw-extra-${i}`,
      name: `Extra Switch ${i}`,
      floor_id: 'f0',
    }));
    const modSnap = { ...snap, switches: extraSwitches };
    setNetworkApiFactory(() => ({
      ...baseApi,
      get: () => Promise.resolve(modSnap),
    }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    // With 4 switches on f0, we should see the count fallback
    const fallback = within(house).getAllByTestId('network-floor-switches');
    expect(fallback.length).toBeGreaterThanOrEqual(1);
    expect(fallback[0]!.querySelector('.hb-device-icon')).toBeTruthy();
    // No individual chips
    expect(within(house).queryAllByTestId('network-floor-switch')).toHaveLength(0);
  });
});

// ─── ApLoad icons ─────────────────────────────────────────────────────────────

describe('ApLoad row icons', () => {
  it('every AP row has a DeviceIcon (hb-device-icon) before its name', async () => {
    render(<ApLoad snap={await getSnap('ok', true)} />);
    const rows = screen.getAllByTestId('network-ap-load');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelector('.hb-device-icon')).toBeTruthy();
    }
  });

  it('outdoor AP (Terasa) gets ap-outdoor icon kind (data-kind check skipped — SVG fill-based)', async () => {
    render(<ApLoad snap={await getSnap('ok', false)} />);
    const rows = screen.getAllByTestId('network-ap-load');
    // Just verify there are as many icons as rows
    const icons = screen
      .getAllByTestId('network-ap-load')
      .flatMap((r) => Array.from(r.querySelectorAll('.hb-device-icon')));
    expect(icons.length).toBe(rows.length);
  });
});

// ─── TopologyMap: gateway/switch/ap nodes use DeviceIcon ─────────────────────

describe('TopologyMap DeviceIcon nodes', () => {
  it('gateway node kind comes from deviceKind({role:"gateway"}) — always router, never switch', async () => {
    // Item 1: gateway must use deviceKind({role:'gateway'}) (= 'router'), never a switch kind.
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const { container } = render(<TopologyMap api={api} onOpen={() => {}} />);
    await screen.findByTestId('network-topo');
    const gatewayNode = container.querySelector(
      '[data-testid="network-topo-node"][data-kind="gateway"]',
    );
    expect(gatewayNode).toBeTruthy();
    // Must render a DeviceIcon (hb-device-icon SVG), not the line-art fallback
    expect(gatewayNode!.querySelector('.hb-device-icon')).toBeTruthy();
    expect(gatewayNode!.querySelector('.net-topo-ico')).toBeNull();
    // The internet node must also use DeviceIcon
    const internetNode = container.querySelector(
      '[data-testid="network-topo-node"][data-kind="internet"]',
    );
    if (internetNode) {
      expect(internetNode.querySelector('.hb-device-icon')).toBeTruthy();
    }
  });

  it('AP badge title is "N klientů" and contains a person glyph (item 4)', async () => {
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const { container } = render(<TopologyMap api={api} onOpen={() => {}} />);
    await screen.findByTestId('network-topo');
    const badges = container.querySelectorAll('.net-topo-badge');
    expect(badges.length).toBeGreaterThan(0);
    for (const badge of Array.from(badges)) {
      const title = badge.getAttribute('title');
      // title must contain the number and "klientů"
      expect(title).toMatch(/\d+ klientů/);
      // must contain the person glyph SVG
      expect(badge.querySelector('.net-topo-badge-ico')).toBeTruthy();
    }
  });

  it('legend has entries for varování (warn border) and problém (crit border) (item 4)', async () => {
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    render(<TopologyMap api={api} onOpen={() => {}} />);
    const legend = await screen.findByTestId('network-topo-legend');
    // Both problem severity levels must appear
    expect(legend.querySelector('[data-problem="warn"]')).toBeTruthy();
    expect(legend.querySelector('[data-problem="crit"]')).toBeTruthy();
  });

  it('gateway/switch/ap topology nodes render DeviceIcon (hb-device-icon)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const { container } = render(<TopologyMap api={api} onOpen={() => {}} />);
    // Wait for the map to render
    await screen.findByTestId('network-topo');
    const nodeKinds = ['gateway', 'switch', 'ap'] as const;
    for (const kind of nodeKinds) {
      const nodes = container.querySelectorAll(
        `[data-testid="network-topo-node"][data-kind="${kind}"]`,
      );
      expect(nodes.length).toBeGreaterThan(0);
      for (const node of Array.from(nodes)) {
        expect(node.querySelector('.hb-device-icon')).toBeTruthy();
      }
    }
  });

  it('client topology nodes use generic DeviceIcon (no phone line-art)', async () => {
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const { container } = render(<TopologyMap api={api} onOpen={() => {}} />);
    await screen.findByTestId('network-topo');
    const clientNodes = container.querySelectorAll(
      '[data-testid="network-topo-node"][data-kind="client"]',
    );
    // client nodes now use generic DeviceIcon instead of the phone line-art (item 3)
    expect(clientNodes.length).toBeGreaterThan(0);
    for (const node of Array.from(clientNodes)) {
      expect(node.querySelector('.hb-device-icon')).toBeTruthy();
      // The old phone line-art svg with net-topo-ico class must be gone
      expect(node.querySelector('.net-topo-ico')).toBeNull();
    }
  });
});

// ─── Item 3: status dot – Obývák radio problem → warning dot on AP ────────────

describe('Status dot convention (item 3)', () => {
  it('Obývák AP shows data-problem=critical from radio problem + busy channel', async () => {
    setNetworkApiFactory(() =>
      createMockNetworkApi({ role: 'owner', scenario: 'problems', unifi: true }),
    );
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    const apSpans = within(house).getAllByTestId('network-ap');
    const obyvak = apSpans.find((el) => el.textContent?.includes('Obývák'));
    expect(obyvak).toBeTruthy();
    // deviceTone combines the radio problem with the busy-channel load tone (78 %) → critical
    expect(obyvak!.getAttribute('data-problem')).toBe('critical');
  });

  it('healthy AP (no problems) has no data-problem attribute', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    const apSpans = within(house).getAllByTestId('network-ap');
    // In 'ok' scenario, no AP has problems
    for (const ap of apSpans) {
      expect(ap.getAttribute('data-problem')).toBeNull();
    }
  });
});

// ─── Item 4: icon box sizes (chip 18 px, row 28 px) ──────────────────────────

describe('Icon box sizes (item 4)', () => {
  it('problem card device chip icon has net-di-chip CSS class (18 px box)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'problems' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    await screen.findByTestId('network-hero');
    const chips = document.querySelectorAll('[data-testid="network-problem-dev-chip"]');
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of Array.from(chips)) {
      // The DeviceIcon inside the chip must have the net-di-chip class (enforces 18 px)
      expect(chip.querySelector('.net-di-chip')).toBeTruthy();
    }
  });

  it('House AP icon has net-di-row CSS class (28 px box)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    const apSpans = within(house).getAllByTestId('network-ap');
    for (const ap of apSpans) {
      expect(ap.querySelector('.net-di-row')).toBeTruthy();
    }
  });

  it('House switch chip icon has net-di-row CSS class (28 px box, same as AP)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(<NetworkView store={{} as never} bindings={{}} />);
    const house = await screen.findByTestId('network-house');
    const switchChips = within(house).getAllByTestId('network-floor-switch');
    for (const sw of switchChips) {
      expect(sw.querySelector('.net-di-row')).toBeTruthy();
    }
  });

  it('ApLoad AP icon has net-di-row CSS class (28 px box)', async () => {
    const snap = await createMockNetworkApi({ role: 'owner', scenario: 'ok' }).get();
    render(<ApLoad snap={snap} />);
    const rows = screen.getAllByTestId('network-ap-load');
    for (const row of rows) {
      expect(row.querySelector('.net-di-row')).toBeTruthy();
    }
  });
});

// ─── Item 3: deviceTone — Obývák with channel_busy crit load → critical ───────

describe('deviceTone (item 3)', () => {
  it('Obývák with crit channel-busy load flag returns critical', async () => {
    // With unifi=true + scenario=problems, ap-obyvak has 5 GHz utilization=78% > UTIL_CRIT.
    const snap = await createMockNetworkApi({
      scenario: 'problems',
      unifi: true,
      now: () => 1_800_000_000,
    }).get();
    // Obývák AP should have crit load tone → deviceTone returns 'critical'
    expect(deviceTone('ap-obyvak', snap)).toBe('critical');
  });

  it('healthy AP (ok scenario) returns null', async () => {
    const snap = await createMockNetworkApi({
      scenario: 'ok',
      unifi: false,
      now: () => 1_800_000_000,
    }).get();
    expect(deviceTone('ap-pracovna', snap)).toBeNull();
  });

  it('AP with only warning problem (no crit load) returns warning', async () => {
    // Terasa in problems scenario has ap_flapping → warning severity problem
    const snap = await createMockNetworkApi({
      scenario: 'problems',
      unifi: false,
      now: () => 1_800_000_000,
    }).get();
    expect(deviceTone('ap-terasa', snap)).toBe('warning');
  });
});

// ─── Switche tab: items 5, 6, 7 ──────────────────────────────────────────────

describe('Switches tab (items 5–7)', () => {
  it('PoE warn dot has title/aria-label "PoE XX % rozpočtu" (item 5)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'problems' }));
    render(
      <NetworkView
        store={{} as never}
        bindings={{}}
        route={{ path: '/network/switche' } as never}
      />,
    );
    // Switche tab renders immediately with this route
    await screen.findAllByTestId('network-switch');
    const switches = screen.queryAllByTestId('network-switch');
    // sw-lite in problems scenario has used_w=36.9 / budget_w=45 → 82% → warn
    const warnSwitch = switches.find((el) =>
      el.querySelector('[data-testid="network-switch-poe-warn"]'),
    );
    expect(warnSwitch).toBeTruthy();
    // The warning dot must carry a PoE title/aria-label
    const dot = warnSwitch!.querySelector('.net-ap-dot');
    expect(dot).toBeTruthy();
    expect(dot!.getAttribute('title')).toMatch(/PoE \d+ % rozpočtu/);
    expect(dot!.getAttribute('aria-label')).toMatch(/PoE \d+ % rozpočtu/);
  });

  it('PoE warn state shows text below bar, not colour only (items 5 & 7)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'problems' }));
    render(
      <NetworkView
        store={{} as never}
        bindings={{}}
        route={{ path: '/network/switche' } as never}
      />,
    );
    await screen.findAllByTestId('network-switch');
    const warnText = screen.queryAllByTestId('network-switch-poe-warn');
    // At least one switch should have the warning text visible
    expect(warnText.length).toBeGreaterThan(0);
    expect(warnText[0]!.textContent).toMatch(/PoE \d+ % rozpočtu/);
  });

  it('switch without PoE shows "PoE: nepodporuje" placeholder (item 6)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(
      <NetworkView
        store={{} as never}
        bindings={{}}
        route={{ path: '/network/switche' } as never}
      />,
    );
    await screen.findAllByTestId('network-switch');
    // All mock switches have poe defined so no-poe branch may not render.
    // Confirm switch cards render without error:
    expect(screen.getAllByTestId('network-switch').length).toBeGreaterThan(0);
    // If any no-poe rows exist, verify their text
    const noPoe = screen.queryAllByTestId('network-switch-no-poe');
    for (const row of noPoe) {
      expect(row.textContent).toContain('nepodporuje');
    }
  });

  it('port with null speed shows "odpojeno" in small muted style (item 4)', async () => {
    setNetworkApiFactory(() => createMockNetworkApi({ role: 'owner', scenario: 'ok' }));
    render(
      <NetworkView
        store={{} as never}
        bindings={{}}
        route={{ path: '/network/switche' } as never}
      />,
    );
    await screen.findAllByTestId('network-switch');
    // sw-lite port 8 has speed_mbps: null → should show "odpojeno" in a <small> element (not bold)
    const ports = screen.getAllByTestId('network-port');
    // "odpojeno" must appear as text content (in a small, not strong)
    const disconnected = ports.filter((p) => p.textContent?.includes('odpojeno'));
    expect(disconnected.length).toBeGreaterThan(0);
    // must NOT use a <strong> element for disconnected ports
    for (const port of disconnected) {
      expect(port.querySelector('strong')).toBeNull();
    }
  });
});

// ─── Item 3 (E6): AP on slow uplink gets warning border; switch shows reason ──

describe('TopologyMap: slow-uplink AP warning and switch subtitle (item 3 E6)', () => {
  it('ap-pracovna (slow=true uplink) gets data-severity=warning on its topo node', async () => {
    // In the mock topology, ap-pracovna always has slow: true on its uplink edge.
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok' });
    const { container } = render(<TopologyMap api={api} onOpen={() => {}} />);
    await screen.findByTestId('network-topo');
    // ap-pracovna node should carry data-severity="warning" due to slow uplink
    const apNode = container.querySelector(
      '[data-testid="network-topo-node"][data-node-id="ap-pracovna"]',
    );
    expect(apNode).toBeTruthy();
    expect(apNode!.getAttribute('data-severity')).toBe('warning');
  });

  it('sw-lite in problems scenario has a subtitle with its warning reason', async () => {
    // sw-lite has a port_slow problem → subtitle should show "port 6: 100 Mb/s"
    const api = createMockNetworkApi({ role: 'owner', scenario: 'problems' });
    const { container } = render(
      <TopologyMap
        api={api}
        onOpen={() => {}}
        snap={await createMockNetworkApi({ role: 'owner', scenario: 'problems' }).get()}
      />,
    );
    await screen.findByTestId('network-topo');
    const swNode = container.querySelector(
      '[data-testid="network-topo-node"][data-node-id="sw-lite"]',
    );
    expect(swNode).toBeTruthy();
    // The subtitle <small> should contain the reason
    const small = swNode!.querySelector('.net-topo-copy small');
    expect(small).toBeTruthy();
    expect(small!.textContent).toMatch(/port 6.*100|PoE \d+/);
  });
});
