/**
 * NasCard – one card per Synology NAS item in the Server module.
 *
 * Shows: name / model / DSM version / status pill; per volume: usage bar + forecast;
 * per drive: status + temperature + warnings; system facts; security / single-drive
 * info notes; 24 h CPU/RAM/net trends via the existing Trend part.
 *
 * Layout contract: placed inside `<section id="server-nas-section">` in ServerView,
 * rendered only when `snap.nas?.status !== 'off'`.
 */

import type { ServerApi } from '../api.js';
import { fmtBytes, fmtPct, fmtRate, fmtTemp, NB, volumeTone } from '../format.js';
import type { NasItem, ServerHistory } from '../types.js';
import { Bar, Trend } from './parts.js';

import { Card, Icon, Pill } from '@homebrain/ui';
import { useEffect, useState } from 'react';

const DISK_THRESHOLDS: [number, number] = [85, 95];

/** Map NAS item status to a Pill tone. */
function nasPillTone(status: NasItem['status']): 'ok' | 'warn' | 'crit' | 'neutral' {
  if (status === 'crit') return 'crit';
  if (status === 'warn') return 'warn';
  if (status === 'ok') return 'ok';
  return 'neutral';
}

/** Czech label for NAS item-level status. */
function nasStatusLabel(status: NasItem['status']): string {
  if (status === 'ok') return 'V pořádku';
  if (status === 'warn') return 'Pozor';
  if (status === 'crit') return 'Kritické';
  if (status === 'unavailable') return 'Nedostupný';
  return 'Neznámý';
}

/** Czech label for a DSM volume/drive status code (with icon prefix). */
function dsmStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'normal':
    case 'initialized':
      return '✓ v pořádku';
    case 'degraded':
      return '⚠ degradovaný';
    case 'crashed':
      return '✕ selhal';
    case 'repairing':
      return '↻ opravuje se';
    case 'initializing':
    case 'background_initializing':
      return '⟳ připravuje se';
    case 'not_initialized':
      return '– nezinicializovaný';
    case 'warning':
      return '⚠ varování';
    case 'failing':
      return '⚠ selhává';
    default:
      return status ? `neznámý stav (${status})` : 'neznámý stav';
  }
}

/** Returns true when the status code means the volume/drive is healthy. */
function dsmStatusOk(status: string | null | undefined): boolean {
  return status == null || status === 'normal' || status === 'initialized';
}

/** Strip a leading 'DSM ' prefix so we can re-add exactly one. */
const stripDsm = (v: string | null | undefined) => (v ?? '').replace(/^DSM\s+/, '');

/** Extract the main DSM version without build number: 'DSM 7.2.2-72806' → '7.2.2'. */
const dsmMainVersion = (v: string | null | undefined) => {
  const stripped = stripDsm(v);
  return stripped.split('-')[0] ?? stripped;
};

/** Hooks for NAS history (cpu, memory, net_up, net_down). */
function useNasHistory(api: ServerApi | null, serial: string | null): ServerHistory | null {
  const [history, setHistory] = useState<ServerHistory | null>(null);
  useEffect(() => {
    if (!api || !serial) return;
    let active = true;
    const accept = (data: ServerHistory) => {
      if (active) setHistory(data);
    };
    void api.history(24, { nas: serial }).then(accept, () => accept({ hours: 24, series: {} }));
    return () => {
      active = false;
    };
  }, [api, serial]);
  return history;
}

