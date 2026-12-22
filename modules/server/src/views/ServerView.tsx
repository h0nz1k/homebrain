/**
 * ServerView — Server page regrouped by device (Refs #208).
 *
 * Layout: Hero (verdict, no rings) → Zařízení card (device tiles) → Host section
 * → Guests section → NAS section(s) → cloud location(s) → printer(s).
 *
 * Does NOT modify packages/ui device-icon or tokens; consumes DeviceIcon/nasBays
 * as-is from @homebrain/ui.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import {
  Button,
  Card,
  DeviceIcon,
  EmptyState,
  ErrorState,
  Icon,
  nasBays,
  Pill,
  Skeleton,
  czCount,
  type DeviceIconState,
  type DeviceKind,
} from '@homebrain/ui';
import { getServerApi, type ServerApi } from '../api.js';
import {
  barTone,
  cloudAnchor,
  cloudStatus,
  dayTimeLabel,
  daysAgoLabel,
  daysLabel,
  diskName,
  durationLabel,
  fmtBytes,
  fmtNum,
  fmtPct,
  fmtRate,
  fmtTemp,
  guestIssues,
  heroModel,
  hostConsumers,
  hostCores,
  isHostReason,
  levelTone,
  loadModel,
  NB,
  SERVER_ANCHORS,
  uptimeLabel,
  uptimeSecondsLabel,
  vmRows,
  volumeTone,
  type BarTone,
  type HostConsumer,
} from '../format.js';
import type {
  CloudItem,
  Level,
  NasItem,
  ProxmoxSnapshot,
  ServerHistory,
  ServerSnapshot,
} from '../types.js';
import { Bar, revealCard, Trend, worst } from './parts.js';
import { PrinterCard, printerStatus } from './PrinterCard.js';
import { NasCard } from './NasCard.js';
import { CloudIcon, CloudSection } from './CloudCard.js';
import { ProxmoxGuests } from './ProxmoxGuests.js';
import { ProxmoxStorages } from './ProxmoxHost.js';
import { serverStyles } from './serverStyles.js';

const POLL_MS = 10_000;
const HISTORY_MS = 5 * 60_000;
const DEFAULT_LIMITS: [number, number] = [85, 95];

function useServer(api: ServerApi | null) {
  const [snap, setSnap] = useState<ServerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ServerHistory | null>(null);
  const load = useCallback(() => {
    if (!api) return;
    api.get().then(
      (s) => {
        setSnap(s);
        setError(null);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : 'Server neodpověděl.'),
    );
  }, [api]);
  const loadHistory = useCallback(() => {
    if (!api) return;
    api.history(24).then(setHistory, () => setHistory({ hours: 24, series: {} }));
  }, [api]);
  useEffect(() => {
    load();
    loadHistory();
    const tick = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) load();
    }, POLL_MS);
    const slow = setInterval(loadHistory, HISTORY_MS);
    return () => {
      clearInterval(tick);
      clearInterval(slow);
    };
  }, [load, loadHistory]);
  return { snap, error, history, reload: load };
}

const cardTone = (t: BarTone) =>
  t === 'crit' ? 'critical' : t === 'warn' ? 'warning' : t === 'ok' ? 'calm' : 'notice';

/** Tile for metric cards (CPU / RAM / Temp / Net). */
function Tile({
  id,
  label,
  tone,
  value,
  sub,
  meter,
  children,
}: {
  id: string;
  label: string;
  tone: BarTone;
  value: ReactNode;
  sub: ReactNode;
  meter?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card className="srv-tile" data-testid={`server-tile-${id}`} data-tone={tone}>
      <div className="srv-tile-head">
        <h3>{label}</h3>
        <strong className="srv-value">{value}</strong>
        <p className="srv-sub">{sub}</p>
        {meter}
      </div>
      {children}
    </Card>
  );
}

const nodeStates: Record<string, { label: string; tone: 'ok' | 'crit' }> = {
  online: { label: 'Připojen', tone: 'ok' },
  offline: { label: 'Odpojen', tone: 'crit' },
};

/** Map BarTone to Czech pill text. */
function toneLabel(t: BarTone): string {
  if (t === 'crit') return 'Kritické';
  if (t === 'warn') return 'Pozor';
  if (t === 'ok') return 'V pořádku';
  return 'Neznámý';
}

/** Derive tile status for the host device: based on non-NAS verdict reasons + node offline. */
function hostTone(snap: ServerSnapshot): BarTone {
  const proxmox = snap.proxmox?.status === 'ok' ? snap.proxmox : undefined;
  if (proxmox?.node?.status === 'offline') return 'crit';
  const reasons = snap.verdict.reasons.filter(isHostReason);
  if (reasons.some((r) => r.level === 'critical')) return 'crit';
  if (reasons.some((r) => r.level === 'warning')) return 'warn';
  return 'ok';
}

/** Derive tile status for the guests section: based on guestIssues. */
function guestsTone(snap: ServerSnapshot): BarTone {
  const issues = guestIssues(snap);
  if (!issues.length) return 'ok';
  return issues[0]!.level === 'critical' ? 'crit' : 'warn';
}

/** Map NAS item status to BarTone. */
function nasTone(status: NasItem['status']): BarTone {
  if (status === 'crit') return 'crit';
  if (status === 'warn') return 'warn';
  if (status === 'ok') return 'ok';
  return 'neutral';
}

/** Cloud locations to show; none when the integration is missing (`status: off`). */
const cloudItems = (snap: ServerSnapshot): CloudItem[] =>
  snap.cloud && snap.cloud.status !== 'off' ? snap.cloud.items : [];

