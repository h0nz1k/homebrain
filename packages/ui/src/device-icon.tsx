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
  /** Router globe badge — ok/success green; never the accent blue used for mesh links. */
  globe: 'var(--hb-dev-globe)',
  darkBody: 'var(--hb-dev-dark-body)',
  darkFace: 'var(--hb-dev-dark-face)',
  darkDetail: 'var(--hb-dev-dark-detail)',
  darkPort: 'var(--hb-dev-dark-port)',
  darkStroke: 'var(--hb-dev-dark-stroke)',
  /** NAS bay tray fill — clearly lighter than darkBody (≥3:1 contrast in dark theme). */
  darkBay: 'var(--hb-dev-dark-bay)',
  virtBody: 'var(--hb-dev-virt-body)',
  virtEdge: 'var(--hb-dev-virt-edge)',
};

// ─── shared props for each device renderer ───────────────────────────────────
type DeviceProps = { simple: boolean; gradId: string };

// ─── individual device drawings ──────────────────────────────────────────────

function MiniPC({ simple, gradId }: DeviceProps): ReactElement {
  // LOW WIDE slab ≈ 1.7:1  →  56 px wide, 33 px tall, vertically centred
  const bx = 4,
    by = 16,
    bw = 56,
    bh = 33;
  const sw = simple ? 2.4 : 1.5;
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
        strokeWidth={sw}
      />
      {/* top highlight gradient overlay */}
      <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: silhouette + ONE light power LED at right */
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
          {/* power button on right — ONE light LED */}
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
  // Upright box; 1-bay ≈ 0.7:1; 2-bay and 4-bay keep prior proportions; all 56 px tall
  const geo: Record<1 | 2 | 4, { bx: number; by: number; bw: number; bh: number }> = {
    1: { bx: 12, by: 4, bw: 40, bh: 56 }, // 40/56 ≈ 0.71 ≈ 0.7:1
    2: { bx: 8, by: 4, bw: 48, bh: 56 },
    4: { bx: 2, by: 8, bw: 60, bh: 48 },
  };
  const { bx, by, bw, bh } = geo[bays];

  const stripW = 7; // narrow left control strip
  const trayStartX = bx + stripW + 1;
  const trayY = by + 4;
  const trayH = bh - 8;
  const trayAvailW = bx + bw - trayStartX - 2;
  // Simple variant: larger gap so tray separators are clearly visible (≥ 3 at 64 viewBox)
  const gap = simple ? 3 : 1;
  const trayW = (trayAvailW - gap * (bays - 1)) / bays;

  const trays = Array.from({ length: bays }, (_, i) => ({
    x: trayStartX + i * (trayW + gap),
    y: trayY,
    w: trayW,
    h: trayH,
  }));

  // base foot geometry
  const footY = by + bh + 1;
  const footX = bx - 2;
  const footW = bw + 4;

  if (simple) {
    // Simple: body silhouette + N vertical slot bands separated by visible gaps in a lighter tone.
    // Tray fill (darkBay) is clearly lighter than the body (darkBody): ≥3:1 in dark theme.
    // The body-colour gaps between trays read as the darker body background.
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
          strokeWidth="2.4"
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
            fill={C.darkBay}
          />
        ))}
        {/* base foot */}
        <rect
          x={footX}
          y={footY}
          width={footW}
          height={2}
          rx="1"
          fill={C.darkBody}
          stroke={C.darkStroke}
          strokeWidth="1"
        />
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
          {/* tray outer — lighter than body for bay visibility (darkBay) */}
          <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="1.5" fill={C.darkBay} />
          {/* tray inset face */}
          <rect
            x={t.x + 1.5}
            y={t.y + 1.5}
            width={t.w - 3}
            height={t.h - 5}
            rx="1"
            fill={C.darkPort}
          />
          {/* visible tray handle notch at bottom */}
          <rect
            x={t.x + t.w / 2 - 2.5}
            y={t.y + t.h - 3.5}
            width="5"
            height="2"
            rx="1"
            fill={C.darkBay}
          />
        </g>
      ))}
      {/* base foot */}
      <rect
        x={footX}
        y={footY}
        width={footW}
        height={2}
        rx="1"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1"
      />
    </>
  );
}

