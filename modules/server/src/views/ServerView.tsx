import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Pill,
  ProgressRing,
  Skeleton,
  czCount,
} from '@homebrain/ui';
import { getServerApi, type ServerApi } from '../api.js';
import {
  barTone,
  daysAgoLabel,
  daysLabel,
  diskName,
  durationLabel,
  fmtBytes,
  fmtNum,
  fmtPct,
  fmtRate,
  fmtTemp,
  heroModel,
  hostCores,
  levelTone,
  loadModel,
  NB,
  ringTone,
  SERVER_ANCHORS,
  uptimeLabel,
  vmRows,
  volumeTone,
  worseTone,
  type BarTone,
} from '../format.js';
import type { Level, ProxmoxSnapshot, ServerHistory, ServerSnapshot } from '../types.js';
import { Bar, revealCard, Trend, worst } from './parts.js';
import { NasCard } from './NasCard.js';
import { ProxmoxGuests } from './ProxmoxGuests.js';
import { ProxmoxHostFacts } from './ProxmoxHost.js';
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
    // Live only while the panel is open and visible (no background polling of the server).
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
  /** Shown under the value; part of the head so charts of all tiles start at one height. */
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

interface Ring {
  id: string;
  label: string;
  /** Label for phone widths, where the full one would push the rings onto two rows. */
  short?: string;
  text: string;
  fraction: number;
  tone: BarTone;
}
const pctRing = (v: number | null | undefined, tone: BarTone) => ({
  text: fmtPct(v),
  fraction: (v ?? 0) / 100,
  tone: v == null ? ('neutral' as const) : tone,
});
const tempRing = (v: number | null | undefined, tone: BarTone) => ({
  text: fmtTemp(v),
  fraction: Math.min(1, (v ?? 0) / 100),
  tone: v == null ? ('neutral' as const) : tone,
});

