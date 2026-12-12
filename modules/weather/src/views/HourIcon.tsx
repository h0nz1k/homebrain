import type { Condition } from '../contract.js';

const CLOUD = 'M6.6 18.5h10.9a4.1 4.1 0 0 0 .5-8.2 5.3 5.3 0 0 0-10-1.6 4.7 4.7 0 0 0-1.4 9.8z';
const MOON = 'M14.5 4.4A8 8 0 1 0 19.6 14.5 6.5 6.5 0 0 1 14.5 4.4z';
const STAR = 'M19.5 2.4l.5 1.1 1.1.5-1.1.5-.5 1.1-.5-1.1-1.1-.5 1.1-.5z';
/** One slanted drop; repeated with a horizontal shift. */
const DROP = 'M9.2 16.6l-1.6 2.9 1.3.7 1.6-2.9z';

/**
 * Filled, coloured weather glyph of an hour tile: yellow sun, light cloud, pale moon and a cooler
 * cloud at night, blue drops, violet snow. Colours come from `--wx-hi-*` so both themes keep them
 * legible. It is decoration only (the tile's accessible name carries the condition) and covers
 * the hourly strip; the hero and the other cards keep their outline `CondIcon`. `shower` adds
 * the daytime sun behind the cloud (see `isDaytimeShower`); at night the flag is ignored.
 */
export function HourIcon({
  c,
  night = false,
  shower = false,
}: {
  c: Condition;
  night?: boolean;
  shower?: boolean;
}) {
  const dayShower = shower && !night;
  const cloud = c !== 'clear' && c !== 'fog' && c !== 'unknown';
  const drops = c === 'rain' ? 2 : c === 'heavy_rain' ? 3 : 0;
  const falling = drops > 0 || c === 'snow' || c === 'thunder';
  return (
    <svg
      className={`wx-hi${night ? ' wx-hi--night' : ''}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      data-icon={c}
      data-shower={dayShower ? 'true' : undefined}
    >
      {c === 'clear' && !night && (
        <g className="wx-hi-sun">
          <circle cx="12" cy="12" r="4.4" />
          <path d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4M5.8 5.8l1.7 1.7M16.5 16.5l1.7 1.7M5.8 18.2l1.7-1.7M16.5 7.5l1.7-1.7" />
        </g>
      )}
      {c === 'clear' && night && <path className="wx-hi-moon" d={MOON} />}
      {c === 'partly' && !night && (
        <g className="wx-hi-sun">
          <circle cx="16.4" cy="8" r="3.8" />
          <path d="M16.4 2.2v1.5M21 3.6l-1.1 1.1M22.4 8h-1.5M11.8 3.6l1.1 1.1" />
        </g>
      )}
      {dayShower && (
        <g className="wx-hi-sun">
          <circle cx="17.2" cy="6.1" r="2.9" />
          <path d="M17.2 1.3v1.3M20.8 2.7l-.9.9M21.8 6.1h-1.3M13.8 2.7l.9.9" />
        </g>
      )}
      {c === 'partly' && night && (
        <path className="wx-hi-moon" d={MOON} transform="translate(8.6 -0.4) scale(.62)" />
      )}
      {night && cloud && c !== 'partly' && <path className="wx-hi-moon" d={STAR} />}
      {cloud && (
        <path
          className="wx-hi-cloud"
          d={CLOUD}
          transform={
            falling ? 'translate(0 -4.4)' : c === 'partly' ? 'translate(-1 .8)' : undefined
          }
        />
      )}
      {c === 'fog' && <path className="wx-hi-fog" d="M5 9h14M3.5 13h17M6 17h12" />}
      {Array.from({ length: drops }, (_, i) => (
        <path
          key={i}
          className="wx-hi-drop"
          d={DROP}
          transform={`translate(${drops === 2 ? 1.2 + i * 4.6 : -1 + i * 4.2} 0)`}
        />
      ))}
      {c === 'snow' && (
        <g className="wx-hi-snow">
          <circle cx="8.5" cy="17.6" r="1.2" />
          <circle cx="12" cy="17.1" r="1.2" />
          <circle cx="15.5" cy="17.6" r="1.2" />
          <circle cx="10.3" cy="20.6" r="1.2" />
          <circle cx="13.7" cy="20.6" r="1.2" />
        </g>
      )}
      {c === 'thunder' && (
        <path className="wx-hi-bolt" d="M12.6 14.6l-3.2 4.3h2.4l-1 3.5 3.6-4.6H12z" />
      )}
      {c === 'unknown' && <path className="wx-hi-fog" d="M9 12h6" />}
    </svg>
  );
}
