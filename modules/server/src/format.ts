import { czCount, czPlural } from '@homebrain/ui';
import type {
  CloudIssue,
  CloudItem,
  Level,
  NasItem,
  NasVolume,
  ProxmoxGuest,
  Reason,
  ServerSnapshot,
} from './types.js';

export const NB = '\u00a0';
export type BarTone = 'ok' | 'warn' | 'crit' | 'neutral';

const num = (v: number, digits: number) =>
  v.toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Format binary capacity. `smallDigits` sets the decimals of GiB/TiB values below 10, so a
 * capacity line can carry enough precision to match its percentage („1,13 TiB z 1,80 TiB“).
 */
export function fmtBytes(b: number | null | undefined, smallDigits = 1): string {
  if (b == null || !Number.isFinite(b)) return '–';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let v = b;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const digits = i >= 3 && v < 10 ? smallDigits : i >= 3 && v < 100 ? 1 : 0;
  return `${num(v, digits)}${NB}${units[i]}`;
}

export function fmtRate(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return '–';
  const units = ['B/s', 'kB/s', 'MB/s', 'GB/s'];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${num(v, i >= 2 && v < 10 ? 1 : 0)}${NB}${units[i]}`;
}

export const fmtPct = (v: number | null | undefined) =>
  v == null ? '–' : `${num(Math.round(v), 0)}${NB}%`;
export const fmtTemp = (v: number | null | undefined) =>
  v == null ? '–' : `${num(Math.round(v), 0)}${NB}°C`;
export const fmtNum = (v: number | null | undefined, digits = 1) =>
  v == null ? '–' : num(v, digits);

export function uptimeLabel(since: string | null | undefined, now = Date.now()): string | null {
  if (!since) return null;
  const mins = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (!Number.isFinite(mins)) return null;
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  if (days > 0) return `běží ${days}${NB}${czPlural(days, 'den', 'dny', 'dní')} ${hours}${NB}h`;
  if (hours > 0) return `běží ${hours}${NB}h ${mins % 60}${NB}min`;
  return `běží ${mins}${NB}min`;
}

export const daysLabel = (days: number) =>
  `${num(days, 0)}${NB}${czPlural(days, 'den', 'dny', 'dní')}`;

/** Uptime in seconds → human-readable label (e.g. „14 dní", „14 dní 3 h", „5 h 12 min"). */
export function uptimeSecondsLabel(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0 && hours > 0)
    return `${days}${NB}${czPlural(days, 'den', 'dny', 'dní')} ${hours}${NB}h`;
  if (days > 0) return `${days}${NB}${czPlural(days, 'den', 'dny', 'dní')}`;
  if (hours > 0) return `${hours}${NB}h ${mins}${NB}min`;
  return `${mins}${NB}min`;
}

/** „dnes“, „včera“, „před 395 dny“ from whole days. */
export function daysAgoLabel(days: number): string {
  if (days <= 0) return 'dnes';
  if (days === 1) return 'včera';
  return `před ${num(days, 0)}${NB}dny`;
}

/** 17 s, 3 min 5 s, 1 h 4 min. */
export function durationLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}${NB}s`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return s % 60 ? `${mins}${NB}min ${s % 60}${NB}s` : `${mins}${NB}min`;
  return `${Math.floor(mins / 60)}${NB}h ${mins % 60}${NB}min`;
}

/** Bucket means: 288 five-minute points → `buckets` calm points (no seismograph look). */
export function smoothSeries(values: number[], buckets = 72): number[] {
  if (values.length <= buckets) return values;
  const size = values.length / buckets;
  return Array.from({ length: buckets }, (_, b) => {
    const part = values.slice(Math.floor(b * size), Math.floor((b + 1) * size));
    return part.reduce((s, v) => s + v, 0) / part.length;
  });
}

export const diskName = (mount: string) => (mount === '/' ? 'Systémový disk' : mount);

export function barTone(v: number | null | undefined, [warn, crit]: [number, number]): BarTone {
  if (v == null) return 'neutral';
  return v >= crit ? 'crit' : v >= warn ? 'warn' : 'ok';
}

export const levelTone = (l: Level): BarTone =>
  l === 'critical' ? 'crit' : l === 'warning' ? 'warn' : l === 'ok' ? 'ok' : 'neutral';

