import type { NetworkApi } from './api.js';
import type {
  GatewayHistory,
  GatewayScenario,
  GatewaySnapshot,
  GuestQr,
  NetClient,
  NetDevice,
  NetProblem,
  NetRole,
  NetSettings,
  NetSnapshot,
  TopoEdge,
  TopoGraph,
  TopoNode,
} from './types.js';

/** Dev/e2e scenarios (`?sit=`): synthetic house, 7 APs, 3 switches – no real data. */
export type NetworkScenario = 'problems' | 'ok' | 'down' | 'empty';
export const NETWORK_SCENARIOS: NetworkScenario[] = ['problems', 'ok', 'down', 'empty'];
const FLOORS = [
  { id: 'f2', name: '2. patro', level: 2 },
  { id: 'f1', name: '1. patro', level: 1 },
  { id: 'f0', name: 'Přízemí', level: 0 },
  { id: 'fm1', name: '-1. patro', level: -1 },
  { id: 'outdoor', name: 'Venku', level: null },
];

const dev = (over: Partial<NetDevice> & Pick<NetDevice, 'id' | 'name'>): NetDevice => ({
  model: 'U7PRO',
  model_label: 'U7 Pro',
  area: null,
  floor_id: 'f0',
  state: 'connected',
  state_since: null,
  clients: 0,
  cpu_pct: 5,
  mem_pct: 55,
  uplink: { id: 'sw-lite', name: 'USW Lite 16' },
  fw: { installed: '8.7.11', latest: '8.7.11', update: false },
  flaps_24h: 0,
  ports: [],
  ...over,
});

const RADIOS: Record<string, [number, number | null, number, number, number?]> = {
  // id: [2.4 GHz channel, 5 GHz channel (null = 2.4 GHz only), 5 GHz utilisation %,
  //      own airtime %, 2.4 GHz utilisation % (default 24)]
  'ap-pracovna': [1, 36, 34, 22, 28],
  'ap-obyvak': [6, 44, 78, 9, 33],
  'ap-kuchyn': [11, 149, 21, 14, 56],
  'ap-terasa': [1, 52, 12, 6, 14],
  'ap-podkrovi': [6, 149, 18, 11, 19],
  'ap-loznice': [1, 40, 15, 10, 22],
  'ap-dilna': [11, null, 0, 0, 31],
};

/** V2 dev data (`?unifi=1`): what the own read-only UniFi account adds to the HA snapshot. */
function withUnifi(snap: NetSnapshot, scenario: NetworkScenario, now: number): NetSnapshot {
  const bad = scenario === 'problems';
  const links: Record<string, NetDevice['link']> = {
    'ap-terasa': { type: 'wired', port: 2, speed_mbps: 2500, max_mbps: 2500, signal_dbm: null },
    'ap-obyvak': { type: 'wired', port: 3, speed_mbps: 1000, max_mbps: 1000, signal_dbm: null },
    'ap-pracovna': { type: 'wired', port: 6, speed_mbps: 100, max_mbps: 2500, signal_dbm: null },
    'ap-kuchyn': { type: 'wired', port: 1, speed_mbps: 1000, max_mbps: 1000, signal_dbm: null },
    'ap-podkrovi': {
      type: 'mesh',
      port: null,
      speed_mbps: null,
      max_mbps: null,
      signal_dbm: bad ? -69 : -58,
    },
  };
  snap.aps = snap.aps.map((a) => {
    const r = RADIOS[a.id];
    if (!r) return a;
    const [ch24, ch5, util, own, util24 = 24] = r;
    const util5 = bad || a.id !== 'ap-obyvak' ? util : 32;
    return {
      ...a,
      link: links[a.id],
      radios: [
        {
          band: '2.4',
          channel: ch24,
          utilization_pct: util24,
          self_pct: 12,
          interference_pct: 12,
          clients: Math.ceil((a.clients ?? 0) / 3),
          satisfaction: 96,
        },
        ...(ch5 == null
          ? []
          : [
              {
                band: '5' as const,
                channel: ch5,
                utilization_pct: util5,
                self_pct: own,
                interference_pct: util5 - own,
                clients: Math.floor(((a.clients ?? 0) * 2) / 3),
                satisfaction: 94,
              },
            ]),
      ],
    };
  });
  let port = 9;
  snap.clients = snap.clients.map((c, i) =>
    c.wired
      ? { ...c, switch_id: 'sw-lite', switch_port: port++ }
      : {
          ...c,
          band: i % 3 ? '5' : '2.4',
          signal_dbm: c.id === 'c-tablet' ? (bad ? -77 : -61) : -48 - ((i * 7) % 24),
        },
  );
  if (bad) {
    const v2: NetProblem[] = [
      {
        id: 'mesh_weak:ap-podkrovi',
        rule: 'mesh_weak',
        severity: 'warning',
        target: { kind: 'ap', id: 'ap-podkrovi' },
        title: 'Podkroví: slabý bezdrátový spoj',
        context: 'Mesh spoj na Kuchyň má \u221269 dBm (stabilní je od \u221260 dBm).',
        fix: 'Posuňte AP blíž k rodiči nebo mezi ně nedávejte zdi a kov; nejlépe ho připojte kabelem.',
        since: null,
        important: false,
        actions: [],
      },
      {
        id: 'important_weak_signal:c-tablet',
        rule: 'important_weak_signal',
        severity: 'warning',
        target: { kind: 'client', id: 'c-tablet' },
        title: 'Tablet Kuchyň: slabý signál Wi-Fi',
        context: '\u221277 dBm na Pracovna – hrozí výpadky.',
        fix: 'Přesuňte zařízení blíž k Wi-Fi bodu nebo přidejte AP; pevně umístěné zařízení raději připojte kabelem.',
        since: null,
        important: true,
        actions: [],
      },
      {
        id: 'channel_congested:ap-obyvak:5',
        rule: 'channel_congested',
        severity: 'warning',
        target: { kind: 'radio', id: 'ap-obyvak:5' },
        title: 'Obývák: rušený kanál 44 (5 GHz)',
        context:
          'Kanál je vytížený na 78 %, vlastní provoz z toho jen 9 % – zbytek jsou sousední sítě nebo rušení.',
        fix: 'V UniFi zvolte pro toto rádio jiný kanál (5 GHz: 36–48 nebo 149+, ve 2,4 GHz jen 1, 6 nebo 11).',
        since: null,
        important: false,
        actions: [],
      },
    ];
    snap.problems = [...snap.problems, ...v2];
    const serious = snap.problems.filter(
      (x) => x.severity === 'critical' || x.severity === 'warning',
    );
    snap.summary = {
      ...snap.summary,
      status: serious.length ? 'problem' : 'ok',
      headline: serious[0]?.title ?? 'Síť v pořádku',
      severity: serious[0]?.severity ?? null,
      problems_count: serious.length,
      tips_count: snap.problems.length - serious.length,
    };
  }
  snap.source = 'ha+unifi';
  snap.unifi = {
    configured: true,
    status: 'ok',
    updated_at: now - 30,
    readonly: true,
    source: 'ha_integration',
  };
  return snap;
}

