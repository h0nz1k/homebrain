import type { Condition, DailyPoint, Nowcast, WeatherSnapshot } from '../contract.js';

/**
 * Shared forecast sky (#64): a soft day gradient picked by weather condition and sun elevation.
 * The snapshot carries no coordinates (privacy), and HomeBrain targets Czechia only, so the
 * sun is computed for the geographic centre of Czechia – the error is a few minutes of dawn.
 */
export const CZ_LAT = 49.8;
export const CZ_LON = 15.5;

/** Solar elevation in degrees (NOAA low-precision formula, ±0.5°). */
export function sunElevationDeg(date: Date, lat = CZ_LAT, lon = CZ_LON): number {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86400000 - 10957.5; // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  const el = Math.asin(
    Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha),
  );
  return el / rad;
}

/** Sunrise and sunset: the sun's centre this far under the horizon (refraction + solar radius). */
export const SUN_HORIZON_DEG = -0.833;
/** One day/night predicate for icons, night bands and sun events. */
export const isSunDown = (time: number) => sunElevationDeg(new Date(time)) < SUN_HORIZON_DEG;

export interface SunEvent {
  time: number;
  type: 'rise' | 'set';
}

/**
 * Sunrises and sunsets between two instants, in order, each found to the second by bisection of
 * `isSunDown`. Like the hero sky it is computed for the centre of Czechia (the snapshot carries no
 * coordinates), so it is a few minutes off a real address; it knows nothing about twilight.
 */
export function sunEvents(from: number, to: number): SunEvent[] {
  const STEP = 600_000;
  const events: SunEvent[] = [];
  let before = from;
  let down = isSunDown(from);
  while (before < to) {
    const after = Math.min(before + STEP, to);
    if (isSunDown(after) !== down) {
      let lo = before;
      let hi = after;
      while (hi - lo > 1000) {
        const mid = (lo + hi) / 2;
        if (isSunDown(mid) === down) lo = mid;
        else hi = mid;
      }
      down = !down;
      events.push({ time: hi, type: down ? 'set' : 'rise' });
    }
    before = after;
  }
  return events;
}

// ---------- Moon (#227) ----------
// Meeus, Astronomical Algorithms (2nd ed.), ch. 47 with the largest periodic terms of tables 47.A
// and 47.B, and the low-precision phase angle (48.4). Good to about ±0.05° in longitude, ±0.5°
// in altitude and ±1 % in illumination – plenty for a moon drawn in a header. The idea to show
// the moon this way comes from cielo-weather-card (MIT, see THIRD_PARTY_NOTICES.md).
const DEG = Math.PI / 180;
const sinD = (x: number) => Math.sin(x * DEG);
const cosD = (x: number) => Math.cos(x * DEG);
const norm360 = (x: number) => ((x % 360) + 360) % 360;
/** Julian centuries since J2000.0. Terrestrial time is taken as UTC (ΔT ≈ 69 s ≈ 0.01° of moon). */
const centuries = (date: Date) => (date.getTime() / 86400000 - 10957.5) / 36525;

function moonArguments(T: number) {
  const T2 = T * T;
  const T3 = T2 * T;
  const T4 = T3 * T;
  return {
    Lp: norm360(218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000),
    D: norm360(297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000),
    M: norm360(357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000),
    Mp: norm360(134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000),
    F: norm360(93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000),
    E: 1 - 0.002516 * T - 0.0000074 * T2,
  };
}

// [D, M, M', F, Σl (1e-6°), Σr (m)] – table 47.A, every term above 0.002° in longitude.
const LR: readonly (readonly [number, number, number, number, number, number])[] = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445],
  [4, 0, 0, 0, 3861, -11650],
  [2, 0, -3, 0, 3665, 14403],
  [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0],
  [2, -1, -2, 0, 2390, 10056],
  [1, 0, 1, 0, -2348, 6322],
  [2, -2, 0, 0, 2236, -9884],
  [0, 1, 2, 0, -2120, 5751],
  [0, 2, 0, 0, -2069, 0],
];
// [D, M, M', F, Σb (1e-6°)] – table 47.B, every term above 0.002°.
const B: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
  [2, 1, 0, -1, -3359],
  [2, -1, -1, 1, 2463],
  [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065],
];

