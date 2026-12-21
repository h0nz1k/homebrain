import { useState } from 'react';
import { chartScaleMax, fmtPct, NB, seriesMax, smoothSeries, type BarTone } from '../format.js';
import type { Level, PrinterColor, SeriesKey, ServerHistory } from '../types.js';

export const worst = (levels: Level[]): Level =>
  levels.includes('critical')
    ? 'critical'
    : levels.includes('warning')
      ? 'warning'
      : levels.length
        ? 'ok'
        : 'unknown';

/** Display a bounded percentage and expose it as a meter when named. */
export function Bar({
  value,
  tone,
  label,
  threshold,
}: {
  value: number;
  tone: BarTone;
  label?: string;
  threshold?: number | null;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span
      className="srv-bar"
      data-tone={tone}
      role={label ? 'meter' : undefined}
      aria-label={label}
      aria-valuenow={label ? Math.round(pct) : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
    >
      <i style={{ width: `${pct}%` }} />
      {threshold != null && (
        <b className="srv-bar-threshold" style={{ left: `${threshold}%` }} aria-hidden="true" />
      )}
    </span>
  );
}

/** Scroll + focus the evidence card for the hero verdict (same pattern as Síť „Co s tím“). */
export function revealCard(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
}

const DAY_MS = 24 * 60 * 60_000;
// The recorder and mock both return 5-minute means.
const MAX_GAP_MS = 2 * 5 * 60_000;
const CHART_WIDTH = 1000;
const CHART_HEIGHT = 68;
const TOP = 4;
const BOTTOM = CHART_HEIGHT - 4;

type Sample = [time: number, value: number];
const RATE_SERIES = new Set<SeriesKey>(['rx', 'tx', 'net_up', 'net_down']);
/** `short` replaces `label` in the legend of narrow charts, so it stays on one line. */
export type TrendMetric = {
  series: SeriesKey;
  current?: number | null;
  label?: string;
  short?: string;
  color?: PrinterColor;
};

function timestampMs(time: number) {
  // HA recorder uses Unix seconds, whereas the mock uses milliseconds.
  return Math.abs(time) < 1e11 ? time * 1000 : time;
}

function segments(samples: Sample[], maxGap = MAX_GAP_MS): Sample[][] {
  const result: Sample[][] = [];
  let previous: number | undefined;
  for (const sample of samples) {
    if (previous == null || sample[0] - previous > maxGap) result.push([]);
    result.at(-1)!.push(sample);
    previous = sample[0];
  }
  return result;
}

function niceMax(value: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return ([1, 2, 5, 10].find((step) => step * power >= value) ?? 10) * power;
}

/** Plot recorder samples using the resolution of the selected history window. */
export function Trend({
  history,
  metrics,
  format,
  title,
  showTitle = false,
  testId = `server-trend-${metrics[0].series}`,
  updatedAt,
  warnLimit,
  monthly = false,
  note,
}: {
  history: ServerHistory | null;
  metrics: [TrendMetric, ...TrendMetric[]];
  format: (v: number) => string;
  title: string;
  showTitle?: boolean;
  testId?: string;
  updatedAt?: string;
  warnLimit?: number;
  monthly?: boolean;
  /** Plain-text remark under the legend, e.g. which overlapping traces share a value. */
  note?: string;
}) {
  const [mountedAt] = useState(Date.now);
  if (!history) return <span className="srv-trend" data-empty="" aria-hidden="true" />;
  const snapshotTime = updatedAt ? Date.parse(updatedAt) : NaN;
  const end = Number.isFinite(snapshotTime) ? snapshotTime : mountedAt;
  const windowMs = monthly ? 30 * DAY_MS : DAY_MS;
  const start = end - windowMs;
  const period = monthly ? `30${NB}dní` : `24${NB}h`;
  const halfPeriod = monthly ? `15${NB}dny` : `12${NB}h`;
  const traces = metrics.map(({ series, current, label, short, color }) => {
    let samples = (history.series[series] ?? [])
      .map(([time, value]): Sample => [timestampMs(time), value])
      .filter(([time, value]) => Number.isFinite(value) && time >= start && time <= end)
      .sort(([a], [b]) => a - b);
    // The line ends at the value the tile states, not at the last 5-minute mean.
    if (samples.length && current != null && Number.isFinite(current))
      samples = [...samples.filter(([time]) => time < end), [end, current]];
    return {
      series,
      label,
      short,
      color,
      runs: segments(samples, monthly ? 2 * 60 * 60_000 : MAX_GAP_MS),
      peak: seriesMax(
        samples.map(([, v]) => v),
        current,
      ),
    };
  });
  const hasLegend = traces.length > 1;
  const heading = showTitle && (
    <b>
      {title} · {period}
    </b>
  );
  if (!traces.some(({ runs }) => runs.length))
    return (
      <span className="srv-trend srv-chart" data-empty="">
        <span className="srv-chart-row">{heading}</span>
        <small>Historie zatím není</small>
      </span>
    );

  const peak = Math.max(0, ...traces.map((trace) => trace.peak ?? 0));
  const isPercent = monthly || metrics[0].series === 'cpu' || metrics[0].series === 'memory';
  const max = isPercent
    ? 100
    : RATE_SERIES.has(metrics[0].series)
      ? chartScaleMax(peak)
      : niceMax(Math.max(peak, warnLimit ?? 0));
  const limitLabel = warnLimit != null ? `limit ${format(warnLimit)}` : null;
  const x = (time: number) => ((time - start) / windowMs) * CHART_WIDTH;
  const y = (value: number) => BOTTOM - (Math.max(0, Math.min(max, value)) / max) * (BOTTOM - TOP);
  const coords = ([time, value]: Sample) => `${x(time).toFixed(2)},${y(value).toFixed(2)}`;
  const summary = traces.map(({ label, runs, peak }) => {
    const value = runs.length ? `špička ${format(peak ?? 0)}` : 'historie zatím není';
    return label ? `${label}: ${value}` : value;
  });

  return (
    <span className="srv-trend srv-chart" data-testid={testId}>
      <span className="srv-chart-row">
        {heading}
        {!monthly && <small className="srv-chart-peak">špička {format(peak)}</small>}
      </span>
      <small className="srv-chart-row" aria-hidden="true">
        <span>{format(max)}</span>
      </small>
      <span className="srv-chart-plot">
        <small className="srv-chart-zero" aria-hidden="true">
          0
        </small>
        {limitLabel && (
          <small
            className="srv-chart-limit-label"
            aria-hidden="true"
            style={{ top: `${((y(warnLimit!) / CHART_HEIGHT) * 100).toFixed(2)}%` }}
          >
            {limitLabel}
          </small>
        )}
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${title}, vývoj za ${period}. ${[...summary, limitLabel].filter(Boolean).join('. ')}.`}
          focusable="false"
        >
          {[max, max / 2, 0].map((value) => (
            <line
              className="srv-chart-grid"
              key={value}
              x1={0}
              x2={CHART_WIDTH}
              y1={y(value)}
              y2={y(value)}
            />
          ))}
          {warnLimit != null && (
            <line
              className="srv-chart-limit"
              strokeDasharray="4 3"
              x1={0}
              x2={CHART_WIDTH}
              y1={y(warnLimit)}
              y2={y(warnLimit)}
            />
          )}
          {traces.map(({ series, runs, color }, index) => (
            <g
              key={series}
              className="srv-chart-trace"
              data-series={series}
              data-supply-color={color}
              data-secondary={index > 0 || undefined}
            >
              {runs.map((run) => (
                <polyline key={run[0]![0]} points={run.map(coords).join(' ')} />
              ))}
              {runs.flatMap((run, i) => {
                if (run.length > 1 && i < runs.length - 1) return [];
                const endPoint = run.at(-1)!;
                return (
                  <path className="srv-chart-dot" key={endPoint[0]} d={`M${coords(endPoint)}h0`} />
                );
              })}
            </g>
          ))}
        </svg>
      </span>
      <small className="srv-chart-times" aria-hidden="true">
        <span>před {period}</span>
        <span>před {halfPeriod}</span>
        <span>teď</span>
      </small>
      {hasLegend && (
        <small className="srv-chart-legend" aria-hidden="true">
          {traces.map(({ series, label, short, color }, index) => (
            <span
              key={series}
              data-secondary={index > 0 || undefined}
              data-short={short}
              data-supply-color={color}
            >
              {label}
            </span>
          ))}
        </small>
      )}
      {note && <small className="srv-chart-note">{note}</small>}
    </span>
  );
}

/**
 * Percentage chart on a fixed 0–100 % scale (a 2 % guest must not look like a full one),
 * light 50/100 % gridlines and a marker at the live value.
 */
export function PctTrend({
  history,
  series,
  current,
  tone,
  testId,
}: {
  history: ServerHistory | null;
  series: SeriesKey;
  current?: number | null;
  tone?: BarTone;
  testId: string;
}) {
  const raw = (history?.series[series] ?? []).map(([, v]) => v);
  const values = smoothSeries(raw);
  const peak = seriesMax(raw, current);
  if (!history) return <span className="srv-trend" data-empty="" aria-hidden="true" />;
  if (values.length < 2)
    return (
      <span className="srv-trend" data-empty="">
        <small>Historie zatím není</small>
      </span>
    );
  const w = 240;
  const h = 64;
  const y = (v: number) => h - (Math.max(0, Math.min(100, v)) / 100) * h;
  const x = (i: number) => (i * w) / (values.length - 1);
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const last = current ?? values[values.length - 1]!;
  return (
    <span className="srv-trend srv-pct-trend" data-testid={testId} data-tone={tone}>
      <span className="srv-pct-plot">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <line className="srv-grid" x1="0" x2={w} y1={y(100)} y2={y(100)} />
          <line className="srv-grid" x1="0" x2={w} y1={y(50)} y2={y(50)} />
          <polygon points={`0,${h} ${line} ${w},${h}`} fill="currentColor" opacity=".12" />
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <i className="srv-pct-dot" style={{ top: `${(y(last) / h) * 100}%` }} />
        <small className="srv-pct-axis" aria-hidden="true">
          <span>100</span>
          <span>50</span>
        </small>
      </span>
      <small>
        <span>24 h</span>
        <span>
          teď <b data-testid={`${testId}-now`}>{fmtPct(last)}</b> · max {fmtPct(peak)}
        </span>
      </small>
    </span>
  );
}