function snapshotFor(scenario: NetworkScenario, now: number, unifi = false): NetSnapshot {
  const snap = baseSnapshot(scenario, now);
  if (unifi && scenario !== 'empty') return withUnifi(snap, scenario, now);
  return { ...snap, source: 'ha', unifi: { configured: false } };
}

function baseSnapshot(scenario: NetworkScenario, now: number): NetSnapshot {
  const h = 3600;
  const aps: NetDevice[] = [
    dev({
      id: 'ap-pracovna',
      name: 'Pracovna',
      floor_id: 'f1',
      clients: 8,
      cpu_pct: 9,
      mem_pct: 71,
    }),
    dev({ id: 'ap-obyvak', name: 'Obývák', floor_id: 'f0', clients: 6, cpu_pct: 7, mem_pct: 58 }),
    dev({ id: 'ap-kuchyn', name: 'Kuchyň', floor_id: 'f0', clients: 5, cpu_pct: 5, mem_pct: 55 }),
    dev({
      id: 'ap-terasa',
      name: 'Terasa',
      floor_id: 'outdoor',
      model: 'UKPW',
      model_label: 'U7 Outdoor',
      clients: 4,
      cpu_pct: 2,
      mem_pct: 62,
      flaps_24h: scenario === 'problems' ? 3 : 0,
    }),
    dev({
      id: 'ap-podkrovi',
      name: 'Podkroví',
      floor_id: 'f2',
      model: 'UAP6MP',
      model_label: 'U6 Pro',
      clients: 3,
      cpu_pct: 4,
      mem_pct: 49,
      fw: { installed: '6.8.2', latest: '6.8.3', update: scenario === 'problems' },
    }),
    dev({ id: 'ap-loznice', name: 'Ložnice', floor_id: 'f1', clients: 3, cpu_pct: 3, mem_pct: 52 }),
    dev({ id: 'ap-dilna', name: 'Dílna', floor_id: 'fm1', clients: 2, cpu_pct: 6, mem_pct: 44 }),
  ];
  const port = (n: number, speed: number | null, poe: number | null = null) => ({
    n,
    speed_mbps: speed,
    poe_w: poe,
  });
  const switches: NetDevice[] = [
    dev({
      id: 'sw-lite',
      name: 'USW Lite 16',
      model: 'USL16LP',
      model_label: 'USW Lite 16 PoE',
      floor_id: 'fm1',
      clients: 9,
      uplink: null,
      ports: [
        port(1, 1000),
        port(2, 1000, 7.3),
        port(3, 1000, 6.1),
        port(4, 1000, 5.9),
        port(5, 1000, 5.6),
        port(6, scenario === 'problems' ? 100 : 1000, 6.4),
        port(7, 1000, 5.2),
        port(8, null, null),
        port(9, 1000),
        port(10, 1000),
      ],
      poe: { used_w: scenario === 'problems' ? 36.9 : 30.1, budget_w: 45 },
    }),
    dev({
      id: 'sw-ultra',
      name: 'USW Ultra',
      model: 'USM8P',
      model_label: 'USW Ultra',
      floor_id: 'fm1',
      clients: 4,
      uplink: null,
      ports: [port(1, 1000, 7.7), port(2, 1000), port(3, 100), port(8, 1000)],
      poe: { used_w: 12, budget_w: 42 },
    }),
    dev({
      id: 'sw-flex',
      name: 'USW Flex',
      model: 'USWED35',
      model_label: 'USW Flex 2.5G 5',
      floor_id: 'fm1',
      clients: 2,
      mem_pct: 77,
      uplink: null,
      ports: [port(1, 2500), port(2, 1000), port(3, 1000)],
      fw: { installed: '2.1.8', latest: '2.1.9', update: scenario === 'problems' },
      poe: { used_w: 0, budget_w: null },
    }),
  ];
  const names = [
    'Telefon A',
    'Telefon B',
    'Telefon C',
    'Notebook',
    'Televize',
    'Reproduktor',
    'Termostat',
    'Kamera vchod',
    'Hodinky',
    'Čtečka',
    'Pračka',
    'Myčka',
  ];
  const wifiAps = ['ap-pracovna', 'ap-obyvak', 'ap-kuchyn', 'ap-terasa', 'ap-podkrovi'];
  const clients: NetClient[] = names.map((label, i) => ({
    id: `c${String(i).padStart(2, '0')}`,
    label,
    wired: i >= 10,
    ssid: i >= 10 ? null : 'Domov',
    ap_id: i >= 10 ? null : wifiAps[i % wifiAps.length]!,
    area: null,
    floor_id: null,
    online: true,
    since: now - (i + 2) * h,
    important: false,
    expected_floor_id: null,
  }));
  clients.unshift(
    {
      id: 'c-tablet',
      label: 'Tablet Kuchyň',
      wired: false,
      ssid: 'Domov',
      ap_id: scenario === 'problems' ? 'ap-pracovna' : 'ap-kuchyn',
      area: 'Kuchyň',
      floor_id: 'f0',
      online: true,
      since: now - 20 * h,
      important: true,
      expected_floor_id: 'f0',
    },
    {
      id: 'c-robot',
      label: 'Robotický vysavač',
      wired: false,
      ssid: 'Domov',
      ap_id: 'ap-obyvak',
      area: null,
      floor_id: null,
      online: true,
      since: now - 30 * h,
      important: true,
      expected_floor_id: null,
    },
    {
      id: 'c-server',
      label: 'Domácí server',
      wired: true,
      ssid: null,
      ap_id: null,
      area: null,
      floor_id: null,
      online: true,
      since: now - 300 * h,
      important: false,
      expected_floor_id: null,
    },
  );
  const problems: NetProblem[] = [];
  const p = (over: Partial<NetProblem> & Pick<NetProblem, 'id' | 'rule' | 'severity' | 'title'>) =>
    problems.push({
      target: { kind: 'ap', id: over.id },
      context: '',
      fix: '',
      since: null,
      important: false,
      actions: [],
      ...over,
    });
  let internet: NetSnapshot['internet'] = {
    online: true,
    since: now - 50 * h,
    latency_ms: 14,
    jitter_ms: 1.2,
    loss_pct: null,
  };
  if (scenario === 'down') {
    internet = { ...internet, online: false, since: now - 7 * 60, latency_ms: null };
    p({
      id: 'internet',
      rule: 'internet_down',
      severity: 'critical',
      title: 'Internet nefunguje',
      target: { kind: 'internet', id: 'internet' },
      context: 'Bez připojení 7 min.',
      fix: 'Restartujte router a optický převodník (ONT). Když výpadek trvá přes 15 min, volejte poruchovou linku poskytovatele.',
      since: now - 7 * 60,
    });
  }
  if (scenario === 'problems') {
    p({
      id: 'ap-terasa',
      rule: 'ap_flapping',
      severity: 'warning',
      title: 'Terasa vypadává',
      context: '3× odpojeno za 24 h.',
      fix: 'Zkontrolujte kabel a PoE na switchi USW Lite 16. Když výpadky trvají, přesuňte AP na port s rezervou.',
      actions: [{ label: 'Detail AP', route: 'ap/ap-terasa' }],
    });
    p({
      id: 'c-tablet',
      rule: 'important_wrong_ap',
      severity: 'warning',
      title: 'Tablet Kuchyň drží vzdálený bod',
      target: { kind: 'client', id: 'c-tablet' },
      context: 'Připojený na AP Pracovna – 1. patro, očekávané patro: Přízemí, 41 min.',
      fix: 'Vypněte a zapněte Wi-Fi na zařízení. Opakuje se to? Povolte rychlý roaming (802.11r).',
      since: now - 41 * 60,
      important: true,
    });
    p({
      id: 'sw-lite:6',
      rule: 'port_slow',
      severity: 'warning',
      title: 'USW Lite 16, port 6: jen 100 Mb/s',
      target: { kind: 'port', id: 'sw-lite:6' },
      context: 'Port umí 1 Gb/s, linka jede jen na zlomek.',
      fix: 'Vyměňte patch kabel nebo zkontrolujte konektor; 100 Mb/s bývá vadný pár v kabelu.',
    });
    p({
      id: 'sw-lite',
      rule: 'poe_near_budget',
      severity: 'notice',
      title: 'PoE na USW Lite 16 je na 82 %',
      target: { kind: 'switch', id: 'sw-lite' },
      context: '36.9 W z 45 W.',
      fix: 'Nové PoE zařízení zapojte do USW Ultra (zbývá 30 W).',
    });
    p({
      id: 'all',
      rule: 'firmware_available',
      severity: 'info',
      title: 'Firmware pro 2 přístroje',
      target: { kind: 'firmware', id: 'all' },
      context: 'Podkroví, USW Flex.',
      fix: 'Aktualizujte v noci v UniFi; Wi-Fi bod se na ~2 min odpojí.',
    });
  }
  const serious = problems.filter((x) => x.severity === 'critical' || x.severity === 'warning');
  const empty = scenario === 'empty';
  return {
    updated_at: now - 20,
    internet: empty ? null : internet,
    floors: empty ? [] : FLOORS,
    aps: empty ? [] : aps,
    switches: empty ? [] : switches,
    ssids: empty
      ? []
      : [
          { name: 'Domov', clients: 24, guest: false },
          { name: 'Zařízení', clients: 9, guest: false },
        ],
    clients: empty ? [] : clients,
    problems,
    summary: {
      status: serious.length ? 'problem' : 'ok',
      headline: serious[0]?.title ?? 'Síť v pořádku',
      severity: serious[0]?.severity ?? null,
      problems_count: serious.length,
      tips_count: problems.length - serious.length,
      internet_online: empty ? null : (internet?.online ?? null),
      updated_at: now - 20,
    },
  };
}

