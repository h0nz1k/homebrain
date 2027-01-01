import { createContext, useEffect, useState } from 'react';
import { z } from 'zod';
import { isAssetFile, loadAssetManifest } from '@homebrain/ui';

/**
 * Optional shop logos (#303): files + `manifest.json` in Home Assistant
 * `/config/www/homebrain/shops/` (served as `/local/homebrain/shops/`), as the heating logo.
 * Never bundled: the repo holds no shop logo. Without a manifest only the names show.
 */
export const SHOP_LOGO_ROOT = '/local/homebrain/shops/';

/** How long the list waits for the manifest before it shows rows without logos. */
export const SHOP_LOGO_WAIT_MS = 1500;

export const shopLogoManifestSchema = z.object({
  schema: z.literal(1),
  logos: z.record(
    z.string().regex(/^[a-z0-9_-]{1,32}$/, 'shop id as in the import'),
    z.string().refine((name) => isAssetFile(name), 'plain file name inside the shops folder'),
  ),
});

export type ShopLogos = Readonly<Record<string, string>>;

export function parseShopLogoManifest(data: unknown): ShopLogos | null {
  const parsed = shopLogoManifestSchema.safeParse(data);
  return parsed.success ? parsed.data.logos : null;
}

export function loadShopLogos(): Promise<ShopLogos | null> {
  return loadAssetManifest(SHOP_LOGO_ROOT, parseShopLogoManifest);
}

/** URL of a shop's logo, `null` for an unknown shop or no manifest. */
export function shopLogoUrl(logos: ShopLogos | null | undefined, shop: string): string | null {
  const file = logos && Object.hasOwn(logos, shop) ? logos[shop] : undefined;
  return file ? `${SHOP_LOGO_ROOT}${file}` : null;
}

/**
 * Logos and whether the list may show rows: `ready` once the manifest settled or after
 * `SHOP_LOGO_WAIT_MS`, so rows do not jump when it arrives (a later manifest still applies).
 */
export function useShopLogos(): { logos: ShopLogos | null; ready: boolean } {
  const [state, setState] = useState<{ logos: ShopLogos | null; ready: boolean }>({
    logos: null,
    ready: false,
  });
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      if (live) setState((prev) => (prev.ready ? prev : { ...prev, ready: true }));
    }, SHOP_LOGO_WAIT_MS);
    void loadShopLogos().then((logos) => {
      if (live) setState({ logos, ready: true });
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  return state;
}

/** Logos of the page for every `ShopName` below (row, detail, chips); `null` = names only. */
export const ShopLogosContext = createContext<ShopLogos | null>(null);