/**
 * Geocentric ecliptic longitude λ and latitude β (degrees) and distance (km) of the Moon.
 * Exported for the reference tests; the view only needs {@link moonPosition}.
 */
export function moonEcliptic(date: Date): { lambda: number; beta: number; distanceKm: number } {
  const T = centuries(date);
  const { Lp, D, M, Mp, F, E } = moonArguments(T);
  const eccentricity = (m: number) => (m === 0 ? 1 : Math.abs(m) === 1 ? E : E * E);
  let sl = 0;
  let sr = 0;
  let sb = 0;
  for (const [d, m, mp, f, l, r] of LR) {
    const arg = d * D + m * M + mp * Mp + f * F;
    sl += l * eccentricity(m) * sinD(arg);
    sr += r * eccentricity(m) * cosD(arg);
  }
  for (const [d, m, mp, f, b] of B)
    sb += b * eccentricity(m) * sinD(d * D + m * M + mp * Mp + f * F);
  const A1 = 119.75 + 131.849 * T;
  const A2 = 53.09 + 479264.29 * T;
  const A3 = 313.45 + 481266.484 * T;
  sl += 3958 * sinD(A1) + 1962 * sinD(Lp - F) + 318 * sinD(A2);
  sb +=
    -2235 * sinD(Lp) +
    382 * sinD(A3) +
    175 * sinD(A1 - F) +
    175 * sinD(A1 + F) +
    127 * sinD(Lp - Mp) -
    115 * sinD(Lp + Mp);
  return { lambda: norm360(Lp + sl / 1e6), beta: sb / 1e6, distanceKm: 385000.56 + sr / 1000 };
}

/**
 * Topocentric altitude (with parallax, without refraction) and azimuth of the Moon in degrees.
 * Azimuth counts from north through east (90° = east, 180° = south, 270° = west). Like the sun it
 * defaults to the centre of Czechia, because the snapshot carries no coordinates.
 */
export function moonPosition(
  date: Date,
  lat = CZ_LAT,
  lon = CZ_LON,
): { altitude: number; azimuth: number } {
  const { lambda, beta, distanceKm } = moonEcliptic(date);
  const T = centuries(date);
  const eps = 23.4392911 - 0.0130042 * T;
  const ra = Math.atan2(
    sinD(lambda) * cosD(eps) - (sinD(beta) / cosD(beta)) * sinD(eps),
    cosD(lambda),
  );
  const dec = Math.asin(sinD(beta) * cosD(eps) + cosD(beta) * sinD(eps) * sinD(lambda));
  const d = date.getTime() / 86400000 - 10957.5;
  const gmst = norm360(280.46061837 + 360.98564736629 * d);
  const ha = (gmst + lon) * DEG - ra;
  const phi = lat * DEG;
  const alt = Math.asin(
    Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha),
  );
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(ha),
  );
  // Horizontal parallax lowers the Moon by up to ~1° near the horizon.
  const parallax = Math.asin(6378.14 / distanceKm);
  const altitude = (alt - parallax * Math.cos(alt)) / DEG;
  return { altitude, azimuth: norm360(az / DEG) };
}

export type MoonPhaseName =
  | 'nov'
  | 'dorůstající srpek'
  | 'první čtvrť'
  | 'dorůstající Měsíc'
  | 'úplněk'
  | 'ubývající Měsíc'
  | 'poslední čtvrť'
  | 'ubývající srpek';

export interface MoonIllumination {
  /** Illuminated fraction of the disc, 0–1. */
  fraction: number;
  /** Phase angle Sun–Moon–Earth in degrees (0 = full, 180 = new). */
  phaseAngle: number;
  /** Position in the synodic month, 0–1 (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter). */
  cycle: number;
  waxing: boolean;
  name: MoonPhaseName;
}

// Each named phase is centred on its angle; the four principal phases span ±12° (≈ ±1 day).
const PHASES: readonly [number, MoonPhaseName][] = [
  [12, 'nov'],
  [78, 'dorůstající srpek'],
  [102, 'první čtvrť'],
  [168, 'dorůstající Měsíc'],
  [192, 'úplněk'],
  [258, 'ubývající Měsíc'],
  [282, 'poslední čtvrť'],
  [348, 'ubývající srpek'],
];

