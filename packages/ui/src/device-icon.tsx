/**
 * DeviceIcon — form-factor faithful illustrations of network devices and household
 * appliances (washer, dryer, dishwasher, heat pump, TV, dehumidifier, wine cooler).
 * Consumed by the Server page, the Network page, the Energie appliance card and the
 * Víno cooler card.
 *
 * CSS custom properties in tokens.css supply the colours for both themes. The optional
 * `state` prop drives part animations and small status marks inside the icon.
 * Hand-drawn shapes only: no vendor artwork, logos or model names.
 *
 * viewBox is always 0 0 64 64. The `size` prop scales width/height so the icon reads
 * well from 24 px to 96 px. When size ≤ 32 a simplified "silhouette" variant is rendered
 * and data-detail="simple" is set on the svg; otherwise data-detail="full".
 */

import { type CSSProperties, useId } from 'react';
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
  /** Heatsink fins on dark bodies — readable on darkBody in both themes. */
  darkFin: 'var(--hb-dev-dark-fin)',
  /** Heat waves of an actively heating appliance (warm orange, not a status colour). */
  heat: 'var(--hb-dev-heat)',
  /** Running badge of the full printer — the same success green as its status dot. */
  ok: 'var(--hb-ok)',
  /** Error badge fill + its separating ring (card surface). */
  err: 'var(--hb-dev-err)',
  badgeRing: 'var(--hb-dev-badge-ring)',
  /** Wine cooler: warm-white interior LED glow, wooden shelves, red / white wine reflections. */
  glow: 'var(--hb-dev-glow)',
  wood: 'var(--hb-dev-wood)',
  wineRed: 'var(--hb-dev-wine-red)',
  wineWhite: 'var(--hb-dev-wine-white)',
  /** Washer running display: muted cool-blue fill of the existing screen glass. */
  washerDisplay: 'color-mix(in srgb, var(--hb-dev-accent) 62%, var(--hb-dev-led))',
  /** Dryer running display: warm amber fill inside the glossy black bezel. */
  dryerDisplay: 'color-mix(in srgb, var(--hb-dev-heat) 34%, var(--hb-dev-glow))',
  /** Washer running: water in the lower half of the glass. */
  washerWater: 'color-mix(in srgb, var(--hb-dev-accent) 78%, var(--hb-dev-face))',
  /** Dryer running drum: interior lit by warm air. */
  dryerDrum: 'color-mix(in srgb, var(--hb-dev-heat) 24%, var(--hb-dev-glow))',
  /** Dryer idle at ≤32 px: grey glass, so the door is not a black hole. */
  dryerGlass: 'color-mix(in srgb, var(--hb-dev-dark-fin) 62%, var(--hb-dev-dark-port))',
  /** Laundry in the running drums, next to a plain white piece. */
  clothBlue: 'color-mix(in srgb, var(--hb-dev-accent) 72%, var(--hb-dev-face))',
  clothRose: 'color-mix(in srgb, var(--hb-dev-wine-red) 62%, var(--hb-dev-face))',
};

// ─── shared props for each device renderer ───────────────────────────────────
/** `active` = state running/heating: appliance renderers mark their animated parts. */
type DeviceProps = { simple: boolean; gradId: string; active?: boolean };

// ─── individual device drawings ──────────────────────────────────────────────

