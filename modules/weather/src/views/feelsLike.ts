import type { WeatherSnapshot } from '../contract.js';
import { isCurrentHour } from './hourly.js';

/** The wind chill index is defined up to 10 °C and from 4,8 km/h (1,3 m/s) of wind. */
const CHILL_MAX_T = 10;
const CHILL_MIN_WIND = 1.3;

/**
 * Wind chill index of Environment Canada and the US NWS (2001): air temperature in °C and the
 * 10 m wind in m/s give the temperature a face feels. Null outside the range the index is defined
 * for (above 10 °C or wind up to 1,3 m/s); callers then keep another apparent temperature. It
 * knows nothing about humidity or sunshine.
 */
export function windChill(t: number, wind: number): number | null {
  if (t > CHILL_MAX_T || wind <= CHILL_MIN_WIND) return null;
  const v = (wind * 3.6) ** 0.16;
  return 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v;
}

/**
 * The one apparent temperature for "now", shared by the hero and the "Teď" row of the hourly
 * strip, so the two never disagree. A station that measures both wind and its own apparent
 * temperature is trusted as it is. Otherwise (no wind sensor, or no apparent temperature of its
 * own) the station temperature and the current wind (the station's, else the model's for this
 * hour) give a wind chill; outside the wind chill range the snapshot's own value stays. Only the
 * current moment: forecast hours keep `hourlyFeelsLike`.
 */
export function currentFeelsLike(
  d: Pick<WeatherSnapshot, 'current' | 'hourly' | 'generated_at'>,
): number | null {
  const c = d.current;
  const measured = c.provenance.feels_like === 'station' && c.provenance.wind === 'station';
  if (measured && c.feels_like != null) return c.feels_like;
  const now = Date.parse(d.generated_at);
  const wind = c.wind ?? d.hourly.find(({ t }) => isCurrentHour(Date.parse(t), now))?.wind ?? null;
  const chill = c.t2m != null && wind != null ? windChill(c.t2m, wind) : null;
  return chill ?? c.feels_like;
}