const TONE_RANK: Record<BarTone, number> = { neutral: 0, ok: 1, warn: 2, crit: 3 };
export const worseTone = (a: BarTone, b: BarTone): BarTone => (TONE_RANK[b] > TONE_RANK[a] ? b : a);

const VOLUME_HEALTHY = new Set(['normal', 'initialized']);
const VOLUME_FAILED = new Set(['crashed', 'failing']);

/**
 * Severity colour of a NAS volume for its bar and hero ring: a failed volume is critical, any
 * other non-normal DSM state (degraded, repairing…) at least a warning, otherwise the fill
 * decides. Colour only – the verdict and its reasons come from the backend rules.
 */
export function volumeTone(
  vol: Pick<NasVolume, 'status' | 'percent'>,
  limits: [number, number],
): BarTone {
  const fill = barTone(vol.percent, limits);
  if (!vol.status || VOLUME_HEALTHY.has(vol.status)) return fill;
  return VOLUME_FAILED.has(vol.status) ? 'crit' : worseTone(fill, 'warn');
}

/** Hero ring colour: a problem keeps its severity colour, a healthy value the accent. */
export const ringTone = (t: BarTone) => (t === 'neutral' ? 'muted' : t === 'ok' ? 'accent' : t);

/** Format the same supply warning in the printer card and in the server verdict. */
export function printerSupplyWarning(label: string, value: number | null, type?: string | null) {
  const supply = type === 'ink-cartridge' ? 'inkoust' : 'toner';
  return `Dochází ${supply}: ${label} (${fmtPct(value)})`;
}

const HOUR_MS = 3_600_000;
// Ages stay in hours up to the critical backup limit (72 h); beyond it whole days read better.
const DAYS_FROM_H = 72;

/** Age as an amount of time: „25 minut“, „41 hodin“, „4 dny“ (whole units, never rounded up). */
export function ageLabel(hours: number): string {
  if (hours < 1) {
    const mins = Math.max(0, Math.floor(hours * 60));
    return `${num(mins, 0)}${NB}${czPlural(mins, 'minuta', 'minuty', 'minut')}`;
  }
  if (hours < DAYS_FROM_H) {
    const whole = Math.floor(hours);
    return `${num(whole, 0)}${NB}${czPlural(whole, 'hodina', 'hodiny', 'hodin')}`;
  }
  return daysLabel(Math.floor(hours / 24));
}

/** The same age after „je stará“ / „už“ (accusative): „1 hodinu“, „41 hodin“, „4 dny“. */
function ageAccusative(hours: number): string {
  return ageLabel(hours).replace(/(minut|hodin)a$/, '$1u');
}

/** „před 25 minutami“, „před 7 hodinami“, „před 4 dny“; under a minute „právě teď“. */
export function agoLabel(hours: number): string {
  if (hours * 60 < 1) return 'právě teď';
  if (hours < 1) {
    const mins = Math.floor(hours * 60);
    return `před ${num(mins, 0)}${NB}${mins === 1 ? 'minutou' : 'minutami'}`;
  }
  if (hours < DAYS_FROM_H) {
    const whole = Math.floor(hours);
    return `před ${num(whole, 0)}${NB}${whole === 1 ? 'hodinou' : 'hodinami'}`;
  }
  const days = Math.floor(hours / 24);
  return `před ${num(days, 0)}${NB}dny`;
}

/** Hours between an ISO time and now; `null` for a missing or invalid time. */
export function hoursSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isFinite(at) ? Math.max(0, (now - at) / HOUR_MS) : null;
}

function zoned(timeZone: string | undefined, options: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat('cs-CZ', { ...options, timeZone });
  } catch {
    // An unknown zone name: the browser zone is better than no time at all.
    return new Intl.DateTimeFormat('cs-CZ', options);
  }
}

