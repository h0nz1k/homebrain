/**
 * Layout of the Nákupy page (#291). Shared pieces (Chip, Button, Card, Sheet, SearchField,
 * DietSymbols) keep their own look from `@homebrain/ui`; this only places them.
 * Breakpoint: the page container (not the viewport, the HA sidebar takes width) from 900 px
 * shows the list as a sticky panel, below that as a fixed bottom bar with a sheet.
 */
export const shoppingStyles = `
.sp-page{container:sp-page/inline-size;min-width:0;color:var(--hb-t1);font-size:14px;
 --sp-hair:color-mix(in srgb,var(--hb-t1) 8%,transparent);
 --sp-field-edge:color-mix(in srgb,var(--hb-t3) 80%,var(--hb-s1))}
.sp-page h1,.sp-page h2,.sp-page h3,.sp-page p{margin:0}
.sp-layout{display:grid;gap:24px;max-width:1240px;margin-inline:auto;min-width:0;
 padding-bottom:calc(104px + env(safe-area-inset-bottom,0px))}
.sp-main{display:grid;gap:12px;min-width:0;align-content:start}
.sp-main h1{font-size:clamp(26px,4vw,34px);font-weight:700;letter-spacing:-.03em;line-height:1.15}

/* Chips wrap (mockup B): every chip whole, no sideways scrolling. */
.sp-chips{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.sp-chips .hb-chip[data-toggle]{flex:none;min-height:44px;padding:0 14px;gap:7px}
.sp-chips .hb-diet-icon{width:22px;height:22px;background:none}
.sp-chip-count{font-variant-numeric:tabular-nums;font-weight:500;opacity:.78}

.sp-leaflets{font-size:13px;color:var(--hb-t2)}
.sp-leaflets summary{display:flex;align-items:center;gap:8px;line-height:1.4;min-height:44px;cursor:pointer;list-style:none;width:fit-content;max-width:100%}
.sp-leaflets summary::-webkit-details-marker{display:none}
.sp-leaflets summary>.hb-svg-icon:last-child{transition:transform var(--hb-dur-fast) var(--hb-ease-out)}
.sp-leaflets[open] summary>.hb-svg-icon:last-child{transform:rotate(90deg)}
.sp-leaflets summary:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px;border-radius:6px}
.sp-leaflets[data-tone=warn] summary{color:color-mix(in oklch,var(--hb-warn) 62%,var(--hb-t1));font-weight:600}
.sp-leaflets ul{display:grid;gap:6px;margin:0 0 4px;padding:0 0 0 26px;list-style:none}
.sp-leaflets li{display:flex;flex-wrap:wrap;gap:2px 8px;line-height:1.45}
.sp-leaflets li strong{color:var(--hb-t1)}

.sp-legend{font-size:13px;line-height:1.45;color:var(--hb-t2);text-wrap:pretty}
.sp-legend .hb-diet-icon{width:20px;height:20px;vertical-align:-5px}

.sp-results-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:8px}
.sp-results-head h2{font-size:20px;letter-spacing:-.02em;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sp-total{font-size:14px;font-weight:500;color:var(--hb-t2);letter-spacing:0}
.sp-sort{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--hb-t2)}
.sp-sort select{min-height:44px;padding:0 12px;border:1px solid var(--sp-field-edge);border-radius:10px;background:var(--hb-s1);color:var(--hb-t1);font:inherit;font-size:14px}
.sp-sort select:focus-visible{outline:2px solid var(--hb-ac);outline-offset:1px}
/* Phone: „Řadit“ only for screen readers, so the heading and the select share one line. */
@container sp-page (max-width:519px){
 .sp-sort>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
}

.sp-results{container:hb-diet-host/inline-size;padding:4px 16px 8px;min-width:0}
.sp-results[aria-busy=true]{opacity:.6;transition:opacity var(--hb-dur-base)}
.sp-group+.sp-group{border-top:1px solid var(--sp-hair);margin-top:4px}
.sp-group-title{padding:14px 0 2px;font-size:13px;font-weight:650;color:var(--hb-t2)}
.sp-rows{margin:0;padding:0;list-style:none}
.sp-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:14px 0;align-items:start}
/* Price and button stacked: the button keeps one gap under the price whatever the row height. */
.sp-row-side{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.sp-row+.sp-row{border-top:1px solid var(--sp-hair)}
.sp-row-main{display:grid;gap:3px;min-width:0}
.sp-row-name{font-size:15px;font-weight:650;line-height:1.3;overflow-wrap:anywhere}
.sp-row-detail{font-size:13px;color:var(--hb-t2);overflow-wrap:anywhere}
.sp-row-detail .sp-dots>*{white-space:normal;min-width:0}
/* „a · b · c“ that wraps between parts; the dot at a line start is clipped away. */
.sp-page .sp-dots{display:flex;flex-wrap:wrap;min-width:0;margin-left:-14px;clip-path:inset(0 0 0 14px)}
.sp-dots>*{position:relative;padding-left:14px;white-space:nowrap}
.sp-dots>*::before{content:'·';content:'·' / '';position:absolute;left:0;width:14px;text-align:center}
.sp-row-meta{font-size:13px;color:var(--hb-t2)}
.sp-row-meta strong{color:var(--hb-t1);font-weight:600}
.sp-row-when{display:flex;align-items:center;gap:4px;font-size:13px;color:var(--hb-t2)}
.sp-row-later{font-weight:600;color:color-mix(in oklch,var(--hb-warn) 62%,var(--hb-t1))}
.sp-row-later .hb-svg-icon,.sp-row-usual .hb-svg-icon,.sp-row-onlist .hb-svg-icon{display:inline-block;flex:none}
.sp-row-usual{display:flex;align-items:flex-start;gap:6px;font-size:13px;font-weight:600;line-height:1.35;color:color-mix(in oklch,var(--hb-ok) 70%,var(--hb-t1))}
.sp-row-usual .hb-svg-icon{margin-top:1px}
/* .sp-page p{margin:0} would win over a single class: the 3 px row gap + 3 px = 6 px. */
.sp-page .sp-row-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:3px}
.sp-tag{font-size:13px}
.sp-row-price{display:grid;justify-items:end;gap:2px;text-align:right}
.sp-row-price strong{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.sp-row-card{font-size:13px;font-weight:600;color:var(--hb-t2);line-height:1.3;white-space:nowrap}
.sp-row-nocard{font-size:13px;color:var(--hb-t2);line-height:1.3;white-space:nowrap;font-variant-numeric:tabular-nums}
.sp-add.hb-btn{color:var(--hb-sel-ink);background:var(--hb-sel)}
.sp-row-onlist{display:inline-flex;align-items:center;gap:6px;min-height:44px;font-size:13px;font-weight:600;white-space:nowrap;color:color-mix(in oklch,var(--hb-ok) 70%,var(--hb-t1))}

/* Narrow rows (phones): same two columns, the button stays under the price on the right. */
@container hb-diet-host (max-width:519px){
 .sp-row{gap:6px 10px}
 .sp-add.hb-btn{padding-inline:10px 12px;gap:4px}
}
.sp-empty{display:grid;justify-items:center;gap:8px;padding:32px 16px;text-align:center;color:var(--hb-t2)}
.sp-empty h2,.sp-empty h3{font-size:17px;color:var(--hb-t1)}
.sp-more{display:grid;justify-items:center;gap:8px;padding:8px 0;font-size:13px;color:var(--hb-t2)}

.sp-panel{display:none}
.sp-panel h2{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:17px;margin-bottom:8px}
.sp-panel-count{font-size:13px;font-weight:500;color:var(--hb-t2)}
.sp-list-items{display:grid;margin:0;padding:0;list-style:none}
.sp-list-items li{display:flex;align-items:center;gap:10px;min-height:40px;padding:6px 0;overflow-wrap:anywhere}
.sp-list-text{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}
.sp-list-items li+li{border-top:1px solid var(--sp-hair)}
.sp-list-dot{width:6px;height:6px;margin-inline:9px;border-radius:50%;background:var(--hb-t3);flex:none}
.sp-list-note{font-size:13px;line-height:1.5;color:var(--hb-t2)}
.sp-sheet-body{display:grid;gap:8px;outline:none}

.sp-bar{position:fixed;z-index:20;bottom:calc(12px + env(safe-area-inset-bottom,0px));
 inset-inline:max(12px,calc((100vw - 640px) / 2));display:flex;align-items:center;gap:12px;
 min-height:60px;padding:8px 14px;border:1px solid var(--hb-b2);border-radius:18px;
 background:color-mix(in srgb,var(--hb-s1) 92%,transparent);backdrop-filter:blur(16px);
 -webkit-backdrop-filter:blur(16px);box-shadow:0 8px 28px rgb(0 0 0 / 22%);color:var(--hb-t1);
 font:inherit;text-align:left;cursor:pointer}
.sp-bar:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px}
.sp-bar-text{display:grid;flex:1;min-width:0}
.sp-bar-text strong{font-size:15px}
.sp-bar-text span{font-size:13px;color:var(--hb-t2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sp-bar-count{display:grid;place-items:center;min-width:28px;height:28px;padding:0 6px;border-radius:14px;background:var(--hb-ac-solid);color:#fff;font-weight:700;font-variant-numeric:tabular-nums}

@container sp-page (min-width:900px){
 .sp-layout{grid-template-columns:minmax(0,1fr) 300px;align-items:start;padding-bottom:24px}
 .sp-panel{display:block;position:sticky;top:16px;padding:16px;border:1px solid var(--hb-b1);
  border-radius:var(--hb-radius-card,16px);background:var(--hb-s1);box-shadow:var(--hb-card-shadow,none);
  max-height:calc(100vh - 32px);overflow:auto}
 .sp-bar{display:none}
}
@media (prefers-reduced-motion:reduce){
 .sp-results[aria-busy=true],.sp-leaflets summary>.hb-svg-icon:last-child{transition:none}
}
`;