/** Illuminated fraction, phase angle and the Czech phase name (Meeus 48.4, low precision). */
export function moonIllumination(date: Date): MoonIllumination {
  const { D, M, Mp } = moonArguments(centuries(date));
  const phaseAngle = norm360(
    180 -
      D -
      6.289 * sinD(Mp) +
      2.1 * sinD(M) -
      1.274 * sinD(2 * D - Mp) -
      0.658 * sinD(2 * D) -
      0.214 * sinD(2 * Mp) -
      0.11 * sinD(D),
  );
  // i runs 0–360 here; 180 − i is the elongation along the synodic month (0 new → 180 full).
  const elongation = norm360(180 - phaseAngle);
  const i = phaseAngle > 180 ? 360 - phaseAngle : phaseAngle;
  const name = PHASES.find(([edge]) => elongation < edge)?.[1] ?? 'nov';
  return {
    fraction: (1 + cosD(i)) / 2,
    phaseAngle: i,
    cycle: elongation / 360,
    waxing: elongation < 180,
    name,
  };
}

/** Moonrise and moonset: the Moon's upper limb at the horizon with standard refraction. */
export const MOON_HORIZON_DEG = -0.833;
const isMoonDown = (time: number) => moonPosition(new Date(time)).altitude < MOON_HORIZON_DEG;

/**
 * Moonrises and moonsets between two instants, in order, bisected to the second like
 * {@link sunEvents}. The Moon rises about 50 min later every day, so some days have only one.
 */
export function moonEvents(from: number, to: number): SunEvent[] {
  const STEP = 600_000;
  const events: SunEvent[] = [];
  let before = from;
  let down = isMoonDown(from);
  while (before < to) {
    const after = Math.min(before + STEP, to);
    if (isMoonDown(after) !== down) {
      let lo = before;
      let hi = after;
      while (hi - lo > 1000) {
        const mid = (lo + hi) / 2;
        if (isMoonDown(mid) === down) lo = mid;
        else hi = mid;
      }
      down = !down;
      events.push({ time: hi, type: down ? 'set' : 'rise' });
    }
    before = after;
  }
  return events;
}

/** "Dorůstající Měsíc, 63 %" – the phase with its illuminated share as one Czech phrase. */
export function moonPhaseText(m: MoonIllumination): string {
  const name = m.name.charAt(0).toUpperCase() + m.name.slice(1);
  return `${name}, ${Math.round(m.fraction * 100)}\u00a0%`;
}

export type SkyPhase = 'night' | 'twilight' | 'low' | 'day';
export type SkyGroup = 'clear' | 'partly' | 'fog' | 'grey' | 'rain' | 'snow' | 'storm';

export function skyPhase(elevation: number): SkyPhase {
  if (elevation < -6) return 'night';
  if (elevation < 4) return 'twilight';
  if (elevation < 15) return 'low';
  return 'day';
}

/** Keep observed fog distinct from ordinary cloud cover, regardless of solar elevation. */
export function skyGroup(c: Condition): SkyGroup {
  if (c === 'clear') return 'clear';
  if (c === 'partly') return 'partly';
  if (c === 'fog') return 'fog';
  if (c === 'rain' || c === 'heavy_rain') return 'rain';
  if (c === 'snow') return 'snow';
  if (c === 'thunder') return 'storm';
  return 'grey';
}

/** Shared by the file picker and CSS. Fog diffuses the existing cloud photo with a veil. */
export const SKY_PHOTOS: Partial<
  Record<`${SkyPhase}-${SkyGroup}`, 'clear' | 'partly' | 'grey' | 'rain' | 'storm'>
> = {
  'day-clear': 'clear',
  'day-partly': 'partly',
  'day-grey': 'grey',
  'day-rain': 'rain',
  'day-storm': 'storm',
  'day-fog': 'grey',
  'low-grey': 'grey',
  'low-fog': 'grey',
};

/** Resolve the light sky file without loading pixels. Only partly cloudy skies have a portrait crop. */
export function lightDaySkyPhoto(
  theme: 'light' | 'dark' | 'system',
  phase: SkyPhase,
  group: SkyGroup,
  heroAspect: number,
  prefersLight = false,
): string | null {
  const light = theme === 'light' || (theme === 'system' && prefersLight);
  const photo = SKY_PHOTOS[`${phase}-${group}`];
  if (!light || !photo) return null;
  if (photo === 'partly' && heroAspect < 1) return 'sky-light-partly-mobile.webp';
  return `sky-light-${photo}.webp`;
}

