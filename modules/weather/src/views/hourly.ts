import type { BlendPoint, Nowcast } from '../contract.js';
import { nf } from './parts.js';
import { hourNumber, nowcastRainLead, pragueDate, WX_TZ } from './sky.js';

const HOUR = 3_600_000;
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

/** Position a sun event in column widths for its marker, including data gaps. */
export function hourPosition(hours: Pick<BlendPoint, 't'>[], time: number): number {
  const next = hours.findIndex((h) => Date.parse(h.t) >= time);
  const i = Math.max(0, next < 0 ? hours.length - 1 : next - 1);
  const t = Date.parse(hours[i]!.t);
  const step = hours[i + 1] ? Date.parse(hours[i + 1]!.t) - t : HOUR;
  return i + 0.5 + (time - t) / step;
}

/**
 * Hours that show a precipitation percentage in the strip. The probability area follows the same
 * rule, so it never spreads into dry hours; it says nothing about how much falls.
 */
export const wet = (hour: Pick<BlendPoint, 'precip' | 'pop'>) =>
  (hour.precip ?? 0) >= 0.1 || (hour.pop ?? 0) >= 0.2;

/**
 * Daytime shower glyph: a sun behind the cloud and the drops.
 * WMO 80–82 are rain showers. The blend usually drops the code and only sends `condition`,
 * so light rain (`rain`, not a downpour) with cloud cover under 70 % is the same picture.
 * Night stays on the moon or star. Fog, snow and thunder never grow a sun, and a missing cloud
 * cover is not treated as a shower. It does not change the accessible name or the summary.
 */
export function isDaytimeShower(
  hour: Pick<BlendPoint, 'condition' | 'cloud' | 'wmo'>,
  night: boolean,
): boolean {
  if (
    night ||
    hour.condition === 'fog' ||
    hour.condition === 'snow' ||
    hour.condition === 'thunder'
  )
    return false;
  if (typeof hour.wmo === 'number' && hour.wmo >= 80 && hour.wmo <= 82) return true;
  return hour.condition === 'rain' && hour.cloud != null && hour.cloud < 70;
}

/** Narrowest scale in °C: a calm day stays a calm line, yet 1 °C is still a visible step. */
const MIN_TEMPERATURE_SPAN = 8;

/**
 * Fit one temperature scale to the strip's own samples, off-screen ones included. It works with
 * the whole degrees the tiles print (`plotted`), so a dot never sits on the wrong side of the
 * 0 °C line from its label: 0,4 °C reads "0°" and lies on the line, 0,7 °C reads "1°" and lies a
 * full degree above it. The scale spans the rounded range, padded evenly to at least 8 °C and
 * out to whole degrees. `position` maps a value to 0 (top) … 1 (bottom) of the temperature band.
 * It draws no ticks; the strip labels only 0 °C.
 */
export function temperatureAxis(values: (number | null)[]) {
  const temps = values
    .filter((value): value is number => value != null && Number.isFinite(value))
    .map(plottedTemperature);
  if (temps.length === 0) return null;
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const extra = Math.max(0, MIN_TEMPERATURE_SPAN - (max - min)) / 2;
  const low = Math.floor(min - extra);
  const high = Math.ceil(max + extra);
  return { low, high, min, max, position: (value: number) => (high - value) / (high - low) };
}

/** Match the tile formatter at negative half degrees and suppress negative zero on the plot. */
export const plottedTemperature = (value: number) => Number(value.toFixed(0)) + 0;

/** Use the timestamp, rather than a column index, to identify the current hour. */
export function isCurrentHour(time: number, now: number) {
  return Math.floor(time / HOUR) === Math.floor(now / HOUR);
}

/**
 * Clock wording of a picked whole hour as in the mockup: "19:00", "0:00" (no leading zero, always
 * ":00"). It takes the hour of the day (0–23), not a timestamp, and never says "Teď".
 */
export const formatSelectedHour = (hour: number) => `${hour}:00`;

/**
 * Hour wording of the detail row and accessible names: "Teď" for the current hour, otherwise
 * the Prague hour as a clock time ("20:00"). It knows nothing about days; callers add the day.
 */
function hourLabel(time: number, now: number) {
  return isCurrentHour(time, now) ? 'Teď' : formatSelectedHour(Number(hourNumber(time)));
}

/** True for the first column of a new Prague day (the midnight column), never for "Teď". */
export function startsDay(time: number, now: number, previous?: number) {
  return !isCurrentHour(time, now) && previous != null && pragueDate(previous) !== pragueDate(time);
}

/**
 * Tile caption: "Teď", a bare hour number ("20") or, in the midnight column, the short name of
 * the new day ("Čt"). The unit lives in the card title; the detail row gives the full clock time.
 */