function MiniPC({ simple, gradId }: DeviceProps): ReactElement {
  // Fanless mini PC seen from the front: LOW WIDE slab ≈ 1.9:1 whose top is a finned
  // heatsink (comb of fins above the front plate, short side fins); front plate with
  // power button, 2× HDMI, 2× USB 3 (blue), 2× RJ45 and a DC jack; two rubber feet.
  const bx = 4,
    by = 17,
    bw = 56,
    bh = 29;
  const sw = simple ? 2.4 : 1.5;
  if (simple) {
    return (
      <>
        {/* feet */}
        <rect x="11" y="45.5" width="8" height="4" rx="1.5" fill={C.darkDetail} />
        <rect x="45" y="45.5" width="8" height="4" rx="1.5" fill={C.darkDetail} />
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
        <rect x={bx} y={by} width={bw} height={bh} rx="3" fill={`url(#${gradId})`} />
        {/* heatsink comb: 6 thick fins — the minipc signature at small sizes */}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x={9 + i * 8.2} y={20} width="4.6" height="6" rx="1" fill={C.darkFin} />
        ))}
        {/* power LED, one blue USB block, one LAN block */}
        <circle cx="14" cy="37" r="3.2" fill={C.led} />
        <rect x="27" y="33" width="10" height="8" rx="1.5" fill={C.accent} />
        <rect x="42" y="33" width="10" height="8" rx="1.5" fill={C.darkPort} />
      </>
    );
  }
  const jack = { fill: C.darkPort, stroke: C.darkFin, strokeWidth: 0.8 };
  return (
    <>
      {/* rubber feet */}
      <rect x="10" y="45.5" width="7" height="3.5" rx="1.2" fill={C.darkDetail} />
      <rect x="47" y="45.5" width="7" height="3.5" rx="1.2" fill={C.darkDetail} />
      {/* body */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="2.5"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth={sw}
      />
      {/* heatsink fins along the top edge */}
      {Array.from({ length: 13 }, (_, i) => (
        <rect
          key={i}
          x={7.5 + i * 3.92}
          y={18.6}
          width="2"
          height="5.4"
          rx="0.6"
          fill={C.darkFin}
        />
      ))}
      {/* front plate */}
      <rect x="7" y="25.5" width="50" height="18.5" rx="1.5" fill={C.darkFace} />
      {/* short side fins */}
      <path
        d="M4.8 29h2.2M4.8 33h2.2M4.8 37h2.2M4.8 41h2.2M57 29h2.2M57 33h2.2M57 37h2.2M57 41h2.2"
        stroke={C.darkFin}
        strokeWidth="1"
      />
      {/* top highlight gradient overlay */}
      <rect x={bx} y={by} width={bw} height={bh} rx="2.5" fill={`url(#${gradId})`} />
      {/* power button — ONE light LED */}
      <circle
        cx="12.2"
        cy="34.7"
        r="2.9"
        fill={C.darkDetail}
        stroke={C.darkStroke}
        strokeWidth="1"
      />
      <circle cx="12.2" cy="34.7" r="1.2" fill={C.led} />
      {/* 2× HDMI (stacked) */}
      <rect x="17.4" y="29" width="6.4" height="3.6" rx="1" {...jack} />
      <rect x="17.4" y="36.8" width="6.4" height="3.6" rx="1" {...jack} />
      {/* 2× USB 3 (blue, stacked) */}
      <rect x="26" y="28.8" width="6" height="4" rx="0.8" fill={C.accent} />
      <rect x="26" y="36.6" width="6" height="4" rx="0.8" fill={C.accent} />
      {/* 2× RJ45 */}
      <rect x="34.4" y="30.2" width="7" height="8.6" rx="1" {...jack} />
      <rect x="42.6" y="30.2" width="7" height="8.6" rx="1" {...jack} />
      {/* DC jack */}
      <circle cx="53.2" cy="34.7" r="2.2" {...jack} />
      <circle cx="53.2" cy="34.7" r="0.7" fill={C.led} />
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
      {/* Both variants use a near-white screen (#f0f4ff) + solid title bar so the VM
          reads as a monitor window on the dark virtBody tile (~10:1 contrast) rather than
          a blue chip. Full adds the taskbar below the screen; simple uses content bars. */}
      {simple ? (
        <>
          <rect x="13" y="16" width="38" height="26" rx="2" fill="#f0f4ff" fillOpacity="1" />
          <rect x="13" y="16" width="38" height="7" rx="2" fill={C.virtEdge} fillOpacity="1" />
          <rect x="17" y="27" width="20" height="3" rx="1" fill={C.virtEdge} fillOpacity="0.7" />
          <rect x="17" y="33" width="14" height="3" rx="1" fill={C.virtEdge} fillOpacity="0.5" />
        </>
      ) : (
        <>
          <rect x="13" y="16" width="38" height="24" rx="2" fill="#f0f4ff" fillOpacity="0.95" />
          <rect x="13" y="16" width="38" height="6" rx="2" fill={C.virtEdge} fillOpacity="0.9" />
          <rect x="13" y="41" width="38" height="5" rx="2" fill={C.virtEdge} fillOpacity="0.6" />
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
        /* simple: two thick bars, pitch 14 (gap 4). Different rhythm from the VM
           title-bar + content lines, and teal instead of the VM blue — the outer
           dashed tile is identical, so the hue is what tells CT from VM at 24 px. */
        <>
          <rect x="13" y="18" width="38" height="10" rx="2" fill="#14b8a6" fillOpacity="0.9" />
          <rect x="13" y="32" width="38" height="10" rx="2" fill="#14b8a6" fillOpacity="0.65" />
        </>
      ) : (
        /* full: three stacked container layers — teal fill matches simple and separates
           CT from the blue VM monitor window at 48 px+ */
        <>
          <rect
            x="14"
            y="18"
            width="36"
            height="8"
            rx="1.5"
            fill="#14b8a6"
            fillOpacity="0.85"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.5"
          />
          <rect
            x="14"
            y="28"
            width="36"
            height="8"
            rx="1.5"
            fill="#14b8a6"
            fillOpacity="0.65"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.4"
          />
          <rect
            x="14"
            y="38"
            width="36"
            height="8"
            rx="1.5"
            fill="#14b8a6"
            fillOpacity="0.45"
            stroke={C.virtEdge}
            strokeWidth="1.5"
            strokeOpacity="0.3"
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
  // LIGHT, ≈ 1.25:1 near-square — larger rounded corners than compact.
  // Simple body is wider so 5 port dots (r=3.8) stay inside the chassis at 24 px.
  // Port count stays 5 — data-ports="5" is set on the svg, not here.
  const bx = simple ? 11 : 14,
    by = 18,
    bw = simple ? 42 : 36,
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
            <circle key={i} cx={19 + i * 7} cy={34} r={simple ? 3.8 : 2.8} fill={C.port} />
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
      {/* accent band: tall enough to read at 24 px; full keeps the thin bar */}
      <rect
        x={bx + 3}
        y={by + 7}
        width={bw - 6}
        height={simple ? 8 : 3}
        rx="1.5"
        fill={C.accent}
        opacity={simple ? 1 : 0.9}
      />
      {simple && (
        /* antenna dot above the body — simple only; pole stays behind the body */
        <circle cx="32" cy={by - 5} r={simple ? 2.5 : 1.5} fill={C.accent} />
      )}
      {!simple && (
        /* short bracket arm — indicates pole/wall mount (full variant only) */
        <rect x={bx + bw} y={by + 8} width="6" height="4" rx="1" fill={C.detail} />
      )}
    </>
  );
}

function Internet({ simple }: { simple: boolean }): ReactElement {
  // Outline-only globe: no white fill. Accent strokes on the equator and meridians
  // so it cannot be confused with the AP ceiling disc. fill="none" on the globe
  // circle is asserted in device-icon.test.tsx.
  // Simple: equator inset so the stroke stays inside the ring (a full-diameter
  // stroke reads as ⊖) plus one centered meridian ellipse. A one-sided arc
  // next to that bar reads as an arrow at 24 px. Full keeps both meridians.
  const r = 24;
  const cx = 32,
    cy = 32;
  // At 24 px a 1.5 stroke is ~0.6 px and disappears; full also keeps ring ≥ arc so
  // the outer globe stays crisp and cleanly encloses meridian joins at 48 px+.
  const ring = simple ? 3 : 2.2;
  const arc = simple ? 3.5 : 2;
  const inset = simple ? arc / 2 + ring / 2 : 0;
  const left = cx - r + inset;
  const right = cx + r - inset;
  return (
    <>
      {/* globe circle — outline only (no fill); fill="none" is asserted in tests.
          Accent stroke: C.edge is 18 % alpha in the dark theme and the ring vanishes. */}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={C.accent} strokeWidth={ring} />
      <line
        x1={left}
        y1={cy}
        x2={right}
        y2={cy}
        stroke={C.accent}
        strokeWidth={arc}
        strokeLinecap="butt"
      />
      {simple ? (
        <ellipse
          cx={cx}
          cy={cy}
          rx="8"
          ry={r - inset}
          fill="none"
          stroke={C.accent}
          strokeWidth={arc}
        />
      ) : (
        <>
          <path
            d={`M${cx} ${cy - r} Q${cx + 14} ${cy - 12} ${cx + 14} ${cy} Q${cx + 14} ${cy + 12} ${cx} ${cy + r}`}
            fill="none"
            stroke={C.accent}
            strokeWidth={arc}
          />
          <path
            d={`M${cx} ${cy - r} Q${cx - 14} ${cy - 12} ${cx - 14} ${cy} Q${cx - 14} ${cy + 12} ${cx} ${cy + r}`}
            fill="none"
            stroke={C.accent}
            strokeWidth={arc}
          />
        </>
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
  const sw = simple ? 2.4 : 2.2;
  return (
    <>
      {/* outline-only body — fill="none" distinguishes from switches; C.detail is an
          opaque neutral hex token (C.edge is 18 % alpha in dark theme and disappears). */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        rx="5"
        fill="none"
        stroke={C.detail}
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

// ─── household appliances ────────────────────────────────────────────────────
// Same language as the network gear: flat front view, body + rim stroke, top-highlight
// gradient, neutral details. Parts that move in the running/heating state carry a
// `hb-dev-*` class (keyframes in components.css, gated by prefers-reduced-motion) and
// a data-anim attribute; they are only marked when `active`.

/** Teardrop centred on (cx, cy); `s` scales it (height ≈ 4.6 × s). */
function dropPath(cx: number, cy: number, s: number): string {
  const r = 1.6 * s;
  return `M${cx} ${cy - r}c${1.1 * s} ${1.5 * s} ${r} ${2.2 * s} ${r} ${3 * s}a${r} ${r} 0 0 1 ${-2 * r} 0c0 ${-0.8 * s} ${0.5 * s} ${-1.5 * s} ${r} ${-3 * s}Z`;
}

/** Shared 60 cm white-goods cabinet (washer, dryer, dishwasher): body, feet, highlight. */
function WhiteGoodsBody({ simple, gradId }: DeviceProps): ReactElement {
  const sw = simple ? 2.4 : 1.5;
  return (
    <>
      <rect x="14" y="57" width="7" height="4" rx="1.2" fill={C.detail} />
      <rect x="43" y="57" width="7" height="4" rx="1.2" fill={C.detail} />
      <rect
        x="10"
        y="4"
        width="44"
        height="54"
        rx="4"
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      <rect x="10" y="4" width="44" height="54" rx="4" fill={`url(#${gradId})`} />
    </>
  );
}

/**
 * Front-load laundry geometry in the 64-unit box. The same numbers are used at 24 px and
 * 96 px so the washer's modest silver porthole and the dryer's larger black rim stay
 * distinguishable. At size ≤ 32 the drawing drops hub dots, extra rings and trim that
 * collapse into antialias noise; 40/96 keep the fuller product morphology.
 */
const WASHER_DOOR = { cx: 32, cy: 36.2, rimR: 12.6, glassR: 9.6 } as const;
const DRYER_DOOR = { cx: 32, cy: 32.4, rimR: 16.4, glassR: 11.2 } as const;
/** Full sizes keep the intake inside the plinth; ≤32 px enlarges it so it stays readable. */
const DRYER_INTAKE = { cx: 46.4, cy: 53.6, r: 2.7 } as const;
const DRYER_INTAKE_SIMPLE = { cx: 45.2, cy: 53.7, r: 4.3 } as const;

/** Folded cloth drawn around 0,0, about 8 units wide. */
const CLOTH =
  'M-4 .6C-4.2-2.4-1.6-3.9 1-3.2 3.7-2.5 4.6-.4 3.8 1.5 3 3.4.8 2.5-1 3.2-2.9 3.9-3.9 2.5-4 .6Z';
const CLOTH_FOLD = 'M-2.4 .9C-1.4-.8.6-1.4 2.4-.9';

/**
 * Visible load inside the door glass while running. Each cloth is carried up along the
 * drum wall and falls back (`hb-dev-cloth`); the `transform` attribute is its resting
 * place in the pile, so the state still reads with reduced motion. The washer adds
 * water that stays down and sways over the cloths.
 */
function LaundryDrumRun({
  cx,
  cy,
  glassR,
  metallicDrum,
  compact,
}: {
  cx: number;
  cy: number;
  glassR: number;
  metallicDrum: boolean;
  compact: boolean;
}): ReactElement {
  const scale = (glassR / 9.4) * (compact ? 1.3 : 1);
  // ≤32 px: one or two bold pieces; more of them blur into specks.
  const cloths = metallicDrum
    ? compact
      ? [
          { fill: C.clothBlue, at: [-0.38, 0.4], delay: 0 },
          { fill: C.face, at: [0.34, 0.3], delay: -1.6 },
        ]
      : [
          { fill: C.clothBlue, at: [-0.36, 0.42], delay: 0 },
          { fill: C.clothRose, at: [0.4, 0.4], delay: -0.8 },
          { fill: C.face, at: [0.02, 0.24], delay: -1.6 },
        ]
    : compact
      ? [{ fill: C.face, at: [0.06, -0.06], delay: 0 }]
      : [
          { fill: C.clothRose, at: [-0.34, 0.08], delay: 0 },
          { fill: C.face, at: [0.3, 0], delay: -1.2 },
        ];
  return (
    <g data-drum-run>
      {metallicDrum && compact && <circle cx={cx} cy={cy} r={glassR - 0.35} fill={C.dryerDrum} />}
      <g transform={`translate(${cx} ${cy})`}>
        {cloths.map(({ fill, at, delay }) => (
          <g
            key={fill}
            data-anim="cloth"
            className="hb-dev-cloth"
            transform={`translate(${at[0]! * glassR} ${at[1]! * glassR})`}
            style={
              {
                '--hb-dev-orbit': `${glassR * 0.5}px`,
                animationDelay: `${delay}s`,
              } as CSSProperties
            }
          >
            <g transform={`scale(${scale})`}>
              <path d={CLOTH} fill={fill} />
              {!compact && (
                <path
                  d={CLOTH_FOLD}
                  fill="none"
                  stroke={C.darkPort}
                  strokeOpacity="0.28"
                  strokeWidth="0.7"
                  strokeLinecap="round"
                />
              )}
            </g>
          </g>
        ))}
      </g>
      {!metallicDrum && (
        <g
          data-anim="water"
          className="hb-dev-water"
          style={{ transformOrigin: `${cx}px ${cy}px` }}
        >
          <path
            d={`M${cx - 2 * glassR} ${cy + 0.12 * glassR}q${glassR / 2} ${-0.34 * glassR} ${glassR} 0t${glassR} 0t${glassR} 0t${glassR} 0v${2 * glassR}h${-4 * glassR}Z`}
            fill={C.washerWater}
            fillOpacity={compact ? 0.74 : 0.86}
          />
          {!compact && (
            <g fill={C.face} fillOpacity="0.85">
              <circle cx={cx - glassR * 0.42} cy={cy + glassR * 0.02} r={glassR * 0.13} />
              <circle cx={cx - glassR * 0.16} cy={cy + glassR * 0.12} r={glassR * 0.09} />
              <circle cx={cx + glassR * 0.44} cy={cy + glassR * 0.12} r={glassR * 0.11} />
            </g>
          )}
        </g>
      )}
    </g>
  );
}

/**
 * Round porthole with independent clip and glass gradient. The drum is always drawn;
 * it moves only while `active`, when the load is shown too. Simple sizes keep one rim
 * and a dark idle glass; full sizes keep lifters and, when idle, the hub.
 */
function LaundryPorthole({
  gradId,
  simple,
  active,
  door,
  rimFill,
  rimStroke,
  rimWidth,
  metallicDrum,
}: {
  gradId: string;
  simple: boolean;
  active: boolean;
  door: { cx: number; cy: number; rimR: number; glassR: number };
  rimFill: string;
  rimStroke: string;
  rimWidth: number;
  metallicDrum: boolean;
}): ReactElement {
  const { cx, cy, rimR } = door;
  // A thinner washer rim at ≤32 px leaves room for the load, the only part that shows a run.
  const glassR = simple && !metallicDrum ? door.glassR + 1.2 : door.glassR;
  const clip = `${gradId}-drum`;
  const glass = `${gradId}-glass`;
  const hubR = glassR * 0.24;
  const lifter = glassR * 0.48;
  // Full washer glass: a short upper-left specular. The longer idle arc plus the drum
  // hub reads as a mechanical centre at 96 px.
  const washerFull = !metallicDrum;
  const glare = washerFull
    ? `M${cx - glassR * 0.38} ${cy - glassR * 0.34}q${glassR * 0.14} ${-glassR * 0.2} ${glassR * 0.34} ${-glassR * 0.16}`
    : `M${cx - glassR * 0.55} ${cy - glassR * 0.12}q${glassR * 0.18} ${-glassR * 0.42} ${glassR * 0.62} ${-glassR * 0.38}`;
  const drumSpin = {
    'data-drum': true,
    'data-anim': active ? 'spin' : undefined,
    className: active ? 'hb-dev-spin' : undefined,
    style: { transformOrigin: `${cx}px ${cy}px` },
  } as const;
  const run = (
    <LaundryDrumRun cx={cx} cy={cy} glassR={glassR} metallicDrum={metallicDrum} compact={simple} />
  );
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <circle cx={cx} cy={cy} r={glassR} />
        </clipPath>
        <radialGradient id={glass} cx="38%" cy="30%" r="74%">
          <stop offset="0%" stopColor={metallicDrum ? C.darkBay : C.darkFace} />
          <stop offset="100%" stopColor={C.darkPort} />
        </radialGradient>
      </defs>
      <circle
        data-door
        cx={cx}
        cy={cy}
        r={rimR}
        fill={rimFill}
        stroke={rimStroke}
        strokeWidth={rimWidth}
      />
      {!simple && (
        /* thin reflective lip between rim and glass — omitted at ≤32 px where it
           becomes a second antialiased ring */
        <circle
          cx={cx}
          cy={cy}
          r={glassR + 0.8}
          fill="none"
          stroke={metallicDrum ? C.led : C.face}
          strokeWidth="0.75"
          strokeOpacity={metallicDrum ? 0.9 : 0.8}
        />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={glassR}
        fill={simple ? (metallicDrum ? C.darkPort : C.darkFace) : `url(#${glass})`}
      />
      <g clipPath={`url(#${clip})`}>
        {simple ? (
          <>
            <g {...drumSpin}>
              <circle
                cx={cx}
                cy={cy}
                r={glassR - 0.4}
                fill={metallicDrum ? C.dryerGlass : C.darkPort}
              />
            </g>
            {active && run}
            {!active && metallicDrum && (
              <path
                d={glare}
                fill="none"
                stroke={C.face}
                strokeOpacity="0.6"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </>
        ) : (
          <>
            <g {...drumSpin}>
              <circle
                cx={cx}
                cy={cy}
                r={glassR - 1.2}
                fill={metallicDrum ? (active ? C.dryerDrum : C.darkFin) : C.darkBody}
                fillOpacity={metallicDrum ? (active ? 1 : 0.62) : 0.4}
              />
              <circle
                cx={cx}
                cy={cy}
                r={glassR - 2.6}
                fill="none"
                stroke={metallicDrum ? C.darkBay : C.darkFin}
                strokeOpacity="0.45"
                strokeWidth="0.8"
              />
              {/* three drum lifters — readable motion, not a speaker grille. With a load they
                  sit on the drum wall, otherwise they stick out between the cloths as scraps. */}
              {[0, 120, 240].map((deg) => (
                <path
                  key={deg}
                  data-lifter
                  d={
                    active
                      ? `M${cx} ${cy - glassR + 1.5}v${glassR * 0.16}`
                      : `M${cx} ${cy - hubR - 0.4}q${lifter * 0.35} ${lifter * 0.15} ${lifter * 0.15} ${lifter}`
                  }
                  fill="none"
                  stroke={metallicDrum ? C.darkBay : C.darkFin}
                  strokeOpacity="0.7"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  transform={`rotate(${deg} ${cx} ${cy})`}
                />
              ))}
              {!active && (
                <>
                  <circle cx={cx} cy={cy} r={hubR} fill={metallicDrum ? C.darkBay : C.darkFin} />
                  <circle cx={cx} cy={cy} r={hubR * 0.38} fill={C.darkPort} />
                </>
              )}
            </g>
            {active && run}
            <path
              d={glare}
              fill="none"
              stroke={C.face}
              strokeOpacity={washerFull ? 0.32 : 0.45}
              strokeWidth={washerFull ? 0.9 : 1.1}
              strokeLinecap="round"
            />
          </>
        )}
      </g>
    </>
  );
}

/**
 * Left detergent drawer, round knob and right-hand display. Idle keeps a dark glass
 * bezel; running fills the screen so the lit block stays coherent at 24 px. Simple
 * sizes drop the knob tick. Does not change panel location.
 */
function LaundryControls({
  simple,
  active,
  paleKnob,
  coolBlueDisplay,
  drawer,
  knob,
  display,
}: {
  simple: boolean;
  active: boolean;
  paleKnob: boolean;
  coolBlueDisplay: boolean;
  drawer: { x: number; y: number; w: number; h: number };
  knob: { cx: number; cy: number; r: number };
  display: { x: number; y: number; w: number; h: number };
}): ReactElement {
  const sw = simple ? 1.6 : 1;
  // Simple sizes fill the existing glass; full sizes keep a thin dark bezel.
  const insetX = simple ? 0.2 : 0.8;
  const insetY = simple ? 0.18 : 0.52;
  return (
    <>
      <rect
        data-drawer
        x={drawer.x}
        y={drawer.y}
        width={drawer.w}
        height={drawer.h}
        rx="1"
        fill={C.face}
        stroke={C.detail}
        strokeWidth={sw}
      />
      {!simple && (
        <path
          d={`M${drawer.x + 2} ${drawer.y + drawer.h * 0.62}h${drawer.w - 4}`}
          stroke={C.detail}
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      {!paleKnob && simple && (
        /* Broad dark control panel behind the dryer display so the right-hand
           cluster stays distinct from the white cabinet at 24/28 px. */
        <rect
          data-control-panel
          x={display.x - 1.1}
          y={display.y - 0.7}
          width={display.w + 2.2}
          height={display.h + 1.5}
          rx="1"
          fill={C.darkFace}
        />
      )}
      <circle
        data-knob
        cx={knob.cx}
        cy={knob.cy}
        r={knob.r}
        fill={paleKnob ? C.face : C.darkPort}
        stroke={paleKnob ? C.port : C.darkStroke}
        strokeWidth={sw}
      />
      {!simple && (
        <path
          d={`M${knob.cx} ${knob.cy - knob.r + 0.7}v1.3`}
          stroke={paleKnob ? C.port : C.face}
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      <rect
        data-display
        data-panel={active ? 'lit' : 'dark'}
        x={display.x}
        y={display.y}
        width={display.w}
        height={display.h}
        rx="0.9"
        fill={C.darkPort}
      />
      {active && (
        <rect
          data-display-lit
          x={display.x + insetX}
          y={display.y + insetY}
          width={display.w - insetX * 2}
          height={display.h - insetY * 2}
          rx="0.55"
          fill={coolBlueDisplay ? C.washerDisplay : C.dryerDisplay}
        />
      )}
    </>
  );
}

/**
 * Round intake on the dryer's lower-right panel. At ≤32 px it is one dark disk so the
 * silhouette survives rasterisation; full sizes keep the louvered rings.
 */
function DryerIntake({ simple }: { simple: boolean }): ReactElement {
  const { cx, cy, r } = simple ? DRYER_INTAKE_SIMPLE : DRYER_INTAKE;
  const d = r * 0.56;
  if (simple) {
    return (
      <g data-intake>
        <circle cx={cx} cy={cy} r={r} fill={C.darkPort} />
      </g>
    );
  }
  return (
    <g data-intake>
      <circle cx={cx} cy={cy} r={r} fill={C.body} stroke={C.port} strokeWidth="0.7" />
      <circle cx={cx} cy={cy} r={r * 0.62} fill="none" stroke={C.port} strokeWidth="0.5" />
      <path
        d={`M${cx} ${cy - r + 0.7}v${2 * r - 1.4}M${cx - r + 0.7} ${cy}h${2 * r - 1.4}M${cx - d} ${cy - d}l${2 * d} ${2 * d}M${cx + d} ${cy - d}l${-2 * d} ${2 * d}`}
        stroke={C.detail}
        strokeWidth="0.5"
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy} r={r * 0.2} fill={C.port} />
    </g>
  );
}

/**
 * Front-loading washer: modest silver porthole, pale centre knob, left drawer, short
 * right display and a restrained plinth. Running fills the display cool-blue, shows a
 * laundry in swaying water and turns the drum back and forth.
 */
function Washer({ simple, gradId, active = false }: DeviceProps): ReactElement {
  return (
    <>
      <WhiteGoodsBody simple={simple} gradId={gradId} />
      <path
        d="M11.2 15.6h41.6"
        stroke={C.detail}
        strokeWidth={simple ? 1.5 : 0.9}
        strokeOpacity="0.7"
      />
      <LaundryControls
        simple={simple}
        active={active}
        paleKnob
        coolBlueDisplay
        drawer={{ x: 12.4, y: 6.4, w: 12.6, h: simple ? 7.2 : 6.9 }}
        knob={{ cx: 32, cy: 10, r: simple ? 3.5 : 3.25 }}
        display={{ x: 40.6, y: 8.1, w: 10.2, h: simple ? 4.2 : 3.8 }}
      />
      <LaundryPorthole
        gradId={gradId}
        simple={simple}
        active={active}
        door={WASHER_DOOR}
        rimFill={C.face}
        rimStroke={C.port}
        rimWidth={simple ? 1.7 : 1.35}
        metallicDrum={false}
      />
      {!simple && (
        <path
          d={`M${WASHER_DOOR.cx + WASHER_DOOR.rimR - 0.4} ${WASHER_DOOR.cy - 2.4}q2.1 2.4 0 4.8`}
          fill="none"
          stroke={C.port}
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      )}
      <path
        d="M11.2 52.6h41.6"
        stroke={C.detail}
        strokeWidth={simple ? 1.4 : 0.9}
        strokeOpacity="0.65"
      />
      {!simple && (
        <rect
          x="42.4"
          y="53.5"
          width="8.2"
          height="2.7"
          rx="0.6"
          fill={C.face}
          stroke={C.detail}
          strokeWidth="0.8"
        />
      )}
    </>
  );
}

/**
 * Heat-pump dryer: larger black-rim door, black knob, long glossy display, left drawer
 * and a round intake at the lower right. Running fills the display amber, shows a
 * warmly lit drum with tumbling laundry.
 */
function Dryer({ simple, gradId, active = false }: DeviceProps): ReactElement {
  return (
    <>
      <WhiteGoodsBody simple={simple} gradId={gradId} />
      <path
        d="M11.2 15.2h41.6"
        stroke={C.detail}
        strokeWidth={simple ? 1.5 : 0.9}
        strokeOpacity="0.7"
      />
      <LaundryControls
        simple={simple}
        active={active}
        paleKnob={false}
        coolBlueDisplay={false}
        drawer={{ x: 12.3, y: 6.2, w: 11.1, h: simple ? 6.8 : 6.5 }}
        knob={{ cx: 27.7, cy: 9.9, r: simple ? 3.55 : 3.3 }}
        display={{ x: 34.5, y: 7.0, w: 16.6, h: simple ? 5.6 : 5.3 }}
      />
      <rect
        data-plinth
        x="11.4"
        y="50.4"
        width="41.2"
        height="6.4"
        rx="1.2"
        fill={C.face}
        fillOpacity="0.55"
      />
      <LaundryPorthole
        gradId={gradId}
        simple={simple}
        active={active}
        door={DRYER_DOOR}
        rimFill={C.darkPort}
        rimStroke={C.darkStroke}
        rimWidth={simple ? 1.8 : 1.55}
        metallicDrum
      />
      {!simple && (
        <path
          d={`M${DRYER_DOOR.cx + DRYER_DOOR.rimR - 0.2} ${DRYER_DOOR.cy - 2.2}q1.8 2.2 0 4.4`}
          fill="none"
          stroke={C.darkFin}
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      )}
      <DryerIntake simple={simple} />
    </>
  );
}

function Dishwasher({ simple, gradId, active = false }: DeviceProps): ReactElement {
  // Freestanding dishwasher: control band on top, a BAR HANDLE under it and a plain door —
  // no porthole. The door carries a small rack-with-plates motif so it cannot be read as
  // a generic box; running = droplets falling onto the plates.
  const plate = (cx: number, cyy: number, rx: number, ry: number, sw: number): ReactElement => (
    <ellipse
      key={cx}
      cx={cx}
      cy={cyy}
      rx={rx}
      ry={ry}
      transform={`rotate(-14 ${cx} ${cyy})`}
      fill={C.face}
      stroke={simple ? C.port : C.detail}
      strokeWidth={sw}
    />
  );
  const drops = (pts: Array<[number, number]>, s: number): ReactElement | null =>
    active ? (
      <g fill={C.accent}>
        {pts.map(([x, y], i) => (
          <path
            key={x}
            data-anim="drip"
            className="hb-dev-drip"
            style={{ animationDelay: `${i * -0.6}s` }}
            d={dropPath(x, y, s)}
          />
        ))}
      </g>
    ) : null;
  if (simple) {
    return (
      <>
        <WhiteGoodsBody simple gradId={gradId} />
        <path d="M11.5 14h41" stroke={C.detail} strokeWidth="1.6" />
        <rect x="26" y="7" width="12" height="4.4" rx="1" fill={C.port} />
        <rect x="17" y="17.6" width="30" height="4.2" rx="2.1" fill={C.detail} />
        {[23, 32, 41].map((x) => plate(x, 39.5, 3, 7.2, 2.2))}
        <path d="M17.5 49.5h29" stroke={C.port} strokeWidth="2.4" strokeLinecap="round" />
        {drops(
          [
            [27.5, 28.5],
            [36.5, 28.5],
          ],
          1.5,
        )}
      </>
    );
  }
  return (
    <>
      <WhiteGoodsBody simple={false} gradId={gradId} />
      {/* control band */}
      <path d="M11 14.5h42" stroke={C.detail} strokeWidth="1" strokeOpacity="0.6" />
      <circle cx="15.8" cy="9.6" r="1.7" fill="none" stroke={C.detail} strokeWidth="1" />
      <rect x="27" y="7.2" width="10" height="4.8" rx="1" fill={C.darkPort} />
      {[42, 45.5, 49].map((x) => (
        <circle key={x} cx={x} cy="9.6" r="1" fill={C.detail} />
      ))}
      {/* bar handle */}
      <rect x="17" y="17.4" width="30" height="3.2" rx="1.6" fill={C.detail} />
      {/* rack with three plates */}
      {[25, 32, 39].map((x) => plate(x, 38, 2.4, 6.4, 1.3))}
      <path
        d="M19.5 46h25M21 46v-3M43 46v-3"
        fill="none"
        stroke={C.detail}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* kick plate */}
      <path d="M11 52.5h42" stroke={C.detail} strokeWidth="1" strokeOpacity="0.6" />
      {drops(
        [
          [25, 27],
          [32, 26],
          [39, 27],
        ],
        1,
      )}
    </>
  );
}

function HeatPump({ simple, gradId, active = false }: DeviceProps): ReactElement {
  // Ground-source heat pump, INDOOR unit: tall cabinet on a plinth, pipe stubs on top,
  // dark controller panel with a lit display. No outdoor fan. Three heat waves on the
  // lower front: muted when idle, warm + gently rising while heating.
  const sw = simple ? 2.4 : 1.5;
  const waves = (xs: number[], y0: number, amp: number, step: number, w: number): ReactElement => (
    <g fill="none" stroke={active ? C.heat : C.detail} strokeWidth={w} strokeLinecap="round">
      {xs.map((x, i) => (
        <path
          key={x}
          data-wave
          data-anim={active ? 'wave' : undefined}
          className={active ? 'hb-dev-wave' : undefined}
          style={active ? { animationDelay: `${i * -0.5}s` } : undefined}
          d={`M${x} ${y0}q${-amp} ${-step / 2} 0 ${-step}t0 ${-step}`}
        />
      ))}
    </g>
  );
  return (
    <>
      {/* pipe stubs (two pairs: ground loop + heating) */}
      {(simple ? [20.5, 37.5] : [19, 24.5, 36, 41.5]).map((x) => (
        <rect key={x} x={x} y="2" width={simple ? 6 : 3.5} height="7" rx="1" fill={C.detail} />
      ))}
      {/* plinth */}
      <rect x="16.5" y="56" width="31" height="5" rx="1.2" fill={C.detail} />
      <rect
        x="14"
        y="7"
        width="36"
        height="51"
        rx="3"
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      <rect x="14" y="7" width="36" height="51" rx="3" fill={`url(#${gradId})`} />
      {simple ? (
        <>
          <rect x="19" y="12" width="26" height="11.5" rx="2" fill={C.darkFace} />
          <rect x="22" y="14.6" width="11" height="6.3" rx="1" fill={C.accent} />
          {waves([23.5, 32, 40.5], 52.5, 3, 7.5, 2.4)}
        </>
      ) : (
        <>
          {/* controller panel: display + four keys */}
          <rect x="18.5" y="11.5" width="27" height="13" rx="2" fill={C.darkFace} />
          <rect x="21" y="14" width="13" height="8" rx="1" fill={C.accent} fillOpacity="0.85" />
          {[16, 20].map((y) =>
            [38.5, 42.5].map((x) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill={C.led} />
            )),
          )}
          {/* seam between service doors */}
          <path d="M15 28.5h34" stroke={C.detail} strokeWidth="1" strokeOpacity="0.5" />
          {waves([25, 32, 39], 51.5, 2.6, 7, 1.6)}
        </>
      )}
    </>
  );
}

function TV({ simple, gradId, active = false }: DeviceProps): ReactElement {
  // Large flat panel on a pedestal: thick dark bezel, neck and a wide foot.
  // Running = screen lit (static accent tint); there is no animation for the TV.
  const sw = simple ? 2.4 : 1.5;
  return (
    <>
      {/* neck + foot */}
      <rect x={simple ? 27.5 : 28.5} y="44" width={simple ? 9 : 7} height="8" fill={C.darkDetail} />
      <rect
        x={simple ? 15 : 17}
        y={simple ? 50.5 : 51}
        width={simple ? 34 : 30}
        height={simple ? 5 : 3.6}
        rx={simple ? 2.5 : 1.8}
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth="1"
      />
      {/* bezel */}
      <rect
        x="3"
        y="9"
        width="58"
        height="36.5"
        rx="2.5"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth={sw}
      />
      {/* screen */}
      <rect
        data-screen
        x={simple ? 7 : 6}
        y={simple ? 13 : 12}
        width={simple ? 50 : 52}
        height={simple ? 28.5 : 29}
        rx="1"
        fill={C.darkPort}
      />
      {active && (
        <rect
          data-screen-on
          x={simple ? 7 : 6}
          y={simple ? 13 : 12}
          width={simple ? 50 : 52}
          height={simple ? 28.5 : 29}
          rx="1"
          fill={C.accent}
          fillOpacity="0.6"
        />
      )}
      {/* glare */}
      <path
        d={simple ? 'M7 13h22L15 41.5H7Z' : 'M6 12h24L14 41H6Z'}
        fill="white"
        fillOpacity={active ? 0.16 : 0.07}
      />
      <rect x="3" y="9" width="58" height="36.5" rx="2.5" fill={`url(#${gradId})`} />
      {!simple && <circle cx="32" cy="43.3" r="0.9" fill={C.led} />}
    </>
  );
}

function Dehumidifier({ simple, gradId, active = false }: DeviceProps): ReactElement {
  // Generic portable dehumidifier (model unknown): upright rounded body on casters,
  // louvres on top, a water-drop emblem and a pull-out tank with a level window.
  // Running = condensate dripping from the emblem into the tank.
  const sw = simple ? 2.4 : 1.5;
  const drips = (x: number, y: number, s: number): ReactElement | null =>
    active ? (
      <g fill={C.accent}>
        {[0, 1].map((i) => (
          <path
            key={i}
            data-anim="drip"
            className="hb-dev-drip"
            style={{ animationDelay: `${i * -0.9}s` }}
            d={dropPath(x, y, s)}
          />
        ))}
      </g>
    ) : null;
  return (
    <>
      {/* casters */}
      <circle cx="22" cy="58.5" r="2.4" fill={C.port} />
      <circle cx="42" cy="58.5" r="2.4" fill={C.port} />
      <rect
        x="15"
        y="4"
        width="34"
        height="53"
        rx="7"
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      <rect x="15" y="4" width="34" height="53" rx="7" fill={`url(#${gradId})`} />
      {simple ? (
        <>
          <path
            d="M22 10.5h20M22 15.5h20"
            stroke={C.detail}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path d={dropPath(32, 27.5, 2.5)} fill={C.accent} />
          <rect
            x="20"
            y="42.5"
            width="24"
            height="10"
            rx="3"
            fill={C.face}
            stroke={C.detail}
            strokeWidth="2"
          />
          {drips(32, 39.5, 1.1)}
        </>
      ) : (
        <>
          {/* louvres */}
          <path
            d="M21.5 10h21M21.5 13.5h21M21.5 17h21"
            stroke={C.detail}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* humidity emblem */}
          <circle cx="32" cy="27.5" r="6" fill={C.face} stroke={C.detail} strokeWidth="1" />
          <path d={dropPath(32, 27.2, 1.3)} fill={C.accent} />
          {/* tank: grip + level window */}
          <rect
            x="18.5"
            y="38.5"
            width="27"
            height="15"
            rx="3"
            fill={C.face}
            stroke={C.detail}
            strokeWidth="1"
          />
          <rect x="24" y="41" width="10" height="2" rx="1" fill={C.detail} fillOpacity="0.7" />
          <rect x="38.5" y="43.5" width="3.6" height="8" rx="1.2" fill={C.darkFace} />
          <rect x="38.5" y="47.5" width="3.6" height="4" rx="1.2" fill={C.accent} />
          {drips(32, 35.6, 0.8)}
        </>
      )}
    </>
  );
}

/** Bottle rows of the wine cooler: [row centre y, zone] per shelf, both details. */
const WINE_ROWS: Record<'full' | 'simple', ReadonlyArray<readonly [number, 'top' | 'bottom']>> = {
  // As in the real appliance: the smaller upper zone (zone 1, ~28 bottles) under the display,
  // the larger lower zone (zone 2, ~49 bottles) below the divider.
  full: [
    [14.8, 'top'],
    [20.8, 'top'],
    [32, 'bottom'],
    [38, 'bottom'],
    [44, 'bottom'],
    [50, 'bottom'],
  ],
  simple: [
    [14.5, 'top'],
    [32, 'bottom'],
    [45.5, 'bottom'],
  ],
};

function WineCooler({ simple, gradId, active = false }: DeviceProps): ReactElement {
  // Freestanding two-zone wine cooler: tall black body, full glass door with a black frame
  // (hinges right, integrated handle left), a small display on the glass at the top, wooden
  // shelves with bottles lying neck-forward (seen as round necks), a divider between the
  // smaller upper and the larger lower zone. Running = interior LED light on: warm glow
  // behind the glass, red-wine reflections up (zone 1), white down (zone 2), a soft halo round the
  // door. Off = dark glass, bottles as silhouettes. The light layer is always drawn and only
  // faded (inline opacity + CSS transition in components.css, off under reduced motion), so
  // switching the light reads as a smooth change, not a swap.
  const sw = simple ? 2.4 : 1.5;
  const glowId = `${gradId}glow`;
  const body = simple ? { x: 14, w: 36 } : { x: 16, w: 32 };
  const glass = simple ? { x: 18.5, y: 6, w: 27, h: 51 } : { x: 20, y: 6.5, w: 25, h: 49.5 };
  const rows = WINE_ROWS[simple ? 'simple' : 'full'];
  const xs = simple ? [24.5, 32, 39.5] : [23.2, 29.4, 35.6, 41.8];
  const r = simple ? 3.2 : 2.3;
  const shelf = simple ? 1.6 : 0.9;
  const divider = simple ? { y: 20.6, h: 3 } : { y: 24.8, h: 2 };
  return (
    <>
      <defs>
        <linearGradient id={glowId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={C.glow} stopOpacity="0.6" />
          <stop offset="55%" stopColor={C.glow} stopOpacity="0.3" />
          <stop offset="100%" stopColor={C.glow} stopOpacity="0.16" />
        </linearGradient>
      </defs>
      {/* levelling feet */}
      <rect x={body.x + 3} y="58.5" width="6" height="3" rx="1" fill={C.darkDetail} />
      <rect x={body.x + body.w - 9} y="58.5" width="6" height="3" rx="1" fill={C.darkDetail} />
      {/* black cabinet with a light rim so it reads on a dark card */}
      <rect
        x={body.x}
        y="2.5"
        width={body.w}
        height="57"
        rx="3"
        fill={C.darkBody}
        stroke={C.darkStroke}
        strokeWidth={sw}
      />
      <rect x={body.x} y="2.5" width={body.w} height="57" rx="3" fill={`url(#${gradId})`} />
      {/* door glass (black frame = the body around it) */}
      <rect
        data-glass
        x={glass.x}
        y={glass.y}
        width={glass.w}
        height={glass.h}
        rx="1.5"
        fill={C.darkPort}
      />
      {/* wooden shelves under each bottle row */}
      {rows.map(([cy]) => (
        <rect
          key={`s${cy}`}
          x={glass.x + 0.8}
          y={cy + r + 0.3}
          width={glass.w - 1.6}
          height={shelf}
          rx={shelf / 2}
          fill={C.wood}
        />
      ))}
      {/* zone divider */}
      <rect
        data-divider
        x={glass.x}
        y={divider.y}
        width={glass.w}
        height={divider.h}
        fill={C.darkDetail}
      />
      {/* bottles lying neck-forward: silhouettes (light off) */}
      {rows.flatMap(([cy]) =>
        xs.map((cx) => <circle key={`b${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={C.darkDetail} />),
      )}
      {/* light layer: glow, coloured reflections on the bottles, halo round the door */}
      <g
        data-light={active ? 'on' : 'off'}
        className="hb-dev-light"
        style={{ opacity: active ? 1 : 0 }}
      >
        <rect
          x={glass.x - 1}
          y={glass.y - 1}
          width={glass.w + 2}
          height={glass.h + 2}
          rx="2.5"
          fill="none"
          stroke={C.glow}
          strokeWidth={simple ? 1.6 : 1.2}
          strokeOpacity="0.55"
        />
        <rect
          x={glass.x}
          y={glass.y}
          width={glass.w}
          height={glass.h}
          rx="1.5"
          fill={`url(#${glowId})`}
        />
        {rows.flatMap(([cy, zone]) =>
          xs.map((cx) => (
            <circle
              key={`l${cx}-${cy}`}
              data-bottle={zone}
              cx={cx}
              cy={cy}
              r={r}
              fill={zone === 'top' ? C.wineRed : C.wineWhite}
            />
          )),
        )}
        {!simple &&
          rows.flatMap(([cy]) =>
            xs.map((cx) => (
              <circle
                key={`g${cx}-${cy}`}
                cx={cx - 0.8}
                cy={cy - 0.8}
                r="0.55"
                fill="white"
                fillOpacity="0.85"
              />
            )),
          )}
      </g>
      {/* neck openings: what makes the circles read as bottles lying neck-forward */}
      {!simple &&
        rows.flatMap(([cy]) =>
          xs.map((cx) => <circle key={`n${cx}-${cy}`} cx={cx} cy={cy} r="0.9" fill={C.darkPort} />),
        )}
      {/* glass glare */}
      <path
        d={
          simple
            ? `M${glass.x} ${glass.y}h9L${glass.x} ${glass.y + 22}Z`
            : `M${glass.x} ${glass.y}h10L${glass.x} ${glass.y + 24}Z`
        }
        fill="white"
        fillOpacity="0.07"
      />
      {/* integrated handle on the left (hinges right) */}
      <rect
        x={simple ? 15.3 : 17.3}
        y="16"
        width={simple ? 2.2 : 1.5}
        height="30"
        rx="0.8"
        fill={C.darkFin}
      />
      {!simple && (
        <>
          {/* touch display with the two zone temperatures, on the glass at the top */}
          <rect x="26.5" y="8" width="12" height="3.2" rx="0.8" fill={C.darkFace} />
          <rect x="28" y="9.1" width="3.6" height="1" rx="0.4" fill={C.led} />
          <rect x="33.4" y="9.1" width="3.6" height="1" rx="0.4" fill={C.led} />
          {/* hinges */}
          <rect x="45.6" y="7" width="1.4" height="3" rx="0.5" fill={C.darkFin} />
          <rect x="45.6" y="52" width="1.4" height="3" rx="0.5" fill={C.darkFin} />
        </>
      )}
    </>
  );
}

/** Compact printer's running/error dot radius: stays at least 4 px wide on a 24 px icon. */
const PRINTER_STATUS_DOT_R = 5.5;

/** Full printer's running badge radius: about 8 px wide on a 40 px icon, in the error badge's corner. */
const PRINTER_RUNNING_BADGE_R = 6.5;

/** Mark an error with a corner badge or the compact printer's status dot. */
function ErrorBadge({
  simple,
  printerDot,
}: {
  simple: boolean;
  printerDot: boolean;
}): ReactElement {
  if (printerDot) {
    return (
      <g data-badge="error">
        <circle cx="48" cy="22" r={PRINTER_STATUS_DOT_R} fill={C.err} />
      </g>
    );
  }
  const r = simple ? 9 : 7.5;
  const cx = 64 - r - 1.5,
    cy = r + 1.5;
  return (
    <g data-badge="error">
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={C.err}
        stroke={C.badgeRing}
        strokeWidth={simple ? 2.4 : 1.8}
      />
      <path
        d={`M${cx} ${cy - r * 0.5}v${r * 0.55}`}
        stroke="white"
        strokeWidth={r * 0.26}
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy + r * 0.48} r={r * 0.15} fill="white" />
    </g>
  );
}

/**
 * Draw the compact printer silhouette or the full scanner, output tray and drawer.
 * While running, the full variant adds a green corner badge; the error badge stays in ErrorBadge.
 */
function Printer({ simple, active }: DeviceProps): ReactElement {
  const paperClass = active ? 'hb-dev-paper' : undefined;
  const paperAnimation = active ? 'paper' : undefined;
  if (simple) {
    return (
      <g strokeLinejoin="round">
        <path d="M7 25l12-12h34l4 9v32H7Z" fill={C.body} stroke={C.edge} strokeWidth="2" />
        <path d="M13 31h38v10H13Z" fill={C.darkBody} />
        <path
          className={paperClass}
          data-anim={paperAnimation}
          d="M20 35h24l3 11H17Z"
          fill={C.face}
        />
        <circle
          className="hb-dev-printer-dot"
          cx="48"
          cy={active ? 22 : 24}
          r={active ? PRINTER_STATUS_DOT_R : 3}
          fill={C.detail}
        />
      </g>
    );
  }
  const sw = 1.25;
  return (
    <g strokeLinejoin="round">
      <path d="M47 25l12-8v32l-12 9Z" fill={C.face} stroke={C.edge} strokeWidth={sw} />
      <rect
        x="5"
        y="23"
        width="44"
        height="35"
        rx="3"
        fill={C.body}
        stroke={C.edge}
        strokeWidth={sw}
      />
      <path d="M5 24v-6L17 9h40l2 8-12 9H8Z" fill={C.body} stroke={C.edge} strokeWidth={sw} />
      <path d="M6 18h40l11-8M46 18v7" fill="none" stroke={C.edge} strokeWidth={sw} />
      <path d="M16 15l7-9h24l7 6-7 3Z" fill={C.face} stroke={C.edge} strokeWidth={sw} />
      <rect x="10" y="29" width="33" height="15" rx="2" fill={C.darkBody} />
      <path d="M13 44l4-5h22l4 5Z" fill={C.detail} />
      <g className={paperClass} data-anim={paperAnimation}>
        <path d="M19 36h17l3 9H16Z" fill={C.body} stroke={C.edge} strokeWidth="1" />
        <path d="M21 39h12M20 42h15" stroke={C.detail} strokeLinecap="round" />
      </g>
      <path d="M10 19h15l4 9H12Z" fill={C.darkFace} stroke={C.edge} strokeWidth={sw} />
      <path d="M14 21h9l2 4H15Z" fill={C.accent} />
      <rect x="10" y="48" width="33" height="6" rx="1.5" fill={C.face} stroke={C.edge} />
      <path d="M22 50h10" stroke={C.port} strokeWidth={sw} strokeLinecap="round" />
      <circle className="hb-dev-printer-dot" cx="39" cy="26.5" r="1.5" fill={C.detail} />
      {active && (
        <g data-badge="running">
          <circle
            cx="56"
            cy="8"
            r={PRINTER_RUNNING_BADGE_R}
            fill={C.ok}
            stroke={C.badgeRing}
            strokeWidth="1.8"
          />
        </g>
      )}
      <g strokeWidth="1.6" transform="translate(52 31) skewY(-33)">
        <path d="M0 0h4" stroke="var(--hb-dev-cyan)" />
        <path d="M0 3h4" stroke="var(--hb-dev-magenta)" />
        <path d="M0 6h4" stroke="var(--hb-dev-yellow)" />
        <path d="M0 9h4" stroke={C.darkBody} />
      </g>
    </g>
  );
}

/**
 * Built-in coffee maker with a 595:455 front, lit display and a recessed cup tray.
 * The stream and steam are an illustration of the generic running state.
 */
function CoffeeMaker({
  simple,
  off,
  active,
  gradId,
}: {
  simple: boolean;
  off: boolean;
  active: boolean;
  gradId: string;
}) {
  const steel = `${gradId}-coffee-steel`;
  return (
    <g>
      <defs>
        <linearGradient id={steel} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#e2e8ed" />
          <stop offset="38%" stopColor="#aab5bf" />
          <stop offset="100%" stopColor="#697784" />
        </linearGradient>
      </defs>
      <rect
        x="4"
        y="10.6"
        width="56"
        height="42.8"
        rx="3"
        fill={`url(#${steel})`}
        stroke="#596673"
        strokeWidth="1.25"
      />
      <path d="M7 11h50a2 2 0 0 1 2 2v10H5V13a2 2 0 0 1 2-2Z" fill="#19232c" />
      <rect
        data-coffee-display={off ? 'dark' : 'lit'}
        x="23"
        y="14"
        width="16"
        height="6.5"
        rx="1"
        fill={off ? '#26313b' : '#70c8d7'}
      />
      {!simple && !off && <path d="M25 16h6v2h-6Z M33 16h4v2h-4Z" fill="#f3d09d" />}
      <circle cx="47" cy="17.25" r="3.5" fill="#82929e" stroke="#c6d0d6" strokeWidth=".8" />
      <rect x="17" y="24.5" width="30" height="25" rx="2.4" fill="#26313b" stroke="#81909c" />
      {!simple && <path d="M21 27v18m22-18v18" stroke="#46545e" strokeWidth=".75" />}
      <path d="M29 25h6v5h-6z" fill="#6e7c86" />
      <path d="M27 29h10v4H27z" fill="#cad3d9" />
      <path d="M31 33h2v1.5h-2z" fill="#83919b" />
      {active && (
        <g>
          <path
            data-coffee-stream=""
            d="M32 34.5v8"
            stroke="#d08a50"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {!simple && (
            <path
              data-anim="coffee-flow"
              className="hb-dev-coffee-flow"
              d="M32 34.5v7.5"
              stroke="#f6d3ab"
              strokeWidth="1.1"
              strokeDasharray="1.6 2.4"
            />
          )}
          {(simple
            ? ['M36 40q3-2 1.5-3.5t.5-3.5']
            : ['M34.8 41.4q1.5-1.4.4-2.8t.4-2.8', 'M29.2 41.4q-1.5-1.4-.4-2.8t-.4-2.8']
          ).map((d, i) => (
            <path
              key={d}
              data-anim="coffee-steam"
              className="hb-dev-coffee-steam"
              style={i ? { animationDelay: `${i * -0.8}s` } : undefined}
              d={d}
              fill="none"
              stroke="#edf4f6"
              strokeWidth="1"
              strokeLinecap="round"
            />
          ))}
        </g>
      )}
      <path d="M26.5 41.5h10l-1 5a2 2 0 0 1-2 1.5h-4a2 2 0 0 1-2-1.5Z" fill="#edf2f4" />
      {!simple && <path d="M36.5 42H38a1.8 1.8 0 0 1 0 3.6h-2" fill="none" stroke="#edf2f4" />}
      <path d="M18 48h28v2.5H18z" fill="#b5c1ca" />
      {!simple && <path d="M21.5 49.25h21" stroke="#53616c" strokeDasharray="2 1" />}
    </g>
  );
}

// ─── renderer map ────────────────────────────────────────────────────────────

type KindRenderer = (props: {
  bays?: 1 | 2 | 4;
  simple: boolean;
  gradId: string;
  active: boolean;
  off: boolean;
}) => ReactElement;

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
  dishwasher: (p) => <Dishwasher {...p} />,
  washer: (p) => <Washer {...p} />,
  dryer: (p) => <Dryer {...p} />,
  'heat-pump': (p) => <HeatPump {...p} />,
  tv: (p) => <TV {...p} />,
  dehumidifier: (p) => <Dehumidifier {...p} />,
  'wine-cooler': (p) => <WineCooler {...p} />,
  'coffee-maker': (p) => <CoffeeMaker {...p} />,
  printer: (p) => <Printer {...p} />,
};

/** What a device is doing; drives the gentle state animation and the error badge. */
export type DeviceIconState = 'off' | 'idle' | 'running' | 'heating' | 'error';

/** Kinds whose running/heating state is animated (CSS, off under prefers-reduced-motion). */
const ANIMATED_KINDS: ReadonlySet<string> = new Set([
  'washer',
  'dryer',
  'dishwasher',
  'heat-pump',
  'dehumidifier',
  'printer',
  'coffee-maker',
]);

// data-ports counts for switch kinds in simple variant (item 12)
const SWITCH_PORTS: Record<string, string> = {
  'switch-large': '16',
  'switch-compact': '8',
  'switch-mini': '5',
};

// ─── public component ────────────────────────────────────────────────────────

/**
 * DeviceIcon renders a flat, form-factor–faithful illustration of a network device or a
 * household appliance. Scales cleanly from 24 to 96 px. Colours via CSS custom properties
 * (tokens.css); state animations via classes styled in components.css.
 *
 * It only draws: it reads no entities and decides no state — the caller maps its data to
 * `kind` (deviceKind / applianceKind) and `state`.
 *
 * @param kind    - Which device shape to draw (see DeviceKind union).
 * @param size    - Rendered pixel size (default 40).
 * @param bays    - NAS hot-swap bay count: 1 | 2 | 4 (default 2, ignored for non-NAS).
 * @param state   - 'running' | 'heating' animate the appliance kinds (drum, droplets, heat
 *                  waves; the TV screen and the wine cooler interior light up).
 *                  The coffee maker darkens its display in 'off' and shows steam while active.
 *                  The printer feeds paper while running. 'error' adds a red badge
 *                  or turns the compact printer's dot red. 'idle' / omitted is static.
 *                  Network kinds ignore running/heating.
 * @param title   - Accessible label; when set renders role="img" + <title>.
 * @param className - Extra CSS class names forwarded to the <svg>.
 */
export function DeviceIcon({
  kind,
  size = 40,
  bays = 2,
  state,
  title,
  className = '',
}: {
  kind: import('./device-kind.js').DeviceKind;
  size?: number;
  bays?: 1 | 2 | 4;
  state?: DeviceIconState;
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
  const laundry = kind === 'washer' || kind === 'dryer';
  const active = state === 'running' || (!laundry && state === 'heating');
  const printerRunning = kind === 'printer' && state === 'running';
  return (
    <svg
      className={`hb-device-icon${printerRunning ? ' hb-dev-printer-running' : ''}${className ? ` ${className}` : ''}`}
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
      data-state={state}
      data-animated={active && ANIMATED_KINDS.has(kind) ? 'true' : undefined}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={laundry ? C.face : 'white'} stopOpacity="0.12" />
          <stop offset="100%" stopColor={laundry ? C.face : 'white'} stopOpacity="0" />
        </linearGradient>
      </defs>
      {title && <title>{title}</title>}
      {render({ bays, simple, gradId, active, off: state === 'off' })}
      {state === 'error' && (
        <ErrorBadge simple={simple} printerDot={kind === 'printer' && simple} />
      )}
    </svg>
  );
}
