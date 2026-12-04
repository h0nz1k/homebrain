/**
 * DeviceIcon — flat illustration icons that communicate device form-factor at a glance.
 * Consumed by the Server page (Step B) and Network page (Step C).
 *
 * All colours come from CSS custom properties defined in tokens.css so both light and
 * dark themes work without any JS. No status colours inside the icon — the caller
 * renders a status pill/dot separately.
 *
 * viewBox is always 0 0 64 64. The `size` prop scales width/height so the icon reads
 * well from 24 px to 72 px.
 */

import type { ReactElement } from 'react';
export type { DeviceKind } from './device-kind.js';

// ─── colour aliases (match tokens.css) ──────────────────────────────────────
const C = {
  body: 'var(--hb-dev-body)',
  face: 'var(--hb-dev-face)',
  detail: 'var(--hb-dev-detail)',
  port: 'var(--hb-dev-port)',
  edge: 'var(--hb-dev-edge)',
  led: 'var(--hb-dev-led)',
  poe: 'var(--hb-dev-poe)',
  darkBody: 'var(--hb-dev-dark-body)',
  darkFace: 'var(--hb-dev-dark-face)',
  darkDetail: 'var(--hb-dev-dark-detail)',
  darkPort: 'var(--hb-dev-dark-port)',
  darkStroke: 'var(--hb-dev-dark-stroke)',
  virtBody: 'var(--hb-dev-virt-body)',
  virtEdge: 'var(--hb-dev-virt-edge)',
};

// ─── individual device drawings ──────────────────────────────────────────────

function MiniPC(): ReactElement {
  return (
    <>
      {/* body — use darkStroke for visible edge on both light and dark backgrounds */}
      <rect
        x="14"
        y="10"
        width="36"
        height="44"
        rx="4"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1.5"
      />
      {/* face highlight */}
      <rect x="17" y="13" width="30" height="38" rx="3" fill={C.darkFace} />
      {/* power button */}
      <circle cx="32" cy="22" r="5" fill={C.darkDetail} stroke={C.darkStroke} strokeWidth="1" />
      <path d="M32 18v4" stroke={C.led} strokeWidth="2" strokeLinecap="round" />
      {/* USB ports */}
      <rect x="22" y="38" width="6" height="4" rx="1" fill={C.darkPort} />
      <rect x="30" y="38" width="6" height="4" rx="1" fill={C.darkPort} />
      {/* vent lines */}
      <line x1="21" y1="29" x2="43" y2="29" stroke={C.darkDetail} strokeWidth="1.2" />
      <line x1="21" y1="33" x2="43" y2="33" stroke={C.darkDetail} strokeWidth="1.2" />
    </>
  );
}

function NAS({ bays = 2 }: { bays?: 1 | 2 | 4 }): ReactElement {
  // drive bay positions — centred vertically for each bay count
  const bayH = 8;
  const bayW = 28;
  const bayX = 18;
  const gap = 3;
  const totalH = bays * bayH + (bays - 1) * gap;
  const startY = 32 - totalH / 2;

  return (
    <>
      {/* body — darkStroke for visibility on both themes */}
      <rect
        x="14"
        y="8"
        width="36"
        height="48"
        rx="4"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1.5"
      />
      {/* face */}
      <rect x="17" y="11" width="30" height="42" rx="3" fill={C.darkFace} />
      {/* drive bays */}
      {Array.from({ length: bays }, (_, i) => {
        const y = startY + i * (bayH + gap);
        return (
          <g key={i} data-bay>
            <rect x={bayX} y={y} width={bayW} height={bayH} rx="2" fill={C.darkDetail} />
            <rect
              x={bayX + 2}
              y={y + 2}
              width={bayW - 4}
              height={bayH - 4}
              rx="1"
              fill={C.darkPort}
            />
            <circle cx={bayX + bayW - 4} cy={y + bayH / 2} r="1.2" fill={C.led} />
          </g>
        );
      })}
      {/* status LEDs strip on top */}
      <circle cx="22" cy="16" r="1.8" fill={C.led} />
      <circle cx="27" cy="16" r="1.8" fill={C.darkDetail} />
      {/* brand label area */}
      <rect x="18" y="50" width="10" height="2" rx="1" fill={C.darkDetail} />
    </>
  );
}

