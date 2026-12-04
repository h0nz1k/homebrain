/**
 * DeviceIcon — form-factor faithful illustrations of network devices.
 * Consumed by the Server page (Step B) and Network page (Step C).
 *
 * All colours come from CSS custom properties defined in tokens.css so both light and
 * dark themes work without any JS. No status colours inside the icon — the caller
 * renders a status pill/dot separately.
 *
 * viewBox is always 0 0 64 64. The `size` prop scales width/height so the icon reads
 * well from 24 px to 72 px. When size ≤ 32 a simplified "silhouette" variant is rendered
 * and data-detail="simple" is set on the svg; otherwise data-detail="full".
 */

import { useId } from 'react';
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
  accent: 'var(--hb-dev-accent)',
  darkBody: 'var(--hb-dev-dark-body)',
  darkFace: 'var(--hb-dev-dark-face)',
  darkDetail: 'var(--hb-dev-dark-detail)',
  darkPort: 'var(--hb-dev-dark-port)',
  darkStroke: 'var(--hb-dev-dark-stroke)',
  virtBody: 'var(--hb-dev-virt-body)',
  virtEdge: 'var(--hb-dev-virt-edge)',
};

// ─── shared props for each device renderer ───────────────────────────────────
type DeviceProps = { simple: boolean; gradId: string };

// ─── individual device drawings ──────────────────────────────────────────────

function MiniPC({ simple, gradId }: DeviceProps): ReactElement {
  // LOW WIDE slab ≈ 2.2:1  →  56 px wide, 25 px tall, vertically centred
  const bx = 4,
    by = 20,
    bw = 56,
    bh = 25;
  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="4"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1.5"
      />
      {/* top highlight gradient overlay */}
      <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: silhouette + power button on right */
        <circle cx="52" cy="32.5" r="3.5" fill={C.led} />
      ) : (
        <>
          {/* two USB slots on left */}
          <rect x="8" y="25" width="4.5" height="3.5" rx="0.8" fill={C.darkPort} />
          <rect x="8" y="30" width="4.5" height="3.5" rx="0.8" fill={C.darkPort} />
          {/* vent lines (centre) */}
          <line x1="18" y1="27" x2="40" y2="27" stroke={C.darkDetail} strokeWidth="1" />
          <line x1="18" y1="30" x2="40" y2="30" stroke={C.darkDetail} strokeWidth="1" />
          <line x1="18" y1="33" x2="40" y2="33" stroke={C.darkDetail} strokeWidth="1" />
          <line x1="18" y1="36" x2="40" y2="36" stroke={C.darkDetail} strokeWidth="1" />
          {/* power button on right */}
          <circle
            cx="52"
            cy="32.5"
            r="4"
            fill={C.darkDetail}
            stroke={C.darkStroke}
            strokeWidth="1"
          />
          <circle cx="52" cy="32.5" r="2" fill={C.led} />
        </>
      )}
    </>
  );
}

function NAS({ bays = 2, simple, gradId }: { bays?: 1 | 2 | 4 } & DeviceProps): ReactElement {
  // Upright box; WIDTH grows with bay count, all 56 px tall where it fits
  const geo: Record<1 | 2 | 4, { bx: number; by: number; bw: number; bh: number }> = {
    1: { bx: 16, by: 4, bw: 32, bh: 56 },
    2: { bx: 8, by: 4, bw: 48, bh: 56 },
    4: { bx: 2, by: 8, bw: 60, bh: 48 },
  };
  const { bx, by, bw, bh } = geo[bays];

  const stripW = 7; // narrow left control strip
  const trayStartX = bx + stripW + 1;
  const trayY = by + 4;
  const trayH = bh - 8;
  const trayAvailW = bx + bw - trayStartX - 2;
  const gap = 1;
  const trayW = (trayAvailW - gap * (bays - 1)) / bays;

  const trays = Array.from({ length: bays }, (_, i) => ({
    x: trayStartX + i * (trayW + gap),
    y: trayY,
    w: trayW,
    h: trayH,
  }));

  if (simple) {
    // Simple: body silhouette + N vertical slot bands
    return (
      <>
        <rect
          x={bx}
          y={by}
          width={bw}
          height={bh}
          rx="3"
          fill={C.darkBody}
          stroke={C.darkStroke}
          strokeWidth="1.5"
        />
        {trays.map((t, i) => (
          <rect
            key={i}
            data-bay
            x={t.x}
            y={t.y}
            width={t.w}
            height={t.h}
            rx="1.5"
            fill={C.darkDetail}
          />
        ))}
      </>
    );
  }

  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="3"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
      {/* left control strip */}
      <rect x={bx + 1} y={by + 1} width={stripW - 1} height={bh - 2} rx="2" fill={C.darkFace} />
      {/* power button on strip */}
      <circle cx={bx + 4} cy={by + 10} r="2.5" fill={C.darkDetail} />
      {/* neutral LED dots on strip */}
      <circle cx={bx + 4} cy={by + 18} r="1.2" fill={C.led} />
      <circle cx={bx + 4} cy={by + 22} r="1.2" fill={C.darkDetail} />
      {/* drive trays */}
      {trays.map((t, i) => (
        <g key={i} data-bay>
          {/* tray outer */}
          <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="1.5" fill={C.darkDetail} />
          {/* tray inset face */}
          <rect
            x={t.x + 1.5}
            y={t.y + 1.5}
            width={t.w - 3}
            height={t.h - 5}
            rx="1"
            fill={C.darkPort}
          />
          {/* handle notch at bottom */}
          <rect
            x={t.x + t.w / 2 - 2.5}
            y={t.y + t.h - 3.5}
            width="5"
            height="2"
            rx="1"
            fill={C.darkDetail}
          />
        </g>
      ))}
    </>
  );
}

