import type { BlendPoint } from '../contract.js';
import { smoothPath, type Pt } from './curve.js';
import { hourlyMillimetres, plottedTemperature, temperatureAxis, wet } from './hourly.js';

const STEP = 100;
/** The plot is 112 CSS px tall on every screen, so one viewBox unit is one pixel vertically. */
const HEIGHT = 112;
const BASE = 110;
const PRECIP_HEIGHT = 24;
/** The temperature band starts 6 px under the tiles and ends above the precipitation label. */
const TEMP_TOP = 6;
const TEMP_HEIGHT = 58;
/** About 3 CSS px even on the 80px mobile plot, so a likely shower is never invisible. */
const MIN_BAR = 4;
const LIKELY = 0.3;
const center = (index: number) => (index + 0.5) * STEP;

/** Keep discontinuities in the source visible when an hour has no value. */
function series(
  hours: BlendPoint[],
  value: (hour: BlendPoint) => number | null,
  y: (value: number) => number,
) {
  const runs: Pt[][] = [];
  let previous = -1;
  let previousTime = NaN;
  hours.forEach((hour, i) => {
    const v = value(hour);
    if (v == null) return;
    const time = Date.parse(hour.t);
    if (i !== previous + 1 || time - previousTime !== 3_600_000) runs.push([]);
    runs.at(-1)!.push([center(i), y(v)]);
    previous = i;
    previousTime = time;
  });
  return runs;
}

/** Group adjacent night hours so a single band can taper at dusk and dawn. */
function nightSpans(nights: boolean[]) {
  const spans: { start: number; end: number }[] = [];
  nights.forEach((night, index) => {
    if (!night) return;
    if (nights[index - 1]) spans.at(-1)!.end = index + 1;
    else spans.push({ start: index, end: index + 1 });
  });
  return spans;
}

/** Label the strongest hour in each wet spell, including the overall maximum. */
function precipitationPeaks(hours: BlendPoint[]) {
  const peaks: { index: number; mm: number }[] = [];
  let active: { index: number; mm: number } | undefined;
  hours.forEach(({ precip }, index) => {
    const mm = precip ?? 0;
    if (mm <= 0) {
      active = undefined;
    } else if (!active) {
      active = { index, mm };
      peaks.push(active);
    } else if (mm > active.mm) {
      active.index = index;
      active.mm = mm;
    }
  });
  return peaks;
}

/**
 * Plot under the hour tiles: night bands, probability area, precipitation bars and the temperature
 * curve with a dot per hour. The selected hour gets a larger dot and a guide line through the whole
 * plot, down to the detail row. The temperature scale is fitted to the shown hours (see
 * `temperatureAxis`) and, like the precipitation baseline, stays fixed across the scroll track.
 * It draws no tiles and no detail.
 */
