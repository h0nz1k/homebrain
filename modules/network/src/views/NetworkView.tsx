import { useCallback, useEffect, useMemo, useState } from 'react';
import { navigateTab, type ModuleViewProps } from '@homebrain/ha-client';
import {
  Button,
  Card,
  Chip,
  DeviceIcon,
  EmptyState,
  Pill,
  QrCode,
  SegmentedControl,
  czCount,
  deviceKind,
  type DeviceKind,
} from '@homebrain/ui';
import { getNetworkApi, type NetworkApi } from '../api.js';
import {
  floorLabel,
  floorRows,
  glue,
  heroModel,
  pastOutages24h,
  dbmText,
  isOnline,
  signalBars,
  sourceModel,
  unifiAccountLabel,
  poeShare,
  sinceLabel,
  speedLabel,
  splitProblems,
  statTiles,
  problemDevice,
  deviceTone,
  firmwareDevices,
} from '../format.js';
import type {
  GuestQr,
  NetProblem,
  NetRole,
  NetSettings,
  NetSnapshot,
  NetSummary,
} from '../types.js';
import { networkStyles } from './networkStyles.js';
import { TopologyMap } from './TopologyMap.js';
import { ApLoad } from './ApLoad.js';
import type { TopoNode } from '../types.js';
import { GatewayCard } from './GatewayCard.js';

type TabId = 'prehled' | 'mapa' | 'zarizeni' | 'switche' | 'hoste';
const TABS: ReadonlyArray<readonly [TabId, string]> = [
  ['prehled', 'Přehled'],
  ['mapa', 'Mapa'],
  ['zarizeni', 'Zařízení'],
  ['switche', 'Switche'],
  ['hoste', 'Hosté'],
];
const POLL_MS = 30_000;
const problemAnchor = (id: string) => `network-problem-${id}`;

function scrollToProblem(id: string) {
  revealElement(problemAnchor(id));
}

/** Scroll + focus the first element that exists (map taps: problem card, then the row). */
function revealElement(...ids: string[]): boolean {
  const el = ids.map((id) => document.getElementById(id)).find(Boolean);
  if (!el) return false;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
  return true;
}

const nowS = () => Date.now() / 1000;

function tabFromRoute(path: string | undefined): TabId {
  const seg = (path ?? '').split('/').filter(Boolean).pop();
  return TABS.some(([id]) => id === seg) ? (seg as TabId) : 'prehled';
}

function useNetwork(api: NetworkApi | null, admin: boolean) {
  const [snap, setSnap] = useState<NetSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!api || !admin) return;
    api.get().then(
      (s) => {
        setSnap(s);
        setError(null);
      },
      () => setError('Data sítě se nepodařilo načíst.'),
    );
  }, [api, admin]);
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);
  return { snap, error, reload: load };
}

/* ---------- Přehled ---------- */

function Hero({ snap }: { snap: NetSnapshot }) {
  const hero = heroModel(snap);
  const tiles = statTiles(snap);
  // Resolve the hero problem's device for the headline icon (item 8)
  const topProblem = hero.topId ? snap.problems.find((p) => p.id === hero.topId) : null;
  const topDevice = topProblem ? problemDevice(topProblem, snap) : null;
  const topDeviceKind = topDevice
    ? deviceKind({
        role: snap.aps.some((a) => a.id === topDevice.id) ? 'ap' : 'switch',
        model: topDevice.model,
        model_label: topDevice.model_label,
        ports: topDevice.ports?.length,
      })
    : null;
  return (
    <Card
      className="hb-hero net-hero"
      tone={hero.severity === 'ok' ? 'calm' : hero.severity}
      data-testid="network-hero"
      data-net-state={hero.severity}
    >
      <div className="net-hero-copy">
        <Pill
          tone={hero.severity === 'ok' ? 'ok' : hero.severity === 'critical' ? 'crit' : 'warn'}
          dot
        >
          {hero.badge}
        </Pill>
        <h2
          data-testid="network-headline"
          className={topDeviceKind ? 'net-hero-headline-with-icon' : undefined}
        >
          {topDeviceKind && (
            <DeviceIcon
              kind={topDeviceKind}
              size={28}
              className="net-di-row net-hero-dev-icon"
              aria-hidden={true}
            />
          )}
          {glue(hero.headline)}
        </h2>
        {hero.context && <p>{glue(hero.context)}</p>}
        {hero.topId && (
          <Button
            variant="secondary"
            size="sm"
            data-testid="network-hero-fix"
            onClick={() => scrollToProblem(hero.topId!)}
          >
            Co s tím
          </Button>
        )}
      </div>
      <div className="net-stats">
        {tiles.map((t) => (
          <div
            key={t.id}
            className="net-stat"
            data-tone={t.tone}
            data-detail-tone={t.detailTone}
            data-testid={`network-stat-${t.id}`}
          >
            <span className="net-stat-label">{t.label}</span>
            <strong>{t.value}</strong>
            <small>{t.detail}</small>
          </div>
        ))}
      </div>
    </Card>
  );
}