/** Show one NAS snapshot and request history for its own serial. */
export function NasCard({
  item,
  api,
  updatedAt,
  hideHeader = false,
}: {
  item: NasItem;
  api: ServerApi | null;
  updatedAt?: string;
  /** When true the built-in name/model/status header is suppressed (caller provides a section header). */
  hideHeader?: boolean;
}) {
  const history = useNasHistory(api, item.serial);

  if (item.status === 'unavailable') {
    return (
      <Card className="srv-panel srv-nas-card" data-testid="server-nas-card" data-tone="neutral">
        <div className="srv-panel-head">
          <h3 data-testid="server-nas-name">{item.model ?? item.name}</h3>
        </div>
        <p className="srv-note" data-testid="server-nas-unavailable">
          NAS nedostupný
        </p>
      </Card>
    );
  }

  const pillTone = nasPillTone(item.status);
  const dsmVersion = dsmMainVersion(item.dsm_version);
  const dsmUpdate = item.update.available ? dsmMainVersion(item.update.latest) : '';
  // Updating DSM on a degraded or failing volume risks the data: no call to action until fixed.
  const updateBlocked = item.volumes.some(
    (vol) => !dsmStatusOk(vol.status) || volumeTone(vol, DISK_THRESHOLDS) === 'crit',
  );

  return (
    <Card
      className="srv-panel srv-nas-card"
      data-testid="server-nas-card"
      data-tone={item.status === 'ok' ? undefined : pillTone}
    >
      {!hideHeader && (
        // Header – N5: title = model, subtitle = type · DSM X.Y.Z, link in header
        <header className="srv-panel-head srv-nas-head">
          <div className="srv-nas-title">
            <h3 data-testid="server-nas-name">{item.model ?? item.name}</h3>
            <span className="srv-micro" data-testid="server-nas-model">
              NAS{NB}Synology
              {dsmVersion && ` · DSM${NB}${dsmVersion}`}
            </span>
          </div>
          <div className="srv-nas-head-actions">
            <Pill tone={pillTone} dot data-testid="server-nas-status">
              {nasStatusLabel(item.status)}
            </Pill>
            {item.config_url && (
              <a
                href={item.config_url}
                target="_blank"
                rel="noopener noreferrer"
                className="srv-nas-dsm-link"
                data-testid="server-nas-dsm-link"
              >
                Otevřít DSM
              </a>
            )}
          </div>
        </header>
      )}

      {/* Volumes – volume block first (item 5) */}
      {item.volumes.length > 0 && (
        <ul className="srv-list" data-testid="server-nas-volumes">
          {item.volumes.map((vol) => {
            const tone = volumeTone(vol, DISK_THRESHOLDS);
            const statusOk = dsmStatusOk(vol.status);
            // Status chip: when volume is structurally ok but fill is high, show fill warning.
            const chipLabel =
              statusOk && (tone === 'warn' || tone === 'crit')
                ? '⚠ dochází místo'
                : dsmStatusLabel(vol.status);
            const chipClass = `srv-nas-badge srv-nas-badge--${tone === 'warn' || tone === 'crit' ? tone : 'ok'}`;
            return (
              <li
                key={vol.id}
                data-testid="server-nas-volume"
                data-tone={tone === 'warn' || tone === 'crit' ? tone : undefined}
              >
                <div className="srv-row-head">
                  <b>{vol.label}</b>
                  <span className={chipClass} data-testid="server-nas-volume-status">
                    {chipLabel}
                  </span>
                  <span className="srv-row-val">
                    zaplněno{NB}
                    {fmtPct(vol.percent)}
                  </span>
                </div>
                {/* Bar takes full row width; forecast on its own line below */}
                <Bar value={vol.percent ?? 0} tone={tone} label={`Zaplnění ${vol.label}`} />
                {vol.forecast && vol.forecast.days_to_full != null && (
                  <span
                    className="srv-nas-forecast-inline"
                    data-testid="server-nas-forecast"
                    data-tone="warn"
                  >
                    plný za ~{Math.round(vol.forecast.days_to_full)}
                    {NB}dní
                  </span>
                )}
                {/* N4: Capacity line without average temperature */}
                <small>
                  Využito{NB}
                  {fmtBytes(vol.used_bytes, 2)} z{NB}
                  {fmtBytes(vol.total_bytes, 2)}
                </small>
                {vol.forecast &&
                  vol.forecast.days_to_full == null &&
                  vol.forecast.growth_bpd > 0 && (
                    <small data-testid="server-nas-growth">
                      Roste o {fmtBytes(vol.forecast.growth_bpd)}/den
                    </small>
                  )}
              </li>
            );
          })}
        </ul>
      )}

      {/* DSM update notice: directly under the volume block, above the disks (item 2) */}
      {dsmUpdate &&
        (updateBlocked ? (
          <span
            className="srv-micro srv-nas-update"
            data-testid="server-nas-update"
            data-blocked=""
          >
            Aktualizace DSM až po opravě svazku
          </span>
        ) : (
          <p className="srv-nas-update-row" data-testid="server-nas-update">
            <Icon name="info" size={14} aria-hidden={true} />
            Aktualizace DSM{NB}
            {dsmUpdate} k dispozici
          </p>
        ))}

      {/* Drive status and temperature, plus the action for a failed drive. */}
      {item.drives.length > 0 && (
        <ul className="srv-list srv-nas-drives" data-testid="server-nas-drives">
          {item.drives.map((drv) => {
            const crashed = drv.status === 'crashed';
            const statusOk = dsmStatusOk(drv.status);
            const drvWarn =
              drv.bad_sectors || drv.life_low || (drv.smart != null && drv.smart !== 'normal');
            return (
              <li
                key={drv.id}
                data-testid="server-nas-drive"
                data-tone={!statusOk ? 'crit' : drvWarn ? 'warn' : undefined}
                data-failed={crashed || undefined}
              >
                <div className="srv-row-head">
                  <b>{drv.label}</b>
                  <span
                    className={`srv-nas-badge${statusOk ? ' srv-nas-badge--ok' : ' srv-nas-badge--crit'}`}
                    data-testid="server-nas-drive-status"
                  >
                    {dsmStatusLabel(drv.status)}
                  </span>

                  <span
                    className="srv-micro srv-nas-drive-temp"
                    data-testid="server-nas-drive-temp"
                  >
                    {!statusOk ? '' : drv.temp_c != null ? `· ${fmtTemp(drv.temp_c)}` : ''}
                  </span>
                </div>
                {crashed && <small className="srv-nas-drive-action">vyměňte disk</small>}
                {drvWarn && (
                  <div className="srv-nas-warnings" data-testid="server-nas-drive-warnings">
                    {drv.bad_sectors && <span className="srv-nas-warning">⚠ vadné sektory</span>}
                    {drv.life_low && <span className="srv-nas-warning">⚠ nízká životnost</span>}
                    {drv.smart != null && drv.smart !== 'normal' && (
                      <span className="srv-nas-warning">⚠ S.M.A.R.T.: {drv.smart}</span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* System facts – N7: 'Procesor', 'Paměť'; network: download first, no '·' */}
      <dl
        className="srv-nas-facts"
        data-testid="server-nas-facts"
        data-count={
          [
            item.temperature_c,
            item.cpu_percent,
            item.memory_percent,
            item.net_up_bps ?? item.net_down_bps,
          ].filter((v) => v != null).length
        }
      >
        {item.temperature_c != null && (
          <div>
            <dt>Teplota systému</dt>
            <dd data-testid="server-nas-temp">{fmtTemp(item.temperature_c)}</dd>
          </div>
        )}
        {item.cpu_percent != null && (
          <div>
            <dt>Procesor</dt>
            <dd data-testid="server-nas-cpu">{fmtPct(item.cpu_percent)}</dd>
          </div>
        )}
        {item.memory_percent != null && (
          <div>
            <dt>Paměť</dt>
            <dd data-testid="server-nas-ram">{fmtPct(item.memory_percent)}</dd>
          </div>
        )}
        {(item.net_up_bps != null || item.net_down_bps != null) && (
          <div>
            <dt>Síť</dt>
            <dd data-testid="server-nas-net">
              {/* N7: download first, no '·' between (use line-break-safe spans) */}
              <span style={{ whiteSpace: 'nowrap' }}>
                <span aria-label="příjem">↓</span>
                {NB}
                {fmtRate(item.net_down_bps)}
              </span>
              {'  '}
              <span style={{ whiteSpace: 'nowrap' }}>
                <span aria-label="odesílání">↑</span>
                {NB}
                {fmtRate(item.net_up_bps)}
              </span>
            </dd>
          </div>
        )}
        {/* Uptime shown in the section header meta (NasSection), not duplicated here. */}
      </dl>

      {item.serial && (
        <div className="srv-nas-trends" data-testid="server-nas-trends">
          <section className="srv-nas-chart">
            <Trend
              history={history}
              metrics={[{ series: 'cpu', current: item.cpu_percent }]}
              format={fmtPct}
              title="Procesor NAS"
              testId="server-nas-trend-cpu"
              updatedAt={updatedAt}
              showTitle
            />
          </section>
          <section className="srv-nas-chart">
            <Trend
              history={history}
              metrics={[{ series: 'memory', current: item.memory_percent }]}
              format={fmtPct}
              title="Paměť NAS"
              testId="server-nas-trend-memory"
              updatedAt={updatedAt}
              showTitle
            />
          </section>
          <section className="srv-nas-chart">
            <Trend
              history={history}
              metrics={[
                { series: 'net_down', current: item.net_down_bps, label: 'stahování', short: '↓' },
                { series: 'net_up', current: item.net_up_bps, label: 'odesílání', short: '↑' },
              ]}
              format={fmtRate}
              title="Síť NAS"
              testId="server-nas-trend-net"
              updatedAt={updatedAt}
              showTitle
            />
          </section>
        </div>
      )}

      {/* Info: security problem */}
      {item.security.problem && (
        <p className="srv-note srv-nas-note--warn" data-testid="server-nas-security-warn">
          ⚠ Bezpečnostní kontrola DSM hlásí problém
        </p>
      )}

      {/* Info: single drive – neutral, does not turn hero amber */}
      {item.single_drive && (
        <p className="srv-note" data-testid="server-nas-single-drive">
          Jeden disk: data nemají kopii na druhém disku
        </p>
      )}

      {/* Info: recently restarted */}
      {item.recently_restarted && (
        <p className="srv-note" data-testid="server-nas-restarted">
          NAS byl nedávno restartován
        </p>
      )}
    </Card>
  );
}
