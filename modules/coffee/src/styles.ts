import { disclosureStripStyles } from '@homebrain/ui';

/** Coffee panel and portal styles inherit the HomeBrain shell's light and dark tokens. */
export const coffeeStyles = `
.cf-page,.cf-sheet{font-size:14px;color:var(--hb-t1)}
.cf-page{display:grid;gap:16px;max-width:1320px;margin-inline:auto;min-width:0}
.cf-page h1,.cf-page h2,.cf-sheet h3{margin:0;line-height:1.15;overflow-wrap:anywhere}
.cf-page h1{font-size:clamp(28px,4vw,40px);font-weight:690;letter-spacing:-.04em}
.cf-page h2{font-size:19px;letter-spacing:-.02em}
.cf-page p,.cf-sheet p{margin:0;line-height:1.5;overflow-wrap:anywhere}
.cf-heading,.cf-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.cf-page button,.cf-sheet button,.cf-page input,.cf-sheet input,.cf-page select,.cf-sheet select,.cf-page textarea,.cf-sheet textarea,.cf-file,.cf-page summary,.cf-sheet summary{
 min-height:44px;font:inherit;color:inherit;box-sizing:border-box
}
.cf-page button,.cf-sheet button,.cf-file{
 border:1px solid var(--hb-b2);border-radius:11px;background:var(--hb-s2);
 padding:8px 13px;font-weight:580;cursor:pointer;line-height:1.25
}
.cf-page button:hover,.cf-sheet button:hover,.cf-file:hover{background:var(--hb-s3)}
.cf-page button:disabled,.cf-sheet button:disabled{opacity:.55;cursor:default}
.cf-page button:focus-visible,.cf-sheet button:focus-visible,.cf-file:focus-within,
.cf-page summary:focus-visible,.cf-sheet summary:focus-visible{outline:2px solid var(--hb-ac);outline-offset:3px}
.cf-page .cf-primary,.cf-sheet .cf-primary{border-color:transparent;background:var(--hb-ac-solid);color:#fff}
.cf-page .cf-primary:hover,.cf-sheet .cf-primary:hover{background:var(--hb-ac-solid-hover)}
/* Field edge: 80 % of --hb-t3 over the field fill keeps ≥ 3:1 against --hb-s1, --hb-s2 and --hb-bg in both themes. */
.cf-page,.cf-sheet{--cf-field-edge:color-mix(in srgb,var(--hb-t3) 80%,var(--hb-s1))}
.cf-page input,.cf-sheet input,.cf-page select,.cf-sheet select,.cf-page textarea,.cf-sheet textarea{
 width:100%;min-width:0;border:1px solid var(--cf-field-edge);border-radius:9px;background:var(--hb-s1);padding:8px 10px
}
.cf-page textarea,.cf-sheet textarea{display:block;resize:vertical;line-height:1.45}
.cf-page input:focus,.cf-sheet input:focus,.cf-page select:focus,.cf-sheet select:focus,.cf-page textarea:focus,.cf-sheet textarea:focus{outline:2px solid var(--hb-ac);outline-offset:1px}
.cf-page input::placeholder,.cf-sheet input::placeholder{color:var(--hb-t2);opacity:1}
.cf-muted{color:var(--hb-t2)}
.cf-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.cf-metric,.cf-page .cf-metric-button{
 display:flex;flex-direction:column;justify-content:flex-start;align-items:flex-start;gap:5px;text-align:left;
 min-width:0;padding:12px 15px;border:1px solid var(--hb-b1);border-radius:14px;background:var(--hb-s1)
}
.cf-metric span{font-size:13px;color:var(--hb-t2);font-weight:570}
.cf-metric strong{font-size:clamp(15px,2.4vw,25px);letter-spacing:-.03em;overflow-wrap:anywhere}
.cf-metric button{min-height:0;padding:11px 0;margin-block:-11px;font-size:clamp(15px,2.4vw,25px);letter-spacing:-.03em;line-height:1.2;text-align:left;border:0;background:transparent;color:var(--hb-t1);overflow-wrap:anywhere}
/* Both clickable tiles react as a whole and carry the same chevron at their right edge. */
.cf-metric{position:relative;line-height:1.35}
.cf-metric:has(button)::after,.cf-metric-button::after{content:'';position:absolute;inset-inline-end:15px;top:50%;width:9px;height:9px;border:solid var(--hb-ac);border-width:2px 2px 0 0;transform:translateY(-50%) rotate(45deg);pointer-events:none}
.cf-page .cf-summary .cf-metric:has(button),.cf-page .cf-summary .cf-metric-button{padding-inline-end:34px}
.cf-metric button::before{content:'';position:absolute;inset:0}
/* The clickable tile is a button; it keeps the text lines of the plain tile. */
.cf-page .cf-summary .cf-metric-button{line-height:1.35;font-size:inherit}
.cf-metric button:hover{background:transparent;text-decoration:underline}
.cf-page .cf-metric-button[aria-pressed=true]{border-color:var(--hb-ac);background:var(--hb-ac-s)}
.cf-metric .cf-tag,.cf-metric .cf-tag>span{color:var(--hb-t1)}
.cf-toolbar-main>button{background:var(--hb-s1);border-color:var(--cf-field-edge)}
.cf-toolbar{display:grid;gap:10px}
.cf-toolbar-main{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px}
.cf-sort{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:8px;white-space:nowrap;font-size:13px;font-weight:570;color:var(--hb-t2)}
.cf-page .cf-sort select{appearance:none;padding-inline-end:28px;font-size:14px;color:var(--hb-t1)}
.cf-sort::after{content:'';position:absolute;inset-inline-end:11px;bottom:20px;width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg);pointer-events:none}
.cf-hint{display:block;font-size:13px;line-height:1.35;color:var(--hb-t2)}
/* The tags on the cards show the order; the wording serves assistive technology. */
.cf-sort-hint{position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%)}
.cf-field{display:grid;gap:5px;align-content:start;min-width:0}
.cf-filters{display:flex;flex-wrap:wrap;align-items:end;gap:10px;padding:10px;border:1px solid var(--hb-b1);border-radius:12px;background:var(--hb-s1)}
.cf-filters>label:not(.cf-check),.cf-form label:not(.cf-check,.cf-file){display:grid;gap:5px;font-weight:560}
.cf-check{display:flex;gap:7px;min-height:44px;align-items:center;cursor:pointer}
.cf-check input[type=checkbox]{width:19px;height:19px;min-height:0;margin:0;accent-color:var(--hb-ac)}
.cf-visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.cf-cards,.cf-packages,.cf-timeline{list-style:none;padding:0;margin:0}
.cf-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:12px;align-items:stretch}
.cf-card{display:flex;flex-direction:column;min-width:0;position:relative;background:var(--hb-s1);border:1px solid var(--hb-b1);border-radius:15px;overflow:hidden}
/* Cards in a row share the line between identity and expiry. */
@supports (grid-template-rows:subgrid){
 .cf-card{display:grid;grid-row:span 2;grid-template-columns:minmax(0,1fr);grid-template-rows:subgrid;row-gap:0}
}
.cf-page .cf-card-main{display:flex;flex-direction:column;align-items:stretch;flex:1;min-width:0;border:0;border-radius:0;text-align:left;padding:0;background:transparent}
/* The whole card opens the detail; its own actions stay above that area. */
.cf-card-main::after{content:'';position:absolute;inset:0}
.cf-page .cf-heart,.cf-page .cf-card-footer button{z-index:1}
.cf-card-main:hover .cf-name{text-decoration:underline}
.cf-page .cf-card-main:focus-visible{outline-offset:-3px}
.cf-card-copy{display:grid;align-content:start;justify-items:start;gap:5px;padding:11px 12px 8px;min-width:0;flex:1;line-height:1.35}
.cf-name{font-size:17px;font-weight:690;letter-spacing:-.018em;overflow-wrap:anywhere}
.cf-card-copy .cf-muted,.cf-stock{font-size:13px;font-weight:475;overflow-wrap:anywhere}
.cf-card-brand{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 8px;width:100%}
.cf-card-brand>span{display:flex}
.cf-stock{margin-block:2px;color:var(--hb-t1)}
.cf-rating-v{color:var(--hb-rating-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.cf-card-dates>span:first-child{color:var(--hb-t1);font-weight:570}
.cf-art{position:relative;display:grid;place-items:center;aspect-ratio:1.38;background:#e8d9c1;overflow:hidden;min-width:0;width:100%}
.cf-art[data-form=ground]{background:#e8cbc0}
.cf-art[data-form=capsules]{background:#ddd4e7}
.cf-art[data-form=instant]{background:#e3d3b9}
[data-theme=dark] .cf-art{filter:brightness(.88)}
.cf-art svg{display:block;width:auto;height:100%;max-width:100%;max-height:160px}
.cf-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
/* A portrait photo is shown whole. Behind it only its left edge strip is stretched, so the backdrop never repeats the package. */
.cf-art .cf-art-backdrop{inset:-10px auto auto 0;width:2500%;height:calc(100% + 20px);max-width:none;object-fit:fill;filter:blur(6px)}
.cf-art .cf-art-photo{inset:0 auto auto 50%;width:auto;max-width:none;transform:translateX(-50%);-webkit-mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
.cf-art[data-product]{background:#efe8dd;isolation:isolate}
[data-theme=dark] .cf-art[data-product]{background:radial-gradient(90% 70% at 50% 42%,#c9c4bb,#aaa59c);filter:none}
.cf-art[data-product] img{width:auto;height:auto;margin:auto;max-width:min(calc(100% - 16px),var(--cf-natural-width,100%));max-height:min(calc(100% - 12px),var(--cf-natural-height,100%));mix-blend-mode:multiply}
.cf-page .cf-heart{position:absolute;top:7px;right:7px;width:44px;min-width:44px;padding:0;display:grid;place-items:center;border-radius:50%;background:var(--hb-s1)}
.cf-heart[aria-pressed=true]{color:var(--hb-crit)}
.cf-heart span{font-size:23px;line-height:1}
.cf-card-footer{display:flex;flex-direction:column;align-items:flex-start;gap:5px;margin:0 12px;padding:0 0 12px;font-size:13px;overflow-wrap:anywhere}
.cf-card-dates{display:grid;gap:2px;color:var(--hb-t2);font-variant-numeric:tabular-nums}
/* A text action: 44 px target, but only its text line takes up space in the card. */
.cf-card-footer>:has(+button){margin-bottom:-12px}
.cf-page .cf-card-footer button{position:relative;margin:0 0 -12px;padding:0;border:0;background:transparent;color:var(--hb-ac);text-align:left}
.cf-page .cf-card-footer button:hover{background:transparent;text-decoration:underline}
.cf-tag{display:inline-block;width:fit-content;max-width:100%;padding:4px 7px;border-radius:6px;background:var(--hb-s3);color:var(--hb-t1);font-size:13px;font-weight:590;overflow-wrap:anywhere}
.cf-tag[data-expiry=expired]{background:var(--hb-crit-s);color:var(--hb-t1);box-shadow:inset 0 0 0 1px var(--hb-crit)}
.cf-tag[data-expiry=soon]{background:var(--hb-warn-s);color:var(--hb-t1);box-shadow:inset 0 0 0 1px var(--hb-warn)}
.cf-tag[data-expiry=ok]{background:var(--hb-ok-s)}
.cf-tag>span{font-weight:800}
.cf-box{min-width:0;display:grid;align-content:start;gap:13px;padding:15px;background:var(--hb-s1);border:1px solid var(--hb-b1);border-radius:15px}
.cf-empty{justify-items:center;text-align:center;padding:clamp(24px,6vw,66px) 16px}
.cf-feedback{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:9px;padding:9px 13px;background:var(--hb-ok-s);border:1px solid var(--hb-b2);border-radius:12px}
.cf-feedback[role=alert],.cf-error{padding:9px 12px;border:1px solid var(--hb-crit);background:var(--hb-crit-s);border-radius:9px}
/* Detail: the taste profile spans both columns on a tablet and sits beside the packages from 900 px. */
.cf-detail-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);grid-template-areas:"taste taste" "stock info";gap:14px;align-items:start}
.cf-taste{grid-area:taste}
.cf-detail-stock{grid-area:stock}
.cf-detail-info{grid-area:info}
@media (min-width: 900px){
 .cf-detail-grid{grid-template-areas:"stock taste" "stock info";grid-template-rows:auto 1fr}
}
/* Taste scale (card + detail): one grid, so icon, word, dots and number line up across rows. */
.cf-scale{
 --cf-dot:7px;--cf-dot-gap:3px;--cf-dot-on:var(--hb-ac);--cf-dot-off:color-mix(in srgb,var(--hb-t3) 40%,var(--hb-s1));
 display:grid;grid-template-columns:auto 1fr auto auto;align-items:center;column-gap:6px;row-gap:3px;
 font-size:13px;line-height:20px;white-space:nowrap
}
.cf-scale-row{display:contents}
.cf-scale-icon{display:grid;color:var(--hb-t2)}
.cf-scale-word{font-weight:520;color:var(--hb-t1)}
.cf-scale-dots{display:flex;gap:var(--cf-dot-gap);margin-inline-start:2px}
.cf-scale-dots>span{width:var(--cf-dot);height:var(--cf-dot);border-radius:50%;background:var(--cf-dot-off)}
.cf-scale-dots>[data-fill="1"]{background:var(--cf-dot-on)}
.cf-scale-dots>[data-fill="0.5"]{background:linear-gradient(90deg,var(--cf-dot-on) 50%,var(--cf-dot-off) 50%)}
.cf-scale-num{min-width:2.6ch;text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
.cf-scale-num[data-empty]{color:var(--hb-t2);font-weight:500}
/* Dark: 45 % of --hb-t3 keeps the empty dot visible against the card. */
[data-theme=dark] .cf-scale{--cf-dot-off:color-mix(in srgb,var(--hb-t3) 45%,var(--hb-s1))}
@media (prefers-color-scheme: dark){
 [data-theme=system] .cf-scale{--cf-dot-off:color-mix(in srgb,var(--hb-t3) 45%,var(--hb-s1))}
}
.cf-card-copy .cf-scale{justify-self:stretch;margin-block:3px 1px;padding-block:7px;border-block:1px solid color-mix(in srgb,var(--hb-t1) 8%,transparent)}
.cf-scale[data-size=detail]{--cf-dot:9px;--cf-dot-gap:4px;column-gap:10px;row-gap:8px;font-size:14px;line-height:22px;max-width:380px}
.cf-taste-empty{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.cf-detail-info,.cf-detail-stock{display:grid;gap:12px;min-width:0}
.cf-page .cf-back{width:max-content;background:transparent}
.cf-hero{grid-template-columns:minmax(90px,145px) minmax(0,1fr);align-items:center}
.cf-hero .cf-art{border-radius:10px;aspect-ratio:1}
.cf-hero-copy{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;gap:8px}
.cf-hero h1{font-size:clamp(23px,3vw,34px)}
.cf-page .cf-zoom{padding:0;border:0;overflow:hidden;cursor:zoom-in}
.cf-actions,.cf-methods{display:flex;flex-wrap:wrap;gap:7px;align-items:center}
.cf-facts,.cf-pkg-facts,.cf-proposal dl{margin:0;display:grid;gap:8px}
.cf-facts{grid-template-columns:repeat(2,minmax(0,1fr))}
.cf-facts div,.cf-pkg-facts div,.cf-proposal dl div{min-width:0}
.cf-facts dt,.cf-pkg-facts dt,.cf-proposal dt{color:var(--hb-t2);font-size:12px}
.cf-facts dd,.cf-pkg-facts dd,.cf-proposal dd{margin:3px 0 0;overflow-wrap:anywhere}
.cf-packages{display:grid;gap:9px}
.cf-package,.cf-proposal{display:grid;gap:9px;padding:11px;border:1px solid var(--hb-b2);border-radius:11px;background:var(--hb-s2)}
.cf-package-head{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.cf-package-head strong{font-size:16px}
.cf-pkg-facts{grid-template-columns:repeat(auto-fit,minmax(min(100%,115px),1fr))}
.cf-freshness{color:var(--hb-t2)}
.cf-package-more summary,.cf-more summary{display:flex;align-items:center;cursor:pointer;padding:0 10px;border-radius:8px;border:1px solid var(--hb-b2)}
.cf-package-more summary::before,.cf-more summary::before{content:'›';margin-right:8px}
.cf-package-more[open] summary::before,.cf-more[open] summary::before{transform:rotate(90deg)}
.cf-package-more[open],.cf-more{width:100%}
.cf-package-more .cf-actions,.cf-more .cf-fields{margin-top:7px}
.cf-timeline li{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:9px 0;border-top:1px solid var(--hb-b1)}
.cf-timeline span{color:var(--hb-t2);overflow-wrap:anywhere}
.cf-form,.cf-form fieldset{display:grid;gap:12px;min-width:0}
.cf-form fieldset{border:0;padding:0;margin:0}
.cf-form>button{justify-self:start}
.cf-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:8px}
.cf-form .cf-taste-form{grid-column:1/-1;border:1px solid var(--hb-b2);border-radius:11px;padding:10px 12px 12px;margin:4px 0}
.cf-taste-form legend{padding:0 5px;font-weight:650}
.cf-taste-form :is(select,input){min-height:44px}
.cf-taste-form label:last-child{grid-column:1/-1}
.cf-fields .cf-more{grid-column:1/-1}
.cf-methods button[aria-pressed=true]{border-color:var(--hb-ac);background:var(--hb-ac-s)}
.cf-lookup{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px}
.cf-photo-preview{max-height:100px;border-radius:9px;justify-self:start;max-width:100%}
.cf-file{display:inline-flex;align-items:center;position:relative;width:fit-content;max-width:100%;overflow:hidden}
.cf-file input{position:absolute;inset:0;opacity:0;cursor:pointer}
.cf-product-preview{display:grid;grid-template-columns:84px 1fr;align-items:end;gap:12px;margin:0;color:var(--hb-t2);font-size:13px}
.cf-product-preview img{display:block;width:auto;height:auto;max-width:84px;max-height:100px;border-radius:8px}
.cf-proposal dl{grid-template-columns:repeat(2,minmax(0,1fr))}
.cf-proposal button{justify-self:start}
@media (max-width: 600px){
 .hb-sheet:has(.cf-coffee-form-actions){scroll-padding-bottom:72px}
 .cf-coffee-form-actions{
  position:sticky;bottom:calc(-1 * var(--hb-sp-4) - env(safe-area-inset-bottom));z-index:1;
  margin:0 calc(-1 * var(--hb-sp-4)) calc(-1 * var(--hb-sp-4) - env(safe-area-inset-bottom));
  padding:var(--hb-sp-2) var(--hb-sp-4) calc(var(--hb-sp-3) + env(safe-area-inset-bottom));
  background:var(--hb-s1);border-top:1px solid var(--hb-b1);
 }
 .cf-coffee-form-actions button{width:100%}
}
@media (max-width: 760px){
 .cf-page{gap:12px}
 .cf-detail-grid{grid-template-columns:minmax(0,1fr);grid-template-areas:"taste" "stock" "info"}
 .cf-metric,.cf-page .cf-metric-button{justify-content:flex-start;padding:9px;min-height:80px}
 .cf-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,144px),1fr));gap:8px}
 .cf-card-copy{padding:8px}
 .cf-card-footer{margin-inline:8px}
 .cf-name{font-size:15px}
 .cf-art svg{max-height:125px}
}
/* Phone: the coffee to drink first gets a full row and the two counts sit below it. */
@media (max-width: 600px){
 .cf-summary{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .cf-metric,.cf-page .cf-metric-button{flex-flow:row wrap;align-items:baseline;align-content:flex-start;gap:3px 8px;min-height:0}
 .cf-metric>span:first-child{flex-basis:100%}
 .cf-metric-urgent{order:-1;grid-column:1/-1}
 .cf-cards .cf-art{aspect-ratio:1.7}
}
@media (max-width: 395px){
 .cf-toolbar-main{grid-template-columns:minmax(0,1fr) auto}
 .cf-search{grid-column:1/-1}
 .cf-card:has(.cf-heart) .cf-art svg{transform:translate(-5px,6px) scale(.85)}
 /* Two 142 px columns at 360 px: smaller icon and dots keep the longest word clear of the dots. */
 .cf-card-copy .cf-scale{--cf-dot:6px;--cf-dot-gap:2px;column-gap:4px}
 .cf-card-copy .cf-scale-icon svg{width:15px;height:15px}
 .cf-card-copy .cf-scale-num{min-width:0}
 .cf-box{padding:12px}
 .cf-hero .hb-rating[data-size=detail]{--hb-rating-size:18px}
 .cf-fields .cf-field{grid-column:1/-1}
}

/* Compact, read-only appliance disclosure at the top of the catalogue. */
.cf-maker{min-width:0;border:1px solid var(--hb-b1);border-radius:var(--hb-radius-card);background:var(--hb-s1);box-shadow:var(--hb-card-shadow);--hb-strip-padding:7px var(--hb-sp-3)}
${disclosureStripStyles('.cf-page .cf-maker-strip')}
.cf-page .cf-maker-strip[aria-expanded=true]{border-bottom:1px solid var(--hb-b1);border-bottom-left-radius:0;border-bottom-right-radius:0}
.cf-maker-strip .hb-device-icon,.cf-maker-state .hb-svg-icon{display:block;flex:none}
.cf-maker-title{min-width:0;font-size:15px;font-weight:600}
.cf-maker-state{display:flex;align-items:center;gap:6px;margin-inline-start:auto;color:var(--hb-t2);font-weight:600}
.cf-maker-state[data-state=running]{color:var(--hb-ok)}
.cf-maker-details{padding:10px var(--hb-sp-3) 12px;color:var(--hb-t2)}
.cf-maker-details dl{display:flex;flex-wrap:wrap;gap:8px 24px;margin:0 0 6px}
.cf-maker-details dl div{display:flex;gap:8px}
.cf-maker-details dd{margin:0;color:var(--hb-t1);font-weight:600}
`;
