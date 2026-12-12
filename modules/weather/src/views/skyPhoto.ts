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
 * left, so its position is `left top` and the calm field stays under the text. Landscape files
 * keep the sun with `right top`. Rain and storm are darker, so only those groups get a stronger
 * white veil on `.wx-sky::after`.
 */
function cssUrl(href: string): string {
  return `url("${href.replace(/["\\]/g, '\\$&')}")`;
}

/** Photo on top, today's light-theme wash and gradient underneath (one background). */
function stack(href: string, position: string): string {
  return (
    `background-image:${cssUrl(href)},linear-gradient(rgba(255,255,255,.22),rgba(255,255,255,.22)),` +
    `linear-gradient(165deg,var(--sky-la),var(--sky-lb));` +
    `background-size:cover,auto,auto;background-position:${position},center,center;background-repeat:no-repeat`
  );
}

function rules(scope: string): string {
  const photo = (group: string, href: string, position = 'right top') =>
    `${scope}[data-sky='day-${group}'] .wx-sky::before{content:"";position:absolute;inset:0;${stack(href, position)}}`;
  return `
${photo('clear', clear)}
${photo('grey', grey)}
${photo('rain', rain)}
${photo('storm', storm)}
${scope}[data-sky='day-partly'] .wx-sky,${scope}[data-sky='day-rain'] .wx-sky,${scope}[data-sky='day-storm'] .wx-sky{container-type:size}
${scope}[data-sky='day-partly'] .wx-sky::before{content:"";position:absolute;inset:0;${stack(partly, 'right top')}}
@container (aspect-ratio < 1){
${scope}[data-sky='day-partly'] .wx-sky::before{${stack(partlyMobile, 'left top')}}
}
${scope}[data-sky='day-rain'] .wx-sky::after{background:linear-gradient(90deg,rgba(255,255,255,.92),rgba(255,255,255,.8) 58%,rgba(255,255,255,.5) 82%,rgba(255,255,255,.18) 100%)}
${scope}[data-sky='day-storm'] .wx-sky::after{background:linear-gradient(90deg,rgba(255,255,255,.9),rgba(255,255,255,.74) 54%,rgba(255,255,255,.4) 80%,rgba(255,255,255,0) 96%)}
@container (aspect-ratio < 1){
${scope}[data-sky='day-rain'] .wx-sky::after,${scope}[data-sky='day-storm'] .wx-sky::after{background:linear-gradient(90deg,rgba(255,255,255,.88),rgba(255,255,255,.64) 62%,rgba(255,255,255,.5))}
}
`;
}

export const lightSkyPhotoCss = `
${rules("[data-theme='light'] .wx-hero[data-wx-bright]")}
@media (prefers-color-scheme:light){
${rules("[data-theme='system'] .wx-hero[data-wx-bright]")}
}
`;