/* ---------- Gateway mock helpers ---------- */

const MOCK_OUTAGE_ONGOING_S = 40 * 60;
const MOCK_WARN_OUTAGES = [
  { startAgo: 12 * 3600, endAgo: 12 * 3600 - 600 },
  { startAgo: 7200, endAgo: 6300 },
] as const;
const MOCK_WAN_DOWN_BPS = 38_000_000;
const MOCK_WAN_UP_BPS = 6_000_000;
const MOCK_ROUTER_LIMIT_MS = 50;
const MOCK_INTERNET_LIMIT_MS = 100;

/** Build a synthetic gateway snapshot whose limits match its problem messages. */
function mockGatewaySnapshot(scenario: GatewayScenario, now: number): GatewaySnapshot {
  if (scenario === 'gw-off')
    return {
      configured: false,
      name: 'Brána',
      status: 'unknown',
      online: false,
      reachable: false,
      problems: [],
    };
  const base: GatewaySnapshot = {
    configured: true,
    name: 'Router-TEST',
    status: 'ok',
    online: true,
    reachable: true,
    latency_ms: 1.2,
    latency_warn_ms: MOCK_ROUTER_LIMIT_MS,
    packet_loss_pct: 0,
    wan_down_bps: MOCK_WAN_DOWN_BPS,
    wan_up_bps: MOCK_WAN_UP_BPS,
    wan_down_pct: 38,
    wan_up_pct: 30,
    plan_down_mbps: 100,
    plan_up_mbps: 20,
    uptime_s: 14 * 24 * 3600 + 7200,
    memory_free_bytes: 268_435_456,
    load: 0.42,
    problems: [],
    internet: {
      reachable: true,
      latency_ms: 18,
      latency_warn_ms: MOCK_INTERNET_LIMIT_MS,
      public_ip: '203.0.113.42',
    },
    speedtest: {
      down_bps: 94_000_000,
      up_bps: 18_000_000,
      ping_ms: 11,
      at: new Date((now - 4 * 3600) * 1000).toISOString(),
    },
    outages: {
      count_7d: 0,
      count_24h: 0,
      longest_s_7d: null,
      longest_s_24h: null,
      last_start: null,
      last_end: null,
      ongoing: false,
      availability_7d_pct: 100,
    },
    month_in_bytes: 185_000_000_000,
    month_out_bytes: 42_000_000_000,
  };
  if (scenario === 'gw-ok') return base;
  if (scenario === 'gw-internet-down') {
    // Ongoing outage: 40 min (2400 s). Two past outages in 7d each ~20 min (1200 s).
    // Total outage time: 2400 + 1200 + 1200 = 4800 s / 604800 s = 0.794 %  → avail 99.2 %
    const ongoingStart = now - MOCK_OUTAGE_ONGOING_S; // 40 min ago
    return {
      ...base,
      status: 'crit',
      // WAN is nearly zero during an internet outage (ISP link down)
      wan_down_bps: 100_000, // 0.1 Mbit/s
      wan_up_bps: 0,
      wan_down_pct: null,
      wan_up_pct: null,
      problems: [{ level: 'crit', text: 'Internet nefunguje, router odpovídá' }],
      internet: { ...base.internet, reachable: false, latency_ms: null, public_ip: null },
      outages: {
        count_7d: 3, // 2 past + 1 ongoing
        count_24h: 1, // ongoing outage started today
        longest_s_7d: 2400, // ongoing is the longest (40 min)
        longest_s_24h: 2400,
        last_start: ongoingStart,
        last_end: null,
        ongoing: true,
        availability_7d_pct: 99.2,
      },
    };
  }
  if (scenario === 'gw-warn') {
    const since = mockLatencyHighSince(now);
    return {
      ...base,
      status: 'warn',
      latency_ms: 140,
      ...(since == null ? {} : { router_latency_high_since: new Date(since * 1000).toISOString() }),
      problems: [
        {
          level: 'warn',
          text: `Odezva routeru 140\u00a0ms, limit ${MOCK_ROUTER_LIMIT_MS}\u00a0ms`,
        },
      ],
      outages: {
        count_7d: 5,
        count_24h: 2,
        longest_s_7d: 900,
        longest_s_24h: 900,
        last_start: now - MOCK_WARN_OUTAGES[1].startAgo,
        last_end: now - MOCK_WARN_OUTAGES[1].endAgo,
        ongoing: false,
        availability_7d_pct: 99.6,
      },
    };
  }
  return base;
}

