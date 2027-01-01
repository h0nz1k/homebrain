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
/* The shell pads every <main>; the page already has its own edge. */
.sp-page .sp-main{display:grid;gap:12px;min-width:0;align-content:start;padding:0}
.sp-main h1{font-size:clamp(26px,4vw,34px);font-weight:700;letter-spacing:-.03em;line-height:1.15}

/* Chips wrap (mockup B): every chip whole, no sideways scrolling; on a phone tighter, so
   the views take two lines. */
.sp-chips{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.sp-chips .hb-chip[data-toggle]{flex:none;min-height:44px;padding:0 14px;gap:7px}
.sp-chips .hb-diet-icon{width:22px;height:22px;background:none}
.sp-chips .hb-soy-icon{display:block}
/* Shops, then the leaflet status; one line where both fit. */
.sp-sources{display:grid;gap:inherit;min-width:0}
.sp-chips .hb-chip[aria-pressed=false]{background:var(--hb-s1);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hb-t1) 18%,transparent)}
.sp-chip-count{font-variant-numeric:tabular-nums;font-weight:500;opacity:.78}

.sp-chips .hb-chip[aria-pressed=true] .sp-chip-count{opacity:1}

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
/* Inline, not inline-flex: a flex pair takes its baseline from the icon and rode above the text.
   inline-grid also undoes .hb-svg-icon's display:block, which put the soy icon on its own line. */
.sp-legend .hb-diet-icon,.sp-legend .hb-soy-icon{display:inline-grid;width:20px;height:20px;margin-right:4px;vertical-align:-5px}
.sp-legend-pair{white-space:nowrap}
/* The soy pod sits in the same warm tile as in the rows; the glyph itself keeps its own size. */
.sp-legend .hb-diet-soy .hb-soy-icon{display:block;width:16px;height:16px;margin:0}

