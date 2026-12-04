import { useId } from 'react';
import { localTimeHM, seriesMaxGw } from '../format.js';

const NBSP = '\u00a0';
export const GATEWAY_WINDOW_S = 24 * 3600;
export const GATEWAY_SAMPLE_S = 5 * 60;

export type GatewayPoint = [timestamp: number, value: number];
export type GatewayInterval = [start: number, end: number];

type ChartReference = { kind: 'limit' | 'tarif'; value: number };

const xLabel = ['před\u00a024\u00a0h', 'před\u00a012\u00a0h', 'teď'];
const gridY = ['16%', '51%'];
/** Between the gridlines, so an off-scale reference never reads as a gridline value. */
const offScaleY = '33.5%';

/** Round up the padded peak, using one display unit as the floor for quiet series. */
function scaleMax(peak: number | null) {
  const target = Math.max((peak ?? 0) * 1.25, 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return (
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => step * magnitude >= target)! * magnitude
  );
}

/**
 * Draws the raw five-minute history on a fixed 24-hour axis. Live values can
 * contribute to the peak, while the endpoint always marks a recorded sample.
 * A reference above the scale is named in words („mimo graf“), not drawn.
 */
export function GwChart({
  title,
  points,
  now,
  format,
  current,
  reference,
  outages = [],
  showOutageLegend = false,
  testId,
}: {
  title: string;
  points: readonly GatewayPoint[];
  now: number;
  format: (value: number) => string;
  current?: number | null;
  reference?: ChartReference;
  outages?: readonly GatewayInterval[];
  showOutageLegend?: boolean;
  testId: string;
}) {
  const warningClipId = useId();
  const start = now - GATEWAY_WINDOW_S;
  const timePercent = (ts: number) => ((ts - start) / GATEWAY_WINDOW_S) * 100;
  const x = (ts: number) => `${2 + 0.96 * timePercent(ts)}%`;
  const bands = outages
    .map(([from, to]): GatewayInterval => [Math.max(start, from), Math.min(now, to)])
    .filter(([from, to]) => from < to);
  const samples = points
    .filter(
      ([ts, value]) =>
        ts >= start &&
        ts <= now &&
        Number.isFinite(value) &&
        value >= 0 &&
        !bands.some(([from, to]) => ts >= from && ts < to),
    )
    .sort(([a], [b]) => a - b);
  const segments: GatewayPoint[][] = [];
  let previous: number | undefined;
  for (const point of samples) {
    const [ts] = point;
    const last = previous;
    if (
      last === undefined ||
      ts - last > 2 * GATEWAY_SAMPLE_S ||
      bands.some(([from, to]) => last < to && ts >= from)
    ) {
      segments.push([]);
    }
    segments.at(-1)!.push(point);
    previous = ts;
  }
  const peak = seriesMaxGw(
    samples.map(([, value]) => value),
    current,
  );
  const limit =
    reference && Number.isFinite(reference.value) && reference.value > 0 ? reference : undefined;
  const max = scaleMax(peak);
  const visibleLimit = limit && limit.value <= max ? limit.value : undefined;
  const valuePercent = (value: number) => 100 - (value / max) * 100;
  const y = (value: number) => `${16 + 0.7 * valuePercent(value)}%`;
  const limitLabel =
    limit &&
    `${limit.kind} ${format(limit.value)}${visibleLimit === undefined ? ' (mimo graf)' : ''}`;
  const peakLabel = peak == null ? 'špička –' : `špička${NBSP}${format(peak)}`;
  const label = [
    `${title} za 24${NBSP}h`,
    peak == null ? 'historie zatím není' : peakLabel,
    limitLabel,
    bands.length > 0 ? 'vyznačený výpadek' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const endpoint = samples.at(-1);
  const lines = segments
    .filter((segment) => segment.length > 1)
    .map((segment) => ({
      start: segment[0]![0],
      points: segment.map(([ts, value]) => `${timePercent(ts)},${valuePercent(value)}`).join(' '),
      aboveLimit: visibleLimit !== undefined && segment.some(([, value]) => value > visibleLimit),
    }));
  const pointClass = (value: number) =>
    visibleLimit !== undefined && value > visibleLimit
      ? 'gw-chart-point gw-chart-warn'
      : 'gw-chart-point';

  return (
    <div className="gw-trend" data-testid={testId}>
      <div className="gw-trend-heading">
        <span>{title}</span>
        <span>{peakLabel}</span>
      </div>
      <svg className="gw-chart" role="img" aria-label={label}>
        {bands.map(([from, to]) => (
          <rect
            key={from}
            className="gw-chart-outage"
            data-testid="gateway-chart-outage"
            x={x(from)}
            y="16%"
            width={`${0.96 * (timePercent(to) - timePercent(from))}%`}
            height="70%"
          />
        ))}
        {gridY.map((row) => (
          <line key={row} className="gw-chart-grid" x1="2%" x2="98%" y1={row} y2={row} />
        ))}
        <line className="gw-chart-axis" x1="2%" x2="98%" y1="86%" y2="86%" />
        {visibleLimit !== undefined && (
          <line
            className="gw-chart-reference"
            data-testid="gateway-chart-reference"
            x1="2%"
            x2="98%"
            y1={y(visibleLimit)}
            y2={y(visibleLimit)}
            strokeDasharray="4 3"
          />
        )}
        <svg
          x="2%"
          y="16%"
          width="96%"
          height="70%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          overflow="visible"
        >
          {visibleLimit !== undefined && (
            <defs>
              <clipPath id={warningClipId}>
                <rect x="0" y="0" width="100" height={valuePercent(visibleLimit)} />
              </clipPath>
            </defs>
          )}
          {lines.map((line) => (
            <polyline
              key={line.start}
              className="gw-chart-line"
              data-testid="gateway-chart-segment"
              vectorEffect="non-scaling-stroke"
              points={line.points}
            />
          ))}
          {lines
            .filter((line) => line.aboveLimit)
            .map((line) => (
              <polyline
                key={line.start}
                className="gw-chart-line gw-chart-warn"
                clipPath={`url(#${warningClipId})`}
                vectorEffect="non-scaling-stroke"
                points={line.points}
              />
            ))}
        </svg>
        {segments
          .filter((segment) => segment.length === 1 && segment[0] !== endpoint)
          .map((segment) => {
            const [ts, value] = segment[0]!;
            return (
              <circle key={ts} className={pointClass(value)} cx={x(ts)} cy={y(value)} r="1.8" />
            );
          })}
        {endpoint && (
          <circle
            className={`${pointClass(endpoint[1])} gw-chart-end`}
            data-testid="gateway-chart-end"
            cx={x(endpoint[0])}
            cy={y(endpoint[1])}
            r="3"
          />
        )}
        {!endpoint && (
          <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle">
            Historie zatím není
          </text>
        )}
        <text x="2%" y="16%" dy="0.8em" className="gw-chart-scale">
          {format(max)}
        </text>
        <text x="2%" y="86%" dy="-0.3em" className="gw-chart-scale">
          0
        </text>
        {limitLabel && (
          <text
            x="98%"
            y={visibleLimit === undefined ? offScaleY : y(visibleLimit)}
            dy="0.35em"
            textAnchor="end"
            className="gw-chart-reference-label"
            data-off-scale={visibleLimit === undefined || undefined}
          >
            {limitLabel}
          </text>
        )}
        {bands.map(([from]) => (
          <text
            key={from}
            x={x(from)}
            y="12%"
            textAnchor={timePercent(from) > 85 ? 'end' : 'start'}
            className="gw-chart-outage-label"
          >
            {localTimeHM(from)}
          </text>
        ))}
        {xLabel.map((label, index) => (
          <text
            key={label}
            x={['2%', '50%', '98%'][index]}
            dx={index === 0 ? '1.2em' : undefined}
            y="97%"
            textAnchor={(['start', 'middle', 'end'] as const)[index]}
          >
            {label}
          </text>
        ))}
        {showOutageLegend && bands.length > 0 && (
          <text x="75%" y="97%" textAnchor="middle">
            <tspan className="gw-chart-legend-swatch" aria-hidden="true">
              ▩{NBSP}
            </tspan>
            <tspan data-testid="gateway-chart-legend">výpadek</tspan>
          </text>
        )}
      </svg>
    </div>
  );
}