/** Same onset rule as `latency_high_since` in gateway.py, over the mock's router history. */
function mockLatencyHighSince(now: number): number | null {
  const latency = mockGatewayHistory('gw-warn', now).series.latency ?? [];
  let since: number | null = null;
  for (let i = latency.length - 1; i >= 0 && latency[i]![1] >= MOCK_ROUTER_LIMIT_MS; i--) {
    since = latency[i]![0];
  }
  return since;
}

/** Rounded duration like `_about` in rules.py: „asi 8 min“, „asi 40 min“, „asi 3 h“. */
function mockAbout(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 10) return `asi ${minutes} min`;
  const five = 5 * Math.round(minutes / 5);
  return five < 60 ? `asi ${five} min` : `asi ${Math.round(minutes / 60)} h`;
}

/** Generate timestamped history with the same outage windows as the gateway snapshot. */
function mockGatewayHistory(scenario: GatewayScenario, now: number, hours = 24): GatewayHistory {
  if (scenario === 'gw-off') return { hours, series: {} };
  const pts = hours * 12;
  // Smooth daily baseline and per-series jitter; seeded bursts vary in height and spacing.
  const gen = (
    base: number,
    noise: number,
    seed = 0,
    burst = 0,
    dayAmp = 0.5,
  ): Array<[number, number]> => {
    let randomState = seed;
    let burstHeight = 0;
    let nextBurst = seed % 9;
    const random = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 2 ** 32;
    };
    return Array.from({ length: pts }, (_, i): [number, number] => {
      const t = i / pts;
      const day = Math.sin(2 * Math.PI * (t - 0.35));
      const jitter = Math.sin(i * (0.21 + seed / 400) + seed) * Math.cos(i * 0.053 + seed * 1.7);
      if (burst && i === nextBurst) {
        burstHeight = burst * (0.35 + 0.65 * random());
        nextBurst += 4 + Math.floor(random() * 22);
      }
      const value = Math.max(0, base * (1 + dayAmp * day) + noise * jitter + burstHeight);
      burstHeight *= 0.35;
      return [now - (pts - i) * 300, value];
    });
  };
  const available = ([ts]: [number, number]) => {
    if (scenario === 'gw-internet-down') return ts < now - MOCK_OUTAGE_ONGOING_S;
    if (scenario === 'gw-warn') {
      return !MOCK_WARN_OUTAGES.some(
        ({ startAgo, endAgo }) => ts >= now - startAgo && ts < now - endAgo,
      );
    }
    return true;
  };

  const wan = (points: Array<[number, number]>, live: number) => {
    const samples = points.filter(available);
    const latest = samples.at(-1);
    if (latest && scenario !== 'gw-internet-down') latest[1] = live;
    return samples;
  };

  const router = gen(1.2, 0.3, 47, 0, 0.1);
  return {
    hours,
    series: {
      wan_down: wan(gen(6_000_000, 3_000_000, 3, 28_000_000), MOCK_WAN_DOWN_BPS),
      wan_up: wan(gen(1_500_000, 800_000, 29, 8_000_000), MOCK_WAN_UP_BPS),
      latency:
        scenario === 'gw-warn'
          ? router.map(([ts, value], i): [number, number] => {
              const ramp = Math.max(0, Math.min(1, (i - (pts - 39)) / 9));
              return [ts, value + ramp * (130 + 12 * Math.sin(i * 0.7) - value)];
            })
          : router,
      internet_latency: gen(17, 3, 71, 0, 0.1).filter(available),
    },
  };
}