/** Count total devices and devices needing attention for the hero subline. */
function deviceCounts(snap: ServerSnapshot): { total: number; warn: number } {
  const proxmox = snap.proxmox?.status === 'ok' ? snap.proxmox : undefined;
  const nasItems = snap.nas?.status !== 'off' ? (snap.nas?.items ?? []) : [];
  const hasGlancesVms = (snap.vms?.items ?? []).length > 0;
  const hasGuests = (proxmox?.guests.length ?? 0) > 0 || hasGlancesVms;

  const hasHost = snap.state === 'ok' || !!proxmox;
  const printers = snap.printers ?? [];
  const clouds = cloudItems(snap);
  const total =
    Number(hasHost) +
    Number(hasGuests && hasHost) +
    nasItems.length +
    clouds.length +
    printers.length;
  const ht = hostTone(snap);
  const gt = hasGuests ? guestsTone(snap) : 'ok';
  const nasWarn = nasItems.filter((i) => i.status === 'warn' || i.status === 'crit').length;
  const warn =
    Number(hasHost && (ht === 'warn' || ht === 'crit')) +
    Number(hasHost && (gt === 'warn' || gt === 'crit')) +
    nasWarn +
    clouds.filter((item) => item.status === 'warning' || item.status === 'critical').length +
    printers.filter((item) => item.low || item.state === 'stopped').length;
  return { total, warn };
}

/** Hero without rings — verdict, badge, subline with device count, „Co s tím". */
function Hero({ snap }: { snap: ServerSnapshot }) {
  const hero = heroModel(snap);
  const proxmox = snap.proxmox?.status === 'ok' ? snap.proxmox : undefined;
  const node = proxmox?.node ?? null;
  const online = node?.status === 'online';

  const nodeState = node?.status
    ? (nodeStates[node.status] ?? { label: 'Jiný stav', tone: 'neutral' as const })
    : null;

  const { total, warn } = deviceCounts(snap);
  const subline =
    total >= 2
      ? warn === 0
        ? `${total}${NB}zařízení · Všechna zařízení v pořádku`
        : `${total}${NB}zařízení · ${czCount(warn, 'potřebuje pozornost', 'potřebují pozornost', 'potřebují pozornost')}`
      : null;

  return (
    <Card
      className="hb-hero srv-hero"
      tone={cardTone(hero.tone)}
      data-testid="server-hero"
      data-server-state={hero.tone}
      id={node ? SERVER_ANCHORS.node : undefined}
      tabIndex={node ? -1 : undefined}
    >
      <div className="srv-hero-copy">
        <div className="srv-hero-pills">
          <Pill tone={hero.badge === 'Živě' ? 'ok' : 'neutral'} dot>
            {hero.badge}
            {online && nodeState && (
              <span data-testid="server-node-state" data-merged="">
                {' · '}
                {nodeState.label}
              </span>
            )}
          </Pill>
          {(hero.tone === 'warn' || hero.tone === 'crit') && (
            <Pill tone={hero.tone} dot data-testid="server-hero-severity">
              {hero.tone === 'crit' ? 'Kritické' : 'Pozor'}
            </Pill>
          )}
        </div>
        <h2 data-testid="server-headline">{hero.headline}</h2>
        {hero.detail && (
          <p className="srv-more" data-testid="server-hero-detail">
            {hero.detail}
          </p>
        )}
        {subline && (
          <p className="srv-hero-subline srv-meta" data-testid="server-hero-devices">
            {subline}
          </p>
        )}
        {hero.more.length > 0 && <p className="srv-more">{hero.more.join(', ')}</p>}
        {hero.target && (
          <Button
            variant="primary"
            className="srv-hero-fix"
            data-tone={hero.tone}
            data-testid="server-hero-fix"
            onClick={() => revealCard(hero.target!)}
          >
            Co s tím
          </Button>
        )}
        {snap.state === 'down' && (
          <p data-testid="server-glances-down">
            {node
              ? 'Glances teď neposílá data, CPU, RAM a disk ukazuje z Proxmoxu. Teploty a síť hostitele se vrátí samy.'
              : 'Glances teď neposílá data. Panel zkouší znovu každých 10\u00a0s, nic dalšího není potřeba.'}
          </p>
        )}
      </div>
    </Card>
  );
}

// ─── Device tile (button in Zařízení card) ───────────────────────────────────

type TileValue = { text: string; tone?: 'warn' | 'crit' };

interface DeviceTileProps {
  kind: DeviceKind;
  /** Own drawing instead of the DeviceIcon of `kind` (cloud location). */
  icon?: ReactNode;
  iconState?: DeviceIconState;
  statusLabel?: string;
  bays?: 1 | 2 | 4;
  name: string;
  role: string;
  tone: BarTone;
  values: TileValue[];
  targetId: string;
  testId?: string;
}