type Palette = Record<SkyGroup, [top: string, bottom: string, glow: string]>;

// Continuous cover diffuses low sunlight. Only clear and partly cloudy skies take on sunset colours.
const DAY: Palette = {
  clear: ['#1d5aa8', '#3f7cc4', 'rgba(255,214,120,.55)'],
  partly: ['#28599a', '#557fb4', 'rgba(255,220,150,.36)'],
  fog: ['#7a8e97', '#919fa6', 'transparent'],
  grey: ['#34506f', '#6a809b', 'transparent'],
  rain: ['#2d3b4f', '#536379', 'rgba(160,190,230,.16)'],
  snow: ['#55698a', '#7d8fa8', 'rgba(255,255,255,.22)'],
  storm: ['#29263f', '#47425f', 'rgba(180,160,255,.18)'],
};

const PALETTE: Record<SkyPhase, Palette> = {
  day: DAY,
  low: {
    ...DAY,
    clear: ['#2a5796', '#c07a55', 'rgba(255,170,90,.6)'],
    partly: ['#32518a', '#a97262', 'rgba(255,170,110,.45)'],
  },
  twilight: {
    clear: ['#1a2446', '#9c5662', 'rgba(255,140,110,.5)'],
    partly: ['#1d2646', '#83536a', 'rgba(255,150,120,.38)'],
    fog: ['#222939', '#504e62', 'transparent'],
    grey: ['#222939', '#504e62', 'rgba(255,170,140,.14)'],
    rain: ['#1c2332', '#3d4454', 'rgba(200,160,160,.1)'],
    snow: ['#2b344e', '#67667c', 'rgba(255,200,180,.16)'],
    storm: ['#181628', '#38304e', 'rgba(220,140,160,.14)'],
  },
  night: {
    clear: ['#070d1f', '#1a2a4d', 'rgba(190,210,255,.16)'],
    partly: ['#0b1224', '#22304d', 'rgba(190,210,255,.12)'],
    fog: ['#11161f', '#262e3b', 'transparent'],
    grey: ['#11161f', '#262e3b', 'rgba(255,255,255,.05)'],
    rain: ['#0d121b', '#202a38', 'rgba(140,170,220,.08)'],
    snow: ['#151c2a', '#323c50', 'rgba(220,230,255,.1)'],
    storm: ['#0e0c1a', '#26203a', 'rgba(170,150,255,.12)'],
  },
};

/**
 * Light theme (#64 slice 2 r2): a bright day sky so the hero belongs to the light page. Only
 * day and low sun get it – twilight and night stay dark in both themes (it IS dark outside).
 * Daytime rain and storm photos retain the dark glass with light ink.
 */
const LIGHT_DAY: Palette = {
  clear: ['#6fb3f0', '#cde5fa', 'rgba(255,226,140,.7)'],
  partly: ['#95cbf7', '#d4e7f9', 'rgba(255,232,170,.55)'],
  fog: ['#e3e8ea', '#f6f7f7', 'transparent'],
  grey: ['#9cb6cf', '#d9e8f8', 'transparent'],
  rain: ['#6499c7', '#d6e3f2', 'rgba(205,225,250,.5)'],
  snow: ['#cddff2', '#eef3f8', 'rgba(255,255,255,.6)'],
  storm: ['#665181', '#dad9e8', 'rgba(220,210,255,.4)'],
};

const LIGHT_PALETTE: Partial<Record<SkyPhase, Palette>> = {
  day: LIGHT_DAY,
  low: {
    ...LIGHT_DAY,
    clear: ['#93bdec', '#c6d9f6', 'rgba(255,186,110,.6)'],
    partly: ['#a3c0e3', '#c9dbf2', 'rgba(255,196,140,.5)'],
  },
};

export interface SkyScene {
  /** The observation or forecast that supplies both the sky and its condition glyph. */
  condition: Condition;
  phase: SkyPhase;
  group: SkyGroup;
  top: string;
  bottom: string;
  glow: string;
  /** Glow (sun/moon) position in % of the forecast box. */
  glowX: number;
  glowY: number;
  night: boolean;
  /** Bright light-theme variant, or null when the sky stays dark (twilight, night). */
  light: { top: string; bottom: string; glow: string } | null;
  /** The Moon drawn in the header, or null (day, below the horizon, new moon, overcast). */
  moon: SkyMoon | null;
}

