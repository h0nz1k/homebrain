import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { Card, DeviceIcon, Pill, czCount } from '@homebrain/ui';
import type { NetworkApi } from '../api.js';
import {
  fmtGb,
  fmtMbps,
  fmtMiB,
  gatewayLoadLevel,
  gatewayUptimeLabel,
  glue,
  localTimeHM,
  outagesDurationLabel,
  sinceIso,
} from '../format.js';
import type { GatewayHistory, GatewaySnapshot } from '../types.js';
import { GwChart } from './GwChart.js';
import { gatewayChartOutages } from './gatewayChartOutages.js';

const NBSP = '\u00a0';
const nowS = () => Date.now() / 1000;

/** Load 24h gateway history; refresh every 5 minutes. */
function useGatewayHistory(api: NetworkApi) {
  const [history, setHistory] = useState<GatewayHistory | null>(null);
  const load = useCallback(() => {
    api.gatewayHistory(24).then(setHistory, () => setHistory({ hours: 24, series: {} }));
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => clearInterval(t);
  }, [load]);
  return history;
}

const MOBILE_QUERY = '(max-width: 600px)';

/** True on phones (≤ 600 px), where the four charts fold into „Grafy za 24 h“. */
function useMobile(): boolean {
  const query = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_QUERY).matches
      : false;
  const [mobile, setMobile] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return mobile;
}

/** Format chart values in their display units, retaining decimals for small values. */
function chartValue(value: number, unit: 'ms' | 'Mbit/s'): string {
  return `${value.toLocaleString('cs-CZ', { maximumFractionDigits: value < 10 ? 2 : 1 })}${NBSP}${unit}`;
}

/** Latency in whole milliseconds, with one decimal below 10 ms. */
function latencyLabel(ms: number): string {
  return `${ms.toLocaleString('cs-CZ', { maximumFractionDigits: ms < 10 ? 1 : 0 })}${NBSP}ms`;
}

/** Recover a tariff estimate for older snapshots with a usable live utilization. */
function legacyTariffMbps(bps?: number | null, pct?: number | null): number | undefined {
  return bps != null && pct != null && pct > 0
    ? Math.round(bps / (pct / 100) / 1_000_000)
    : undefined;
}

/**
 * Phones only: a native „Grafy za 24 h“ disclosure around the charts, open when the gateway
 * has a problem. Desktop renders the charts as they are, always shown.
 */
function ChartsFold({
  mobile,
  open,
  children,
}: {
  mobile: boolean;
  open: boolean;
  children: ReactNode;
}) {
  if (!mobile) return <>{children}</>;
  return (
    <details className="gw-charts-fold" open={open} data-testid="gateway-charts-fold">
      <summary>
        Grafy za{NBSP}24{NBSP}h
      </summary>
      {children}
    </details>
  );
}

/**
 * Internetová brána card: router reachability, internet status, WAN speeds, outages,
 * speedtest, monthly traffic and router facts. Shown admin-only; hidden when configured=false.
 *
 * Problems are only shown as compact pill notes here — the full NetProblem cards live in
 * the Overview section (they were merged into snap.problems on the backend).
 *
 * When `suppressProblems` is true (the page hero already shows the top gateway problem),
 * the duplicate problem headline is hidden; only the status pill + rows are shown.
 */
