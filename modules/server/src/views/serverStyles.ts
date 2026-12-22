/** Layout and chart styles scoped to the Server view. */
export const serverStyles = `
.srv {
  color: var(--hb-t1);
  max-width: 1440px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--hb-sp-4, 16px);
}
.srv * { box-sizing: border-box; }
.srv :where(h2, h3, p, ul) { margin: 0; }
.srv :where(p, small, li) { text-wrap: pretty; }
.srv ul { list-style: none; padding: 0; }
.srv-loading { display: flex; flex-direction: column; gap: 16px; }

.srv-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px 32px;
  flex-wrap: wrap;
  padding: 28px 32px;
}
.srv-hero-copy { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; flex: 1 1 320px; }
.srv-hero-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.srv-hero h2 { font-size: var(--hb-type-display, 34px); line-height: 1.15; letter-spacing: -0.02em; font-weight: 650; }
.srv-hero p { color: var(--hb-t2); font-size: 15px; }
.srv-hero .srv-more { color: var(--hb-t1); }
.srv-meta { display: flex; flex-wrap: wrap; column-gap: 0.35em; }
.srv-meta > span { white-space: nowrap; }
.srv-rings-group { min-width: 0; }
.srv-hero .srv-rings-caption { font-size: 13px; margin-bottom: 8px; }
.srv-rings { display: flex; gap: 20px; flex-wrap: wrap; }
.srv-ring { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.srv-ring b { font-size: 16px; font-weight: 650; font-variant-numeric: tabular-nums; }
.srv-ring > span { font-size: 13px; color: var(--hb-t2); white-space: nowrap; }
.srv-ring-short { display: none; }

.srv-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.srv-tile { display: flex; flex-direction: column; gap: 6px; padding: 20px; min-width: 0; }
.srv-tile-head { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
/* Head and chart are two shared rows: every chart starts at one height, legend or not. */
@supports (grid-template-rows: subgrid) {
  .srv-tile { display: grid; grid-row: span 2; grid-template-rows: subgrid; row-gap: 0; }
  .srv-tile > .srv-trend { margin-top: 0; }
  .srv-tiles > .srv-note { grid-row: span 2; }
}
.srv-tile h3 { font-size: 14px; font-weight: 600; color: var(--hb-t2); letter-spacing: 0; }
.srv-panel h3 { font-size: 15px; font-weight: 600; color: var(--hb-t1); letter-spacing: 0; }
.srv-subheading { font-size: 14px; font-weight: 600; color: var(--hb-t2); margin: 0; }
.srv-value { font-size: 34px; line-height: 1.15; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.srv-value span { color: var(--hb-t2); font-weight: 500; margin-right: 4px; }
.srv-value .srv-value-prefix { margin-right: 0; }
.srv-host-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.srv-section-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font-size: 16px; font-weight: 650; color: var(--hb-t1); letter-spacing: 0; }
.srv-section-sub { color: var(--hb-t2); font-size: 13px; font-weight: 400; }
.srv-tile[data-tone='warn'] .srv-value { color: var(--hb-warn); }
.srv-tile[data-tone='crit'] .srv-value { color: var(--hb-crit); }
.srv-sub { color: var(--hb-t2); font-size: 14px; font-variant-numeric: tabular-nums; }
.srv-trend { display: flex; flex-direction: column; gap: 4px; margin-top: auto; padding-top: 10px; color: var(--hb-ac); min-height: 70px; }
.srv-tile[data-tone='warn'] .srv-trend { color: var(--hb-warn); }
.srv-tile[data-tone='crit'] .srv-trend { color: var(--hb-crit); }
.srv-trend svg { width: 100%; height: 44px; display: block; }
.srv-trend small { display: flex; justify-content: space-between; color: var(--hb-t2); font-size: 12px; }
.srv-trend[data-empty] { justify-content: flex-end; }

.srv-trend.srv-chart { gap: 2px; min-width: 0; container-type: inline-size; }
.srv-trend.srv-chart svg { height: 68px; overflow: visible; }
.srv-chart-plot { display: block; position: relative; }
.srv-trend small.srv-chart-zero { position: absolute; left: 0; bottom: 4px; transform: translateY(50%); font-size: 11px; line-height: 1; }
.srv-chart-plot svg, .srv-chart-row[aria-hidden], .srv-trend small.srv-chart-times { margin-left: 12px; width: calc(100% - 12px); }
.srv-chart-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.srv-chart-row b { color: var(--hb-t1); font-size: 13px; font-weight: 650; }
.srv-chart-row .srv-chart-peak { margin-left: auto; }
.srv-chart-row small, .srv-trend small.srv-chart-row, .srv-trend small.srv-chart-times { font-size: 11px; line-height: 1.3; white-space: nowrap; text-wrap: nowrap; font-variant-numeric: tabular-nums; }
.srv-trend small.srv-chart-times { display: grid; grid-template-columns: 1fr auto 1fr; gap: 2px; }
.srv-chart-times span:last-child { justify-self: end; }
/* The chart reserves 12px for the baseline label. */
@container (width < 232px) {
  .srv-trend small.srv-chart-times { grid-template-columns: 1fr 1fr; }
  .srv-chart-times > :nth-child(2) { display: none; }
}
.srv-chart-grid { stroke: var(--hb-t2); stroke-opacity: .65; stroke-width: 1; vector-effect: non-scaling-stroke; }
.srv-chart-limit { stroke: var(--hb-warn); stroke-width: 1; vector-effect: non-scaling-stroke; }
/* The limit names its own dashed line; the card colour masks the line behind the text. */
.srv-trend small.srv-chart-limit-label { position: absolute; left: 16px; transform: translateY(-50%); padding: 0 4px; background: var(--hb-s1); color: var(--hb-warn); font-size: 11px; line-height: 1.2; white-space: nowrap; pointer-events: none; }
.srv-chart-trace > * { fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.srv-chart-trace > .srv-chart-dot { stroke-width: 6; }
.srv-chart-trace[data-secondary] { color: var(--hb-energy-grid); }
.srv-chart-trace[data-secondary] polyline { stroke-dasharray: 4 3; }
.srv-trend small.srv-chart-legend { justify-content: flex-start; flex-wrap: wrap; gap: 2px 12px; margin-top: 4px; font-size: 11px; }
.srv-chart-legend span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.srv-chart-legend span::before { content: ''; width: 14px; border-top: 2px solid var(--hb-ac); }
.srv-chart-legend span[data-secondary]::before { border-top: 2px dashed var(--hb-energy-grid); }
/* Phone tiles: shorter line samples keep both legend words on one line. */
@container (width < 170px) {
  .srv-trend small.srv-chart-legend { column-gap: 6px; }
  .srv-chart-legend span { gap: 2px; }
  .srv-chart-legend span::before { width: 10px; }
  .srv-chart-legend span[data-short] { font-size: 0; }
  .srv-chart-legend span[data-short]::after { content: attr(data-short); font-size: 11px; }
}

.srv-bar { position: relative; display: block; height: 8px; border-radius: 99px; background: color-mix(in srgb, var(--hb-t1) 11%, transparent); overflow: hidden; }
.srv-bar i[style*='width: 0%'] { display: none; }
.srv-bar i { display: block; height: 100%; border-radius: inherit; background: var(--hb-ac); transition: width var(--hb-dur-2, 240ms) var(--hb-ease-out, ease-out); }
.srv-bar[data-tone='ok'] i { background: var(--hb-ac); }
.srv-bar[data-tone='warn'] i { background: var(--hb-warn); }
.srv-bar[data-tone='crit'] i { background: var(--hb-crit); }
.srv-bar[data-tone='neutral'] i { background: var(--hb-ac); }

.srv-columns { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 16px; align-items: stretch; }
.srv-stack { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.srv-stack .srv-disks { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px 32px; }
.srv-printer-card {
  overflow-wrap: anywhere;
  --srv-supply-color: var(--hb-t2);
}
/* Coincident CMY levels stay readable without shifting data: magenta and yellow dashes
   interleave over the solid cyan trace, and every wider trace or dot keeps a visible rim. */
.srv-printer-card [data-supply-color='black'] { --srv-supply-color: var(--hb-t1); --srv-trace-width: 6.5px; --srv-dot-width: 11.5px; }
.srv-printer-card [data-supply-color='cyan'] { --srv-supply-color: #0891b2; --srv-trace-width: 4.5px; --srv-dot-width: 9px; }
.srv-printer-card [data-supply-color='magenta'] { --srv-supply-color: #db3983; --srv-trace-width: 4.5px; --srv-dot-width: 6.5px; --srv-trace-dash: 8 16; --srv-legend-style: dashed; }
.srv-printer-card [data-supply-color='yellow'] { --srv-supply-color: #ba8a11; --srv-trace-width: 4.5px; --srv-dot-width: 4px; --srv-trace-dash: 8 16; --srv-trace-offset: -8px; --srv-legend-style: dotted; }
.srv-panel-head.srv-printer-head { flex-wrap: wrap; align-items: center; }
.srv-printer-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.srv-printer-title svg { flex: none; }
.srv-printer-head h2 { font-size: 19px; line-height: 1.25; }
.srv-printer-head p { margin-top: 4px; }
.srv .srv-printer-warnings {
  display: grid;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--hb-warn) 12%, transparent);
  font-size: 14px;
  font-weight: 600;
}
.srv-printer-warnings li { display: flex; align-items: center; gap: 8px; }
.srv-printer-warnings svg { color: var(--hb-warn); flex: none; }
.srv .srv-printer-toners, .srv-printer-counts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 116px), 1fr));
  gap: 8px;
  margin: 8px 0 0;
}
.srv-printer-toners li, .srv-printer-counts > div {
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--hb-t1) 15%, transparent);
  border-radius: 10px;
}
.srv-printer-toners li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
}
.srv-printer-toners li[data-warning] {
  border-color: var(--hb-warn);
  background: var(--hb-warn-s);
}
.srv-printer-toners .srv-bar, .srv-printer-toners small { grid-column: 1 / -1; }
.srv-printer-toners .srv-bar i { background: var(--srv-supply-color); }
.srv-bar-threshold {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 3px;
  transform: translateX(-50%);
  background: var(--hb-warn);
  border-inline: 1px solid var(--hb-s1);
}
.srv-printer-toners small, .srv-printer-card dt { color: var(--hb-t2); font-size: 12px; }
.srv-printer-card dd { margin: 2px 0 0; }
.srv-printer-counts > [data-wide] {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.srv-printer-counts > [data-wide] dd { margin: 0; }
.srv-printer-counts dd { font-weight: 650; font-variant-numeric: tabular-nums; }
/* Room for five tiles: the 30-day tile joins the row and all share its width evenly. */
.srv-printer-pages { container-type: inline-size; }
@container (width >= 620px) {
  .srv-printer-counts { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
  .srv-printer-counts > [data-wide] { grid-column: auto; display: block; }
  .srv-printer-counts > [data-wide] dd { margin: 2px 0 0; }
}
.srv-printer-card .srv-chart-plot svg { height: 160px; }
.srv-printer-card .srv-trend small.srv-chart-zero { bottom: calc(100% * 4 / 68); }
.srv-printer-card .srv-chart-times[aria-hidden] > :first-child { font-size: 0; }
.srv-printer-card .srv-chart-times[aria-hidden] > :first-child::before {
  content: 'před 30 dny';
  font-size: 11px;
}
.srv-printer-card .srv-chart-trace[data-supply-color] { color: var(--srv-supply-color); }
.srv-printer-card .srv-chart-trace[data-supply-color] polyline {
  stroke-width: var(--srv-trace-width, 7.5px);
  stroke-dasharray: var(--srv-trace-dash, none);
  stroke-dashoffset: var(--srv-trace-offset, 0);
}
.srv-printer-card .srv-chart-trace:is([data-supply-color='magenta'], [data-supply-color='yellow']) polyline {
  stroke-linecap: butt;
}
.srv-printer-card .srv-chart-trace[data-supply-color] .srv-chart-dot {
  stroke-width: var(--srv-dot-width, 9.5px);
}
.srv-trend small.srv-chart-note { justify-content: flex-start; font-size: 11px; line-height: 1.3; }
.srv-printer-card .srv-chart-legend span[data-supply-color]::before {
  border-color: var(--srv-supply-color);
  border-top-style: var(--srv-legend-style, solid);
}
.srv-printer-details {
  border-top: 1px solid color-mix(in srgb, var(--hb-t1) 15%, transparent);
  padding-top: 12px;
  font-size: 14px;
}
.srv-printer-details summary { width: fit-content; cursor: pointer; font-weight: 600; }
.srv-printer-details dl { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 12px 0 0; }
.srv-printer-details dl > div { min-width: 0; }

.srv-panel { display: flex; flex-direction: column; gap: 14px; padding: 20px 24px; min-width: 0; }
.srv-panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.srv-list { display: flex; flex-direction: column; gap: 16px; }
.srv-list > li { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.srv-list small { color: var(--hb-t2); font-size: 13px; font-variant-numeric: tabular-nums; }
.srv-row-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.srv-row-head b { font-weight: 600; font-size: 15px; }
.srv-row-val { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; font-size: 14px; }
.srv-micro { color: var(--hb-t2); font-size: 12px; white-space: nowrap; }
.srv-note { color: var(--hb-t2); font-size: 14px; line-height: 1.45; }
.srv-vms > li { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: 8px 20px; padding-top: 14px; border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); }
.srv-vms > li:first-child { border-top: 0; padding-top: 0; }
.srv-vm-name { display: flex; flex-direction: column; min-width: 0; }
.srv-vm-name b { font-weight: 600; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.srv-vm-metric { display: grid; grid-template-columns: 34px minmax(0, 1fr) 72px; align-items: center; gap: 8px; }
.srv-vm-metric .srv-row-val { text-align: right; }

.srv-proxmox { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.srv-proxmox-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.srv-panel[tabindex='-1']:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.srv-panel[tabindex='-1']:focus:not(:focus-visible) { outline: none; }
.srv-hero .hb-btn { margin-top: 4px; }
/* „Co s tím“: primary action in the verdict's severity colour. */
.srv-hero-fix[data-tone='crit'] { background: var(--hb-crit); color: var(--hb-on-crit); }
.srv-hero-fix[data-tone='warn'] { background: var(--hb-warn); color: var(--hb-on-warn); }
.srv-hero-fix[data-tone]:hover:not(:disabled) { background: color-mix(in srgb, var(--srv-fix-tone) 88%, var(--hb-t1)); }
.srv-hero-fix[data-tone='crit'] { --srv-fix-tone: var(--hb-crit); }
.srv-hero-fix[data-tone='warn'] { --srv-fix-tone: var(--hb-warn); }
.srv-hero-fix[data-tone]:focus-visible { outline: 3px solid var(--srv-fix-tone); outline-offset: 3px; }
.srv-node-state { margin-left: 6px; align-self: center; }
.srv-sub [data-tone='warn'] { color: var(--hb-warn); font-weight: 600; }

/* Host card: Proxmox facts under the Glances verdict (same machine, one card). */
.srv-host { flex: 1 1 100%; display: flex; flex-direction: column; gap: 14px; padding-top: 18px; border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); min-width: 0; }
.srv-host-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 12px 24px; margin: 0; }
.srv-host-facts > div { min-width: 0; }
.srv-host-facts dt { color: var(--hb-t2); font-size: 13px; }
.srv-host-facts dd { margin: 2px 0 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-weight: 600; font-size: 15px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-host-facts dd small { color: var(--hb-t2); font-weight: 400; font-size: 13px; }
.srv-host-facts [data-tone='warn'] dd { color: var(--hb-warn); }
.srv-host-facts [data-tone='crit'] dd { color: var(--hb-crit); }
.srv-link { appearance: none; background: none; border: 0; padding: 0; margin: 0; min-height: 24px; font: inherit; color: inherit; cursor: pointer; text-align: left; text-decoration: underline dotted; text-underline-offset: 3px; }
.srv-link:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; border-radius: 4px; }
.srv-consumers { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; font-size: 14px; color: var(--hb-t1); font-variant-numeric: tabular-nums; }
.srv-consumers .srv-micro { flex-basis: 100%; }
.srv-consumer b { font-weight: 600; }
.srv-consumers .srv-consumers-hint { flex-basis: 100%; margin-top: -2px; color: var(--hb-t2); font-size: 12px; }
.srv-host-facts dd.srv-io { flex-direction: column; align-items: flex-start; gap: 0; }
.srv-io > span { white-space: nowrap; }
.srv-consumers:focus-visible, .srv-host-storages:focus-visible, .srv-hero[tabindex='-1']:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; border-radius: 8px; }
.srv-consumers:focus:not(:focus-visible), .srv-host-storages:focus:not(:focus-visible), .srv-hero[tabindex='-1']:focus:not(:focus-visible) { outline: none; }
.srv-host-storages { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 12px 32px; }
.srv-host-storages > li { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.srv-host-storages small { color: var(--hb-t2); font-size: 13px; font-variant-numeric: tabular-nums; }
.srv-host-storages[data-tone='warn'], .srv-host-storages[data-tone='crit'] { padding-left: 12px; box-shadow: inset 3px 0 0 var(--srv-st-tone); }
.srv-host-storages[data-tone='warn'] { --srv-st-tone: var(--hb-warn); }
.srv-host-storages[data-tone='crit'] { --srv-st-tone: var(--hb-crit); }
.srv-host-storages li[data-tone='warn'] .srv-row-val { color: var(--hb-warn); }
.srv-host-storages li[data-tone='crit'] .srv-row-val { color: var(--hb-crit); }

/* Guests: one tappable row each, stopped ones compact and dimmed at the end. */
.srv-guests { gap: 0; }
.srv-guests > li + li { padding-top: 0; }
.srv-guest { appearance: none; background: none; border: 0; margin: 0 -10px; padding: 12px 10px; width: calc(100% + 20px); min-height: 44px; display: flex; flex-direction: column; gap: 10px; text-align: left; font: inherit; color: inherit; border-radius: 12px; cursor: pointer; min-width: 0; }
.srv-guest:hover { background: color-mix(in srgb, var(--hb-t1) 5%, transparent); }
.srv-guest:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: -2px; }
.srv-guest-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; }
.srv-guest-head b { font-weight: 600; font-size: 15px; overflow-wrap: anywhere; }
.srv-guest-head small, .srv-guest-alloc { color: var(--hb-t2); font-size: 13px; font-variant-numeric: tabular-nums; }
.srv-guest-head .srv-guest-state { margin-left: auto; align-self: center; }
.srv-guest-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px 20px; align-items: end; }
.srv-gm { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.srv-gm > small { color: var(--hb-t2); font-size: 12px; }
.srv-gm-val { font-size: 14px; font-weight: 500; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-gm[data-tone='warn'] .srv-gm-val { color: var(--hb-warn); font-weight: 650; }
.srv-gm[data-tone='crit'] .srv-gm-val { color: var(--hb-crit); font-weight: 650; }
.srv-gm > small { display: flex; align-items: center; gap: 6px; }
.srv-gm-flag { display: inline-flex; align-items: center; gap: 3px; font-weight: 650; }
.srv-gm[data-tone='warn'] .srv-gm-flag { color: var(--hb-warn); }
.srv-gm[data-tone='crit'] .srv-gm-flag { color: var(--hb-crit); }
.srv-guest:focus { scroll-margin: 96px; }
.srv-guests [data-stopped] .srv-guest { padding-block: 8px; opacity: 0.72; }
.srv-guests [data-stopped] .srv-guest-head b { font-weight: 500; }

.srv-guest-dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 14px 24px; margin: 0 0 20px; }
.srv-guest-dl > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.srv-guest-dl dt { color: var(--hb-t2); font-size: 13px; }
.srv-guest-dl dd { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-guest-dl small { color: var(--hb-t2); font-weight: 400; font-size: 13px; }
.srv-guest-dl [data-tone='warn'] dd { color: var(--hb-warn); }
.srv-guest-dl [data-tone='crit'] dd { color: var(--hb-crit); }
.srv-guest-charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 16px 24px; }
.srv-guest-charts section { display: flex; flex-direction: column; min-width: 0; }
.srv-guest-charts h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--hb-t2); }
.srv-guest-state { flex: none; }
/* Guest charts: fixed 0–100 % scale, gridlines at 50/100 %, dot at the live value. */
.srv-pct-trend { min-height: 96px; }
.srv-pct-trend[data-tone='warn'] { color: var(--hb-warn); }
.srv-pct-trend[data-tone='crit'] { color: var(--hb-crit); }
.srv-pct-plot { position: relative; display: block; height: 64px; margin: 0 5px 0 26px; }
.srv-pct-trend svg { width: 100%; height: 64px; display: block; overflow: visible; }
.srv-grid { stroke: var(--hb-t2); stroke-opacity: 0.65; stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.srv-pct-dot { position: absolute; right: -5px; width: 10px; height: 10px; border-radius: 50%; background: currentColor; transform: translateY(-50%); box-shadow: 0 0 0 2px var(--hb-s2); }
.srv-trend small.srv-pct-axis { display: block; position: absolute; inset: 0 auto 0 -26px; width: 22px; pointer-events: none; font-size: 10px; }
.srv-pct-axis > span { position: absolute; right: 0; line-height: 1; transform: translateY(-50%); }
.srv-pct-axis > span:first-child { top: 0; }
.srv-pct-axis > span:last-child { top: 50%; }
.srv-pct-trend b { color: currentColor; font-weight: 650; }
.srv-pct-trend:not([data-tone]) b { color: var(--hb-t1); }
.srv-proxmox-row-head, .srv-proxmox-details { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; overflow-wrap: anywhere; }
.srv-proxmox-details:empty { display: none; }
.srv-proxmox-rows > li + li { border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); padding-top: 12px; }
.srv-proxmox-rows [data-stopped] { color: var(--hb-t2); }
.srv-proxmox-rows [data-stopped] > .srv-proxmox-row-head b { font-weight: 500; color: var(--hb-t2); }
.srv-backup { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 12px 24px; margin: 0; }
.srv-backup > div { min-width: 0; }
.srv-backup dt { color: var(--hb-t2); font-size: 13px; }
.srv-backup dd { margin: 2px 0 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-backup-age { font-weight: 600; }
.srv-backup time { color: var(--hb-t2); font-size: 14px; }
.srv-backup dd[data-ok='true'] { font-weight: 500; }
.srv-backup dd[data-ok='false'] { color: var(--hb-crit); font-weight: 600; }
.srv-panel[data-tone='warn'] [data-testid='server-backup-title'] { color: var(--hb-warn); }
.srv-panel[data-tone='crit'] [data-testid='server-backup-title'] { color: var(--hb-crit); }
.srv-panel[data-tone='warn'] { box-shadow: inset 4px 0 0 var(--hb-warn); }
.srv-panel[data-tone='crit'] { box-shadow: inset 4px 0 0 var(--hb-crit); }
.srv-panel[data-tone='warn'] .srv-backup-age { color: var(--hb-warn); }
.srv-panel[data-tone='crit'] .srv-backup-age { color: var(--hb-crit); }

@media (min-width: 1100px) {
  /* Guests (wide) beside the backup card. */
  .srv-proxmox { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); align-items: start; }
}
@media (max-width: 1100px) {
  .srv-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .srv-columns { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 480px) {
  .srv-meta-procs, .srv-meta-separator { display: none; }
  .srv-meta-nas { flex-direction: column; }
}
@media (max-width: 560px) {
  .srv-hero { padding: 22px 20px; gap: 20px; }
  .srv-hero h2 { font-size: 26px; }
  .srv-rings-group { width: 100%; }
  .srv-rings { width: 100%; justify-content: space-between; gap: 4px; flex-wrap: nowrap; }
  .srv-ring b { font-size: 14px; }
  .srv-ring-long { display: none; }
  .srv-ring-short { display: inline; }
  .srv-tiles { gap: 12px; }
  .srv-tile { padding: 16px 12px; }
  /* Not on the tile: containment would stop it being a subgrid. */
  .srv-tile-head { container-type: inline-size; }
  .srv-value { font-size: clamp(16px, 17cqw, 26px); }
  .srv-sub { font-size: 13px; }
  .srv-cores { display: none; }
  .srv-panel { padding: 18px 16px; }
  .srv-vms > li { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .srv-guest-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .srv-bar i { transition: none !important; }
}

/* ─── Zařízení card (device tiles overview) ─────────────────────────────── */
.srv-devices-card { padding: 20px 24px; display: flex; flex-direction: column; gap: 12px; }
.srv-devices-heading { font-size: 14px; font-weight: 600; color: var(--hb-t2); letter-spacing: 0; margin: 0; }
.srv-device-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.srv-device-tiles--skeleton { gap: 12px; }

/* Device tile — tappable button, ≥44 px, icon-left layout */
.srv-device-tile {
  appearance: none; background: var(--hb-s1, #fff); border: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent));
  border-radius: 12px; padding: 14px 16px; min-height: 44px; display: grid;
  grid-template-columns: auto 1fr auto auto; grid-template-rows: auto auto; gap: 2px 12px;
  align-items: center; text-align: left; font: inherit; color: var(--hb-t1); cursor: pointer;
  min-width: 0; transition: background var(--hb-dur-1, 120ms);
}
.srv-device-tile:hover { background: color-mix(in srgb, var(--hb-t1) 5%, transparent); }
.srv-device-tile:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.srv-device-tile[data-tone='warn'] { border-color: var(--hb-warn); }
.srv-device-tile[data-tone='crit'] { border-color: var(--hb-crit); }
.srv-dt-icon { grid-row: 1 / 3; grid-column: 1; display: flex; align-items: center; }
.srv-dt-body { grid-row: 1; grid-column: 2; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.srv-dt-name { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.srv-dt-role { font-size: 12px; color: var(--hb-t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.srv-dt-status { grid-row: 1; grid-column: 3; align-self: start; }
.srv-dt-chevron { grid-row: 1 / 3; grid-column: 4; display: flex; align-items: center; padding-left: 4px; color: var(--hb-t2); }
.srv-dt-values { grid-row: 2; grid-column: 2 / 4; display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 13px; color: var(--hb-t2); font-variant-numeric: tabular-nums; }
.srv-dt-values span[data-tone='warn'] { color: var(--hb-warn); font-weight: 600; }
.srv-dt-values span[data-tone='crit'] { color: var(--hb-crit); font-weight: 600; }

/* ─── Device section header (above each device's cards) ─────────────────── */
.srv-device-section { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
/* Hairline + 32 px gap above every section except the first */
.srv-device-section + .srv-device-section { margin-top: 20px; padding-top: 32px; border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); }
.srv-section-header {
  display: grid; grid-template-columns: auto 1fr auto; gap: 2px 12px;
  align-items: center; padding: 4px 0; min-width: 0;
}
.srv-section-header--nas { grid-template-columns: auto 1fr auto auto; }
/* Icon aligns with the title row only (item 4) */
.srv-sh-icon { display: flex; align-items: center; grid-row: 1; }
/* Section header icon: 40 px on desktop, 32 px on phone (overridden below) */
.srv-sh-icon svg { width: 40px; height: 40px; }
.srv-sh-name { grid-column: 2; grid-row: 1; align-self: center; font-size: 22px; font-weight: 650; letter-spacing: -0.01em; margin: 0; color: var(--hb-t1); }
.srv-sh-role { grid-column: 2 / -1; grid-row: 2; font-size: 13px; color: var(--hb-t2); margin: 0; }
.srv-sh-meta { font-weight: 400; }
.srv-sh-status { grid-column: 3; grid-row: 1; align-self: center; }
.srv-sh-right { grid-column: 4; grid-row: 1; align-self: center; }
/* Disk I/O one-liner inside Disky a úložiště card */
.srv-disk-io { margin-top: 8px; }
/* Hairline separator between mounts and storages */
.srv-hairline { border: none; border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); margin: 8px 0; }

/* Tablet: 2 tiles per row */
@media (max-width: 1100px) {
  .srv-device-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* Phone: tiles stack full width, icon left, text right */
@media (max-width: 560px) {
  .srv-device-tiles { grid-template-columns: minmax(0, 1fr); }
  .srv-devices-card { padding: 18px 16px; }
  .srv-device-tile { grid-template-columns: auto 1fr auto auto; }
  .srv-dt-icon svg { width: 40px !important; height: 40px !important; }
  /* Section header: smaller icon and tighter spacing on phone */
  .srv-sh-icon svg { width: 32px !important; height: 32px !important; }
  .srv-device-section + .srv-device-section { padding-top: 24px; margin-top: 0; }
  /* NAS section header phone: status pill inline with title (row 1), subtitle row 2, DSM button row 3 (items 3+4) */
  .srv-section-header--nas { grid-template-columns: auto 1fr auto; row-gap: 6px; }
  .srv-section-header--nas .srv-sh-right { grid-column: 2 / -1; grid-row: 3; }
  .srv-section-header--nas .srv-nas-dsm-link { width: 100%; min-height: 44px; }
  /* Guest net metric: ↓/↑ always on separate lines on phone */
  .srv-gm[data-metric='net'] .srv-gm-val { display: flex; flex-direction: column; gap: 1px; }
  .srv-gm[data-metric='net'] .srv-gm-val span { white-space: nowrap; }
}

/* NAS (Synology DSM) */
.srv-nas-section { display: flex; flex-direction: column; gap: 16px; }
.srv-nas-card { gap: 16px; }
.srv-nas-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; min-width: 0; }
.srv-nas-title h3 { margin: 0; }
.srv-nas-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 20px; margin: 0; }
.srv-nas-facts > div { min-width: 0; }
@media (min-width: 561px) {
  .srv-nas-facts { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
.srv-nas-facts dt { color: var(--hb-t2); font-size: 13px; }
.srv-nas-facts dd { margin: 2px 0 0; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-nas-drives { gap: 10px; }
/* Plain crit text on the crit tint stays under 4.5:1 in both themes: deepen it toward the ink. */
.srv-nas-drives > [data-failed] { --srv-crit-ink: color-mix(in srgb, var(--hb-crit) 80%, var(--hb-t1)); padding: 8px 10px; border-radius: 8px; background: var(--hb-crit-s); }
.srv-nas-drives .srv-nas-drive-action { color: var(--srv-crit-ink, var(--hb-crit)); }
.srv-nas-drives > [data-failed] .srv-nas-badge--crit { color: var(--srv-crit-ink); }
.srv-nas-drive-temp { margin-left: 0; }
.srv-nas-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 8px 12px; }
.srv-nas-update { grid-column: 1 / -1; justify-self: start; }
.srv-nas-update[data-blocked] { font-size: 13px; white-space: normal; }
/* DSM update info row: normal-contrast (t1), 13 px, with info glyph (item 2) */
.srv-nas-update-row { display: flex; align-items: center; gap: 5px; color: var(--hb-t1); font-size: 13px; margin: 0; }
.srv-nas-head-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex: none; }
.srv-nas-bar-row { display: flex; align-items: center; gap: 12px; min-width: 0; }
.srv-nas-bar-row > :first-child { flex: 1; min-width: 0; }
.srv-nas-forecast-inline { color: var(--hb-warn); font-weight: 600; font-size: 13px; white-space: nowrap; }
.srv-nas-badge--warn { color: var(--hb-warn); font-size: 13px; font-weight: 650; }
.srv-nas-drives .srv-nas-badge--crit { font-size: 14px; font-weight: 700; }
.srv-nas-warnings { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.srv-nas-warning { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--hb-warn); font-weight: 600; }
.srv-nas-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 650; }
.srv-nas-badge--ok { color: var(--hb-t2); font-weight: 500; }
.srv-nas-badge--crit { color: var(--hb-crit); }
.srv-nas-icon { font-style: normal; }
.srv-nas-note--warn { color: var(--hb-warn); font-weight: 600; }
.srv-nas-trends { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: 8px 20px; }
.srv-nas-trends > .srv-trend { margin-top: 0; }
.srv-nas-chart { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.srv-nas-chart h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--hb-t2); }
@media (max-width: 1050px) {
  .srv-nas-trends { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .srv-nas-trends > :last-child { grid-column: 1 / -1; }
}
/* Cloud backup location (Google Drive): same panel look as the NAS card */
.srv-cloud-section { display: flex; flex-direction: column; gap: 16px; }
.srv-cloud-card { gap: 18px; }
.srv .srv-cloud-status { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.srv-cloud-status li { display: flex; align-items: flex-start; gap: 8px; font-size: 15px; font-weight: 600; line-height: 1.35; color: var(--hb-t1); }
.srv-cloud-status li > svg { flex: none; margin-top: 1px; color: var(--hb-t2); }
.srv-cloud-status li[data-tone='ok'] > svg { color: var(--hb-ok); }
.srv-cloud-status li[data-tone='warn'] > svg { color: var(--hb-warn); }
.srv-cloud-status li[data-tone='crit'] > svg { color: var(--hb-crit); }
.srv-cloud-status li + li { font-weight: 500; }
.srv-cloud-blocks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 40px; }
.srv-cloud-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.srv-cloud-block + .srv-cloud-block { padding-left: 40px; border-left: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); }
.srv-cloud-block h3 { margin: 0; }
.srv-cloud-meter { display: flex; flex-direction: column; gap: 6px; }
.srv-cloud-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 20px; margin: 0; }
.srv-cloud-facts > div { min-width: 0; }
/* No orphan tile: an odd last fact takes the whole row; wide screens use three columns. */
.srv-cloud-facts > div:nth-child(odd):last-child { grid-column: 1 / -1; }
@media (min-width: 1200px) {
  .srv-cloud-facts { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .srv-cloud-facts > div:nth-child(odd):last-child { grid-column: auto; }
}
.srv-cloud-facts dt { color: var(--hb-t2); font-size: 13px; }
.srv-cloud-facts dd { margin: 2px 0 0; display: flex; flex-direction: column; gap: 1px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.srv-cloud-facts dd small { color: var(--hb-t2); font-size: 13px; font-weight: 400; }
.srv-cloud-facts > [data-tone='warn'] dd { color: var(--hb-warn); }
.srv-cloud-facts > [data-tone='crit'] dd { color: var(--hb-crit); }
.srv-cloud-facts > [data-tone] dd small { color: var(--hb-t2); }
.srv-cloud-age { margin: auto 0 0; white-space: normal; }
.srv-cloud-age[data-stale] { color: var(--hb-warn); font-weight: 600; }
.srv-cloud-running { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 14px; font-weight: 600; color: var(--hb-t1); }
.srv-cloud-running svg { color: var(--hb-ac); }
.srv-nas-dsm-link.srv-cloud-link { min-height: 44px; }
@media (max-width: 720px) {
  .srv-cloud-blocks { grid-template-columns: minmax(0, 1fr); }
  .srv-cloud-block + .srv-cloud-block { padding-left: 0; border-left: none; padding-top: 20px; border-top: 1px solid var(--hb-edge, color-mix(in srgb, var(--hb-t1) 10%, transparent)); }
}
.srv-nas-dsm-link { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 6px 12px; border-radius: 8px; min-height: 36px; border: 1.5px solid color-mix(in srgb, var(--hb-ac) 40%, transparent); font-size: 14px; color: var(--hb-ac); text-decoration: none; font-weight: 500; transition: background var(--hb-dur-1, 120ms); }
.srv-nas-dsm-link:hover { text-decoration: none; background: color-mix(in srgb, var(--hb-ac) 8%, transparent); }
.srv-nas-dsm-link:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; border-radius: 8px; }
@media (max-width: 560px) {
  .srv-nas-trends { grid-template-columns: minmax(0, 1fr); }
  .srv-nas-facts > div:nth-child(odd):last-child { grid-column: 1 / -1; }
}
/* Five facts: one row on wide screens, otherwise 3 + 2 with the second row filling the width. */
.srv-nas-facts[data-count='5'] { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.srv-nas-facts[data-count='5'] > div { grid-column: span 2; }
.srv-nas-facts[data-count='5'] > div:nth-child(n + 4) { grid-column: span 3; }
@media (max-width: 560px) {
  .srv-nas-facts[data-count='5'] { column-gap: 12px; }
}
.srv-disk-io > span { white-space: nowrap; }
/* Four facts (uptime lives in the section header): 2 + 2, one row on wide screens. */
.srv-nas-facts[data-count='4'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (min-width: 1200px) {
  .srv-nas-facts[data-count='4'] { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .srv-nas-facts[data-count='5'] { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .srv-nas-facts[data-count='5'] > div, .srv-nas-facts[data-count='5'] > div:nth-child(n + 4) { grid-column: auto; }
}
`;
