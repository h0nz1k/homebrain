import { useEffect, useId, useInsertionEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as RKeyboardEvent,
  PointerEvent as RPointerEvent,
} from 'react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import { ErrorState, Pill, Skeleton } from '@homebrain/ui';
import type { Tone } from '@homebrain/ui';
import { getWeatherAdapter, type WeatherState } from '../adapter.js';
import type {
  BlendPoint,
  Condition,
  DailyPoint,
  PrecipVerificationRow,
  SourceMeta,
  SourceStatus,
  WeatherSnapshot,
} from '../contract.js';
import { weatherStyles } from './weatherStyles.js';
import { registerSkyColors, skyInk } from './skyGlass.js';
import { Card, Cell, cap, nf, signed } from './parts.js';
import { HourIcon } from './HourIcon.js';
import { currentFeelsLike } from './feelsLike.js';
import { HourlyChart } from './HourlyChart.js';
import {
  hourlyColumnTime,
  hourlyDayTitle,
  hourlyDegrees,
  hourlyDetailTime,
  hourlyFeelsLike,
  hourlyMillimetres,
  hourlySummary,
  hourlyWindow,
  isDaytimeShower,
  wet,
  isCurrentHour,
  skyMoment,
  skyMomentLabel,
  startsDay,
} from './hourly.js';
import { chartTimeMarks } from './chartTime.js';
import { RadarCard } from './RadarCard.js';
import { HistoryCard, YesterdayTodayCard, type HistoryState } from './HistoryCards.js';
import {
  PRECIP_MIN_PAIRS,
  PRECIP_MIN_WET,
  RAIN_FEW_WET_HOURS,
  commonSample,
  etsGrade,
  fewBlocker,
  outOfTen,
  rankPrecip,
  round2,
  sampleDays,
  wetHours,
} from './rainScore.js';
import { bandPath, smoothPath, type Pt } from './curve.js';
import {
  conditionSentence,
  dailyWithToday,
  dayRange,
  pragueDate,
  moonEvents,
  moonIllumination,
  moonLitPath,
  moonPhaseText,
  skyScene,
  type SkyMoon,
  type SkyScene,
  isSunDown,
  sunEvents,
} from './sky.js';

// ---------- formatting ----------
const hm = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short' });
const dayMonth = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
const fullDate = new Intl.DateTimeFormat('cs-CZ', {
  weekday: 'short',
  day: 'numeric',
  month: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const COMPASS = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];
const compass = (deg: number | null | undefined) =>
  deg == null ? '' : COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
function age(seconds: number | null | undefined): string {
  if (seconds == null) return '—';
  if (seconds < 90) return `před ${Math.max(1, Math.round(seconds))} s`;
  if (seconds < 5400) return `před ${Math.round(seconds / 60)} min`;
  return `před ${Math.round(seconds / 3600)} h`;
}
const CONDITION_CS: Record<Condition, string> = {
  clear: 'Jasno',
  partly: 'Polojasno',
  cloudy: 'Oblačno',
  overcast: 'Zataženo',
  rain: 'Déšť',
  heavy_rain: 'Silný déšť',
  snow: 'Sněžení',
  thunder: 'Bouřky',
  fog: 'Mlha',
  unknown: 'Neznámo',
};
const CONFIDENCE_CS = { high: 'Vysoká', medium: 'Střední', low: 'Nízká' } as const;
const CONFIDENCE_TONE: Record<string, Tone> = { high: 'ok', medium: 'accent', low: 'warn' };
const STATUS_TONE: Record<SourceStatus, Tone> = {
  fresh: 'ok',
  partial: 'warn',
  stale: 'warn',
  unavailable: 'crit',
  unbound: 'neutral',
};
const MODEL_COLOR: Record<string, string> = {
  blend: 'var(--hb-ac)',
  chmi_aladin_cz_1km: 'var(--hb-model-aladin)',
  icon_d2: 'var(--hb-model-icon-d2)',
  ecmwf_ifs: 'var(--hb-model-ecmwf)',
  gfs_seamless: 'var(--hb-model-gfs)',
  metno: 'var(--hb-model-met-no)',
  geosphere_claef_austria: 'var(--wx-m-arome)',
  icon_eu: 'var(--wx-m-icon-eu)',
  ukmo_seamless: 'var(--wx-m-ukmo)',
  ecmwf_aifs025_single: 'var(--wx-m-aifs)',
};
/** Night = sun below the horizon (central Czechia), not a fixed 7–18 h window. */
const isNight = (iso: string) => isSunDown(Date.parse(iso));

// ---------- small pieces ----------
/** A common weather glyph for the hero, forecast tiles and detailed views. */
function CondIcon({
  c,
  night = false,
  label,
  hero = false,
}: {
  c: Condition;
  night?: boolean;
  label?: string;
  hero?: boolean;
}) {
  const sun = c === 'clear' || c === 'partly';
  const cloud = c !== 'clear' && c !== 'fog' && c !== 'snow';
  return (
    <svg
      className={`wx-ic wx-ic--${c}${hero ? ' wx-ic--hero' : ''}`}
      data-hb-icon={hero ? 'lg' : ''}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {sun && !night && (
        <g className="wx-ic-sun">
          <circle cx={c === 'clear' ? 16 : 12} cy={c === 'clear' ? 16 : 11} r="5" />
          {c === 'clear' && (
            <path d="M16 3v3m0 20v3M3 16h3m20 0h3M7 7l2 2m14 14 2 2M7 25l2-2M23 9l2-2" />
          )}
        </g>
      )}
      {sun && night && <path className="wx-ic-moon" d="M21 19a8 8 0 0 1-9-11 9 9 0 1 0 9 11Z" />}
      {cloud && (
        <path className="wx-ic-cloud" d="M10 23a5 5 0 1 1 1-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8Z" />
      )}
      {c === 'fog' && <path className="wx-ic-cloud" d="M6 13h20M4 18h24M8 23h16" />}
      {(c === 'rain' || c === 'heavy_rain') && (
        <path
          className="wx-ic-rain"
          d={c === 'rain' ? 'M13 26l-1 3m7-3-1 3' : 'M11 26l-1 3m5-3-1 3m5-3-1 3m5-3-1 3'}
        />
      )}
      {c === 'snow' && (
        <path
          className="wx-ic-snow"
          d="M16 5v22M6.5 10.5l19 11M6.5 21.5l19-11M12 7l4 4 4-4M12 25l4-4 4 4M6 15l5.5-1.6L10 8M22 24l-1.5-5.4L26 17M6 17l5.5 1.6L10 24M22 8l-1.5 5.4L26 15"
        />
      )}
      {c === 'thunder' && <path className="wx-ic-bolt" d="m17 22-3 5h4l-2 4" />}
    </svg>
  );
}
// ---------- cards ----------
function ObservedSpark({ d, now }: { d: WeatherSnapshot; now: number }) {
  const fillId = useId();
  const pts = [
    ...d.observed.map((o) => ({ t: Date.parse(o.t), y: o.t2m })),
    ...(d.current.t2m != null && d.current.provenance.t2m !== 'blend'
      ? [{ t: now, y: d.current.t2m }]
      : []),
  ].filter((p) => Number.isFinite(p.y) && p.t >= now - 12 * 3600000);
  if (pts.length < 2) return null;
  const t0 = now - 12 * 3600000;
  const t1 = Math.max(now, pts[pts.length - 1]!.t);
  const ys = pts.map((p) => p.y);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const X = (t: number) => ((t - t0) / (t1 - t0 || 1)) * 1000;
  // curve lives in 22–82 % of the box: room for the inline max label above and min below
  const Y = (v: number) => 82 - ((v - lo) / (hi - lo || 1)) * 60;
  const line: Pt[] = pts.map((p) => [X(p.t), Y(p.y)]);
  const last = line[line.length - 1]!;
  const hours = Math.round((t1 - t0) / 3600000);
  const iMax = ys.indexOf(hi);
  const iMin = ys.indexOf(lo);
  // the “now” label owns the right edge; extremes that sit there fold into it
  const marks = [
    { i: iMax, k: 'max', up: true },
    { i: iMin, k: 'min', up: false },
  ].filter((m) => line[m.i]![0] < 820 && m.i !== pts.length - 1);
  return (
    <div className="wx-spark" data-testid="weather-observed-spark">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--hb-weather-measured)" stopOpacity=".2" />
            <stop offset="1" stopColor="var(--hb-weather-measured)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d={`${smoothPath(line)}L${last[0]},100L${line[0]![0]},100Z`}
          fill={`url(#${fillId})`}
        />
        <path d={smoothPath(line)} className="wx-spark-l" />
      </svg>
      <i
        className="wx-spark-dot"
        style={{ left: `${last[0] / 10}%`, top: `calc((100% - 18px) * ${last[1] / 100})` }}
        aria-hidden="true"
      />
      {marks.map((m) => (
        <span
          key={m.k}
          className={`wx-spark-m ${m.up ? 'up' : 'down'}`}
          style={{
            left: `${line[m.i]![0] / 10}%`,
            top: `calc((100% - 18px) * ${line[m.i]![1] / 100})`,
          }}
        >
          {m.k} <b>{nf(pts[m.i]!.y)}°</b>
        </span>
      ))}
      <span
        className="wx-spark-now"
        style={{ top: `calc((100% - 18px) * ${last[1] / 100})` }}
        data-testid="weather-observed-now"
      >
        <b>{nf(pts[pts.length - 1]!.y)}°</b>
      </span>
      <span className="wx-spark-x">
        <span>před {hours} h</span>
        <span>teď</span>
      </span>
    </div>
  );
}

