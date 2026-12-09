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

/** Keep the temperature scale fixed for the entire strip, including its off-screen samples. */
export function temperatureAxis(values: (number | null)[]) {
  const temps = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (temps.length === 0) return null;
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const span = Math.max(8, max - min);
  const center = (max + min) / 2;
  const low = center - span / 2;
  const high = center + span / 2;
  return { low, high, position: (value: number) => (high - value) / span };
}

/** Use the timestamp, rather than a column index, to identify the current hour. */
export function isCurrentHour(time: number, now: number) {
  return Math.floor(time / HOUR) === Math.floor(now / HOUR);
}

/** Extract the Prague hour without locale-specific punctuation or leading zeros. */
function hourOfDay(time: number) {
  const hour = hourFormat.formatToParts(time).find((part) => part.type === 'hour')!;
  return String(Number(hour.value));
}

/** Short labels keep the next calendar day visible at the midnight column. */
export function hourlyColumnTime(time: number, now: number, previous?: number) {
  if (isCurrentHour(time, now)) return 'Teď';
  if (previous != null && pragueDate(previous) !== pragueDate(time)) {
    const day = shortDay.format(time).replace(/\.$/, '');
    return day.charAt(0).toUpperCase() + day.slice(1);
  }
  return hourOfDay(time);
}

/** Detail and accessible labels use Prague dates, including tomorrow across a DST transition. */
export function hourlyDetailTime(time: number, now: number) {
  if (isCurrentHour(time, now)) return 'Teď';
  const date = pragueDate(time);
  const today = pragueDate(now);
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const hour = `${hourOfDay(time)} h`;
  if (date === today) return hour;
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
