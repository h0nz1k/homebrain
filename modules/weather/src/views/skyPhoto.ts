import clear from './assets/sky-light-clear.webp?no-inline';
import grey from './assets/sky-light-grey.webp?no-inline';
import partly from './assets/sky-light-partly.webp?no-inline';
import partlyMobile from './assets/sky-light-partly-mobile.webp?no-inline';
import rain from './assets/sky-light-rain.webp?no-inline';
import storm from './assets/sky-light-storm.webp?no-inline';

import { SKY_PHOTOS } from './sky.js';

const photos = { clear, partly, grey, rain, storm };

/** Only the full forecast owns an image. Scroll positions and selected days cannot recrop it. */
function rules(theme: 'light' | 'system'): string {
  const scope = `[data-theme='${theme}'] .wx-forecast[data-wx-bright]`;
  const scenes = Object.keys(SKY_PHOTOS).map((scene) => `[data-sky='${scene}']`);
  const photo = `${scope}:is(${scenes.join(',')})`;
  return `
${Object.entries(SKY_PHOTOS)
  .map(
    ([scene, photo]) =>
      `${scope}[data-sky='${scene}']{--wx-sky-photo:url(${JSON.stringify(photos[photo])})}`,
  )
  .join('\n')}
${scope}:is([data-sky='day-clear'],[data-sky='day-partly']) .wx-sky{--wx-sky-position:50% top}
${scope}[data-sky='day-partly'] .wx-sky{container-type:size}
${scope}[data-sky$='-grey'] .wx-sky{--wx-sky-position:right 68%}
@container (aspect-ratio < 1){
  ${scope}[data-sky='day-partly'] .wx-sky::before{--wx-sky-photo:url(${JSON.stringify(partlyMobile)});--wx-sky-position:left top}
}
${photo} .wx-sky{background:linear-gradient(165deg,var(--sky-la),var(--sky-lb))}
${photo} .wx-sky::before{
  content:"";position:absolute;inset:0;
  background:var(--wx-sky-photo) var(--wx-sky-position,right top)/cover no-repeat
}
/* Let the pale gradient veil the clouds without hiding the fallback if the image fails. */
${scope}[data-sky$='-fog'] .wx-sky::before{opacity:.22}
/* Rain and thunder have bright clouds under white labels. Apply one uniform tint
   over its entire extent, including the observation and the Teď column. */
${scope}[data-sky='day-rain'] .wx-sky::before{background-color:#8594a8;background-blend-mode:multiply}
${scope}[data-sky='day-storm'] .wx-sky::before{background-color:#c3cfe0;background-blend-mode:multiply}
/* Reserve a little unobstructed sky above the reading surface. Fog has no sky to show: its
   veil lies behind the hero, which keeps the inset of a card without a photo. */
@media (max-width:900px){
  ${photo}:not([data-sky$='-fog']) .wx-hero{padding-top:clamp(64px,18vw,124px)}
  ${scope}[data-sky$='-grey'] .wx-sky{--wx-sky-position:right center}
  ${scope}[data-sky='day-rain'] .wx-sky{--wx-sky-position:center}
  ${scope}[data-sky='day-storm'] .wx-sky{--wx-sky-position:80% center}
}
`;
}

/** Day and low-sun photo rules for explicit light mode and for a system theme resolved to light. */
export const lightSkyPhotoCss = `
${rules('light')}
@media (prefers-color-scheme:light){
${rules('system')}
}
`;