function DeviceTile({
  kind,
  icon,
  iconState,
  statusLabel,
  bays,
  name,
  role,
  tone,
  values,
  targetId,
  testId,
}: DeviceTileProps) {
  const statusText = statusLabel ?? toneLabel(tone);
  return (
    <button
      type="button"
      className="srv-device-tile"
      data-tone={tone === 'ok' ? undefined : tone}
      data-testid={testId}
      aria-label={`${name}, ${statusText}`}
      onClick={() => revealCard(targetId)}
    >
      <span className="srv-dt-icon">
        {icon ?? <DeviceIcon kind={kind} bays={bays} size={48} state={iconState} />}
      </span>
      <span className="srv-dt-body">
        <span className="srv-dt-name">{name}</span>
        <span className="srv-dt-role">{role}</span>
      </span>
      <span className="srv-dt-status">
        <Pill tone={tone === 'neutral' ? 'neutral' : tone} size="sm" dot>
          {statusText}
        </Pill>
      </span>
      <span className="srv-dt-chevron" aria-hidden="true">
        <Icon name="chevron" size={16} />
      </span>
      {values.length > 0 && (
        <span className="srv-dt-values">
          {values.map((v, i) => (
            <span key={i} data-tone={v.tone}>
              {v.text}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** Link the Server overview to the visible device sections. */
function DevicesCard({ snap }: { snap: ServerSnapshot }) {
  const proxmox = snap.proxmox?.status === 'ok' ? snap.proxmox : undefined;
  const node = proxmox?.node ?? null;
  const nasItems = snap.nas?.status !== 'off' ? (snap.nas?.items ?? []) : [];
  const hasGlancesVms = (snap.vms?.items ?? []).length > 0;
  const hasProxmoxGuests = (proxmox?.guests.length ?? 0) > 0;
  const hasGuests = hasProxmoxGuests || hasGlancesVms;
  const hasHost = snap.state === 'ok' || !!proxmox;
  const limits = snap.thresholds ?? { memory: DEFAULT_LIMITS, disk: DEFAULT_LIMITS };

  // Helper: sort values so warning/crit come first
  const prioritize = (vals: TileValue[]): TileValue[] =>
    [...vals].sort((a, b) => TONE_RANK[b.tone ?? 'neutral'] - TONE_RANK[a.tone ?? 'neutral']);

  // Host tile values: CPU %, RAM %, max temp — warning metrics first
  const hostValues: TileValue[] = [];
  const cpuPct = snap.cpu?.percent ?? node?.cpu_percent ?? null;
  if (cpuPct != null) hostValues.push({ text: `CPU${NB}${fmtPct(cpuPct)}` });
  const memPct = snap.memory?.percent ?? node?.mem_percent ?? null;
  if (memPct != null) {
    const mt = barTone(memPct, limits.memory);
    hostValues.push({
      text: `RAM${NB}${fmtPct(memPct)}`,
      tone: mt === 'warn' || mt === 'crit' ? mt : undefined,
    });
  }
  const tempVal = snap.temperatures?.cpu_max ?? snap.temperatures?.composite;
  if (tempVal != null) {
    const sensors = snap.temperatures?.sensors ?? [];
    const tt = levelTone(worst(sensors.map((t) => t.level)));
    hostValues.push({
      text: `Teplota${NB}${fmtTemp(tempVal)}`,
      tone: tt === 'warn' || tt === 'crit' ? tt : undefined,
    });
  }

  // Guest tile values — warning issue first if any, then running count + RAM sum
  const guestValues: TileValue[] = [];
  if (hasProxmoxGuests) {
    const guests = proxmox!.guests;
    const runningGuests = guests.filter((g) => g.status === 'running');
    const running = runningGuests.length;
    const issues = guestIssues(snap);
    if (issues[0]) {
      const shortText =
        issues[0].text.length > 40 ? issues[0].text.slice(0, 37) + '…' : issues[0].text;
      guestValues.push({ text: shortText, tone: issues[0].level === 'critical' ? 'crit' : 'warn' });
    }
    guestValues.push({ text: `${running}${NB}z${NB}${guests.length}${NB}běží` });
    const ramSum = runningGuests.reduce((s, g) => s + (g.mem_bytes ?? 0), 0);
    if (ramSum > 0) guestValues.push({ text: `RAM${NB}${fmtBytes(ramSum)}` });
  } else if (hasGlancesVms) {
    const rows = vmRows(snap);
    const running = rows.length;
    guestValues.push({ text: `${running}${NB}VM` });
  }

  const hostName = node?.name ?? snap.host?.title ?? 'Server';
  const ht = hostTone(snap);
  const gt = guestsTone(snap);

  return (
    <Card className="srv-devices-card" data-testid="server-devices-card">
      <h3 className="srv-devices-heading">Zařízení</h3>
      <div className="srv-device-tiles">
        {/* Host tile */}
        {hasHost && (
          <DeviceTile
            kind="minipc"
            name={hostName}
            role={proxmox ? 'Proxmox VE' : 'Server'}
            tone={ht}
            values={prioritize(hostValues).slice(0, 3)}
            targetId={SERVER_ANCHORS.host}
            testId="server-device-tile-host"
          />
        )}
        {/* Guests tile */}
        {hasHost && hasGuests && (
          <DeviceTile
            kind="vm"
            name="Virtuální stroje"
            role={proxmox ? `běží na${NB}${hostName}` : 'Glances'}
            tone={gt}
            values={guestValues.slice(0, 3)}
            targetId={SERVER_ANCHORS.guests}
            testId="server-device-tile-guests"
          />
        )}
        {/* NAS tiles */}
        {nasItems.map((item, idx) => {
          const nt = nasTone(item.status);
          const nasVals: TileValue[] = [];
          const worstVol = item.volumes
            .map((vol) => ({ percent: vol.percent, tone: volumeTone(vol, limits.disk) }))
            .reduce<{ percent: number | null; tone: BarTone } | null>(
              (top, vol) =>
                !top ||
                TONE_RANK[vol.tone] > TONE_RANK[top.tone] ||
                (vol.tone === top.tone && (vol.percent ?? -1) > (top.percent ?? -1))
                  ? vol
                  : top,
              null,
            );
          if (worstVol?.percent != null) {
            const vt = worstVol.tone;
            nasVals.push({
              text: `Svazek${NB}${fmtPct(worstVol.percent)}`,
              tone: vt === 'warn' || vt === 'crit' ? vt : undefined,
            });
          }
          if (item.temperature_c != null)
            nasVals.push({ text: `Teplota${NB}${fmtTemp(item.temperature_c)}` });
          const okDrives = item.drives.filter(
            (d) => !d.status || d.status === 'normal' || d.status === 'initialized',
          ).length;
          if (item.drives.length > 0)
            nasVals.push({ text: `Disky${NB}${okDrives}/${item.drives.length}${NB}v${NB}pořádku` });
          const driveCount = item.drive_count ?? item.drives.length;
          const driveRole = `NAS${NB}· ${czCount(driveCount, 'disk', 'disky', 'disků')}`;
          return (
            <DeviceTile
              key={item.serial ?? idx}
              kind="nas"
              bays={nasBays(item.drive_count)}
              name={item.model ?? item.name}
              role={driveRole}
              tone={nt}
              values={prioritize(nasVals).slice(0, 3)}
              targetId={idx === 0 ? SERVER_ANCHORS.nas : `server-nas-${item.serial ?? idx}`}
              testId={`server-device-tile-nas-${idx}`}
            />
          );
        })}
        {/* Cloud tiles – after NAS, before the printer, like the sections below */}
        {cloudItems(snap).map((item) => {
          const status = cloudStatus(item.status);
          const { storage, backups } = item;
          const storageTone = barTone(storage.percent, limits.disk);
          const [ageWarn, ageCrit] = backups.limits_hours;
          const age = backups.last?.age_hours;
          const cloudVals: TileValue[] = [];
          if (storage.percent != null)
            cloudVals.push({
              text: `Zaplněno${NB}${fmtPct(storage.percent)}`,
              tone: storageTone === 'warn' || storageTone === 'crit' ? storageTone : undefined,
            });
          else if (storage.used_bytes != null)
            cloudVals.push({ text: `Využito${NB}${fmtBytes(storage.used_bytes)}` });
          if (backups.state === 'ok' && backups.target !== false) {
            const when = backups.last
              ? dayTimeLabel(backups.last.date, snap.cloud?.time_zone)
              : null;
            cloudVals.push(
              when && age != null
                ? {
                    text: `Záloha ${when}`,
                    tone: age > ageCrit ? 'crit' : age > ageWarn ? 'warn' : undefined,
                  }
                : { text: 'Žádná záloha', tone: 'crit' },
            );
          }
          return (
            <DeviceTile
              key={item.id}
              kind="generic"
              icon={<CloudIcon size={48} />}
              name={item.label}
              role="Cloudové zálohy"
              tone={status.tone}
              statusLabel={status.label}
              values={prioritize(cloudVals).slice(0, 3)}
              targetId={cloudAnchor(item.id)}
              testId="server-device-tile-cloud"
            />
          );
        })}
        {snap.printers?.map((item) => {
          const status = printerStatus(item.state);
          const lowest = item.toners.reduce<(typeof item.toners)[number] | undefined>(
            (current, toner) =>
              toner.level != null && toner.level < (current?.level ?? Infinity) ? toner : current,
            undefined,
          );
          return (
            <DeviceTile
              key={item.id}
              kind="printer"
              name={item.name}
              role="Tiskárna"
              tone={item.low ? 'warn' : status.tone}
              iconState={status.icon}
              statusLabel={status.label}
              values={
                lowest
                  ? [
                      {
                        text: `${lowest.label} ${fmtPct(lowest.level)}`,
                        tone: lowest.is_low ? 'warn' : undefined,
                      },
                    ]
                  : []
              }
              targetId={`server-printer-${item.id}`}
              testId="server-device-tile-printer"
            />
          );
        })}
      </div>
    </Card>
  );
}

const TONE_RANK: Record<BarTone, number> = { neutral: 0, ok: 1, warn: 2, crit: 3 };

// ─── Section header ───────────────────────────────────────────────────────────

interface SectionHeaderProps {
  id: string;
  kind: DeviceKind;
  bays?: 1 | 2 | 4;
  name: string;
  role: string;
  meta?: string | null;
  /** Secondary detail after the meta, hidden on phones so it never wraps onto its own line. */
  extra?: string | null;
  tone: BarTone;
  right?: ReactNode;
  testId?: string;
  nameTestId?: string;
  roleTestId?: string;
}

/** Visually light header above a device section: icon + name (h2) + role + status pill. */
function DeviceSectionHeader({
  id,
  kind,
  bays,
  name,
  role,
  meta,
  extra,
  tone,
  right,
  nameTestId,
  roleTestId,
}: SectionHeaderProps) {
  return (
    <div className="srv-section-header">
      <span className="srv-sh-icon">
        <DeviceIcon kind={kind} bays={bays} size={32} />
      </span>
      <h2 id={id} className="srv-sh-name" data-testid={nameTestId}>
        {name}
      </h2>
      <span className="srv-sh-status">
        <Pill tone={tone === 'neutral' ? 'neutral' : tone} size="sm" dot>
          {toneLabel(tone)}
        </Pill>
      </span>
      {right && <span className="srv-sh-right">{right}</span>}
      <p className="srv-sh-role" data-testid={roleTestId}>
        {role}
        {meta && (
          <>
            {`\u00a0· `}
            <span className="srv-sh-meta">{meta}</span>
          </>
        )}
        {extra && <span className="srv-meta-procs">{`\u00a0· ${extra}`}</span>}
      </p>
    </div>
  );
}

// ─── Metric tiles (host CPU / RAM / Temp / Net) ───────────────────────────────

function Tiles({ snap, history }: { snap: ServerSnapshot; history: ServerHistory | null }) {
  const limits = snap.thresholds ?? { memory: DEFAULT_LIMITS, disk: DEFAULT_LIMITS };
  const mem = snap.memory;
  const temps = snap.temperatures;
  const sensors = temps?.sensors ?? [];
  const cores = sensors.filter((t) => /^core/i.test(t.label));
  const disk = sensors.find((t) => t.kind === 'disk');
  const primaryTemp = temps?.cpu_max ?? temps?.composite ?? sensors[0]?.value;
  const net = snap.network?.interfaces.find((i) => i.name === snap.network?.primary);
  const memTone = barTone(mem?.percent, limits.memory);
  const cpuCores = snap.cpu?.cores;
  const load = loadModel(snap);

  return (
    <div className="srv-tiles">
      <Tile
        id="cpu"
        label="Procesor"
        tone="neutral"
        value={fmtPct(snap.cpu?.percent)}
        sub={
          load ? (
            <span
              data-tone={load.tone === 'warn' ? 'warn' : undefined}
              data-testid="server-host-load"
            >
              zátěž {load.value}
              {load.avg && <> · {load.avg}</>}
            </span>
          ) : (
            <>
              zátěž {fmtNum(snap.cpu?.load, 2)}
              {cpuCores ? ` · ${czCount(cpuCores, 'jádro', 'jádra', 'jader')}` : ''}
            </>
          )
        }
      >
        <Trend
          history={history}
          metrics={[{ series: 'cpu', current: snap.cpu?.percent }]}
          format={fmtPct}
          title="Procesor"
          updatedAt={snap.updated_at}
        />
      </Tile>
      <Tile
        id="ram"
        label="Paměť"
        tone={memTone}
        value={fmtPct(mem?.percent)}
        sub={`${fmtBytes(mem?.used_bytes)} z ${fmtBytes(mem?.total_bytes)}`}
        meter={<Bar value={mem?.percent ?? 0} tone={memTone} label="Využití paměti" />}
      >
        <Trend
          history={history}
          metrics={[{ series: 'memory', current: mem?.percent }]}
          format={fmtPct}
          title="Paměť"
          updatedAt={snap.updated_at}
          warnLimit={limits.memory[0]}
        />
      </Tile>
      {primaryTemp != null ? (
        <Tile
          id="temp"
          label="Teploty"
          tone={levelTone(worst(sensors.map((t) => t.level)))}
          value={
            temps?.cpu_max != null ? (
              <>
                <span className="srv-value-prefix">max{NB}</span>
                {fmtTemp(primaryTemp)}
              </>
            ) : (
              fmtTemp(primaryTemp)
            )
          }
          sub={
            <>
              {disk
                ? `NVMe ${fmtTemp(disk.value)}`
                : cores.length
                  ? 'nejteplejší jádro'
                  : 'čidlo serveru'}
              {cores.length > 0 && (
                <span className="srv-cores">
                  {' · jádra '}
                  {cores.map((c) => Math.round(c.value)).join(' · ')}
                </span>
              )}
            </>
          }
        >
          <Trend
            history={history}
            metrics={[{ series: 'temperature', current: primaryTemp }]}
            format={fmtTemp}
            title="Teploty"
            updatedAt={snap.updated_at}
          />
        </Tile>
      ) : (
        <p className="srv-note" data-testid="server-temperatures-note">
          Teploty nejsou k dispozici – Glances neposílá data
        </p>
      )}
      <Tile
        id="net"
        label="Síť"
        tone="neutral"
        value={
          <>
            <span aria-label="stahování">↓</span>
            {fmtRate(net?.rx_bps)}
          </>
        }
        sub={
          <>
            ↑ {fmtRate(net?.tx_bps)}
            {net ? ` · ${net.name}` : ''}
          </>
        }
      >
        <Trend
          history={history}
          metrics={[
            { series: 'rx', current: net?.rx_bps, label: 'stahování' },
            { series: 'tx', current: net?.tx_bps, label: 'odesílání' },
          ]}
          format={fmtRate}
          title="Síť"
          updatedAt={snap.updated_at}
        />
      </Tile>
    </div>
  );
}

function Disks({ snap, proxmox }: { snap: ServerSnapshot; proxmox?: ProxmoxSnapshot | null }) {
  const limits = snap.thresholds?.disk ?? DEFAULT_LIMITS;
  const swap = snap.swap;
  const disks = (snap.disks ?? []).filter(
    ({ mount }) => mount !== '/boot' && !mount.startsWith('/boot/'),
  );
  const hasGlancesDisks = !!(
    swap?.total_bytes ||
    disks.some((d) => d.percent != null || d.size_bytes != null || d.free_bytes != null)
  );
  const io = proxmox ? snap.diskio?.disks.find((d) => d.name === snap.diskio?.primary) : null;
  const title = proxmox ? 'Disky a úložiště' : 'Disky';

  if (!hasGlancesDisks && !proxmox?.storages.length && !io)
    return (
      <p
        className="srv-note"
        data-testid="server-disks-note"
        id={SERVER_ANCHORS.disk}
        tabIndex={-1}
      >
        Údaje o discích nejsou k dispozici – Glances neposílá data
      </p>
    );
  return (
    <Card className="srv-panel" data-testid="server-disks" id={SERVER_ANCHORS.disk} tabIndex={-1}>
      <h3>{title}</h3>
      {hasGlancesDisks && (
        <>
          {proxmox?.storages.length ? <h4 className="srv-subheading">Disky hostitele</h4> : null}
          <ul className="srv-list srv-disks">
            {disks.map((d) => {
              const tone = barTone(d.percent, limits);
              return (
                <li key={d.mount} data-testid="server-disk" data-tone={tone}>
                  <div className="srv-row-head">
                    <b>{diskName(d.mount)}</b>
                    <span className="srv-row-val">{fmtPct(d.percent)}</span>
                  </div>
                  <Bar value={d.percent ?? 0} tone={tone} label={`Zaplnění ${diskName(d.mount)}`} />
                  <small>
                    využito{NB}
                    {fmtBytes(
                      d.used_bytes ??
                        (d.size_bytes != null && d.free_bytes != null
                          ? d.size_bytes - d.free_bytes
                          : null),
                      2,
                    )}{' '}
                    z{NB}
                    {fmtBytes(d.size_bytes, 2)}
                  </small>
                </li>
              );
            })}
            {swap?.total_bytes ? (
              <li data-testid="server-swap">
                <div className="srv-row-head">
                  <b>Odkládací prostor</b>
                  <span className="srv-row-val">{fmtPct(swap.percent)}</span>
                </div>
                <Bar
                  value={swap.percent ?? 0}
                  tone="neutral"
                  label="Využití odkládacího prostoru"
                />
                <small>
                  využito{NB}
                  {fmtBytes(swap.used_bytes, 2)} z{NB}
                  {fmtBytes(swap.total_bytes, 2)}
                </small>
              </li>
            ) : null}
          </ul>
        </>
      )}
      {proxmox && proxmox.storages.length > 0 && (
        <>
          {hasGlancesDisks && <hr className="srv-hairline" aria-hidden="true" />}
          <h4 className="srv-subheading">Úložiště Proxmoxu</h4>
          <ProxmoxStorages proxmox={proxmox} />
        </>
      )}
      {io && (
        <p className="srv-disk-io srv-micro" data-testid="server-host-diskio">
          Disk{NB}I/O: <span>{`čtení${NB}${fmtRate(io.read_bps)}`}</span>
          {NB}· <span>{`zápis${NB}${fmtRate(io.write_bps)}`}</span> ({io.name})
        </p>
      )}
    </Card>
  );
}

function Vms({ snap }: { snap: ServerSnapshot }) {
  const rows = vmRows(snap);
  const status = snap.vms?.status ?? 'off';
  let note: string | null = null;
  if (status === 'off') note = 'Virtuální stroje se zobrazí po zapnutí webového serveru Glances.';
  else if (status === 'down')
    note = 'Glances API teď neodpovídá. Seznam VM se vrátí sám, ostatní údaje jsou aktuální.';
  else if (!rows.length) note = 'Na serveru teď neběží žádný virtuální stroj.';
  if (!rows.length)
    return (
      <Card className="srv-panel" data-testid="server-vms-empty">
        <h3>Virtuální stroje</h3>
        <p className="srv-note" data-testid="server-vms-note">
          {note}
        </p>
      </Card>
    );
  return (
    <Card className="srv-panel" data-testid="server-vms">
      <div className="srv-panel-head">
        <h3>Virtuální stroje</h3>
        <span className="srv-micro">
          podle paměti · pruh = podíl z {fmtBytes(snap.memory?.total_bytes)}
        </span>
      </div>
      {note && (
        <p className="srv-note" data-testid="server-vms-note">
          {note}
        </p>
      )}
      <ul className="srv-list srv-vms">
        {rows.map((vm) => (
          <li key={vm.vmid} data-testid="server-vm" data-vmid={vm.vmid}>
            <div className="srv-vm-name">
              <b>{vm.name}</b>
              <span className="srv-micro">VM {vm.vmid}</span>
            </div>
            <div className="srv-vm-metric">
              <span className="srv-micro">CPU</span>
              <Bar value={vm.cpuShare * 100} tone="neutral" />
              <span className="srv-row-val">{vm.cpu}</span>
            </div>
            <div className="srv-vm-metric">
              <span className="srv-micro">RAM</span>
              <Bar value={vm.memShare * 100} tone="ok" />
              <span className="srv-row-val">{vm.memLabel}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ProxmoxBackupCard({ backup }: { backup: ProxmoxSnapshot['backup'] }) {
  const ageLevel = backup?.age_level;
  const stale = ageLevel === 'warning' || ageLevel === 'critical';
  const failed = backup?.ok === false;
  const level: Level = stale ? ageLevel : failed ? 'warning' : 'ok';
  const problem = stale || failed;
  const tone = problem ? levelTone(level) : undefined;
  const ageDays = backup?.age_days;
  const heading = stale
    ? 'Poslední záloha je zastaralá'
    : failed
      ? 'Poslední záloha selhala'
      : 'Poslední záloha uzlu';
  return (
    <Card
      className="srv-panel"
      id={SERVER_ANCHORS.backup}
      tabIndex={-1}
      data-testid="server-proxmox-backup"
      data-tone={tone}
    >
      <div className="srv-panel-head">
        <h3 data-testid="server-backup-title">{heading}</h3>
        {problem && (
          <Pill tone={tone} size="sm" dot data-testid="server-backup-stale">
            {level === 'critical' ? 'Kritické' : 'Pozor'}
          </Pill>
        )}
      </div>
      {!backup?.last ? (
        <p className="srv-note">Údaje o zálohách nejsou k dispozici</p>
      ) : (
        <dl className="srv-backup">
          <div>
            <dt>Kdy</dt>
            <dd>
              {ageDays != null && (
                <b className="srv-backup-age" data-testid="server-backup-age">
                  {daysAgoLabel(ageDays)}
                </b>
              )}
              <time dateTime={backup.last}>
                {new Date(backup.last).toLocaleString('cs-CZ', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </time>
            </dd>
          </div>
          {backup.duration_s != null && (
            <div>
              <dt>Trvání</dt>
              <dd>{durationLabel(backup.duration_s)}</dd>
            </div>
          )}
          {backup.ok != null && (
            <div>
              <dt>Poslední běh</dt>
              <dd data-ok={backup.ok} data-testid="server-backup-run">
                {backup.ok ? 'úspěšný' : 'selhal'}
              </dd>
            </div>
          )}
        </dl>
      )}
      {stale && ageDays != null && (
        <p className="srv-note" data-testid="server-backup-warning">
          Poslední záloha je stará {daysLabel(ageDays)} (limit{' '}
          {daysLabel(backup?.max_age_days ?? 8)}). Zkontroluj plán záloh v Proxmoxu.
        </p>
      )}
      {!stale && failed && (
        <p className="srv-note" data-testid="server-backup-warning">
          Zkontroluj log úlohy zálohy v Proxmoxu.
        </p>
      )}
    </Card>
  );
}

// ─── NAS section header helpers ──────────────────────────────────────────────

function nasStatusLabel(status: NasItem['status']): string {
  if (status === 'ok') return 'V pořádku';
  if (status === 'warn') return 'Pozor';
  if (status === 'crit') return 'Kritické';
  if (status === 'unavailable') return 'Nedostupný';
  return 'Neznámý';
}

/** NAS section: section header + headerless NasCard. */
function NasSection({
  item,
  api,
  updatedAt,
  anchorId,
}: {
  item: NasItem;
  api: ServerApi | null;
  updatedAt?: string;
  anchorId: string;
}) {
  const dsmMainVer = (v: string | null | undefined) => {
    const stripped = (v ?? '').replace(/^DSM\s+/, '');
    return stripped.split('-')[0] ?? stripped;
  };
  const dsmVersion = dsmMainVer(item.dsm_version);
  const uptime = uptimeSecondsLabel(item.uptime_s);
  const nt = nasTone(item.status);

  const dsmLink = item.config_url ? (
    <a
      href={item.config_url}
      target="_blank"
      rel="noopener noreferrer"
      className="srv-nas-dsm-link"
      data-testid="server-nas-dsm-link"
    >
      Otevřít DSM
      <Icon name="arrow" size={14} aria-hidden={true} />
    </a>
  ) : null;

  return (
    <section
      id={anchorId}
      className="srv-device-section srv-nas-section"
      aria-labelledby={`${anchorId}-heading`}
      data-testid="server-nas-section"
      tabIndex={-1}
    >
      <div className="srv-section-header srv-section-header--nas">
        <span className="srv-sh-icon">
          <DeviceIcon kind="nas" bays={nasBays(item.drive_count)} size={32} />
        </span>
        <h2 id={`${anchorId}-heading`} className="srv-sh-name" data-testid="server-nas-name">
          {item.model ?? item.name}
        </h2>
        <span className="srv-sh-status">
          <Pill tone={nt === 'neutral' ? 'neutral' : nt} dot data-testid="server-nas-status">
            {nasStatusLabel(item.status)}
          </Pill>
        </span>
        {dsmLink && <span className="srv-sh-right">{dsmLink}</span>}
        <p className="srv-sh-role">
          <span data-testid="server-nas-model">
            NAS{NB}Synology{dsmVersion ? ` · DSM${NB}${dsmVersion}` : ''}
          </span>
          {uptime && (
            <>
              {`${NB}· `}
              <span className="srv-sh-meta" data-testid="server-nas-uptime-sh">
                běží{NB}
                {uptime}
              </span>
            </>
          )}
        </p>
      </div>
      <NasCard item={item} api={api} updatedAt={updatedAt} hideHeader />
    </section>
  );
}

// ─── Main view ────────────────────────────────────────────────────────────────

/** Present the read-only server snapshot regrouped by device (Refs #208). */
export default function ServerView({ connection }: ModuleViewProps) {
  const api = useMemo(() => getServerApi(connection), [connection]);
  const { snap, error, history, reload } = useServer(api);
  let body: ReactNode;
  if (!api)
    body = (
      <EmptyState title="Infrastruktura není k dispozici">
        Potřebuje připojení k Home Assistantu.
      </EmptyState>
    );
  else if (error && !snap)
    body = (
      <ErrorState title="Infrastruktura se nenačetla" onRetry={reload} data-testid="server-error">
        {error}
      </ErrorState>
    );
  else if (!snap)
    body = (
      <div className="srv-loading" data-testid="server-loading">
        <Skeleton variant="block" height="168px" label="Načítám infrastrukturu…" />
        <div className="srv-device-tiles srv-device-tiles--skeleton">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="card" height="96px" lines={2} />
          ))}
        </div>
      </div>
    );
  else {
    const proxmox = snap.proxmox?.status !== 'off' ? snap.proxmox : undefined;
    const proxmoxOk = proxmox?.status === 'ok' ? proxmox : undefined;
    const glancesMissing = snap.state === 'unconfigured';
    const nasItems = snap.nas?.status !== 'off' ? (snap.nas?.items ?? []) : [];
    const hasGlancesVms = (snap.vms?.items ?? []).length > 0;
    const hasProxmoxGuests = (proxmoxOk?.guests.length ?? 0) > 0;
    // Show guests section when there are actual guests, Glances VMs, or Proxmox is down (to show error)
    const hasGuests = hasProxmoxGuests || hasGlancesVms || proxmox?.status === 'down';
    const hostName = proxmoxOk?.node?.name ?? snap.host?.title ?? 'Server';
    const uptime = uptimeLabel(proxmoxOk?.node?.up_since ?? snap.up_since);
    const ht = hostTone(snap);
    const gt = hasGuests ? guestsTone(snap) : 'ok';

    const { total } = deviceCounts(snap);
    // Show host/guests sections when Glances is ok OR Proxmox is ok (proxmox-noglances case)
    const showSections = snap.state === 'ok' || !!proxmoxOk;
    // Show devices card when there are multiple devices visible (including proxmox-noglances)
    const clouds = cloudItems(snap);
    const showDevicesCard =
      (total >= 2 && showSections) || !!snap.printers?.length || clouds.length > 0;

    // Consumers block (5d): computed here and passed into ProxmoxGuests
    const consumers: HostConsumer[] = proxmoxOk ? hostConsumers(snap) : [];

    // Guests section header meta: running count + sort (item 8)
    const guestCount = proxmoxOk?.guests.length ?? 0;
    const guestRunning = proxmoxOk?.guests.filter((g) => g.status === 'running').length ?? 0;
    const guestsMeta =
      proxmoxOk && guestCount > 0
        ? `${guestRunning}${NB}z${NB}${guestCount}${NB}spuštěno${NB}· řazeno podle CPU`
        : null;

    // Guests section: Proxmox guests section or Glances VMs (never both)
    const guestsSection = hasGuests && showSections && (
      <section
        id={SERVER_ANCHORS.guests}
        className="srv-device-section"
        aria-labelledby="server-guests-heading"
        data-testid="server-guests-section"
        tabIndex={-1}
      >
        <DeviceSectionHeader
          id="server-guests-heading"
          kind="vm"
          name="Virtuální stroje"
          role={proxmoxOk ? `na${NB}${hostName}` : 'Glances'}
          meta={guestsMeta}
          tone={gt}
        />
        {proxmox?.status === 'down' ? (
          <Card className="srv-panel">
            <EmptyState title="Proxmox nedostupný" />
          </Card>
        ) : proxmoxOk ? (
          <ProxmoxGuests
            guests={proxmoxOk.guests}
            cores={hostCores(snap)}
            api={api}
            consumers={consumers}
          />
        ) : (
          <Vms snap={snap} />
        )}
      </section>
    );

    body = (
      <>
        {glancesMissing && (
          <EmptyState title="Glances nenalezeno">
            Modul čte integraci Glances v Home Assistantu. Přidejte ji pro svůj server a přehled se
            objeví sám.
          </EmptyState>
        )}
        {(!glancesMissing ||
          snap.verdict.reasons.length > 0 ||
          proxmox?.status === 'ok' ||
          clouds.length > 0 ||
          !!snap.printers?.length) && <Hero snap={snap} />}
        {showDevicesCard && <DevicesCard snap={snap} />}
        {showSections && (
          <section
            id={SERVER_ANCHORS.host}
            className="srv-device-section"
            aria-labelledby="server-host-heading"
            data-testid="server-host-section"
            tabIndex={-1}
          >
            <DeviceSectionHeader
              id="server-host-heading"
              kind="minipc"
              name={hostName}
              role={proxmoxOk ? 'Proxmox VE' : 'Server'}
              meta={uptime}
              extra={
                snap.processes?.total != null
                  ? czCount(snap.processes.total, 'proces', 'procesy', 'procesů')
                  : null
              }
              tone={ht}
              nameTestId="server-host-name"
              roleTestId="server-host-meta"
            />
            {snap.state === 'ok' && <Tiles snap={snap} history={history} />}
            {(snap.state === 'ok' || proxmoxOk) && <Disks snap={snap} proxmox={proxmoxOk} />}
            {proxmoxOk && <ProxmoxBackupCard backup={proxmoxOk.backup} />}
            {/* When no Proxmox and no Glances VMs, show a one-line VM hint inside host section */}
            {snap.state === 'ok' && !proxmoxOk && !hasGlancesVms && <Vms snap={snap} />}
          </section>
        )}
        {/* Guests section — after host, before NAS */}
        {!proxmoxOk && guestsSection}
        {proxmoxOk && guestsSection}
        {/* NAS sections — one per NAS item, stable order */}
        {nasItems.map((item, idx) => (
          <NasSection
            key={item.serial ?? idx}
            item={item}
            api={api}
            updatedAt={snap.updated_at}
            anchorId={idx === 0 ? SERVER_ANCHORS.nas : `server-nas-${item.serial ?? idx}`}
          />
        ))}
        {/* Cloud backup locations — after NAS, before the printer */}
        {clouds.map((item) => (
          <CloudSection key={item.id} item={item} timeZone={snap.cloud?.time_zone} />
        ))}
        {snap.printers?.map((item) => (
          <PrinterCard key={item.id} item={item} api={api} updatedAt={snap.updated_at} />
        ))}
      </>
    );
  }
  return (
    <div className="srv" data-testid="server-view">
      <style>{serverStyles}</style>
      <h1 className="hb-sr-only">Infrastruktura</h1>
      {body}
    </div>
  );
}