function VM(): ReactElement {
  return (
    <>
      {/* outer dashed frame = "virtual" */}
      <rect
        x="8"
        y="10"
        width="48"
        height="34"
        rx="4"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="2"
        strokeDasharray="5 2.5"
        fillOpacity="0.7"
      />
      {/* inner screen */}
      <rect x="13" y="15" width="38" height="24" rx="2" fill={C.darkFace} fillOpacity="0.6" />
      {/* stacked window lines */}
      <rect x="16" y="18" width="22" height="8" rx="2" fill={C.virtEdge} fillOpacity="0.5" />
      <rect x="16" y="28" width="14" height="8" rx="2" fill={C.virtEdge} fillOpacity="0.3" />
      {/* stand */}
      <rect
        x="27"
        y="44"
        width="10"
        height="4"
        rx="1"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="1"
        strokeDasharray="4 2"
      />
      <rect
        x="23"
        y="48"
        width="18"
        height="3"
        rx="1.5"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="1"
        strokeDasharray="4 2"
      />
    </>
  );
}

function CT(): ReactElement {
  return (
    <>
      {/* cube front face */}
      <rect
        x="12"
        y="20"
        width="30"
        height="30"
        rx="4"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="1.5"
      />
      {/* cube top face (parallelogram via polygon) */}
      <polygon
        points="12,20 42,20 52,10 22,10"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="1.5"
        fillOpacity="0.6"
      />
      {/* cube right face */}
      <polygon
        points="42,20 52,10 52,40 42,50"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="1.5"
        fillOpacity="0.4"
      />
      {/* bracket symbol on front — bold enough to read at 28 px */}
      <path
        d="M20 32 L16 36 L20 40"
        stroke={C.virtEdge}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d="M34 32 L38 36 L34 40"
        stroke={C.virtEdge}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  );
}

function Router(): ReactElement {
  // wide flat box, row of 5 RJ45 ports + LEDs on front
  return (
    <>
      {/* body */}
      <rect
        x="6"
        y="22"
        width="52"
        height="20"
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="8" y="23" width="48" height="4" rx="2" fill={C.face} />
      {/* ports row */}
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={12 + i * 9} y="30" width="6" height="6" rx="1" fill={C.port} />
          <circle cx={12 + i * 9 + 3} cy="28.5" r="1.2" fill={i === 0 ? C.led : C.detail} />
        </g>
      ))}
      {/* antenna left */}
      <line
        x1="12"
        y1="22"
        x2="10"
        y2="10"
        stroke={C.detail}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="10" cy="9" r="2" fill={C.detail} />
      {/* antenna right */}
      <line
        x1="52"
        y1="22"
        x2="54"
        y2="10"
        stroke={C.detail}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="54" cy="9" r="2" fill={C.detail} />
    </>
  );
}

function SwitchLarge(): ReactElement {
  // wide flat switch — 16 ports in two rows of 8, 4 PoE ports (amber accent) in top row
  return (
    <>
      {/* body */}
      <rect
        x="4"
        y="18"
        width="56"
        height="28"
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="6" y="19" width="52" height="4" rx="2" fill={C.face} />
      {/* top row: 8 ports — first 4 PoE */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <g key={`t${i}`}>
          <rect x={8 + i * 6} y="27" width="4" height="5" rx="0.8" fill={i < 4 ? C.poe : C.port} />
          <circle cx={8 + i * 6 + 2} cy="25.5" r="0.9" fill={i === 0 ? C.led : C.detail} />
        </g>
      ))}
      {/* bottom row: 8 ports */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <g key={`b${i}`}>
          <rect x={8 + i * 6} y="35" width="4" height="5" rx="0.8" fill={C.port} />
        </g>
      ))}
      {/* SFP slots on the right */}
      <rect x="56" y="27" width="2" height="5" rx="0.5" fill={C.detail} />
      <rect x="56" y="35" width="2" height="5" rx="0.5" fill={C.detail} />
      {/* status LEDs at top right */}
      <circle cx="55" cy="21.5" r="1.2" fill={C.led} />
      <circle cx="51" cy="21.5" r="1.2" fill={C.detail} />
    </>
  );
}

