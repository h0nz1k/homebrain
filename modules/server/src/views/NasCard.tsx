/**
 * NasCard – one card per Synology NAS item in the Server module.
 *
 * Shows: name / model / DSM version / status pill; per volume: usage bar + forecast;
 * per drive: status + temperature + warnings; system facts; security / update / single-drive
 * info notes; 24 h CPU/RAM/net trends via the existing Trend part.
 *
 * Layout contract: placed inside `<section id="server-nas-section">` in ServerView,
 * rendered only when `snap.nas?.status !== 'off'`.
 */

import type { ServerApi } from '../api.js';
import { barTone, fmtBytes, fmtPct, fmtRate, fmtTemp, uptimeSecondsLabel } from '../format.js';
import type { NasItem, ServerHistory } from '../types.js';
import { Bar, Trend } from './parts.js';

import { Card, Pill } from '@homebrain/ui';
import { useCallback, useEffect, useState } from 'react';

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

/** Hooks for NAS history (cpu, memory, net_up, net_down). */
function useNasHistory(api: ServerApi | null, serial: string | null): ServerHistory | null {
  const [history, setHistory] = useState<ServerHistory | null>(null);
  const load = useCallback(() => {
    if (!api || !serial) return;
    api.history(24, { nas: serial }).then(setHistory, () => setHistory({ hours: 24, series: {} }));
  }, [api, serial]);
  useEffect(() => {
    load();
  }, [load]);
  return history;
}

/** Strip a leading 'DSM ' prefix so we can re-add exactly one. */
const stripDsm = (v: string | null | undefined) => (v ?? '').replace(/^DSM\s+/, '');