/** Show the verdict with the uptime of its source and gauges for the machine it is about. */
function Hero({ snap }: { snap: ServerSnapshot }) {
  const hero = heroModel(snap);
  const proxmox = snap.proxmox?.status === 'ok' ? snap.proxmox : undefined;
  const node = proxmox?.node ?? null;
  // Glances runs on the hypervisor: one host card, titled as the Proxmox node.
  const uptime =
    hero.nasUptime === undefined
      ? uptimeLabel(node?.up_since ?? snap.up_since)
      : hero.nasUptime && `běží${NB}${hero.nasUptime}`;
  const limits = snap.thresholds ?? { memory: DEFAULT_LIMITS, disk: DEFAULT_LIMITS };
  const root = snap.disks?.[0];
  const temps = snap.temperatures?.sensors ?? [];
  const tempTone = levelTone(worst(temps.map((t) => t.level)));
  const glances = snap.state === 'ok';
  const nasItem = hero.nas;
  const hostDisk = (v: number | null): Ring => ({
    id: 'disk',
    label: 'Systémový disk',
    short: 'Disk',
    ...pctRing(v, barTone(v, limits.disk)),
  });
  // A NAS verdict shows that NAS's gauges. Otherwise the host: Glances, or the node's own
  // sensors when Glances is down (same machine, coarser data).
  let rings: Ring[] = [];
  if (nasItem) {
    // The worst volume: severity first, then the fuller one.
    const volume = nasItem.volumes
      .map((vol) => ({ percent: vol.percent, tone: volumeTone(vol, limits.disk) }))
      .reduce<{ percent: number | null; tone: BarTone } | null>(
        (top, vol) =>
          !top ||
          worseTone(top.tone, vol.tone) !== top.tone ||
          (vol.tone === top.tone && (vol.percent ?? -1) > (top.percent ?? -1))
            ? vol
            : top,
        null,
      );
    const tempLevel = snap.verdict.reasons.find(
      (r) => r.kind === 'nas_temp' && r.label === nasItem.name,
    )?.level;
    rings = [
      { id: 'cpu', label: 'CPU', ...pctRing(nasItem.cpu_percent, 'ok') },
      {
        id: 'ram',
        label: 'RAM',
        ...pctRing(nasItem.memory_percent, barTone(nasItem.memory_percent, limits.memory)),
      },
      {
        id: 'volume',
        label: 'Svazek',
        ...pctRing(volume?.percent, volume?.tone ?? 'neutral'),
      },
      {
        id: 'temp',
        label: 'Teplota',
        ...tempRing(nasItem.temperature_c, tempLevel ? levelTone(tempLevel) : 'ok'),
      },
    ];
  } else if (glances)
    rings = [
      { id: 'cpu', label: 'CPU', ...pctRing(snap.cpu?.percent, 'ok') },
      {
        id: 'ram',
        label: 'RAM',
        ...pctRing(snap.memory?.percent, barTone(snap.memory?.percent, limits.memory)),
      },
      hostDisk(root?.percent ?? null),
      {
        id: 'temp',
        label: 'Teplota',
        ...tempRing(snap.temperatures?.cpu_max, tempTone),
      },
    ];
  else if (node)
    rings = [
      { id: 'cpu', label: 'CPU', ...pctRing(node.cpu_percent, 'ok') },
      {
        id: 'ram',
        label: 'RAM',
        ...pctRing(node.mem_percent, barTone(node.mem_percent, limits.memory)),
      },
      hostDisk(node.disk_percent ?? null),
    ];
  const nodeState = node?.status
    ? (nodeStates[node.status] ?? { label: 'Jiný stav', tone: 'neutral' as const })
    : null;
  // The connected state rides on the live badge. An outage gets its own pill.
  const online = node?.status === 'online';
  const nasVerdict = hero.nasUptime !== undefined;
  const meta = [
    {
      text: nasVerdict
        ? (hero.source ?? 'NAS Synology')
        : node
          ? `Proxmox · ${node.name}`
          : snap.host?.title,
    },
    { text: uptime },
    {
      text:
        !nasVerdict && snap.processes?.total != null
          ? czCount(snap.processes.total, 'proces', 'procesy', 'procesů')
          : null,
      // Secondary detail: hidden on phones so it never wraps onto its own line.
      className: 'srv-meta-procs',
    },
  ].filter((m) => m.text);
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
        {meta.length > 0 && (
          <p
            className={nasVerdict ? 'srv-meta srv-meta-nas' : 'srv-meta'}
            data-testid="server-host-meta"
          >
            {meta.map((m, i) => (
              <span key={i} className={m.className}>
                {i > 0 && !nasVerdict && `·${NB}`}
                {m.text}
                {nasVerdict && i === 0 && meta.length > 1 && (
                  <span className="srv-meta-separator" aria-hidden="true">
                    {NB}·
                  </span>
                )}
              </span>
            ))}
            {nodeState && !online && (
              <Pill
                tone={nodeState.tone}
                size="sm"
                className="srv-node-state"
                data-testid="server-node-state"
              >
                {nodeState.label}
              </Pill>
            )}
          </p>
        )}
        {hero.more.length > 0 && (
          <p className="srv-more">
            {!nasVerdict && 'Dále: '}
            {hero.more.join(', ')}
          </p>
        )}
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
      {rings.length > 0 && (
        <div className="srv-rings-group" data-testid="server-rings">
          {nasVerdict && (
            <p className="srv-rings-caption" data-testid="server-rings-caption">
              {nasItem ? (nasItem.model ?? nasItem.name).replace(/-/g, '\u2011') : 'Tento server'}
            </p>
          )}
          <div className="srv-rings">
            {rings.map((r) => (
              <div key={r.id} className="srv-ring" data-testid={`server-ring-${r.id}`}>
                <ProgressRing
                  value={r.fraction}
                  size={64}
                  thickness={6}
                  tone={ringTone(r.tone)}
                  label={`${r.label} ${r.text}`}
                >
                  <b>{r.text}</b>
                </ProgressRing>
                {r.short ? (
                  <span>
                    <span className="srv-ring-long">{r.label}</span>
                    <span className="srv-ring-short" aria-hidden="true">
                      {r.short}
                    </span>
                  </span>
                ) : (
                  <span>{r.label}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {proxmox && <ProxmoxHostFacts snap={snap} proxmox={proxmox} />}
    </Card>
  );
}

/** Host tiles use the Glances snapshot and recorder history. */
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
  // Names the machine behind these numbers, so they are not read as the NAS ones.
  const hostName = snap.proxmox?.node?.name ?? snap.host?.title;
  return (
    <section
      className="srv-host-section"
      aria-labelledby="server-host-heading"
      data-testid="server-host-section"
    >
      <h2 className="srv-section-head" id="server-host-heading">
        Tento server
        {hostName && (
          <span className="srv-section-sub" data-testid="server-host-name">
            {hostName}
          </span>
        )}
      </h2>
      <div className="srv-tiles">
        <Tile
          id="cpu"
          label="Procesor"
          tone="neutral"
          value={fmtPct(snap.cpu?.percent)}
          sub={
            load ? (
              <span data-tone={load.tone === 'warn' ? 'warn' : undefined}>zátěž {load.value}</span>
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
    </section>
  );
}

/** Show host filesystem usage and swap when Glances reports them. */
function Disks({ snap }: { snap: ServerSnapshot }) {
  const limits = snap.thresholds?.disk ?? DEFAULT_LIMITS;
  const swap = snap.swap;
  const disks = (snap.disks ?? []).filter(
    ({ mount }) => mount !== '/boot' && !mount.startsWith('/boot/'),
  );
  if (
    !swap?.total_bytes &&
    !disks.some(
      (disk) => disk.percent != null || disk.size_bytes != null || disk.free_bytes != null,
    )
  )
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
      <h3>Disky</h3>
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
            <Bar value={swap.percent ?? 0} tone="neutral" label="Využití odkládacího prostoru" />
            <small>
              využito{NB}
              {fmtBytes(swap.used_bytes, 2)} z{NB}
              {fmtBytes(swap.total_bytes, 2)}
            </small>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}

/** List Glances VM usage, with a compact status when no rows are available. */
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
  // Same severity as the hero verdict: stale age level, a failed run is at least a warning.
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

function Proxmox({
  snap,
  snapshot,
  api,
}: {
  snap: ServerSnapshot;
  snapshot: ProxmoxSnapshot;
  api: ServerApi | null;
}) {
  if (snapshot.status === 'down') {
    return (
      <Card className="srv-panel">
        <EmptyState title="Proxmox nedostupný" />
      </Card>
    );
  }
  return (
    <section className="srv-proxmox" aria-label="Proxmox VE" data-testid="server-proxmox">
      <ProxmoxGuests guests={snapshot.guests} cores={hostCores(snap)} api={api} />
      <ProxmoxBackupCard backup={snapshot.backup} />
    </section>
  );
}

/** Present the read-only server snapshot and prioritize NAS warnings after the verdict. */
export default function ServerView({ connection }: ModuleViewProps) {
  const api = useMemo(() => getServerApi(connection), [connection]);
  const { snap, error, history, reload } = useServer(api);
  let body: ReactNode;
  if (!api)
    body = (
      <EmptyState title="Server není k dispozici">
        Potřebuje připojení k Home Assistantu.
      </EmptyState>
    );
  else if (error && !snap)
    body = (
      <ErrorState title="Server se nenačetl" onRetry={reload} data-testid="server-error">
        {error}
      </ErrorState>
    );
  else if (!snap)
    body = (
      <div className="srv-loading" data-testid="server-loading">
        <Skeleton variant="block" height="168px" label="Načítám server…" />
        <div className="srv-tiles">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="card" height="88px" lines={2} />
          ))}
        </div>
      </div>
    );
  else {
    const proxmox = snap.proxmox?.status !== 'off' ? snap.proxmox : undefined;
    const glancesMissing = snap.state === 'unconfigured';
    const nas = snap.nas;
    const prioritizeNas = nas?.status === 'warn' || nas?.status === 'crit';
    const nasSection = nas && nas.status !== 'off' && (
      <section
        className="srv-nas-section"
        id={SERVER_ANCHORS.nas}
        aria-label="NAS Synology"
        data-testid="server-nas-section"
        tabIndex={-1}
      >
        {nas.items.map((item, idx) => (
          <NasCard key={item.serial ?? idx} item={item} api={api} updatedAt={snap.updated_at} />
        ))}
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
        {(!glancesMissing || snap.verdict.reasons.length > 0 || proxmox?.status === 'ok') && (
          <Hero snap={snap} />
        )}
        {snap.state === 'ok' && (
          <>
            {prioritizeNas && nasSection}
            <Tiles snap={snap} history={history} />
            {!prioritizeNas && nasSection}
            {/* Without VM rows only a one-line hint remains: Disky then takes the full row. */}
            <div className={!proxmox && vmRows(snap).length ? 'srv-columns' : 'srv-stack'}>
              {!proxmox && <Vms snap={snap} />}
              <Disks snap={snap} />
            </div>
          </>
        )}
        {proxmox && <Proxmox snap={snap} snapshot={proxmox} api={api} />}
      </>
    );
  }
  return (
    <div className="srv" data-testid="server-view">
      <style>{serverStyles}</style>
      <h1 className="hb-sr-only">Server</h1>
      {body}
    </div>
  );
}
