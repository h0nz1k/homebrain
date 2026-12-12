import type { BlendPoint } from '../contract.js';
import { smoothPath, type Pt } from './curve.js';
import { hourlyClock, hourlyMillimetres, plottedTemperature, temperatureAxis } from './hourly.js';
import type { SunEvent } from './sky.js';

const STEP = 100;
/** The plot is 112 CSS px tall on every screen, so one viewBox unit is one pixel vertically. */
const HEIGHT = 112;
const BASE = 110;
/** The temperature band starts 6 px under the tiles and keeps 3 px above the precipitation zone. */
const TEMP_TOP = 6;
const TEMP_FOOT = 3;
const RAIN_GAP = 4;
/** Precipitation pills: 3 px for 0,1 mm up to 36 px for 16 mm and more, on one fixed scale. */
const BAR_MIN = 3;
const BAR_MAX = 36;
const BAR_CAP_MM = 16;
const BAR_WIDTH = 44;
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

const HOUR = 3_600_000;
/** Height of a chart label line and the room a sun label needs around the curve. */
const LABEL_HEIGHT = 13;
/** The sunrise/sunset chip is a 16 px pill, taller than the plain amount label. */
const SUN_LABEL_HEIGHT = 16;
const LABEL_HALF_WIDTH = 30;

/**
 * Night bands in viewBox x units. A column centre stands for the hour's own timestamp, so a
 * 21:07 sunset starts the band 7/60 of a column right of the 21 h centre, not on a column edge.
 * `softStart` / `softEnd` mark the edges that are a real sunset or sunrise inside the strip; an
 * edge that is merely the end of the strip stays hard, the night goes on beyond it.
 * Hours are expected to be consecutive, as `hourlyWindow` returns them.
 */
function nightBands(hours: BlendPoint[], nights: boolean[], sun: SunEvent[]) {
  const first = Date.parse(hours[0]!.t);
  const width = hours.length * STEP;
  const timeX = (time: number) =>
    Math.min(width, Math.max(0, center(0) + ((time - first) / HOUR) * STEP));
  const marks = sun.map((event) => ({ ...event, x: timeX(event.time) }));
  const bands: { from: number; to: number; softStart: boolean; softEnd: boolean }[] = [];
  // Without any event the whole strip is one day or one night.
  let open: number | null = (marks[0] ? marks[0].type === 'rise' : nights[0]) ? 0 : null;
  for (const { type, x } of marks) {
    if (type === 'set') open ??= x;
    else if (open != null) {
      bands.push({ from: open, to: x, softStart: open > 0, softEnd: x < width });
      open = null;
    }
  }
  if (open != null) bands.push({ from: open, to: width, softStart: open > 0, softEnd: false });
  return { marks, bands: bands.filter(({ from, to }) => to - from > 1) };
}

/**
 * Height of an hour's precipitation pill. The square-root scale is the same for every strip, so
 * 0,3 / 1 / 3 / 6 / 12 mm stay distinct and a drizzle never grows to the height of a downpour.
 * Amounts under 0,1 mm draw nothing; their chance lives in the percentage row of the tiles.
 */
export function precipitationBar(mm: number | null) {
  if (mm == null || mm < 0.1) return 0;
  return BAR_MIN + (BAR_MAX - BAR_MIN) * Math.sqrt(Math.min(mm, BAR_CAP_MM) / BAR_CAP_MM);
}

/**
 * Plot under the hour tiles: night bands through the whole plot that fade in after the sunset and
 * out before the sunrise, with the clock times on those edges, calm precipitation pills along the bottom and the temperature curve with
 * a dot per hour. The selected hour gets a larger dot and a guide line through the whole plot,
 * down to the detail row. One millimetre label names the wettest hour, or the picked hour's own
 * pill once the user picks a wet one. The temperature scale is fitted to the shown hours (see
 * `temperatureAxis`) and takes the height the pills leave free; on a dry strip that is the whole
 * plot. It draws no probability area, no tiles and no detail.
 */