/** Build gateway problems as NetProblem entries for snap.problems (backend contract). */
function gatewayNetProblems(scenario: GatewayScenario, now: number): NetProblem[] {
  if (scenario === 'gw-off' || scenario === 'gw-ok') return [];
  if (scenario === 'gw-internet-down') {
    const ongoingStart = now - MOCK_OUTAGE_ONGOING_S;
    const startTime = new Date(ongoingStart * 1000).toLocaleTimeString('cs-CZ', {
      timeZone: 'Europe/Prague',
      hour: '2-digit',
      minute: '2-digit',
    });
    return [
      {
        id: 'gateway_internet_down',
        rule: 'gateway_internet_down',
        severity: 'critical',
        target: { kind: 'gateway', id: 'gateway' },
        title: `Výpadek internetu od\u00a0${startTime}`,
        context: `Probíhající výpadek 40\u00a0min.`,
        fix: `Výpadek trvá už 40\u00a0min\u00a0– volejte poruchovou linku poskytovatele.`,
        since: now - 2400,
        important: false,
        actions: [],
      },
    ];
  }
  if (scenario === 'gw-warn') {
    const since = mockLatencyHighSince(now);
    const onset =
      since == null
        ? ''
        : `Od ${new Date(since * 1000).toLocaleTimeString('cs-CZ', {
            timeZone: 'Europe/Prague',
            hour: '2-digit',
            minute: '2-digit',
          })} (${mockAbout(now - since)}). `;
    return [
      {
        id: 'gateway_latency',
        rule: 'gateway_latency',
        severity: 'warning',
        target: { kind: 'gateway', id: 'gateway' },
        title: `Odezva routeru 140\u00a0ms, limit ${MOCK_ROUTER_LIMIT_MS}\u00a0ms`,
        context: `${onset}Internet tím není ovlivněn (18 ms).`,
        fix: 'Restartujte router. Pokud odezva zůstane vysoká, podívejte se v kartě Internetová brána na jeho zátěž a volnou paměť.',
        since: null,
        important: false,
        actions: [],
      },
    ];
  }
  return [];
}