function SwitchCompact(): ReactElement {
  // small-ish square switch — 8 ports in one row
  return (
    <>
      {/* body */}
      <rect
        x="8"
        y="20"
        width="48"
        height="24"
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="10" y="21" width="44" height="4" rx="2" fill={C.face} />
      {/* 8 ports */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <g key={i}>
          <rect x={12 + i * 5} y="30" width="3.5" height="5" rx="0.7" fill={C.port} />
          <circle cx={12 + i * 5 + 1.75} cy="28.5" r="0.8" fill={i === 0 ? C.led : C.detail} />
        </g>
      ))}
      {/* status LEDs strip */}
      <circle cx="52" cy="23" r="1.2" fill={C.led} />
      <circle cx="48" cy="23" r="1.2" fill={C.detail} />
    </>
  );
}

function SwitchMini(): ReactElement {
  // Clearly smaller and more square than compact — 5 ports on a small block.
  // Distinct from compact by: squarer body, larger ports relative to size, single LED strip.
  return (
    <>
      {/* body — noticeably squarer and smaller than SwitchCompact */}
      <rect
        x="16"
        y="20"
        width="32"
        height="24"
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="18" y="21" width="28" height="3.5" rx="1.5" fill={C.face} />
      {/* 5 ports — larger spacing relative to body → more readable at 28 px */}
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={18 + i * 5.6} y="29" width="4" height="7" rx="1" fill={C.port} />
          <circle cx={18 + i * 5.6 + 2} cy="27.5" r="1.1" fill={i === 0 ? C.led : C.detail} />
        </g>
      ))}
    </>
  );
}

function ApCeiling(): ReactElement {
  // round ceiling AP — disc in 3/4 view, white body, LED ring
  return (
    <>
      {/* disc body — ellipse for 3/4 perspective */}
      <ellipse cx="32" cy="36" rx="26" ry="8" fill={C.body} stroke={C.edge} strokeWidth="1" />
      {/* top dome */}
      <ellipse cx="32" cy="30" rx="26" ry="12" fill={C.face} stroke={C.edge} strokeWidth="1" />
      {/* LED ring */}
      <ellipse
        cx="32"
        cy="30"
        rx="20"
        ry="8"
        fill="none"
        stroke={C.led}
        strokeWidth="1.5"
        opacity="0.7"
      />
      {/* centre dot */}
      <circle cx="32" cy="30" r="3" fill={C.body} />
      <circle cx="32" cy="30" r="1.5" fill={C.led} />
      {/* mount point at top */}
      <circle cx="32" cy="14" r="4" fill={C.detail} stroke={C.edge} strokeWidth="1" />
      <line x1="32" y1="18" x2="32" y2="22" stroke={C.detail} strokeWidth="2" />
    </>
  );
}

function ApWall(): ReactElement {
  // tall wall-plate AP — portrait rectangle, LED bar at top, ports at bottom
  return (
    <>
      {/* wall plate body */}
      <rect
        x="20"
        y="6"
        width="24"
        height="52"
        rx="4"
        fill={C.face}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* LED bar */}
      <rect x="23" y="10" width="18" height="4" rx="2" fill={C.led} opacity="0.8" />
      {/* antenna/logo area */}
      <circle cx="32" cy="28" r="8" fill={C.body} stroke={C.detail} strokeWidth="1" />
      <circle cx="32" cy="28" r="4" fill={C.face} />
      <circle cx="32" cy="28" r="2" fill={C.led} opacity="0.6" />
      {/* ports at bottom */}
      <rect x="25" y="47" width="5" height="4" rx="1" fill={C.port} />
      <rect x="34" y="47" width="5" height="4" rx="1" fill={C.port} />
    </>
  );
}

