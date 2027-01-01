import { useState, type CSSProperties } from 'react';
import { Icon } from '@homebrain/ui';
import type { OfferImage } from './api.js';
import { crop, inner, widen, type Box } from './crop.js';

export const LEAFLET_CAPTION = 'Výřez z letáku, může být vidět i vedlejší zboží.';
export const PRODUCT_CAPTION = 'Fotka od obchodu';
export const PICTURE_ERROR = 'Obrázek se nepodařilo načíst.';

type Loaded = { width: number; height: number };

/**
 * Picture at the top of the offer detail (#303): the shop's product photo, or only the `box`
 * part of a leaflet page. Rendered (and so requested) only when the detail opens.
 *
 * Why: a photo helps to recognise the product; a leaflet cut-out may also show its neighbour
 * (about 1 in 12 mainly does), so its caption says so and a tap shows the surroundings.
 * Where it ends: a fixed-height frame on a light plate (nothing jumps, contain), a quiet
 * placeholder while loading, one line instead of the frame on a load error. No zoom viewer,
 * no download by HomeBrain; the browser loads the picture without a referrer.
 */
export function OfferPicture({ image, name }: { image: OfferImage; name: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  if (failed) {
    return (
      <p className="sp-pic-error" data-testid="sp-pic-error">
        {PICTURE_ERROR}
      </p>
    );
  }
  const leaflet = image.kind === 'leaflet' && image.box !== null;
  const img = (style?: CSSProperties) => (
    <img
      className="sp-pic-img"
      src={image.url}
      alt={leaflet ? `Výřez z letáku: ${name}` : name}
      referrerPolicy="no-referrer"
      decoding="async"
      style={style}
      data-testid="sp-pic-img"
      onLoad={(event) => {
        const el = event.currentTarget;
        setLoaded({ width: el.naturalWidth || 1, height: el.naturalHeight || 1 });
      }}
      onError={() => setFailed(true)}
    />
  );
  const wait = !loaded && (
    <span className="sp-pic-wait" aria-hidden="true">
      <Icon name="basket" size={28} />
    </span>
  );
  if (!leaflet) {
    return (
      <figure className="sp-pic" data-kind="product" data-state={loaded ? 'ready' : 'loading'}>
        <div className="sp-pic-frame">
          {wait}
          {img()}
        </div>
        <figcaption>{PRODUCT_CAPTION}</figcaption>
      </figure>
    );
  }
  const box = image.box as Box;
  const shown = zoom ? widen(box) : box;
  const geometry = loaded ? crop(shown, loaded.width, loaded.height) : null;
  const mark = zoom ? inner(box, shown) : null;
  return (
    <figure
      className="sp-pic"
      data-kind="leaflet"
      data-state={loaded ? 'ready' : 'loading'}
      data-zoom={zoom ? '' : undefined}
    >
      <div className="sp-pic-frame">
        {wait}
        <button
          type="button"
          className="sp-pic-zoom"
          aria-pressed={zoom}
          aria-label={zoom ? 'Zpět na výřez' : 'Ukázat výřez s okolím'}
          disabled={!loaded}
          onClick={() => setZoom((on) => !on)}
        >
          <span
            className="sp-pic-crop"
            data-testid="sp-pic-crop"
            style={geometry ? ({ '--sp-crop-r': geometry.ratio } as CSSProperties) : undefined}
          >
            {img(
              geometry
                ? {
                    width: `${geometry.width}%`,
                    left: `${geometry.left}%`,
                    top: `${geometry.top}%`,
                  }
                : undefined,
            )}
            {mark && (
              <span
                className="sp-pic-mark"
                aria-hidden="true"
                style={{
                  left: `${mark.left}%`,
                  top: `${mark.top}%`,
                  width: `${mark.width}%`,
                  height: `${mark.height}%`,
                }}
              />
            )}
          </span>
        </button>
      </div>
      <figcaption>{LEAFLET_CAPTION}</figcaption>
    </figure>
  );
}