function VM({ simple }: { simple: boolean }): ReactElement {
  // dashed edge in BOTH simple and full (item 6: dash ≥ 6, gap 4 at 64 viewBox)
  const dash = '6 4';
  const sw = simple ? 2.4 : 2;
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
        fillOpacity="0.95"
        stroke={C.virtEdge}
        strokeWidth={sw}
        strokeDasharray={dash}
      />
      {/* window glyph: title bar — visible in both simple and full */}
      <rect x="14" y="18" width="36" height="5" rx="1.5" fill={C.virtEdge} fillOpacity="0.6" />
      {/* two content lines below title bar — full only */}
      {!simple && (
        <>
          <rect x="14" y="27" width="28" height="4" rx="1.5" fill={C.virtEdge} fillOpacity="0.35" />
          <rect x="14" y="34" width="22" height="4" rx="1.5" fill={C.virtEdge} fillOpacity="0.35" />
        </>
      )}
    </>
  );
}

function CT({ simple }: { simple: boolean }): ReactElement {
  // dashed edge in BOTH simple and full (item 6: dash ≥ 6, gap 4 at 64 viewBox)
  const dash = '6 4';
  const sw = simple ? 2.4 : 2;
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
        fillOpacity="0.95"
        stroke={C.virtEdge}
        strokeWidth={sw}
        strokeDasharray={dash}
      />
      {simple ? (
        /* simple: two stacked boxes — distinct from VM window */
        <>
          <rect
            x="14"
            y="22"
            width="36"
            height="8"
            rx="1.5"
            fill="none"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.85"
          />
          <rect
            x="14"
            y="33"
            width="36"
            height="8"
            rx="1.5"
            fill="none"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.65"
          />
        </>
      ) : (
        /* full: three stacked boxes — container / layer concept */
        <>
          <rect
            x="14"
            y="18"
            width="36"
            height="8"
            rx="1.5"
            fill="none"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.9"
          />
          <rect
            x="14"
            y="28"
            width="36"
            height="8"
            rx="1.5"
            fill="none"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.7"
          />
          <rect
            x="14"
            y="38"
            width="36"
            height="8"
            rx="1.5"
            fill="none"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.5"
          />
        </>
      )}
    </>
  );
}

