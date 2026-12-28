/** Inline action glyphs (hero / sheet controls). */

const VB = '0 0 24 24';
const SW = 2;

export function PlayIcon() {
  return (
    <svg className="rb-ico" viewBox={VB} aria-hidden="true">
      <path d="M8 6.2v11.6L18.5 12 8 6.2Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" fill="currentColor">
      <rect x="7" y="5.5" width="3.8" height="13" rx="1.2" />
      <rect x="13.2" y="5.5" width="3.8" height="13" rx="1.2" />
    </svg>
  );
}

export function HomeIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" fill="none">
      <path
        d="M4.5 11.5 12 5.5l7.5 6V18.5a1.2 1.2 0 0 1-1.2 1.2h-4.1v-5.2H9.8v6.4H5.7a1.2 1.2 0 0 1-1.2-1.2Z"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" fill="none">
      <path
        d="M6.5 12.2 10.2 16.2 17.8 7.8"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" fill="none">
      <path d="M12 6.5v11M6.5 12h11" stroke="currentColor" strokeWidth={SW} strokeLinecap="round" />
    </svg>
  );
}

/**
 * Outlined "i" for hints and details. The ring carries its own `fill="none"`: the shared
 * `.rb-ico { fill: currentColor }` rule beats a presentation attribute on the SVG root.
 */
export function InfoIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth={SW} />
      <path d="M12 11v6" fill="none" stroke="currentColor" strokeWidth={SW} strokeLinecap="round" />
      <circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function EditIcon() {
  return (
    <svg className="rb-ico" viewBox={VB} aria-hidden="true" fill="none">
      <path
        d="M5 17.5V19h1.5l8.8-8.8-1.5-1.5-8.8 8.8zm11.2-7.3a1.1 1.1 0 0 0 0-1.6l-1.1-1.1a1.1 1.1 0 0 0-1.6 0l-.9.9 2.7 2.7.9-.9z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

export function RouteIcon() {
  return (
    <svg className="rb-ico" viewBox={VB} aria-hidden="true" fill="none">
      <path
        d="M5 17.5a2.5 2.5 0 1 1 0-5h8.5a2.5 2.5 0 1 0 0-5H6.5"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
      />
      <circle cx="18.5" cy="17.5" r="2" fill="currentColor" stroke="none" />
      <circle cx="5" cy="7.5" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

const DOCK_ACTION_PATHS = {
  dock_dust_emptying: 'M6 4h12M7 8h10l-1 12H8L7 8Zm5 3v6m-2-2 2 2 2-2',
  dock_mop_washing:
    'M12 3c-2.5 4-5.5 6.7-5.5 10a5.5 5.5 0 0 0 11 0c0-3.3-3-6-5.5-10ZM9.5 14a2.5 2.5 0 0 0 2.5 2.5',
  dock_mop_drying: 'M3 8h12a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2 2 0 1 1-2 2M3 16h8a2 2 0 1 1-2 2',
} as const;

/** Draw the dock operation’s glyph inside its labeled button. */
export function DockActionIcon({ action }: { action: keyof typeof DOCK_ACTION_PATHS }) {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true">
      <path
        d={DOCK_ACTION_PATHS[action]}
        fill="none"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** „Nastavení“ (settings sheet, #272): cog with six teeth. */
export function GearIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" style={{ fill: 'none' }}>
      <path
        d="M10.3 3.5h3.4l.5 2.3 1.6.9 2.2-.8 1.7 2.9-1.8 1.6v1.8l1.8 1.6-1.7 2.9-2.2-.8-1.6.9-.5 2.3h-3.4l-.5-2.3-1.6-.9-2.2.8-1.7-2.9 1.8-1.6v-1.8L4.3 8.8 6 5.9l2.2.8 1.6-.9Z"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth={SW} />
    </svg>
  );
}

/** „Uklídit zónu“: a selection outline with an outward drag arrow. */
export function DrawAreaIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true">
      <path
        d="M11 5H5v14h14v-6m-6-2 7-7m-5 0h5v5"
        fill="none"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** „Pípnout“ – the robot announces where it is (`vacuum.locate`). */
export function SpeakerIcon() {
  return (
    <svg viewBox={VB} className="rb-ico" aria-hidden="true" style={{ fill: 'none' }}>
      <path
        d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3Zm11-1a5 5 0 0 1 0 7m2.5-9.5a8.5 8.5 0 0 1 0 12"
        stroke="currentColor"
        strokeWidth={SW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