export interface MockNetworkOptions {
  scenario?: NetworkScenario;
  role?: NetRole;
  /** `false` = guest Wi-Fi not set up yet (hint instead of the QR). */
  guest?: boolean;
  /** `true` = V2: the optional own read-only UniFi account is configured (`?unifi=1`). */
  unifi?: boolean;
  now?: () => number;
  /** Gateway scenario (`?network=`): adds a synthetic gateway to the snapshot. */
  gateway?: GatewayScenario;
}

export function createMockNetworkApi(opts: MockNetworkOptions = {}): NetworkApi & {
  calls: Array<{ type: string; payload?: unknown }>;
} {
  const now = () => (opts.now ? opts.now() : Date.now() / 1000);
  const role = opts.role ?? 'owner';
  let settings: NetSettings = {
    important: [{ id: 'c-tablet', expected_floor_id: 'f0' }, { id: 'c-robot' }],
    guest:
      opts.guest === false
        ? null
        : { ssid: 'Host demo', password: 'synthetic-pass', security: 'WPA' },
    unifi: opts.unifi
      ? { configured: true, status: 'ok', readonly: true, source: 'ha_integration', account: 'ha' }
      : { configured: false },
  };
  const calls: Array<{ type: string; payload?: unknown }> = [];
  const admin = () => {
    if (role !== 'owner')
      return Promise.reject(Object.assign(new Error('unauthorized'), { code: 'unauthorized' }));
    return null;
  };
  const snapshot = () => {
    const snap = snapshotFor(opts.scenario ?? 'problems', now(), opts.unifi);
    const important = new Map(settings.important.map((i) => [i.id, i]));
    snap.clients = snap.clients.map((c) => ({
      ...c,
      important: important.has(c.id),
      expected_floor_id: important.get(c.id)?.expected_floor_id ?? null,
    }));
    // Inject gateway data and roll its problems into snap.problems (no double-count).
    if (opts.gateway) {
      const gwSnap = mockGatewaySnapshot(opts.gateway, now());
      snap.gateway = gwSnap;
      const extraProblems = gatewayNetProblems(opts.gateway, now());
      const existingIds = new Set(snap.problems.map((p) => p.id));
      snap.problems = [...snap.problems, ...extraProblems.filter((p) => !existingIds.has(p.id))];
      // Update summary to include gateway problems
      if (opts.gateway === 'gw-internet-down') {
        snap.internet = {
          online: false,
          since: now() - MOCK_OUTAGE_ONGOING_S,
          latency_ms: null,
          jitter_ms: null,
          loss_pct: null,
        };
      } else if (gwSnap.internet?.latency_ms != null && snap.internet != null) {
        // Align hero Internet KPI with gateway card value for consistency
        snap.internet = { ...snap.internet, latency_ms: gwSnap.internet.latency_ms };
      }
      const serious = snap.problems.filter(
        (p) => p.severity === 'critical' || p.severity === 'warning',
      );
      snap.summary = {
        ...snap.summary,
        status: serious.length ? 'problem' : 'ok',
        headline: serious[0]?.title ?? 'Síť v pořádku',
        severity: serious[0]?.severity ?? null,
        problems_count: serious.length,
        tips_count: snap.problems.length - serious.length,
        internet_online: snap.internet?.online ?? null,
      };
    }
    return snap;
  };
  return {
    calls,
    role: async () => role,
    get: () => admin() ?? Promise.resolve(snapshot()),
    topology: () =>
      admin() ?? Promise.resolve(mockTopology(opts.scenario ?? 'problems', now(), opts.unifi)),
    summary: async () => snapshot().summary,
    guestQr: async (): Promise<GuestQr> => {
      const g = settings.guest;
      if (!g) return { configured: false, ssid: null, qr_payload: null };
      return {
        configured: true,
        ssid: g.ssid,
        open: !g.password,
        qr_payload: g.password
          ? `WIFI:T:WPA;S:${g.ssid};P:${g.password};;`
          : `WIFI:T:nopass;S:${g.ssid};;`,
      };
    },
    settings: () => admin() ?? Promise.resolve(settings),
    saveSettings: (patch) => {
      calls.push({ type: 'settings/set', payload: patch });
      return (
        admin() ??
        Promise.resolve(
          (settings = {
            important: patch.important ?? settings.important,
            guest: patch.guest !== undefined ? patch.guest : settings.guest,
            unifi: settings.unifi,
          }),
        )
      );
    },
    gatewayHistory: (hours = 24) =>
      admin() ??
      Promise.resolve(
        opts.gateway ? mockGatewayHistory(opts.gateway, now(), hours) : { hours, series: {} },
      ),
  };
}