function StationCard({ d, now }: { d: WeatherSnapshot; now: number }) {
  const s = d.station;
  const val = (k: string) => {
    const v = s.values[k]?.v;
    return typeof v === 'number' ? v : null;
  };
  const pt = s.derived.pressure_tendency;
  const statusLabel =
    s.status === 'fresh'
      ? 'živě'
      : s.status === 'stale'
        ? 'zastaralé'
        : s.status === 'unbound'
          ? 'nenastaveno'
          : 'nedostupné';
  const updated = s.updated_at ? (now - Date.parse(s.updated_at)) / 1000 : null;
  const t = d.current.t2m;
  // Delta vs station must come from the raw station measurement, not from current.t2m which
  // may fall back to the model blend when the station lacks t2m (see coordinator._current()).
  // Show the delta only when the station is fresh and has a numeric t2m reading.
  const stationT2m: number | null =
    s.status === 'fresh' && typeof s.values.t2m?.v === 'number' ? (s.values.t2m.v as number) : null;
  return (
    <Card
      title="Naměřeno"
      sub={`stanice · ${s.updated_at ? hm.format(new Date(s.updated_at)) : '—'}`}
      right={
        s.status !== 'fresh' && (
          <Pill tone={STATUS_TONE[s.status]} dot>
            {statusLabel}
            {updated != null ? ` · ${age(updated)}` : ''}
          </Pill>
        )
      }
      className="wx-station"
      testId="weather-station"
    >
      <ObservedSpark d={d} now={now} />
      <div className="wx-cells">
        <Cell
          label="Rosný bod"
          value={nf(d.current.td2m)}
          unit="°C"
          sub={
            t != null && d.current.td2m != null ? `rozdíl ${nf(t - d.current.td2m)} °C` : undefined
          }
        />
        <Cell
          label="Vlhkost"
          value={nf(d.current.rh, 0)}
          unit="%"
          sub={s.values.rh ? 'stanice' : 'model'}
        />
        <Cell
          label="Tlak"
          value={nf(d.current.msl)}
          unit="hPa"
          sub={pt ? `${pt.arrow} ${signed(pt.delta_hpa)} / 3 h` : 'tendence —'}
        />
        <Cell
          label="Vítr"
          value={nf(d.current.wind)}
          unit="m/s"
          sub={`${compass(d.current.wind_dir)} · nár. ${nf(d.current.gust)}`}
        />
        <Cell
          label="Srážky dnes"
          value={nf(d.current.rain_today)}
          unit="mm"
          sub={`${nf(val('rain_rate'))} mm/h`}
        />
        <Cell
          label="Záření"
          value={nf(val('solar'), 0)}
          unit="W/m²"
          sub={`UV ${nf(val('uv'), 0)}`}
        />
        <Cell
          label="Dnes max / min"
          value={`${nf(s.derived.today_max?.v)} / ${nf(s.derived.today_min?.v)}`}
          unit="°C"
          sub={
            s.derived.today_max && s.derived.today_min
              ? `${hm.format(new Date(s.derived.today_max.at))} · ${hm.format(new Date(s.derived.today_min.at))}`
              : 'od spuštění'
          }
        />
        <Cell
          label="Uvnitř"
          value={nf(val('indoor_t'))}
          unit="°C"
          sub={val('indoor_rh') != null ? `${nf(val('indoor_rh'), 0)} %` : undefined}
        />
        {val('t_house') != null && (
          <Cell
            label={'Venku u\u00a0domu (sever)'}
            value={nf(val('t_house'))}
            unit="°C"
            sub={
              stationT2m != null
                ? `${signed(val('t_house')! - stationT2m)}\u00a0°C oproti\u00a0stanici`
                : undefined
            }
            testId="weather-house-temp"
            wide
          />
        )}
      </div>
    </Card>
  );
}

const LEVEL_TONE: Record<number, Tone> = { 1: 'warn', 2: 'severe', 3: 'crit', 4: 'crit' };

/** End of a warning: only the time when it ends on the same day as it starts (or as now). */
function untilLabel(onset: string | null | undefined, expires: string, now: string): string {
  const end = new Date(expires);
  const start = new Date(onset && Date.parse(onset) > Date.parse(now) ? onset : now);
  return end.toDateString() === start.toDateString() ? hm.format(end) : cap(fullDate.format(end));
}

/** The one place a ČHMÚ warning is shown (#64): inside the hero on the shared glass. */
function WarningsPanel({ d }: { d: WeatherSnapshot }) {
  const ws = d.warnings;
  const regional = ws.every((w) => w.region_filtered) && d.location.region;
  const src = d.sources.find((s) => s.id === 'chmi:alerts');
  const now = Date.parse(d.generated_at);
  const span = 48 * 3600000;
  const pct = (t: number) => Math.min(100, Math.max(0, ((t - now) / span) * 100));
  const scope =
    d.location.area && ws.every((w) => w.area)
      ? `ORP ${d.location.area.name}`
      : regional
        ? 'váš kraj'
        : 'celá ČR';
  if (ws.length === 0)
    return (
      <aside className="wx-hw wx-hw--ok" data-testid="weather-warnings" aria-label="Výstrahy ČHMÚ">
        <Pill tone="ok" dot>
          Bez výstrah
        </Pill>
        <span className="wx-hw-sub">
          ČHMÚ · {scope} · {age(src?.age_s)}
        </span>
      </aside>
    );
  const top = Math.max(...ws.map((w) => w.level));
  const areaShown = d.location.area && ws.every((w) => w.area === d.location.area?.name);
  return (
    <aside
      id="vystrahy"
      className="wx-hw"
      data-level={top}
      data-testid="weather-warnings"
      aria-label="Výstrahy ČHMÚ"
    >
      {ws.map((w, i) => (
        <article
          key={w.id}
          className="wx-hw-item"
          data-level={w.level}
          role={i === 0 ? 'alert' : undefined}
          data-testid={i === 0 ? 'weather-alert-banner' : undefined}
        >
          <div className="wx-hw-h">
            <Pill tone={LEVEL_TONE[w.level] ?? 'warn'} variant="solid">
              {w.level_label} výstraha
            </Pill>
            <b className="wx-hw-e">{w.event}</b>
          </div>
          <span className="wx-hw-t">
            {w.onset && Date.parse(w.onset) > now
              ? cap(fullDate.format(new Date(w.onset)))
              : 'Platí teď'}
            {' – '}
            {w.expires ? untilLabel(w.onset, w.expires, d.generated_at) : 'do odvolání'}
            {w.area && ` · ORP ${w.area}`}
          </span>
          {i === 0 && w.description && <p className="wx-hw-d">{w.description}</p>}
          {i === 0 && w.instruction && (
            <details className="wx-hw-more">
              <summary>Co dělat</summary>
              <p>{w.instruction}</p>
            </details>
          )}
        </article>
      ))}
      <div className="wx-hw-tl" data-testid="weather-warn-timeline" aria-label="Platnost 48 h">
        <div className="wx-hw-track">
          {ws.map((w) => {
            const a = pct(w.onset ? Date.parse(w.onset) : now);
            const b = pct(w.expires ? Date.parse(w.expires) : now + span);
            return (
              <i
                key={w.id}
                className="wx-hw-seg"
                data-level={w.level}
                style={{ left: `${a}%`, width: `${Math.max(2, b - a)}%` }}
                title={w.event}
              />
            );
          })}
        </div>
        <div className="wx-hw-tlx">
          <span>teď</span>
          <span>+24 h</span>
          <span>+48 h</span>
        </div>
      </div>
      <p className="wx-hw-foot">
        ČHMÚ (CC BY 4.0) · {!areaShown && `${scope} · `}
        {age(src?.age_s)} ·{' '}
        <a
          href="https://www.chmi.cz/predpovedi/vystrahy-a-informace"
          target="_blank"
          rel="noreferrer"
        >
          všechny výstrahy
        </a>
      </p>
    </aside>
  );
}

/**
 * Base colours for the single sky behind the whole page. The light variants fall back to the
 * dark palette, including when a picked hour changes the scene (#228). The colours are registered
 * custom properties (`registerSkyColors`), so a changed scene eases in instead of snapping.
 */
function skyVars(scene: SkyScene): CSSProperties {
  return {
    '--sky-a': scene.top,
    '--sky-b': scene.bottom,
    '--sky-glow': scene.glow,
    '--sky-x': `${scene.glowX}%`,
    '--sky-y': `${scene.glowY}%`,
    '--sky-la': scene.light?.top ?? scene.top,
    '--sky-lb': scene.light?.bottom ?? scene.bottom,
    '--sky-lglow': scene.light?.glow ?? scene.glow,
  } as CSSProperties;
}

/**
 * The Moon in the header sky (#227): lit part over a faint earthshine disc, placed by azimuth
 * and altitude, with a soft moonlight halo on the sky behind it. Both stay mounted while hidden,
 * so they fade out where they last stood.
 */
function SkyMoonDisc({ moon }: { moon: SkyMoon | null }) {
  const [last, setLast] = useState(moon);
  const key = (m: SkyMoon | null) => m && `${m.x}|${m.depth}|${m.fraction}|${m.waxing}`;
  if (moon && key(moon) !== key(last)) setLast(moon);
  const shown = moon ?? last;
  if (!shown) return null;
  const path = moonLitPath(shown.fraction, shown.waxing, 20);
  const place = {
    '--wx-moon-x': `${shown.x}%`,
    '--wx-moon-depth': shown.depth,
  } as CSSProperties;
  const opacity = moon ? moon.opacity : 0;
  return (
    <>
      {/* Moonlight on the sky: brighter with the lit fraction, always centred on the disc. */}
      <div
        className="wx-moon-halo"
        aria-hidden="true"
        data-testid="weather-moon-halo"
        style={{ ...place, opacity: opacity * (0.35 + 0.65 * shown.fraction) }}
      />
      <svg
        className="wx-moon"
        viewBox="-24 -24 48 48"
        aria-hidden="true"
        data-testid="weather-moon"
        data-hidden={moon ? undefined : 'true'}
        data-moon-fraction={shown.fraction.toFixed(2)}
        data-moon-waxing={shown.waxing}
        style={
          {
            ...place,
            // Halo radius by lit fraction: about 12 px for a thin crescent, 40 px at full moon.
            '--wx-moon-glow': `${Math.round(10 + shown.fraction * 30)}px`,
            opacity,
          } as CSSProperties
        }
      >
        <circle r="20" className="wx-moon-dark" />
        {path && <path d={path} className="wx-moon-lit" />}
      </svg>
    </>
  );
}