function Router({ simple, gradId }: DeviceProps): ReactElement {
  // DARK graphite flat box ≈ 1.87:1  →  56 px wide, 30 px tall (clearly taller than every switch).
  // Ports split: 4 LAN in a group + gap + 1 separated WAN port with accent outline.
  // Small accent globe badge overlapping the top-right corner (both simple and full).
  // Dark theme: rim stroke is raised to ≥ rgba(255,255,255,.35) so the body reads against dark cards.
  const bx = 4,
    by = 17,
    bw = 56,
    bh = 30;
  const sw = simple ? 2.4 : 1.5;
  // Port dimensions (full variant): 6 × 6 px inside the body
  // LAN group starts at x=8, WAN separated by an 8 px gap
  const lanX = 8;
  const lanGap = 2;
  const lanW = 5;
  const lanH = 6;
  const lanY = by + bh - 10;
  const wanGap = 8; // gap between last LAN port and WAN
  const wanX = lanX + 4 * (lanW + lanGap) + wanGap;
  const wanW = 6;
  const wanH = 6;
  // Globe badge constants (overlapping top-right corner, same in both variants)
  const gcx = 56,
    gcy = 14;
  const gr = simple ? 6 : 7;
  const goff = simple ? 5 : 6; // x-offset for meridian arc (≈ 0.86 × gr)
  return (
    <>
      {/* body — dark graphite with clearly visible rim stroke */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="3"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth={sw}
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: 4 LAN dots + gap + 1 WAN dot in accent; data-wan marks the icon */
        <>
          {[0, 1, 2, 3].map((i) => (
            <circle key={i} cx={11 + i * 7} cy={33} r="2.2" fill={C.led} />
          ))}
          {/* gap already implied by spacing below */}
          <circle cx={11 + 5 * 7} cy={33} r="2.2" fill="none" stroke={C.accent} strokeWidth="1.5" />
        </>
      ) : (
        <>
          {/* slim LED strip + indicator near top */}
          <rect x="8" y={by + 4} width="22" height="2" rx="1" fill={C.darkDetail} />
          <circle cx="11" cy={by + 5} r="1.1" fill={C.led} />
          <circle cx="15" cy={by + 5} r="1.1" fill={C.darkDetail} />
          {/* 4 LAN ports */}
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={lanX + i * (lanW + lanGap)}
              y={lanY}
              width={lanW}
              height={lanH}
              rx="1"
              fill={C.darkPort}
            />
          ))}
          {/* WAN port — accent outline, no fill, clearly separated */}
          <rect
            x={wanX}
            y={lanY}
            width={wanW}
            height={wanH}
            rx="1"
            fill="none"
            stroke={C.accent}
            strokeWidth="1.5"
          />
          {/* small neutral LED cluster at the right */}
          <circle cx="52" cy={by + 5} r="1.1" fill={C.led} />
          <circle cx="55.5" cy={by + 5} r="1.1" fill={C.darkDetail} />
        </>
      )}
      {/* Globe badge (both variants) — ok/success stroke + equator + meridian at top-right corner */}
      <circle cx={gcx} cy={gcy} r={gr + 1.5} fill={C.darkBody} />
      <circle cx={gcx} cy={gcy} r={gr} fill="none" stroke={C.globe} strokeWidth="1.5" />
      <line x1={gcx - gr} y1={gcy} x2={gcx + gr} y2={gcy} stroke={C.globe} strokeWidth="1" />
      <path
        d={`M${gcx} ${gcy - gr} Q${gcx + goff} ${gcy - Math.round(gr / 2)} ${gcx + goff} ${gcy} Q${gcx + goff} ${gcy + Math.round(gr / 2)} ${gcx} ${gcy + gr}`}
        fill="none"
        stroke={C.globe}
        strokeWidth="1"
      />
    </>
  );
}

function SwitchLarge({ simple, gradId }: DeviceProps): ReactElement {
  // LIGHT, wide ≈ 3.5:1  →  56 px wide, 16 px tall, two rows of 8 ports
  const bx = 4,
    by = 24,
    bw = 56,
    bh = 16;
  const sw = simple ? 2.4 : 1.5;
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
        strokeWidth={sw}
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: TWO rows of port dots in a contrasting tone — never a solid band */
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle key={`t${i}`} cx={11 + i * 5.5} cy={28} r="1.8" fill={C.port} />
          ))}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle key={`b${i}`} cx={11 + i * 5.5} cy={33} r="1.8" fill={C.detail} />
          ))}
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
  const sw = simple ? 2.4 : 1.5;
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
        strokeWidth={sw}
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: ONE row of 8 port dots + small display window */
        <>
          {/* small display window — lighter tone (reads as display) */}
          <rect x="40" y="22.5" width="9" height="7" rx="1.5" fill={C.darkDetail} />
          {/* 8 port dots */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle key={i} cx={16 + i * 3.8} cy={37} r="1.5" fill={C.port} />
          ))}
        </>
      ) : (
        <>
          {/* small display window — lighter tone so it reads as a display, not a hole */}
          <rect x="40" y="22.5" width="9" height="7" rx="1.5" fill={C.darkDetail} />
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
  const sw = simple ? 2.4 : 1.5;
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
        strokeWidth={sw}
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="6" fill={`url(#${gradId})`} />
      {simple ? (
        /* simple: 5 LARGER port dots on near-square body — never a solid band */
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={19 + i * 7} cy={34} r="2.8" fill={C.port} />
          ))}
        </>
      ) : (
        <>
          {/* 5 ports — ≈ 60 % of prior width/height for smaller, crisper holes */}
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={18 + i * 6.4} y={35} width="3" height="5" rx="1" fill={C.port} />
          ))}
          {/* LED */}
          <circle cx="17" cy="22" r="1.2" fill={C.led} />
        </>
      )}
    </>
  );
}