export function hourlyColumnTime(time: number, now: number, previous?: number) {
  if (isCurrentHour(time, now)) return 'Teď';
  if (startsDay(time, now, previous)) {
    const day = shortDay.format(time).replace(/\.$/, '');
    return day.charAt(0).toUpperCase() + day.slice(1);
  }
  return hourNumber(time);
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

const clockFormat = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: WX_TZ,
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** Prague clock time of a sunrise or sunset marker, e.g. "21:07" or "5:10". */
export const hourlyClock = (time: number) => clockFormat.format(time);

/**
 * Caption of the header sky when it shows another moment than now (#228): "dnes 22:00",
 * "zítra 14:00" or "pá 12:00" (Prague day and clock). It never says "Teď"; the caller hides the
 * caption for the current moment.
 */
export function skyMomentLabel(time: number, now: number) {
  const date = pragueDate(time);
  const today = pragueDate(now);
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day =
    date === today
      ? 'dnes'
      : date === pragueDate(+tomorrow)
        ? 'zítra'
        : shortDay.format(time).replace(/\.$/, '');
  return `${day} ${clockFormat.format(time)}`;
}

/**
 * The moment the header sky shows (#228), or null for now. A picked hour wins (unless it is the
 * current one); a picked later day without a picked hour shows its 12:00. It only chooses among
 * samples already in the snapshot and never invents a condition for a missing hour.
 */
export function skyMoment(
  hourly: Pick<BlendPoint, 't' | 'condition'>[],
  now: number,
  date: string | null,
  picked: string | undefined,
): { time: number; condition: BlendPoint['condition'] } | null {
  const hour = picked ? hourly.find(({ t }) => t === picked) : undefined;
  if (hour) {
    const time = Date.parse(hour.t);
    return isCurrentHour(time, now) ? null : { time, condition: hour.condition };
  }
  if (!date || date === pragueDate(now)) return null;
  const noon = hourly.find(
    ({ t }) => pragueDate(Date.parse(t)) === date && hourNumber(Date.parse(t)) === '12',
  );
  return noon ? { time: Date.parse(noon.t), condition: noon.condition } : null;
}

/** Format a Prague calendar date for the selected hourly forecast heading. */
export function hourlyDayTitle(date: string) {
  return longDay.format(new Date(`${date}T12:00:00Z`));
}

/** Format an hourly or accumulated amount, retaining hundredths for traces. */
export function hourlyMillimetres(value: number) {
  return `${nf(value, value < 0.1 ? 2 : 1)} mm`;
}

const percent = (pop: number) => `${nf(pop * 100, 0)}\u00a0%`;

/** Only the rolling 24-hour strip spans two dates. A dry gap rules out continuous overnight rain. */
function precipitationTime(wetHours: BlendPoint[]) {
  const first = Date.parse(wetHours[0]!.t);
  const last = Date.parse(wetHours.at(-1)!.t);
  const from = hourNumber(first);
  const to = hourNumber(last);
  if (pragueDate(first) === pragueDate(last)) {
    if (from === to) return `kolem\u00a0${from}\u00a0h`;
    return `${from}–${to}\u00a0h`;
  }

  if (last - first > (wetHours.length - 1) * HOUR) return 'dnes i zítra';
  if (wetHours.length === 24) return 'po celých 24\u00a0h';
  return `${from}\u00a0h až zítra ${to}\u00a0h`;
}

/**
 * When and how much for the hourly header. Name the first and last wet samples (≥ 0,1 mm)
 * or the days with separate spells across midnight. An unknown amount suppresses the summary.
 *
 * `nowcast` belongs only to a strip that starts now. When it reports rain within the hour while
 * the hourly models stay dry, the header leads with it ("Teď slabý déšť, pak bez srážek"), so it
 * never contradicts the sentence above the strip. A strip the models already call wet is left as
 * it is.
 */
export function hourlySummary(
  hours: BlendPoint[],
  nowcast?: Pick<Nowcast, 'status' | 'eta_min' | 'intensity'> | null,
) {
  if (hours.length === 0 || hours.some((hour) => hour.precip == null)) return null;
  const wetHours = hours.filter((hour) => hour.precip! >= 0.1);
  const total = Math.round(hours.reduce((sum, hour) => sum + hour.precip!, 0) * 10) / 10;
  const chance = Math.max(0, ...hours.map((hour) => hour.pop ?? 0));
  if (wetHours.length === 0 || total < 0.1) {
    const dry =
      total > 0 || chance >= 0.2
        ? `Srážky možné\u00a0· ${percent(chance)}`
        : chance < 0.1
          ? 'Bez srážek'
          : `Bez srážek\u00a0· šance nejvýš ${percent(chance)}`;
    const lead = nowcast ? nowcastRainLead(nowcast) : null;
    return lead ? `${lead}, pak ${dry.charAt(0).toLowerCase()}${dry.slice(1)}` : dry;
  }
  const types: ('snow' | 'rain')[] = [];
  for (const { condition } of wetHours) {
    const type = condition === 'snow' ? 'snow' : 'rain';
    if (types.at(-1) !== type) types.push(type);
  }
  const strongest = Math.max(...wetHours.map((hour) => hour.precip!));
  const what =
    types.length > 2
      ? 'Střídání sněhu a deště'
      : types.length === 2
        ? types[0] === 'snow'
          ? 'Sníh, pak déšť'
          : 'Déšť, pak sníh'
        : types[0] === 'snow'
          ? total >= 2
            ? 'Sněžení'
            : 'Sněhové přeháňky'
          : strongest >= 4
            ? 'Silný déšť'
            : total >= 10
              ? 'Déšť'
              : 'Přeháňky';
  const when = precipitationTime(wetHours);
  return `${what} ${when}\u00a0· celkem\u00a0${nf(total)}\u00a0mm`;
}

/**
 * Apparent temperature of an hour: the feed's `feels_like` when present, otherwise derived from
 * temperature, dew point and wind (m/s) with the same Steadman/BoM formula the integration uses
 * for current conditions. Null when the inputs are missing; it never guesses a humidity.
 */
export function hourlyFeelsLike(
  hour: Pick<BlendPoint, 't2m' | 'td2m' | 'wind' | 'feels_like'>,
): number | null {
  if (hour.feels_like != null) return hour.feels_like;
  if (hour.t2m == null || hour.td2m == null) return null;
  const vapour = 6.105 * Math.exp((17.27 * hour.td2m) / (237.7 + hour.td2m));
  return hour.t2m + 0.33 * vapour - 0.7 * (hour.wind ?? 0) - 4;
}

/** Whole degrees with a real minus sign and the unit: "−5 °C", "0 °C", "25 °C". */
export const hourlyDegrees = (value: number) => `${nf(plottedTemperature(value), 0)}\u00a0°C`;