/** Today's moon phase and its next rise or set, for the hero meta line. */
function moonMeta(now: number): string {
  const text = moonPhaseText(moonIllumination(new Date(now)));
  const next = moonEvents(now, now + 24 * 3_600_000)[0];
  if (!next) return text;
  return `${text} · ${next.type === 'rise' ? 'vychází' : 'zapadá'} ${hm.format(next.time)}`;
}

/** Current observation and the single ČHMÚ warning surface above the hourly forecast. */
function WeatherHero({
  d,
  scene,
  observed,
  moment,
  feelsLike,
}: {
  d: WeatherSnapshot;
  /** The sky drawn behind the hero (possibly a picked moment); it decides the ink. */
  scene: SkyScene;
  /** The sky now: measured values, the icon and the sentence always belong to it. */
  observed: SkyScene;
  /**
   * Caption of a previewed moment ("dnes 19:00"), null for now – then no caption is drawn. Only
   * the sky follows it; the reset action belongs to the hourly header.
   */
  moment: string | null;
  /** The apparent temperature now, the same value the "Teď" row of the strip shows. */
  feelsLike: number | null;
}) {
  const t = d.current.t2m;
  const trend = d.station.derived.temp_trend_c_h;
  const range = dayRange(d);
  const nModels = d.hourly[1]?.contributors.length ?? d.models.length;
  const fc = d.sources.find((s) => s.id.startsWith('om:') && s.age_s != null);
  const st = d.station.status;
  return (
    <section
      className="wx-hero"
      data-sky={`${scene.phase}-${scene.group}`}
      data-wx-bright={scene.light ? 'true' : undefined}
      data-testid="weather-hero"
      aria-label="Teď"
    >
      <div className="wx-hero-main">
        <h1 className="wx-h1 wx-sr">Počasí</h1>
        <div className="wx-hero-summary">
          <p className="wx-hero-k">
            <i className={`wx-dot wx-dot--${STATUS_TONE[st]}`} aria-hidden="true" />
            Doma
            {d.location.elevation_m != null && (
              <span
                data-testid="weather-elevation"
                title={
                  d.location.elevation_source === 'option'
                    ? 'Výška z nastavení HomeBrain (v Home Assistantu není vyplněná)'
                    : undefined
                }
              >
                {` · ${nf(d.location.elevation_m, 0)} m n. m.`}
              </span>
            )}
            {' · '}
            {st === 'fresh' ? 'stanice živě' : st === 'stale' ? 'stanice zastaralá' : 'bez stanice'}
          </p>
          <div className="wx-hero-now">
            <span className="wx-hero-t" data-testid="weather-now-temp">
              {nf(t)}
              <span className="wx-hero-u">°C</span>
            </span>
            <CondIcon
              c={d.current.condition}
              night={observed.night}
              label={CONDITION_CS[d.current.condition]}
              hero
            />
          </div>
          <p className="wx-hero-s" data-testid="weather-hero-sentence">
            {conditionSentence(d, observed.night)}
          </p>
          <ul className="wx-hero-meta">
            <li>
              Pocitově <b data-testid="weather-feels-like">{nf(feelsLike)}°</b>
            </li>
            {range.min != null && range.max != null && (
              <li>
                Dnes <b>{nf(range.min, 0)}°</b> až <b>{nf(range.max, 0)}°</b>
              </li>
            )}
            {trend != null && Math.abs(trend) > 0.2 && (
              <li>
                {trend > 0 ? 'Otepluje se' : 'Ochlazuje se'} <b>{signed(trend)} °C/h</b>
              </li>
            )}
            <li data-testid="weather-moon-phase">{moonMeta(Date.parse(d.generated_at))}</li>
          </ul>
          <p className="wx-hero-src">
            <span>
              Mix {nModels} modelů · aktualizace {age(fc?.age_s)}
            </span>
            {moment && (
              <span className="wx-sky-moment" data-testid="weather-sky-moment">
                Náhled oblohy: <b>{moment}</b>
              </span>
            )}
          </p>
        </div>
      </div>
      <WarningsPanel d={d} />
    </section>
  );
}

