import clear from './assets/sky-light-clear.webp?no-inline';
import grey from './assets/sky-light-grey.webp?no-inline';
import partly from './assets/sky-light-partly.webp?no-inline';
import partlyMobile from './assets/sky-light-partly-mobile.webp?no-inline';
import rain from './assets/sky-light-rain.webp?no-inline';
import storm from './assets/sky-light-storm.webp?no-inline';

/**
 * Stylesheet fragment for the light-theme daytime sky photos.
 * The image sits in the same `background-image` as today's white wash and `--sky-la/--sky-lb`
 * gradient, so a failed load leaves the gradient. Only phase `day` and groups clear, partly,
 * grey, rain and storm are mentioned; snow, low sun, twilight, night and the dark theme keep
 * the rules that already ship. No animation and no script fetches the file — Vite emits the
 * WebP next to the panel bundle and the browser paints it as a CSS background.
 * Portrait partly (`hero width/height < 1`) uses the tall file. That file is brightest on the
 * left, so its position is `left top` and the calm field stays under the text. Landscape partly
 * is `65% top` so clouds reach the left of the hero; other landscape files keep the sun with
 * `right top`. Clear uses an 8% wash — 22% on a high-key frame erased the blue. Rain and storm
 * keep a white veil on `.wx-sky::after`: horizontal on a wide hero, top-to-bottom on a tall one
 * so the photo shows through under the text.
 */
function cssUrl(href: string): string {
  return `url("${href.replace(/["\\]/g, '\\$&')}")`;
}

/**
 * Photo on top, a flat white wash and the sky gradient underneath (one background).
 * `wash` is the wash alpha (default `.22`). A failed image load still paints the gradient.
 */
function stack(href: string, position: string, wash = '.22'): string {
  return (
    `background-image:${cssUrl(href)},linear-gradient(rgba(255,255,255,${wash}),rgba(255,255,255,${wash})),` +
    `linear-gradient(165deg,var(--sky-la),var(--sky-lb));` +
    `background-size:cover,auto,auto;background-position:${position},center,center;background-repeat:no-repeat`
  );
}

function rules(scope: string): string {
  const photo = (group: string, href: string, position = 'right top', wash = '.22') =>
    `${scope}[data-sky='day-${group}'] .wx-sky::before{content:"";position:absolute;inset:0;${stack(href, position, wash)}}`;
  return `
${photo('clear', clear, 'right top', '.08')}
${photo('grey', grey)}
${photo('rain', rain)}
${photo('storm', storm)}
${scope}[data-sky='day-partly'] .wx-sky,${scope}[data-sky='day-rain'] .wx-sky,${scope}[data-sky='day-storm'] .wx-sky{container-type:size}
${scope}[data-sky='day-partly'] .wx-sky::before{content:"";position:absolute;inset:0;${stack(partly, '65% top')}}
@container (aspect-ratio < 1){
${scope}[data-sky='day-partly'] .wx-sky::before{${stack(partlyMobile, 'left top')}}
}
${scope}[data-sky='day-rain'] .wx-sky::after{background:linear-gradient(90deg,rgba(255,255,255,.72),rgba(255,255,255,.54) 58%,rgba(255,255,255,.26) 82%,rgba(255,255,255,.08) 100%)}
${scope}[data-sky='day-storm'] .wx-sky::after{background:linear-gradient(90deg,rgba(255,255,255,.70),rgba(255,255,255,.50) 54%,rgba(255,255,255,.20) 80%,rgba(255,255,255,0) 96%)}
@container (aspect-ratio < 1){
${scope}[data-sky='day-rain'] .wx-sky::after{background:linear-gradient(180deg,rgba(255,255,255,.75) 0%,rgba(255,255,255,.60) 40%,rgba(255,255,255,.30) 70%,rgba(255,255,255,0) 100%)}
${scope}[data-sky='day-storm'] .wx-sky::after{background:linear-gradient(180deg,rgba(255,255,255,.70) 0%,rgba(255,255,255,.55) 40%,rgba(255,255,255,.25) 70%,rgba(255,255,255,0) 100%)}
}
`;
}

export const lightSkyPhotoCss = `
${rules("[data-theme='light'] .wx-hero[data-wx-bright]")}
@media (prefers-color-scheme:light){
${rules("[data-theme='system'] .wx-hero[data-wx-bright]")}
}
`;
