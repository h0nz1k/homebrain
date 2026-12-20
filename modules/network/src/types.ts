/** Síť snapshot as returned by `homebrain/network/get` (no MAC/IP; times = epoch seconds). */
export type NetSeverity = 'critical' | 'warning' | 'notice' | 'info';
export type NetRole = 'owner' | 'adult' | 'child' | 'guest' | 'kiosk' | 'custom';

export interface NetProblem {
  id: string;
  rule: string;
  severity: NetSeverity;
  target: { kind: string; id: string };
  title: string;
  context: string;
  fix: string;
  since: number | null;
  important: boolean;
  actions: Array<{ label: string; route: string }>;
}

export interface NetPort {
  n: number;
  speed_mbps: number | null;
  poe_w: number | null;
  /** V2 (own UniFi account): link state and link drops in the last 24 h. */
  up?: boolean;
  link_down_24h?: number | null;
}

/** V2: one radio of an AP (channel utilisation from the UniFi controller). */
export interface NetRadio {
  band: '2.4' | '5' | '6';
  channel: number | null;
  utilization_pct: number | null;
  self_pct: number | null;
  interference_pct: number | null;
  clients: number | null;
  satisfaction: number | null;
}

/** V2: exact uplink of an AP/switch. */
export interface NetLink {
  type: 'wired' | 'mesh';
  port: number | null;
  speed_mbps: number | null;
  max_mbps: number | null;
  signal_dbm: number | null;
}

/** Where the UniFi account comes from: HA's own UniFi integration or an own manual account. */
export type NetUnifiSource = 'ha_integration' | 'manual';

/** Direct UniFi connection state – never the URL or the password. */
export interface NetUnifiStatus {
  configured: boolean;
  status?: 'pending' | 'ok' | 'auth_failed' | 'unreachable' | 'unifi_source_missing';
  updated_at?: number | null;
  readonly?: boolean | null;
  source?: NetUnifiSource;
  /** Username only, in the admin settings answer (`settings/get`). */
  account?: string | null;
}

export interface NetDevice {
  id: string;
  name: string;
  model: string | null;
  model_label: string | null;
  area: string | null;
  floor_id: string | null;
  state: string | null;
  state_since: number | null;
  clients: number | null;
  cpu_pct: number | null;
  mem_pct: number | null;
  uplink: { id: string; name: string } | null;
  fw: { installed: string | null; latest: string | null; update: boolean } | null;
  flaps_24h: number;
  max_link_mbps?: number;
  ports: NetPort[];
  poe?: { used_w: number; budget_w: number | null };
  link?: NetLink;
  radios?: NetRadio[];
}

export interface NetClient {
  id: string;
  label: string;
  wired: boolean;
  ssid: string | null;
  ap_id: string | null;
  area: string | null;
  floor_id: string | null;
  online: boolean;
  since: number | null;
  important: boolean;
  expected_floor_id: string | null;
  /** V2 only. */
  signal_dbm?: number | null;
  band?: '2.4' | '5' | '6' | null;
  switch_id?: string;
  switch_port?: number | null;
}

export interface NetSummary {
  status: 'ok' | 'problem';
  headline: string;
  severity: NetSeverity | null;
  problems_count: number;
  tips_count: number;
  internet_online: boolean | null;
  updated_at: number | null;
}

export interface NetSnapshot {
  updated_at: number;
  internet: {
    online: boolean | null;
    since: number | null;
    latency_ms: number | null;
    jitter_ms: number | null;
    loss_pct: number | null;
  } | null;
  floors: Array<{ id: string; name: string; level: number | null }>;
  aps: NetDevice[];
  switches: NetDevice[];
  ssids: Array<{ name: string; clients: number | null; guest: boolean }>;
  clients: NetClient[];
  problems: NetProblem[];
  summary: NetSummary;
  source?: 'ha' | 'ha+unifi';
  unifi?: NetUnifiStatus;
  /** Gateway (router) snapshot – added when the gateway integration is configured. */
  gateway?: GatewaySnapshot;
}

export interface GuestQr {
  configured: boolean;
  ssid: string | null;
  open?: boolean;
  qr_payload: string | null;
}

export interface ImportantItem {
  id: string;
  label?: string;
  expected_floor_id?: string;
}

export interface NetSettings {
  important: ImportantItem[];
  guest: { ssid: string; password?: string | null; security?: 'WPA' | 'WEP' | 'nopass' } | null;
  gateway_label?: string | null;
  unifi?: NetUnifiStatus;
}

