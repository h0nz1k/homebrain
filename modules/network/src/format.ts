import { czCount } from '@homebrain/ui';
import type {
  NetRadio,
  NetDevice,
  NetProblem,
  NetSeverity,
  NetSnapshot,
  NetSummary,
  NetUnifiStatus,
} from './types.js';

export const SERIOUS: ReadonlySet<NetSeverity> = new Set(['critical', 'warning']);
export const isOnline = (d: NetDevice) => d.state === null || d.state === 'connected';

const SEV_RANK: Record<NetSeverity, number> = { critical: 0, warning: 1, notice: 2, info: 3 };

/**
 * Resolve the infrastructure device (AP or switch) for a problem/tip target.
 * - `ap`     → AP by id
 * - `switch` → switch by id
 * - `radio`  → AP by `<apId>:<band>`
 * - `port`   → switch by `<switchId>:<n>`
 * - `gateway`, `client`, `internet`, `firmware` → null
 */
export function problemDevice(p: NetProblem, snap: NetSnapshot): NetDevice | null {
  const { kind, id } = p.target;
  switch (kind) {
    case 'ap':
      return snap.aps.find((a) => a.id === id) ?? null;
    case 'switch':
      return snap.switches.find((s) => s.id === id) ?? null;
    case 'radio': {
      const apId = id.split(':')[0];
      return apId ? (snap.aps.find((a) => a.id === apId) ?? null) : null;
    }
    case 'port': {
      const swId = id.split(':')[0];
      return swId ? (snap.switches.find((s) => s.id === swId) ?? null) : null;
    }
    default:
      return null;
  }
}

/**
 * Worst problem severity for a device (AP or switch) across ALL problems via problemDevice.
 * Used for status dots: every AP/switch that is the device of any problem gets its worst severity.
 */
export function deviceWorstSeverity(deviceId: string, snap: NetSnapshot): NetSeverity | null {
  let worst: NetSeverity | null = null;
  for (const p of snap.problems) {
    const dev = problemDevice(p, snap);
    if (dev?.id === deviceId) {
      if (worst == null || SEV_RANK[p.severity] < SEV_RANK[worst]) worst = p.severity;
    }
  }
  return worst;
}

/** APs and switches that have a firmware update available, up to 3 (for firmware tip chips). */
export function firmwareDevices(snap: NetSnapshot): Array<NetDevice & { role: 'ap' | 'switch' }> {
  const aps = snap.aps.filter((d) => d.fw?.update).map((d) => ({ ...d, role: 'ap' as const }));
  const sws = snap.switches
    .filter((d) => d.fw?.update)
    .map((d) => ({ ...d, role: 'switch' as const }));
  return [...aps, ...sws].slice(0, 3);
}

/** Problems (critical before warning) and tips, each ordered by severity (stable). */
export function splitProblems(problems: NetProblem[], snap?: NetSnapshot) {
  const eff = (p: NetProblem): number => {
    if (!snap || !SERIOUS.has(p.severity)) return SEV_RANK[p.severity];
    return SEV_RANK[effectiveSeverity(p, snap)];
  };
  const sorted = [...problems].sort((a, b) => eff(a) - eff(b));
  return {
    serious: sorted.filter((p) => SERIOUS.has(p.severity)),
    tips: sorted.filter((p) => !SERIOUS.has(p.severity)),
  };
}

const NBSP = '\u00a0';
const UNIT = String.raw`(?:%|W|ms|min|h|d|s|Mb\/s|Gb\/s|G|M|GB|MB|°C|×)(?![\p{L}\d])`;