function ApOutdoor(): ReactElement {
  // outdoor AP — vertical rounded slab on a short pole
  return (
    <>
      {/* pole/mount */}
      <rect x="30" y="48" width="4" height="10" rx="1" fill={C.detail} />
      <rect x="26" y="56" width="12" height="3" rx="1.5" fill={C.detail} />
      {/* slab body */}
      <rect
        x="20"
        y="10"
        width="24"
        height="38"
        rx="6"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="22" y="12" width="20" height="6" rx="3" fill={C.face} />
      {/* LED strip */}
      <rect x="23" y="20" width="4" height="20" rx="2" fill={C.led} opacity="0.7" />
      {/* vent lines */}
      <line x1="30" y1="22" x2="40" y2="22" stroke={C.detail} strokeWidth="1" />
      <line x1="30" y1="26" x2="40" y2="26" stroke={C.detail} strokeWidth="1" />
      <line x1="30" y1="30" x2="40" y2="30" stroke={C.detail} strokeWidth="1" />
      <line x1="30" y1="34" x2="40" y2="34" stroke={C.detail} strokeWidth="1" />
    </>
  );
}

function Internet(): ReactElement {
  return (
    <>
      {/* globe circle */}
      <circle cx="32" cy="32" r="22" fill={C.body} stroke={C.edge} strokeWidth="1" />
      {/* meridian lines */}
      <ellipse cx="32" cy="32" rx="11" ry="22" fill="none" stroke={C.detail} strokeWidth="1" />
      <line x1="10" y1="32" x2="54" y2="32" stroke={C.detail} strokeWidth="1" />
      {/* latitude arcs */}
      <path d="M13 20 Q32 24 51 20" fill="none" stroke={C.detail} strokeWidth="1" />
      <path d="M13 44 Q32 40 51 44" fill="none" stroke={C.detail} strokeWidth="1" />
      {/* cloud-like dots to suggest cloud/ISP */}
      <circle cx="32" cy="10" r="2.5" fill={C.led} opacity="0.7" />
    </>
  );
}

function Generic(): ReactElement {
  return (
    <>
      {/* neutral rounded box */}
      <rect
        x="10"
        y="14"
        width="44"
        height="36"
        rx="6"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1"
      />
      {/* top highlight */}
      <rect x="13" y="17" width="38" height="6" rx="3" fill={C.face} />
      {/* question-mark glyph as SVG path — no font dependency, reads at 28 px */}
      <path
        d="M28 28 Q28 23 32 23 Q36 23 36 27 Q36 30 32 31 L32 33"
        stroke={C.detail}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="32" cy="37" r="1.4" fill={C.detail} />
    </>
  );
}

// ─── renderer map ────────────────────────────────────────────────────────────

type KindRenderer = (props: { bays?: 1 | 2 | 4 }) => ReactElement;

const RENDERERS: Record<import('./device-kind.js').DeviceKind, KindRenderer> = {
  minipc: () => <MiniPC />,
  nas: ({ bays }) => <NAS bays={bays} />,
  vm: () => <VM />,
  ct: () => <CT />,
  router: () => <Router />,
  'switch-large': () => <SwitchLarge />,
  'switch-compact': () => <SwitchCompact />,
  'switch-mini': () => <SwitchMini />,
  'ap-ceiling': () => <ApCeiling />,
  'ap-wall': () => <ApWall />,
  'ap-outdoor': () => <ApOutdoor />,
  internet: () => <Internet />,
  generic: () => <Generic />,
};

// ─── public component ────────────────────────────────────────────────────────

/**
 * DeviceIcon renders a flat, form-factor–faithful illustration of a network device.
 * Scales cleanly from 24 to 72 px. Colours via CSS custom properties (tokens.css).
 *
 * @param kind    - Which device shape to draw (see DeviceKind union).
 * @param size    - Rendered pixel size (default 40).
 * @param bays    - NAS hot-swap bay count: 1 | 2 | 4 (default 2, ignored for non-NAS).
 * @param title   - Accessible label; when set renders role="img" + <title>.
 * @param className - Extra CSS class names forwarded to the <svg>.
 */
export function DeviceIcon({
  kind,
  size = 40,
  bays = 2,
  title,
  className = '',
}: {
  kind: import('./device-kind.js').DeviceKind;
  size?: number;
  bays?: 1 | 2 | 4;
  title?: string;
  className?: string;
}): ReactElement {
  const render = RENDERERS[kind] ?? RENDERERS.generic;
  return (
    <svg
      className={`hb-device-icon${className ? ` ${className}` : ''}`}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title && <title>{title}</title>}
      {render({ bays })}
    </svg>
  );
}