function ApCeiling({ simple }: { simple: boolean }): ReactElement {
  // Seen from BELOW: white circle 48 px diameter (r=24), inner bevel ring, LED ring at ~60 % radius
  // No centre dot; small neutral LED dot at ring's bottom
  const sw = simple ? 2.4 : 1.5;
  const bodyR = 24;
  const innerR = 19; // bevel ring ≈ bodyR * 22/28
  const ledRingR = 15; // LED ring ≈ bodyR * 17/28
  const ledDotY = 32 + ledRingR; // bottom of LED ring
  return (
    <>
      {/* disc body — 48 px diameter */}
      <circle cx="32" cy="32" r={bodyR} fill={C.body} stroke={C.edge} strokeWidth={sw} />
      {!simple && (
        /* inner bevel ring */
        <circle
          cx="32"
          cy="32"
          r={innerR}
          fill="none"
          stroke={C.detail}
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      )}
      {/* thin light-blue LED ring at ~60 % radius */}
      <circle
        cx="32"
        cy="32"
        r={ledRingR}
        fill="none"
        stroke={C.accent}
        strokeWidth="1.5"
        opacity="0.85"
      />
      {/* small neutral LED dot at the ring's bottom — both variants */}
      <circle cx="32" cy={ledDotY} r="1.5" fill={C.led} />
      {/* no centre dot in either variant (item 7) */}
    </>
  );
}

function ApCeilingSquare({ simple }: { simple: boolean }): ReactElement {
  // Rounded-square ceiling AP (U7 gen): corner radius ≈ 22 % of side.
  // Same LED ring / dot language as ap-ceiling (round).
  const side = 48;
  const bx = (64 - side) / 2; // 8
  const by = (64 - side) / 2; // 8
  const rx = Math.round(side * 0.22); // ≈ 11
  const sw = simple ? 2.4 : 1.5;
  const ledRingR = 15;
  const ledDotY = 32 + ledRingR; // bottom of LED ring
  return (
    <>
      {/* rounded-square body */}
      <rect
        x={bx}
        y={by}
        width={side}
        height={side}
        rx={rx}
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      {!simple && (
        /* inner bevel ring */
        <rect
          x={bx + 4}
          y={by + 4}
          width={side - 8}
          height={side - 8}
          rx={rx - 2}
          fill="none"
          stroke={C.detail}
          strokeWidth="1"
          strokeOpacity="0.5"
        />
      )}
      {/* thin light-blue LED ring at ~60 % radius — same as ap-ceiling */}
      <circle
        cx="32"
        cy="32"
        r={ledRingR}
        fill="none"
        stroke={C.accent}
        strokeWidth="1.5"
        opacity="0.85"
      />
      {/* small neutral LED dot at the ring's bottom — both variants */}
      <circle cx="32" cy={ledDotY} r="1.5" fill={C.led} />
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
  const sw = simple ? 2.4 : 1.5;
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
        strokeWidth={sw}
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
  // Slim white vertical body; body CENTRED on the pole (pole centred at x=32);
  // pole width ≥ 4, constrained to body height so it doesn't break row baselines;
  // short bracket visible in full.
  const bx = 22,
    by = 12,
    bw = 20,
    bh = 40;
  const poleX = 30; // pole left edge — pole centre at x=32
  const sw = simple ? 2.4 : 1.5;
  return (
    <>
      {/* grey vertical pole — clamped to body height so icon fits the shared square box */}
      <rect x={poleX} y={by} width="4" height={bh} rx="2" fill={C.detail} />
      {/* slim body — centred on the pole (body centre x=32 = pole centre x=32) */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="8"
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      {/* top highlight */}
      <rect x={bx} y={by} width={bw} height={bh} rx="8" fill={`url(#${gradId})`} />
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
        /* short bracket arm — indicates pole/wall mount (full variant only) */
        <rect x={bx + bw} y={by + 8} width="6" height="4" rx="1" fill={C.detail} />
      )}
    </>
  );
}

