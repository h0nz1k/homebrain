/**
 * Live checks of the receipt review (#296): the sum status and the per-line price offer.
 *
 * The sum follows the backend's `unexplained_h` (`line_difference`): Σ(line total − discount)
 * − receipt total, returns stay negative. Unlike the backend it never treats a missing or
 * unreadable line price as zero: then the status is `unknown`, never „sedí“. The offer only
 * compares quantity × unit price with the typed line price; it never changes an amount.
 * Pure functions over the editor's text state; nothing here talks to the API.
 */
import type { ReceiptDraftItem } from './api.js';
import { parseCzk, parseQty } from './format.js';

/** One item in the review editor: stored values plus the texts typed so far (null = untouched). */
export interface ItemRow {
  key: number;
  base: ReceiptDraftItem;
  name: string;
  unit: string;
  qty: string | null;
  unitPrice: string | null;
  price: string | null;
}

export type Parsed = { ok: true; value: number | null } | { ok: false };

/** Untouched → the stored quantity exactly; typed → parsed (non-zero, may be negative). */
export function rowQty(row: ItemRow): Parsed {
  if (row.qty === null) return { ok: true, value: row.base.qty };
  const value = parseQty(row.qty);
  return value == null ? { ok: false } : { ok: true, value };
}

function amount(text: string | null, stored: number | null | undefined): Parsed {
  if (text === null) return { ok: true, value: stored ?? null };
  if (!text.trim()) return { ok: true, value: null };
  const value = parseCzk(text);
  return value == null ? { ok: false } : { ok: true, value };
}

/** Unit price (`unit_price_h`) in haléře, null when empty. */
export const rowUnitPrice = (row: ItemRow) => amount(row.unitPrice, row.base.unit_price_h);
/** Printed line total before discount (`total_h`) in haléře, null when empty. */
export const rowPrice = (row: ItemRow) => amount(row.price, row.base.total_h);

/** A row is saved (and counted) only with a name, like the save of today's form. */
export const counted = (row: ItemRow) => row.name.trim() !== '';

/** Line price after discount as shown in the list, or null when the price is missing/invalid. */
export function rowLine(row: ItemRow): number | null {
  const price = rowPrice(row);
  if (!price.ok || price.value == null) return null;
  return price.value - (row.base.discount_h ?? 0);
}

export type SumStatus =
  | { kind: 'nototal' }
  | { kind: 'empty' }
  | { kind: 'unknown'; missing: number }
  | { kind: 'match'; items_h: number; total_h: number }
  | { kind: 'over' | 'under'; items_h: number; total_h: number; diff_h: number };

/** Compare the current rows with the typed total; `totalH` null = empty or invalid total. */
export function sumStatus(rows: ItemRow[], totalH: number | null): SumStatus {
  if (totalH == null) return { kind: 'nototal' };
  const lines = rows.filter(counted);
  if (!lines.length) return { kind: 'empty' };
  let items_h = 0;
  let missing = 0;
  for (const row of lines) {
    const line = rowLine(row);
    if (line == null) missing += 1;
    else items_h += line;
  }
  if (missing) return { kind: 'unknown', missing };
  const diff_h = items_h - totalH;
  if (diff_h === 0) return { kind: 'match', items_h, total_h: totalH };
  return { kind: diff_h > 0 ? 'over' : 'under', items_h, total_h: totalH, diff_h };
}

export interface Suggestion {
  /** Line total the person typed or the reader proposed (before discount). */
  typed_h: number;
  /** Quantity × unit price, rounded to a haléř. */
  expected_h: number;
  qty: number;
  unit_price_h: number;
}

/**
 * Offer only when quantity × unit price differs from the line total by a whole haléř or more
 * (any rounding of the product is accepted). Missing or invalid values: no offer.
 */
export function suggestion(row: ItemRow): Suggestion | null {
  const qty = rowQty(row);
  const unit = rowUnitPrice(row);
  const price = rowPrice(row);
  if (!qty.ok || !unit.ok || !price.ok) return null;
  if (qty.value == null || unit.value == null || price.value == null) return null;
  const exact = qty.value * unit.value;
  if (Math.abs(exact - price.value) < 1) return null;
  return {
    typed_h: price.value,
    expected_h: Math.round(exact),
    qty: qty.value,
    unit_price_h: unit.value,
  };
}

/** Editor rows from stored or proposed items; every amount starts untouched. */
export function rowsOf(items: ReceiptDraftItem[], firstKey = 0): ItemRow[] {
  return items.map((item, index) => ({
    key: firstKey + index,
    base: item,
    name: item.name,
    unit: item.unit ?? '',
    qty: null,
    unitPrice: null,
    price: null,
  }));
}

export type RowField = 'qty' | 'unitPrice' | 'price';

/**
 * Items for `receipt/save`, or the first row and field that blocks the save. Untouched
 * values go out exactly as stored; nameless rows are dropped as before.
 */
export function itemsForSave(
  rows: ItemRow[],
): { ok: true; items: ReceiptDraftItem[] } | { ok: false; key: number; field: RowField } {
  const items: ReceiptDraftItem[] = [];
  for (const row of rows) {
    if (!counted(row)) continue;
    const qty = rowQty(row);
    if (!qty.ok || qty.value == null) return { ok: false, key: row.key, field: 'qty' };
    const unit = rowUnitPrice(row);
    if (!unit.ok) return { ok: false, key: row.key, field: 'unitPrice' };
    const price = rowPrice(row);
    if (!price.ok) return { ok: false, key: row.key, field: 'price' };
    items.push({
      ...row.base,
      name: row.name,
      unit: row.unit === (row.base.unit ?? '') ? row.base.unit : row.unit.trim() || null,
      qty: qty.value,
      unit_price_h: unit.value,
      total_h: price.value,
    });
  }
  return { ok: true, items };
}