function House({ snap }: { snap: NetSnapshot }) {
  const rows = floorRows(snap);
  return (
    <Card className="net-card" data-testid="network-house">
      <header className="net-card-head">
        <h3>Dům</h3>
        <span>Wi-Fi body a switche podle pater</span>
      </header>
      <div className="net-floors">
        {rows.map((f) => (
          <div key={f.id} className="net-floor" data-outdoor={f.id === 'outdoor' || undefined}>
            <span className="net-floor-name">{f.name}</span>
            <div className="net-floor-aps">
              <div className="net-floor-aps-row">
                {f.aps.map((a) => {
                  const apKind = deviceKind({
                    role: 'ap',
                    model: a.model,
                    model_label: a.model_label,
                    ports: a.ports?.length,
                  });
                  return (
                    <span
                      key={a.id}
                      className="net-ap"
                      data-problem={a.problem ?? undefined}
                      data-testid="network-ap"
                      id={`network-ap-${a.id}`}
                      tabIndex={-1}
                    >
                      <span className="net-ap-ico">
                        <DeviceIcon kind={apKind} size={28} className="net-di-row" />
                        <span className="net-ap-dot" aria-hidden="true" />
                      </span>
                      <span className="net-ap-name">{a.name}</span>
                      <span className="net-ap-n">{isOnline(a) ? (a.clients ?? 0) : 'offline'}</span>
                    </span>
                  );
                })}
              </div>
              {(f.switchDevices.length > 0 || f.switches > 0) && (
                <div className="net-floor-sws-row">
                  {f.switchDevices.length > 0 && f.switchDevices.length <= 3
                    ? f.switchDevices.map((sw) => {
                        const swKind = deviceKind({
                          role: 'switch',
                          model: sw.model,
                          model_label: sw.model_label,
                          ports: sw.ports?.length,
                        });
                        return (
                          <span
                            key={sw.id}
                            className="net-ap net-sw net-sw-chip"
                            data-problem={sw.problem ?? undefined}
                            data-testid="network-floor-switch"
                          >
                            <span className="net-ap-ico">
                              <DeviceIcon kind={swKind} size={28} className="net-di-row" />
                              <span className="net-ap-dot" aria-hidden="true" />
                            </span>
                            <span className="net-sw-chip-name">{sw.name}</span>
                          </span>
                        );
                      })
                    : f.switches > 0 && (
                        <span className="net-ap net-sw" data-testid="network-floor-switches">
                          <span className="net-ap-ico">
                            <DeviceIcon kind="switch-compact" size={28} className="net-di-row" />
                          </span>
                          <span className="net-ap-name">
                            {czCount(f.switches, 'switch', 'switche', 'switchů')}
                          </span>
                        </span>
                      )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function SignalBars({ dbm }: { dbm: number | null | undefined }) {
  const bars = signalBars(dbm);
  if (bars == null || dbm == null) return null;
  return (
    <span
      className="net-signal"
      data-bars={bars}
      data-testid="network-signal"
      role="img"
      aria-label={`Signál ${dbmText(dbm)}`}
      title={dbmText(dbm)}
    >
      {[1, 2, 3, 4].map((n) => (
        <i key={n} data-on={n <= bars || undefined} />
      ))}
    </span>
  );
}

function ProblemCard({
  p,
  now,
  inHero,
  deviceChips,
  effectiveSeverity,
}: {
  p: NetProblem;
  now: number;
  inHero: boolean;
  deviceChips?: Array<{ kind: DeviceKind; name: string; prefix?: string }>;
  effectiveSeverity?: 'critical' | 'warning';
}) {
  const since = p.since != null ? sinceLabel(p.since, now) : '';
  // „41 min“ once: skip the chip when the context sentence already says it.
  const showSince = since && !p.context.includes(since);
  const showTitle = !inHero || p.rule === 'gateway_internet_down' || p.rule === 'gateway_latency';
  const sev = effectiveSeverity ?? (p.severity === 'critical' ? 'critical' : 'warning');
  const pillTone = sev === 'critical' ? 'crit' : 'warn';
  const pillLabel = sev === 'critical' ? 'Problém' : 'Upozornění';
  return (
    <Card
      id={problemAnchor(p.id)}
      tabIndex={-1}
      className="net-problem"
      tone={sev}
      data-testid="network-problem"
      data-rule={p.rule}
      data-in-hero={inHero || undefined}
      aria-label={inHero ? p.title : undefined}
    >
      <div className="net-problem-head">
        <Pill tone={pillTone} size="sm">
          {pillLabel}
        </Pill>
        {deviceChips?.map((chip, i) => (
          <span key={i} className="net-problem-dev-chip" data-testid="network-problem-dev-chip">
            {chip.prefix && <span className="net-problem-dev-chip-prefix">{chip.prefix}</span>}
            <DeviceIcon kind={chip.kind} size={14} className="net-di-chip" />
            <span className="net-problem-dev-chip-name">{chip.name}</span>
          </span>
        ))}
        {p.important && <small className="net-important-tag">důležité zařízení</small>}
        {showSince && <small>{glue(since)}</small>}
      </div>
      {showTitle ? (
        <>
          <h4>{glue(p.title)}</h4>
          {p.context && <p>{glue(p.context)}</p>}
        </>
      ) : (
        p.context && <h4>{glue(p.context)}</h4>
      )}
      <div className="net-fix">
        <span>Co s tím</span>
        <p>{glue(p.fix)}</p>
      </div>
    </Card>
  );
}

function Overview({ snap, api, admin }: { snap: NetSnapshot; api: NetworkApi; admin: boolean }) {
  const { serious, tips } = splitProblems(snap.problems);
  const heroId = heroModel(snap).topId;
  const now = nowS();
  // Hero shows top problem; if it's a gateway problem, suppress duplicate note in GatewayCard
  const heroIsGateway = heroId != null && heroId.startsWith('gateway_');
  const routerOk =
    snap.gateway?.configured &&
    snap.gateway.reachable &&
    snap.gateway.status !== 'unknown' &&
    !serious.some(
      (p) =>
        p.target.kind === 'gateway' &&
        p.rule !== 'gateway_internet_down' &&
        p.rule !== 'gateway_internet_latency',
    );
  const internetOk =
    snap.internet?.online !== false &&
    snap.gateway?.internet?.reachable !== false &&
    !snap.problems.some(
      (p) => p.rule.startsWith('internet') || p.rule.startsWith('gateway_internet'),
    );
  // Outages earlier today: the internet gets its own sentence instead of a plain „v pořádku“.
  const pastOutages = internetOk ? pastOutages24h(snap) : null;
  const okAreas = [
    routerOk && 'router',
    internetOk && !pastOutages && 'internet',
    !snap.problems.some((p) => p.rule === 'client_imbalance' || p.rule.startsWith('device_high')) &&
      'zátěž',
    !snap.problems.some((p) => p.target.kind === 'switch' || p.target.kind === 'port') && 'switche',
    !snap.problems.some((p) => p.rule.startsWith('important')) && 'důležitá zařízení',
  ].filter(Boolean);

  /** Resolve device chip(s) for a problem card. Client targets get [clientChip, apChip]. */
  const resolveChips = (
    p: NetProblem,
  ): Array<{ kind: DeviceKind; name: string; prefix?: string }> => {
    const { kind } = p.target;
    if (kind === 'gateway') {
      return [{ kind: 'router', name: snap.gateway?.name ?? 'Router' }];
    }
    // client → first chip = the client itself, second chip = the AP (with „přes" prefix)
    if (kind === 'client') {
      const client = snap.clients.find((c) => c.id === p.target.id);
      const chips: Array<{ kind: DeviceKind; name: string; prefix?: string }> = [];
      if (client) {
        chips.push({ kind: 'generic', name: client.label ?? client.id });
      }
      if (client?.ap_id) {
        const ap = snap.aps.find((a) => a.id === client.ap_id);
        if (ap) {
          chips.push({
            kind: deviceKind({
              role: 'ap',
              model: ap.model,
              model_label: ap.model_label,
              ports: ap.ports?.length,
            }),
            name: ap.name,
            prefix: 'přes',
          });
        }
      }
      return chips;
    }
    // ap / switch / radio / port → resolved by problemDevice
    const dev = problemDevice(p, snap);
    if (!dev) return [];
    const isAp = snap.aps.some((a) => a.id === dev.id);
    const role = isAp ? ('ap' as const) : ('switch' as const);
    return [
      {
        kind: deviceKind({
          role,
          model: dev.model,
          model_label: dev.model_label,
          ports: dev.ports?.length,
        }),
        name: dev.name,
      },
    ];
  };

  /** Effective severity for a problem card: use deviceTone when it's stronger than p.severity. */
  const effectiveSev = (p: NetProblem): 'critical' | 'warning' => {
    const dev = problemDevice(p, snap);
    if (dev) {
      const dt = deviceTone(dev.id, snap);
      if (dt === 'critical') return 'critical';
      if (dt === 'warning') return 'warning';
    }
    return p.severity === 'critical' ? 'critical' : 'warning';
  };

  return (
    <>
      <Hero snap={snap} />
      {snap.gateway?.configured && (
        <GatewayCard
          gateway={snap.gateway}
          api={api}
          admin={admin}
          suppressProblems={heroIsGateway}
        />
      )}
      <div className="net-grid">
        <div className="net-col">
          <House snap={snap} />
          <ApLoad snap={snap} />
        </div>
        <div className="net-col">
          <header className="net-section-head">
            <h3>Co řešit</h3>
            <span>od nejdůležitějšího</span>
          </header>
          {serious.length === 0 && (
            <Card className="net-card net-calm" data-testid="network-no-problems">
              <p>Nic nehoří. Síť běží bez problémů.</p>
            </Card>
          )}
          {serious.map((p) => (
            <ProblemCard
              key={p.id}
              p={p}
              now={now}
              inHero={p.id === heroId}
              deviceChips={resolveChips(p)}
              effectiveSeverity={effectiveSev(p)}
            />
          ))}
          {tips.length > 0 && (
            <Card className="net-card net-tips" data-testid="network-tips">
              <header className="net-card-head">
                <h3>Tipy</h3>
                <span>{czCount(tips.length, 'tip', 'tipy', 'tipů')} · nic nehoří</span>
              </header>
              {tips.map((t) => {
                const fwDevs = t.target.kind === 'firmware' ? firmwareDevices(snap) : [];
                const tipChips = resolveChips(t);
                const hasChips = tipChips.length > 0 || fwDevs.length > 0;
                return (
                  <div key={t.id} className="net-tip" data-testid="network-tip">
                    {hasChips && (
                      <div className="net-tip-chips">
                        {tipChips.map((chip, i) => (
                          <span
                            key={i}
                            className="net-problem-dev-chip net-tip-chip"
                            data-testid="network-problem-dev-chip"
                          >
                            {chip.prefix && (
                              <span className="net-problem-dev-chip-prefix">{chip.prefix}</span>
                            )}
                            <DeviceIcon kind={chip.kind} size={14} className="net-di-chip" />
                            <span className="net-problem-dev-chip-name">{chip.name}</span>
                          </span>
                        ))}
                        {fwDevs.map((d) => (
                          <span
                            key={d.id}
                            className="net-problem-dev-chip net-fw-chip"
                            data-testid="network-fw-chip"
                          >
                            <DeviceIcon
                              kind={deviceKind({
                                role: d.role,
                                model: d.model,
                                model_label: d.model_label,
                                ports: d.ports?.length,
                              })}
                              size={14}
                              className="net-di-chip"
                            />
                            <span className="net-problem-dev-chip-name">{d.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <span className="net-tip-label">{glue(t.title)}</span>
                    <small className="net-tip-detail">{glue(t.fix)}</small>
                  </div>
                );
              })}
            </Card>
          )}
          {(okAreas.length > 0 || pastOutages) && (
            <p className="net-ok-strip" data-testid="network-ok-strip">
              {okAreas.length > 0 &&
                `${serious.length > 0 ? 'Ostatní v pořádku' : 'Vše v pořádku'}: ${okAreas.join(', ')}.`}
              {okAreas.length > 0 && pastOutages && ' '}
              {pastOutages?.strip}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------- Zařízení ---------- */

type Filter = 'vse' | 'dulezita' | 'offline';

function Devices({
  snap,
  api,
  onSaved,
}: {
  snap: NetSnapshot;
  api: NetworkApi;
  onSaved: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('vse');
  const [busy, setBusy] = useState(false);
  const apName = new Map([...snap.aps].map((a) => [a.id, a.name]));
  const floors = snap.floors.filter((f) => f.id !== 'outdoor');
  const shown = snap.clients.filter((c) =>
    filter === 'dulezita' ? c.important : filter === 'offline' ? !c.online : true,
  );
  const save = async (next: NetSettings['important']) => {
    setBusy(true);
    try {
      await api.saveSettings({ important: next });
      onSaved();
    } finally {
      setBusy(false);
    }
  };
  const current = () =>
    snap.clients
      .filter((c) => c.important)
      .map((c) => ({
        id: c.id,
        ...(c.expected_floor_id ? { expected_floor_id: c.expected_floor_id } : {}),
      }));
  const toggle = (id: string, on: boolean) =>
    save(on ? [...current(), { id }] : current().filter((i) => i.id !== id));
  const setFloor = (id: string, floor: string) =>
    save(
      current().map((i) => (i.id === id ? (floor ? { id, expected_floor_id: floor } : { id }) : i)),
    );
  if (!snap.clients.length)
    return (
      <EmptyState title="Žádná zařízení">
        UniFi v Home Assistantu nehlásí žádné klienty (trackery jsou vypnuté).
      </EmptyState>
    );
  return (
    <Card className="net-card" data-testid="network-devices">
      <header className="net-card-head">
        <h3>Zařízení</h3>
        <span>
          {czCount(snap.clients.filter((c) => c.online).length, 'online', 'online', 'online')} ·
          hvězdička = hlídat
        </span>
      </header>
      <div className="net-chips">
        {(
          [
            ['vse', 'Vše'],
            ['dulezita', 'Důležitá'],
            ['offline', 'Offline'],
          ] as const
        ).map(([id, label]) => (
          <Chip key={id} pressed={filter === id} look="soft" onPress={() => setFilter(id)}>
            {label}
          </Chip>
        ))}
      </div>
      <ul className="net-devices">
        {shown.map((c) => (
          <li
            key={c.id}
            data-testid="network-device"
            data-online={c.online}
            id={`network-device-${c.id}`}
            tabIndex={-1}
          >
            <span className="net-dev-dot" data-online={c.online} aria-hidden="true" />
            <span className="net-dev-copy">
              <strong>{c.label}</strong>
              <small>
                {c.online
                  ? c.wired
                    ? `kabel${c.switch_port != null ? ` · port ${c.switch_port}` : ''}`
                    : `Wi-Fi${c.ap_id ? ` · ${apName.get(c.ap_id) ?? 'bod'}` : ''}`
                  : `offline ${sinceLabel(c.since, nowS())}`}
              </small>
            </span>
            {c.online && !c.wired && <SignalBars dbm={c.signal_dbm} />}
            {c.important && floors.length > 0 && (
              <select
                className="net-select"
                aria-label={`Patro pro ${c.label}`}
                value={c.expected_floor_id ?? ''}
                disabled={busy}
                onChange={(e) => void setFloor(c.id, e.target.value)}
              >
                <option value="">kdekoli</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {floorLabel(f.name)}
                  </option>
                ))}
              </select>
            )}
            <Chip
              pressed={c.important}
              look="soft"
              disabled={busy}
              aria-label={`${c.important ? 'Nehlídat' : 'Hlídat'} ${c.label}`}
              onPressedChange={(on: boolean) => void toggle(c.id, on)}
            >
              {c.important ? '★' : '☆'}
            </Chip>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------- Switche a PoE ---------- */

function Switches({ snap }: { snap: NetSnapshot }) {
  if (!snap.switches.length)
    return <EmptyState title="Žádné switche">UniFi nehlásí žádné switche.</EmptyState>;
  return (
    <div className="net-switches">
      {snap.switches.map((sw) => {
        const share = poeShare(sw);
        const isPoeWarn = share != null && share >= 0.8;
        const poeWarnLabel = isPoeWarn ? `PoE ${Math.round(share * 100)} % rozpočtu` : undefined;
        const slow = new Set(
          snap.problems
            .filter((p) => p.rule === 'port_slow' && p.target.id.startsWith(`${sw.id}:`))
            .map((p) => Number(p.target.id.split(':').pop())),
        );
        return (
          <Card
            key={sw.id}
            className="net-card"
            data-testid="network-switch"
            id={`network-switch-${sw.id}`}
            tabIndex={-1}
          >
            <div className="net-card-head-with-icon">
              <span className="net-ap-ico" data-problem={deviceTone(sw.id, snap) ?? undefined}>
                <DeviceIcon
                  kind={deviceKind({
                    role: 'switch',
                    model: sw.model,
                    model_label: sw.model_label,
                    ports: sw.ports?.length,
                  })}
                  size={40}
                  className="net-di-hdr"
                />
                {/* Item 5: warning dot carries PoE-reason title/aria when warn state */}
                <span
                  className="net-ap-dot"
                  aria-hidden={isPoeWarn ? undefined : 'true'}
                  title={poeWarnLabel}
                  aria-label={poeWarnLabel}
                />
              </span>
              <header className="net-card-head">
                <h3>{sw.name}</h3>
                <span>{sw.model_label}</span>
              </header>
            </div>
            {share != null && sw.poe ? (
              <div
                className="net-budget"
                data-level={share >= 0.95 ? 'crit' : share >= 0.8 ? 'warn' : 'ok'}
              >
                <div className="net-budget-head">
                  <span>PoE</span>
                  <strong>{glue(`${Math.round(sw.poe.used_w)} W z ${sw.poe.budget_w} W`)}</strong>
                </div>
                <span className="net-budget-bar">
                  <span style={{ width: `${share * 100}%` }} />
                  {/* Item 7: threshold tick with accessible label */}
                  <i style={{ left: '80%' }} role="img" aria-label="limit 80 %" />
                </span>
                {/* Items 5 & 7: visible warning text below bar (not colour only) */}
                {isPoeWarn && (
                  <small className="net-budget-warn-text" data-testid="network-switch-poe-warn">
                    {poeWarnLabel}
                  </small>
                )}
                {/* Item 7: tick label always visible */}
                <small className="net-budget-tick-label">limit 80 %</small>
              </div>
            ) : !sw.poe ? (
              /* Item 6: no-PoE switch shows placeholder row so port grids align */
              <div className="net-budget-none" data-testid="network-switch-no-poe">
                <small>PoE: nepodporuje</small>
              </div>
            ) : null}
            {sw.ports.length > 0 && (
              <ul className="net-ports" aria-label="Porty">
                {sw.ports.map((p) => (
                  <li key={p.n} data-slow={slow.has(p.n) || undefined} data-testid="network-port">
                    <span>{p.n}</span>
                    {/* Item 6: null speed = no link, show explicit label */}
                    <strong>
                      {p.speed_mbps == null ? 'bez spojení' : speedLabel(p.speed_mbps)}
                    </strong>
                    <small>{p.poe_w ? `${p.poe_w.toFixed(1).replace('.', ',')} W` : ' '}</small>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------- Wi-Fi pro hosty ---------- */

function GuestWifi({
  api,
  admin,
  compact,
}: {
  api: NetworkApi;
  admin: boolean;
  compact?: boolean;
}) {
  const [qr, setQr] = useState<GuestQr | null>(null);
  const [form, setForm] = useState<{ ssid: string; password: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    api.guestQr().then(setQr, () => setQr({ configured: false, ssid: null, qr_payload: null }));
  }, [api]);
  useEffect(load, [load]);
  const startEdit = async () => {
    const s = await api.settings();
    setForm({ ssid: s.guest?.ssid ?? '', password: s.guest?.password ?? '' });
  };
  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await api.saveSettings({
        guest: form.ssid.trim()
          ? {
              ssid: form.ssid.trim(),
              password: form.password || null,
              security: form.password ? 'WPA' : 'nopass',
            }
          : null,
      });
      setForm(null);
      load();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card
      className="net-card net-guest"
      data-testid="network-guest"
      data-compact={compact || undefined}
    >
      <header className="net-card-head">
        <h3>Wi-Fi pro hosty</h3>
        <span>naskenujte fotoaparátem</span>
      </header>
      {qr?.configured && qr.qr_payload ? (
        <div className="net-guest-body">
          <QrCode
            value={qr.qr_payload}
            label={`QR kód Wi-Fi ${qr.ssid}`}
            size={compact ? 168 : 220}
          />
          <div className="net-guest-copy">
            <span className="net-stat-label">Síť</span>
            <strong data-testid="network-guest-ssid">{qr.ssid}</strong>
            <small>{qr.open ? 'bez hesla' : 'heslo je v QR kódu'}</small>
          </div>
        </div>
      ) : (
        qr && (
          <p className="net-note" data-testid="network-guest-hint">
            {admin
              ? 'Hostovská Wi-Fi zatím není nastavená. Vytvořte hostovskou síť v UniFi a sem zadejte její název a heslo – QR uvidí celá rodina i tablet v kuchyni.'
              : 'Hostovská Wi-Fi zatím není nastavená. Požádejte správce domácnosti.'}
          </p>
        )
      )}
      {admin && !form && (
        <Button size="sm" onClick={() => void startEdit()} data-testid="network-guest-edit">
          {qr?.configured ? 'Upravit' : 'Nastavit'}
        </Button>
      )}
      {admin && form && (
        <form
          className="net-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label>
            Název sítě (SSID)
            <input
              value={form.ssid}
              maxLength={32}
              onChange={(e) => setForm({ ...form, ssid: e.target.value })}
            />
          </label>
          <label>
            Heslo
            <input
              type="password"
              value={form.password}
              maxLength={63}
              autoComplete="off"
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          <div className="net-form-actions">
            <Button variant="primary" size="sm" type="submit" loading={saving}>
              Uložit
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setForm(null)}>
              Zrušit
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/* ---------- Summary (adults, kiosk) ---------- */

function SummaryView({ api }: { api: NetworkApi }) {
  const [summary, setSummary] = useState<NetSummary | null>(null);
  useEffect(() => {
    const load = () => api.summary().then(setSummary, () => setSummary(null));
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [api]);
  const problem = summary?.status === 'problem';
  return (
    <div className="net-summary-grid">
      {summary && (
        <Card
          className="hb-hero net-hero net-summary"
          tone={problem ? (summary.severity === 'critical' ? 'critical' : 'warning') : 'calm'}
          data-testid="network-summary"
          data-net-state={summary.status}
        >
          <div className="net-hero-copy">
            <Pill tone={problem ? (summary.severity === 'critical' ? 'crit' : 'warn') : 'ok'} dot>
              {problem
                ? czCount(summary.problems_count, 'problém', 'problémy', 'problémů')
                : 'Vše v pořádku'}
            </Pill>
            <h2 data-testid="network-headline">{glue(summary.headline)}</h2>
            <p>
              {summary.internet_online === false
                ? 'Internet teď nejde.'
                : problem
                  ? 'Správce domácnosti už o tom ví – detail vidí v modulu Síť.'
                  : 'Internet i Wi-Fi běží.'}
            </p>
          </div>
        </Card>
      )}
      <GuestWifi api={api} admin={false} compact />
    </div>
  );
}

/* ---------- View ---------- */

export default function NetworkView({ connection, route, kiosk }: ModuleViewProps) {
  const api = useMemo(() => getNetworkApi(connection), [connection]);
  const [role, setRole] = useState<NetRole | null>(null);
  const [tab, setTab] = useState<TabId>(() => tabFromRoute(route?.path));
  useEffect(() => {
    if (!api) return;
    void api.role().then(setRole, () => setRole('guest'));
  }, [api]);
  // A shared wall screen never gets more than the summary, even when signed in as admin.
  const admin = role === 'owner' && !kiosk;
  const { snap, error, reload } = useNetwork(api, admin);
  // „Účet: ha (z integrace UniFi)“ – username only, from the admin settings answer.
  const [account, setAccount] = useState<string | null>(null);
  const unifiStatus = snap?.unifi?.status;
  useEffect(() => {
    if (!api || !admin) return;
    api.settings().then(
      (s) => setAccount(unifiAccountLabel(s.unifi)),
      () => setAccount(null),
    );
  }, [api, admin, unifiStatus]);
  const [reveal, setReveal] = useState<string[] | null>(null);
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => {
      revealElement(...reveal);
      setReveal(null);
    }, 0);
    return () => clearTimeout(t);
  }, [reveal, tab, snap]);
  const selectTab = (next: TabId) => {
    setTab(next);
    try {
      navigateTab(next === 'prehled' ? '/network' : `/network/${next}`, next === 'prehled');
    } catch {
      /* outside HA */
    }
  };
  // Map tap: a node with a problem opens its „Co s tím“ card, otherwise the existing row/card.
  const openNode = (n: TopoNode) => {
    const problem = n.problem_ids.map(problemAnchor);
    const ref = n.ref;
    const target: [TabId, string[]] =
      ref?.kind === 'switch'
        ? ['switche', [`network-switch-${ref.id}`]]
        : ref?.kind === 'client'
          ? ['zarizeni', [`network-device-${ref.id}`]]
          : ref?.kind === 'ap'
            ? ['prehled', [`network-ap-${ref.id}`]]
            : ['prehled', []];
    const [nextTab, ids] = problem.length
      ? (['prehled', [...problem, ...target[1]]] as const)
      : target;
    selectTab(nextTab);
    setReveal([...ids]);
  };
  let body;
  if (!api)
    body = (
      <EmptyState title="Síť není k dispozici">Potřebuje připojení k Home Assistantu.</EmptyState>
    );
  else if (!role) body = null;
  else if (!admin) body = <SummaryView api={api} />;
  else if (error && !snap) body = <EmptyState title="Síť se nenačetla">{error}</EmptyState>;
  else if (!snap) body = null;
  else if (!snap.aps.length && !snap.switches.length && tab !== 'hoste')
    body = (
      <EmptyState title="UniFi nenalezeno">
        Modul čte integraci UniFi Network a ping v Home Assistantu. Přidejte je a zařízení se objeví
        samy.
      </EmptyState>
    );
  else
    body =
      tab === 'prehled' ? (
        <Overview snap={snap} api={api} admin={admin} />
      ) : tab === 'mapa' ? (
        <TopologyMap api={api} onOpen={openNode} snap={snap ?? undefined} />
      ) : tab === 'zarizeni' ? (
        <Devices snap={snap} api={api} onSaved={reload} />
      ) : tab === 'switche' ? (
        <Switches snap={snap} />
      ) : (
        <GuestWifi api={api} admin />
      );
  const source = admin && snap ? sourceModel(snap) : null;
  const sourceNote =
    source?.note && (source.tone === 'warn' || tab === 'mapa') ? source.note : null;
  return (
    <div className="net" data-testid="network-view" data-role={role ?? undefined}>
      <style>{networkStyles}</style>
      <header className="net-head">
        {/* The shell top bar shows the module name; keep the heading for screen readers only. */}
        <h1 className="hb-sr-only">Síť</h1>
        {admin && (
          <SegmentedControl
            label="Sekce"
            hideLabel
            size="sm"
            value={tab}
            options={TABS}
            onChange={selectTab}
            className="net-tabs"
          />
        )}
        {admin && snap && (
          <span className="net-updated">
            aktualizováno{' '}
            {sinceLabel(snap.updated_at, nowS()) === 'právě teď'
              ? 'teď'
              : `před ${glue(sinceLabel(snap.updated_at, nowS()))}`}
          </span>
        )}
        {source && (
          <span className="net-source" data-tone={source.tone} data-testid="network-source">
            {source.label}
          </span>
        )}
      </header>
      {sourceNote && (
        <p className="net-note net-source-note" data-testid="network-source-note">
          {glue(sourceNote)}
        </p>
      )}
      {admin && account && (tab === 'mapa' || tab === 'hoste') && (
        <p className="net-note net-source-note" data-testid="network-unifi-account">
          {account}
        </p>
      )}
      {body}
    </div>
  );
}