/** Models drawn by default (highest weights); the rest are one legend tap away. */
const DEFAULT_MODELS = 3;
type Variable = 't2m' | 'precip' | 'wind' | 'msl';
const VAR_LABEL: Record<Variable, [string, string]> = {
  t2m: ['Teplota', '°C'],
  precip: ['Srážky', 'mm/h'],
  wind: ['Vítr', 'm/s'],
  msl: ['Tlak', 'hPa'],
};
function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step)
    out.push(Math.round(v * 100) / 100);
  return out;
}
function ModelsCard({ d, now }: { d: WeatherSnapshot; now: number }) {
  const [v, setV] = useState<Variable>('t2m');
  const ranked = useMemo(() => [...d.models].sort((a, b) => b.weight - a.weight), [d.models]);
  const [shown, setShown] = useState<Set<string>>(
    () => new Set(ranked.slice(0, DEFAULT_MODELS).map((m) => m.id)),
  );
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const fillId = useId();
  // r3: one highlighted model (most accurate vs. the station, else the heaviest weight);
  // the other drawn models stay thin and quiet so the mix + best model read at a glance.
  const mae = new Map(
    d.verification.filter((r) => r.enough && r.source !== 'blend').map((r) => [r.source, r.mae]),
  );
  const bestId = [...mae.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] ?? ranked[0]?.id ?? null;
  const colorOf = (id: string) =>
    id === bestId && mae.has(id) ? 'var(--wx-best)' : (MODEL_COLOR[id] ?? 'var(--hb-t3)');
  const hiId =
    focus ??
    (bestId && shown.has(bestId) ? bestId : (ranked.find((m) => shown.has(m.id))?.id ?? null));
  const t0 = now - 12 * 3600000;
  const t1 = now + 48 * 3600000;
  const x = (t: string | number) =>
    ((Number(typeof t === 'string' ? Date.parse(t) : t) - t0) / (t1 - t0)) * 1000;
  const blend = d.hourly.map((p) => ({ t: p.t, y: p[v] as number | null, lo: p.p10, hi: p.p90 }));
  const series = ranked
    .filter((m) => shown.has(m.id))
    .map((m) => ({
      id: m.id,
      label: m.label,
      weight: m.weight,
      pts: m.points.map((p) => ({ t: p.t, y: p[v] })),
    }));
  const all = [
    ...blend.flatMap((p) => [p.y, v === 't2m' ? p.lo : null, v === 't2m' ? p.hi : null]),
    ...series.flatMap((s) => s.pts.map((p) => p.y)),
    ...(v === 't2m' ? d.observed.map((o) => o.t2m) : []),
  ].filter((n): n is number => n != null);
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (v === 'precip') lo = 0;
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  const pad = (hi - lo) * 0.08 || 1;
  lo = v === 'precip' ? 0 : lo - pad;
  hi += pad;
  const y = (n: number) => 240 - ((n - lo) / (hi - lo)) * 230;
  const pts = (list: { t: string; y: number | null }[]): Pt[] =>
    list.filter((p) => p.y != null).map((p) => [x(p.t), y(p.y!)]);
  const blendPts = pts(blend);
  const band =
    v === 't2m'
      ? bandPath(
          blend.filter((p) => p.hi != null && p.lo != null).map((p) => [x(p.t), y(p.hi!)]),
          blend.filter((p) => p.hi != null && p.lo != null).map((p) => [x(p.t), y(p.lo!)]),
        )
      : '';
  const area =
    v !== 't2m' && blendPts.length > 1
      ? `${smoothPath(blendPts)}L${blendPts[blendPts.length - 1]![0]},250L${blendPts[0]![0]},250Z`
      : '';
  const ticks = niceTicks(lo, hi);
  // measured series ends at the live station reading; a dashed connector marks the hand-over
  // to the blend at “now” so the step between measurement and forecast is explicit, not a gap.
  const obsNow =
    v === 't2m' && d.current.t2m != null && d.current.provenance.t2m !== 'blend'
      ? d.current.t2m
      : null;
  const obsPts = [
    ...d.observed.map((o) => ({ t: o.t, y: o.t2m })),
    ...(obsNow != null ? [{ t: new Date(now).toISOString(), y: obsNow }] : []),
  ];
  let blendNow: number | null = null;
  for (let i = 0; i + 1 < blend.length; i++) {
    const a = blend[i]!;
    const b = blend[i + 1]!;
    const ta = Date.parse(a.t);
    const tb = Date.parse(b.t);
    if (a.y != null && b.y != null && ta <= now && now <= tb) {
      blendNow = a.y + ((b.y - a.y) * (now - ta)) / (tb - ta || 1);
      break;
    }
  }
  const { midnights, xLabels } = chartTimeMarks(t0, t1);
  const [label, unit] = VAR_LABEL[v];
  const digits = v === 'precip' || v === 'wind' ? 1 : v === 'msl' ? 0 : 1;
  // hover / tap tooltip: snap to the nearest hourly blend sample
  const tip = hover == null ? null : d.hourly[hover];
  const valueAt = (list: { t: string; y: number | null }[], t: number) => {
    let best: { t: string; y: number | null } | undefined;
    for (const p of list)
      if (!best || Math.abs(Date.parse(p.t) - t) < Math.abs(Date.parse(best.t) - t)) best = p;
    return best && Math.abs(Date.parse(best.t) - t) <= 45 * 60000 ? best.y : null;
  };
  const onPoint = (e: RPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const tt = t0 + ((e.clientX - r.left) / (r.width || 1)) * (t1 - t0);
    let bi = -1;
    d.hourly.forEach((p, i) => {
      if (bi < 0 || Math.abs(Date.parse(p.t) - tt) < Math.abs(Date.parse(d.hourly[bi]!.t) - tt))
        bi = i;
    });
    setHover(bi < 0 ? null : bi);
  };
  const toggle = (id: string) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allShown = shown.size === ranked.length;
  // direct labels at the line ends (mix + highlighted model), nudged apart when they'd touch
  const lastPt = (list: Pt[]) => list[list.length - 1];
  const hiSeries = series.find((s) => s.id === hiId);
  const endLabels = [
    { id: 'blend', label: 'Mix', c: 'var(--hb-ac)', p: lastPt(blendPts) },
    ...(hiSeries
      ? [
          {
            id: hiSeries.id,
            label: hiSeries.label,
            c: colorOf(hiSeries.id),
            p: lastPt(pts(hiSeries.pts)),
          },
        ]
      : []),
  ]
    .filter((l): l is typeof l & { p: Pt } => l.p != null)
    .map((l) => ({ id: l.id, label: l.label, c: l.c, x: l.p[0], y: l.p[1], ey: l.p[1] }));
  if (endLabels.length === 2) {
    const [a, b] = endLabels as [(typeof endLabels)[0], (typeof endLabels)[0]];
    const gap = 22 - Math.abs(a.y - b.y);
    if (gap > 0) {
      const up = a.y <= b.y ? a : b;
      const dn = up === a ? b : a;
      up.y -= gap / 2;
      dn.y += gap / 2;
    }
  }
  const tipT = tip ? Date.parse(tip.t) : 0;
  const tipX = tip ? x(tip.t) : 0;
  const tipRows = tip
    ? [
        ...(v === 't2m' && tipT <= now + 30 * 60000
          ? [
              {
                id: 'obs',
                label: 'Naměřeno',
                c: 'var(--hb-weather-measured)',
                y: valueAt(obsPts, tipT),
              },
            ]
          : []),
        { id: 'blend', label: 'Mix', c: 'var(--hb-ac)', y: tip[v] as number | null },
        ...series.map((s) => ({
          id: s.id,
          label: s.label,
          c: colorOf(s.id),
          y: valueAt(s.pts, tipT),
        })),
      ].filter((r) => r.y != null)
    : [];
  return (
    <Card
      title="Porovnání modelů"
      sub={`${label.toLowerCase()} · −12 h až +48 h`}
      className="wx-models"
      testId="weather-models"
      right={
        <div className="wx-seg" role="tablist" aria-label="Veličina">
          {(Object.keys(VAR_LABEL) as Variable[]).map((key) => (
            <button
              key={key}
              role="tab"
              aria-selected={key === v}
              className={key === v ? 'on' : ''}
              onClick={() => setV(key)}
            >
              {VAR_LABEL[key][0]}
            </button>
          ))}
        </div>
      }
    >
      <div
        className="wx-chart"
        role="img"
        aria-label={`${label}: naměřeno, mix modelů a ${series.length} z ${ranked.length} modelů`}
        onPointerMove={onPoint}
        onPointerDown={onPoint}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        onPointerCancel={() => setHover(null)}
        data-testid="weather-models-chart"
      >
        <svg viewBox="0 0 1000 250" preserveAspectRatio="none">
          <defs>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--hb-ac)" stopOpacity=".26" />
              <stop offset="1" stopColor="var(--hb-ac)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((tk) => (
            <line key={tk} x1="0" x2="1000" y1={y(tk)} y2={y(tk)} className="wx-grid" />
          ))}
          {midnights.map((m) => (
            <line key={m} x1={x(m)} x2={x(m)} y1="0" y2="250" className="wx-grid wx-grid--day" />
          ))}
          <rect x={x(now)} y="0" width={1000 - x(now)} height="250" className="wx-future" />
          {band && <path d={band} className="wx-band" />}
          {area && <path d={area} fill={`url(#${fillId})`} />}
          {[...series]
            .sort((a, b) => Number(a.id === hiId) - Number(b.id === hiId))
            .map((s) => (
              <path
                key={s.id}
                d={smoothPath(pts(s.pts))}
                className={`wx-line wx-line--model ${s.id === hiId ? 'is-hi' : ''}`}
                style={{ stroke: colorOf(s.id) }}
              />
            ))}
          <path
            d={smoothPath(blendPts)}
            className="wx-line wx-line--blend"
            data-testid="weather-models-blend"
          />
          {v === 't2m' && <path d={smoothPath(pts(obsPts))} className="wx-line wx-line--obs" />}
          {obsNow != null && blendNow != null && (
            <line
              x1={x(now)}
              x2={x(now)}
              y1={y(obsNow)}
              y2={y(blendNow)}
              className="wx-handover"
              data-testid="weather-handover"
            />
          )}
          <line x1={x(now)} x2={x(now)} y1="0" y2="250" className="wx-now" />
        </svg>
        {ticks.map((tk) => (
          <span key={tk} className="wx-ylab" style={{ top: `${(y(tk) / 250) * 100}%` }}>
            {nf(tk, v === 'precip' ? 1 : 0)}
            {v === 't2m' ? '°' : ''}
          </span>
        ))}
        {obsNow != null && (
          <i
            className="wx-nowdot"
            style={{ left: `${x(now) / 10}%`, top: `${(y(obsNow) / 250) * 100}%` }}
            aria-hidden="true"
          />
        )}
        <span className="wx-nowlab" style={{ left: `${x(now) / 10}%` }}>
          teď
        </span>
        {endLabels.map((l) => (
          <span
            key={l.id}
            className={`wx-endlab ${l.id === 'blend' ? 'is-blend' : ''}`}
            style={{ top: `${(l.y / 250) * 100}%`, '--c': l.c } as CSSProperties}
          >
            {l.label}
          </span>
        ))}
        {endLabels
          .filter((l) => l.x < 985)
          .map((l) => (
            <i
              key={l.id}
              className="wx-enddot"
              style={{ left: `${l.x / 10}%`, top: `${(l.ey / 250) * 100}%`, background: l.c }}
              aria-hidden="true"
            />
          ))}
        {tip && (
          <>
            <i className="wx-tip-guide" style={{ left: `${tipX / 10}%` }} aria-hidden="true" />
            {tipRows.map((r) => (
              <i
                key={r.id}
                className="wx-tip-dot"
                style={{
                  left: `${tipX / 10}%`,
                  top: `${(y(r.y!) / 250) * 100}%`,
                  background: r.c,
                }}
                aria-hidden="true"
              />
            ))}
            <div
              className={`wx-tip ${tipX > 620 ? 'wx-tip--l' : ''}`}
              style={{ left: `${tipX / 10}%` }}
              data-testid="weather-models-tip"
            >
              <b>
                {cap(weekday.format(new Date(tip.t)))} {hm.format(new Date(tip.t))}
              </b>
              {tipRows.map((r) => (
                <span key={r.id} className="wx-tip-r">
                  <i style={{ background: r.c }} />
                  {r.label}
                  <em>
                    {nf(r.y, digits)} {v === 't2m' ? '°' : unit}
                  </em>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="wx-xlabs">
        {xLabels.map((m) => (
          <span
            key={m}
            className={new Date(m).getHours() === 0 ? undefined : 'wx-xl-noon'}
            style={{ left: `${x(m) / 10}%` }}
          >
            {new Date(m).getHours() === 0 ? `${cap(weekday.format(new Date(m)))} 0:00` : '12:00'}
          </span>
        ))}
      </div>
      <div className="wx-legend" data-testid="weather-models-legend">
        <div className="wx-lg-key">
          {v === 't2m' && (
            <span className="wx-lg">
              <i className="wx-sw wx-sw--obs" /> Naměřeno
            </span>
          )}
          <span className="wx-lg">
            <i className="wx-sw wx-sw--blend" /> Mix vážený
          </span>
          {v === 't2m' && (
            <span className="wx-lg">
              <i className="wx-sw wx-sw--band" /> Rozptyl P10–P90
            </span>
          )}
        </div>
        <div className="wx-lg-models" role="group" aria-label="Modely v grafu">
          {[...ranked]
            .sort((a, b) => Number(b.id === bestId) - Number(a.id === bestId))
            .map((m) => {
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`wx-lg-btn ${m.id === bestId ? 'is-best' : ''} ${m.id === hiId ? 'is-hi' : ''}`}
                  aria-pressed={shown.has(m.id)}
                  onClick={() => toggle(m.id)}
                  onPointerEnter={() => shown.has(m.id) && setFocus(m.id)}
                  onPointerLeave={() => setFocus(null)}
                  onFocus={() => shown.has(m.id) && setFocus(m.id)}
                  onBlur={() => setFocus(null)}
                  style={{ '--c': colorOf(m.id) } as CSSProperties}
                >
                  <i />
                  <span className="wx-lg-n">{m.label}</span>
                  <span className="wx-lg-w">{Math.round(m.weight * 100)} %</span>
                  {m.id === bestId && mae.has(m.id) && (
                    <span
                      className="wx-lg-best"
                      title={`nejpřesnější samostatný model · průměrná chyba ${nf(mae.get(m.id), 2)} °C`}
                      aria-label="nejpřesnější samostatný model"
                    >
                      ★ nejpřesnější
                    </span>
                  )}
                </button>
              );
            })}
          <button
            type="button"
            className="wx-lg-all"
            onClick={() =>
              setShown(
                new Set((allShown ? ranked.slice(0, DEFAULT_MODELS) : ranked).map((m) => m.id)),
              )
            }
          >
            {allShown ? 'Jen hlavní' : 'Všechny modely'}
          </button>
        </div>
      </div>
      <p className="wx-foot">
        {unit} · teplota modelů po korekci systematické odchylky vůči stanici, kde je dost dat
        {obsNow != null && blendNow != null && (
          <>
            {' '}
            · teď naměřeno {nf(obsNow)}°, mix {nf(blendNow)}°
          </>
        )}
      </p>
    </Card>
  );
}

function biasText(b: number): string {
  if (Math.abs(b) < 0.05) return 'bez odchylky';
  return b > 0 ? `teplejší o ${nf(b)}°` : `chladnější o ${nf(-b)}°`;
}
function TempScore({ d }: { d: WeatherSnapshot }) {
  const rows = d.verification.filter((r) => r.enough).sort((a, b) => a.mae - b.mae);
  const label = (id: string) =>
    id === 'blend' ? 'Mix (vážený)' : (d.models.find((m) => m.id === id)?.label ?? id);
  const bestMae = Math.min(...rows.map((r) => r.mae));
  const blend = rows.find((r) => r.source === 'blend');
  const best = rows.find((r) => r.source !== 'blend');
  const weight = (id: string) => d.models.find((m) => m.id === id)?.weight;
  return (
    <>
      {rows.length === 0 ? (
        <p className="wx-empty">
          Skóre se zobrazí po nasbírání alespoň 48 párů předpověď–měření (zhruba 2 dny provozu
          stanice).
        </p>
      ) : (
        <>
          <ol className="wx-rank" aria-label="Pořadí podle přesnosti">
            {rows.map((r, i) => {
              const w = weight(r.source);
              return (
                <li
                  key={r.source}
                  className={`wx-rank-i ${r.source === 'blend' ? 'is-blend' : ''}`}
                  style={{ '--c': MODEL_COLOR[r.source] ?? 'var(--hb-t3)' } as CSSProperties}
                >
                  <span className="wx-rank-n">{i + 1}</span>
                  <span className="wx-rank-name">
                    <i aria-hidden="true" />
                    {label(r.source)}
                  </span>
                  <span className="wx-rank-v" aria-label={`průměrná chyba ${nf(r.mae, 2)} °C`}>
                    {nf(r.mae, 2)}°
                  </span>
                  <span className="wx-rank-bar" aria-hidden="true">
                    <i style={{ width: `${Math.max(8, (bestMae / r.mae) * 100)}%` }} />
                  </span>
                  <span className="wx-rank-sub">
                    {biasText(r.bias)}
                    {r.source === 'blend'
                      ? ' · všechny modely'
                      : w != null
                        ? ` · váha ${Math.round(w * 100)} %`
                        : ''}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="wx-rank-k">Delší pruh = přesnější · číslo = průměrná chyba proti stanici</p>
          {blend && best && blend.mae < best.mae && (
            <p className="wx-info">
              <b>Mix je o {Math.round((1 - blend.mae / best.mae) * 100)} % přesnější</b> než
              nejlepší samostatný model ({label(best.source)}).
            </p>
          )}
        </>
      )}
    </>
  );
}

/** Lead bucket shown: own archive (0–24 h) once it has verified rows, else Previous Runs. */
function precipBucket(rows: PrecipVerificationRow[]): string | null {
  for (const lead of ['0-24', '24-48', '48-72'])
    if (rows.some((r) => r.lead === lead && r.enough)) return lead;
  return null;
}
const leadText = (lead: string | null) =>
  lead === '24-48'
    ? 'předpověď 1–2 dny dopředu'
    : lead === '48-72'
      ? 'předpověď 2–3 dny dopředu'
      : 'předpověď na příští den';
const daysCs = (n: number) => (n === 1 ? 'den' : n >= 2 && n <= 4 ? 'dny' : 'dní');
const NB2 = ' ';
/** "86 hodin s deštěm za 40 dní" – the one term for the sample everywhere. */
function sampleText(wet: number, days: number): string {
  const hours = wet === 1 ? 'hodina' : wet >= 2 && wet <= 4 ? 'hodiny' : 'hodin';
  return `${wet}${NB2}${hours} s deštěm za ${days}${NB2}${daysCs(days)}`;
}
const xOf10 = (v: number | null) => (v == null ? '–' : `${v}${NB2}z${NB2}10`);

/** Labels of the precipitation weights of the blend, heaviest first (from the snapshot). */
function blendParts(d: WeatherSnapshot, label: (id: string) => string): string | null {
  const h = d.hourly[0];
  const ws = [...(h?.precip_contributors ?? h?.contributors ?? [])]
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  if (ws.length === 0) return null;
  // never truncated: the first three by weight, the rest as a count („a 2 další“, „a 6 dalších“)
  const names = ws.slice(0, 3).map((c) => label(c.source));
  const more = ws.length - names.length;
  // Czech count agreement: „a 1 další“, „a 2–4 další“, „a 5+ dalších“
  const moreWord = more >= 5 ? 'dalších' : 'další';
  return `vážený průměr ${names.join(', ')}${more > 0 ? ` a${NB2}${more}${NB2}${moreWord}` : ''}`;
}

/**
 * Header lines of the rain tab: the common sample once (rows only repeat it when theirs differs)
 * and Mix's own sample right next to it – Mix is scored only out of sample.
 */
function precipSample(d: WeatherSnapshot): { all: string; mix: string | null } | null {
  const rows = (d.verification_precip ?? []).filter((r) => r.enough);
  const lead = precipBucket(d.verification_precip ?? []);
  const inBucket = rows.filter((r) => r.lead === lead);
  const s = commonSample(inBucket);
  if (!s) return null;
  const b = inBucket.find((r) => r.source === 'blend');
  return {
    all: `hodnoceno ${sampleText(s.wet, s.days)}`,
    mix: b
      ? `Mix ${sampleText(wetHours(b), sampleDays(b))}${
          b.out_of_sample ? ', jen dny, ze kterých se neučil' : ''
        }`
      : null,
  };
}

function PrecipScore({ d }: { d: WeatherSnapshot }) {
  const all = d.verification_precip ?? [];
  const lead = precipBucket(all);
  const inBucket = all.filter((r) => r.lead === lead);
  const { rows: ranked, noise } = rankPrecip(inBucket.filter((r) => r.enough));
  const few = inBucket.filter((r) => !r.enough);
  const label = (id: string) =>
    id === 'blend' ? 'Mix' : (d.models.find((m) => m.id === id)?.label ?? id);
  const info = d.verification_info;
  if (ranked.length === 0) {
    const most = [...all].sort((a, b) => b.n - a.n)[0];
    return (
      <div className="wx-empty" data-testid="weather-score-rain-empty">
        <p>
          <b>
            {upper1(
              most
                ? fewBlocker(most)
                : `zatím málo dat: 0 z ${PRECIP_MIN_PAIRS} potřebných porovnání`,
            )}
            .
          </b>{' '}
          Skóre deště se ukáže, až bude aspoň {PRECIP_MIN_PAIRS} porovnání předpovědi se
          srážkoměrem, z toho {PRECIP_MIN_WET} s deštěm.
        </p>
        <p>
          Porovnává se jednou za noc
          {info?.status === 'unbound' ? ' – chybí navázaný denní srážkoměr stanice' : ''}.
        </p>
      </div>
    );
  }
  const common = commonSample(ranked.map((r) => r.row));
  const bestWet = Math.max(...ranked.map((r) => wetHours(r.row)));
  const mix = blendParts(d, label);
  return (
    <>
      {bestWet < RAIN_FEW_WET_HOURS && (
        <p className="wx-info wx-info--warn" data-testid="weather-score-rain-few">
          <b>Pořadí je zatím orientační</b> – nejvíc {bestWet} z {RAIN_FEW_WET_HOURS} hodin s
          deštěm, po kterých se pořadí ustálí.
        </p>
      )}
      <div className="wx-prank-head" aria-hidden="true">
        <span />
        <span>Model</span>
        <span>Skóre 0–1</span>
        <span />
        <span>
          zachytil<small>z 10 hodin s deštěm</small>
        </span>
        <span>
          planý poplach<small>z 10 předpovědí deště</small>
        </span>
      </div>
      <ol
        className="wx-prank"
        aria-label="Pořadí podle trefy deště"
        data-testid="weather-score-rain"
      >
        {ranked.map((rr, i) => {
          const { row: r, ets } = rr;
          const h = r.hourly['0.2'];
          const grade = etsGrade(ets);
          const blend = r.source === 'blend';
          // Mix's sample is stated in the header next to the common one
          const own =
            !blend && common && (wetHours(r) !== common.wet || sampleDays(r) !== common.days)
              ? sampleText(wetHours(r), sampleDays(r))
              : null;
          const hit = outOfTen(h?.pod);
          const fa = outOfTen(h?.far);
          const prev = i > 0 ? ranked[i - 1]! : null;
          return (
            <li
              key={r.source}
              className={`wx-prank-i ${rr.nearPrev ? 'is-near' : ''}`}
              style={{ '--c': MODEL_COLOR[r.source] ?? 'var(--hb-t3)' } as CSSProperties}
              data-testid={`weather-score-rain-${r.source}`}
            >
              {rr.nearPrev && prev && noise != null && (
                <span
                  className="wx-prank-near"
                  role="img"
                  aria-label={`téměř stejně jako ${label(prev.row.source)}: rozdíl ${nf(rr.diffPrev, 2)} je menší než ${nf(noise, 2)}`}
                  title={`rozdíl ${nf(rr.diffPrev, 2)} < ${nf(noise, 2)} – pořadí není spolehlivé`}
                  data-testid="weather-score-rain-near"
                >
                  ≈
                </span>
              )}
              <span className="wx-rank-n" aria-label={`${rr.rank}. místo`}>
                {rr.rank}.
              </span>
              <span className="wx-prank-name">
                <span className="wx-prank-nl">
                  <i aria-hidden="true" />
                  <span className="wx-rank-name">{label(r.source)}</span>
                  {blend && <span className="wx-chip">kombinace</span>}
                </span>
              </span>
              {((blend && mix) || own) && (
                <span className="wx-prank-notes">
                  {blend && mix && <span data-testid="weather-score-rain-mix">{mix}</span>}
                  {own && <span>{own}</span>}
                </span>
              )}
              <span className="wx-prank-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(0, Math.min(1, ets ?? 0)) * 100}%` }} />
              </span>
              <span className="wx-prank-v">
                <b aria-label={`skóre ${nf(ets == null ? null : round2(ets), 2)}`}>
                  {nf(ets == null ? null : round2(ets), 2)}
                </b>
                <span className={`wx-grade wx-grade--${grade.tone}`}>{grade.word}</span>
              </span>
              <span
                className="wx-prank-c wx-prank-hit"
                title={h ? `${h.a} z ${h.a + h.c} hodin s deštěm` : undefined}
              >
                <span className="wx-prank-lbl">zachytil </span>
                <b>{xOf10(hit)}</b>
                <span className="wx-prank-lbl"> hodin s deštěm</span>
              </span>
              <span
                className="wx-prank-c wx-prank-fa"
                title={h ? `${h.b} z ${h.a + h.b} předpovědí deště bylo planých` : undefined}
              >
                <span className="wx-prank-lbl">planý poplach </span>
                <b>{xOf10(fa)}</b>
                <span className="wx-prank-lbl"> předpovědí deště</span>
              </span>
            </li>
          );
        })}
        {few.map((r) => (
          <li
            key={r.source}
            className="wx-prank-i is-few"
            style={{ '--c': MODEL_COLOR[r.source] ?? 'var(--hb-t3)' } as CSSProperties}
            data-testid={`weather-score-rain-${r.source}`}
          >
            <span className="wx-rank-n" aria-label="bez pořadí">
              –
            </span>
            <span className="wx-prank-name">
              <span className="wx-prank-nl">
                <i aria-hidden="true" />
                <span className="wx-rank-name">{label(r.source)}</span>
              </span>
            </span>
            <span className="wx-prank-few">{fewBlocker(r)}</span>
          </li>
        ))}
      </ol>
      <p className="wx-rank-k wx-prank-key" data-testid="weather-score-rain-key">
        <span data-testid="weather-score-rain-scale">
          Skóre 0–1: 1{NB2}={NB2}bez chyby, 0{NB2}={NB2}jako náhodný tip.
        </span>
        <br />
        <span className="wx-grade wx-grade--good">dobré ≥{NB2}0,4</span>
        {NB2}· <span className="wx-grade wx-grade--mid">průměrné 0,2 až &lt;{NB2}0,4</span>
        {NB2}· <span className="wx-grade wx-grade--weak">slabé &lt;{NB2}0,2</span>
        {noise != null && (
          <>
            <br />
            <span data-testid="weather-score-rain-noise">
              ≈ mezi sousedy = rozdíl skóre menší než {nf(noise, 2)}, takové pořadí není spolehlivé.
            </span>
          </>
        )}
      </p>
      <details className="wx-prank-more" data-testid="weather-score-rain-how">
        <summary>Jak se to počítá</summary>
        <p>
          Hodina s deštěm = aspoň 0,2{NB2}mm za hodinu (slabý déšť a více) na srážkoměru stanice.
          Skóre je ETS (equitable threat score): 1 = vše trefil, 0 = jako náhoda, pod 0 = horší než
          náhoda.
        </p>
        <p data-testid="weather-score-rain-defs">
          „Zachytil 7{NB2}z{NB2}10“ = z 10 hodin, kdy pršelo, model déšť ohlásil na 7 (POD). „Planý
          poplach 3{NB2}z{NB2}10“ = z 10 hodin, na které model déšť předpověděl, ve 3 nepršelo – 3 z
          10 předpovědí deště byly plané (FAR).
        </p>
        <p>
          Spolehlivost: 95{NB2}% interval rozdílu skóre ze směrodatné chyby ETS (delta metoda na
          tabulce trefa / planý poplach / minul / správně sucho). Práh je jeden pro celou tabulku –
          největší z prahů všech dvojic modelů. Pořadí se nesdílí: „≈“ stojí mezi každými dvěma
          sousedy, jejichž zobrazená skóre se liší o méně než práh; dá se to ověřit odečtením čísel
          na kartě.
        </p>
      </details>
      <details className="wx-prank-more" data-testid="weather-score-rain-details">
        <summary>Jak přesná je pravděpodobnost deště</summary>
        <p>Brierovo skóre – průměrná chyba ohlášené pravděpodobnosti, nižší = lepší:</p>
        <ul>
          {ranked.map(({ row: r }) => (
            <li key={r.source}>
              <span>{label(r.source)}</span>
              <b>{nf(r.brier, 3)}</b>
            </li>
          ))}
        </ul>
        <p>
          Modely bez vlastní pravděpodobnosti se hodnotí jako 0 nebo 100{NB2}% podle předpovězeného
          množství.
        </p>
      </details>
      <p className="wx-info">
        Na déšť má kombinace <b>vlastní váhy</b>: víc váží modely, které tu déšť trefují lépe.
        Pravděpodobnost deště{' '}
        {info?.pop_calibrated
          ? 'je doladěná podle srážkoměru stanice'
          : 'se zatím dolaďuje – sbírají se porovnání předpovědi se srážkoměrem'}
        .
      </p>
    </>
  );
}
const upper1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type ScoreTab = 'temp' | 'rain';
function ScoreCard({ d }: { d: WeatherSnapshot }) {
  const [tab, setTab] = useState<ScoreTab>('temp');
  const lead = precipBucket(d.verification_precip ?? []);
  const sample = precipSample(d);
  return (
    <Card
      title="Kdo se trefuje"
      sub={
        tab === 'temp' ? (
          'teplota 0–24 h · průměrná chyba vs. stanice'
        ) : (
          <>
            <span className="wx-cs-l">
              Jak často model správně trefil, jestli bude pršet (slabý déšť a více, {leadText(lead)}
              ){NB2}· porovnáno s tvým srážkoměrem
            </span>
            {sample && (
              <span className="wx-cs-l" data-testid="weather-score-rain-sample">
                {sample.all}
                {sample.mix && (
                  <>
                    {' '}
                    <span data-testid="weather-score-rain-sample-mix">({sample.mix})</span>
                  </>
                )}
              </span>
            )}
          </>
        )
      }
      className={`wx-score ${tab === 'rain' ? 'is-rain' : ''}`}
      testId="weather-score"
      right={
        <div
          className="wx-seg wx-seg--touch wx-seg--strong"
          role="tablist"
          aria-label="Hodnocená veličina"
        >
          {(
            [
              ['temp', 'Teplota'],
              ['rain', 'Déšť'],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'on' : ''}
              onClick={() => setTab(key)}
              data-testid={`weather-score-tab-${key}`}
            >
              {text}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'temp' ? <TempScore d={d} /> : <PrecipScore d={d} />}
    </Card>
  );
}

/**
 * Interactive hourly forecast on the neutral glass of the page sky (#256): the strip paints no
 * sky of its own. Day and night show only in the icons and in the sunrise and sunset markers.
 * Match the current icon and label to the observation while retaining hourly totals.
 */
function MeteogramCard({
  hours,
  currentSky,
  now,
  date,
  picked,
  setPicked,
  onNow,
  nowcast,
  feelsNow,
}: {
  hours: BlendPoint[];
  currentSky: SkyScene;
  now: number;
  date: string | null;
  /** The picked hour lives in the view, because the page sky follows it (#228). */
  picked: string | undefined;
  setPicked: (t: string | undefined) => void;
  onNow: () => void;
  /** Rain the nowcast sees within the hour; only the strip that starts now gets it. */
  nowcast: WeatherSnapshot['nowcast'] | null;
  /** Apparent temperature now, shared with the hero. */
  feelsNow: number | null;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const [edges, setEdges] = useState({ start: true, end: true });
  const selected = Math.max(
    0,
    hours.findIndex((hour) => hour.t === picked),
  );
  const active = hours[selected];
  const nights = hours.map((hour) => isNight(hour.t));
  // Half an hour beyond either end: the track reaches that far around the first and last centre.
  const sun = useMemo(
    () =>
      hours.length === 0
        ? []
        : sunEvents(Date.parse(hours[0]!.t) - 1_800_000, Date.parse(hours.at(-1)!.t) + 1_800_000),
    [hours],
  );
  const updateEdges = (el: HTMLDivElement) => {
    const start = el.scrollLeft < 2;
    const end = el.scrollWidth - el.clientWidth - el.scrollLeft < 2;
    setEdges((old) => (start === old.start && end === old.end ? old : { start, end }));
  };
  useEffect(() => {
    const el = scroller.current;
    const track = el?.firstElementChild;
    if (!el || !track) return;
    updateEdges(el);
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => updateEdges(el));
    resize?.observe(el);
    resize?.observe(track);
    const visibility =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const { target, intersectionRatio } of entries) {
                target.toggleAttribute('data-clipped', intersectionRatio < 0.98);
              }
            },
            { root: el, threshold: 0.98 },
          );
    track
      .querySelectorAll('button,.wx-hour-peak,.wx-hour-sun-label')
      .forEach((item) => visibility?.observe(item));
    return () => {
      resize?.disconnect();
      visibility?.disconnect();
    };
  }, [hours]);
  const move = (direction: number) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8 });
  };
  const keyboard = (event: RKeyboardEvent<HTMLButtonElement>, i: number) => {
    const indexes: Record<string, number> = {
      ArrowLeft: Math.max(0, i - 1),
      ArrowRight: Math.min(hours.length - 1, i + 1),
      Home: 0,
      End: hours.length - 1,
    };
    const next = indexes[event.key];
    if (next == null) return;
    event.preventDefault();
    const hour = hours[next]!;
    setPicked(hour.t);
    buttons.current.get(hour.t)?.focus({ preventScroll: true });
    buttons.current.get(hour.t)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const dateTitle = date && hourlyDayTitle(date);
  const precipSummary = hourlySummary(hours, nowcast);
  return (
    <Card
      title={dateTitle ? `Po hodinách · ${dateTitle}` : 'Po hodinách · příštích 24 h'}
      embedded
      className="wx-hour-card"
      testId="weather-hourly"
      right={
        active && (
          <div className="wx-hour-actions">
            {precipSummary && (
              <span className="wx-cs" data-testid="weather-hour-summary">
                {precipSummary}
              </span>
            )}
            {(date || selected > 0 || !edges.start) && (
              <button
                type="button"
                className="wx-hour-now-button"
                onClick={onNow}
                aria-label="Zpět na Teď"
              >
                Teď
              </button>
            )}
            {(!edges.start || !edges.end) && (
              <div className="wx-hour-nav">
                <button
                  type="button"
                  onClick={() => move(-1)}
                  disabled={edges.start}
                  aria-label="Dřívější hodiny"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => move(1)}
                  disabled={edges.end}
                  aria-label="Pozdější hodiny"
                >
                  ›
                </button>
              </div>
            )}
          </div>
        )
      }
    >
      {active ? (
        <>
          <div className="wx-hour-viewport" data-start={edges.start} data-end={edges.end}>
            <div
              className="wx-hour-scroll"
              data-testid="weather-hour-scroll"
              ref={scroller}
              onScroll={(event) => updateEdges(event.currentTarget)}
            >
              <div
                className="wx-hour-track"
                style={{ '--wx-hour-count': hours.length } as CSSProperties}
              >
                <HourlyChart
                  hours={hours}
                  nights={nights}
                  selected={selected}
                  pinned={picked != null}
                  sun={sun}
                />
                {hours.map((hour, i) => {
                  const time = Date.parse(hour.t);
                  const previous = i === 0 ? undefined : Date.parse(hours[i - 1]!.t);
                  const current = isCurrentHour(time, now);
                  // The current column shows the observation, like the hero above it.
                  const scene = current ? currentSky : skyScene(hour.condition, new Date(time));
                  const probability = hour.pop == null ? null : nf(hour.pop * 100, 0);
                  const showProbability = wet(hour);
                  return (
                    <button
                      key={hour.t}
                      ref={(node) => {
                        if (node) buttons.current.set(hour.t, node);
                        else buttons.current.delete(hour.t);
                      }}
                      type="button"
                      className="wx-hour-column"
                      data-sky={`${scene.phase}-${scene.group}`}
                      data-now={current || undefined}
                      data-wx-night={nights[i] || undefined}
                      aria-pressed={i === selected}
                      aria-label={`${hourlyDetailTime(time, now)}, ${CONDITION_CS[scene.condition]}, ${hour.t2m == null ? 'teplota nedostupná' : `${nf(hour.t2m, 0)} °C`}${probability == null ? '' : `, pravděpodobnost srážek ${probability} %`}`}
                      tabIndex={i === selected ? 0 : -1}
                      onClick={() => setPicked(hour.t)}
                      onKeyDown={(event) => keyboard(event, i)}
                    >
                      <span className="wx-hour-tile">
                        <span
                          className="wx-hour-time"
                          data-day={startsDay(time, now, previous) || undefined}
                        >
                          {hourlyColumnTime(time, now, previous)}
                        </span>
                        <HourIcon
                          c={scene.condition}
                          night={nights[i]}
                          shower={
                            scene.condition === hour.condition &&
                            isDaytimeShower(hour, nights[i] === true)
                          }
                        />
                        <span className="wx-hour-pop">
                          {showProbability && probability != null ? `${probability} %` : ''}
                        </span>
                        <b>{hour.t2m != null ? `${nf(hour.t2m, 0)}°` : '—'}</b>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <HourlyDetail hour={active} now={now} feelsNow={feelsNow} />
        </>
      ) : (
        <p className="wx-empty">Předpověď není k dispozici.</p>
      )}
    </Card>
  );
}

/** Single-tone 16 px glyph of a detail slot; `d` is a stroke path on a 16 × 16 grid. */
function DetailGlyph({ d, turn }: { d: string; turn?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={turn == null ? undefined : 'wx-hour-arrow'}
      style={turn == null ? undefined : { transform: `rotate(${turn}deg)` }}
    >
      <path d={d} />
    </svg>
  );
}
const GLYPH_THERMOMETER = 'M6.5 9.2V3a1.5 1.5 0 0 1 3 0v6.2a3.2 3.2 0 1 1-3 0zM8 5.4v5.4';
const GLYPH_WIND = 'M2 6.5h7.2a2 2 0 1 0-2-2M2 9.8h9.4a1.9 1.9 0 1 1-1.9 1.9M2 13h3.6';
const GLYPH_DROP = 'M8 2.2c-1.7 2.2-4.3 5.4-4.3 8a4.3 4.3 0 0 0 8.6 0c0-2.6-2.6-5.8-4.3-8z';
/** Points north; rotated to where the wind blows to. */
const GLYPH_ARROW = 'M8 13V3.5M4.4 7 8 3.4 11.6 7';

/**
 * Detail row of the selected hour in three fixed slots (temperature with the apparent one, wind,
 * precipitation), so nothing jumps while the selection moves. Values are whole numbers; unknown
 * ones say so instead of showing a zero. The condition wording stays in the tile's accessible
 * name; only snow is named here, because its amount reads differently from rain. The current hour
 * takes the apparent temperature of the hero (`feelsNow`), later hours their own forecast.
 */
function HourlyDetail({
  hour,
  now,
  feelsNow,
}: {
  hour: BlendPoint;
  now: number;
  feelsNow: number | null;
}) {
  const feels =
    feelsNow != null && isCurrentHour(Date.parse(hour.t), now) ? feelsNow : hourlyFeelsLike(hour);
  const showFeels =
    hour.t2m != null && feels != null && hourlyDegrees(feels) !== hourlyDegrees(hour.t2m);
  const gusty = hour.wind != null && hour.gust != null && hour.gust > hour.wind + 1.4;
  const dry = hour.precip != null && !wet(hour);
  return (
    <div className="wx-hour-detail" aria-live="polite" data-testid="weather-hour-detail">
      <strong>{hourlyDetailTime(Date.parse(hour.t), now)}</strong>
      <span className="wx-hour-slot" data-slot="temp">
        <DetailGlyph d={GLYPH_THERMOMETER} />
        {hour.t2m == null ? (
          <span className="wx-t2">teplota nedostupná</span>
        ) : (
          <span>{hourlyDegrees(hour.t2m)}</span>
        )}
        {showFeels && <span className="wx-t2">(pocitově&nbsp;{hourlyDegrees(feels)})</span>}
      </span>
      <span className="wx-hour-slot" data-slot="wind">
        <DetailGlyph d={GLYPH_WIND} />
        {hour.wind == null ? (
          <span className="wx-t2">vítr nedostupný</span>
        ) : (
          <>
            <span>{nf(hour.wind, 0)}&nbsp;m/s</span>
            {hour.wind_dir != null && (
              <>
                <DetailGlyph d={GLYPH_ARROW} turn={(hour.wind_dir + 180) % 360} />
                <span className="wx-t2">{compass(hour.wind_dir)}</span>
              </>
            )}
            {gusty && <span className="wx-t2">nárazy&nbsp;{nf(hour.gust!, 0)}&nbsp;m/s</span>}
          </>
        )}
      </span>
      <span className="wx-hour-slot" data-slot="precip" data-dry={dry || undefined}>
        <DetailGlyph d={GLYPH_DROP} />
        {hour.precip == null ? (
          <span className="wx-t2">úhrn nedostupný</span>
        ) : dry ? (
          <span className="wx-t2">bez srážek</span>
        ) : (
          <>
            <span>
              {hour.condition === 'snow' ? 'Sníh ' : ''}
              {hourlyMillimetres(hour.precip)}
            </span>
            {hour.pop != null && (
              <span className="wx-t2" title="Pravděpodobnost srážek">
                {nf(hour.pop * 100, 0)}&nbsp;%
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}

/**
 * Daily forecast links only the dates covered by the hourly model blend. "Dnes" stands for the
 * default strip of the next 24 hours and is the pressed day whenever that strip is shown; any
 * other day opens its own 0–23 h.
 */
function DailyCard({
  d,
  hourlyDates,
  selectedDate,
  onDay,
}: {
  d: WeatherSnapshot;
  hourlyDates: Set<string>;
  /** The picked later day, or null while the strip shows the next 24 hours. */
  selectedDate: string | null;
  onDay: (date: string) => void;
}) {
  const days = dailyWithToday(d);
  const vals = days
    .flatMap((x) => [x.tmin_lo, x.tmax_hi, x.tmin, x.tmax])
    .filter((n): n is number => n != null);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pos = (n: number) => ((n - lo) / (hi - lo || 1)) * 100;
  const today = pragueDate(Date.parse(d.generated_at));
  const name = (x: DailyPoint) =>
    x.date === today ? 'Dnes' : cap(weekday.format(new Date(`${x.date}T12:00:00`)));
  return (
    <Card
      embedded
      title="10 dní"
      right={<span className="wx-cs">Min–max · světlejší úsek = rozptyl modelů</span>}
      className="wx-daily"
      testId="weather-10d"
    >
      {days.length === 0 ? (
        <p className="wx-empty">Desetidenní předpověď není k dispozici.</p>
      ) : (
        <ul className="wx-days">
          {days.map((x) => (
            <li key={x.date} className="wx-day">
              {hourlyDates.has(x.date) ? (
                <button
                  type="button"
                  className="wx-day-n wx-day-button"
                  aria-pressed={x.date === (selectedDate ?? today)}
                  aria-label={`${name(x)} ${dayMonth.format(new Date(`${x.date}T12:00:00`))} po hodinách`}
                  onClick={() => onDay(x.date)}
                >
                  {name(x)}
                </button>
              ) : (
                <b className="wx-day-n">{name(x)}</b>
              )}
              <span className="wx-day-d wx-t3">
                {dayMonth.format(new Date(`${x.date}T12:00:00`))}
              </span>
              <CondIcon c={x.condition} label={CONDITION_CS[x.condition]} />
              <span className={`wx-day-p ${x.pop != null && x.pop >= 0.5 ? 'wx-rain' : 'wx-t3'}`}>
                {x.pop != null ? `${Math.round(x.pop * 100)} %` : '—'}
              </span>
              <span className="wx-day-min wx-t2">{nf(x.tmin, 0)}°</span>
              <span className="wx-range" aria-label={`${nf(x.tmin, 0)} až ${nf(x.tmax, 0)} °C`}>
                {x.tmin_lo != null && x.tmax_hi != null && (
                  <i
                    className="wx-range-s"
                    style={{
                      left: `${pos(x.tmin_lo)}%`,
                      width: `${pos(x.tmax_hi) - pos(x.tmin_lo)}%`,
                    }}
                  />
                )}
                {x.tmin != null && x.tmax != null && (
                  <i
                    className="wx-range-c"
                    style={{
                      left: `${pos(x.tmin)}%`,
                      width: `${Math.max(2, pos(x.tmax) - pos(x.tmin))}%`,
                    }}
                  />
                )}
              </span>
              <b className="wx-day-max">{nf(x.tmax, 0)}°</b>
              <span className="wx-day-w wx-t2">{nf(x.wind, 0)} m/s</span>
              <Pill tone={CONFIDENCE_TONE[x.confidence]} className="wx-day-c">
                {CONFIDENCE_CS[x.confidence]}
              </Pill>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function sourceStatus(s: SourceMeta): string {
  if (s.status === 'unavailable') return s.error ? `nedostupné · ${s.error}` : 'nedostupné';
  if (s.status === 'unbound') return 'nenastaveno';
  const a = age(s.age_s);
  if (s.status === 'stale') return `zastaralé · ${s.error ?? a}`;
  if (s.status === 'partial') return `část horizontu · ${a}`;
  return a;
}
function SourcesCard({ d }: { d: WeatherSnapshot }) {
  const ok = d.sources.filter((s) => s.status === 'fresh').length;
  return (
    <Card
      title="Zdroje dat"
      sub={`${d.sources.length} zdrojů · ${ok} v pořádku`}
      className="wx-sources"
      testId="weather-sources"
    >
      <ul className="wx-src">
        {d.sources.map((s) => (
          <li key={s.id}>
            <i className={`wx-dot wx-dot--${STATUS_TONE[s.status]}`} aria-hidden="true" />
            <b>{s.label}</b>
            <span className="wx-t3 wx-src-d">{s.detail}</span>
            <span className="wx-t3 wx-src-s">{sourceStatus(s)}</span>
          </li>
        ))}
      </ul>
      <p className="wx-attr">
        {d.attribution.map((a, i) => (
          <span key={a.label}>
            {i > 0 && ' · '}
            <a href={a.url} target="_blank" rel="noreferrer">
              {a.text}
            </a>
          </span>
        ))}
      </p>
    </Card>
  );
}

// ---------- view ----------
/** Render weather snapshots from the configured adapter and coordinate the daily and hourly views. */
export default function WeatherView({ connection }: Partial<ModuleViewProps>) {
  const adapter = useMemo(() => getWeatherAdapter(connection), [connection]);
  // Before the first sky is painted, so even the first change of scene eases.
  useInsertionEffect(registerSkyColors, []);
  const [state, setState] = useState<WeatherState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [picked, setPicked] = useState<string>();
  const forecast = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!adapter) return;
    let alive = true;
    const load = () =>
      adapter.fetch().then(
        (data) => alive && setState({ kind: 'ready', data, receivedAt: Date.now() }),
        (err: unknown) =>
          alive &&
          setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) }),
      );
    void load();
    const timer = adapter.pollMs ? setInterval(() => void load(), adapter.pollMs) : undefined;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [adapter, attempt]);
  // Measured history (HA statistics): one 366-day request; tabs slice it client-side.
  const [hist, setHist] = useState<HistoryState>({ kind: 'loading' });
  useEffect(() => {
    if (!adapter?.history) return;
    let alive = true;
    const load = () =>
      adapter.history!(366).then(
        (data) => alive && setHist({ kind: 'ready', data }),
        (err: unknown) =>
          alive &&
          setHist({ kind: 'error', message: err instanceof Error ? err.message : String(err) }),
      );
    void load();
    const timer = adapter.pollMs ? setInterval(() => void load(), 15 * 60_000) : undefined;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [adapter, attempt]);
  const retry = () => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  };
  const view: WeatherState = adapter
    ? state
    : { kind: 'error', message: 'Integrace HomeBrain není připojena.' };

  if (view.kind !== 'ready')
    return (
      <div className="wx" data-testid="weather">
        <style>{weatherStyles}</style>
        <h1 className="wx-h1">Počasí</h1>
        {view.kind === 'loading' ? (
          <Skeleton
            variant="card"
            lines={3}
            label="Načítám počasí…"
            data-testid="weather-loading"
          />
        ) : (
          <ErrorState
            title="Počasí není k dispozici"
            onRetry={adapter ? retry : undefined}
            data-testid="weather-error"
          >
            {view.message}
          </ErrorState>
        )}
      </div>
    );
  const d = view.data;
  const now = Date.parse(d.generated_at);
  const hourlyDates = new Set(
    d.hourly
      .map((hour) => Date.parse(hour.t))
      .filter((time) => time >= now || isCurrentHour(time, now))
      .map(pragueDate),
  );
  // "Dnes" is the default strip of the next 24 hours, never the short rest of the day (#256).
  const date =
    selectedDate && selectedDate !== pragueDate(now) && hourlyDates.has(selectedDate)
      ? selectedDate
      : null;
  const hours = hourlyWindow(d.hourly, now, date);
  // Measured values always belong to `observed`; the sky behind them follows the picked moment.
  const observed = skyScene(d.current.condition, new Date(now));
  const moment = skyMoment(hours, now, date, picked);
  const scene = moment ? skyScene(moment.condition, new Date(moment.time)) : observed;
  const sky = `${scene.phase}-${scene.group}`;
  const feelsLike = currentFeelsLike(d);
  const pickDay = (day: string | null) => {
    setPicked(undefined);
    setSelectedDate(day);
    if (!day) forecast.current?.querySelector('.wx-hour-scroll')?.scrollTo?.({ left: 0 });
  };
  const returnToNow = () => {
    pickDay(null);
    // The day-specific strip, including its focused reset button, is replaced on this render.
    requestAnimationFrame(() => {
      forecast.current?.querySelector('.wx-hour-scroll')?.scrollTo({ left: 0 });
      forecast.current
        ?.querySelector<HTMLButtonElement>('.wx-hour-column')
        ?.focus({ preventScroll: true });
    });
  };
  return (
    // Keyed apart from the loading shell, so the first sky appears at once instead of fading in.
    <div key="ready" className="wx" data-testid="weather" style={skyVars(scene)}>
      <style>{weatherStyles}</style>
      {/* The one sky of the page (#256): it continues below the forecast, under the detail cards. */}
      <div
        className="wx-page-sky"
        data-sky={sky}
        data-wx-bright={scene.light ? 'true' : undefined}
        data-wx-ink={skyInk(scene)}
        data-testid="weather-page-sky"
        aria-hidden="true"
      />
      <section
        ref={forecast}
        className="wx-forecast"
        data-sky={sky}
        data-wx-bright={scene.light ? 'true' : undefined}
        data-wx-moment={moment ? 'picked' : 'now'}
        data-wx-moon={scene.moon ? 'true' : undefined}
        data-testid="weather-forecast"
        aria-label="Teď a dál"
      >
        {/* Remounted per scene so a changed photo fades in instead of snapping (#228). */}
        <div key={sky} className="wx-sky" aria-hidden="true">
          <div className="wx-glass" />
        </div>
        <SkyMoonDisc moon={scene.moon} />
        <WeatherHero
          d={d}
          scene={scene}
          observed={observed}
          moment={moment && skyMomentLabel(moment.time, now)}
          feelsLike={feelsLike}
        />
        <MeteogramCard
          key={date ?? 'now'}
          currentSky={observed}
          hours={hours}
          now={now}
          date={date}
          picked={picked}
          setPicked={setPicked}
          onNow={returnToNow}
          nowcast={date ? null : d.nowcast}
          feelsNow={feelsLike}
        />
        <DailyCard
          d={d}
          hourlyDates={hourlyDates}
          selectedDate={date}
          onDay={(day) => pickDay(day === pragueDate(now) ? null : day)}
        />
      </section>
      <div className="wx-details" data-theme={skyInk(scene)}>
        <h2 className="wx-details-title">Podrobnosti</h2>
        <div className="wx-grid">
          <StationCard d={d} now={now} />
          <RadarCard d={d} now={now} radarImage={adapter?.radarImage} />
          <ScoreCard d={d} />
          <ModelsCard d={d} now={now} />
          {adapter?.history && (
            <>
              <YesterdayTodayCard hist={hist} d={d} />
              <HistoryCard hist={hist} now={now} />
            </>
          )}
          <SourcesCard d={d} />
        </div>
      </div>
    </div>
  );
}
