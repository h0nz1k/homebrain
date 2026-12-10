import type { BlendPoint } from '../contract.js';
import { nf } from './parts.js';
import { pragueDate, WX_TZ } from './sky.js';

const HOUR = 3_600_000;
const hourFormat = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: WX_TZ,
  hour: 'numeric',
  hourCycle: 'h23',
});
const shortDay = new Intl.DateTimeFormat('cs-CZ', { timeZone: WX_TZ, weekday: 'short' });
const longDay = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: WX_TZ,
  weekday: 'long',
  day: 'numeric',
  month: 'numeric',
});

/** Select forecast samples by elapsed time or local calendar date, without filling data gaps. */
export function hourlyWindow(hourly: BlendPoint[], now: number, date: string | null) {
  const start = Math.floor(now / HOUR) * HOUR;
  return hourly.filter(({ t }) => {
    const time = Date.parse(t);
    return time >= start && (date ? pragueDate(time) === date : time < start + 24 * HOUR);
  });
}

/**
 * Hours that show a precipitation percentage in the strip. The probability area follows the same
 * rule, so it never spreads into dry hours; it says nothing about how much falls.
 */
export const wet = (hour: Pick<BlendPoint, 'precip' | 'pop'>) =>
  (hour.precip ?? 0) >= 0.1 || (hour.pop ?? 0) >= 0.2;

/** Narrowest scale in °C: a 2° day still fills half the band, yet sub-degree noise stays flat. */
const MIN_TEMPERATURE_SPAN = 4;

/**
 * Fit one temperature scale to the strip's own samples, off-screen ones included, so the curve
 * shows the slope of the day instead of a flat line: the data range plus 10 % of headroom on each
 * side, never narrower than 4 °C. `position` maps a value to 0 (top) … 1 (bottom) of the band.
 * It does not round to "nice" ticks; the strip draws no axis labels apart from 0 °C.
 */
export function temperatureAxis(values: (number | null)[]) {
  const temps = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (temps.length === 0) return null;
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const span = Math.max(MIN_TEMPERATURE_SPAN, (max - min) * 1.2);
  const center = (max + min) / 2;
  const low = center - span / 2;
  const high = center + span / 2;
  return { low, high, position: (value: number) => (high - value) / span };
}

/** Use the timestamp, rather than a column index, to identify the current hour. */
export function isCurrentHour(time: number, now: number) {
  return Math.floor(time / HOUR) === Math.floor(now / HOUR);
}

/**
 * Single source of the hour wording for the strip, the detail and accessible names:
 * "Teď" for the current hour, otherwise the Prague hour with its unit ("20 h").
 * It knows nothing about days; callers add the day context their space allows.
 */
function hourLabel(time: number, now: number) {
  if (isCurrentHour(time, now)) return 'Teď';
  const hour = hourFormat.formatToParts(time).find((part) => part.type === 'hour')!;
  return `${Number(hour.value)} h`;
}

/** Strip labels share the detail wording; only the midnight column names the new day instead. */
export function hourlyColumnTime(time: number, now: number, previous?: number) {
  if (!isCurrentHour(time, now) && previous != null && pragueDate(previous) !== pragueDate(time)) {
    const day = shortDay.format(time).replace(/\.$/, '');
    return day.charAt(0).toUpperCase() + day.slice(1);
  }
  return hourLabel(time, now);
}

/** Detail and accessible labels use Prague dates, including tomorrow across a DST transition. */
export function hourlyDetailTime(time: number, now: number) {
  const hour = hourLabel(time, now);
  const date = pragueDate(time);
  const today = pragueDate(now);
  if (hour === 'Teď' || date === today) return hour;
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return `${date === pragueDate(+tomorrow) ? 'zítra' : longDay.format(time)} ${hour}`;
}

/** Format a Prague calendar date for the selected hourly forecast heading. */
export function hourlyDayTitle(date: string) {
  return longDay.format(new Date(`${date}T12:00:00Z`));
}

/** Format an hourly or accumulated amount, retaining hundredths for traces. */
export function hourlyMillimetres(value: number) {
  return `${nf(value, value < 0.1 ? 2 : 1)} mm`;
}