function VM({ simple }: { simple: boolean }): ReactElement {
  const dash = simple ? 'none' : '5 3';
  return (
    <>
      {/* rounded square tile with dashed border = "virtual" */}
      <rect
        x="8"
        y="8"
        width="48"
        height="48"
        rx="8"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="2"
        strokeDasharray={dash}
      />
      {/* window glyph: title bar */}
      <rect x="14" y="18" width="36" height="5" rx="1.5" fill={C.virtEdge} fillOpacity="0.55" />
      {/* two content lines below title bar */}
      {!simple && (
        <>
          <rect x="14" y="27" width="28" height="4" rx="1.5" fill={C.virtEdge} fillOpacity="0.3" />
          <rect x="14" y="34" width="22" height="4" rx="1.5" fill={C.virtEdge} fillOpacity="0.3" />
        </>
      )}
    </>
  );
}

function CT({ simple }: { simple: boolean }): ReactElement {
  const dash = simple ? 'none' : '5 3';
  return (
    <>
      {/* rounded square tile with dashed border = "virtual" */}
      <rect
        x="8"
        y="8"
        width="48"
        height="48"
        rx="8"
        fill={C.virtBody}
        stroke={C.virtEdge}
        strokeWidth="2"
        strokeDasharray={dash}
      />
      {/* cube outline glyph (front-flat: inner square) */}
      <rect
        x="20"
        y="20"
        width="24"
        height="24"
        rx="2"
        fill="none"
        stroke={C.virtEdge}
        strokeWidth="2"
      />
      {/* inner grid lines to suggest cube faces */}
      {!simple && (
        <>
          <line
            x1="20"
            y1="28"
            x2="44"
            y2="28"
            stroke={C.virtEdge}
            strokeWidth="1"
            strokeOpacity="0.4"
          />
          <line
            x1="28"
            y1="20"
            x2="28"
            y2="44"
            stroke={C.virtEdge}
            strokeWidth="1"
            strokeOpacity="0.4"
          />
        </>
      )}
    </>
  );
}

function Router({ simple, gradId }: DeviceProps): ReactElement {
  // Small DARK graphite flat box ≈ 3:1  →  56 px wide, 18 px tall, NO antennas
  const bx = 4,
    by = 23,
    bw = 56,
    bh = 18;
  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="3"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: one solid port band */
        <rect x="10" y="31" width="44" height="5" rx="1" fill={C.darkPort} />
      ) : (
        <>
          {/* slim LED row near top */}
          <rect x="8" y="26" width="30" height="2" rx="1" fill={C.darkDetail} />
          <circle cx="11" cy="27" r="1.1" fill={C.led} />
          <circle cx="15" cy="27" r="1.1" fill={C.darkDetail} />
          {/* single row of 6 ports */}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect key={i} x={10 + i * 8} y={31} width="6" height="6" rx="1" fill={C.darkPort} />
          ))}
        </>
      )}
    </>
  );
}

