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
.rc-page h1,.rc-page h2,.rc-page h3,.rc-page p,.rc-page dl,.rc-page dd{margin:0}
.rc-page :where(div,li,ul,section,article,aside,label,span,p,dl,header){box-sizing:border-box}
.rc-page .rc-main{display:grid;gap:16px;min-width:0;padding:0}
.rc-bar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:14px 16px}
.rc-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.rc-title h1{font-size:clamp(26px,4vw,28px);font-weight:700;letter-spacing:-.03em;line-height:1.15}
.rc-badge{display:inline-flex;align-items:center;gap:4px;min-height:28px;padding:0 10px;border-radius:999px;
 background:var(--hb-s1);color:var(--hb-t2);font-size:13px;font-weight:600}
.rc-add{min-height:44px;min-width:44px;justify-self:end}
.rc-tabs{grid-column:1/-1;grid-row:2}
.rc-search{width:100%}
.rc-tools{display:flex;gap:10px;margin-bottom:14px}
.rc-tools .rc-search{flex:1;min-width:0}
.rc-tool{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;min-width:46px;min-height:46px;padding:0 16px;
 border:1px solid var(--hb-b2);border-radius:14px;background:var(--hb-s1);color:var(--hb-t1);font:inherit;font-weight:500;cursor:pointer}
.rc-tool[aria-expanded=true],.rc-tool[data-on]{background:var(--hb-sel);color:var(--hb-sel-ink);border-color:var(--hb-ac)}
.rc-tool:focus-visible,.rc-row:focus-visible{outline:2px solid var(--hb-ac);outline-offset:-2px}
.rc-chips{display:flex;gap:8px;min-width:0;overflow-x:auto;scrollbar-width:none;margin:-4px 0 10px;padding:4px 24px 4px 0;
 -webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent)}
.rc-chips::-webkit-scrollbar{display:none}
.rc-chips .hb-chip[data-toggle]{flex:none;min-height:44px;padding:0 14px 0 10px}
.rc-chips .hb-chip[aria-pressed=false]{background:var(--hb-s1);color:var(--hb-t1);
 box-shadow:inset 0 0 0 1px var(--hb-b2)}
.rc-chips .rc-chip[aria-pressed=true]{background:var(--rc-shop-fill,var(--hb-sel));color:var(--rc-shop-ink,var(--hb-sel-ink));box-shadow:none}
.rc-chips .rc-filter-chip[aria-pressed=true]{background:var(--hb-sel);color:var(--hb-sel-ink);box-shadow:inset 0 0 0 1.5px var(--hb-ac)}
.rc-mark{display:inline-grid;place-items:center;flex:none;border-radius:28%;font-weight:700;line-height:1;
 letter-spacing:0;background:var(--rc-shop-fill);color:var(--rc-shop-ink);user-select:none}
.rc-mark:not([data-kind=known]){--rc-shop-fill:color-mix(in srgb,var(--hb-t1) 11%,var(--hb-s1));--rc-shop-ink:var(--hb-t1)}
.rc-mark[data-kind=empty]{color:var(--hb-t2)}
${shopColorCss('.rc-page')}
.rc-filters{display:grid;gap:8px;margin:-4px 0 14px;padding:12px;border-radius:16px;background:var(--hb-s1);border:1px solid var(--hb-b1)}
.rc-filter-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rc-filters label{display:grid;gap:4px;font-size:13px;color:var(--hb-t2);min-width:0}
.rc-filters input{min-height:44px;padding:0 12px;border:1px solid var(--rc-field);border-radius:12px;background:var(--hb-s1);
 color:var(--hb-t1);font:inherit;min-width:0;width:100%}