.sp-results-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:8px}
.sp-results-head h2{font-size:20px;letter-spacing:-.02em;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sp-total{font-size:14px;font-weight:500;color:var(--hb-t2);letter-spacing:0}
.sp-sort{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--hb-t2)}
.sp-sort select{appearance:none;min-height:44px;padding:0 34px 0 14px;border:1px solid var(--sp-field-edge);border-radius:22px;color:var(--hb-t1);font:inherit;font-size:14px;
 background:var(--hb-s1) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23808894' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E") no-repeat right 12px center}
.sp-sort select:focus-visible{outline:2px solid var(--hb-ac);outline-offset:1px}
@container sp-page (max-width:519px){
 .sp-page .sp-main{gap:10px}
 .sp-page .sp-results{padding-inline:14px}
 .sp-chips{gap:8px 6px}
 .sp-chips .hb-chip[data-toggle]{padding:0 10px;gap:5px}
 .sp-results-head{margin-top:0}
}
/* Phone: „Řadit“ only for screen readers, so the heading and the select share one line. */
@container sp-page (max-width:519px){
 .sp-sort>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
}

.sp-results{container:hb-diet-host/inline-size;padding:4px 16px 8px;min-width:0}
.sp-results[aria-busy=true]{opacity:.6;transition:opacity var(--hb-dur-base)}
.sp-group+.sp-group{border-top:2px solid color-mix(in srgb,var(--hb-t1) 16%,transparent);margin-top:14px;padding-top:10px}
.sp-group-title{padding:14px 0 4px;font-size:18px;letter-spacing:-.01em;font-weight:700;color:var(--hb-t1)}
.sp-rows{margin:0;padding:0;list-style:none}
.sp-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:14px 0;align-items:start}
/* Price and button stacked: the button keeps one gap under the price whatever the row height. */
.sp-row-side{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.sp-row+.sp-row{border-top:1px solid var(--sp-hair)}
.sp-row-main{display:grid;gap:3px;min-width:0}
.sp-row-name{margin:0;font-size:15px;font-weight:650;line-height:1.3;overflow-wrap:anywhere}
.sp-name-tail{white-space:nowrap}
.sp-marks{display:inline-flex;align-items:center;justify-content:center;position:relative;margin:-13px -8px;padding:13px 8px;border:0;background:none;color:inherit;cursor:pointer;vertical-align:middle;min-width:44px;min-height:44px;box-sizing:border-box}
.sp-marks:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px;border-radius:6px}
.sp-marks .hb-diet-inline{margin-left:4px}
.sp-row-max{white-space:nowrap}
/* #303: the name (with its icons) opens the detail; a quiet underline says so, no new column. */
.sp-row-open{display:inline;margin:-6px 0;padding:6px 0;border:0;background:none;font:inherit;line-height:inherit;color:inherit;text-align:left;cursor:pointer;text-decoration:underline 1px color-mix(in srgb,var(--hb-t1) 28%,transparent);text-underline-offset:3px;-webkit-tap-highlight-color:transparent}
.sp-row-open:hover{text-decoration-color:currentColor}
.sp-row-open:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px;border-radius:4px}
.sp-marks[data-plain]{cursor:inherit}
.sp-row-detail[data-opens]{cursor:pointer}
/* Shop logo on a small light plate of a fixed size: readable in the dark theme, no jump. */
.sp-shop{display:inline-flex;align-items:center;gap:6px;max-width:100%;vertical-align:top}
.sp-shop-logo{flex:none;display:inline-flex;box-sizing:border-box;width:36px;height:20px;margin-block:-1px;padding:2px 3px;border-radius:5px;background:#fff;box-shadow:inset 0 0 0 1px rgb(0 0 0/.1)}
.sp-shop-logo[hidden]{display:none}
.sp-shop-logo img{display:block;width:100%;height:100%;object-fit:contain}
.sp-shop[data-size=detail] .sp-shop-logo{width:50px;height:28px;margin-block:0;padding:3px 4px;border-radius:6px}
/* Offer detail sheet. */
.sp-od{display:grid;gap:6px;min-width:0;outline:none}
/* The sheet's title is screen-reader only, so its header would be an empty 44 px row. Without a
   picture the header takes no height and the close button sits beside the first line(s), which
   keep clear of it; its right edge lines up with the content. */
.hb-sheet:has(> .hb-sheet-body > .sp-od) .hb-sheet-close{margin-right:0}
.hb-sheet:has(> .hb-sheet-body > .sp-od):not(:has(.sp-pic)) .hb-sheet-head{height:0;margin-bottom:calc(-1 * var(--hb-sp-4))}
.hb-sheet:has(> .hb-sheet-body > .sp-od):not(:has(.sp-pic)) .hb-sheet-close{position:relative;z-index:1}
.sp-od:not(:has(.sp-pic)) > .sp-od-name{padding-right:56px}
.sp-pic{display:grid;gap:6px;margin:0 0 8px}
.sp-pic figcaption,.sp-pic-error{font-size:13px;line-height:1.4;color:var(--hb-t2)}
.sp-page .sp-pic-error{margin-top:4px}
.sp-pic-frame{--sp-pic-h:220px;position:relative;display:flex;align-items:center;justify-content:center;height:var(--sp-pic-h);overflow:hidden;border-radius:12px;background:#fff;box-shadow:inset 0 0 0 1px rgb(0 0 0/.08)}
/* Zoomed: taller than the cut-out, yet „Na seznam“ stays on screen in the 92dvh phone sheet. */
.sp-pic[data-zoom] .sp-pic-frame{--sp-pic-h:clamp(260px,44vh,400px)}
.sp-pic-wait{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgb(0 0 0/.16);pointer-events:none}
.sp-pic[data-state=loading] .sp-pic-img{opacity:0}
.sp-pic[data-kind=product] .sp-pic-img{display:block;box-sizing:border-box;width:100%;height:100%;padding:10px;object-fit:contain}
.sp-pic-zoom{display:flex;align-items:center;justify-content:center;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:inherit;background:none;cursor:zoom-in}
.sp-pic[data-zoom] .sp-pic-zoom{cursor:zoom-out}
.sp-pic-zoom:focus-visible{outline:2px solid var(--hb-ac);outline-offset:-2px}
.sp-pic-crop{position:relative;display:block;width:100%;height:100%;overflow:hidden}
/* The cut-out keeps 8 px of plate on every side, clear of the frame's hairline. */
.sp-pic-crop[style]{width:min(100% - 16px,calc((var(--sp-pic-h) - 16px) * var(--sp-crop-r)));height:auto;aspect-ratio:var(--sp-crop-r)}
.sp-pic[data-kind=leaflet] .sp-pic-img{position:absolute;left:0;top:0;width:100%;max-width:none;height:auto}
.sp-pic-mark{position:absolute;box-sizing:border-box;border:2px solid var(--hb-ac);border-radius:4px;box-shadow:0 0 0 100vmax rgb(255 255 255/.4);pointer-events:none}
.sp-od-name{font-size:18px;font-weight:700;line-height:1.3;color:var(--hb-t1);overflow-wrap:anywhere}
/* .hb-sheet-body sets the secondary grey; the price line is primary text like the name. */
.sp-od-price{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--hb-t1)}
.sp-od-price strong{font-size:24px;font-weight:700;color:var(--hb-t1);font-variant-numeric:tabular-nums;white-space:nowrap}
.sp-od-nocard{font-size:14px;color:var(--hb-t2);font-variant-numeric:tabular-nums}
.sp-od-detail,.sp-od-when{font-size:14px;line-height:1.4;color:var(--hb-t2);overflow-wrap:anywhere}
.sp-od-when.sp-row-later{color:var(--hb-t1)}
.sp-od-when .hb-svg-icon{display:inline-block;width:16px;height:16px;margin-right:4px;vertical-align:-3px}
.sp-od-shop{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:4px;font-size:15px;font-weight:600;line-height:28px;color:var(--hb-t1)}
.sp-od-shop .sp-row-source{font-size:13px;font-weight:400;color:var(--hb-t2)}
.sp-od-usual{font-size:14px;font-weight:600;line-height:1.4;color:color-mix(in oklch,var(--hb-ok) 70%,var(--hb-t1))}
.sp-page .sp-od-marks{margin-top:8px;padding-top:12px;border-top:1px solid var(--sp-hair);font-size:14px;line-height:1.45}
.sp-od-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin-top:12px}
.sp-od-link{display:inline-flex;align-items:center;min-height:44px;font-weight:600;color:var(--hb-ac);text-underline-offset:3px}
@media (min-width:600px){.sp-pic-frame{--sp-pic-h:260px}.sp-pic[data-zoom] .sp-pic-frame{--sp-pic-h:clamp(300px,44vh,400px)}}
.sp-soy-note{font-size:13px;line-height:1.45;color:var(--hb-t2)}
.sp-marks-sheet{display:grid;gap:8px;outline:none;color:var(--hb-t1)}
/* MarksDetails: each symbol line starts with the same icon as the row, no bullets. */
.sp-marks-lines{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.sp-marks-lines li{display:flex;align-items:center;gap:8px}
.sp-marks-lines .hb-diet-inline{margin-left:0;vertical-align:0}
.sp-marks-note{font-size:13px;font-weight:400;line-height:1.4;color:var(--hb-t2)}
.sp-row-detail{font-size:13px;color:var(--hb-t2);overflow-wrap:anywhere}
.sp-row-detail .sp-dots>*{white-space:normal;min-width:0}
/* „a · b · c“ that wraps between parts; the dot at a line start is clipped away. */
.sp-page .sp-dots{display:flex;flex-wrap:wrap;min-width:0;margin-left:-14px;clip-path:inset(-4px -4px -4px 14px)}
.sp-dots>*{position:relative;padding-left:14px;white-space:nowrap}
.sp-dots>*::before{content:'·';content:'·' / '';position:absolute;left:0;width:14px;text-align:center}
/* Shop with validity, and the saving: under the product on a phone, their own column on wide rows. */
.sp-row-info,.sp-row-facts{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;min-width:0;align-content:start}
.sp-row-meta{font-size:13px;line-height:1.4;color:var(--hb-t2)}
.sp-row-meta strong{color:var(--hb-t1);font-weight:600}
.sp-row-when .hb-svg-icon{display:inline-block;width:14px;height:14px;margin-right:4px;vertical-align:-2px}
.sp-row-when[data-soon]{font-weight:650;color:color-mix(in oklch,var(--hb-warn) 74%,var(--hb-t1))}
.sp-row-later{font-weight:600;color:var(--hb-t1)}
.sp-row-onlist .hb-svg-icon{display:inline-block;flex:none}
.sp-row-usual{display:flex;align-items:flex-start;gap:6px;font-size:13px;font-weight:600;line-height:1.4;color:color-mix(in oklch,var(--hb-ok) 70%,var(--hb-t1))}
.sp-row-before{font-weight:400;color:var(--hb-t2)}
/* .sp-page p{margin:0} would win over a single class: the 3 px row gap + 3 px = 6 px. */
.sp-page .sp-row-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:3px}
.sp-tag{font-size:13px}
/* A long note wraps inside its column; it must never widen the product over the shop. */
.sp-row-tags .sp-tag{flex:0 1 auto;min-width:0;max-width:100%;border-radius:12px;white-space:normal}
.sp-row-price{display:grid;justify-items:end;gap:3px;text-align:right}
.sp-row-price strong{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.sp-row-cond{display:contents}
.sp-row-card{padding:1px 8px;border-radius:9px;background:color-mix(in srgb,var(--hb-t1) 10%,transparent);font-size:13px;font-weight:650;color:var(--hb-t1);line-height:1.3;white-space:nowrap}
.sp-row-unit{white-space:nowrap;font-variant-numeric:tabular-nums}
.sp-row-nocard{font-size:13px;color:var(--hb-t2);line-height:1.3;white-space:nowrap;font-variant-numeric:tabular-nums}
.sp-add.hb-btn{color:var(--hb-sel-ink);background:transparent;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hb-t1) 22%,transparent)}
/* 34 px drawn, 44 px to touch. */
.sp-add.hb-btn{position:relative;overflow:visible;height:34px;min-height:34px;font-size:14px}
.sp-add.hb-btn::after{content:'';position:absolute;inset:-5px 0}
.sp-add.hb-btn:hover{background:var(--hb-sel)}
.sp-row-onlist{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;font-size:13px;font-weight:600;white-space:nowrap;color:color-mix(in oklch,var(--hb-ok) 70%,var(--hb-t1))}