function SwitchLarge({ simple, gradId }: DeviceProps): ReactElement {
  // LIGHT, wide ≈ 3.5:1  →  56 px wide, 16 px tall, two rows of 8 ports
  const bx = 4,
    by = 24,
    bw = 56,
    bh = 16;
  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="3"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: two solid bands as port-row indicators */
        <>
          <rect x="8" y="27" width="48" height="4" rx="1" fill={C.port} />
          <rect x="8" y="32" width="48" height="4" rx="1" fill={C.detail} />
        </>
      ) : (
        <>
          {/* top row: 8 ports */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect key={`t${i}`} x={8 + i * 6} y={27} width="4" height="4" rx="0.8" fill={C.port} />
          ))}
          {/* bottom row: 8 ports, slightly inset */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect
              key={`b${i}`}
              x={8 + i * 6}
              y={32}
              width="4"
              height="4"
              rx="0.8"
              fill={C.detail}
            />
          ))}
          {/* LED strip top-right */}
          <circle cx="55" cy="26.5" r="1.2" fill={C.led} />
          <circle cx="51" cy="26.5" r="1.2" fill={C.detail} />
        </>
      )}
    </>
  );
}

function SwitchCompact({ simple, gradId }: DeviceProps): ReactElement {
  // LIGHT, ≈ 1.6:1 — clearly deeper than switch-large
  // 40 px wide, 24 px tall; display window in upper-right
  const bx = 12,
    by = 20,
    bw = 40,
    bh = 24;
  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: one solid port band */
        <rect x="15" y="34" width="34" height="5" rx="1" fill={C.port} />
      ) : (
        <>
          {/* small dark display window in upper right */}
          <rect x="40" y="22.5" width="9" height="7" rx="1.5" fill={C.darkPort} />
          {/* 8 small ports in lower half */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect key={i} x={15 + i * 4.4} y={34} width="3" height="6" rx="0.7" fill={C.port} />
          ))}
          {/* LED dot */}
          <circle cx="15" cy="24" r="1.1" fill={C.led} />
        </>
      )}
    </>
  );
}

function SwitchMini({ simple, gradId }: DeviceProps): ReactElement {
  // LIGHT, ≈ 1.25:1 near-square — larger rounded corners than compact
  // 36 px wide, 29 px tall; 5 ports in lower half
  const bx = 14,
    by = 18,
    bw = 36,
    bh = 28;
  return (
    <>
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="6"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="6" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: one solid band */
        <rect x="17" y="35" width="30" height="6" rx="1" fill={C.port} />
      ) : (
        <>
          {/* 5 ports in lower half — larger relative to body */}
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={17 + i * 6.4} y={34} width="5" height="8" rx="1" fill={C.port} />
          ))}
          {/* LED */}
          <circle cx="17" cy="22" r="1.2" fill={C.led} />
        </>
      )}
    </>
  );
}

function ApCeiling({ simple }: { simple: boolean }): ReactElement {
  // Seen from BELOW: white circle 56 px, inner bevel ring, blue LED ring at ~60 % radius
  // No stalk/post
  return (
    <>
      {/* disc body */}
      <circle cx="32" cy="32" r="28" fill={C.body} stroke={C.edge} strokeWidth="1.5" />
      {!simple && (
        /* inner bevel ring */
        <circle
          cx="32"
          cy="32"
          r="22"
          fill="none"
          stroke={C.detail}
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      )}
      {/* thin light-blue LED ring at ~60 % radius (28 × 0.6 ≈ 17) */}
      <circle
        cx="32"
        cy="32"
        r="17"
        fill="none"
        stroke={C.accent}
        strokeWidth="1.5"
        opacity="0.85"
      />
      {!simple && (
        /* centre port dot */
        <circle cx="32" cy="32" r="4" fill={C.detail} />
      )}
    </>
  );
}

function ApWall({ simple, gradId }: DeviceProps): ReactElement {
  // White tall plate ≈ 0.5:1 (28 × 56); thin blue bar near top; seam at 60 %;
  // two small ports at bottom; NO big centre circle
  const bx = 18,
    by = 4,
    bw = 28,
    bh = 56;
  const seamY = by + bh * 0.6; // 60 % height
  return (
    <>
      {/* wall plate body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={`url(#${gradId})`} />
      {/* thin light-blue LED bar near top */}
      <rect
        x={bx + 4}
        y={by + 6}
        width={bw - 8}
        height="3"
        rx="1.5"
        fill={C.accent}
        opacity="0.9"
      />
      {!simple && (
        <>
          {/* subtle horizontal seam at 60 % height */}
          <line
            x1={bx + 2}
            y1={seamY}
            x2={bx + bw - 2}
            y2={seamY}
            stroke={C.detail}
            strokeWidth="1"
            strokeOpacity="0.4"
          />
          {/* two small dark ports at bottom edge */}
          <rect x={bx + 5} y={by + bh - 10} width="7" height="6" rx="1" fill={C.port} />
          <rect x={bx + bw - 12} y={by + bh - 10} width="7" height="6" rx="1" fill={C.port} />
        </>
      )}
    </>
  );
}

