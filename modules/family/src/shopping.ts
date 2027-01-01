/**
 * Nákupy (#288): payload types of `homebrain/shopping/*` and the Czech formatting the Family
 * shopping card uses. Only parents (owner / adult, never kiosk) may read it – `canSeeShopping`
 * is the single UI gate; the backend enforces the same roles. Price matching stays on the
 * backend; this file only formats payloads and decides whether a list line is the same usual
 * chip as a whole name (`listCoversUsual`).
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
  /** Diet labels from the leaflet or explicit wording (#291); absent in older payloads. */
  diet?: string[];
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
export interface ShoppingFrequent {
  key: string;
  name: string;
  times: number;
  product_ids: number[];
}
export interface ShoppingOverview {
  list: { available: boolean; items: OverviewItem[] };
  frequent: ShoppingFrequent[];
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

/** Shopping wording reused by both presentations of the shared checklist. */
export const shoppingListLabels = {
  markDone: (name: string) => `Koupeno: ${name}`,
  doneGroup: (count: number) => `Koupeno (${count})`,
  clearDone: 'Vymazat koupené',
  confirmClearDone: 'Opravdu vymazat koupené?',
};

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

const foldUsual = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLocaleLowerCase('cs')
    .replace(/\s+/g, ' ')
    .trim();

const QTY = String.raw`(\d+(?:[.,]\d+)?)\s*(x|×|ks|kg|dkg|g|l|cl|ml)?`;
const LEADING_QTY = new RegExp(String.raw`^\s*${QTY}\s+(\S.*)$`, 'i');
const LEADING_X = new RegExp(String.raw`^\s*(\d+(?:[.,]\d+)?)\s*([x×])(\S.*)$`, 'i');
const TRAILING_QTY = new RegExp(String.raw`^(.*\S)\s+${QTY}\s*$`, 'i');
const DIET_TAIL = /\s*\(bez (?:lepku|laktozy)(?:, bez (?:lepku|laktozy))?\)$/;
const TRAIL_PUNCT = /[.,;:!?]+$/;
/** Whole-text aliases of a group chip; same keys as Python ``groups.LIST_FORMS``. */
const GROUP_FORMS: Record<string, readonly string[]> = {
  rohliky: ['rohlik', 'rohliku', 'houska', 'housky', 'housek', 'housku'],
  banany: ['banan', 'bananu'],
  jablka: ['jablko', 'jablek'],
  okurky: ['okurka', 'okurek'],
  rajcata: ['rajce', 'rajcat'],
  vejce: ['vajicka', 'vajicek', 'vajicko'],
};

/** List or chip text without a leading/trailing count or size (`2x`, `5 ks`, `2 l`). */
function usualRest(text: string): string {
  const leadingX = LEADING_X.exec(text);
  if (leadingX) return leadingX[3]!.trim();
  const leading = LEADING_QTY.exec(text);
  if (leading) return leading[3]!.trim();
  const trailing = TRAILING_QTY.exec(text);
  if (trailing) return trailing[1]!.trim();
  return text.trim();
}

/** Folded whole name used by ``listCoversUsual``: diet brackets, punctuation, quantity. */
function usualKey(text: string): string {
  const stripped = foldUsual(text).replace(DIET_TAIL, '').replace(TRAIL_PUNCT, '').trim();
  return foldUsual(usualRest(stripped)).replace(TRAIL_PUNCT, '').trim();
}

/**
 * Whether an open list line is the same usual chip, as a whole name (#292).
 *
 * Quantity, a trailing diet label in brackets, trailing punctuation and the listed
 * group forms (``10 rohlíků``, ``houska``) are ignored. A longer name stays visible:
 * ``Čaj`` does not cover ``Ledový čaj``, and ``Arašídové máslo`` does not cover
 * ``Máslo``. The Family card, the Nákupy panel and the Python ``frequent._list_covers``
 * rule share this test; prefix and substring hits are not a match. It does not look
 * at product ids. The client never hides a row the backend still returns.
 */
export function listCoversUsual(summary: string, name: string): boolean {
  const rest = usualKey(summary);
  const target = usualKey(name);
  if (!rest || !target) return false;
  if (rest === target) return true;
  const stem = target.replace(/ bez (?:lepku|laktozy)(?: a bez (?:lepku|laktozy))?$/, '');
  return Boolean(GROUP_FORMS[stem]?.includes(rest));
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