export function HourlyChart({
  hours,
  nights,
  selected,
  pinned = true,
  sun = [],
}: {
  hours: BlendPoint[];
  nights: boolean[];
  selected: number;
  /** False while nobody picked an hour: the amount label then stays on the wettest hour. */
  pinned?: boolean;
  /** Sunrises and sunsets within the strip; they put the night band on the real clock time. */
  sun?: SunEvent[];
}) {
  const bars = hours.map(({ precip }) => precipitationBar(precip));
  const tallest = Math.max(0, ...bars);
  const tempBottom = BASE - (tallest > 0 ? Math.ceil(tallest) + 2 + RAIN_GAP : 0) - TEMP_FOOT;
  const axis = temperatureAxis(hours.map((hour) => hour.t2m));
  const tempY = (value: number) =>
    TEMP_TOP + (axis?.position(plottedTemperature(value)) ?? 0) * (tempBottom - TEMP_TOP);
  // The 0 °C line appears only when the shown temperatures really cross it.
  const zero = axis && axis.min < 0 && axis.max > 0 ? tempY(0) : null;
  const temperature = series(hours, (hour) => hour.t2m, tempY);
  const x = (index: number) => `${(index / hours.length) * 100}%`;
  const { marks, bands } = nightBands(hours, nights, sun);
  const dots = hours.flatMap(({ t2m }, i) => (t2m == null ? [] : [[center(i), tempY(t2m)] as Pt]));
  /** Vertical extent of the curve's dots around a label centred on `labelX`. */
  const curveNear = (labelX: number) => {
    const ys = dots
      .filter(([dotX]) => Math.abs(dotX - labelX) <= LABEL_HALF_WIDTH + STEP / 2)
      .map(([, dotY]) => dotY);
    return ys.length === 0 ? null : { top: Math.min(...ys) - 6, bottom: Math.max(...ys) + 6 };
  };
  // A sun pill sits in the top lane; where the curve passes there, it moves just under the curve
  // so the chip never covers the line.
  const sunMarks = marks.map((mark) => {
    const curve = curveNear(mark.x);
    const clear = !curve || curve.top >= 1 + SUN_LABEL_HEIGHT;
    return { ...mark, top: clear ? 1 : curve.bottom + 1 };
  });
  // One amount label: the selected hour's pill, otherwise the wettest hour of the strip.
  const labelled =
    pinned && bars[selected]! > 0 ? selected : tallest > 0 ? bars.indexOf(tallest) : -1;
  const amount = (() => {
    if (labelled < 0) return null;
    const above = BASE - bars[labelled]! - LABEL_HEIGHT - 2;
    const curve = curveNear(center(labelled));
    // Over the pill; if the curve runs through that spot, the label hops above the curve.
    const top =
      curve && curve.bottom > above && curve.top < above + LABEL_HEIGHT
        ? Math.max(0, curve.top - LABEL_HEIGHT)
        : above;
    return { index: labelled, top, text: hourlyMillimetres(hours[labelled]!.precip!) };
  })();
  const guideX = center(selected);
  // The guide leaves a gap for the amount label of its own hour.
  const guide =
    amount && amount.index === selected
      ? `M${guideX},0V${Math.max(0, amount.top - 2)}M${guideX},${amount.top + LABEL_HEIGHT + 2}V${HEIGHT}`
      : `M${guideX},0V${HEIGHT}`;

  return (
    <div className="wx-hour-chart" aria-hidden="true" data-testid="weather-hour-chart">
      {bands.map(({ from, to, softStart, softEnd }) => (
        <span
          key={from}
          className="wx-hour-night"
          data-soft-start={softStart || undefined}
          data-soft-end={softEnd || undefined}
          style={{ left: x(from / STEP), width: x((to - from) / STEP) }}
        />
      ))}
      <svg viewBox={`0 0 ${hours.length * STEP} ${HEIGHT}`} preserveAspectRatio="none">
        {zero != null && <path className="wx-hour-zero" d={`M0,${zero}H${hours.length * STEP}`} />}
        <path className="wx-hour-guide" d={guide} />
        {sunMarks.map(({ time, x: markX, top }) => (
          // The dashed line leaves a gap for its own label.
          <path
            key={time}
            className="wx-hour-sun"
            d={`M${markX},4V${Math.max(4, top - 2)}M${markX},${top + SUN_LABEL_HEIGHT + 2}V${BASE}`}
          />
        ))}
        {hours.map(({ t, condition }, i) =>
          bars[i]! > 0 ? (
            <rect
              key={t}
              className={`wx-hour-bar${condition === 'snow' ? ' wx-hour-bar--snow' : ''}`}
              x={center(i) - BAR_WIDTH / 2}
              y={BASE - bars[i]!}
              width={BAR_WIDTH}
              height={bars[i]}
              rx={2.5}
              ry={1.5}
            />
          ) : null,
        )}
        {temperature.map((run) => (
          <path key={run[0]![0]} className="wx-hour-curve" d={smoothPath(run)} />
        ))}
      </svg>
      {hours.map(({ t, t2m }, i) =>
        t2m == null ? null : (
          <i
            key={t}
            className={`wx-hour-dot${i === selected ? ' is-selected' : ''}`}
            style={{ left: x(i + 0.5), top: tempY(t2m) }}
          />
        ),
      )}
      {zero != null && (
        <div className="wx-hour-zero-level" style={{ top: zero }}>
          <span className="wx-hour-zero-label">0°</span>
        </div>
      )}
      {sunMarks.map(({ time, type, x: markX, top }) => (
        <span
          key={time}
          className="wx-hour-sun-label"
          data-sun={type}
          style={{ left: x(markX / STEP), top }}
        >
          {hourlyClock(time)}
        </span>
      ))}
      {amount && (
        <span
          className="wx-hour-peak"
          data-wx-night={nights[amount.index] || undefined}
          data-selected={amount.index === selected || undefined}
          style={{ left: x(amount.index + 0.5), top: amount.top }}
        >
          {amount.text}
        </span>
      )}
    </div>
  );
}
