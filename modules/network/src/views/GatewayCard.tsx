import { useCallback, useEffect, useState } from 'react';
import { Card, Pill, Sparkline, czCount } from '@homebrain/ui';
import type { NetworkApi } from '../api.js';
import {
  fmtGb,
  fmtMbps,
  fmtMiB,
  gatewayUptimeLabel,
  glue,
  localTimeHM,
  outagesDurationLabel,
  seriesMaxGw,
  sinceIso,
  smoothSeriesGw,
} from '../format.js';
import type { GatewayHistory, GatewaySnapshot } from '../types.js';

const NBSP = '\u00a0';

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

/** Mini sparkline with a 24h label and max value. */
function GwTrend({
  history,
  seriesKey,
  format,
  current,
  testId,
}: {
  history: GatewayHistory | null;
  seriesKey: keyof GatewayHistory['series'];
  format: (v: number) => string;
  current?: number | null;
  testId: string;
}) {
  const raw = (history?.series[seriesKey] ?? []).map(([, v]) => v);
  const values = smoothSeriesGw(raw);
  const peak = seriesMaxGw(raw, current);
  if (!history) return <span className="gw-trend" data-empty="" aria-hidden="true" />;
  if (values.length < 2)
    return (
      <span className="gw-trend" data-empty="">
        <small>Historie zatím není</small>
      </span>
    );
  return (
    <span className="gw-trend" data-testid={testId}>
      <Sparkline values={values} width={240} height={36} area />
      <small>
        <span>24{NBSP}h</span>
        <span>
          max{NBSP}
          {peak == null ? '–' : format(peak)}
        </span>
      </small>
    </span>
  );
}

/**
 * Internetová brána card: router reachability, internet status, WAN speeds, outages,
 * speedtest, monthly traffic and router facts. Shown admin-only; hidden when configured=false.
 *
 * Problems are only shown as compact pill notes here — the full NetProblem cards live in
 * the Overview section (they were merged into snap.problems on the backend).
 */