/**
 * Where and how the header draws the Moon. `x` is % of the forecast width from its azimuth
 * (east left, south centre, west right); `depth` is 0 at 60° altitude or higher and 1 on the
 * horizon, scaled by the view to a few header pixels so the disc never hides behind the cards.
 */
export interface SkyMoon {
  x: number;
  depth: number;
  fraction: number;
  waxing: boolean;
  /** Clear sky shows the full disc; partly cloudy dims it. */
  opacity: number;
}

/**
 * SVG path of the lit part of a moon disc of radius `r` centred on 0,0: a semicircle on the lit
 * limb closed by the elliptic terminator. Waxing is lit on the right (northern hemisphere);
 * the bright-limb tilt is ignored. Returns '' for a disc with nothing lit.
 */
export function moonLitPath(fraction: number, waxing: boolean, r: number): string {
  if (fraction <= 0.005) return '';
  const k = Math.min(1, fraction);
  const side = waxing ? 1 : -1;
  const rx = Math.abs(1 - 2 * k) * r;
  // From the top through the lit limb to the bottom, then back along the terminator.
  const limb = side > 0 ? 1 : 0;
  const terminator = k > 0.5 === side > 0 ? 1 : 0;
  const f = (v: number) => Number(v.toFixed(2));
  return `M0 ${-r}A${r} ${r} 0 0 ${limb} 0 ${r}A${f(rx)} ${r} 0 0 ${terminator} 0 ${-r}Z`;
}

/** Same colour with its alpha multiplied by `k` (palette glows are `rgba(r,g,b,a)`). */
const scaleAlpha = (rgba: string, k: number) =>
  rgba.replace(/,\s*([\d.]+)\)$/, (_, a: string) => `,${Number((Number(a) * k).toFixed(3))})`);

function sceneMoon(at: Date, phase: SkyPhase, group: SkyGroup): SkyMoon | null {
  if ((phase !== 'night' && phase !== 'twilight') || (group !== 'clear' && group !== 'partly'))
    return null;
  const { altitude, azimuth } = moonPosition(at);
  if (altitude < MOON_HORIZON_DEG) return null;
  const lit = moonIllumination(at);
  if (lit.name === 'nov') return null;
  const x = 50 + Math.max(-42, Math.min(42, ((azimuth - 180) / 90) * 40));
  const depth = Math.max(0, Math.min(1, 1 - altitude / 60));
  return {
    x: Number(x.toFixed(1)),
    depth: Number(depth.toFixed(3)),
    fraction: lit.fraction,
    waxing: lit.waxing,
    opacity: group === 'clear' ? 1 : 0.7,
  };
}

/** Resolve the same palette for the current observation and each forecast hour, without loading assets. */
export function skyScene(condition: Condition, at: Date): SkyScene {
  const elevation = sunElevationDeg(at);
  const phase = skyPhase(elevation);
  const group = skyGroup(condition);
  const [top, bottom, glow] = PALETTE[phase][group];
  const h = at.getHours() + at.getMinutes() / 60;
  const moon = sceneMoon(at, phase, group);
  // Sun travels left → right through the day. At night the Moon's light is drawn by the disc's
  // own halo layer (it shares the disc's geometry), so the sky-wide glow fades to nothing.
  const glowX = phase === 'night' ? 82 : Math.min(92, Math.max(48, 48 + ((h - 5) / 16) * 44));
  const glowY = phase === 'night' ? 18 : Math.min(96, Math.max(8, 88 - elevation * 1.3));
  const nightGlow = phase === 'night' ? scaleAlpha(glow, 0) : glow;
  const l = LIGHT_PALETTE[phase]?.[group];
  const light = l ? { top: l[0], bottom: l[1], glow: l[2] } : null;
  return {
    condition,
    phase,
    group,
    top,
    bottom,
    glow: nightGlow,
    glowX,
    glowY,
    night: phase === 'night',
    light,
    moon,
  };
}

const CONDITION_PHRASE: Record<Condition, string> = {
  clear: 'Jasno',
  partly: 'Polojasno',
  cloudy: 'Oblačno',
  overcast: 'Zataženo',
  rain: 'Prší',
  heavy_rain: 'Silně prší',
  snow: 'Sněží',
  thunder: 'Bouřky',
  fog: 'Mlha',
  unknown: 'Počasí bez údajů',
};
const fmt0 = (v: number) =>
  (Math.round(v) === 0 ? 0 : Math.round(v)).toLocaleString('cs-CZ').replace(/^-/, '−');