function ApOutdoor({ simple, gradId }: DeviceProps): ReactElement {
  // Slim white vertical body ≈ 0.38:1 (20 × 52); rounded top; thin blue bar near top;
  // grey vertical pole on the right side running full height; small bracket connector
  const bx = 22,
    by = 6,
    bw = 20,
    bh = 52;
  const poleX = 46;
  return (
    <>
      {/* grey vertical pole — full height, behind body */}
      <rect x={poleX} y="4" width="4" height="56" rx="2" fill={C.detail} />
      {/* slim body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="10"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="10" fill={`url(#${gradId})`} />
      {/* thin light-blue bar near top */}
      <rect
        x={bx + 3}
        y={by + 7}
        width={bw - 6}
        height="3"
        rx="1.5"
        fill={C.accent}
        opacity="0.9"
      />
      {!simple && (
        /* small bracket connector to pole (a short rect joining body to pole) */
        <rect
          x={bx + bw - 1}
          y="28"
          width={poleX - (bx + bw) + 1}
          height="4"
          rx="1"
          fill={C.detail}
        />
      )}
    </>
  );
}

function Internet({ simple }: { simple: boolean }): ReactElement {
  // Simplified globe: circle + one equator + two meridian arcs; 2 px strokes
  return (
    <>
      {/* globe circle */}
      <circle cx="32" cy="32" r="27" fill={C.body} stroke={C.edge} strokeWidth="1.5" />
      {/* equator */}
      <line x1="5" y1="32" x2="59" y2="32" stroke={C.detail} strokeWidth="2" />
      {!simple && (
        <>
          {/* left meridian arc */}
          <path d="M32 5 Q18 20 18 32 Q18 44 32 59" fill="none" stroke={C.detail} strokeWidth="2" />
          {/* right meridian arc */}
          <path d="M32 5 Q46 20 46 32 Q46 44 32 59" fill="none" stroke={C.detail} strokeWidth="2" />
        </>
      )}
    </>
  );
}

function Generic({ simple, gradId }: DeviceProps): ReactElement {
  // Light rounded box ≈ 1.6:1; one neutral LED; seam line; no "?"
  // 56 px wide, 34 px tall
  const bx = 4,
    by = 15,
    bw = 56,
    bh = 34;
  return (
    <>
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="5"
        fill={C.body}
        stroke={C.edge}
        strokeWidth="1.5"
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="5" fill={`url(#${gradId})`} />
      {/* neutral LED */}
      <circle cx="54" cy="23" r="2.5" fill={C.led} />
      {!simple && (
        /* horizontal seam */
        <line
          x1={bx + 4}
          y1={by + bh / 2}
          x2={bx + bw - 4}
          y2={by + bh / 2}
          stroke={C.detail}
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      )}
    </>
  );
}

// ─── renderer map ────────────────────────────────────────────────────────────

type KindRenderer = (props: { bays?: 1 | 2 | 4; simple: boolean; gradId: string }) => ReactElement;

const RENDERERS: Record<import('./device-kind.js').DeviceKind, KindRenderer> = {
  minipc: (p) => <MiniPC simple={p.simple} gradId={p.gradId} />,
  nas: (p) => <NAS bays={p.bays} simple={p.simple} gradId={p.gradId} />,
  vm: (p) => <VM simple={p.simple} />,
  ct: (p) => <CT simple={p.simple} />,
  router: (p) => <Router simple={p.simple} gradId={p.gradId} />,
  'switch-large': (p) => <SwitchLarge simple={p.simple} gradId={p.gradId} />,
  'switch-compact': (p) => <SwitchCompact simple={p.simple} gradId={p.gradId} />,
  'switch-mini': (p) => <SwitchMini simple={p.simple} gradId={p.gradId} />,
  'ap-ceiling': (p) => <ApCeiling simple={p.simple} />,
  'ap-wall': (p) => <ApWall simple={p.simple} gradId={p.gradId} />,
  'ap-outdoor': (p) => <ApOutdoor simple={p.simple} gradId={p.gradId} />,
  internet: (p) => <Internet simple={p.simple} />,
  generic: (p) => <Generic simple={p.simple} gradId={p.gradId} />,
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
  const uid = useId();
  const gradId = `${uid}hl`;
  const simple = size <= 32;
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
      data-detail={simple ? 'simple' : 'full'}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="white" stopOpacity="0.12" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      {title && <title>{title}</title>}
      {render({ bays, simple, gradId })}
    </svg>
  );
}
