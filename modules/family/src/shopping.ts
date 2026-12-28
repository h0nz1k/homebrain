/**
 * Nákupy (#288): payload types of `homebrain/shopping/*` and the Czech formatting the Family
 * shopping card uses. Only parents (owner / adult, never kiosk) may read it – `canSeeShopping`
 * is the single UI gate; the backend enforces the same roles. No matching or price logic lives
 * here: the backend computes matches, offers and totals, the UI only formats them.
 */
import { NBSP } from '@homebrain/ui';
import type { FamilyRole } from './types.js';

export type MatchLevel = 'confirmed' | 'sure' | 'maybe';

export interface UnitPrice {
  value_h: number | null;
  per: string | null;
  reason: string | null;
}
export interface LastPaid {
  product_id: number;
  name: string;
  shop: string;
  day: string;
  paid_h: number;
  unit: string;
  unit_price: UnitPrice | null;
  match: MatchLevel;
}
export interface ShoppingOffer {
  source: string;
  shop: string;
  name: string;
  detail: string | null;
  price_h: number;
  unit_price: UnitPrice | null;
  valid_from: string | null;
  valid_to: string | null;
  from: boolean;
  needs_card: boolean;
  max_qty: number | null;
  match: MatchLevel;
  url: string | null;
}
export interface OverviewItem {
  uid: string;
  summary: string;
  qty: number;
  subject: string;
  products: Array<{ id: number; name: string; match: MatchLevel }>;
  last_paid: LastPaid | null;
  offers: ShoppingOffer[];
  eshop: ShoppingOffer[];
}
export interface ShopTotal {
  shop: string;
  sum_h: number;
  priced: number;
  missing: number;
  missing_items: string[];
  old_items: string[];
  card_items: string[];
}
export interface ShoppingSuggestion {
  product_id: number;
  name: string;
  every_days: number;
  last_days_ago: number;
  times: number;
}
export interface ShoppingOverview {
  list: { available: boolean; items: OverviewItem[] };
  suggestions: ShoppingSuggestion[];
  totals: {
    shops: ShopTotal[];
    common: { items: string[]; sums_h: Record<string, number> };
  };
  counts: { receipts: number; lines: number; products: number; offers: number };
  imports?: Record<string, unknown>;
}
export interface ReceiptLine {
  product_id: number | null;
  name: string;
  code: string | null;
  qty: number;
  unit: string;
  unit_price_h: number | null;
  total_h: number | null;
  discount_h: number;
  paid_h: number | null;
  returned: boolean;
}
export interface Receipt {
  id: string;
  shop: string;
  store: string | null;
  at: string;
  day: string;
  total_h: number | null;
  currency: string;
  unexplained_h: number;
  items: ReceiptLine[];
}
export interface ShoppingHistoryQuery {
  shop?: string | null;
  text?: string | null;
  month?: string | null;
  page?: number;
  page_size?: number;
}
export interface ShoppingHistory {
  total: number;
  page: number;
  page_size: number;
  receipts: Receipt[];
}
/** `homebrain/shopping/match` confirm / reject of one list text against a product or offer. */
export interface ShoppingMatchInput {
  action: 'confirm' | 'reject' | 'reset';
  text: string;
  product_id?: number;
  offer?: { shop: string; name: string };
}

/** Owner and adult see prices and history; child, kiosk, guest and custom never do. */
export function canSeeShopping(role: FamilyRole | undefined, kiosk: boolean): boolean {
  return !kiosk && (role === 'owner' || role === 'adult');
}

const czkFormat = new Intl.NumberFormat('cs-CZ', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Haléře → „20 Kč“, „15,90 Kč“ (no-break space; whole crowns without decimals). */
export function czk(h: number): string {
  const value = h / 100;
  const text = Number.isInteger(value)
    ? czkFormat.format(value)
    : value.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${text.replace(/\s/g, NBSP)}${NBSP}Kč`;
}

/** „15,90 Kč/l“, or `null` when the package size is unknown (the backend never guesses). */
export function unitPriceLabel(price: UnitPrice | null | undefined): string | null {
  if (!price || price.value_h == null || !price.per) return null;
  return `${czk(price.value_h)}/${price.per}`;
}

/** Shop ID (`lidl`, `albert`, `dm_drogerie`) → display name „Lidl“, „Albert“, „Dm drogerie“. */
export function shopName(shop: string): string {
  const text = shop.replace(/[_-]+/g, ' ').trim();
  return text ? text[0]!.toUpperCase() + text.slice(1) : shop;
}

/** `YYYY-MM-DD` → „2. 3.“ (no-break space), with the year only outside the current one. */
export function dayLabel(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  const base = `${d}.${NBSP}${m}.`;
  return y === now.getFullYear() ? base : `${base}${NBSP}${y}`;
}

/** Day heading of the history: „Dnes“, „Včera“, else „pondělí 2. 3.“. */
export function dayHeading(day: string, now: Date = new Date()): string {
  const key = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  if (day === key(now)) return 'Dnes';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day === key(yesterday)) return 'Včera';
  const [y, m, d] = day.split('-').map(Number);
  const weekday = new Date(y!, m! - 1, d!).toLocaleDateString('cs-CZ', { weekday: 'long' });
  return `${weekday} ${dayLabel(day, now)}`;
}

/** Cheapest valid offer first (running before upcoming), so the card can show just one. */
export function bestOffer(offers: ShoppingOffer[]): ShoppingOffer | null {
  return (
    [...offers]
      .filter((o) => o.match !== 'maybe' || offers.every((x) => x.match === 'maybe'))
      .sort((a, b) => Number(a.from) - Number(b.from) || a.price_h - b.price_h)[0] ?? null
  );
}

/** „do 13. 3.“ for a running offer, „od 10. 3.“ for one starting within a week. */
export function offerValidity(offer: ShoppingOffer, now: Date = new Date()): string | null {
  if (offer.from && offer.valid_from) return `od ${dayLabel(offer.valid_from, now)}`;
  if (offer.valid_to) return `do ${dayLabel(offer.valid_to, now)}`;
  return null;
}

/** Receipts grouped by their local day, newest day first (the backend already sorts). */
export function groupByDay(receipts: Receipt[]): Array<{ day: string; receipts: Receipt[] }> {
  const groups: Array<{ day: string; receipts: Receipt[] }> = [];
  for (const receipt of receipts) {
    const last = groups[groups.length - 1];
    if (last?.day === receipt.day) last.receipts.push(receipt);
    else groups.push({ day: receipt.day, receipts: [receipt] });
  }
  return groups;
}

/**
 * „každých 7 dní“ / „každé 3 dny“ / „každý den“ · „naposledy před 8 dny“ for a suggestion chip.
 * `every_days` is a median and may be fractional (6.5): shown rounded to whole days.
 */
export function suggestionHint(s: ShoppingSuggestion): string {
  const n = Math.max(1, Math.round(s.every_days));
  const every =
    n === 1 ? 'každý den' : n >= 2 && n <= 4 ? `každé ${n}${NBSP}dny` : `každých ${n}${NBSP}dní`;
  const ago = s.last_days_ago === 1 ? 'včera' : `před ${s.last_days_ago}${NBSP}dny`;
  return `${every} · naposledy ${ago}`;
}