/** Calendar day number of an instant in the given zone (days since the epoch). */
function zonedDay(at: number, timeZone: string | undefined): number {
  const parts = zoned(timeZone, { year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(at)
    .reduce<Record<string, number>>(
      (all, part) => ({ ...all, [part.type]: Number(part.value) }),
      {},
    );
  return Date.UTC(parts['year']!, parts['month']! - 1, parts['day']!) / (24 * HOUR_MS);
}

/**
 * Day and time in the Home Assistant time zone: „dnes v 5:12“, „včera v 5:12“, „zítra v 5:00“,
 * otherwise „18. 12. v 5:12“ (with the year when it differs). `null` for an invalid time.
 */
export function dayTimeLabel(
  iso: string | null | undefined,
  timeZone?: string,
  now = Date.now(),
): string | null {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return null;
  const time = zoned(timeZone, { hour: 'numeric', minute: '2-digit' }).format(at);
  const diff = zonedDay(at, timeZone) - zonedDay(now, timeZone);
  const named: Record<number, string> = { [-1]: 'včera', 0: 'dnes', 1: 'zítra' };
  if (named[diff]) return `${named[diff]} v${NB}${time}`;
  const sameYear =
    zoned(timeZone, { year: 'numeric' }).format(at) ===
    zoned(timeZone, { year: 'numeric' }).format(now);
  const date = zoned(timeZone, {
    day: 'numeric',
    month: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(at);
  return `${date} v${NB}${time}`;
}

/** „3 z 14 kopií“ with a retention limit, „3 kopie“ without one. */
export function copiesLabel(copies: number, retention: number | null | undefined): string {
  if (retention == null)
    return `${num(copies, 0)}${NB}${czPlural(copies, 'kopie', 'kopie', 'kopií')}`;
  return `${num(copies, 0)}${NB}z${NB}${num(retention, 0)}${NB}kopií`;
}

/** DOM id of a cloud location section (the hero „Co s tím“ and the device tile focus it). */
export const cloudAnchor = (id: string) => `server-cloud-${id}`;

/** One finding of a cloud location as a Czech sentence with the measured fact. */
export function cloudIssueText(
  issue: Pick<CloudIssue, 'kind' | 'value'> | Pick<Reason, 'kind' | 'value'>,
  label: string,
): string {
  switch (issue.kind) {
    case 'cloud_backup_missing':
      return `Na ${label} není žádná záloha`;
    case 'cloud_backup_stale':
      return `Záloha na ${label} je stará ${ageAccusative(issue.value ?? 0)}`;
    case 'cloud_backup_failed':
      return `Poslední záloha se na ${label} nenahrála`;
    case 'cloud_agent_error':
      return `${label} neodpovídá, zálohy nelze ověřit`;
    case 'cloud_backup_unencrypted':
      return `Poslední záloha na ${label} není šifrovaná`;
    case 'cloud_storage':
      return `${label} je zaplněný na${NB}${fmtPct(issue.value)}`;
    case 'cloud_unreadable':
      return `Stav záloh na ${label} nelze zjistit už ${ageAccusative(issue.value ?? 0)}`;
    case 'cloud_not_target':
      return `Automatické zálohy se na ${label} neukládají`;
    default:
      return label;
  }
}

const CLOUD_STATUS: Record<CloudItem['status'], { label: string; tone: BarTone }> = {
  ok: { label: 'V pořádku', tone: 'ok' },
  info: { label: 'Bez záloh', tone: 'neutral' },
  warning: { label: 'Pozor', tone: 'warn' },
  critical: { label: 'Kritické', tone: 'crit' },
  unknown: { label: 'Neznámý stav', tone: 'neutral' },
  loading: { label: 'Načítám', tone: 'neutral' },
};

/** Status pill of a cloud location: text and tone, never colour alone. */
export const cloudStatus = (status: CloudItem['status']) =>
  CLOUD_STATUS[status] ?? CLOUD_STATUS.unknown;

/**
 * Status lines of a cloud location, worst first; always at least one, also when healthy.
 * Wording only – which findings exist is decided by the backend rules.
 */
export function cloudStatusLines(
  item: CloudItem,
): Array<{ text: string; tone: BarTone; kind: CloudIssue['kind'] | 'state' }> {
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  const lines = [...item.issues]
    .sort((a, b) => rank[a.level] - rank[b.level])
    .map((issue) => ({
      text: cloudIssueText(issue, item.label),
      tone: issue.level === 'info' ? ('neutral' as const) : levelTone(issue.level),
      kind: issue.kind,
    }));
  const state = item.backups.state;
  if (state === 'loading')
    return [{ text: 'Načítám stav záloh', tone: 'neutral', kind: 'state' }, ...lines];
  if (state === 'unknown' && !lines.some((line) => line.kind === 'cloud_unreadable'))
    return [{ text: 'Stav záloh nelze zjistit', tone: 'neutral', kind: 'state' }, ...lines];
  if (lines.length === 0) return [{ text: 'Zálohy jsou v pořádku', tone: 'ok', kind: 'state' }];
  // Storage is the only finding: say that the backups themselves are fine.
  if (
    state === 'ok' &&
    item.backups.target !== false &&
    lines.every((l) => l.kind === 'cloud_storage')
  )
    return [...lines, { text: 'Zálohy jsou v pořádku', tone: 'ok', kind: 'state' }];
  return lines;
}

/** Folder link for „Otevřít na Disku“: only https on drive.google.com, else no link. */
export function safeDriveUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.host === 'drive.google.com' ? parsed.href : null;
  } catch {
    return null;
  }
}

const isCloudKind = (kind: Reason['kind']): kind is CloudIssue['kind'] & Reason['kind'] =>
  kind.startsWith('cloud_');

/** Reasons that belong to another device section than the host (NAS, printer, cloud). */
export const isHostReason = (r: Pick<Reason, 'kind'>) =>
  !NAS_KINDS.has(r.kind) && r.kind !== 'printer_supply' && !isCloudKind(r.kind);

/** A further reason inside the hero's comma list: cloud sentences lose their capital letter. */
function moreText(r: Reason, cores: number | null): string {
  const text = reasonText(r, cores);
  return isCloudKind(r.kind) && !text.startsWith(r.label)
    ? text.charAt(0).toLocaleLowerCase('cs-CZ') + text.slice(1)
    : text;
}

function reasonText(r: ServerSnapshot['verdict']['reasons'][number], cores: number | null): string {
  if (isCloudKind(r.kind)) return cloudIssueText(r, r.label);
  if (r.kind === 'load')
    return `zátěž ${fmtNum(r.value, 1)}${cores ? ` na ${coresLabel(cores)}` : ''}`;
  if (r.kind === 'memory') return `paměť ${fmtPct(r.value)}`;
  if (r.kind === 'disk')
    return `${r.label === '/' ? 'systémový disk' : `disk ${r.label}`} ${fmtPct(r.value)}`;
  if (r.kind === 'storage') return `úložiště ${r.label} ${fmtPct(r.value)}`;
  if (r.kind === 'node') return `uzel ${r.label} je odpojen`;
  if (r.kind === 'backup') return 'záloha selhala';
  if (r.kind === 'backup_age') return `poslední záloha je stará ${daysLabel(r.value ?? 0)}`;
  if (r.kind === 'printer_supply') return printerSupplyWarning(r.label, r.value, r.supply_type);
  if (r.kind === 'nas') return r.label;
  if (r.kind === 'nas_volume')
    return r.value != null ? `${r.label} je zaplněn na\u00a0${fmtPct(r.value)}` : r.label;
  if (r.kind === 'nas_drive') return r.label;
  if (r.kind === 'nas_security') return 'NAS: bezpečnostní sken hlásí problém';
  if (r.kind === 'nas_temp') return `${r.label}: teplota ${fmtTemp(r.value)}`;
  if (r.kind === 'nas_drive_temp') return `${r.label} má ${fmtTemp(r.value)}`;
  return `teplota ${r.label} ${fmtTemp(r.value)}`;
}

export interface HeroModel {
  tone: BarTone;
  badge: string;
  headline: string;
  more: string[];
  /** Explanation immediately following a NAS headline. */
  detail?: string;
  /** Override for the hero subtitle when the top reason is not from the Proxmox host. */
  source?: string;
  /** Uptime of the NAS described by the verdict. */
  nasUptime?: string | null;
  /** NAS the verdict is about, when it can be matched; the hero gauges then show this NAS. */
  nas?: NasItem;
  /** Anchor id of the card that shows the evidence for the top reason. */
  target?: string;
}

/** Card anchors the hero „Co s tím“ button scrolls to. */
export const SERVER_ANCHORS = {
  /** New by-device layout: host section (Proxmox + Glances metrics). */
  host: 'server-host',
  disk: 'server-disks',
  node: 'server-proxmox-node',
  storage: 'server-proxmox-storages',
  backup: 'server-proxmox-backup',
  consumers: 'server-host-consumers',
  nas: 'server-nas-section',
  /** Guests section (ProxmoxGuests or Glances VMs). */
  guests: 'server-guests',
} as const;

const reasonTarget: Partial<Record<ServerSnapshot['verdict']['reasons'][number]['kind'], string>> =
  {
    disk: SERVER_ANCHORS.disk,
    node: SERVER_ANCHORS.node,
    storage: SERVER_ANCHORS.storage,
    backup: SERVER_ANCHORS.backup,
    backup_age: SERVER_ANCHORS.backup,
    load: SERVER_ANCHORS.consumers,
    nas: SERVER_ANCHORS.nas,
    nas_volume: SERVER_ANCHORS.nas,
    nas_drive: SERVER_ANCHORS.nas,
    nas_security: SERVER_ANCHORS.nas,
    nas_temp: SERVER_ANCHORS.nas,
    nas_drive_temp: SERVER_ANCHORS.nas,
  };

/** DOM id of a guest row (the hero „Co s tím“ focuses it). */
export const guestAnchor = (g: Pick<ProxmoxGuest, 'kind' | 'vmid'>) =>
  `server-guest-${g.kind}-${g.vmid}`;

export interface GuestIssue {
  text: string;
  level: 'warning' | 'critical';
  target: string;
}

const isProblem = (l: Level | undefined): l is 'warning' | 'critical' =>
  l === 'warning' || l === 'critical';

/** Warnings of running guests (full RAM / disk, busy CPU), critical first. */
export function guestIssues(snap: ServerSnapshot): GuestIssue[] {
  if (snap.proxmox?.status !== 'ok') return [];
  const out: GuestIssue[] = [];
  for (const g of snap.proxmox.guests) {
    if (g.status !== 'running') continue;
    const target = guestAnchor(g);
    if (isProblem(g.mem_level))
      out.push({
        text: `${g.name} má plnou paměť (${fmtPct(g.mem_percent)})`,
        level: g.mem_level,
        target,
      });
    if (isProblem(g.disk_level))
      out.push({
        text: `${g.name} má plný disk (${fmtPct(g.disk_percent)})`,
        level: g.disk_level,
        target,
      });
    if (isProblem(g.cpu_level))
      out.push({
        text: `${g.name} vytěžuje procesor (${fmtPct(g.cpu_percent)})`,
        level: g.cpu_level,
        target,
      });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'critical' ? -1 : 1));
}

const NAS_KINDS = new Set<Reason['kind']>([
  'nas',
  'nas_volume',
  'nas_drive',
  'nas_security',
  'nas_temp',
  'nas_drive_temp',
]);

/** Present the highest-priority verdict and link to its supporting card. */
export function heroModel(snap: ServerSnapshot): HeroModel {
  // Glances down but the same host reports through Proxmox: still a live verdict.
  const proxmoxLive = snap.proxmox?.status === 'ok';
  if (snap.state !== 'ok' && !proxmoxLive && snap.verdict.reasons.length === 0)
    return {
      tone: 'neutral',
      badge: 'Bez dat',
      headline: snap.state === 'down' ? 'Server nedostupný' : 'Glances nenalezeno',
      more: [],
    };
  const [top, ...rest] = snap.verdict.reasons;
  const guests = guestIssues(snap);
  if (!top) {
    const [first, ...others] = guests;
    if (!first) return { tone: 'ok', badge: 'Živě', headline: 'V pořádku', more: [] };
    // Host is fine, a guest is not: count + the worst guest, never „V pořádku“.
    return {
      tone: first.level === 'critical' ? 'crit' : 'warn',
      badge: 'Živě',
      headline: `${czCount(guests.length, 'upozornění', 'upozornění', 'upozornění')} · ${first.text}`,
      more: others.map((g) => g.text),
      target: first.target,
    };
  }
  const crit = top.level === 'critical';
  const cores = hostCores(snap);

  // NAS top reason: adjusted headline and source subtitle (N1, N2, N3).
  if (NAS_KINDS.has(top.kind)) {
    const items = snap.nas?.items ?? [];
    const nasItem =
      items.find(({ name, model }) =>
        [name, model].some(
          (id) =>
            id &&
            (top.label === id ||
              top.label.startsWith(`${id} `) ||
              ` ${top.label} `.includes(` na ${id} `) ||
              top.label.endsWith(` na NAS ${id}`)),
        ),
      ) ?? (items.length === 1 ? items[0] : undefined);
    const nasId = nasItem?.model ?? nasItem?.name;
    const source = nasId ? `${nasId.replace(/-/g, '‑')} · NAS${NB}Synology` : undefined;

    const reasonIs = (reason: Reason, label: string, suffix = '') =>
      [nasItem?.name, nasItem?.model].some(
        (id) => id && reason.label === `${label} na ${id}${suffix}`,
      );
    const degraded = nasItem?.volumes.find(
      (vol) =>
        vol.status === 'degraded' &&
        [top, ...rest].some(
          (r) => r.kind === 'nas_volume' && reasonIs(r, vol.label, ' je degradovaný'),
        ),
    );
    const failed = [top, ...rest].find(
      (r) =>
        r.kind === 'nas_drive' &&
        nasItem?.drives.some(
          (drv) => drv.status === 'crashed' && reasonIs(r, drv.label, ' selhal'),
        ),
    );
    const degradedReason =
      degraded &&
      [top, ...rest].find(
        (r) => r.kind === 'nas_volume' && reasonIs(r, degraded.label, ' je degradovaný'),
      );
    // The recorder can report the degraded volume before the failed disk.
    const paired = crit && degraded && failed && (top === failed || top === degradedReason);
    const primary = paired ? failed : top;
    const forecast = nasItem?.volumes.find(
      (vol) => top.kind === 'nas_volume' && top.value != null && reasonIs(top, vol.label),
    )?.forecast;
    const detail = paired
      ? `${degraded.label} běží bez redundance – vyměňte disk.`
      : !crit && forecast?.days_to_full != null
        ? `Při současném tempu bude plný za ~${Math.round(forecast.days_to_full)}${NB}dní.`
        : undefined;
    // Keep hyphenated NAS identifiers intact when the headline wraps.
    const headline = reasonText(primary, cores).replace(/(\S)-(?!\s)/g, '$1\u2011');
    const more = [
      ...[top, ...rest]
        .filter((r) => r !== primary && (!paired || r !== degradedReason))
        .map((r) => reasonText(r, cores)),
      ...guests.map((g) => g.text),
    ];

    return {
      tone: crit ? 'crit' : 'warn',
      badge: 'Živě',
      headline,
      detail,
      more,
      source,
      nasUptime: uptimeSecondsLabel(nasItem?.uptime_s),
      nas: nasItem,
      target: top.target ?? reasonTarget[top.kind],
    };
  }

  const headline = reasonText(top, cores);
  return {
    tone: crit ? 'crit' : 'warn',
    badge: 'Živě',
    headline: headline.charAt(0).toLocaleUpperCase('cs-CZ') + headline.slice(1),
    more: [...rest.map((r) => moreText(r, cores)), ...guests.map((g) => g.text)],
    // The load evidence („Kdo vytěžuje hostitele“) exists only with Proxmox guests.
    target:
      top.kind === 'load' && !proxmoxLive ? undefined : (top.target ?? reasonTarget[top.kind]),
  };
}

export interface VmRow {
  vmid: number;
  name: string;
  cpu: string;
  cpuShare: number;
  memLabel: string;
  memShare: number;
}

/** VMs by RAM; bar shares relative to the host RAM (CPU % of one core → of all cores). */
export function vmRows(snap: ServerSnapshot): VmRow[] {
  const items = [...(snap.vms?.items ?? [])].sort((a, b) => b.mem_bytes - a.mem_bytes);
  const total = snap.memory?.total_bytes ?? 0;
  const cores = snap.cpu?.cores ?? 1;
  return items.map((vm) => {
    // Glances reports per-process CPU as % of ONE core; label and bar both use share of the whole host.
    const cpuShare = Math.min(1, vm.cpu_percent / 100 / cores);
    return {
      vmid: vm.vmid,
      name: vm.name,
      cpu: fmtPct(cpuShare * 100),
      cpuShare,
      memLabel: fmtBytes(vm.mem_bytes),
      memShare: total ? Math.min(1, vm.mem_bytes / total) : 0,
    };
  });
}

/** Running guests first, busiest CPU on top; stopped (and unknown) ones by ID at the end. */
export function sortGuests<
  T extends Pick<ProxmoxGuest, 'vmid' | 'status'> & { cpu_percent?: number | null },
>(guests: T[]): T[] {
  const rank = (g: T) => (g.status === 'running' ? 0 : 1);
  const cpu = (g: T) => (g.status === 'running' ? (g.cpu_percent ?? 0) : 0);
  return [...guests].sort((a, b) => rank(a) - rank(b) || cpu(b) - cpu(a) || a.vmid - b.vmid);
}

/** Host cores: Glances API, else the Proxmox node's CPU count. */
export const hostCores = (snap: ServerSnapshot): number | null =>
  snap.cpu?.cores ?? snap.proxmox?.node?.cpus ?? null;

/**
 * Share of the whole host a guest uses: PVE reports CPU % of the guest's own vCPUs, so
 * 50 % of 2 vCPU on a 4-core host = 25 % of the host.
 */
export function hostShare(
  guest: Pick<ProxmoxGuest, 'cpu_percent' | 'cpus'>,
  cores: number | null,
): number | null {
  if (guest.cpu_percent == null || !cores) return null;
  return Math.min(100, (guest.cpu_percent * (guest.cpus ?? 1)) / cores);
}

export interface HostConsumer {
  vmid: number;
  name: string;
  share: number;
}

/** Running guests by their share of the host CPU (only those using at least 1 %). */
export function hostConsumers(snap: ServerSnapshot, limit = 4): HostConsumer[] {
  const cores = hostCores(snap);
  return (snap.proxmox?.guests ?? [])
    .filter((g) => g.status === 'running')
    .map((g) => ({ vmid: g.vmid, name: g.name, share: hostShare(g, cores) }))
    .filter((g): g is HostConsumer => g.share != null && g.share >= 1)
    .sort((a, b) => b.share - a.share || a.vmid - b.vmid)
    .slice(0, limit);
}

export const coresLabel = (cores: number) => czCount(cores, 'jádro', 'jádra', 'jader');
/** Locative: „na 1 jádru“, „na 4 jádrech“. */
export const onCoresLabel = (cores: number) =>
  `na ${num(cores, 0)}${NB}${cores === 1 ? 'jádru' : 'jádrech'}`;

/** „4,7 na 4 jádra“ + warning when the 15-minute average exceeds the cores. */
export function loadModel(snap: ServerSnapshot): {
  value: string;
  avg: string | null;
  tone: BarTone;
} | null {
  const load15 = snap.cpu?.load_avg?.[2] ?? snap.cpu?.load;
  if (load15 == null) return null;
  const cores = hostCores(snap);
  const avg = snap.cpu?.load_avg ? snap.cpu.load_avg.map((v) => fmtNum(v, 2)).join(' / ') : null;
  return {
    value: `${fmtNum(load15, 1)}${cores ? ` na ${coresLabel(cores)}` : ''}`,
    avg,
    tone: cores ? (load15 > cores ? 'warn' : 'ok') : 'neutral',
  };
}

/** Short uptime for guest rows: „běží 36 dní“, „běží 5 h“, „běží 12 min“. */
export function uptimeShort(since: string | null | undefined, now = Date.now()): string | null {
  if (!since) return null;
  const mins = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (!Number.isFinite(mins)) return null;
  const days = Math.floor(mins / 1440);
  if (days > 0) return `běží ${daysLabel(days)}`;
  if (mins >= 60) return `běží ${Math.floor(mins / 60)}${NB}h`;
  return `běží ${mins}${NB}min`;
}

const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * Top of a rate chart (network): the next nice step at least `headroom` × the peak, so no
 * line touches the top gridline (peak 1,9 MB/s → 2,5 MB/s). Percent charts keep 0–100 %.
 */
export function chartScaleMax(peak: number, headroom = 1.2): number {
  const target = Math.max(1, peak * headroom);
  const power = 10 ** Math.floor(Math.log10(target));
  return (NICE_STEPS.find((step) => step * power >= target) ?? 10) * power;
}

/** 24 h peak from raw samples (not bucket means), never below the live value. */
export function seriesMax(values: number[], current?: number | null): number | null {
  const all = current != null && Number.isFinite(current) ? [...values, current] : values;
  return all.length ? Math.max(...all) : null;
}