/**
 * Synthetic map for `?sit=` (same shape as the real HA-only graph): gateway outside UniFi,
 * 3 switches (uplink assumed), 5 APs incl. one mesh AP, important devices, `+N` per AP.
 */
export function mockTopology(
  scenario: NetworkScenario,
  now = Date.now() / 1000,
  unifi = false,
): TopoGraph {
  if (scenario === 'empty')
    return { nodes: [], edges: [], meta: { source: 'ha', slow_links: 0, mesh: 0, assumed: 0 } };
  const snap = snapshotFor(scenario, now, unifi);
  const nodes: TopoNode[] = [];
  const edges: TopoEdge[] = [];
  const add = (
    id: string,
    kind: TopoNode['kind'],
    label: string,
    parent: string | null,
    over: Partial<TopoNode> = {},
    link: Partial<TopoEdge> = {},
  ) => {
    nodes.push({ id, kind, label, parent, status: 'ok', severity: null, problem_ids: [], ...over });
    if (parent)
      edges.push({
        from: parent,
        to: id,
        type: 'wired',
        assumed: false,
        port: null,
        speed_mbps: null,
        max_mbps: null,
        poe_w: null,
        signal_dbm: null,
        slow: false,
        ...link,
      });
  };
  const net = snap.internet;
  add('internet', 'internet', 'Internet', null, {
    status: net?.online === false ? 'offline' : 'ok',
    latency_ms: net?.latency_ms ?? null,
  });
  add('gateway', 'gateway', 'Router', 'internet', { latency_ms: 0.6 });
  const sw = (id: string, label: string, model: string) =>
    add(
      id,
      'switch',
      label,
      'gateway',
      { model_label: model, ref: { kind: 'switch', id } },
      { assumed: true },
    );
  sw('sw-flex', 'USW Flex', 'USW Flex 2.5G 5');
  sw('sw-lite', 'USW Lite 16', 'USW Lite 16 PoE');
  sw('sw-ultra', 'USW Ultra', 'USW Ultra');
  const apDev = new Map(snap.aps.map((a) => [a.id, a]));
  const ap = (id: string, parent: string, link: Partial<TopoEdge>) => {
    const a = apDev.get(id);
    add(
      id,
      'ap',
      a?.name ?? id,
      parent,
      {
        model_label: a?.model_label ?? null,
        clients: a?.clients ?? null,
        status: a?.state === 'connected' ? 'ok' : 'offline',
        ref: { kind: 'ap', id },
      },
      { max_mbps: a?.max_link_mbps ?? 1000, ...link },
    );
  };
  const u = (id: string): Partial<TopoEdge> => {
    const l = apDev.get(id)?.link;
    if (!unifi || !l) return {};
    return l.type === 'mesh'
      ? { signal_dbm: l.signal_dbm }
      : { port: l.port, speed_mbps: l.speed_mbps };
  };
  ap('ap-terasa', 'sw-flex', { max_mbps: 2500, ...u('ap-terasa') });
  ap('ap-obyvak', 'sw-lite', { ...u('ap-obyvak'), ...(unifi ? { poe_w: 6.1 } : {}) });
  ap('ap-pracovna', 'sw-lite', {
    speed_mbps: 100,
    max_mbps: 2500,
    slow: true,
    ...u('ap-pracovna'),
  });
  ap('ap-kuchyn', 'sw-ultra', { port: 1, speed_mbps: 1000, poe_w: 7.5 });
  ap('ap-podkrovi', 'ap-kuchyn', { type: 'mesh', max_mbps: null, ...u('ap-podkrovi') });
  const where: Record<string, string> = {
    'c-tablet': 'ap-kuchyn',
    'c-robot': 'ap-obyvak',
    'c-tv': 'ap-obyvak',
    'c-printer': 'ap-pracovna',
    'c-camera': 'ap-terasa',
    'c-heatpump': 'ap-podkrovi',
  };
  const extra: Array<[string, string]> = [
    ['c-tv', 'Televize'],
    ['c-printer', 'Tiskárna'],
    ['c-camera', 'Kamera zahrada'],
    ['c-heatpump', 'Tepelné čerpadlo'],
  ];
  const important = [
    ...snap.clients
      .filter((c) => c.id === 'c-tablet' || c.id === 'c-robot' || c.id === 'c-server')
      .map((c) => ({
        id: c.id,
        label: c.label,
        wired: c.wired,
        online: c.online,
        signal: c.signal_dbm ?? null,
        port: c.switch_port ?? null,
      })),
    ...extra.map(([id, label], i) => ({
      id,
      label,
      wired: false,
      online: true,
      signal: unifi ? -52 - i * 5 : null,
      port: null,
    })),
  ];
  const drawn = new Map<string, number>();
  for (const c of important) {
    const onSwitch = unifi && c.wired && c.port != null;
    const parent = onSwitch ? 'sw-lite' : c.wired ? 'gateway' : (where[c.id] ?? 'gateway');
    add(
      `client:${c.id}`,
      'client',
      c.label,
      parent,
      { status: c.online ? 'ok' : 'offline', wired: c.wired, ref: { kind: 'client', id: c.id } },
      {
        type: c.wired ? 'wired' : 'wireless',
        assumed: parent === 'gateway',
        port: onSwitch ? c.port : null,
        speed_mbps: onSwitch ? 1000 : null,
        signal_dbm: c.wired ? null : c.signal,
      },
    );
    if (c.online) drawn.set(parent, (drawn.get(parent) ?? 0) + 1);
  }
  for (const id of ['ap-terasa', 'ap-obyvak', 'ap-pracovna', 'ap-kuchyn', 'ap-podkrovi']) {
    const rest = (apDev.get(id)?.clients ?? 0) - (drawn.get(id) ?? 0);
    if (rest > 0) add(`more:${id}`, 'more', `+${rest}`, id, { count: rest }, { type: 'wireless' });
  }
  const rank = { critical: 0, warning: 1, notice: 2, info: 3 } as const;
  for (const p of snap.problems) {
    const t = p.target;
    const id =
      t.kind === 'internet'
        ? 'internet'
        : t.kind === 'port' || t.kind === 'radio'
          ? t.id.split(':')[0]
          : t.kind === 'client'
            ? `client:${t.id}`
            : t.id;
    const n = nodes.find((x) => x.id === id);
    if (!n) continue;
    n.problem_ids.push(p.id);
    if (!n.severity || rank[p.severity] < rank[n.severity]) n.severity = p.severity;
  }
  return {
    nodes,
    edges,
    meta: {
      source: unifi ? 'ha+unifi' : 'ha',
      slow_links: edges.filter((e) => e.slow).length,
      mesh: edges.filter((e) => e.type === 'mesh').length,
      assumed: edges.filter((e) => e.assumed).length,
    },
  };
}
