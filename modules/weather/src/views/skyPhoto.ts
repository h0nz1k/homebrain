import clear from './assets/sky-light-clear.webp?no-inline';
import grey from './assets/sky-light-grey.webp?no-inline';
import partly from './assets/sky-light-partly.webp?no-inline';
import partlyMobile from './assets/sky-light-partly-mobile.webp?no-inline';
import rain from './assets/sky-light-rain.webp?no-inline';
import storm from './assets/sky-light-storm.webp?no-inline';

const photos = { clear, partly, grey, rain, storm };

/** Paint the photo above the fallback gradient and confine contrast surfaces to hero content. */
function rules(theme: 'light' | 'system'): string {
  const scope = `[data-theme='${theme}'] .wx-hero[data-wx-bright]`;
  const scenes = Object.keys(photos).map((group) => `[data-sky='day-${group}']`);
  const photoHero = `${scope}:is(${scenes.join(',')})`;
  return `
${Object.entries(photos)
  .map(
    ([group, href]) =>
      `${scope}[data-sky='day-${group}']{--wx-sky-photo:url(${JSON.stringify(href)})}`,
  )
  .join('\n')}
${scope}:is([data-sky='day-clear'],[data-sky='day-partly']) .wx-sky{--wx-sky-position:50% top}
${scope}[data-sky='day-partly'] .wx-sky{container-type:size}
${scope}[data-sky='day-grey'] .wx-sky{--wx-sky-position:right 68%}
@container (aspect-ratio < 1){
  ${scope}[data-sky='day-partly'] .wx-sky::before{--wx-sky-photo:url(${JSON.stringify(partlyMobile)});--wx-sky-position:left top}
}
${photoHero}{
  --wx-scrim-rgb:246,250,255;
  --wx-scrim-alpha:1;
  --wx-scrim-blur:none;
  --wx-scrim-edge:rgba(255,255,255,.2);
  --wx-ink2:#1d3046;
  --wx-ink3:#26384d;
  --wx-ink4:var(--wx-ink3);
  --wx-glass:rgba(var(--wx-scrim-rgb),var(--wx-scrim-alpha));
  --wx-pill:rgba(128,144,163,.16);
  background:var(--hb-s1)
}
${photoHero} .wx-sky{background:linear-gradient(165deg,var(--sky-la),var(--sky-lb))}
${photoHero} .wx-sky::before{
  content:"";position:absolute;inset:0;
  background:var(--wx-sky-photo) var(--wx-sky-position,right top)/cover no-repeat
}
${photoHero} .wx-sky::after{content:none}
${scope}:is([data-sky='day-rain'],[data-sky='day-storm']){
  --wx-scrim-rgb:10,20,36;
  --wx-scrim-edge:rgba(223,237,255,.18);
  --wx-ink:#fff;
  --wx-ink2:#eff5ff;
  --wx-ink3:#e3edfb;
  --wx-line:rgba(255,255,255,.23);
  --wx-glass-edge:var(--wx-scrim-edge);
  --wx-pill:rgba(255,255,255,.12);
  --wx-sun:#ffe089;
  --wx-drop:#a8d4ff;
  --wx-moon:#e8eeff;
  --wx-pop:#cae4ff
}
/* Keep a solid surface if the browser cannot blur or the user requests less transparency. */
@supports (backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px)){
  @media (prefers-reduced-transparency:no-preference){
    ${photoHero}{--wx-scrim-alpha:.45;--wx-scrim-blur:blur(12px)}
    ${scope}:is([data-sky='day-rain'],[data-sky='day-storm']){--wx-scrim-alpha:.66}
  }
}
${photoHero} :is(.wx-hero-summary,.wx-hero-forecast,.wx-hw){
  background:var(--wx-glass);
  -webkit-backdrop-filter:var(--wx-scrim-blur);
  backdrop-filter:var(--wx-scrim-blur)
}
${photoHero} :is(.wx-hero-summary,.wx-hero-forecast){
  display:block;
  inline-size:fit-content;
  max-inline-size:100%;
  padding:12px 16px;
  border-radius:24px;
  box-shadow:inset 0 0 0 1px var(--wx-scrim-edge),0 0 14px rgba(var(--wx-scrim-rgb),.12)
}
${photoHero} .wx-hero-forecast{margin-top:10px}
${photoHero} .wx-hero-src{padding-top:0}
${photoHero} .wx-hours{
  margin:0 0 8px;padding:0 0 8px;border-top:0;border-bottom:1px solid var(--wx-line);
  -webkit-mask-image:none;mask-image:none
}
${photoHero} .wx-hw[data-level]{
  background:linear-gradient(145deg,rgba(var(--wx-sev),.16),transparent 72%),var(--wx-glass)
}
/* Let the summary size both scrims while the hourly row keeps its own scroll area. */
@media (width > 900px){
  ${photoHero} .wx-hero-main{inline-size:fit-content}
  ${photoHero} :is(.wx-hero-summary,.wx-hero-forecast){inline-size:auto}
  ${photoHero} .wx-hero-forecast{contain:inline-size}
}
/* Reserve three fifths of the photo for unobstructed sky as the summary grows. */
@media (max-width:900px){
  ${photoHero}{
    grid-template-columns:minmax(0,1fr);
    grid-template-rows:minmax(216px,3fr) minmax(144px,2fr) auto auto;
    gap:12px;padding:0 0 16px
  }
  ${photoHero} .wx-hero-main{display:contents}
  ${photoHero} .wx-sky{grid-row:1/3;grid-column:1/2}
  ${scope}[data-sky='day-grey'] .wx-sky{--wx-sky-position:right center}
  ${scope}[data-sky='day-rain'] .wx-sky{--wx-sky-position:center}
  ${scope}[data-sky='day-storm'] .wx-sky{--wx-sky-position:80% center}
  ${photoHero} .wx-hero-summary{
    grid-row:2;align-self:end;margin-inline:16px;margin-block:auto 16px;max-inline-size:calc(100% - 32px)
  }
  ${photoHero} :is(.wx-hero-forecast,.wx-hw){
    --wx-ink:#0c1a2e;--wx-ink2:#1d3046;--wx-ink3:#26384d;--wx-ink4:var(--wx-ink3);
    --wx-line:rgba(12,26,46,.12);--wx-pill:rgba(12,26,46,.08);
    --wx-sun:#e39a0b;--wx-drop:#1f6fc4;--wx-moon:#44506a;--wx-pop:#0b4386;
    margin:0 20px;
    -webkit-backdrop-filter:none;backdrop-filter:none
  }
  ${photoHero} .wx-hero-forecast{
    grid-row:3;padding:0;
    max-inline-size:calc(100% - 40px);
    background:none;box-shadow:none
  }
  ${photoHero} .wx-hw{grid-row:4;background:var(--hb-s2)}
  ${photoHero} .wx-hw[data-level]{
    background:linear-gradient(145deg,rgba(var(--wx-sev),.14),transparent 72%),var(--hb-s1)
  }
}
@media (max-width:600px){
  ${photoHero} .wx-hero-summary{padding-inline:12px}
  ${photoHero} .wx-hero-now{gap:12px}
  ${photoHero} .wx-hero-t{font-size:clamp(54px,18vw,76px)}
  ${photoHero} .wx-ic--hero{flex-shrink:1;min-inline-size:32px}
}
`;
}

/** Daytime photo rules for explicit light mode and for a system theme resolved to light. */
export const lightSkyPhotoCss = `
${rules('light')}
@media (prefers-color-scheme:light){
${rules('system')}
}
`;