/* Phones: only the number limits the name; „s kartou“ and „bez karty“ stand beside the details,
   the button level with the shop. The middle track lets them be wider than the number. */
@container hb-diet-host (max-width:599px){
 .sp-row{grid-template-columns:minmax(0,1fr) auto auto;gap:3px 0;padding:12px 0;align-items:start}
 .sp-row-main,.sp-row-info,.sp-row-side,.sp-row-price{display:contents}
 .sp-row-name{grid-area:1/1/2/3;padding-right:12px}
 .sp-row-price strong{grid-area:1/3/2/4;justify-self:end}
 .sp-row-detail{grid-area:2/1/3/4}
 .sp-row-cond{grid-area:2/2/4/4;display:grid;gap:3px;justify-items:end;align-content:start}
 .sp-row:has(.sp-row-cond) .sp-row-detail{grid-column:1/2;padding-right:6px}
 .sp-row-facts{grid-area:4/1/5/2;align-self:center;padding-right:10px}
 .sp-row-action{grid-area:4/2/5/4;justify-self:end;align-self:center;margin-top:3px}
 .sp-row-tags .hb-pill{padding-inline:8px}
 .sp-add.hb-btn{padding-inline:10px 12px;gap:4px;font-size:13px}
}
@container hb-diet-host (min-width:600px){
 .sp-row{grid-template-columns:minmax(0,1fr) 144px;gap:20px}
 .sp-row-main{grid-template-columns:minmax(0,1fr) 270px;gap:20px}
}
/* Room for the button beside the price: shorter rows. The button column fits „+ Na seznam“. */
@container hb-diet-host (min-width:700px){
 .sp-row{grid-template-columns:minmax(0,1fr) 270px;gap:16px;padding:14px 0 12px;align-items:start}
 .sp-row-main{grid-template-columns:minmax(0,1fr) 210px;gap:16px;align-items:start}
 .sp-row-side{display:grid;grid-template-columns:minmax(0,1fr) 142px;gap:12px;align-items:start}
 .sp-row-action{display:grid;justify-items:stretch;margin-top:-6px}
 .sp-row-onlist{justify-content:flex-start;padding-left:18px}
}
/* „s kartou“ beside the number. */
@container hb-diet-host (min-width:820px){
 .sp-row{grid-template-columns:minmax(0,1fr) 316px}
 .sp-row-main{grid-template-columns:minmax(0,1fr) 264px}
 .sp-row-side{gap:16px}
 .sp-row-price{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:3px 8px}
 .sp-row-price strong{order:1;line-height:1.2}
 .sp-row-nocard{order:2;flex:0 0 100%}
}
.sp-empty{display:grid;justify-items:center;gap:8px;padding:32px 16px;text-align:center;color:var(--hb-t2)}
.sp-empty h2,.sp-empty h3{font-size:17px;color:var(--hb-t1)}
.sp-more{display:grid;justify-items:center;gap:8px;padding:8px 0;font-size:13px;color:var(--hb-t2)}