export function HourlyChart({
  hours,
  nights,
  selected,
}: {
  hours: BlendPoint[];
  nights: boolean[];
  selected: number;
}) {
  const axis = temperatureAxis(hours.map((hour) => hour.t2m));
  const tempY = (value: number) =>
    TEMP_TOP + (axis?.position(plottedTemperature(value)) ?? 0) * TEMP_HEIGHT;
  // The 0 °C line appears only when the shown temperatures really cross it.
  const zero = axis && axis.min < 0 && axis.max > 0 ? tempY(0) : null;
  const temperature = series(hours, (hour) => hour.t2m, tempY);
  // The probability area covers only wet hours (the same ones that show a percentage), so the
  // smoothing never grows a slope into the dry hour before or after a shower.
  const probability = series(
    hours,
    (hour) => (wet(hour) ? hour.pop : null),
    (pop) => BASE - pop * PRECIP_HEIGHT,
  );
  const peaks = precipitationPeaks(hours);
  const peak = Math.max(0.1, ...peaks.map(({ mm }) => mm));
  const ratio = (value: number) => (value / peak) * PRECIP_HEIGHT;
  const x = (index: number) => `${(index / hours.length) * 100}%`;
  const y = (value: number) => `${(value / HEIGHT) * 100}%`;
  // The selected dot's radius is fixed in CSS pixels even when the plot is shorter.
  const peakLabelTop = `calc(${y(TEMP_TOP + TEMP_HEIGHT)} + var(--wx-hour-peak-offset, 4px))`;

  return (
    <div className="wx-hour-chart" aria-hidden="true" data-testid="weather-hour-chart">
      {nightSpans(nights).map(({ start, end }) => (
        <span
          key={start}
          className="wx-hour-night"
          data-from-start={start === 0 || undefined}
          data-to-end={end === hours.length || undefined}
          style={{ left: x(start), width: x(end - start), bottom: y(HEIGHT - BASE) }}
        />
      ))}
      <svg viewBox={`0 0 ${hours.length * STEP} ${HEIGHT}`} preserveAspectRatio="none">
        {probability.map((run) => {
          // A single measured probability still has a visible area within its column. Next to a
          // dry hour the area rises from the baseline within the outer quarter of its own column
          // (a soft shoulder: no wall, no spill); at either end of the strip the spell continues
          // off-screen, so it stays level there.
          const first = run[0]!;
          const last = run[run.length - 1]!;
          const opens = first[0] > STEP;
          const closes = last[0] < (hours.length - 1) * STEP;
          const start: Pt = [first[0] - STEP / 2, opens ? BASE : first[1]];
          const end: Pt = [last[0] + STEP / 2, closes ? BASE : last[1]];
          const outline: Pt[] = [
            start,
            ...(opens ? [[first[0] - STEP / 4, first[1]] as Pt] : []),
            ...run,
            ...(closes ? [[last[0] + STEP / 4, last[1]] as Pt] : []),
            end,
          ];
          return (
            <path
              key={first[0]}
              className="wx-hour-probability"
              d={`${smoothPath(outline)}L${end[0]},${BASE}H${start[0]}Z`}
            />
          );
        })}
        {zero != null && <path className="wx-hour-zero" d={`M0,${zero}H${hours.length * STEP}`} />}
        <path className="wx-hour-base" d={`M0,${BASE}H${hours.length * STEP}`} />
        <path className="wx-hour-guide" d={`M${center(selected)},0V${HEIGHT}`} />
        {temperature.map((run) => (
          <path key={run[0]![0]} className="wx-hour-curve" d={smoothPath(run)} />
        ))}
        {hours.map(({ t, precip, pop, condition }, i) => {
          const likely = (pop ?? 0) >= LIKELY;
          if (!likely && (precip == null || precip <= 0)) return null;
          const bar = Math.max(ratio(precip ?? 0), likely ? MIN_BAR : 0);
          return (
            <rect
              key={t}
              className={`wx-hour-bar${condition === 'snow' ? ' wx-hour-bar--snow' : ''}`}
              x={center(i) - 19}
              y={BASE - bar}
              width={38}
              height={bar}
              rx={2}
            />
          );
        })}
      </svg>
      {hours.map(({ t, t2m }, i) =>
        t2m == null ? null : (
          <i
            key={t}
            className={`wx-hour-dot${i === selected ? ' is-selected' : ''}`}
            style={{ left: x(i + 0.5), top: y(tempY(t2m)) }}
          />
        ),
      )}
      {zero != null && (
        <div className="wx-hour-zero-level" style={{ top: y(zero) }}>
          <span className="wx-hour-zero-label">0°</span>
        </div>
      )}
      {peaks.map(({ index, mm }) => (
        <span
          key={index}
          className="wx-hour-peak"
          data-wx-night={nights[index] || undefined}
          style={{ left: x(index + 0.5), top: peakLabelTop }}
        >
          {hourlyMillimetres(mm)}
        </span>
      ))}
    </div>
  );
}
