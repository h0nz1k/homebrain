/**
 * Layout of the Účtenky page (#296, variant B). Shared pieces (Chip, Button, Card, Sheet,
 * SearchField) keep their look from `@homebrain/ui`; this only places them.
 * From 720 px of the page container the list (~380 px) sits left and the detail right;
 * below that a tap opens the detail full screen.
 */
import { shopColorCss } from './ShopMark.js';

export const receiptsStyles = `
.rc-page{container:rc-page/inline-size;min-width:0;color:var(--hb-t1);font-size:14px;
 --rc-hair:color-mix(in srgb,var(--hb-t1) 8%,transparent);
 --rc-danger-ink:color-mix(in srgb,var(--hb-crit) 75%,var(--hb-t1));
 --rc-warning-ink:color-mix(in srgb,var(--hb-warn) 82%,var(--hb-t1));
 --rc-field:color-mix(in srgb,var(--hb-t3) 80%,var(--hb-s1))}
.rc-page h1,.rc-page h2,.rc-page h3,.rc-page p{margin:0}
.rc-page .rc-main{display:grid;gap:12px;min-width:0;padding:0}
.rc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rc-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rc-title h1{font-size:clamp(26px,4vw,34px);font-weight:700;letter-spacing:-.03em;line-height:1.15}
.rc-badge{display:inline-flex;align-items:center;gap:4px;min-height:28px;padding:0 10px;border-radius:999px;
 background:var(--hb-s1);color:var(--hb-t2);font-size:13px;font-weight:600}
.rc-page-head{min-height:44px;align-items:center}
.rc-add{min-height:44px;min-width:44px}
.rc-tabs{margin-top:4px}
.rc-search{width:100%}
.rc-chips{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.rc-chips .hb-chip[data-toggle]{flex:none;min-height:44px;padding:0 14px}
.rc-chips .rc-chip[aria-pressed=false]{background:var(--hb-s1);color:var(--hb-t1);
 box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hb-t1) 24%,transparent)}
.rc-chips .rc-chip[aria-pressed=true]{
 background:var(--rc-shop-fill,var(--hb-sel));color:var(--rc-shop-ink,var(--hb-sel-ink))}
.rc-chips .rc-chip[aria-pressed=true]{box-shadow:none}
.rc-mark{display:inline-grid;place-items:center;flex:none;border-radius:28%;font-weight:700;line-height:1;
 letter-spacing:0;background:var(--rc-shop-fill);color:var(--rc-shop-ink);user-select:none}
.rc-mark:not([data-kind=known]){--rc-shop-fill:color-mix(in srgb,var(--hb-t1) 11%,var(--hb-s1));--rc-shop-ink:var(--hb-t1)}
.rc-mark[data-kind=empty]{color:var(--hb-t2)}
${shopColorCss('.rc-page')}
.rc-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rc-filter-box{min-width:0}
.rc-filter-box summary,.rc-filters .rc-filter-chip{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;
 border-radius:999px;background:var(--hb-s1);cursor:pointer;list-style:none;font-weight:500;
 box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hb-t1) 18%,transparent)}
.rc-filter-box summary::-webkit-details-marker{display:none}
.rc-filter-box[data-on] summary,.rc-filter-box[open] summary,.rc-filters .rc-filter-chip[aria-pressed=true]{
 background:var(--hb-sel);color:var(--hb-sel-ink);box-shadow:inset 0 0 0 1.5px var(--hb-ac);font-weight:600}
.rc-filter-fields{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin-top:8px}
.rc-filters label{display:grid;gap:4px;font-size:13px;color:var(--hb-t2);min-width:0}
.rc-choice{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.rc-choice-btn{width:100%;min-height:44px;justify-content:center}
.rc-choice-btn[aria-pressed=true]{background:var(--hb-sel);color:var(--hb-sel-ink);
 box-shadow:inset 0 0 0 1.5px var(--hb-ac)}
.rc-file{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;
 border-radius:999px;background:var(--hb-fill-strong);font-weight:600;cursor:pointer;width:fit-content}
.rc-file input{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.rc-filters input,.rc-field input,.rc-field select,.rc-field textarea{
 min-height:44px;padding:0 12px;border:1px solid var(--rc-field);border-radius:12px;background:var(--hb-s1);
 color:var(--hb-t1);font:inherit;min-width:0;width:100%}
.rc-field select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--hb-t2) 50%),
 linear-gradient(135deg,var(--hb-t2) 50%,transparent 50%);background-position:calc(100% - 18px) 50%,calc(100% - 12px) 50%;
 background-size:6px 6px,6px 6px;background-repeat:no-repeat;padding-right:32px}
.rc-field{display:grid;gap:2px;font-size:13px;color:var(--hb-t2);min-width:0}
.rc-field input::placeholder{color:var(--hb-t3);font-style:italic;opacity:1}
.rc-field textarea{min-height:72px;padding:10px 12px;resize:vertical}
.rc-split{display:grid;gap:16px;min-width:0}
.rc-list{display:grid;gap:8px;min-width:0}
.rc-month{display:flex;justify-content:space-between;gap:8px;align-items:baseline;color:var(--hb-t2);padding:4px 2px}
.rc-month-head{padding:20px 2px 6px}
.rc-list:first-child .rc-month-head{padding-top:4px}
.rc-month strong,.rc-month h3{color:var(--hb-t1);font-size:16px}
.rc-rows{margin:0;padding:0;list-style:none;background:var(--hb-s1);border-radius:16px;overflow:hidden}
.rc-row{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;width:100%;padding:12px 14px;
 border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;min-height:64px}
.rc-row+.rc-row,.rc-rows li+li .rc-row{border-top:1px solid var(--rc-hair)}
.rc-row[aria-current=true]{background:color-mix(in srgb,var(--hb-ac) 14%,transparent);box-shadow:inset 3px 0 0 var(--hb-ac)}
.rc-row:focus-visible{outline:2px solid var(--hb-ac);outline-offset:-2px}
.rc-day{display:grid;justify-items:center;align-content:center;line-height:1.1}
.rc-day b{font-size:22px;font-weight:700}
.rc-day span{font-size:11px;color:var(--hb-t2);letter-spacing:.04em}
.rc-row-main{display:grid;gap:4px;min-width:0;align-content:center}
.rc-row-shop{display:flex;align-items:center;gap:8px;min-width:0}
.rc-row-shop b{font-weight:650;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-detail-shop{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:650}
.rc-warr-shop{display:flex;align-items:center;gap:6px}
.rc-store{color:var(--hb-t2);overflow-wrap:anywhere}
.rc-matched{font-size:13px;color:var(--hb-t2)}
.rc-price{font-weight:700;font-variant-numeric:tabular-nums;align-self:center;white-space:nowrap}
.rc-war{display:inline-flex;align-items:center;gap:4px;color:var(--rc-warning-ink);font-size:12px;font-weight:650}
.rc-detail{min-width:0;background:var(--hb-s1);border-radius:16px;padding:16px;display:grid;gap:12px;align-content:start}
.rc-detail-top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.rc-total{font-size:clamp(28px,5vw,40px);font-weight:750;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.rc-muted{color:var(--hb-t2)}
.rc-items{margin:0;padding:0;list-style:none}
.rc-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:8px 0;border-top:1px solid var(--rc-hair);align-items:start}
.rc-item:first-child{border-top:0}
.rc-item-main{display:grid;gap:4px;min-width:0;justify-items:start}
.rc-item-name{font-weight:650;overflow-wrap:anywhere}
.rc-item .rc-war{border-radius:var(--hb-radius-pill);padding:1px 6px;background:var(--hb-warn-s)}
.rc-item .rc-price{align-self:start;padding-top:1px}
.rc-actions{display:flex;flex-wrap:wrap;gap:8px}
.rc-actions .hb-btn,.rc-icon-btn{min-height:44px;min-width:44px}
.rc-detail-actions{flex-wrap:nowrap}
.rc-detail-actions .hb-btn{flex:1 1 0;white-space:normal;text-align:center;padding-inline:8px}
.rc-warranty-choices{display:grid;gap:8px}
.rc-warranty-choices .hb-btn{min-height:44px;white-space:normal}
.rc-photos{display:flex;flex-wrap:wrap;gap:8px}
.rc-photos button{padding:0;border:0;background:none;border-radius:12px;overflow:hidden;min-width:72px;min-height:72px;cursor:pointer}
.rc-photos img{display:block;width:88px;height:88px;object-fit:cover}
.rc-ident{display:grid;gap:12px}
.rc-barcode{display:grid;justify-items:center;gap:8px;padding:12px;border-radius:12px;background:#fff;color:#111;cursor:pointer;border:0;width:100%;
 box-shadow:inset 0 0 0 1px #c8c8c8}
.rc-barcode svg{max-width:100%;height:auto}
.rc-barcode-digits{font-variant-numeric:tabular-nums;letter-spacing:.08em;font-size:18px;font-weight:650;color:#111}
.rc-barcode-meta{color:#111;font-size:14px;font-weight:600;text-align:center}
.rc-empty{display:grid;gap:8px;padding:24px 8px;justify-items:start}
.rc-phone-bar{display:none;align-items:center;gap:8px;min-height:44px}
.rc-icon-btn{display:inline-grid;place-items:center;border:0;border-radius:12px;background:var(--hb-s1);color:var(--hb-t1);cursor:pointer}
.rc-phone-bar .rc-icon-btn svg{transform:rotate(180deg)}
.rc-overlay{position:fixed;inset:0;z-index:60;background:var(--hb-bg, #0b0d12);color:var(--hb-t1);
 display:grid;grid-template-rows:auto 1fr;padding:env(safe-area-inset-top) 12px env(safe-area-inset-bottom)}
.rc-overlay-bar{display:flex;align-items:center;gap:8px;min-height:52px}
.rc-overlay-bar h2{font-size:18px}
.rc-overlay-body{display:grid;place-items:center;min-height:0;overflow:auto;padding:12px}
.rc-overlay-body img{max-width:100%;max-height:100%;object-fit:contain}
.rc-overlay .rc-barcode{max-width:min(100%,520px)}
.rc-page .hb-sheet:has(.rc-form){display:flex;flex-direction:column;overflow:hidden;gap:6px;
 max-height:calc(100dvh - 2 * var(--hb-sp-4));padding:12px 16px}
.rc-page .hb-sheet:has(.rc-form) .hb-sheet-head,
.rc-page [data-testid=rc-warranty-picker] .hb-sheet-head{flex:none;align-items:center;color:var(--hb-t1)}
.rc-page .hb-sheet:has(.rc-form) .hb-sheet-close,
.rc-page [data-testid=rc-warranty-picker] .hb-sheet-close{margin:0}
.rc-page [data-testid=rc-warranty-picker]{width:min(360px,100%)}
.rc-page .hb-sheet:has(.rc-form) .hb-sheet-body{flex:1 1 auto;min-height:0;overflow:auto;max-height:none;
 scroll-padding-bottom:8px}
.rc-page .hb-sheet:has(.rc-form) .hb-sheet-foot{position:static;flex:none;margin:0;padding:4px 0 0}
.rc-form{display:grid;gap:8px;padding-bottom:8px}
.rc-form-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;min-width:0}
.rc-item-fields{margin:0;padding:8px;border:1px solid var(--rc-field);border-radius:16px;
 display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;min-width:0}
.rc-item-fields .rc-span{grid-column:1/-1}
.rc-item-fields legend{padding:0 6px;font-weight:650;color:var(--hb-t1)}
.rc-photo-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.rc-photo-pick{display:flex;flex-wrap:wrap;gap:8px}
.rc-photo-pick figure{margin:0;display:flex;align-items:center;gap:8px;width:auto}
.rc-photo-pick img{width:40px;height:40px;object-fit:cover;border-radius:12px;display:block}
.rc-photo-pick figcaption{font-size:12px;color:var(--hb-t2);min-width:1.2em}
.rc-photo-pick button,.rc-photo-controls>.hb-btn{min-height:44px}
.rc-warn{color:var(--rc-warning-ink);font-size:13px}
.rc-error{color:var(--rc-danger-ink);font-size:13px}
.rc-page .hb-btn[data-variant=danger]{color:var(--rc-danger-ink)}
.rc-page .hb-btn:disabled:not([aria-busy=true]){opacity:1;background:var(--hb-fill);color:var(--hb-t2)}
.rc-warr{display:grid;gap:8px}
.rc-warr-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}
.rc-warr-toolbar .hb-search-input:placeholder-shown{padding-inline-end:8px}
.rc-warr-toolbar .hb-btn,.rc-warr .rc-empty .hb-btn{min-height:48px}
.rc-warr-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px 20px;align-items:center;
 padding:12px 14px;background:var(--hb-s1);border-radius:16px;min-height:64px}
.rc-warr-info{display:flex;align-items:center;gap:10px;min-width:0}
.rc-warr-main{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
.rc-warr-info .rc-photos{display:grid;grid-template-columns:repeat(2,44px);gap:4px;flex:none}
.rc-warr-info .rc-photos:has(> button:only-child){grid-template-columns:44px}
.rc-warr-info .rc-photos button{min-width:44px;min-height:44px}
.rc-warr-info .rc-photos img{width:44px;height:44px}
.rc-warr-row .rc-actions{grid-column:-2/-1;align-items:center;justify-self:end}
.rc-warr-row .hb-btn{min-height:44px}
.rc-state{display:inline-flex;align-items:center;gap:6px;font-weight:650}
.rc-state[data-state=active]{color:var(--hb-ok)}
.rc-state[data-state=ends_soon]{color:var(--rc-warning-ink)}
.rc-state[data-state=ended]{color:var(--rc-danger-ink)}
.rc-more{display:grid;gap:8px;justify-items:center}
@container rc-page (min-width:720px){
 .rc-split{grid-template-columns:minmax(280px,380px) minmax(0,1fr);align-items:start}
 .rc-detail-back{display:none}
}
@media (max-width:600px){
 .rc-page .hb-sheet:has(.rc-form){max-height:100dvh;border-radius:16px 16px 0 0}
 .rc-page [data-testid=rc-warranty-picker]{width:100%}
}
@container rc-page (max-width:719px){
 .rc-page .rc-main{gap:8px}
 .rc-split[data-detail=open] .rc-list-pane{display:none}
 .rc-split[data-detail=closed] .rc-detail-pane{display:none}
 .rc-phone-bar{display:flex}
 .rc-head .rc-add{min-width:44px;padding:0 12px}
 .rc-head .rc-add-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .rc-page[data-phone-detail=open] .rc-head,
 .rc-page[data-phone-detail=open] .rc-tabs,
 .rc-page[data-phone-detail=open] .rc-search,
 .rc-page[data-phone-detail=open] .rc-chips,
 .rc-page[data-phone-detail=open] .rc-filters{display:none}
 .rc-warr-toolbar{gap:8px}
 .rc-warr-row{grid-template-columns:minmax(0,1fr) auto;gap:8px}
 .rc-warr-row .rc-actions{grid-column:1/-1}
}
`;