export function GatewayCard({
  gateway,
  api,
  admin,
  suppressProblems = false,
}: {
  gateway: GatewaySnapshot;
  api: NetworkApi;
  admin: boolean;
  suppressProblems?: boolean;
}) {
  const history = useGatewayHistory(api);
  const mobile = useMobile();
  const factsHeadingId = useId();
  const now = nowS();

  const statusTone =
    gateway.status === 'crit'
      ? ('critical' as const)
      : gateway.status === 'warn'
        ? ('warning' as const)
        : gateway.status === 'ok'
          ? ('calm' as const)
          : ('notice' as const);

  const pillTone =
    gateway.status === 'crit'
      ? ('crit' as const)
      : gateway.status === 'warn'
        ? ('warn' as const)
        : ('ok' as const);

  const statusLabel =
    gateway.status === 'crit'
      ? 'Problém'
      : gateway.status === 'warn'
        ? 'Upozornění'
        : gateway.status === 'ok'
          ? 'V pořádku'
          : 'Neznámý stav';

  const outages = gateway.outages;
  const speedtest = gateway.speedtest;
  const inet = gateway.internet;

  // WAN utilization is only meaningful while the internet link is up.
  const internetDown = inet?.reachable === false;
  const wanHighUtil =
    !internetDown &&
    ((gateway.wan_down_pct != null && gateway.wan_down_pct >= 90) ||
      (gateway.wan_up_pct != null && gateway.wan_up_pct >= 90));

  const routerSlow = gateway.reachable && gateway.status === 'warn';
  const routerLatency = gateway.latency_ms?.toLocaleString('cs-CZ', {
    maximumFractionDigits: gateway.latency_ms < 10 ? 1 : 0,
  });
  // A slow router with a healthy internet path: say the slowness is only the router itself.
  const healthyInternetMs =
    inet?.reachable === true &&
    inet.latency_ms != null &&
    (inet.latency_warn_ms == null || inet.latency_ms <= inet.latency_warn_ms)
      ? inet.latency_ms
      : null;
  const routerOnlySlowInternetMs = routerSlow && routerLatency != null ? healthyInternetMs : null;
  // The generic default names add nothing next to the „Router“ label.
  const routerHost = ['Brána', 'Router'].includes(gateway.name) ? null : gateway.name;
  const routerSlowSince =
    routerSlow && gateway.router_latency_high_since
      ? localTimeHM(Date.parse(gateway.router_latency_high_since) / 1000)
      : null;

  const downTariff =
    gateway.plan_down_mbps ?? legacyTariffMbps(gateway.wan_down_bps, gateway.wan_down_pct);
  const upTariff = gateway.plan_up_mbps ?? legacyTariffMbps(gateway.wan_up_bps, gateway.wan_up_pct);

  const chartOutages = gatewayChartOutages(
    outages,
    history?.series.internet_latency ?? [],
    internetDown,
    now,
  );
  // Keep the legend on the last chart that can show outages.
  const legendChart = history?.series.internet_latency?.length
    ? 'internet-latency'
    : history?.series.wan_up?.length
      ? 'wan-up'
      : 'wan-down';

  // Speedtest: show muted prefix when it was run before an ongoing outage
  const speedtestBeforeOutage =
    outages?.ongoing &&
    outages.last_start != null &&
    speedtest?.at != null &&
    Date.parse(speedtest.at) / 1000 < outages.last_start;

  // Phones: the charts start open only when there is something to look at.
  const chartsOpen =
    gateway.status !== 'ok' || internetDown || (outages != null && outages.count_24h > 0);

  // Ongoing outage duration label
  const ongoingDuration =
    outages?.ongoing && outages.last_start != null
      ? outagesDurationLabel(now - outages.last_start)
      : null;

  return (
    <Card
      className="net-card gw-card"
      tone={statusTone}
      data-testid="gateway-card"
      data-gw-status={gateway.status}
    >
      {/* Header row */}
      <header className="net-card-head gw-header">
        <div className="net-card-head-with-icon">
          <DeviceIcon kind="router" size={40} className="net-di-hdr" />
          <header className="net-card-head">
            <h3>Internetová brána</h3>
            <div className="gw-pills">
              <Pill tone={pillTone} dot data-testid="gateway-status-pill">
                {statusLabel}
              </Pill>
            </div>
          </header>
        </div>
      </header>

      {/* Problem notes – hidden when the page hero already shows the top gateway problem */}
      {!suppressProblems && gateway.problems.length > 0 && (
        <ul className="gw-problems" aria-label="Problémy brány">
          {gateway.problems.map((p, i) => (
            <li
              key={i}
              className="gw-problem"
              data-level={p.level}
              data-testid="gateway-problem-note"
            >
              <span aria-hidden="true">
                {p.level === 'crit' ? '✗' : p.level === 'warn' ? '⚠' : 'ℹ'}
              </span>
              {glue(p.text)}
            </li>
          ))}
        </ul>
      )}

      {/* Status rows */}
      <div className="gw-rows" data-testid="gateway-rows">
        {/* Gateway reachability */}
        <div className="gw-row">
          <span className="gw-row-label">
            Router
            {routerHost && (
              <small className="gw-row-host" data-testid="gateway-router-host">
                {routerHost}
              </small>
            )}
          </span>
          <span
            className="gw-row-value"
            data-ok={(gateway.reachable && !routerSlow) || undefined}
            data-warn={routerSlow || undefined}
            data-testid="gateway-reachable"
          >
            <span aria-hidden="true">{gateway.reachable ? (routerSlow ? '⚠' : '✓') : '✗'}</span>
            {gateway.reachable ? (routerSlow ? 'Pomalá odezva' : 'Dostupný') : 'Nedostupný'}
            {gateway.reachable && routerLatency != null && (
              <span className={routerSlow ? 'gw-router-warning-detail' : 'gw-row-inline-detail'}>
                {routerSlow
                  ? ` · ${routerLatency}${NBSP}ms${gateway.latency_warn_ms == null ? '' : ` (limit ${chartValue(gateway.latency_warn_ms, 'ms')})`}${routerSlowSince ? ` · od${NBSP}${routerSlowSince}` : ''}`
                  : `odezva routeru ${routerLatency}${NBSP}ms`}
              </span>
            )}
            {gateway.reachable &&
              gateway.packet_loss_pct != null &&
              gateway.packet_loss_pct > 0 && (
                <span className="gw-row-inline-detail">
                  {`ztráta ${gateway.packet_loss_pct}${NBSP}%`}
                </span>
              )}
          </span>
          {routerOnlySlowInternetMs != null && (
            <p className="gw-row-note" data-testid="gateway-router-only-slow">
              {`Provoz do internetu přes router běží normálně (${latencyLabel(routerOnlySlowInternetMs)}) – pomalu odpovídá jen samotný router.`}
            </p>
          )}
        </div>

        {/* Internet reachability */}
        {inet != null && (
          <div className="gw-row">
            <span className="gw-row-label">Internet</span>
            <span
              className="gw-row-value"
              data-ok={inet.reachable || undefined}
              data-testid="gateway-internet-reachable"
            >
              <span aria-hidden="true">{inet.reachable ? '✓' : '✗'}</span>
              {inet.reachable ? 'Funguje' : 'Nefunguje'}
              {inet.reachable && inet.latency_ms != null && (
                <span className="gw-row-inline-detail">
                  {`odezva internetu ${latencyLabel(inet.latency_ms)}`}
                </span>
              )}
            </span>
          </div>
        )}

        {/* Live WAN traffic and link state */}
        {(internetDown || gateway.wan_down_bps != null || gateway.wan_up_bps != null) && (
          <div className="gw-row gw-row-wan">
            <span className="gw-row-label">Provoz teď</span>
            <span
              className="gw-row-value"
              data-testid="gateway-wan"
              data-wan-warn={wanHighUtil || undefined}
              data-wan-down={internetDown || undefined}
            >
              {internetDown ? (
                <span>bez spojení</span>
              ) : (
                <>
                  {gateway.wan_down_bps != null && (
                    <span className="gw-wan-speed">
                      ↓{NBSP}
                      {fmtMbps(gateway.wan_down_bps)}
                      {gateway.wan_down_pct != null
                        ? `${NBSP}(${Math.round(gateway.wan_down_pct)}${NBSP}% tarifu)`
                        : ''}
                    </span>
                  )}
                  {gateway.wan_up_bps != null && (
                    <span className="gw-wan-speed">
                      ↑{NBSP}
                      {fmtMbps(gateway.wan_up_bps)}
                      {gateway.wan_up_pct != null
                        ? `${NBSP}(${Math.round(gateway.wan_up_pct)}${NBSP}% tarifu)`
                        : ''}
                    </span>
                  )}
                </>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Outage statistics */}
      {outages != null && (
        <div className="gw-outages" data-testid="gateway-outages">
          {/* Ongoing outage: clock time + duration */}
          {outages.ongoing && outages.last_start != null && (
            <div className="gw-ongoing" data-testid="gateway-ongoing-outage">
              Probíhá výpadek od{NBSP}
              {localTimeHM(outages.last_start)}
              {ongoingDuration && `${NBSP}(${ongoingDuration})`}
            </div>
          )}
          <div className="gw-avail">
            <span className="gw-stat-label gw-nowrap">
              Dostupnost za{NBSP}7{NBSP}dní
            </span>
            <strong data-testid="gateway-availability">
              {outages.availability_7d_pct.toLocaleString('cs-CZ', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
              {NBSP}%
            </strong>
          </div>
          {/* Outage counts: single line when zero; otherwise chips joined with · */}
          <div className="gw-outage-counts">
            {outages.count_24h === 0 && outages.count_7d === 0 ? (
              <span className="gw-chip">Bez výpadků</span>
            ) : (
              <>
                <span className="gw-chip">
                  {czCount(outages.count_24h, 'výpadek', 'výpadky', 'výpadků')} za{NBSP}24{NBSP}h
                  {outages.ongoing ? ` (včetně probíhajícího)` : ''}
                </span>
                <span className="gw-chip">·</span>
                <span className="gw-chip">
                  {czCount(outages.count_7d, 'výpadek', 'výpadky', 'výpadků')} za{NBSP}7{NBSP}dní
                </span>
                {outages.longest_s_7d != null && outages.longest_s_7d > 0 && (
                  <>
                    <span className="gw-chip">·</span>
                    <span className="gw-chip">
                      nejdelší{NBSP}
                      {outagesDurationLabel(outages.longest_s_7d)}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {history && (
        <ChartsFold mobile={mobile} open={chartsOpen}>
          <div className="gw-trends">
            {history.series.wan_down?.length || history.series.wan_up?.length ? (
              <div className="gw-trend-group" data-testid="gateway-trend-wan">
                {!!history.series.wan_down?.length && (
                  <GwChart
                    title="Stahování"
                    outages={chartOutages}
                    now={now}
                    points={history.series.wan_down.map(([ts, value]) => [
                      ts,
                      (value * (gateway.wan_down_history_bps_factor ?? 1)) / 1_000_000,
                    ])}
                    current={
                      internetDown || gateway.wan_down_bps == null
                        ? null
                        : gateway.wan_down_bps / 1_000_000
                    }
                    format={(value) => chartValue(value, 'Mbit/s')}
                    reference={
                      downTariff == null ? undefined : { kind: 'tarif', value: downTariff }
                    }
                    showOutageLegend={legendChart === 'wan-down'}
                    testId="gateway-chart-wan-down"
                  />
                )}
                {!!history.series.wan_up?.length && (
                  <GwChart
                    title="Odesílání"
                    outages={chartOutages}
                    now={now}
                    points={history.series.wan_up.map(([ts, value]) => [
                      ts,
                      (value * (gateway.wan_up_history_bps_factor ?? 1)) / 1_000_000,
                    ])}
                    current={
                      internetDown || gateway.wan_up_bps == null
                        ? null
                        : gateway.wan_up_bps / 1_000_000
                    }
                    format={(value) => chartValue(value, 'Mbit/s')}
                    reference={upTariff == null ? undefined : { kind: 'tarif', value: upTariff }}
                    showOutageLegend={legendChart === 'wan-up'}
                    testId="gateway-chart-wan-up"
                  />
                )}
              </div>
            ) : null}
            {history.series.latency?.length || history.series.internet_latency?.length ? (
              <div className="gw-trend-group" data-testid="gateway-trend-latency">
                {!!history.series.latency?.length && (
                  <GwChart
                    title="Odezva routeru"
                    outages={chartOutages}
                    hideSamplesInOutages={false}
                    now={now}
                    points={history.series.latency}
                    current={gateway.reachable ? gateway.latency_ms : null}
                    format={(value) => chartValue(value, 'ms')}
                    reference={
                      gateway.latency_warn_ms == null
                        ? undefined
                        : { kind: 'limit', value: gateway.latency_warn_ms }
                    }
                    testId="gateway-chart-latency"
                  />
                )}
                {!!history.series.internet_latency?.length && (
                  <GwChart
                    title="Odezva internetu"
                    outages={chartOutages}
                    now={now}
                    points={history.series.internet_latency.filter(([, value]) => value > 0)}
                    current={inet?.reachable ? inet.latency_ms : null}
                    format={(value) => chartValue(value, 'ms')}
                    reference={
                      inet?.latency_warn_ms == null
                        ? undefined
                        : { kind: 'limit', value: inet.latency_warn_ms }
                    }
                    showOutageLegend={legendChart === 'internet-latency'}
                    testId="gateway-chart-internet-latency"
                  />
                )}
              </div>
            ) : null}
          </div>
        </ChartsFold>
      )}

      {/* Monthly traffic */}
      {(gateway.month_in_bytes != null || gateway.month_out_bytes != null) && (
        <div className="gw-speedtest gw-month" data-testid="gateway-month">
          <span className="gw-stat-label">Přeneseno tento měsíc</span>
          <span className="gw-speedtest-items">
            {gateway.month_in_bytes != null && (
              <span className="gw-nowrap">{`↓${NBSP}${fmtGb(gateway.month_in_bytes)}`}</span>
            )}
            {gateway.month_in_bytes != null && gateway.month_out_bytes != null && (
              <span aria-hidden="true">·</span>
            )}
            {gateway.month_out_bytes != null && (
              <span className="gw-nowrap">{`↑${NBSP}${fmtGb(gateway.month_out_bytes)}`}</span>
            )}
          </span>
        </div>
      )}

      {/* Speedtest – muted label when it predates an ongoing outage */}
      {speedtest != null && (
        <div
          className="gw-speedtest"
          data-testid="gateway-speedtest"
          data-muted={speedtestBeforeOutage || undefined}
        >
          <span className="gw-stat-label">
            Test rychlosti linky{speedtestBeforeOutage && ' (před výpadkem)'}
          </span>
          <span className="gw-speedtest-items">
            <span className="gw-nowrap">
              ↓{NBSP}
              {fmtMbps(speedtest.down_bps)}
            </span>
            <span className="gw-nowrap">
              ↑{NBSP}
              {fmtMbps(speedtest.up_bps)}
            </span>
            <span className="gw-nowrap">{glue(`odezva při testu ${speedtest.ping_ms} ms`)}</span>
            {sinceIso(speedtest.at) && (
              <small className="gw-speedtest-age gw-nowrap">{sinceIso(speedtest.at)}</small>
            )}
          </span>
        </div>
      )}

      {/* Router facts + public IP */}
      {(gateway.uptime_s != null ||
        gateway.memory_free_bytes != null ||
        gateway.load != null ||
        (admin && inet?.public_ip)) && (
        <section className="gw-facts-block" aria-labelledby={factsHeadingId}>
          <h4 className="gw-facts-title" id={factsHeadingId} data-testid="gateway-facts-title">
            Router
          </h4>
          <dl className="gw-facts" data-testid="gateway-facts">
            {gateway.uptime_s != null && gatewayUptimeLabel(gateway.uptime_s) != null && (
              <>
                <dt>Doba běhu</dt>
                <dd>{glue(gatewayUptimeLabel(gateway.uptime_s)!)}</dd>
              </>
            )}
            {gateway.memory_free_bytes != null && (
              <>
                <dt>Volná paměť</dt>
                <dd>{fmtMiB(gateway.memory_free_bytes)}</dd>
              </>
            )}
            {gateway.load != null && (
              <>
                <dt>Průměrná zátěž</dt>
                <dd>
                  {gateway.load.toLocaleString('cs-CZ', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  {` · ${gatewayLoadLevel(gateway.load)}`}
                </dd>
              </>
            )}
            {admin && inet?.public_ip && (
              <>
                <dt>Veřejná IP</dt>
                <dd data-testid="gateway-public-ip">
                  <code>{inet.public_ip}</code>
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
    </Card>
  );
}
