import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { shopName } from '@homebrain/module-family';
import { ShopLogosContext, shopLogoUrl } from './shopLogos.js';

/**
 * Shop name with the owner's logo in front of it (#303), shared by the offer row, the detail
 * sheet and the shop chips. The name always stays as text; the logo is decorative (`alt=""`).
 *
 * Where it ends: the logo sits on a small light plate of a fixed size per `size`, so nothing
 * jumps when it loads. In a row the plate is shown only where it does not make the row taller
 * (checked before paint and again when the row width changes). No manifest, an unknown shop or
 * a broken file = only the name, without a gap. The Rodina card does not use it.
 */
export function ShopName({
  shop,
  size = 'row',
}: {
  shop: string;
  size?: 'row' | 'detail' | 'chip';
}) {
  const logos = useContext(ShopLogosContext);
  const url = shopLogoUrl(logos, shop);
  const [failed, setFailed] = useState<string | null>(null);
  const logo = url !== null && failed !== url;
  const plate = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = plate.current;
    const row = size === 'row' ? el?.closest<HTMLElement>('.sp-row') : null;
    if (!el || !row) return undefined;
    // `hidden` is set on the DOM only: React never renders it, so it is ours to toggle.
    let width = -1;
    const fit = () => {
      const now = row.getBoundingClientRect().width;
      if (now === width) return;
      width = now;
      el.hidden = true;
      const without = row.getBoundingClientRect().height;
      el.hidden = false;
      el.hidden = row.getBoundingClientRect().height > without + 0.5;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    return () => observer.disconnect();
  }, [logo, size]);
  return (
    <span className="sp-shop" data-size={size} data-logo={logo ? '' : undefined}>
      {logo && (
        <span ref={plate} className="sp-shop-logo" aria-hidden="true">
          <img src={url} alt="" decoding="async" onError={() => setFailed(url)} />
        </span>
      )}
      <span className="sp-shop-name">{shopName(shop)}</span>
    </span>
  );
}
