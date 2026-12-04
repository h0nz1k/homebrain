import { seriesMaxGw } from '../format.js';

const NBSP = '\u00a0';
export const GATEWAY_WINDOW_S = 24 * 3600;
export const GATEWAY_SAMPLE_S = 5 * 60;

export type GatewayPoint = [timestamp: number, value: number];
export type GatewayInterval = [start: number, end: number];

type ChartReference = { kind: 'limit' | 'tarif'; value: number };
type ChartTone = 'ok' | 'warn' | 'crit' | 'download' | 'neutral' | 'muted';

const xLabel = ['před\u00a024\u00a0h', 'před\u00a012\u00a0h', 'teď'];
const gridY = ['24%', '50%'];

/** Give the larger of the peak and the reference an upper tick at a round value. */
function scaleMax(peak: number | null, reference: ChartReference | undefined) {
  const target = Math.max(peak ?? 0, (reference?.value ?? 0) * 1.1) || 1;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return (
    [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => step * magnitude >= target)! * magnitude
  );
}

/**
 * Draws the raw five-minute history on a fixed 24-hour axis. Live values can
 * contribute to the peak, while the endpoint always marks a recorded sample.
 */
export function GwChart({
  title,
  points,
  now,
  format,
  current,
  reference,
  outages = [],
  tone,
  testId,
}: {
  title: string;
  points: readonly GatewayPoint[];
  now: number;
  format: (value: number) => string;
  current?: number | null;
  reference?: ChartReference;
  outages?: readonly GatewayInterval[];
  tone: ChartTone;
  testId: string;
}) {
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
  const max = scaleMax(peak, limit);
  const valuePercent = (value: number) => 100 - (value / max) * 100;
  const y = (value: number) => `${24 + 0.52 * valuePercent(value)}%`;
  const limitLabel = limit && `${limit.kind} ${format(limit.value)}`;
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

  return (
    <div className="gw-trend" data-tone={tone} data-testid={testId}>
      <div className="gw-trend-heading">
        <span>
          {title}
          {NBSP}·{NBSP}24{NBSP}h
        </span>
        <span>{peakLabel}</span>
      </div>
      <svg className="gw-chart" role="img" aria-label={label}>
        <text x="2%" y="13" className="gw-chart-scale">
          {format(max)}
        </text>
        {limitLabel && (
          <text x="98%" y="13" textAnchor="end" className="gw-chart-reference-label">
            {limitLabel}
          </text>
        )}
        {bands.map(([from, to]) => (
          <rect
            key={from}
            className="gw-chart-outage"
            data-testid="gateway-chart-outage"
            x={x(from)}
            y="24%"
            width={`${0.96 * (timePercent(to) - timePercent(from))}%`}
            height="52%"
          />
        ))}
        {gridY.map((row) => (
          <line key={row} className="gw-chart-grid" x1="2%" x2="98%" y1={row} y2={row} />
        ))}
        <line className="gw-chart-axis" x1="2%" x2="98%" y1="76%" y2="76%" />
        {limit && (
          <line
            className="gw-chart-reference"
            data-testid="gateway-chart-reference"
            x1="2%"
            x2="98%"
            y1={y(limit.value)}
            y2={y(limit.value)}
            strokeDasharray="4 3"
          />
        )}
        <svg
          x="2%"
          y="24%"
          width="96%"
          height="52%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          overflow="visible"
        >
          {segments
            .filter((segment) => segment.length > 1)
            .map((segment) => (
              <polyline
                key={segment[0]![0]}
                className="gw-chart-line"
                data-testid="gateway-chart-segment"
                vectorEffect="non-scaling-stroke"
                points={segment
                  .map(([ts, value]) => `${timePercent(ts)},${valuePercent(value)}`)
                  .join(' ')}
              />
            ))}
        </svg>
        {segments
          .filter((segment) => segment.length === 1 && segment[0] !== endpoint)
          .map((segment) => {
            const [ts, value] = segment[0]!;
            return <circle key={ts} className="gw-chart-point" cx={x(ts)} cy={y(value)} r="1.8" />;
          })}
        {endpoint && (
          <circle
            className="gw-chart-point gw-chart-end"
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
        {xLabel.map((label, index) => (
          <text
            key={label}
            x={['2%', '50%', '98%'][index]}
            y="94%"
            textAnchor={(['start', 'middle', 'end'] as const)[index]}
          >
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}