/** Floor names with a real minus sign: „-1. patro“ → „−1. patro“. */
export function floorLabel(name: string): string {
  return name.replace(/(^|[\s(])-(?=\d)/g, '$1\u2212');
}

/**
 * Czech typography for UI copy: no line break between a number and its unit („26 %“, „30 W“)
 * or after one-letter prepositions („v Přízemí“), minus sign in floor names.
 */
export function glue(text: string): string {
  return floorLabel(text)
    .replace(/(\d+)x(?!\p{L})/gu, '$1×') // normalise 3x → 3× (Latin x → multiplication sign)
    .replace(new RegExp(String.raw`(\d) (?=${UNIT})`, 'gu'), `$1${NBSP}`)
    .replace(/(^|[\s(])([kosuvzaiKOSUVZAI]) /g, `$1$2${NBSP}`);
}

/** Badge text of the hero: „2 problémy · 2 tipy“, „Vše v pořádku“, „1 tip“. */
export function countLabel(summary: Pick<NetSummary, 'problems_count' | 'tips_count'>): string {
  const parts = [];
  if (summary.problems_count)
    parts.push(czCount(summary.problems_count, 'problém', 'problémy', 'problémů'));
  if (summary.tips_count) parts.push(czCount(summary.tips_count, 'tip', 'tipy', 'tipů'));
  return parts.join(' · ') || 'Vše v pořádku';
}

/**
 * Internet outages of the last 24 h while the internet works now, so a past outage never
 * reads as plain „v pořádku“. `hero`: „Internet teď funguje, za 24 h 2× vypadl (nejdelší
 * 15 min).“; `strip`: „Internet teď funguje (2 výpadky za 24 h).“ Null without outages in 24 h,
 * during an ongoing outage or while the internet is down.
 */
export function pastOutages24h(snap: NetSnapshot): { hero: string; strip: string } | null {
  const gw = snap.gateway;
  const outages = gw?.configured ? gw.outages : null;
  if (!outages || outages.ongoing || !(outages.count_24h > 0)) return null;
  if (snap.internet?.online === false || gw?.internet?.reachable === false) return null;
  const n = outages.count_24h;
  const longest = outagesDurationLabel(outages.longest_s_24h);
  return {
    hero: `Internet teď funguje, za${NBSP}24${NBSP}h ${n}×${NBSP}vypadl${longest ? ` (nejdelší ${longest})` : ''}.`,
    strip: `Internet teď funguje (${czCount(n, 'výpadek', 'výpadky', 'výpadků')} za${NBSP}24${NBSP}h).`,
  };
}

export interface HeroModel {
  severity: 'critical' | 'warning' | 'ok';
  badge: string;
  headline: string;
  context: string;
  /** Problem the hero headline names; its card drops the repeated title. */
  topId: string | null;
}

/** The hero answers „Je v síti problém?“ in one sentence. */
export function heroModel(snap: NetSnapshot): HeroModel {
  const { serious } = splitProblems(snap.problems, snap);
  const internetOk = snap.internet?.online !== false;
  const top = serious[0];
  const badge = countLabel(snap.summary);
  const past = pastOutages24h(snap);
  if (!top) {
    const aps = czCount(snap.aps.filter(isOnline).length, 'Wi-Fi bod', 'Wi-Fi body', 'Wi-Fi bodů');
    return {
      severity: 'ok',
      badge,
      headline: 'Síť v pořádku',
      topId: null,
      context: !internetOk
        ? 'Stav internetu neznáme.'
        : past
          ? `${past.hero} ${aps} online.`
          : `Internet běží, ${aps} online.`,
    };
  }
  const rest =
    serious.length > 1
      ? ` Níže ${czCount(serious.length - 1, 'další problém', 'další problémy', 'dalších problémů')}.`
      : '';
  const behindRouter =
    (top.rule === 'gateway_internet_down' || top.rule === 'internet_down') &&
    snap.gateway?.reachable === true &&
    snap.gateway.internet?.reachable === false;
  const context = behindRouter
    ? 'Router běží, porucha je za ním – modem/ONT nebo poskytovatel.'
    : !top.rule.startsWith('internet') && internetOk
      ? (past?.hero ?? 'Internet je v pořádku.')
      : '';
  return {
    severity: effectiveSeverity(top, snap),
    badge,
    headline: top.title,
    topId: top.id,
    // Detail (context + fix) lives only in the problem card; the hero links there.
    context: (context + rest).trim(),
  };
}

export interface StatTile {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: 'ok' | 'warn' | 'crit' | 'neutral';
  /** Colour of the detail line only (e.g. „1 nestabilní“ while all APs are online). */
  detailTone?: 'warn';
}

export function statTiles(snap: NetSnapshot): StatTile[] {
  const net = snap.internet;
  const apsOn = snap.aps.filter(isOnline).length;
  const swOn = snap.switches.filter(isOnline).length;
  const wifi = snap.clients.filter((c) => c.online && !c.wired).length;
  const wired = snap.clients.filter((c) => c.online && c.wired).length;
  const clientTotal = snap.aps.reduce((n, a) => n + (a.clients ?? 0), 0);
  // Count of APs needing attention: any problem or non-ok load tone (same basis as Zátěž summary).
  const apNeedAttention = snap.aps.filter((a) => deviceTone(a.id, snap) !== null).length;
  return [
    {
      id: 'internet',
      label: 'Internet',
      value:
        net?.online === false
          ? 'Výpadek'
          : net?.latency_ms != null
            ? `${Math.round(net.latency_ms)} ms`
            : net
              ? 'Online'
              : '—',
      detail: net ? (net.online === false ? 'bez připojení' : 'odezva teď') : 'chybí ping',
      tone: net?.online === false ? 'crit' : net ? 'ok' : 'neutral',
    },
    {
      id: 'aps',
      label: 'Wi-Fi body',
      value: `${apsOn} / ${snap.aps.length}`,
      detail: apNeedAttention
        ? `${apNeedAttention} k řešení`
        : apsOn === snap.aps.length
          ? 'vše online'
          : 'některé offline',
      tone: apsOn < snap.aps.length ? 'warn' : 'ok',
      ...(apNeedAttention > 0 ? { detailTone: 'warn' as const } : {}),
    },
    {
      id: 'switches',
      label: 'Switche',
      value: `${swOn} / ${snap.switches.length}`,
      detail: swOn === snap.switches.length ? 'vše online' : 'některé offline',
      tone: swOn === snap.switches.length ? 'ok' : 'crit',
    },
    {
      id: 'clients',
      label: 'Zařízení',
      value: String(clientTotal || wifi + wired),
      detail: clientTotal ? 'na Wi-Fi bodech teď' : `${wifi} Wi-Fi, ${wired} kabel`,
      tone: 'ok',
    },
  ];
}

export interface FloorRow {
  id: string;
  name: string;
  aps: Array<NetDevice & { problem: NetSeverity | null }>;
  /** Count of switches on this floor (kept for backwards compat). */
  switches: number;
  /** Switch devices on this floor, ordered by name (problem severity attached). */
  switchDevices: Array<NetDevice & { problem: NetSeverity | null }>;
}

/** Floors top-down with their APs (problem severity attached); empty floors are skipped. */
export function floorRows(snap: NetSnapshot): FloorRow[] {
  const worst = (id: string) => deviceTone(id, snap);
  const rows = snap.floors.map((f) => {
    const floorSwitches = snap.switches.filter((s) => s.floor_id === f.id);
    return {
      id: f.id,
      name: floorLabel(f.name),
      aps: snap.aps
        .filter((a) => a.floor_id === f.id)
        .map((a) => ({ ...a, problem: isOnline(a) ? worst(a.id) : ('critical' as const) })),
      switches: floorSwitches.length,
      switchDevices: floorSwitches.map((sw) => ({ ...sw, problem: worst(sw.id) })),
    };
  });
  const unplaced = snap.aps.filter((a) => !snap.floors.some((f) => f.id === a.floor_id));
  if (unplaced.length)
    rows.push({
      id: 'unplaced',
      name: 'Bez patra',
      aps: unplaced.map((a) => ({ ...a, problem: worst(a.id) })),
      switches: 0,
      switchDevices: [],
    });
  return rows.filter((r) => r.aps.length || r.switches);
}

/** Load bars: AP clients share; the busiest AP's share drives the footer sentence. */
export function loadRows(snap: NetSnapshot) {
  const total = snap.aps.reduce((n, a) => n + (a.clients ?? 0), 0);
  const max = Math.max(1, ...snap.aps.map((a) => a.clients ?? 0));
  const rows = [...snap.aps]
    .sort((a, b) => (b.clients ?? 0) - (a.clients ?? 0))
    .map((a) => ({
      id: a.id,
      name: a.name,
      clients: a.clients ?? 0,
      frac: (a.clients ?? 0) / max,
      cpu: a.cpu_pct,
      mem: a.mem_pct,
      radios: a.radios ?? [],
      link: a.link ?? null,
      problem: snap.problems.some((p) => p.target.kind === 'ap' && p.target.id === a.id),
    }));
  const top = rows[0];
  const share = top && total ? Math.round((top.clients / total) * 100) : 0;
  const imbalance = snap.problems.some((p) => p.rule === 'client_imbalance');
  const note = top
    ? imbalance
      ? `Nevyvážené – ${top.name} má ${share} % klientů.`
      : `Rozložení je v normě – nejvíc má ${top.name} (${share} %).`
    : '';
  return { rows, note };
}

export function poeShare(sw: NetDevice): number | null {
  if (!sw.poe?.budget_w) return null;
  return Math.min(1, sw.poe.used_w / sw.poe.budget_w);
}

export function sinceLabel(since: number | null, now: number): string {
  if (since == null) return '';
  const min = Math.max(0, Math.round((now - since) / 60));
  if (min < 1) return 'právě teď';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

export function speedLabel(mbps: number | null): string {
  if (mbps == null) return '—';
  return mbps >= 1000 ? `${String(mbps / 1000).replace('.', ',')} G` : `${mbps} M`;
}

/** 0–4 bars from Wi-Fi signal (UniFi dBm): ≥ −55 excellent … < −75 weak. */
export function signalBars(dbm: number | null | undefined): number | null {
  if (dbm == null) return null;
  if (dbm >= -55) return 4;
  if (dbm >= -65) return 3;
  if (dbm >= -75) return 2;
  return 1;
}

export function dbmText(dbm: number): string {
  return `${dbm < 0 ? '\u2212' : ''}${Math.abs(dbm)} dBm`;
}

/** „5 GHz · kanál 44 · 72 % (rušení 62 %)“ */
export function radioText(r: NetRadio): string {
  const parts = [`${r.band.replace('.', ',')} GHz`];
  if (r.channel != null) parts.push(`kanál ${r.channel}`);
  if (r.utilization_pct != null) {
    const noise = r.interference_pct ?? 0;
    parts.push(`${r.utilization_pct} %${noise >= 10 ? ` (rušení ${noise} %)` : ''}`);
  }
  return parts.join(' · ');
}

export interface SourceModel {
  label: string;
  tone: 'neutral' | 'ok' | 'warn';
  note: string | null;
}

/** Settings line: „Účet: ha (z integrace UniFi)“ / „Účet: homebrain (vlastní účet)“. */
export function unifiAccountLabel(u?: NetUnifiStatus | null): string | null {
  if (!u?.configured || !u.source) return null;
  if (u.source === 'ha_integration')
    return u.account ? `Účet: ${u.account} (z integrace UniFi)` : 'Účet: z integrace UniFi';
  return u.account ? `Účet: ${u.account} (vlastní účet)` : null;
}

/** „Zdroj: HA“ / „Zdroj: HA + UniFi“ + a short note for problems or the setup hint. */
export function sourceModel(snap: Pick<NetSnapshot, 'source' | 'unifi'>): SourceModel {
  const u = snap.unifi;
  if (!u?.configured)
    return {
      label: 'Zdroj: HA',
      tone: 'neutral',
      note: 'Porty, signál a kanály doplní volitelné přímé čtení UniFi: Nastavení → Zařízení a služby → HomeBrain → Konfigurovat → Síť – UniFi.',
    };
  if (u.status === 'unifi_source_missing')
    return {
      label: 'Zdroj: HA',
      tone: 'neutral',
      note: 'Integrace UniFi v HA teď neběží – porty a signál doplním, jakmile se znovu načte.',
    };
  if (u.status === 'auth_failed')
    return {
      label: 'Zdroj: HA',
      tone: 'warn',
      note:
        u.source === 'ha_integration'
          ? 'Účet z integrace UniFi se nepřihlásil – zkontrolujte integraci UniFi v HA.'
          : 'Přihlášení k UniFi selhalo – opravte heslo v možnostech HomeBrainu (Síť – UniFi).',
    };
  if (u.status === 'unreachable')
    return {
      label: 'Zdroj: HA',
      tone: 'warn',
      note: 'Řadič UniFi teď neodpovídá – zkouším znovu.',
    };
  if (snap.source !== 'ha+unifi') return { label: 'Zdroj: HA', tone: 'neutral', note: null };
  if (u.readonly === false && u.source === 'ha_integration')
    return {
      label: 'Zdroj: HA + UniFi',
      tone: 'ok',
      note: 'Účet z integrace UniFi v HA má práva zápisu – HomeBrain přesto jen čte.',
    };
  return {
    label: 'Zdroj: HA + UniFi',
    tone: u.readonly === false ? 'warn' : 'ok',
    note:
      u.readonly === false
        ? 'Účet UniFi má práva zápisu – doporučeno View Only (HomeBrain jen čte).'
        : null,
  };
}

/* ---------- Zátěž Wi-Fi bodů (per-AP load card) ---------- */

export type LoadTone = 'ok' | 'warn' | 'crit';

/** Channel utilisation (airtime) thresholds of the band meters. */
export const UTIL_WARN = 50;
export const UTIL_CRIT = 75;
/** Mesh uplinks below this are slow for every client of the AP. */
export const MESH_WEAK_DBM = -65;
/** UniFi APs normally sit at 40–75 % RAM, so only real outliers are flagged. */
export const CPU_HIGH = 80;
export const MEM_HIGH = 90;

export interface ApLoadFlag {
  id: 'offline' | 'mesh_weak' | 'channel_busy' | 'flapping' | 'cpu' | 'mem';
  tone: Exclude<LoadTone, 'ok'>;
  label: string;
  /** Plain-language reason, shown under the AP (touch has no tooltips). */
  why: string;
}

export interface ApLoadBand {
  band: NetRadio['band'];
  label: string;
  util: number | null;
  tone: LoadTone;
  title: string;
}

export interface ApLoadRow {
  id: string;
  name: string;
  /** Device model code (for deviceKind). */
  model: string | null;
  /** Display model label (for deviceKind). */
  model_label: string | null;
  /** Number of ports (for deviceKind). */
  portsCount: number;
  online: boolean;
  clients: number;
  frac: number;
  tone: LoadTone;
  flags: ApLoadFlag[];
  bands: ApLoadBand[];
  /** Muted secondary line (healthy mesh link) – null when there is nothing worth saying. */
  meta: string | null;
  /** CPU/RAM for the name tooltip; shown in the row only as a flag when high. */
  stats: string;
}

const TONE_RANK: Record<LoadTone, number> = { crit: 0, warn: 1, ok: 2 };
const bandName = (b: NetRadio['band']) => `${b.replace('.', ',')}${NBSP}GHz`;
const pct = (n: number) => `${Math.round(n)}${NBSP}%`;

export function utilTone(util: number | null | undefined): LoadTone {
  if (util == null) return 'ok';
  return util >= UTIL_CRIT ? 'crit' : util >= UTIL_WARN ? 'warn' : 'ok';
}

function bandModel(r: NetRadio): ApLoadBand {
  const ch = r.channel != null ? ` · k.${NBSP}${r.channel}` : '';
  const parts = [`${bandName(r.band)}${r.channel != null ? `, kanál ${r.channel}` : ''}`];
  if (r.utilization_pct != null) {
    parts.push(`kanál je obsazený ${pct(r.utilization_pct)} času`);
    if (r.self_pct != null) parts.push(`vlastní klienti ${pct(r.self_pct)}`);
    if ((r.interference_pct ?? 0) >= 10)
      parts.push(`sousední sítě a rušení ${pct(r.interference_pct!)}`);
  }
  return {
    band: r.band,
    label: `${bandName(r.band)}${ch}`,
    util: r.utilization_pct,
    tone: utilTone(r.utilization_pct),
    title: parts.join(' – '),
  };
}

export function apFlags(a: NetDevice): ApLoadFlag[] {
  if (!isOnline(a))
    return [
      {
        id: 'offline',
        tone: 'crit',
        label: 'Offline',
        why: 'Wi-Fi bod neodpovídá; jeho klienti se přepojili jinam nebo jsou bez sítě.',
      },
    ];
  const flags: ApLoadFlag[] = [];
  const mesh = a.link?.type === 'mesh' ? a.link.signal_dbm : null;
  if (mesh != null && mesh < MESH_WEAK_DBM)
    flags.push({
      id: 'mesh_weak',
      tone: 'warn',
      label: `Mesh: slabý signál ${dbmText(mesh)}`,
      why: 'AP je připojený bezdrátově k hlavnímu AP; slabé spojení zpomaluje všechny jeho klienty.',
    });
  const busy = [...(a.radios ?? [])]
    .filter((r) => (r.utilization_pct ?? 0) >= UTIL_CRIT)
    .sort((x, y) => (y.utilization_pct ?? 0) - (x.utilization_pct ?? 0))[0];
  if (busy) {
    const foreign = (busy.self_pct ?? 100) < 20;
    flags.push({
      id: 'channel_busy',
      tone: 'crit',
      label: `Přetížený kanál ${bandName(busy.band)}`,
      why: foreign
        ? `Kanál je obsazený ${pct(busy.utilization_pct!)} času, vlastní provoz jen ${pct(busy.self_pct!)} – zbytek jsou sousední sítě. Klienti čekají, až se kanál uvolní.`
        : `Kanál je obsazený ${pct(busy.utilization_pct!)} času – klienti se střídají o vysílání a zpomalují se.`,
    });
  }
  if (a.flaps_24h >= 2)
    flags.push({
      id: 'flapping',
      tone: 'warn',
      label: `Vypadává · ${a.flaps_24h}× za 24${NBSP}h`,
      why: 'AP se za poslední den několikrát odpojil; klienti se mezitím přepojují jinam.',
    });
  if ((a.cpu_pct ?? 0) >= CPU_HIGH)
    flags.push({
      id: 'cpu',
      tone: 'warn',
      label: `Procesor ${pct(a.cpu_pct!)}`,
      why: 'Procesor AP je skoro naplno; odezva pro klienty může kolísat.',
    });
  if ((a.mem_pct ?? 0) >= MEM_HIGH)
    flags.push({
      id: 'mem',
      tone: 'warn',
      label: `Paměť ${pct(a.mem_pct!)}`,
      why: 'Paměť AP je téměř plná; pomůže restart nebo aktualizace firmwaru.',
    });
  return flags;
}

/**
 * One row per AP for „Zátěž Wi-Fi bodů“: struggling APs first (crit, warn), then by clients.
 * The bar is the AP's client count relative to the busiest online AP.
 */
export function apLoadModel(snap: NetSnapshot): {
  rows: ApLoadRow[];
  note: string;
  hasBands: boolean;
  summary: string;
  flagged: number;
} {
  const { note } = loadRows(snap);
  const max = Math.max(1, ...snap.aps.filter(isOnline).map((a) => a.clients ?? 0));
  const rows = snap.aps.map((a): ApLoadRow => {
    const online = isOnline(a);
    const flags = apFlags(a);
    const tone = flags.reduce<LoadTone>(
      (t, f) => (TONE_RANK[f.tone] < TONE_RANK[t] ? f.tone : t),
      'ok',
    );
    const mesh = a.link?.type === 'mesh' ? a.link.signal_dbm : null;
    const order: Record<string, number> = { '2.4': 0, '5': 1, '6': 2 };
    return {
      id: a.id,
      name: a.name,
      model: a.model,
      model_label: a.model_label,
      portsCount: a.ports.length,
      online,
      clients: online ? (a.clients ?? 0) : 0,
      frac: online ? (a.clients ?? 0) / max : 0,
      tone,
      flags,
      bands: online
        ? [...(a.radios ?? [])].sort((x, y) => order[x.band]! - order[y.band]!).map(bandModel)
        : [],
      meta:
        online && mesh != null && mesh >= MESH_WEAK_DBM
          ? `Bezdrátově přes mesh · signál ${dbmText(mesh)}`
          : null,
      stats: `CPU ${a.cpu_pct != null ? pct(a.cpu_pct) : '–'} · RAM ${a.mem_pct != null ? pct(a.mem_pct) : '–'}`,
    };
  });
  rows.sort((x, y) => TONE_RANK[x.tone] - TONE_RANK[y.tone] || y.clients - x.clients);
  const flagged = rows.filter((r) => r.tone !== 'ok').length;
  const total = rows.reduce((n, r) => n + r.clients, 0);
  const top = [...rows].sort((x, y) => y.clients - x.clients)[0];
  // Client share as a count, so it never reads like the channel-utilisation percentages.
  const share =
    top && total && !snap.problems.some((p) => p.rule === 'client_imbalance')
      ? `Rozložení klientů je v normě – nejvíc jich má ${top.name} (${top.clients} z ${total}).`
      : note;
  return {
    rows,
    note: share,
    hasBands: rows.some((r) => r.bands.some((b) => b.util != null)),
    summary: flagged
      ? czCount(
          flagged,
          'bod potřebuje pozornost',
          'body potřebují pozornost',
          'bodů potřebuje pozornost',
        )
      : 'všechny v pořádku',
    flagged,
  };
}

/**
 * Worst visual severity for a device (AP or switch): combines problem severity
 * (via problemDevice) with the AP load tone (channel utilisation flags shown in
 * Zátěž Wi-Fi bodů). Used for status dots in Dům, Zátěž, Switche and the topology map.
 *
 * Returns `'critical'` or `'warning'` only — notice/info problems never raise a dot.
 * Example: Obývák with „Přetížený kanál" (crit load) → `'critical'`.
 */
export function deviceTone(id: string, snap: NetSnapshot): 'critical' | 'warning' | null {
  // 1. Severity from problems (via problemDevice — covers radio/port sub-targets too).
  const probSev = deviceWorstSeverity(id, snap);

  // 2. AP load flags (channel_busy, flapping, offline, etc.) — same logic as ApLoad pills.
  const ap = snap.aps.find((a) => a.id === id);
  let loadTone: LoadTone = 'ok';
  if (ap) {
    const flags = apFlags(ap);
    loadTone = flags.reduce<LoadTone>(
      (t, f) => (TONE_RANK[f.tone] < TONE_RANK[t] ? f.tone : t),
      'ok',
    );
  }

  // Convert load tone to severity, then take the worst of both sources.
  const fromLoad: 'critical' | 'warning' | null =
    loadTone === 'crit' ? 'critical' : loadTone === 'warn' ? 'warning' : null;

  if (probSev === 'critical' || fromLoad === 'critical') return 'critical';
  if (probSev === 'warning' || fromLoad === 'warning') return 'warning';
  return null;
}

/**
 * Effective severity for a problem: critical when the backend says critical OR when
 * the problem's device has a critical deviceTone (AP load, offline, etc.). Else warning.
 * Used everywhere a problem's severity colour is shown so the visual always matches the
 * worst indicator on the problem's device.
 */
export function effectiveSeverity(p: NetProblem, snap: NetSnapshot): 'critical' | 'warning' {
  if (p.severity === 'critical') return 'critical';
  const dev = problemDevice(p, snap);
  if (dev) {
    const dt = deviceTone(dev.id, snap);
    if (dt === 'critical') return 'critical';
  }
  return 'warning';
}

/* ---------- Gateway formatters ---------- */

/** Format bit/s as Mbit/s, e.g. 95 000 000 → „95 Mbit/s". */
export function fmtMbps(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return '–';
  const v = bps / 1_000_000;
  return `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}${NBSP}Mbit/s`;
}

/** Format bytes as GB, e.g. 12 500 000 000 → „12,5 GB". */
export function fmtGb(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '–';
  const v = bytes / 1_000_000_000;
  return `${v.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}${NBSP}GB`;
}

/** Format bytes as MiB for free-memory display, e.g. 268 435 456 → „256 MiB". */
export function fmtMiB(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '–';
  const v = bytes / (1024 * 1024);
  return `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}${NBSP}MiB`;
}

/** Format uptime from seconds: „14 d 2 h", „3 h 42 min", „12 min". */
export function gatewayUptimeLabel(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.floor(seconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}${NBSP}d${hours ? `${NBSP}${hours}${NBSP}h` : ''}`;
  if (hours > 0) return `${hours}${NBSP}h${mins ? `${NBSP}${mins}${NBSP}min` : ''}`;
  return `${mins}${NBSP}min`;
}

/**
 * Display-only qualifier next to the router's load average: <0,7 nízká, <1,5 střední,
 * else vysoká. Not a rule threshold – nothing raises a problem from it.
 */
export function gatewayLoadLevel(load: number): 'nízká' | 'střední' | 'vysoká' {
  return load < 0.7 ? 'nízká' : load < 1.5 ? 'střední' : 'vysoká';
}

/**
 * Format epoch seconds as local time HH:MM in Europe/Prague.
 * Used for "Probíhající výpadek od HH:MM".
 */
export function localTimeHM(epochSeconds: number | null | undefined): string | null {
  if (epochSeconds == null || !Number.isFinite(epochSeconds)) return null;
  return new Date(epochSeconds * 1000).toLocaleTimeString('cs-CZ', {
    timeZone: 'Europe/Prague',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Format duration in seconds: „30 min", „1 h 30 min", „2 h". */
export function outagesDurationLabel(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const s = Math.floor(seconds);
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins}${NBSP}min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h}${NBSP}h${NBSP}${rem}${NBSP}min` : `${h}${NBSP}h`;
}

/** Format ISO timestamp as relative time, e.g. „před 4 h" / „před 15 min". */
export function sinceIso(isoAt: string | null | undefined, nowMs = Date.now()): string | null {
  if (!isoAt) return null;
  const ms = Date.parse(isoAt);
  if (!Number.isFinite(ms)) return null;
  const min = Math.max(0, Math.round((nowMs - ms) / 60_000));
  if (min < 1) return 'právě teď';
  if (min < 60) return `před${NBSP}${min}${NBSP}min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `před${NBSP}${h}${NBSP}h`;
  return `před${NBSP}${Math.floor(h / 24)}${NBSP}d`;
}

/** Bucket means for sparkline smoothing (gateway variant). */
export function smoothSeriesGw(values: number[], buckets = 72): number[] {
  if (values.length <= buckets) return values;
  const size = values.length / buckets;
  return Array.from({ length: buckets }, (_, b) => {
    const part = values.slice(Math.floor(b * size), Math.floor((b + 1) * size));
    return part.reduce((s, v) => s + v, 0) / part.length;
  });
}

/** Peak value from raw series, using the live `current` when it exceeds the history. */
export function seriesMaxGw(raw: number[], current?: number | null): number | null {
  const all = current != null ? [...raw, current] : raw;
  const valid = all.filter((v) => Number.isFinite(v));
  return valid.length ? Math.max(...valid) : null;
}
