/**
 * Shop mark of the Účtenky page (#296): a rounded tile with the shop's initial in the shop's
 * colour pair, so rows, chips and headers can be told apart at a glance. Known shops get
 * their fill/ink pair (ink ≥ 4.5:1 on the fill in both themes); an unknown shop gets neutral
 * tokens; an empty shop gets a neutral tile with a receipt icon. It is decorative only
 * (`aria-hidden`): the shop name is always printed as text next to it. No logos.
 */
import { shopName } from './format.js';
import { RcIcon } from './icons.js';

/** Fill and ink of the known shops; the same pairs tint selected shop chips. */
export const SHOP_COLORS: Readonly<Record<string, { fill: string; ink: string }>> = {
  Albert: { fill: '#245bc9', ink: '#ffffff' },
  Lidl: { fill: '#f5c400', ink: '#1a1a1a' },
  'Rohlik.cz': { fill: '#147342', ink: '#ffffff' },
  Kaufland: { fill: '#c41412', ink: '#ffffff' },
  Penny: { fill: '#bd292f', ink: '#ffffff' },
};

export type ShopKind = 'known' | 'unknown' | 'empty';

/** Which look a shop gets: its own colours, neutral with an initial, or neutral with an icon. */
export function shopKind(shop: string | null | undefined): ShopKind {
  const name = shopName(shop ?? '').trim();
  if (!name) return 'empty';
  return SHOP_COLORS[name] ? 'known' : 'unknown';
}

/** First letter of the shown shop name („Rohlik.cz“ → „R“), or '' for an empty shop. */
export function shopInitial(shop: string | null | undefined): string {
  const name = shopName(shop ?? '').trim();
  const first = name.match(/\p{L}|\p{N}/u)?.[0] ?? '';
  return first.toLocaleUpperCase('cs');
}

/** CSS that gives every `[data-shop=…]` element inside the page its colour pair. */
export function shopColorCss(scope: string): string {
  return Object.entries(SHOP_COLORS)
    .map(
      ([name, pair]) =>
        `${scope} [data-shop="${name}"]{--rc-shop-fill:${pair.fill};--rc-shop-ink:${pair.ink}}`,
    )
    .join('\n');
}

/** Decorative shop tile; pass `size` 28–44 px. The shop name must be shown as text nearby. */
export function ShopMark({ shop, size = 32 }: { shop: string | null | undefined; size?: number }) {
  const kind = shopKind(shop);
  const name = shopName(shop ?? '').trim();
  return (
    <span
      className="rc-mark"
      data-kind={kind}
      data-shop={kind === 'known' ? name : undefined}
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.47) }}
    >
      {kind === 'empty' ? (
        <RcIcon name="receipt" size={Math.round(size * 0.6)} />
      ) : (
        shopInitial(shop)
      )}
    </span>
  );
}