.sp-panel{display:none}
.sp-panel h2{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:17px;margin-bottom:8px}
.sp-panel-body{min-height:0}
.sp-panel-count{font-size:13px;font-weight:500;color:var(--hb-t2)}
.sp-list-add,.sp-list-edit{display:flex;gap:8px;align-items:center}
.sp-list-edit{flex:1;min-width:0;flex-wrap:wrap;padding-bottom:6px}
.sp-list-add input,.sp-list-edit input{flex:1;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--sp-field-edge);border-radius:12px;font:inherit;font-size:16px;background:var(--hb-s1);color:var(--hb-t1)}
.sp-list-edit input{flex:1 0 100%;box-sizing:border-box}
/* The form wraps on its own, so Uložit / Zrušit start under the input, not under the handle. */
.sp-list-edit-actions{display:flex;gap:8px;flex:1 0 100%}
.sp-list-items li:has(> .sp-list-edit){align-items:flex-start}
.sp-list-add button,.sp-list-edit button,.sp-list-sort button,.sp-list-clear,.sp-list-nudge button,.sp-list-confirm button,.sp-list-undo button{min-height:44px;padding:0 12px;border:0;border-radius:12px;background:var(--hb-sel);color:var(--hb-t1);font:inherit;cursor:pointer}
.sp-list-sort{display:flex;gap:8px;margin:8px 0}
.sp-list-sort button[aria-pressed=true],.sp-list-edit .sp-list-save{background:var(--hb-ac);color:var(--hb-ac-ink,#fff)}
.sp-list-items{display:grid;margin:0;padding:0;list-style:none;min-width:0}
.sp-list-items li{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;max-width:100%;min-height:44px;padding:4px 0;overflow-wrap:anywhere}
/* Inline flow. Chrome breaks before an inline-flex button unless the box right before it is
   nowrap: the last characters of the name are nowrap, its head (.sp-list-head) wraps anywhere.
   So the end of the name and the icon button wrap together and stay siblings. */
.sp-list-text{display:block;min-width:0;flex:1;white-space:nowrap;line-height:1.4}
.sp-list-name{display:inline;padding:12px 0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.sp-list-head{white-space:normal}
.sp-list-name[aria-disabled=true]{cursor:default;opacity:.6}
.sp-list-items li+li{border-top:1px solid var(--sp-hair)}
.sp-list-check{display:grid;place-items:center;width:44px;height:44px;flex:none}
.sp-list-check input{width:20px;height:20px}
.sp-list-handle,.sp-list-bin{display:grid;place-items:center;width:44px;height:44px;flex:none;border:0;background:none;color:var(--hb-t2);cursor:pointer}
.sp-list-handle{touch-action:none;cursor:grab}
/* Dragging: the held row lifts and follows the finger, the others glide out of its way. */
.sp-list-items[data-sorting]{user-select:none;-webkit-user-select:none}
.sp-list-items[data-sorting]>li{transform:translateY(var(--sp-shift,0px));transition:transform var(--hb-dur-fast) var(--hb-ease-out)}
.sp-list-items>li[data-held]{position:relative;z-index:1;border-radius:12px;background:var(--hb-s1);box-shadow:0 0 0 1px var(--hb-ac),0 8px 20px rgb(0 0 0/.28)}
.sp-list-items[data-sorting=held]>li[data-held]{transition:none}
.sp-list-items[data-sorting=held] .sp-list-handle{cursor:grabbing}
/* Grip at the handle's right edge, no row gap after it: still two 44 px targets, closer together. */
.sp-list-handle{justify-items:end;box-sizing:border-box;padding:0 2px 0 0}
.sp-list-handle+.sp-list-check{margin-left:-6px}
.sp-list-nudge,.sp-list-error,.sp-list-undo,.sp-list-confirm{flex:1 0 100%;font-size:13px}
.sp-list-error{color:var(--hb-crit)}
.sp-list-new{background:color-mix(in srgb,var(--hb-ac) 12%,transparent)}
.sp-list-done{margin-top:8px}
.sp-list-done summary{min-height:44px;display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none;width:fit-content}
.sp-list-done summary::-webkit-details-marker{display:none}
.sp-list-done summary>.hb-svg-icon{color:var(--hb-t2);transition:transform var(--hb-dur-fast) var(--hb-ease-out)}
.sp-list-done[open] summary>.hb-svg-icon{transform:rotate(90deg)}
.sp-list-done summary:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px;border-radius:6px}
.sp-list-note{font-size:13px;line-height:1.5;color:var(--hb-t2)}
.sp-sheet-body{display:grid;gap:8px;outline:none}

.sp-bar{position:fixed;z-index:20;bottom:calc(12px + env(safe-area-inset-bottom,0px));
 inset-inline:16px;display:flex;align-items:center;gap:12px;
 min-height:60px;padding:8px 14px;border:1px solid color-mix(in srgb,var(--hb-t1) 22%,transparent);border-radius:18px;
 background:var(--hb-s2);box-shadow:0 8px 28px rgb(0 0 0 / 22%);color:var(--hb-t1);
 font:inherit;text-align:left;cursor:pointer}
.sp-bar:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px}
.sp-bar-text{display:grid;flex:1;min-width:0}
.sp-bar-text strong{font-size:15px}
.sp-bar-text span{font-size:13px;color:var(--hb-t2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sp-bar-count{display:grid;place-items:center;min-width:28px;height:28px;padding:0 6px;border-radius:14px;background:color-mix(in srgb,var(--hb-t1) 12%,transparent);color:var(--hb-t1);font-weight:700;font-variant-numeric:tabular-nums}

/* Phone: docked to the bottom edge, no strip of the list under it. */
@media (max-width:599px){
 .sp-bar{inset-inline:0;bottom:0;background:var(--hb-s2);border-width:1px 0 0;border-color:color-mix(in srgb,var(--hb-t1) 22%,transparent);border-radius:18px 18px 0 0;
  padding:8px 16px calc(8px + env(safe-area-inset-bottom,0px))}
}
@container sp-page (min-width:700px){
 .sp-sources{display:flex;flex-wrap:wrap;gap:4px 20px}
 .sp-sources .sp-leaflets{flex:1 1 300px}
}
@container sp-page (min-width:900px){
 .sp-layout{grid-template-columns:minmax(0,1fr) 300px;align-items:start;padding-bottom:24px}
 /* Shorter than the viewport: at the end of the page sticky pushes the panel up, and
    this gap keeps the heading below the top bar. min-height:0 lets max-height win. */
 .sp-panel{display:flex;flex-direction:column;position:sticky;top:calc(var(--hb-topbar-height,56px) + 16px);padding:16px;border:1px solid var(--hb-b1);
  border-radius:var(--hb-radius-card,16px);background:var(--hb-s1);box-shadow:var(--hb-card-shadow,none);
  min-height:0;max-height:calc(100vh - var(--hb-topbar-height,56px) - 72px);overflow:clip}
 .sp-panel-body{overflow:auto;flex:1;min-height:0;min-width:0}
 .sp-bar{display:none}
}
@media (prefers-reduced-motion:reduce){
 .sp-list-items[data-sorting]>li{transition:none}
 .sp-results[aria-busy=true],.sp-leaflets summary>.hb-svg-icon:last-child,.sp-list-done summary>.hb-svg-icon{transition:none}
}
`;
