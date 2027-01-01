import type { OfferImage } from './api.js';

/**
 * Generated pictures of the Nákupy mock (#303): a product photo and leaflet pages drawn as
 * inline SVG, so the dev host, unit tests and e2e never load anything from the internet.
 *
 * Where it ends: invented shapes and words only, no shop logo, no real product photo. A
 * broken data URL stands for a picture that fails to load.
 */

function svgUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const TILE_COLOURS = ['#f7d9a8', '#cfe6c9', '#cfdcf2', '#f2cfd8', '#e6dcc8', '#d9d2ef'];

/** A product pack on white: a carton with a label (portrait, 600 × 800). */
export function productSvg(label: string, colour = '#4f7fc4'): string {
  return svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">` +
      `<rect width="600" height="800" fill="#ffffff"/>` +
      `<polygon points="190,140 410,140 450,220 150,220" fill="${colour}" opacity="0.75"/>` +
      `<rect x="150" y="220" width="300" height="470" rx="14" fill="${colour}"/>` +
      `<rect x="180" y="330" width="240" height="170" rx="10" fill="#ffffff"/>` +
      `<text x="300" y="430" font-family="sans-serif" font-size="44" font-weight="700" text-anchor="middle" fill="#223">${label}</text>` +
      `</svg>`,
  );
}

/**
 * A leaflet page `width` × `height` with a grid of offer tiles; `target` is the tile the
 * offer means, and its `box` is returned in shares of the page.
 */
export function leafletPage(
  width: number,
  height: number,
  cols: number,
  rows: number,
  labels: readonly string[],
  target: number,
): { url: string; box: [number, number, number, number] } {
  const head = Math.round(height * 0.08);
  const pad = Math.round(width * 0.02);
  const tw = (width - pad * (cols + 1)) / cols;
  const th = (height - head - pad * (rows + 1)) / rows;
  let tiles = '';
  let box: [number, number, number, number] = [0, 0, 1, 1];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const x = pad + c * (tw + pad);
      const y = head + pad + r * (th + pad);
      const fs = Math.round(Math.min(tw, th) * 0.13);
      tiles +=
        `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="8" fill="${TILE_COLOURS[i % TILE_COLOURS.length]}"/>` +
        `<circle cx="${x + tw / 2}" cy="${y + th * 0.42}" r="${Math.min(tw, th) * 0.22}" fill="#ffffff" opacity="0.8"/>` +
        `<text x="${x + tw / 2}" y="${y + th * 0.82}" font-family="sans-serif" font-size="${fs}" font-weight="700" text-anchor="middle" fill="#333">${labels[i % labels.length]}</text>` +
        `<rect x="${x + tw - fs * 3.2}" y="${y + fs * 0.4}" width="${fs * 2.8}" height="${fs * 1.5}" rx="4" fill="#d8262d"/>` +
        `<text x="${x + tw - fs * 1.8}" y="${y + fs * 1.5}" font-family="sans-serif" font-size="${fs}" font-weight="700" text-anchor="middle" fill="#fff">${19 + i * 10}</text>`;
      if (i === target) box = [x / width, y / height, tw / width, th / height];
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="#fffdf6"/>` +
    `<rect width="${width}" height="${head}" fill="#d8262d"/>` +
    `<text x="${pad * 2}" y="${head * 0.68}" font-family="sans-serif" font-size="${head * 0.5}" font-weight="800" fill="#fff">AKCE TÝDNE</text>` +
    tiles +
    `</svg>`;
  return { url: svgUrl(svg), box };
}

const PORTRAIT = leafletPage(
  800,
  1130,
  3,
  4,
  [
    'Káva',
    'Čaj',
    'Kakao',
    'Sušenky',
    'Oplatky',
    'Müsli',
    'Rýže',
    'Mouka',
    'Cukr',
    'Sůl',
    'Olej',
    'Ocet',
  ],
  0,
);
const LANDSCAPE = leafletPage(1400, 900, 4, 2, ['Jogurt', 'Tvaroh', 'Sýr', 'Máslo'], 0);

export const MOCK_PICTURES: Readonly<
  Record<'product' | 'portrait' | 'landscape' | 'broken', OfferImage>
> = {
  product: { url: productSvg('Mléko'), kind: 'product', box: null },
  portrait: { url: PORTRAIT.url, kind: 'leaflet', box: PORTRAIT.box },
  landscape: { url: LANDSCAPE.url, kind: 'leaflet', box: LANDSCAPE.box },
  // Not a picture: the browser fires `error` without any request.
  broken: { url: 'data:image/png;base64,AAAA', kind: 'product', box: null },
};
