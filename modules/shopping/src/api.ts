/**
 * Nákupy page (#291, #302): payload types of `homebrain/shopping/offers` and the list
 * commands, and the client. Production talks to the HA connection; dev and tests swap in a
 * synthetic API (`setShoppingApiFactory`). The backend decides labels, matches and
 * „Co kupujete“; nothing here computes prices or diets.
 */
import type { ConnectionLike } from '@homebrain/ha-client';
import type { UnitPrice } from '@homebrain/module-family';
import type { AllergenList } from '@homebrain/ui';

export type View = 'for_you' | 'usual' | 'gluten_free' | 'lactose_free' | 'soy_free' | 'all';
export type Sort = 'ending' | 'price' | 'name';
export type DietValue = 'gluten_free' | 'lactose_free';
export type { AllergenList };

export interface Usual {
  product_id: number;
  /** Median paid unit price × this offer's package. */
  price_h: number;
  unit_price: UnitPrice;
  saving_h: number;
  /** Purchase days in the last 180 days. */
  days: number;
}
/**
 * Picture of an offer (#303). `product` = the shop's photo, `leaflet` = a leaflet page where
 * `box` ([x, y, w, h], shares 0–1) marks the product. The browser loads it only in the detail.
 */
export interface OfferImage {
  url: string;
  kind: 'product' | 'leaflet';
  box: [number, number, number, number] | null;
}
export interface OfferRow {
  id: number;
  source: string;
  shop: string;
  name: string;
  detail: string | null;
  price_h: number;
  price_without_card_h: number | null;
  needs_card: boolean;
  max_qty: number | null;
  kind: 'promo' | 'regular';
  url: string | null;
  valid_from: string | null;
  valid_to: string | null;
  starts_later: boolean;
  unit_price: UnitPrice | null;
  diet: DietValue[];
  /** Text tag without a symbol: the K-Free line, or only some variants are free. */
  diet_note: 'k_free' | 'mixed' | null;
  /** Shop-stated allergens; `null` = not stated. */
  allergens: AllergenList | null;
  /** `null` = no picture. */
  image: OfferImage | null;
  usual: Usual | null;
  on_list: boolean;
  group: 'usual' | 'diet' | null;
}
export interface Leaflet {
  source: string;
  fetched_at: string;
  valid_to: string | null;
  valid: number;
  upcoming: number;
  shops: string[];
  stale: boolean;
}
export interface ListItem {
  uid: string | null;
  summary: string;
  diet: DietValue[];
  done: boolean;
}
export interface OffersQuery {
  text?: string;
  shops?: string[];
  view: View;
  sort: Sort;
  page: number;
  page_size?: number;
}
export interface OffersPage {
  rows: OfferRow[];
  total: number;
  page: number;
  page_size: number;
  offers_total: number;
  counts: { views: Record<View, number>; shops: Record<string, number> };
  leaflets: Leaflet[];
  has_receipts: boolean;
  list: { available: boolean; items: ListItem[]; can_move: boolean };
}
export interface Added {
  uid: string | null;
  summary: string;
  diet: DietValue[];
}
export interface FrequentItem {
  key: string;
  name: string;
  times: number;
  product_ids: number[];
}
export interface ShoppingApi {
  offers(query: OffersQuery): Promise<OffersPage>;
  overview(): Promise<{ frequent: FrequentItem[] }>;
  /** `diet` = the offer's labels; the backend keeps them in the text („Těstoviny (bez lepku)“). */
  add(summary: string, diet: DietValue[]): Promise<Added>;
  undo(uid: string): Promise<{ ok: true }>;
  update(uid: string, patch: { summary?: string; done?: boolean }): Promise<{ ok: true }>;
  remove(uid: string): Promise<{ ok: true }>;
  clearDone(): Promise<{ ok: true; removed: number }>;
  move(uid: string, previousUid?: string | null): Promise<{ ok: true }>;
}

let factory: (() => ShoppingApi) | null = null;

/** Supply a synthetic API in the dev host and tests; production uses the HA connection. */
export function setShoppingApiFactory(value: (() => ShoppingApi) | null) {
  factory = value;
}

export function getShoppingApi(connection?: ConnectionLike): ShoppingApi | null {
  if (factory) return factory();
  if (!connection) return null;
  const call = <T>(action: string, fields: object = {}) =>
    connection.sendMessagePromise<T>({ type: `homebrain/shopping/${action}`, ...fields });
  return {
    offers: (query) => call('offers', query),
    overview: () => call('overview'),
    add: (summary, diet) => call('list/add', { summary, diet }),
    undo: (uid) => call('list/undo', { uid }),
    update: (uid, patch) => call('list/update', { uid, ...patch }),
    remove: (uid) => call('list/remove', { uid }),
    clearDone: () => call('list/clear_done'),
    move: (uid, previousUid) =>
      call('list/move', previousUid ? { uid, previous_uid: previousUid } : { uid }),
  };
}

/** WS error code (`unauthorized`, `not_configured`, …) of a failed call, if any. */
export function errorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}