/** Topology graph (`homebrain/network/topology`, admin only). V1 = HA data; V2 fills port/speed/dBm. */
export type TopoKind = 'internet' | 'gateway' | 'switch' | 'ap' | 'client' | 'more';
export type TopoEdgeType = 'wired' | 'mesh' | 'wireless';

export interface TopoNode {
  id: string;
  kind: TopoKind;
  label: string;
  parent: string | null;
  status: 'ok' | 'offline' | 'unknown';
  severity: NetSeverity | null;
  problem_ids: string[];
  model_label?: string | null;
  clients?: number | null;
  count?: number;
  wired?: boolean;
  latency_ms?: number | null;
  ref?: { kind: 'ap' | 'switch' | 'client'; id: string };
}

export interface TopoEdge {
  from: string;
  to: string;
  type: TopoEdgeType;
  assumed: boolean;
  port: number | null;
  speed_mbps: number | null;
  max_mbps: number | null;
  poe_w: number | null;
  signal_dbm: number | null;
  slow: boolean;
}

export interface TopoGraph {
  nodes: TopoNode[];
  edges: TopoEdge[];
  meta: { source: 'ha' | 'ha+unifi'; slow_links: number; mesh: number; assumed: number };
}

/** Problem note within a gateway card (compact; full NetProblem lives in snap.problems). */
export interface GatewayProblem {
  level: 'crit' | 'warn' | 'info';
  text: string;
}

export interface GatewayInternet {
  reachable: boolean;
  latency_ms?: number | null;
  latency_warn_ms?: number;
  /** Public IP – shown admin-only; must be synthetic (203.0.113.x) in tests. */
  public_ip?: string | null;
}

export interface GatewaySpeedtest {
  down_bps: number;
  up_bps: number;
  ping_ms: number;
  /** ISO 8601 timestamp of the last speedtest run. */
  at: string;
}

export interface GatewayOutages {
  count_7d: number;
  count_24h: number;
  longest_s_7d: number | null;
  /** Longest of the outages counted in `count_24h` (full length); absent on older backends. */
  longest_s_24h?: number | null;
  last_start: number | null;
  last_end: number | null;
  /** True when the current outage is still ongoing (last_end is null). */
  ongoing: boolean;
  availability_7d_pct: number;
}

export type GatewayStatus = 'ok' | 'warn' | 'crit' | 'unknown';

/**
 * Gateway (router) telemetry, delivered in `snap.gateway` by `homebrain/network/get`.
 * `configured = false` → card is hidden, all other fields are absent.
 */
export interface GatewaySnapshot {
  configured: boolean;
  name: string;
  status: GatewayStatus;
  online: boolean;
  reachable: boolean;
  latency_ms?: number | null;
  latency_warn_ms?: number;
  /** ISO start of the current run of router-latency samples over the limit; absent when unknown. */
  router_latency_high_since?: string | null;
  packet_loss_pct?: number | null;
  wan_down_bps?: number | null;
  wan_up_bps?: number | null;
  wan_down_pct?: number | null;
  wan_up_pct?: number | null;
  plan_down_mbps?: number;
  plan_up_mbps?: number;
  /** Convert recorder WAN means from the sensor unit to bit/s; default 1. */
  wan_down_history_bps_factor?: number;
  wan_up_history_bps_factor?: number;
  uptime_s?: number | null;
  memory_free_bytes?: number | null;
  load?: number | null;
  /** Compact problem notes for display inside the card; full NetProblem objects are in snap.problems. */
  problems: GatewayProblem[];
  internet?: GatewayInternet | null;
  speedtest?: GatewaySpeedtest | null;
  outages?: GatewayOutages | null;
  month_in_bytes?: number | null;
  month_out_bytes?: number | null;
}

/** Series keys for `homebrain/network/gateway_history`. */
export type GatewaySeriesKey = 'wan_down' | 'wan_up' | 'latency' | 'internet_latency';

/** Dev/e2e gateway scenarios (`?network=`). */
export type GatewayScenario = 'gw-ok' | 'gw-internet-down' | 'gw-warn' | 'gw-off';
export const GATEWAY_SCENARIOS: GatewayScenario[] = [
  'gw-ok',
  'gw-internet-down',
  'gw-warn',
  'gw-off',
];

/** 5-minute averaged history from `homebrain/network/gateway_history`. */
export interface GatewayHistory {
  hours: number;
  series: Partial<Record<GatewaySeriesKey, Array<[number, number]>>>;
}
