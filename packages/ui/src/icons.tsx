import type { ReactElement } from 'react';

/** Line icons (24 px grid, currentColor stroke) shared by modules; decorative by default. */
const PATHS = {
  trash: (
    <>
      <path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 10v7M14 10v7" />
    </>
  ),
  // Household waste bin with a lid and handle: „Vynést koš“ without the destructive trash look.
  bin: (
    <>
      <path d="M4.5 8.5h15M6 8.5l1-3h10l1 3M10 5.5V4h4v1.5M7 8.5l1.2 11h7.6l1.2-11M9.5 13h5" />
    </>
  ),
  school: (
    <>
      <path d="M2.5 9 12 4.5 21.5 9 12 13.5 2.5 9ZM6.5 11v4.5c1.5 1.6 3.4 2.5 5.5 2.5s4-.9 5.5-2.5V11M21.5 9v5" />
    </>
  ),
  flower: (
    <>
      <path d="M12 21v-7m0 5c-4 0-6-2-6-4 4 0 6 2 6 4m0-2c4 0 6-2 6-4-4 0-6 2-6 4" />
      <circle cx="12" cy="8" r="2" />
      <path d="M10 6C6 2 3 8 8 9c-3 5 4 7 4 2 3 5 8 0 4-2 5-3 0-8-2-4 0-5-6-4-4 1z" />
    </>
  ),
  broom: (
    <>
      <path d="m13 12 6-9M13 12l-5-2-5 8 9 3 4-8-3-1M6 14l7 3M6 19l2-4M9 20l2-4" />
    </>
  ),
  food: (
    <>
      <path d="M5 3v6c0 3 5 3 5 0V3M7.5 3v18M19 3c-4 3-5 9-1 10h1V3Zm0 10v8" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5" />
      <circle cx="12" cy="7.9" r=".6" fill="currentColor" />
    </>
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="2.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  chevron: <path d="m9.5 6 6 6-6 6" />,
  edit: (
    <>
      <path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10z" />
      <path d="m13.5 6.5 4 4" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11m0-11-11 11" />,
  arrow: <path d="M4.5 12h15m-6-6 6 6-6 6" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  minus: <path d="M5.5 12h13" />,
  more: (
    <>
      <circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  // Two columns of dots: a drag grip, not the overflow „more“ menu.
  grip: (
    <>
      <circle cx="9" cy="7" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17" r="1.35" fill="currentColor" stroke="none" />
    </>
  ),
  swap: <path d="M4.5 8.5h14m-3.5-4 4 4-4 4M19.5 15.5h-14m3.5-4-4 4 4 4" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 4.6 3.4 17a2 2 0 0 0 1.7 3h13.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4" />
      <circle cx="12" cy="16.9" r=".6" fill="currentColor" />
    </>
  ),
  // Critical: an octagon with a cross, so it differs from `alert` by shape and not only by colour.
  critical: (
    <>
      <path d="M8.3 3.5h7.4l4.8 4.8v7.4l-4.8 4.8H8.3l-4.8-4.8V8.3z" />
      <path d="m9.4 9.4 5.2 5.2m0-5.2-5.2 5.2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.75" />
      <path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3" />
    </>
  ),
  battery: (
    <>
      <rect x="3.5" y="7.5" width="15" height="9" rx="2.5" />
      <path d="M21 10.5v3M7 10.5v3M10.5 10.5v3" />
    </>
  ),
  grid: (
    <>
      <path d="M8 21 11 4h2l3 17M6 8h12M7 12.5h10M9.3 13l5.4 6M14.7 13l-5.4 6" />
    </>
  ),
  tariff: (
    <>
      <path d="M6.5 3.5h11v17l-2.75-1.75L12 20.5l-2.75-1.75L6.5 20.5z" />
      <path d="M9.5 8.5h5M9.5 12h5M9.5 15.5h3" />
    </>
  ),
  inverter: (
    <>
      <rect x="4.5" y="3.5" width="15" height="17" rx="3" />
      <path d="M8 10c1.3-2.7 2.7-2.7 4 0s2.7 2.7 4 0M8.5 16h7" />
    </>
  ),
  // Light bulb: on/off of an appliance light (wine cooler). `bulbOn` adds rays.
  bulb: (
    <>
      <path d="M9 17.5h6M10 20.5h4M8.6 14.2A6 6 0 1 1 15.4 14.2c-.6.5-.9 1.3-.9 2.1v1.2H9.5v-1.2c0-.8-.3-1.6-.9-2.1z" />
    </>
  ),
  bulbOn: (
    <>
      <path d="M9 17.5h6M10 20.5h4M8.6 14.2A6 6 0 1 1 15.4 14.2c-.6.5-.9 1.3-.9 2.1v1.2H9.5v-1.2c0-.8-.3-1.6-.9-2.1z" />
      <path
        d="M8.6 14.2A6 6 0 1 1 15.4 14.2c-.6.5-.9 1.3-.9 2.1v1.2H9.5v-1.2c0-.8-.3-1.6-.9-2.1z"
        fill="currentColor"
        fillOpacity=".3"
        stroke="none"
      />
      <path d="M12 1.2v1.3M3.3 9.5h1.3M19.4 9.5h1.3M5.6 3.4l.9.9M18.4 3.4l-.9.9" />
    </>
  ),
  drop: <path d="M12 3.5s6 6.3 6 10.8a6 6 0 0 1-12 0C6 9.8 12 3.5 12 3.5z" />,
  // Cooling (snowflake): target temperature of a cooled appliance.
  snowflake: (
    <>
      <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" />
      <path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2M4.5 10.5l3-1-1-3M19.5 13.5l-3 1 1 3M6.5 17.5l1-3-3-1M17.5 6.5l-1 3 3 1" />
    </>
  ),
  thermometer: (
    <>
      <path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z" />
      <path d="M12 11v6" />
    </>
  ),
  // Wine glasses for cooler presets (wine kind = glass shape, the tint comes from the caller).
  glassWine: (
    <>
      <path d="M7.5 3h9c.4 3 .3 5.5-.7 7.2A4.3 4.3 0 0 1 12 12.5a4.3 4.3 0 0 1-3.8-2.3C7.2 8.5 7.1 6 7.5 3zM12 12.5V20M8.5 20.5h7" />
      <path
        d="M7.6 7.2h8.8c-.1 1.1-.3 2.2-.8 3A4.3 4.3 0 0 1 12 12.5a4.3 4.3 0 0 1-3.6-2.3c-.5-.8-.7-1.9-.8-3z"
        fill="currentColor"
        fillOpacity=".45"
        stroke="none"
      />
    </>
  ),
  glassFlute: (
    <>
      <path d="M9.5 2.5h5l-.4 8.2a2.1 2.1 0 0 1-4.2 0zM12 12.8V20.5M9 20.5h6" />
      <path d="M11.3 8.6h.01M12.8 6.6h.01M11.6 4.9h.01" strokeWidth="1.6" />
    </>
  ),
  glassDessert: (
    <>
      <path d="M8.5 6h7c0 3.2-1.5 5.5-3.5 5.5S8.5 9.2 8.5 6zM12 11.5V19M9 19.5h6" />
      <path
        d="M8.7 8h6.6c-.4 2-1.6 3.5-3.3 3.5S9.1 10 8.7 8z"
        fill="currentColor"
        fillOpacity=".45"
        stroke="none"
      />
    </>
  ),
  glassTumbler: (
    <>
      <path d="M6 5.5h12l-1.3 13.2a1.6 1.6 0 0 1-1.6 1.3H8.9a1.6 1.6 0 0 1-1.6-1.3z" />
      <path
        d="M6.9 13.5h10.2l-.4 5.2a1.6 1.6 0 0 1-1.6 1.3H8.9a1.6 1.6 0 0 1-1.6-1.3z"
        fill="currentColor"
        fillOpacity=".3"
        stroke="none"
      />
      <path d="M9.5 10.5h3v3h-3z" />
    </>
  ),
  // Taste scales (coffee): bean = strength, chocolate = bitterness, citrus = acidity, sugar = sweetness.
  bean: (
    <>
      <ellipse cx="12" cy="12" rx="6.3" ry="9" transform="rotate(35 12 12)" />
      <path d="M16.8 5.2c-1.2 4.2-8.2 7.2-9.6 13.6" />
    </>
  ),
  chocolate: (
    <g transform="rotate(18 12 12)">
      <path d="M6.5 3h11v12.5c-1.6-.3-2.7.7-2.6 2.2-1.5-.2-2.6.8-2.5 3.3H6.5zM12 3v15.5M6.5 9h11M6.5 15h9.5" />
    </g>
  ),
  citrus: (
    <>
      <path d="M3 7.5h18a9 9 0 0 1-18 0zM6 7.5a6 6 0 0 0 12 0M12 7.5v6M12 7.5l4.2 4.2M12 7.5l-4.2 4.2" />
    </>
  ),
  sugar: (
    <>
      <path d="M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7zM4.5 7.7 12 12l7.5-4.3M12 12v8.5" />
    </>
  ),
  // Nákupy (#291): own drawings, not the registered Crossed Grain certification mark (no ring).
  basket: (
    <>
      <path d="M3.5 9.5h17l-1.7 9.3a2 2 0 0 1-2 1.7H7.2a2 2 0 0 1-2-1.7zM8 9.5l3-5.5M16 9.5l-3-5.5M9.5 13v4M14.5 13v4" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  // Ear of grain (stem + three pairs of kernels) crossed by one diagonal: „bez lepku“.
  glutenFree: (
    <>
      <path d="M12 21V7.5M12 7.5c-1.3-1-1.3-3.2 0-4.5 1.3 1.3 1.3 3.5 0 4.5zM12 11c-2.4-.1-3.8-1.4-4-3.4 2.4.1 3.8 1.4 4 3.4zm0 0c2.4-.1 3.8-1.4 4-3.4-2.4.1-3.8 1.4-4 3.4zM12 15c-2.4-.1-3.8-1.4-4-3.4 2.4.1 3.8 1.4 4 3.4zm0 0c2.4-.1 3.8-1.4 4-3.4-2.4.1-3.8 1.4-4 3.4z" />
      <path d="M4 4l16 16" />
    </>
  ),
  // Milk bottle (cap, shoulders, label band) crossed by the same diagonal: „bez laktózy“.
  lactoseFree: (
    <>
      <path d="M9.5 3h5M10 3v2.8L8 8.6c-.3.5-.5 1-.5 1.6V19a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2v-8.8c0-.6-.2-1.1-.5-1.6L14 5.8V3M7.5 13h9" />
      <path d="M4 4l16 16" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof PATHS;
export const iconNames = Object.keys(PATHS) as IconName[];

export function Icon({
  name,
  size = 20,
  className = '',
  label,
}: {
  name: IconName;
  size?: number;
  className?: string;
  /** Accessible name; without it the icon is hidden from assistive tech. */
  label?: string;
}) {
  return (
    <svg
      className={`hb-svg-icon ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