/** One plain-Czech sentence for the hero: condition + wind, nowcast, rest of the day. */
export function conditionSentence(d: WeatherSnapshot, night: boolean): string {
  const c = d.current;
  const parts: string[] = [];
  let first =
    night && c.condition === 'clear' ? 'Jasná noc' : (CONDITION_PHRASE[c.condition] ?? '');
  if (c.gust != null && c.gust >= 12) first += `, nárazy větru až ${fmt0(c.gust)} m/s`;
  else if (c.wind != null && c.wind >= 8) first += ', větrno';
  parts.push(first);
  const n = d.nowcast;
  const intensity = INTENSITY_CS[n.intensity ?? ''] ?? '';
  if (n.status === 'soon' && n.eta_min != null)
    parts.push(
      `${intensity ? `${intensity} déšť` : 'Déšť'} ${
        n.eta_min <= NOWCAST_NOW_MIN ? 'právě začíná' : `za\u00a0~${n.eta_min}\u00a0min`
      }`,
    );
  else if (n.status === 'stopping' && n.end_min != null)
    parts.push(`Déšť ustane za ~${n.end_min} min`);
  else if (n.status === 'raining' && c.condition !== 'rain' && c.condition !== 'heavy_rain')
    parts.push('Prší');
  const now = Date.parse(d.generated_at);
  const today = pragueDate(now);
  const thunder = d.hourly.find(
    (p) =>
      p.condition === 'thunder' && Date.parse(p.t) > now && pragueDate(Date.parse(p.t)) === today,
  );
  const t = c.t2m;
  const r = dayRange(d);
  if (thunder && c.condition !== 'thunder') {
    parts.push(`Kolem ${hourNumber(Date.parse(thunder.t))} h bouřky`);
  } else if (r.restMax != null && r.restMin != null && t != null) {
    const hour = Number(hourNumber(now));
    if (r.restMax >= t + 1)
      parts.push(`${hour < 12 ? 'Odpoledne' : 'Později'} až ${fmt0(r.restMax)}°`);
    else if (r.restMin <= t - 1)
      parts.push(`${hour >= 18 ? 'Do noci' : 'K večeru'} ochlazení na ${fmt0(r.restMin)}°`);
  }
  return parts.filter(Boolean).join('. ') + '.';
}
const INTENSITY_CS: Record<string, string> = {
  light: 'Slabý',
  moderate: 'Mírný',
  heavy: 'Silný',
  very_heavy: 'Velmi silný',
  extreme: 'Extrémní',
};

/** An arrival this close (minutes) reads as "now": the radar already sees rain over the house. */
const NOWCAST_NOW_MIN = 2;

/**
 * Rain the nowcast (station gauge, radar, minute model) reports within the next hour, worded as
 * the lead of a longer sentence: "Teď slabý déšť" while it rains or is just arriving, "Slabý déšť
 * za ~20 min" when it is on its way. Null when the nowcast is dry, unknown or further than
 * 60 minutes away. It says nothing about amounts; the hourly models own those.
 */
export function nowcastRainLead(n: Pick<Nowcast, 'status' | 'eta_min' | 'intensity'>) {
  const intensity = INTENSITY_CS[n.intensity ?? ''] ?? '';
  const now =
    n.status === 'raining' ||
    n.status === 'stopping' ||
    (n.status === 'soon' && n.eta_min != null && n.eta_min <= NOWCAST_NOW_MIN);
  if (now) return `Teď ${intensity ? `${intensity.toLowerCase()} ` : ''}déšť`;
  if (n.status === 'soon' && n.eta_min != null && n.eta_min <= 60)
    return `${intensity ? `${intensity} déšť` : 'Déšť'} za\u00a0~${n.eta_min}\u00a0min`;
  return null;
}

/** HomeBrain targets Czechia: day boundaries are always Prague's, never the browser's. */
export const WX_TZ = 'Europe/Prague';
const hourFormat = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: WX_TZ,
  hour: 'numeric',
  hourCycle: 'h23',
});
/** Prague hour of a sample without a unit, e.g. "20". */
export function hourNumber(time: number) {
  return String(Number(hourFormat.formatToParts(time).find((part) => part.type === 'hour')!.value));
}

const pragueDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: WX_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/** Calendar date (YYYY-MM-DD) of an instant in Europe/Prague. */
export const pragueDate = (ms: number) => pragueDay.format(new Date(ms));

/**
 * Today's range from ONE source of truth: measured so far (station) + blend for the rest of
 * the Prague day, so hero, sentence, cells AND the 10-day "Dnes" row never disagree (vision
 * caught hero 2–10° vs. 10-day row 4–11°: the row showed the raw Open-Meteo daily model mean).
 */
export function dayRange(d: WeatherSnapshot): {
  min: number | null;
  max: number | null;
  restMin: number | null;
  restMax: number | null;
} {
  const now = Date.parse(d.generated_at);
  const today = pragueDate(now);
  const rest = d.hourly
    .filter((p) => {
      const t = Date.parse(p.t);
      return t > now && p.t2m != null && pragueDate(t) === today;
    })
    .map((p) => p.t2m!);
  const seen = [
    d.station.derived.today_min?.v,
    d.station.derived.today_max?.v,
    d.current.t2m,
    ...rest,
  ].filter((v): v is number => v != null && Number.isFinite(v));
  return {
    min: seen.length ? Math.min(...seen) : null,
    max: seen.length ? Math.max(...seen) : null,
    restMin: rest.length ? Math.min(...rest) : null,
    restMax: rest.length ? Math.max(...rest) : null,
  };
}

/**
 * Min/max per Prague calendar day from the corrected hourly mix (`d.hourly`, the same series the
 * 48 h strip and hero draw). Only days the hourly horizon covers COMPLETELY (00:00–23:00 Prague,
 * 23/25 h on DST days) are returned, so a half-covered last day never mixes sources.
 */
export function hourlyDayRanges(d: WeatherSnapshot): Map<string, { min: number; max: number }> {
  const byDay = new Map<string, { min: number; max: number; first: number; last: number }>();
  for (const p of d.hourly) {
    if (p.t2m == null || !Number.isFinite(p.t2m)) continue;
    const t = Date.parse(p.t);
    const day = pragueDate(t);
    const cur = byDay.get(day);
    if (!cur) byDay.set(day, { min: p.t2m, max: p.t2m, first: t, last: t });
    else {
      cur.min = Math.min(cur.min, p.t2m);
      cur.max = Math.max(cur.max, p.t2m);
      cur.first = Math.min(cur.first, t);
      cur.last = Math.max(cur.last, t);
    }
  }
  const out = new Map<string, { min: number; max: number }>();
  for (const [day, r] of byDay) {
    // covered = first sample in the first hour and last sample in the last hour of that day
    const covered =
      pragueDate(r.first - 3600000) !== day &&
      pragueDate(r.last + 3600000) !== day &&
      r.last - r.first >= 21 * 3600000;
    if (covered) out.set(day, { min: r.min, max: r.max });
  }
  return out;
}

/**
 * 10-day rows whose min/max agree with the hourly mix: today from {@link dayRange} (station so
 * far + mix for the rest, same as the hero), every later day fully covered by the hourly horizon
 * from {@link hourlyDayRanges}; beyond the horizon the daily model values stay. The model-spread
 * band is widened so it still contains the shown values.
 */
export function dailyWithToday(d: WeatherSnapshot): DailyPoint[] {
  const today = pragueDate(Date.parse(d.generated_at));
  const r = dayRange(d);
  const hourly = hourlyDayRanges(d);
  const lo = (a: number | null, b: number) => (a == null ? a : Math.min(a, b));
  const hi = (a: number | null, b: number) => (a == null ? a : Math.max(a, b));
  return d.daily.map((x) => {
    const v =
      x.date === today
        ? r.min != null && r.max != null
          ? { min: r.min, max: r.max }
          : undefined
        : x.date > today
          ? hourly.get(x.date)
          : undefined;
    if (!v) return x;
    return {
      ...x,
      tmin: v.min,
      tmax: v.max,
      tmin_lo: lo(x.tmin_lo, v.min),
      tmin_hi: hi(x.tmin_hi, v.min),
      tmax_lo: lo(x.tmax_lo, v.max),
      tmax_hi: hi(x.tmax_hi, v.max),
    };
  });
}
