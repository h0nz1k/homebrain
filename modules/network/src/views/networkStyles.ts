export const networkStyles = `
.net {
  color: var(--hb-t1);
  max-width: 1440px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--hb-sp-4, 16px);
}
.net * { box-sizing: border-box; }
.net h1, .net h2, .net h3, .net h4, .net p { margin: 0; }
.net :where(button) { color: inherit; }
.net :where(p, h2, h4, small, li, .hb-status-row-copy) { text-wrap: pretty; }
.net-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.net-head h1 { font-size: var(--hb-type-headline, 28px); letter-spacing: var(--hb-tracking-title, -0.01em); }
.net-updated { color: var(--hb-t2); font-size: 13px; margin-left: auto; }
.net-source { font-size: 13px; font-weight: 600; color: var(--hb-t2); padding: 3px 10px; border-radius: 99px; background: var(--hb-fill); white-space: nowrap; }
.net-source[data-tone='ok'] { color: var(--hb-ok); background: color-mix(in srgb, var(--hb-ok) 12%, transparent); }
.net-source[data-tone='warn'] { color: var(--hb-warn); background: color-mix(in srgb, var(--hb-warn) 14%, transparent); }
.net-source-note { margin: -4px 0 12px; }
.net-signal { display: inline-flex; align-items: flex-end; gap: 2px; height: 14px; flex-shrink: 0; }
.net-signal i { width: 4px; border-radius: 1px; background: var(--hb-fill-strong); }
.net-signal i:nth-child(1) { height: 25%; } .net-signal i:nth-child(2) { height: 50%; }
.net-signal i:nth-child(3) { height: 75%; } .net-signal i:nth-child(4) { height: 100%; }
.net-signal i[data-on] { background: var(--hb-ac); }
.net-signal[data-bars='1'] i[data-on] { background: var(--hb-warn); }
.net-hero-copy .hb-button { margin-top: 2px; }
.net-tabs { flex: 0 1 auto; }
.net-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 20px 28px;
  align-items: center;
  padding: 24px 28px;
}
.net-hero-copy { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; }
.net-hero h2 { font-size: var(--hb-type-display, 30px); line-height: 1.15; letter-spacing: var(--hb-tracking-display, -0.02em); }
.net-hero-headline-with-icon { display: flex; align-items: center; gap: 10px; }
.net-hero-dev-icon { flex: none; }
.net-hero p { color: var(--hb-t2); line-height: var(--hb-leading-body, 1.45); }
.net-summary-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 16px; align-items: stretch; }
.net-summary-grid .net-hero { grid-template-columns: minmax(0, 1fr); align-content: center; }
.net-summary-grid .net-guest { max-width: none; }
.net-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.net-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border-radius: var(--hb-radius-md, 14px);
  background: color-mix(in srgb, var(--hb-s1) 82%, transparent);
  box-shadow: inset 0 0 0 1px var(--hb-edge);
  min-width: 0;
}
.net-stat strong { font-size: 24px; font-variant-numeric: tabular-nums; }
.net-stat small { color: var(--hb-t2); font-size: 13px; overflow-wrap: anywhere; }
.net-stat-label { font-size: 13px; color: var(--hb-t2); font-weight: 600; }
.net-stat[data-tone='warn'] strong { color: var(--hb-warn); }
.net-stat[data-tone='crit'] strong { color: var(--hb-crit); }
.net-stat[data-detail-tone='warn'] small { color: var(--hb-warn); font-weight: 600; }
.net-grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.net-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.net-card { display: flex; flex-direction: column; gap: 12px; padding: 18px 20px; }
.net-card-head, .net-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.net-card-head h3, .net-section-head h3 { font-size: var(--hb-type-title, 17px); }
.net-card-head span, .net-section-head span { color: var(--hb-t2); font-size: 13px; text-align: right; }
.net-floors { display: flex; flex-direction: column; gap: 8px; }
.net-floor {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--hb-radius-md, 14px);
  background: var(--hb-fill);
}
.net-floor[data-outdoor] { background: var(--hb-fill); }
.net-floor-name { font-size: 13px; font-weight: 600; color: var(--hb-t2); padding-top: 2px; }
.net-floor-aps { display: flex; flex-direction: column; gap: 6px; }
.net-floor-aps-row { display: flex; flex-wrap: wrap; gap: 8px 18px; }
.net-floor-sws-row { display: flex; flex-wrap: wrap; gap: 8px 18px; }
.net-ap { display: inline-flex; align-items: center; gap: 7px; font-size: 14px; }
.net-ap-n { color: var(--hb-t2); font-variant-numeric: tabular-nums; }
.net-ap-n::before { content: '· '; }
/* Zátěž Wi-Fi bodů: one stacked block per AP (name + flags + count / bar / band chips / why). */
.net-apl-card { container: netload / inline-size; }
.net-apl-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px 32px; }
.net-apl { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding-top: 14px; border-top: 1px solid var(--hb-edge, var(--hb-fill-strong)); }
.net-apl:first-child { padding-top: 0; border-top: 0; }
.net-apl-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 12px; min-width: 0; }
.net-apl-title { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; flex: 1; min-width: 0; }
.net-apl-name-row { display: flex; align-items: center; gap: 8px; min-width: 0; width: 100%; }
.net-apl-name { font-size: 16px; font-weight: 600; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.net-apl-flags { display: flex; flex-wrap: wrap; gap: 4px 6px; min-width: 0; width: 100%; }
.net-apl-flag { max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: help; }
.net-apl-count { display: inline-flex; align-items: baseline; gap: 4px; white-space: nowrap; }
.net-apl-count strong { font-size: 15px; font-weight: 650; line-height: 1.4; font-variant-numeric: tabular-nums; }
.net-apl-count small { color: var(--hb-t2); font-size: 13px; }
.net-apl[data-offline] .net-apl-name, .net-apl[data-offline] .net-apl-count { color: var(--hb-t2); }
.net-load-bar { display: block; height: 4px; border-radius: 99px; background: var(--hb-fill-strong); overflow: hidden; }
.net-load-bar span { display: block; height: 100%; border-radius: inherit; background: var(--hb-ac); }
.net-apl-bands { display: grid; grid-template-columns: repeat(auto-fill, minmax(0, 196px)); gap: 6px; min-width: 0; }
.net-band { display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; padding: 4px 10px; border-radius: 99px; background: var(--hb-fill); font-size: 13px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.net-band-label { flex: 1 1 auto; color: var(--hb-t2); overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.net-band-meter { flex: 0 0 auto; position: relative; display: inline-block; width: 40px; height: 4px; border-radius: 99px; background: var(--hb-fill-strong); overflow: hidden; }
.net-band-meter i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: var(--hb-ok); }
.net-band-pct { font-weight: 600; }
.net-band[data-tone='warn'] { background: color-mix(in srgb, var(--hb-warn) 13%, transparent); }
.net-band[data-tone='warn'] .net-band-meter i { background: var(--hb-warn); }
.net-band[data-tone='warn'] .net-band-pct { color: var(--hb-warn); }
.net-band[data-tone='crit'] { background: color-mix(in srgb, var(--hb-crit) 14%, transparent); }
.net-band[data-tone='crit'] .net-band-meter i { background: var(--hb-crit); }
.net-band[data-tone='crit'] .net-band-pct { color: var(--hb-crit); }
.net-apl-why { margin: 0; color: var(--hb-t2); font-size: 13px; line-height: 1.45; }
.net-apl-meta { color: var(--hb-t2); font-size: 13px; }
.net-apl-legend { display: block; font-size: 13px; padding-top: 4px; }
.net-apl-legend .net-band-meter { display: inline-block; width: 24px; vertical-align: middle; transform: translateY(-1px); }
.net-apl-card .net-note { margin: 0; }
.net-apl-card .net-card-head span[data-flagged] { color: var(--hb-warn); font-weight: 600; }
@container netload (min-width: 680px) {
  .net-apl-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .net-apl:nth-child(2) { padding-top: 0; border-top: 0; }
  .net-apl-list li:last-child:nth-child(odd) { grid-column: 1 / -1; }
}
@container netload (max-width: 340px) {
  .net-apl-count strong { font-size: 21px; }
  .net-apl-name { font-size: 15px; }
}.net-note { color: var(--hb-t2); font-size: 14px; line-height: 1.45; }
/* Severity hierarchy: problem (red) > warning (amber) > tip (neutral, no accent). */
.net-problem { position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 8px; padding: 18px 20px 18px 24px; scroll-margin: 96px; }
.net-problem::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--hb-signal-tone); }
.net-problem[data-severity='critical'] { background: color-mix(in srgb, var(--hb-crit) 7%, var(--hb-s1)); }
.net-problem:focus-visible { outline: 2px solid var(--hb-signal-tone); outline-offset: 2px; }
.net-problem:focus:not(:focus-visible) { outline: none; }
.net-problem-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.net-problem-head small { color: var(--hb-t2); font-size: 13px; }
.net-problem h4 { font-size: 18px; line-height: 1.25; }
.net-problem > p { color: var(--hb-t2); line-height: 1.45; }
.net-tips .hb-status-row-copy small { color: var(--hb-t2); font-size: var(--hb-font-body, 14px); line-height: 1.45; }
.net-tips .hb-status-row:last-child { border-bottom: 0; }
.net-fix {
  margin-top: 4px;
  padding: 12px 14px;
  border-radius: var(--hb-radius-sm, 10px);
  background: color-mix(in srgb, var(--hb-t1) 6%, var(--hb-s1));
}
.net-fix span { display: block; font-size: 12px; font-weight: 700; color: var(--hb-ok); margin-bottom: 2px; }
.net-fix p { line-height: 1.45; }
.net-calm p { color: var(--hb-t2); }
.net-ok-strip {
  padding: 10px 16px;
  border-radius: var(--hb-radius-pill, 999px);
  background: var(--hb-fill);
  color: var(--hb-t2);
  font-size: 14px;
}
.net-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.net-devices { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.net-devices li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--hb-edge); }
.net-devices li:first-child { border-top: 0; }
.net-dev-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--hb-ok); flex: none; }
.net-dev-dot[data-online='false'] { background: var(--hb-t3); }
.net-dev-copy { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.net-dev-copy strong { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.net-dev-copy small { color: var(--hb-t2); font-size: 13px; }
.net-select, .net-form input {
  font: inherit;
  font-size: 14px;
  color: var(--hb-t1);
  background: var(--hb-s1);
  border: 1px solid var(--hb-edge-strong);
  border-radius: var(--hb-radius-sm, 10px);
  padding: 6px 10px;
  min-height: 36px;
}
.net-switches { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: 16px; align-items: start; }
.net-budget { display: flex; flex-direction: column; gap: 6px; }
.net-budget-head { display: flex; justify-content: space-between; font-size: 14px; color: var(--hb-t2); }
.net-budget-head strong { color: var(--hb-t1); }
.net-budget-bar { position: relative; height: 10px; border-radius: 99px; background: var(--hb-fill-strong); overflow: hidden; }
.net-budget-bar span { display: block; height: 100%; border-radius: inherit; background: var(--hb-ok); }
.net-budget[data-level='warn'] .net-budget-bar span { background: var(--hb-warn); }
.net-budget[data-level='crit'] .net-budget-bar span { background: var(--hb-crit); }
.net-budget-bar i { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--hb-t2); opacity: 0.55; }
/* Item 7: visible tick label and warning text */
.net-budget-tick-label { font-size: 11px; color: var(--hb-t3); text-align: right; }
.net-budget-warn-text { font-size: 12px; color: var(--hb-warn); font-weight: 600; }
/* Item 5: warning text and „limit 80 %" caption on the same line (warning left, caption right) */
.net-budget-footer { display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px; }
.net-budget-footer .net-budget-tick-label { margin-left: auto; }
/* Item 6: no-PoE placeholder row keeps card height consistent */
.net-budget-none { display: flex; align-items: center; padding: 4px 0; }
.net-budget-none small { font-size: 13px; color: var(--hb-t3); }
.net-ports { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(62px, 1fr)); gap: 6px; }
.net-ports li {
  display: flex; flex-direction: column; align-items: center; gap: 1px;
  padding: 8px 4px;
  border-radius: var(--hb-radius-sm, 10px);
  background: var(--hb-fill);
  font-variant-numeric: tabular-nums;
}
.net-ports li span { font-size: 12px; color: var(--hb-t2); }
.net-ports li strong { font-size: 14px; }
.net-ports li small { font-size: 12px; color: var(--hb-t2); min-height: 1.2em; }
.net-ports li[data-slow] { background: color-mix(in srgb, var(--hb-warn) 18%, var(--hb-s1)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hb-warn) 45%, transparent); }
.net-ports li[data-slow] strong { color: var(--hb-warn); }
.net-guest { max-width: 640px; }
.net-guest-body { display: flex; align-items: center; gap: 24px; flex-wrap: wrap; }
.net-guest-copy { display: flex; flex-direction: column; gap: 4px; }
.net-guest-copy strong { font-size: 22px; }
.net-guest-copy small { color: var(--hb-t2); font-size: 14px; }
.net-guest .hb-qr { border-radius: var(--hb-radius-md, 14px); box-shadow: var(--hb-elev-1); max-width: 100%; height: auto; }
.net-form { display: flex; flex-direction: column; gap: 12px; }
.net-form label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--hb-t2); }
.net-form-actions { display: flex; gap: 8px; }
@media (max-width: 1100px) {
  .net-hero { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 900px) {
  .net-grid, .net-summary-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 600px) {
  .net-hero { padding: 20px 18px; }
  .net-hero h2 { font-size: 26px; }
  .net-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .net-updated { margin-left: 0; order: 3; width: 100%; }
  .net-tabs { width: 100%; }
  .net-card { padding: 16px; }
  .net-problem { padding: 16px 16px 16px 20px; }
  .net-floor { grid-template-columns: minmax(0, 1fr); gap: 8px; }
}

/* ---------- Mapa (topologie) ---------- */
.net-topo {
  --topo-line: color-mix(in srgb, var(--hb-t1) 34%, transparent);
  --topo-soft: color-mix(in srgb, var(--hb-t1) 30%, transparent);
  --topo-wifi: color-mix(in srgb, var(--hb-t1) 52%, transparent);
}
[data-theme='dark'] .net-topo { --topo-line: color-mix(in srgb, var(--hb-t1) 38%, transparent); --topo-soft: color-mix(in srgb, var(--hb-t1) 40%, transparent); --topo-wifi: color-mix(in srgb, var(--hb-t1) 62%, transparent); }
.net-topo-scroll { overflow-x: auto; padding: 6px 2px 10px; }
.net-topo-canvas { position: relative; }
.net-topo-svg { position: absolute; inset: 0; overflow: visible; }
.net-topo-trunk, .net-topo-line { fill: none; stroke: var(--topo-line); stroke-width: 1.5; stroke-linejoin: round; }
.net-topo-trunk[data-assumed], .net-topo-line[data-assumed] { stroke: var(--topo-soft); stroke-dasharray: 7 5; }
.net-topo-junction { fill: var(--topo-line); }
.net-topo-line[data-type='mesh'] { stroke: color-mix(in srgb, var(--hb-ac) 70%, transparent); stroke-width: 2; stroke-dasharray: 1 5; stroke-linecap: round; }
.net-topo-trunk[data-type='wireless'], .net-topo-line[data-type='wireless'] { stroke: var(--topo-wifi); stroke-width: 2.5; stroke-dasharray: 0.01 5; stroke-linecap: round; }
.net-topo-line[data-tone='slow'] { stroke: var(--hb-crit); stroke-width: 2.5; }
.net-topo-line[data-tone='weak'] { stroke: var(--hb-warn); }
/* 2,5G links render in normal cable colour; mesh (blue dot-dash) stays unique. */
.net-topo-chip {
  position: absolute; transform: translate(-50%, -50%); white-space: nowrap;
  font-size: 11px; font-weight: 600; line-height: 18px; padding: 0 7px; border-radius: var(--hb-radius-pill, 999px);
  color: var(--hb-t2); background: var(--hb-s1); box-shadow: inset 0 0 0 1px var(--hb-edge);
  font-variant-numeric: tabular-nums;
}
.net-topo-chip[data-mesh] { transform: translate(0, -50%); color: var(--hb-ac); }
.net-topo-chip[data-assumed] { color: var(--hb-t3); font-weight: 500; font-style: italic; }
.net-topo-chip[data-tone='slow'] { color: var(--hb-crit); background: color-mix(in srgb, var(--hb-crit) 10%, var(--hb-s1)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hb-crit) 35%, transparent); }
.net-topo-chip[data-tone='weak'] { color: var(--hb-warn); }
.net-topo-node {
  position: absolute; display: flex; align-items: center; gap: 10px; margin: 0; border: 0;
  padding: 8px 12px 8px 8px; border-radius: var(--hb-radius-md, 14px); text-align: left; font: inherit;
  background: var(--hb-s1); box-shadow: var(--hb-elev-1), inset 0 0 0 1px var(--hb-edge); cursor: pointer;
  transition: box-shadow var(--hb-dur-1, 120ms) var(--hb-ease-out, ease-out);
}
.net-topo-node:not(:disabled):hover { box-shadow: var(--hb-elev-1), inset 0 0 0 1.5px color-mix(in srgb, var(--hb-ac) 55%, transparent); }
.net-topo-node:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.net-topo-node:disabled { cursor: default; }
.net-topo-node[data-kind='client'], .net-topo-node[data-kind='more'] { padding: 4px 12px 4px 4px; border-radius: var(--hb-radius-pill, 999px); gap: 8px; }
.net-topo-node[data-kind='more'] { background: transparent; box-shadow: inset 0 0 0 1px var(--hb-edge); color: var(--hb-t2); }
.net-topo-tile {
  position: relative; flex: none; width: 40px; height: 40px; display: grid; place-items: center;
  border-radius: var(--hb-radius-sm, 10px); background: var(--hb-fill); color: var(--hb-t1);
}
.net-topo-node[data-kind='client'] .net-topo-tile, .net-topo-node[data-kind='more'] .net-topo-tile { width: 28px; height: 28px; border-radius: 50%; }
.net-topo-node[data-kind='more'] .net-topo-tile { background: none; }
.net-topo-ico { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.net-topo-node[data-kind='client'] .net-topo-ico { width: 16px; height: 16px; }
.net-topo-dot { position: absolute; right: -3px; top: -3px; width: 10px; height: 10px; border-radius: 50%; background: var(--hb-ok); box-shadow: 0 0 0 2px var(--hb-s1); }
.net-topo-node[data-kind='client'] .net-topo-dot { width: 8px; height: 8px; right: -1px; top: -1px; }
.net-topo-node[data-status='offline'] .net-topo-dot, .net-topo-node[data-status='unknown'] .net-topo-dot { background: var(--hb-t3); }
.net-topo-node[data-status='offline'] .net-topo-copy { opacity: 0.7; }
.net-topo-node[data-severity='critical'] { box-shadow: var(--hb-elev-1), inset 0 0 0 1.5px var(--hb-crit); }
.net-topo-node[data-severity='critical'] .net-topo-tile { background: color-mix(in srgb, var(--hb-crit) 14%, var(--hb-s1)); color: var(--hb-crit); }
.net-topo-node[data-severity='warning'] { box-shadow: var(--hb-elev-1), inset 0 0 0 1.5px var(--hb-warn); }
/* Item 4: warning tile stays neutral — border + dot only indicate the warning, no fill. */
.net-topo-node[data-severity='warning'] .net-topo-tile { background: var(--hb-fill); color: var(--hb-t1); }
.net-topo-node[data-severity='critical'] .net-topo-dot { background: var(--hb-crit); }
.net-topo-node[data-severity='warning'] .net-topo-dot { background: var(--hb-warn); }
.net-topo-copy { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.net-topo-copy strong { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.net-topo-node[data-kind='client'] .net-topo-copy strong, .net-topo-node[data-kind='more'] .net-topo-copy strong { font-size: 13px; font-weight: 500; }
.net-topo-copy small { font-size: 12px; color: var(--hb-t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.35; }
.net-topo-node[data-kind='client'] .net-topo-copy small { display: none; }
.net-topo-node[data-status='offline'] .net-topo-copy small { display: block; }
.net-topo-badge { flex: none; min-width: 26px; height: 26px; padding: 0 7px; border-radius: 13px; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; background: var(--hb-fill); color: var(--hb-t2); font-variant-numeric: tabular-nums; }
.net-topo-badge-ico { flex: none; fill: currentColor; opacity: 0.7; }
.net-topo-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; font-size: 12px; color: var(--hb-t2); padding-top: 12px; border-top: 1px solid var(--hb-edge); }
.net-topo-legend span { display: inline-flex; align-items: center; gap: 6px; }
.net-topo-legend span::before { content: ''; width: 26px; height: 2px; border-radius: 1px; background: var(--topo-line); }
.net-topo-legend span[data-tone='slow']::before { background: var(--hb-crit); height: 3px; }
/* Item 4: problem/warning node border swatches in the legend. */
.net-topo-legend span[data-problem]::before { width: 16px; height: 16px; border-radius: 3px; background: var(--hb-fill); box-shadow: inset 0 0 0 1.5px var(--hb-warn); }
.net-topo-legend span[data-problem='crit']::before { box-shadow: inset 0 0 0 1.5px var(--hb-crit); }
/* Same patterns as the lines: round dots (mesh accent, Wi-Fi neutral) vs long dashes (předpoklad). */
.net-topo-legend span[data-type='mesh']::before, .net-topo-legend span[data-type='wireless']::before {
  height: 4px; border-radius: 0; background: radial-gradient(circle, var(--hb-ac) 1.6px, transparent 2px) 0 50% / 6px 4px repeat-x;
}
.net-topo-legend span[data-type='wireless']::before { background-image: radial-gradient(circle, var(--topo-wifi) 1.4px, transparent 1.9px); }
.net-topo-legend span[data-assumed]::before { border-radius: 0; background: repeating-linear-gradient(90deg, var(--topo-soft) 0 7px, transparent 7px 12px); }
.net-topo-legend small { flex-basis: 100%; font-size: 12px; color: var(--hb-t2); }
/* Phone: vertical tree, APs collapsible. */
.net-tree { list-style: none; margin: 0; padding: 0; }
.net-tree .net-tree { margin-left: 21px; }
.net-tree .net-tree > li { position: relative; padding-left: 12px; }
/* Elbow from the parent card's bottom (-4 px row padding) to the child card's vertical middle. */
.net-tree .net-tree > li > .net-tree-row { position: relative; }
.net-tree .net-tree > li > .net-tree-row::before { content: ''; position: absolute; left: -12px; top: -4px; width: 12px; height: calc(50% + 4px); border-left: 1.5px solid var(--topo-line); border-bottom: 1.5px solid var(--topo-line); border-bottom-left-radius: 8px; box-sizing: border-box; }
.net-tree .net-tree > li::after { content: ''; position: absolute; left: 0; top: 0; bottom: 0; border-left: 1.5px solid var(--topo-line); }
.net-tree .net-tree > li:last-child::after { display: none; }
/* One vertical per x: where the spine continues, it draws the line and the elbow only the corner. */
.net-tree .net-tree > li:first-child::after { top: -4px; }
.net-tree .net-tree > li:not(:last-child) > .net-tree-row::before { border-left-color: transparent; }
/* The spine down to an assumed sibling is assumed too: same long dashes as its elbow. */
.net-tree .net-tree > li:has(+ li[data-assumed])::after { border-left-style: dashed; border-color: var(--topo-soft); }
.net-tree .net-tree > li[data-assumed] > .net-tree-row::before { border-style: dashed; border-color: var(--topo-soft); }
.net-tree .net-tree > li[data-type='mesh'] > .net-tree-row::before { border-style: dotted; border-color: var(--hb-ac); border-width: 2px; }
.net-tree .net-tree > li[data-type='wireless'] > .net-tree-row::before { border-style: dotted; border-color: var(--topo-wifi); border-width: 2px; }
.net-tree .net-tree > li[data-tone='slow'] > .net-tree-row::before { border-color: var(--hb-crit); border-width: 2px; }
.net-tree-root > li + li { position: relative; padding-top: 12px; }
.net-tree-root > li + li::before { content: ''; position: absolute; left: 22px; top: -4px; height: 20px; border-left: 1.5px solid var(--topo-line); }
.net-tree-row { display: flex; align-items: center; gap: 6px; padding: 4px 0; min-width: 0; }
.net-tree .net-topo-node { position: relative; flex: 1 1 auto; min-width: 0; padding: 6px 10px 6px 6px; gap: 8px; }
.net-tree .net-topo-tile { width: 32px; height: 32px; }
.net-tree .net-topo-copy strong { white-space: normal; overflow-wrap: anywhere; line-height: 1.25; }
.net-tree .net-topo-copy small { white-space: normal; overflow-wrap: anywhere; }
.net-tree .net-topo-badge { min-width: 24px; height: 24px; }
.net-tree .net-topo-node[data-kind='client'], .net-tree .net-topo-node[data-kind='more'] { flex: 0 1 auto; padding: 3px 12px 3px 3px; }
.net-tree .net-topo-node[data-kind='client'] .net-topo-tile, .net-tree .net-topo-node[data-kind='more'] .net-topo-tile { width: 26px; height: 26px; }
.net-topo-inline[data-tone='slow'] { color: var(--hb-crit); font-weight: 600; }
.net-topo-inline[data-assumed] { font-style: italic; }
.net-topo-inline[data-tone='fast'], .net-topo-inline[data-type='mesh'] { color: var(--hb-ac); }
.net-tree-toggle { flex: none; width: 36px; height: 36px; border: 0; border-radius: 50%; background: var(--hb-fill); display: grid; place-items: center; cursor: pointer; }
.net-tree-toggle svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; transition: transform var(--hb-dur-1, 120ms); }
.net-tree-toggle[aria-expanded='true'] svg { transform: rotate(180deg); }
@media (prefers-reduced-motion: reduce) { .net-topo-node, .net-tree-toggle svg { transition: none !important; } }

/* ---- Device icon size classes (chip 18 px · row 28 px · header 40 px, phone header 32 px) ---- */
.net-di-chip { flex: none; width: 14px; height: 14px; }
.net-di-row  { flex: none; width: 28px; height: 28px; }
.net-di-hdr  { flex: none; width: 32px; height: 32px; }

/* AP icon wrapper in House/ApLoad/Switche: relative positioning for the status dot overlay */
.net-ap-ico { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; }
/* Status dot convention: 8 px, inside the icon box top-right, 2 px ring in card background colour.
   healthy = NO dot (hidden by default); warning = amber; critical/offline = red. */
.net-ap-ico .net-ap-dot {
  display: none;
  position: absolute; right: 1px; top: 1px;
  width: 8px; height: 8px; border-radius: 50%;
  box-shadow: 0 0 0 2px var(--hb-s1);
  pointer-events: none;
}
.net-ap[data-problem='warning'] .net-ap-ico .net-ap-dot,
.net-ap-ico[data-problem='warning'] .net-ap-dot { display: block; background: var(--hb-warn); }
.net-ap[data-problem='critical'] .net-ap-ico .net-ap-dot,
.net-ap-ico[data-problem='critical'] .net-ap-dot { display: block; background: var(--hb-crit); }
.net-ap-ico[data-problem='notice'] .net-ap-dot { display: none; }
.net-ap-ico[data-problem='info'] .net-ap-dot { display: none; }

/* Device chip in problem card head (item 2) */
.net-problem-dev-chip {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13px; font-weight: 600; color: var(--hb-t2);
  padding: 2px 8px 2px 4px;
  border-radius: var(--hb-radius-pill, 999px);
  background: var(--hb-fill);
  max-width: 180px; overflow: hidden;
  flex-shrink: 0;
}
.net-problem-dev-chip-name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
/* On phone the chip may wrap to its own line under the pill row */
@media (max-width: 600px) { .net-problem-head { row-gap: 6px; } }

/* Switch chip in House floor row */
.net-sw-chip { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.net-sw-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 120px; }

/* Firmware device chips inline in the firmware tip row */
.net-fw-chips { display: inline-flex; flex-wrap: wrap; gap: 4px 6px; }
.net-fw-chip { font-size: 12px; padding: 1px 7px 1px 3px; }

/* GatewayCard and switch card header icon alignment (item 6: vertically centred) */
.net-card-head-with-icon { display: flex; align-items: center; gap: 12px; }
.net-card-head-with-icon .net-card-head { flex: 1 1 auto; min-width: 0; align-self: center; }

/* Topology tile: DeviceIcon fills ~70% of the tile (item 7: 40 px tile → 28 px, 32 px tree tile → 22 px) */
.net-topo-tile .hb-device-icon { width: 28px; height: 28px; }
.net-tree .net-topo-tile .hb-device-icon { width: 22px; height: 22px; }
/* Item 4: all switch kinds use the same icon box so USW Flex/Ultra are not ~40 % of the tile. */
.net-topo-tile .hb-device-icon[data-kind^='switch'] { width: 30px; height: 30px; }
.net-tree .net-topo-tile .hb-device-icon[data-kind^='switch'] { width: 24px; height: 24px; }


.gw-card { gap: 14px; }
.gw-header { align-items: center; }
.gw-pills { display: flex; gap: 8px; flex-wrap: wrap; }
.gw-pills .hb-pill[data-tone='warn'] .hb-dot { background: var(--hb-warn); }
.gw-problems { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.gw-problem { display: flex; align-items: baseline; gap: 6px; font-size: 14px; font-weight: 600; }
.gw-problem[data-level='crit'] { color: var(--hb-crit); }
.gw-problem[data-level='warn'] { color: var(--hb-warn); }
.gw-problem[data-level='info'] { color: var(--hb-t2); }
.gw-rows { display: flex; flex-direction: column; gap: 8px; }
.gw-row { display: grid; grid-template-columns: 160px minmax(0, 1fr) auto; align-items: baseline; gap: 8px 16px; min-width: 0; }
.gw-row-label { font-size: 13px; font-weight: 600; color: var(--hb-t2); white-space: nowrap; }
.gw-row-host { display: block; font-size: 12px; font-weight: 400; overflow: hidden; text-overflow: ellipsis; }
.gw-row-value { display: flex; align-items: center; gap: 5px; font-weight: 600; font-size: 15px; }
.gw-row-value[data-ok] { color: var(--hb-ok, var(--hb-ac)); }
.gw-row-value[data-warn] { color: var(--hb-warn); }
.gw-row-value:not([data-ok]):not([data-warn]) { color: var(--hb-crit); }
.gw-row-inline-detail { color: var(--hb-t2); font-size: 13px; font-weight: 400; white-space: nowrap; }
.gw-row-value { flex-wrap: wrap; row-gap: 2px; }
.gw-router-warning-detail { font-size: 13px; }
.gw-row-note { grid-column: 2 / -1; margin: 0; color: var(--hb-t2); font-size: 13px; line-height: 1.4; }
.gw-row-inline-detail::before { content: '· '; }
@media (max-width: 520px) {
  .gw-row-inline-detail { flex-basis: 100%; }
  .gw-row-inline-detail::before { content: none; }
}
.gw-row-detail { color: var(--hb-t2); font-size: 13px; text-align: right; }
.gw-row-wan .gw-row-value { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.gw-row-wan .gw-row-value[data-testid] { color: var(--hb-t1); }
.gw-row-wan .gw-row-value[data-wan-warn] { color: var(--hb-warn); }
.gw-row-wan .gw-row-value[data-wan-down] { color: var(--hb-crit); }
@media (max-width: 520px) {
  .gw-row { grid-template-columns: 104px minmax(0, 1fr); }
  .gw-row-label { white-space: normal; }
  .gw-wan-speed { font-size: 13px; }
}
.gw-outages { display: flex; flex-direction: column; gap: 4px; padding: 10px 14px; border-radius: var(--hb-radius-md, 14px); background: var(--hb-fill); }
.gw-avail { display: flex; align-items: baseline; gap: 10px; }
.gw-avail strong { font-size: 20px; font-variant-numeric: tabular-nums; }
.gw-stat-label { font-size: 13px; color: var(--hb-t2); font-weight: 600; }
.gw-outage-counts { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 13px; color: var(--hb-t2); }
.gw-chip { white-space: nowrap; }
.gw-ongoing { font-size: 16px; font-weight: 600; color: var(--hb-crit); }
.gw-ongoing + .gw-avail strong { font-size: 14px; }
.gw-wan-speed { white-space: nowrap; }
.gw-trends { display: flex; flex-direction: column; gap: 12px; }
.gw-charts-fold > summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--hb-t1); padding: 4px 0; }
.gw-charts-fold[open] > summary { margin-bottom: 8px; }
.gw-trend-group { display: flex; flex-direction: column; gap: 10px; }
.gw-trend { display: flex; flex-direction: column; min-width: 0; color: var(--hb-t1); }
.gw-trend-heading {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
  color: var(--hb-t1);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.gw-trend-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; min-width: 0; }
.gw-trend-note { color: var(--hb-t2); font-weight: 400; }
.gw-trend-note[data-off-scale] { font-style: italic; }
.gw-trend-peak { color: var(--hb-t2); text-align: right; font-weight: 400; }
/* Left margin holds the „0“ outside the plot. */
.gw-chart { display: block; width: calc(100% - 14px); margin-left: 14px; height: 96px; overflow: visible; }
.gw-chart text { fill: var(--hb-t2); font-size: 11px; }
.gw-chart-scale {
  paint-order: stroke;
  stroke: var(--hb-s1);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.gw-chart-grid { stroke: var(--hb-t2); stroke-opacity: 0.28; }
.gw-chart-axis { stroke: var(--hb-t2); stroke-opacity: 0.5; }
.gw-chart-reference { stroke: var(--hb-t2); stroke-opacity: 0.8; }
.gw-chart-line { fill: none; stroke: currentColor; stroke-width: 1.5px; stroke-linejoin: round; }
.gw-chart-point { fill: currentColor; }
.gw-chart-end { stroke: var(--hb-s1); stroke-width: 1px; }
.gw-chart-outage { fill: var(--hb-crit); fill-opacity: 0.22; }
.gw-chart-warn { color: var(--hb-warn); }
.gw-chart .gw-chart-outage-label { fill: var(--hb-crit); }
.gw-chart-legend-swatch { fill: var(--hb-crit); }
@media (max-width: 520px) {
  .gw-chart { height: 92px; }
  .gw-trend-heading { font-size: 11px; }
}
.gw-speedtest { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; font-size: 14px; }
.gw-speedtest-items { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.gw-nowrap { white-space: nowrap; }
.gw-speedtest[data-muted] .gw-stat-label { color: var(--hb-t3); font-weight: 500; }
.gw-speedtest-age { color: var(--hb-t2); }
.gw-facts-block { display: flex; flex-direction: column; gap: 4px; }
.net .gw-facts-title { font-size: 13px; font-weight: 700; color: var(--hb-t1); }
.gw-facts { display: grid; grid-template-columns: 160px 1fr; gap: 2px 16px; margin: 0; font-size: 13px; }
.gw-facts dt { color: var(--hb-t2); font-weight: 600; }
.gw-facts dd { margin: 0; font-variant-numeric: tabular-nums; }
.gw-public-ip { font-size: 12px; color: var(--hb-t3); margin: 0; }
.gw-public-ip code { font-family: var(--hb-font-mono, monospace); background: var(--hb-fill); padding: 1px 5px; border-radius: 4px; }
@media (max-width: 600px) {
  .gw-row { grid-template-columns: 1fr 1fr; }
  .gw-row-detail, .gw-row-note { grid-column: 1 / -1; text-align: left; padding-left: 0; }
}

/* Item 5: Zátěž header meta on its own line under the title on phone (<560 px). */
@media (max-width: 560px) {
  .net-apl-card .net-card-head { flex-direction: column; align-items: flex-start; }
}

/* Item 6: Tipy — chips go BELOW the tip text, not in a side column. */
.net-tip { display: flex; flex-direction: column; gap: 4px; padding: 10px 0; border-top: 1px solid var(--hb-edge); }
.net-tip:first-child { border-top: 0; padding-top: 0; }
.net-tip-label { font-size: 14px; font-weight: 500; }
.net-tip-detail { color: var(--hb-t2); font-size: 13px; line-height: 1.45; }
.net-tip-chips { display: flex; flex-wrap: wrap; gap: 4px 6px; margin-bottom: 2px; }
.net-tip-chip { font-size: 12px; padding: 1px 7px 1px 3px; }

/* Item 7: „přes" prefix label in client→AP chip. */
.net-problem-dev-chip-prefix { font-size: 11px; font-weight: 500; color: var(--hb-t3); margin-right: 2px; }

/* Item 8: Dark theme — light-body devices (switches, APs) must reach the same visual weight
   as on light theme. Raise --hb-dev-* edge/body tokens in the .net scope only (never tokens.css). */
[data-theme='dark'] .net {
  --hb-dev-edge: rgba(200, 215, 235, 0.55);
  --hb-dev-dark-stroke: rgba(255, 255, 255, 0.4);
  --hb-dev-body: #d8dde3;
  --hb-dev-face: #edf0f5;
  --hb-dev-detail: #9aa8b8;
}
@media (prefers-color-scheme: dark) {
  [data-theme='system'] .net {
    --hb-dev-edge: rgba(200, 215, 235, 0.55);
    --hb-dev-dark-stroke: rgba(255, 255, 255, 0.4);
    --hb-dev-body: #d8dde3;
    --hb-dev-face: #edf0f5;
    --hb-dev-detail: #9aa8b8;
  }
}
`;