.rc-split{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
.rc-list-pane,.rc-detail-pane{min-width:0}
.rc-list{display:grid;min-width:0}
.rc-list+.rc-list{margin-top:18px}
.rc-month{display:flex;justify-content:space-between;gap:8px;align-items:baseline;color:var(--hb-t2)}
.rc-month-head{padding:0 16px;min-height:34px;align-items:center}
.rc-month span{font-size:13px}
.rc-month h3{color:var(--hb-t1);font-size:15px;font-weight:600}
.rc-rows{margin:0;padding:0;list-style:none;background:var(--hb-s1);border:1px solid var(--hb-b1);border-radius:18px;
 box-shadow:var(--hb-card-shadow);overflow:hidden}
.rc-row{position:relative;display:flex;align-items:center;gap:12px;width:100%;min-height:68px;padding:10px 16px;
 border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.rc-rows li+li .rc-row::before{content:"";position:absolute;top:0;left:16px;right:16px;height:1px;background:var(--hb-b1)}
.rc-row[aria-current=true]{background:var(--hb-sel)}
.rc-rows li:has(.rc-row[aria-current=true])+li .rc-row::before,.rc-row[aria-current=true]::before{opacity:0}
.rc-day{display:grid;justify-items:center;align-content:center;width:28px;flex:none;line-height:1.15}
.rc-day b{font-size:18px;font-weight:600}
.rc-day span{font-size:12px;color:var(--hb-t2)}
.rc-row-main{flex:1;display:grid;gap:1px;min-width:0;align-content:center}
.rc-row-shop{font-weight:600;font-size:16px;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-row-sub{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--hb-t2)}
.rc-store{overflow-wrap:anywhere}
.rc-matched{font-size:13px;color:var(--hb-t2)}
.rc-price{font-weight:600;font-size:16px;font-variant-numeric:tabular-nums;white-space:nowrap}
.rc-war{display:inline-flex;align-items:center;gap:4px;color:var(--hb-ok);font-size:13px;font-weight:500}
.rc-detail{min-width:0;background:var(--hb-s1);border:1px solid var(--hb-b1);border-radius:18px;box-shadow:var(--hb-card-shadow);
 padding:28px;display:grid;gap:0;align-content:start}
.rc-dh-id{display:flex;align-items:flex-start;gap:12px;min-width:0}
.rc-dh-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;min-width:0;min-height:36px;align-content:center}
.rc-detail-shop{font-size:22px;font-weight:650;letter-spacing:-.02em;min-width:0;overflow-wrap:anywhere}
.rc-dh-number{color:var(--hb-t2);font-size:14px;min-width:0;overflow-wrap:anywhere}
.rc-dh-number span{font-variant-numeric:tabular-nums;user-select:all}
.rc-dh-meta{display:grid;gap:2px;color:var(--hb-t2);font-size:14px}
.rc-total{font-size:32px;font-weight:650;letter-spacing:-.035em;line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}
.rc-muted{color:var(--hb-t2)}
.rc-dcols{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;margin-top:24px;min-width:0}
.rc-dmain{min-width:0}
.rc-page .rc-unexplained{margin-bottom:12px;padding:9px 12px;border-radius:12px;background:var(--hb-warn-s);font-size:14px}
.rc-page .rc-lines-head{font-size:15px;font-weight:600;margin-bottom:10px}
.rc-lines{margin:0;padding:0;list-style:none}
.rc-lines li{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(84px,auto);gap:14px;align-items:center;min-height:48px;
 padding:6px 0;border-top:1px solid var(--hb-b1)}
.rc-line-name{display:grid;justify-items:start;gap:2px;font-weight:500;min-width:0;overflow-wrap:anywhere}
.rc-line-qty{color:var(--hb-t2);font-size:14px;white-space:nowrap;text-align:right}
.rc-line-price{font-weight:600;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.rc-detail-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
.rc-detail-actions .hb-btn{color:var(--hb-t1)}
.rc-warranty-choices{display:grid;gap:8px}
.rc-warranty-choices .hb-btn{min-height:44px;white-space:normal}
.rc-ident{display:grid;align-content:start;gap:0;min-width:0}
.rc-barcode{display:grid;grid-template-columns:minmax(0,1fr);justify-items:center;gap:8px;padding:16px 12px 12px;border-radius:14px;background:#fff;color:#111;cursor:pointer;
 border:1px solid #c8c8c8;width:100%;font:inherit}
.rc-barcode svg{max-width:100%;height:auto}
.rc-barcode-digits{font-variant-numeric:tabular-nums;letter-spacing:.02em;font-size:13px;font-weight:600;color:#111;
 max-width:100%;overflow-wrap:break-word;text-align:center}
.rc-barcode-meta{color:#111;font-size:14px;font-weight:600;text-align:center}
.rc-page .rc-cap{font-size:13px;color:var(--hb-t2);margin-top:8px}
.rc-empty{display:grid;gap:8px;padding:24px 8px;justify-items:start}
.rc-phone-bar{display:none;align-items:center;gap:8px;min-height:48px}
.rc-icon-btn{display:inline-grid;place-items:center;min-width:44px;min-height:44px;border:0;border-radius:12px;background:var(--hb-s1);color:var(--hb-t1);cursor:pointer}
.rc-phone-bar>.rc-round:first-child svg{transform:rotate(180deg)}
.rc-phone-bar h2{flex:1;font-size:17px;font-weight:600}
.rc-overlay{position:fixed;inset:0;z-index:60;background:var(--hb-bg, #0b0d12);color:var(--hb-t1);
 display:grid;grid-template-rows:auto 1fr;padding:env(safe-area-inset-top) 12px env(safe-area-inset-bottom)}
.rc-overlay-bar{display:flex;align-items:center;gap:8px;min-height:52px}
.rc-overlay-bar h2{font-size:18px}
.rc-overlay-body{display:grid;place-items:center;min-height:0;overflow:auto;padding:12px}
.rc-overlay-body img{max-width:100%;max-height:100%;object-fit:contain}
.rc-overlay .rc-barcode{max-width:min(100%,520px)}
.rc-page [data-testid=rc-warranty-picker] .hb-sheet-head{flex:none;align-items:center;color:var(--hb-t1)}
.rc-page [data-testid=rc-warranty-picker] .hb-sheet-close{margin:0}
.rc-page [data-testid=rc-warranty-picker]{width:min(360px,100%)}
.rc-warn{color:var(--rc-warning-ink);font-size:13px}
.rc-error{color:var(--rc-danger-ink);font-size:13px}
.rc-page .hb-btn[data-variant=danger]{color:var(--rc-danger-ink)}
.rc-page .hb-btn:disabled:not([aria-busy=true]){opacity:1;background:var(--hb-fill);color:var(--hb-t2)}
.rc-more{display:grid;gap:8px;justify-items:center}
.rc-vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.rc-start{display:grid;gap:10px}
.rc-opt{display:flex;align-items:center;gap:14px;width:100%;min-height:72px;padding:10px 14px;border:1px solid var(--hb-b2);
 border-radius:16px;background:none;color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer}
.rc-opt:focus-visible,.rc-sum:focus-visible,.rc-ir:focus-visible,.rc-fold:focus-visible,.rc-addl:focus-visible,
.rc-thumb:focus-visible,.rc-zoom:focus-visible,.rc-zoom-tools button:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px}
.rc-opt-text{flex:1;min-width:0;display:grid;gap:1px}
.rc-opt-text b{font-size:16px;font-weight:600}
.rc-opt-text span{font-size:13px;color:var(--hb-t2)}
.rc-opt-icon{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;background:var(--hb-fill-strong);flex:none}
.rc-opt[data-primary] .rc-opt-icon{background:var(--hb-ac-solid);color:#fff}
.rc-opt>.hb-svg-icon{color:var(--hb-t2)}
.rc-start-note{font-size:13px;margin-top:4px}
.rc-page .hb-sheet:has(.rc-review){width:min(680px,100%);max-height:calc(100dvh - 48px);padding:0;gap:0;overflow:hidden}
.rc-page .hb-sheet:has(.rc-review[data-photo]){width:min(1120px,100%);height:min(820px,calc(100dvh - 48px))}
.rc-page .hb-sheet:has(.rc-review) .hb-sheet-head{flex:none;align-items:center;padding:14px 20px;color:var(--hb-t1)}
.rc-page .hb-sheet:has(.rc-review) .hb-sheet-head h2{font-size:20px;letter-spacing:-.018em}
.rc-page .hb-sheet:has(.rc-review) .hb-sheet-close{margin:0}
.rc-page .hb-sheet:has(.rc-review) .hb-sheet-body{flex:1 1 auto;min-height:0;overflow:auto;padding:0 20px;color:var(--hb-t1)}
.rc-page .hb-sheet:has(.rc-review[data-photo]) .hb-sheet-body{overflow:hidden}
.rc-page .hb-sheet:has(.rc-review) .hb-sheet-foot{position:static;flex:none;margin:0;padding:14px 20px 16px;border-top:0;background:none}
.rc-head-expand{display:none}
.rc-review{display:block;padding-bottom:16px}
.rc-review[data-photo]{display:grid;grid-template-columns:minmax(0,440px) minmax(0,1fr);gap:28px;height:100%;padding:0}
.rc-review[data-photo] .rc-review-data{overflow:auto;min-height:0;padding:0 4px 24px 0;scrollbar-width:thin}
.rc-review-data{display:grid;gap:0;align-content:start}
.rc-review-data>.rc-warn,.rc-review-data>.rc-error,.rc-review-data>.rc-notice,.rc-review-data>.rc-reading,.rc-review-data>.rc-muted{margin-bottom:10px}
.rc-review-data .rc-warn,.rc-review-data .rc-error{padding:9px 12px;border-radius:12px;font-size:14px}
.rc-review-data .rc-warn{background:var(--hb-warn-s)}
.rc-review-data .rc-error{background:color-mix(in srgb,var(--hb-crit) 12%,var(--hb-s1))}
.rc-notice{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 6px 6px 12px;border-radius:12px;background:var(--hb-s2)}
.rc-reading{display:flex;align-items:center;gap:10px;padding:12px;border-radius:12px;background:var(--hb-s2);font-weight:500}
.rc-photo{position:relative;overflow:hidden;border-radius:18px;background:#3a332c;min-height:0}
.rc-zoom{position:absolute;inset:0;overflow:auto;cursor:grab;scrollbar-width:none;touch-action:pan-x pan-y pinch-zoom}
.rc-zoom::-webkit-scrollbar{display:none}
.rc-zoom:active{cursor:grabbing}
.rc-zoom img{display:block;max-width:none;height:auto;margin:16px auto;user-select:none;-webkit-user-drag:none}
.rc-photo>.rc-zoom{bottom:76px}
.rc-viewer>.rc-zoom{bottom:96px}
.rc-zoom-tools{position:absolute;right:10px;bottom:14px;display:flex;padding:2px;
 border-radius:999px;background:rgb(18 20 24/82%);color:#fff}
.rc-zoom-tools button{display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:50%;background:none;color:#fff;cursor:pointer}
.rc-zoom-tools button:disabled{opacity:.45;cursor:default}
.rc-pages{position:absolute;left:10px;bottom:10px;display:flex;gap:10px;align-items:center;padding:6px;border-radius:14px;background:rgb(18 20 24/78%)}
.rc-page-pick{position:relative;display:block}
.rc-thumb{display:block;width:44px;height:44px;padding:0;border:2px solid transparent;border-radius:10px;overflow:hidden;background:#000;cursor:pointer}
.rc-thumb[aria-pressed=true]{border-color:#fff}
.rc-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.rc-thumb-add{display:grid;place-items:center;background:rgb(255 255 255/14%);color:#fff;border:0}
.rc-thumb-x{position:absolute;top:-16px;right:-16px;display:grid;place-items:center;width:44px;height:44px;padding:0;
 border:0;border-radius:50%;background:none;color:#111;cursor:pointer}
.rc-thumb-x::before{content:"";position:absolute;inset:10px;border-radius:50%;background:#fff;border:2px solid #000}
.rc-thumb-x svg{position:relative}
.rc-thumb-x:focus-visible{outline:2px solid #fff;outline-offset:-4px}
.rc-overlay:has(.rc-viewer){background:#16130f;color:#fff}
.rc-overlay:has(.rc-viewer) .rc-icon-btn{background:rgb(255 255 255/14%);color:#fff}
.rc-overlay-body:has(.rc-viewer){display:block;padding:0;overflow:hidden;position:relative}
.rc-viewer{position:absolute;inset:0}
.rc-viewer .rc-zoom-tools{right:16px;bottom:24px}
.rc-viewer .rc-pages{bottom:24px;left:16px}
.rc-f{display:block;min-width:0;padding:6px 12px 7px;border:1px solid var(--rc-field);border-radius:12px;background:var(--hb-s1);cursor:text}
.rc-f>span{display:block;font-size:12px;color:var(--hb-t2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-f input,.rc-f select{display:block;width:100%;min-height:24px;border:0;padding:0;background:none;color:var(--hb-t1);
 font:inherit;font-size:16px;font-weight:500;line-height:1.4;font-variant-numeric:tabular-nums;outline:0;appearance:none}
.rc-f select option{color:#111}
.rc-f:focus-within{border-color:var(--hb-ac);box-shadow:0 0 0 1px var(--hb-ac)}
.rc-f[data-warn]{border-color:var(--hb-warn);box-shadow:0 0 0 1px var(--hb-warn)}
.rc-f[data-invalid]{border-color:var(--rc-danger-ink);box-shadow:0 0 0 1px var(--rc-danger-ink)}
.rc-f input::placeholder{color:var(--hb-t3);opacity:1}
.rc-f-total input{font-weight:700}
.rc-fg{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}
.rc-fg>.rc-f{grid-column:span 2}
.rc-fg>.rc-f-wide{grid-column:span 3}
.rc-head-fields{padding:12px;border-radius:16px;background:var(--hb-s2)}
.rc-head-fields .rc-ed-actions{margin-top:10px}
.rc-sum{display:flex;align-items:center;gap:12px;width:100%;padding:14px 16px;border:0;border-radius:16px;background:var(--hb-s2);
 color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer;position:relative}
.rc-sum-main{flex:1;min-width:0;display:grid;gap:1px}
.rc-sum-main b{font-size:18px;font-weight:600;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-sum-main span{font-size:13px;color:var(--hb-t2);overflow-wrap:anywhere}
.rc-sum-total{font-size:26px;font-weight:650;letter-spacing:-.03em;white-space:nowrap;font-variant-numeric:tabular-nums}
.rc-sum>.hb-svg-icon,.rc-ir>.hb-svg-icon,.rc-fold>.hb-svg-icon{color:var(--hb-t2);flex:none}
.rc-sum [data-invalid],.rc-sum-total[data-invalid]{color:var(--rc-danger-ink)}
.rc-lh{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:22px 0 8px}
.rc-lh h3{font-size:15px;font-weight:600}
.rc-lh span{font-size:13px;color:var(--hb-t2)}
.rc-irows{margin:0;padding:0;list-style:none;border-top:1px solid var(--hb-b1)}
.rc-irows>li{border-bottom:1px solid var(--hb-b1)}
.rc-ir{display:grid;grid-template-columns:minmax(0,1fr) auto 84px 18px;gap:12px;align-items:center;width:100%;min-height:44px;
 padding:0 2px;border:0;background:none;color:var(--hb-t1);font:inherit;font-size:15px;text-align:left;cursor:pointer}
.rc-ir-name{display:flex;align-items:baseline;gap:8px;min-width:0;font-weight:500}
.rc-ir-name>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-ir-name em{flex:none;font-style:normal;font-size:13px;color:var(--hb-ok);font-weight:500}
.rc-ir-qty{color:var(--hb-t2);font-size:14px;white-space:nowrap;text-align:right}
.rc-ir-price{font-weight:600;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.rc-ir-flag{display:grid;place-items:center;color:var(--rc-warning-ink)}
.rc-ir[data-flag] .rc-ir-price{color:var(--rc-warning-ink)}
.rc-ir-price[data-missing]{font-weight:500;color:var(--hb-t2)}
.rc-irows>li.rc-ed{margin:6px 0;padding:12px;border-radius:14px;background:var(--hb-s2);border-bottom:0}
.rc-ed-grid{display:grid;grid-template-columns:1fr 1fr 1.2fr 1.5fr;gap:8px}
.rc-ed-name{grid-column:1/-1;display:flex;align-items:center;gap:8px}
.rc-ed-name .rc-f{flex:1}
.rc-ed-remove{flex:none}
.rc-ed-note{font-size:13px;margin-top:8px}
.rc-hint{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:14px;color:var(--hb-t1)}
.rc-hint>.hb-svg-icon{color:var(--rc-warning-ink);flex:none}
.rc-ed-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}
.rc-addl{display:flex;align-items:center;gap:8px;min-height:48px;border:0;background:none;padding:0 2px;
 color:var(--hb-ac);font:inherit;font-weight:600;cursor:pointer;width:fit-content}
.rc-fold-box{border:1px solid var(--hb-b1);border-radius:12px;margin-top:4px}
.rc-fold{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:56px;padding:8px 14px;
 border:0;background:none;color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer;border-radius:12px}
.rc-fold>span{display:grid;min-width:0}
.rc-fold b{font-weight:500}
.rc-fold>span>span{font-size:13px;color:var(--hb-t2);overflow-wrap:anywhere}
.rc-fold>.hb-svg-icon{transform:rotate(90deg);transition:transform var(--hb-dur-base,150ms)}
.rc-fold[aria-expanded=true]>.hb-svg-icon{transform:rotate(-90deg)}
.rc-ident-fields{padding:0 12px 12px}
.rc-review-foot{display:flex;align-items:center;gap:12px;width:100%}
.rc-check{flex:1;display:flex;align-items:center;justify-content:flex-end;gap:10px;font-size:14px;min-width:0}
.rc-check>span{display:grid;min-width:0}
.rc-check b{font-weight:600}
.rc-check span span{font-size:13px;color:var(--hb-t2)}
.rc-check[data-tone=ok]>.hb-svg-icon{color:var(--hb-ok)}
.rc-check[data-tone=warn]>.hb-svg-icon{color:var(--rc-warning-ink)}
.rc-check[data-tone=info]>.hb-svg-icon{color:var(--hb-t2)}
.rc-check>.hb-svg-icon{flex:none}
.rc-save{min-width:200px}
.rc-page .hb-btn.rc-save[data-variant=secondary]{color:var(--hb-t1)}
@media (max-width:760px){
 .rc-page .hb-scrim:has(.rc-review){padding:0;place-items:stretch}
 .rc-page .hb-sheet:has(.rc-review),.rc-page .hb-sheet:has(.rc-review[data-photo]){width:100%;height:100dvh;max-height:100dvh;border:0;border-radius:0}
 .rc-page .hb-sheet:has(.rc-review) .hb-sheet-head{padding:8px 16px}
 .rc-page .hb-sheet:has(.rc-review) .hb-sheet-head h2{font-size:18px}
 .rc-page .hb-sheet:has(.rc-review) .hb-sheet-body,.rc-page .hb-sheet:has(.rc-review[data-photo]) .hb-sheet-body{overflow:auto;padding:0}
 .rc-page .hb-sheet:has(.rc-review) .hb-sheet-foot{padding:10px 16px calc(16px + env(safe-area-inset-bottom));border-top:1px solid var(--hb-b1)}
 .rc-head-expand{display:inline-flex}
 .rc-review,.rc-review[data-photo]{display:block;height:auto;padding:0}
 .rc-review[data-photo] .rc-review-data{overflow:visible}
 .rc-review-data{padding:14px 16px 16px!important}
 .rc-photo{display:flex;flex-direction:column;height:auto;border-radius:0}
 .rc-photo>.rc-zoom{position:relative;inset:auto;height:250px;flex:none}
 .rc-photo .rc-pages{position:static;align-self:flex-start;margin:0 0 0 8px;padding:10px 6px 12px;background:none}
 .rc-photo .rc-zoom-tools{display:none}
 .rc-fg{grid-template-columns:repeat(20,minmax(0,1fr));gap:8px}
 .rc-head-fields .rc-fg>.rc-f-wide{grid-column:span 10}
 .rc-head-fields .rc-fg>.rc-f:nth-child(3){grid-column:span 12}
 .rc-head-fields .rc-fg>.rc-f:nth-child(4){grid-column:span 8}
 .rc-head-fields .rc-fg>.rc-f:nth-child(5){grid-column:1/-1}
 .rc-ident-fields>.rc-f{grid-column:span 10}
 .rc-ident-fields>.rc-f:first-child{grid-column:1/-1}
 .rc-f{padding:6px 11px 7px}
 .rc-ed-grid{grid-template-columns:1fr 1fr}
 .rc-ed-actions .hb-btn{flex:1;padding:0 8px}
 .rc-ir{grid-template-columns:minmax(0,1fr) auto 64px 16px;gap:10px;min-height:48px}
 .rc-ir-unit{display:none}
 .rc-fg.rc-wf>.rc-f{grid-column:span 10}
 .rc-fg.rc-wf>.rc-f-full{grid-column:1/-1}
 .rc-sum{padding:14px;gap:10px}
 .rc-sum .rc-mark{width:32px!important;height:32px!important;font-size:15px!important}
 .rc-sum-total{font-size:22px}
 .rc-review-foot{flex-wrap:wrap;gap:8px 10px}
 .rc-check{order:-1;flex:1 0 100%;justify-content:flex-start}
 .rc-review-foot .hb-btn{flex:1;padding:0 10px}
 .rc-review-foot .rc-save{flex:1.4;min-width:0}
 .rc-foot-gap{display:none}
}
@media (max-width:400px){
 .rc-sum{gap:8px;padding-inline:12px}
 .rc-sum>.hb-svg-icon{display:none}
 .rc-sum-total{font-size:20px}
}
.rc-round{display:inline-grid;place-items:center;flex:none;width:44px;height:44px;border:0;border-radius:50%;
 background:var(--hb-fill-strong);color:var(--hb-t1);cursor:pointer}
.rc-round:focus-visible,.rc-menu [role=menuitem]:focus-visible,.rc-wr:focus-visible,.rc-link:focus-visible,.rc-doc:focus-visible{outline:2px solid var(--hb-ac);outline-offset:2px}
.rc-round-quiet{background:none}
.rc-more-menu{position:relative;display:inline-flex}
.rc-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:20;display:grid;min-width:180px;padding:6px;border-radius:14px;
 background:var(--hb-s1);border:1px solid var(--hb-b2);box-shadow:var(--hb-elev-2)}
.rc-menu [role=menuitem]{display:flex;align-items:center;min-height:44px;padding:0 12px;border:0;border-radius:10px;background:none;
 color:var(--hb-t1);font:inherit;font-weight:500;text-align:left;cursor:pointer}
.rc-menu [role=menuitem]:hover{background:var(--hb-fill-strong)}
.rc-menu [role=menuitem][data-danger]{color:var(--rc-danger-ink)}
.rc-wgroup+.rc-wgroup{margin-top:8px}
.rc-wr{position:relative;display:flex;align-items:center;gap:14px;width:100%;min-height:72px;padding:10px 16px;border:0;
 background:none;color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer}
.rc-rows li+li .rc-wr::before{content:"";position:absolute;top:0;left:16px;right:16px;height:1px;background:var(--hb-b1)}
.rc-wr[aria-current=true]{background:var(--hb-sel)}
/* ten dashes in viewBox units (r 44.4); the shared 2 4 pattern is under one pixel at 36 px */
.rc-wr .hb-ring[data-held] .hb-ring-track{stroke:var(--hb-t3);stroke-dasharray:15 12.925}
.rc-wr-main{flex:1;min-width:0;display:grid;gap:2px}
.rc-wr-main b{font-weight:600;font-size:16px;letter-spacing:-.01em;overflow-wrap:anywhere}
.rc-wr-shop{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--hb-t2);min-width:0}
.rc-wr-rem{display:grid;justify-items:end;gap:2px;text-align:right;white-space:nowrap}
.rc-wr-rem b{font-size:16px;font-weight:600}
.rc-wr-rem span{font-size:13px;color:var(--hb-t2)}
.rc-wr[data-state=ends_soon] .rc-wr-rem b{color:var(--rc-warning-ink)}
.rc-wr[data-state=ended] .rc-wr-rem b,.rc-wr[data-state=ended] .rc-wr-main b{color:var(--hb-t2);font-weight:500}
.rc-wgroup[data-group=soon] .rc-rows{background:color-mix(in srgb,var(--hb-warn) 7%,var(--hb-s1));
 border-color:color-mix(in srgb,var(--hb-warn) 32%,var(--hb-b1))}
.rc-wdetail{padding:28px;gap:0}
.rc-dh{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.rc-dh-main{min-width:0;display:grid;gap:4px}
.rc-wname{font-size:22px;font-weight:650;letter-spacing:-.02em;overflow-wrap:anywhere}
.rc-dh-sub{display:flex;align-items:center;gap:8px;color:var(--hb-t2);font-size:14px}
.rc-dh-acts{display:flex;gap:10px;align-items:center;flex:none}
.rc-dh-acts .hb-btn{color:var(--hb-t1)}
.rc-life{margin-top:24px;padding:20px;border-radius:16px;background:var(--hb-s2)}
.rc-life-top{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.rc-life-top strong{font-size:28px;font-weight:650;letter-spacing:-.03em}
.rc-life-top span{color:var(--hb-t2);font-size:14px}
.rc-life[data-state=ended] .rc-life-top strong{color:var(--hb-t2)}
.rc-tl{position:relative;height:6px;margin:40px 0 12px;border-radius:6px;
 background:linear-gradient(90deg,var(--hb-fill-strong) var(--rc-elapsed),var(--hb-ok) var(--rc-elapsed))}
.rc-life[data-state=ends_soon] .rc-tl{background:linear-gradient(90deg,var(--hb-fill-strong) var(--rc-elapsed),var(--hb-warn) var(--rc-elapsed))}
.rc-tl-now{position:absolute;top:50%;left:var(--rc-elapsed);width:3px;height:18px;margin:-9px 0 0 -1px;border-radius:2px;background:var(--hb-t1)}
.rc-tl-label{position:absolute;bottom:14px;left:clamp(0px,calc(var(--rc-elapsed) - 1px),calc(100% - 40px));font-size:13px;font-weight:600;white-space:nowrap}
.rc-life-ends{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13px;color:var(--hb-t2);margin-top:12px}
.rc-tl+.rc-life-ends{margin-top:0}
.rc-wcols{display:grid;gap:24px;margin-top:24px}
.rc-wcols[data-photo]{grid-template-columns:240px minmax(0,1fr)}
.rc-docs{display:grid;gap:8px}
.rc-doc{position:relative;display:block;height:224px;padding:0;border:0;border-radius:16px;overflow:hidden;background:#3a332c;cursor:pointer}
.rc-doc img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.rc-doc-zoom{position:absolute;right:8px;bottom:8px;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;
 background:rgb(18 20 24/82%);color:#fff}
.rc-facts{border:1px solid var(--hb-b1);border-radius:16px;padding:16px 16px 4px;align-self:start;min-width:0}
.rc-facts dl{display:grid;gap:12px;margin:0 0 14px}
.rc-facts dt{font-size:13px;color:var(--hb-t2)}
.rc-facts dd{margin:0;font-weight:500;overflow-wrap:anywhere}
.rc-link{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:8px 0;border:0;border-top:1px solid var(--hb-b1);
 background:none;color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer}
.rc-facts dl:empty+.rc-link,.rc-facts>.rc-link:first-child{border-top:0}
.rc-link>span{flex:1;display:grid}
.rc-link b{font-weight:600}
.rc-link>span>span{font-size:13px;color:var(--hb-t2)}
.rc-link>.hb-svg-icon{color:var(--hb-t2)}
.rc-tools{display:flex;gap:10px;margin-bottom:8px}
.rc-tools .rc-search{flex:1;min-width:0}
.rc-wf>.rc-f{grid-column:span 3}
.rc-fg>.rc-f-full{grid-column:1/-1}
.rc-note-box{margin-top:12px;border:0}
.rc-note-box .rc-fold{border:1px solid var(--hb-b1)}
.rc-note textarea{display:block;width:100%;min-height:72px;border:0;padding:0;background:none;color:var(--hb-t1);font:inherit;
 font-size:16px;resize:vertical;outline:0}
.rc-foot-gap{flex:1}
@container rc-page (min-width:720px){
 .rc-bar{grid-template-columns:minmax(0,1fr) minmax(240px,300px) minmax(0,1fr);min-height:64px}
 .rc-tabs{grid-column:2;grid-row:1}
 .rc-split{grid-template-columns:minmax(300px,400px) minmax(0,1fr);gap:24px;align-items:start}
}
@container rc-page (min-width:980px){
 .rc-dcols[data-aside]{grid-template-columns:minmax(0,1fr) 232px;gap:36px}
}
@media (max-width:600px){
 .rc-page [data-testid=rc-warranty-picker]{width:100%}
}
@container rc-page (max-width:719px){
 .rc-page .rc-main{gap:14px}
 .rc-split[data-detail=open] .rc-list-pane{display:none}
 .rc-split[data-detail=closed] .rc-detail-pane{display:none}
 .rc-phone-bar{display:flex}
 .rc-add{width:56px;height:56px;min-height:56px;padding:0;border-radius:50%}
 .rc-add .hb-icon{margin:0}
 .rc-add .rc-add-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .rc-page[data-phone-detail=open] .rc-bar{display:none}
 .rc-tool{width:46px;padding:0}
 .rc-tool span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .rc-row[aria-current=true]{background:none}
 .rc-detail.rc-rdetail{padding:0;background:none;border:0;box-shadow:none;border-radius:0}
 .rc-rdetail .rc-phone-bar{margin-bottom:12px}
 .rc-dbody{padding:20px;background:var(--hb-s1);border:1px solid var(--hb-b1);border-radius:18px;box-shadow:var(--hb-card-shadow)}
 .rc-total{font-size:26px}
 .rc-rdetail .rc-dh{display:grid;grid-template-columns:36px minmax(0,1fr) auto;gap:2px 12px;align-items:center}
 .rc-rdetail :is(.rc-dh-id,.rc-dh-main,.rc-dh-title){display:contents}
 .rc-rdetail .rc-dh-acts{grid-column:3;grid-row:1}
 .rc-rdetail .rc-detail-shop{grid-column:2;grid-row:1}
 .rc-rdetail :is(.rc-dh-number,.rc-dh-meta){grid-column:2 / -1}
 .rc-lines li{grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;padding:10px 0}
 .rc-line-qty{grid-column:1;grid-row:2;text-align:left;font-size:13px}
 .rc-line-price{grid-column:2;grid-row:1 / span 2}
 .rc-detail-actions .hb-btn{flex:1;padding:0 8px}
 .rc-filter-fields{grid-template-columns:minmax(0,1fr)}
 .rc-wdetail{padding:4px 0 16px;background:none;border:0;box-shadow:none;border-radius:0}
 .rc-wdetail .rc-phone-bar{margin-bottom:12px}
 .rc-wdetail .rc-life{background:var(--hb-s1);border:1px solid var(--hb-b1)}
 .rc-wcols[data-photo]{grid-template-columns:minmax(0,1fr)}
 .rc-doc{height:230px}
 .rc-facts{background:var(--hb-s1)}
 .rc-wr{gap:12px}
}
`;