function Internet({ simple }: { simple: boolean }): ReactElement {
  // Outline-only globe: no white fill. Accent-coloured strokes on equator + meridians in both
  // variants so it can never be confused with the AP ceiling disc.
  // Simple variant: equator + ONE meridian ellipse (never a minus sign).
  const r = 24;
  const cx = 32,
    cy = 32;
  const left = cx - r,
    right = cx + r;
  return (
    <>
      {/* globe circle — outline only (no fill) */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={C.edge} strokeWidth="1.5" />
      {/* equator — accent colour */}
      <line x1={left} y1={cy} x2={right} y2={cy} stroke={C.accent} strokeWidth="2" />
      {/* one meridian ellipse always (never a minus sign in simple) */}
      <path
        d={`M${cx} ${cy - r} Q${cx + 14} ${cy - 12} ${cx + 14} ${cy} Q${cx + 14} ${cy + 12} ${cx} ${cy + r}`}
        fill="none"
        stroke={C.accent}
        strokeWidth="2"
      />
      {!simple && (
        /* left meridian arc — full only, also accent */
        <path
          d={`M${cx} ${cy - r} Q${cx - 14} ${cy - 12} ${cx - 14} ${cy} Q${cx - 14} ${cy + 12} ${cx} ${cy + r}`}
          fill="none"
          stroke={C.accent}
          strokeWidth="2"
        />
      )}
    </>
  );
}

function Generic({ simple, gradId }: DeviceProps): ReactElement {
  // Outline-only rounded box ≈ 1.6:1 with ONE neutral LED; NO fill so it cannot be
  // confused with a light switch (item 2).
  // 56 px wide, 34 px tall
  const bx = 4,
    by = 15,
    bw = 56,
    bh = 34;
  const sw = simple ? 2.4 : 1.5;
  return (
    <>
      {/* outline-only body — fill="none" distinguishes from switches */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="5"
        fill="none"
        stroke={C.edge}
        strokeWidth={sw}
      />
      {!simple && (
        /* subtle gradient overlay for depth in full variant */
        <rect x={bx} y={by} width={bw} height={bh} rx="5" fill={`url(#${gradId})`} />
      )}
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
  'ap-ceiling-square': (p) => <ApCeilingSquare simple={p.simple} />,
  'ap-wall': (p) => <ApWall simple={p.simple} gradId={p.gradId} />,
  'ap-outdoor': (p) => <ApOutdoor simple={p.simple} gradId={p.gradId} />,
  internet: (p) => <Internet simple={p.simple} />,
  generic: (p) => <Generic simple={p.simple} gradId={p.gradId} />,
};

// data-ports counts for switch kinds in simple variant (item 12)
const SWITCH_PORTS: Record<string, string> = {
  'switch-large': '16',
  'switch-compact': '8',
  'switch-mini': '5',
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
  const dataPorts = simple ? SWITCH_PORTS[kind] : undefined;
  // data-wan="1" on router simple variant so CSS/tests can verify the WAN port is present.
  const dataWan = kind === 'router' && simple ? '1' : undefined;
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
      data-ports={dataPorts}
      data-kind={kind}
      data-wan={dataWan}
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