export function GatewayCard({
  gateway,
  api,
  admin,
}: {
  gateway: GatewaySnapshot;
  api: NetworkApi;
  admin: boolean;
}) {
  const history = useGatewayHistory(api);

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

  return (
    <Card
      className="net-card gw-card"
      tone={statusTone}
      data-testid="gateway-card"
      data-gw-status={gateway.status}
    >
      {/* Header row */}
      <header className="net-card-head gw-header">
        <h3>Internetová brána</h3>
        <div className="gw-pills">
          <Pill tone={pillTone} dot data-testid="gateway-status-pill">
            {statusLabel}
          </Pill>
        </div>
      </header>

      {/* Problem notes */}
      {gateway.problems.length > 0 && (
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
          <span className="gw-row-label">{glue(`Brána (${gateway.name})`)}</span>
          <span
            className="gw-row-value"
            data-ok={gateway.reachable || undefined}
            data-testid="gateway-reachable"
          >
            <span aria-hidden="true">{gateway.reachable ? '✓' : '✗'}</span>
            {gateway.reachable ? 'Dostupná' : 'Nedostupná'}
          </span>
          {gateway.reachable && (
            <span className="gw-row-detail">
              {gateway.latency_ms != null &&
                `${glue(`latence ${gateway.latency_ms.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}${NBSP}ms`)}`}
              {gateway.packet_loss_pct != null &&
                gateway.packet_loss_pct > 0 &&
                ` · ${glue(`ztráta ${gateway.packet_loss_pct}${NBSP}%`)}`}
            </span>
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
            </span>
            {inet.reachable && inet.latency_ms != null && (
              <span className="gw-row-detail">
                {glue(
                  `latence ${inet.latency_ms.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}${NBSP}ms`,
                )}
              </span>
            )}
          </div>
        )}

        {/* WAN speeds */}
        {(gateway.wan_down_bps != null || gateway.wan_up_bps != null) && (
          <div className="gw-row gw-row-wan">
            <span className="gw-row-label">WAN</span>
            <span className="gw-row-value" data-testid="gateway-wan">
              {gateway.wan_down_bps != null && (
                <span>
                  ↓{NBSP}
                  {fmtMbps(gateway.wan_down_bps)}
                  {gateway.wan_down_pct != null
                    ? `${NBSP}(${Math.round(gateway.wan_down_pct)}${NBSP}%)`
                    : ''}
                </span>
              )}
              {gateway.wan_up_bps != null && (
                <span>
                  ↑{NBSP}
                  {fmtMbps(gateway.wan_up_bps)}
                  {gateway.wan_up_pct != null
                    ? `${NBSP}(${Math.round(gateway.wan_up_pct)}${NBSP}%)`
                    : ''}
                </span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Outage statistics */}
      {outages != null && (
        <div className="gw-outages" data-testid="gateway-outages">
          <div className="gw-avail">
            <span className="gw-stat-label">Dostupnost 7{NBSP}dní</span>
            <strong data-testid="gateway-availability">
              {outages.availability_7d_pct.toLocaleString('cs-CZ', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
              {NBSP}%
            </strong>
          </div>
          <div className="gw-outage-counts">
            {czCount(outages.count_24h, 'výpadek', 'výpadky', 'výpadků')} dnes
            {' · '}
            {czCount(outages.count_7d, 'výpadek', 'výpadky', 'výpadků')} 7{NBSP}dní
            {outages.longest_s_7d != null && outages.longest_s_7d > 0 && (
              <>
                {' '}
                · nejdelší{NBSP}
                {outagesDurationLabel(outages.longest_s_7d)}
              </>
            )}
          </div>
          {outages.ongoing && outages.last_start != null && (
            <div className="gw-ongoing" data-testid="gateway-ongoing-outage">
              Probíhající výpadek od{NBSP}
              {localTimeHM(outages.last_start)}
            </div>
          )}
        </div>
      )}

      {/* Trend charts */}
      <div className="gw-trends">
        {history?.series.wan_down?.length || history?.series.wan_up?.length ? (
          <div className="gw-trend-group" data-testid="gateway-trend-wan">
            <span className="gw-stat-label">WAN 24{NBSP}h</span>
            <GwTrend
              history={history}
              seriesKey="wan_down"
              format={fmtMbps}
              current={gateway.wan_down_bps}
              testId="gateway-sparkline-wan-down"
            />
            <GwTrend
              history={history}
              seriesKey="wan_up"
              format={fmtMbps}
              current={gateway.wan_up_bps}
              testId="gateway-sparkline-wan-up"
            />
          </div>
        ) : null}
        {history?.series.latency?.length || history?.series.internet_latency?.length ? (
          <div className="gw-trend-group" data-testid="gateway-trend-latency">
            <span className="gw-stat-label">Latence 24{NBSP}h</span>
            {history?.series.latency?.length ? (
              <GwTrend
                history={history}
                seriesKey="latency"
                format={(v) =>
                  `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}${NBSP}ms`
                }
                current={gateway.latency_ms}
                testId="gateway-sparkline-latency"
              />
            ) : null}
            {history?.series.internet_latency?.length ? (
              <GwTrend
                history={history}
                seriesKey="internet_latency"
                format={(v) =>
                  `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })}${NBSP}ms`
                }
                current={inet?.latency_ms}
                testId="gateway-sparkline-internet-latency"
              />
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Monthly traffic */}
      {(gateway.month_in_bytes != null || gateway.month_out_bytes != null) && (
        <p className="gw-month" data-testid="gateway-month">
          {glue(
            `Tento měsíc staženo${NBSP}${fmtGb(gateway.month_in_bytes)}, odesláno${NBSP}${fmtGb(gateway.month_out_bytes)}`,
          )}
        </p>
      )}

      {/* Speedtest */}
      {speedtest != null && (
        <div className="gw-speedtest" data-testid="gateway-speedtest">
          <span className="gw-stat-label">Test rychlosti</span>
          <span>
            {glue(
              `↓${NBSP}${fmtMbps(speedtest.down_bps)} · ↑${NBSP}${fmtMbps(speedtest.up_bps)} · odezva${NBSP}${speedtest.ping_ms}${NBSP}ms`,
            )}
            {sinceIso(speedtest.at) && (
              <small className="gw-speedtest-age"> · {sinceIso(speedtest.at)}</small>
            )}
          </span>
        </div>
      )}

      {/* Router facts */}
      {(gateway.uptime_s != null || gateway.memory_free_bytes != null || gateway.load != null) && (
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
              <dt>Zátěž</dt>
              <dd>
                {gateway.load.toLocaleString('cs-CZ', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </dd>
            </>
          )}
        </dl>
      )}

      {/* Public IP – admin only, shown small */}
      {admin && inet?.public_ip && (
        <p className="gw-public-ip" data-testid="gateway-public-ip">
          Veřejná IP:{NBSP}
          <code>{inet.public_ip}</code>
        </p>
      )}
    </Card>
  );
}