export function NasCard({ item, api }: { item: NasItem; api: ServerApi | null }) {
  const history = useNasHistory(api, item.serial);

  if (item.status === 'unavailable') {
    return (
      <Card className="srv-panel srv-nas-card" data-testid="server-nas-card" data-tone="neutral">
        <div className="srv-panel-head">
          <h3 data-testid="server-nas-name">{item.name}</h3>
        </div>
        <p className="srv-note" data-testid="server-nas-unavailable">
          NAS nedostupný
        </p>
      </Card>
    );
  }

  const pillTone = nasPillTone(item.status);

  return (
    <Card
      className="srv-panel srv-nas-card"
      data-testid="server-nas-card"
      data-tone={item.status === 'ok' ? undefined : pillTone}
    >
      {/* Header */}
      <div className="srv-panel-head">
        <div className="srv-nas-title">
          <h3 data-testid="server-nas-name">{item.name}</h3>
          {item.model && (
            <span className="srv-micro" data-testid="server-nas-model">
              {item.model}
            </span>
          )}
          {item.dsm_version && (
            <span className="srv-micro" data-testid="server-nas-dsm">
              {item.dsm_version}
            </span>
          )}
        </div>
        <Pill tone={pillTone} size="sm" dot data-testid="server-nas-status">
          {nasStatusLabel(item.status)}
        </Pill>
      </div>

      {/* Volumes */}
      {item.volumes.length > 0 && (
        <ul className="srv-list" data-testid="server-nas-volumes">
          {item.volumes.map((vol) => {
            // Bar colour follows fullness thresholds only (not volume status).
            const tone = barTone(vol.percent, DISK_THRESHOLDS);
            const statusOk = dsmStatusOk(vol.status);
            return (
              <li
                key={vol.id}
                data-testid="server-nas-volume"
                data-tone={!statusOk ? 'crit' : tone !== 'ok' ? tone : undefined}
              >
                <div className="srv-row-head">
                  <b>{vol.label}</b>
                  <span
                    className={`srv-nas-badge${statusOk ? ' srv-nas-badge--ok' : ' srv-nas-badge--crit'}`}
                    data-testid="server-nas-volume-status"
                  >
                    {dsmStatusLabel(vol.status)}
                  </span>
                  <span className="srv-row-val">zaplněno {fmtPct(vol.percent)}</span>
                </div>
                <Bar value={vol.percent ?? 0} tone={tone} label={`Zaplnění ${vol.label}`} />
                <small>
                  {fmtBytes(vol.used_bytes)} z {fmtBytes(vol.total_bytes)}
                  {vol.temp_avg_c != null && ` · prům. teplota ${fmtTemp(vol.temp_avg_c)}`}
                </small>
                {vol.forecast && vol.forecast.days_to_full != null && (
                  <small data-testid="server-nas-forecast">
                    Plné za ~{Math.round(vol.forecast.days_to_full)} dní
                  </small>
                )}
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

      {/* Drives */}
      {item.drives.length > 0 && (
        <ul className="srv-list srv-nas-drives" data-testid="server-nas-drives">
          {item.drives.map((drv) => {
            const crashed = drv.status != null && !['normal', 'initialized'].includes(drv.status);
            const drvWarn =
              drv.bad_sectors || drv.life_low || (drv.smart != null && drv.smart !== 'normal');
            return (
              <li
                key={drv.id}
                data-testid="server-nas-drive"
                data-tone={crashed ? 'crit' : drvWarn ? 'warn' : undefined}
              >
                <div className="srv-row-head">
                  <b>{drv.label}</b>
                  <span
                    className={`srv-nas-badge${crashed ? ' srv-nas-badge--crit' : ' srv-nas-badge--ok'}`}
                    data-testid="server-nas-drive-status"
                  >
                    {dsmStatusLabel(drv.status)}
                  </span>
                  {drv.temp_c != null && (
                    <span
                      className="srv-micro srv-nas-drive-temp"
                      data-testid="server-nas-drive-temp"
                    >
                      {fmtTemp(drv.temp_c)}
                    </span>
                  )}
                </div>
                {(drv.bad_sectors ||
                  drv.life_low ||
                  (drv.smart != null && drv.smart !== 'normal')) && (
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

      {/* System facts – 2-column grid */}
      <dl className="srv-nas-facts" data-testid="server-nas-facts">
        {item.temperature_c != null && (
          <div>
            <dt>Teplota systému</dt>
            <dd data-testid="server-nas-temp">{fmtTemp(item.temperature_c)}</dd>
          </div>
        )}
        {item.cpu_percent != null && (
          <div>
            <dt>CPU</dt>
            <dd data-testid="server-nas-cpu">{fmtPct(item.cpu_percent)}</dd>
          </div>
        )}
        {item.memory_percent != null && (
          <div>
            <dt>RAM</dt>
            <dd data-testid="server-nas-ram">{fmtPct(item.memory_percent)}</dd>
          </div>
        )}
        {(item.net_up_bps != null || item.net_down_bps != null) && (
          <div>
            <dt>Síť</dt>
            <dd data-testid="server-nas-net">
              <span style={{ whiteSpace: 'nowrap' }}>
                <span aria-label="odesílání">↑</span>
                {'\u00a0'}
                {fmtRate(item.net_up_bps)}
              </span>
              {' · '}
              <span style={{ whiteSpace: 'nowrap' }}>
                <span aria-label="příjem">↓</span>
                {'\u00a0'}
                {fmtRate(item.net_down_bps)}
              </span>
            </dd>
          </div>
        )}
        {item.uptime_s != null && (
          <div>
            <dt>Doba běhu</dt>
            <dd data-testid="server-nas-uptime">{uptimeSecondsLabel(item.uptime_s)}</dd>
          </div>
        )}
      </dl>

      {/* 24 h trends – 2×2 grid with one group caption */}
      {item.serial && (
        <div data-testid="server-nas-trends">
          <span className="srv-micro srv-nas-trends-caption">24 h</span>
          <div className="srv-nas-trends">
            <div className="srv-nas-trend-row">
              <Trend
                history={history}
                series="cpu"
                format={fmtPct}
                current={item.cpu_percent}
                testId="server-nas-trend-cpu"
                noHours
                title="CPU"
              />
            </div>
            <div className="srv-nas-trend-row">
              <Trend
                history={history}
                series="memory"
                format={fmtPct}
                current={item.memory_percent}
                testId="server-nas-trend-memory"
                noHours
                title="RAM"
              />
            </div>
            <div className="srv-nas-trend-row">
              <Trend
                history={history}
                series="net_up"
                format={fmtRate}
                current={item.net_up_bps}
                testId="server-nas-trend-net-up"
                noHours
                title="Síť ↑"
              />
            </div>
            <div className="srv-nas-trend-row">
              <Trend
                history={history}
                series="net_down"
                format={fmtRate}
                current={item.net_down_bps}
                testId="server-nas-trend-net-down"
                noHours
                title="Síť ↓"
              />
            </div>
          </div>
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

      {/* Info: DSM update available – neutral info only */}
      {item.update.available && item.update.latest && (
        <p className="srv-note" data-testid="server-nas-update">
          {item.update.installed
            ? `Dostupná aktualizace: DSM ${stripDsm(item.update.installed)} → DSM ${stripDsm(item.update.latest)}`
            : `Dostupná aktualizace: DSM ${stripDsm(item.update.latest)}`}
        </p>
      )}

      {/* Info: recently restarted */}
      {item.recently_restarted && (
        <p className="srv-note" data-testid="server-nas-restarted">
          NAS byl nedávno restartován
        </p>
      )}

      {/* Link to DSM web interface */}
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
    </Card>
  );
}
