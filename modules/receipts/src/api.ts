/**
 * Účtenky page (#296): payload types of `homebrain/shopping/receipts|receipt/*|warranties|
 * warranty/*|photo/capability` and the client. Production talks to the HA connection and
 * `fetchWithAuth` for photo upload; dev and tests swap in a synthetic API
 * (`setReceiptsApiFactory`). Nothing is persisted until the person confirms a save.
 */
import type { ConnectionLike } from '@homebrain/ha-client';

export type BarcodeFormat = 'itf' | 'code128' | 'ean13';
export type ReceiptOrigin = 'import' | 'manual';
export type WarrantyState = 'active' | 'ends_soon' | 'ended';
export type PhotoHint = 'ai_task_missing' | 'no_ai_entity' | 'no_attachments' | null;
export type FetchWithAuth = (path: string, init?: RequestInit) => Promise<Response>;

export interface MatchedLine {
  name: string;
  code: string | null;
  paid_h: number | null;
  position: number;
}

export interface ReceiptRow {
  id: string;
  shop: string;
  store: string | null;
  at: string;
  day: string;
  total_h: number;
  origin: ReceiptOrigin;
  items_count: number;
  matched: MatchedLine[];
  has_warranty: boolean;
  has_photo: boolean;
}

export interface MonthSum {
  month: string;
  count: number;
  sum_h: number;
}

export interface ShopCount {
  shop: string;
  count: number;
}

export interface ReceiptsQuery {
  text?: string;
  shops?: string[];
  date_from?: string;
  date_to?: string;
  price_from_h?: number;
  price_to_h?: number;
  only_warranty?: boolean;
  page?: number;
  page_size?: number;
}

export interface ReceiptsPage {
  rows: ReceiptRow[];
  total: number;
  sum_h: number;
  months: MonthSum[];
  shops: ShopCount[];
}

export interface ReceiptItem {
  position: number;
  product_id: number | null;
  name: string;
  code: string | null;
  qty: number;
  unit: string | null;
  unit_price_h: number | null;
  total_h: number | null;
  discount_h: number | null;
  paid_h: number | null;
  returned: boolean;
}

export interface PhotoRef {
  id: string;
  url: string;
}

export interface WarrantyRow {
  id: string;
  name: string;
  bought_on: string | null;
  until: string;
  receipt_id: string | null;
  line_name: string | null;
  shop: string | null;
  price_h: number | null;
  serial: string | null;
  note: string | null;
  state: WarrantyState;
  photos: PhotoRef[];
}

export interface ReceiptDetail {
  id: string;
  shop: string;
  store: string | null;
  at: string;
  day: string;
  total_h: number;
  currency: string;
  unexplained_h: number | null;
  origin: ReceiptOrigin;
  number: string | null;
  barcode: string | null;
  barcode_format: BarcodeFormat | null;
  items: ReceiptItem[];
  photos: PhotoRef[];
  warranties: WarrantyRow[];
}

export interface ReceiptDraftItem {
  name: string;
  qty: number;
  unit: string | null;
  code?: string | null;
  unit_price_h?: number | null;
  total_h?: number | null;
  discount_h?: number | null;
}

export interface ReceiptDraft {
  shop: string | null;
  store: string | null;
  at: string | null;
  total_h: number | null;
  number: string | null;
  barcode: string | null;
  barcode_format: BarcodeFormat | null;
  items: ReceiptDraftItem[];
  unexplained_h: number | null;
  warnings: string[];
  duplicate_of: string | null;
}

export interface WarrantyDraft {
  name: string | null;
  bought_on: string | null;
  until: string | null;
  shop: string | null;
  price_h: number | null;
  serial: string | null;
  warnings: string[];
}

export interface ReceiptSave {
  receipt_id?: string;
  client_request_id: string;
  shop?: string | null;
  store?: string | null;
  at: string;
  total_h: number;
  number?: string | null;
  barcode?: string | null;
  barcode_format?: BarcodeFormat | null;
  items?: ReceiptDraftItem[];
  photo_ids?: string[];
}

export interface WarrantySave {
  warranty_id?: string;
  name: string;
  until: string;
  bought_on?: string | null;
  receipt_id?: string | null;
  line_name?: string | null;
  shop?: string | null;
  price_h?: number | null;
  serial?: string | null;
  note?: string | null;
  photo_ids?: string[];
}

export interface PhotoCapability {
  available: boolean;
  hint: PhotoHint;
}

export interface ReceiptsApi {
  receipts(query: ReceiptsQuery): Promise<ReceiptsPage>;
  get(receiptId: string): Promise<ReceiptDetail>;
  read(photoIds: string[]): Promise<ReceiptDraft>;
  save(payload: ReceiptSave): Promise<{ receipt_id: string }>;
  remove(receiptId: string): Promise<{ deleted: true }>;
  warranties(query?: { text?: string; state?: WarrantyState }): Promise<{ rows: WarrantyRow[] }>;
  readWarranty(photoIds: string[]): Promise<WarrantyDraft>;
  saveWarranty(payload: WarrantySave): Promise<{ warranty_id: string }>;
  deleteWarranty(warrantyId: string): Promise<{ deleted: true }>;
  capability(): Promise<PhotoCapability>;
  upload(file: Blob): Promise<{ photo_id: string }>;
}

let factory: (() => ReceiptsApi) | null = null;

/** Supply a synthetic API in the dev host and tests; production uses the HA connection. */
export function setReceiptsApiFactory(value: (() => ReceiptsApi) | null) {
  factory = value;
}

const UPLOAD_PATH = '/api/homebrain/shopping/photos';

export function getReceiptsApi(
  connection?: ConnectionLike,
  fetchWithAuth?: FetchWithAuth,
): ReceiptsApi | null {
  if (factory) return factory();
  if (!connection) return null;
  const call = <T>(action: string, fields: object = {}) =>
    connection.sendMessagePromise<T>({ type: `homebrain/shopping/${action}`, ...fields });
  return {
    receipts: (query) => call('receipts', query),
    get: (receipt_id) => call('receipt/get', { receipt_id }),
    read: (photo_ids) => call('receipt/read', { photo_ids }),
    save: (payload) => call('receipt/save', payload),
    remove: (receipt_id) => call('receipt/remove', { receipt_id }),
    warranties: (query = {}) => call('warranties', query),
    readWarranty: (photo_ids) => call('warranty/read', { photo_ids }),
    saveWarranty: (payload) => call('warranty/save', payload),
    deleteWarranty: (warranty_id) => call('warranty/delete', { warranty_id }),
    capability: () => call('photo/capability'),
    upload: async (file) => {
      if (!fetchWithAuth) throw { code: 'upload_unavailable', message: 'upload' };
      const body = new FormData();
      body.append('file', file, 'receipt.jpg');
      const resp = await fetchWithAuth(UPLOAD_PATH, { method: 'POST', body });
      if (resp.status === 201) return (await resp.json()) as { photo_id: string };
      let code = 'upload_failed';
      try {
        code = String(((await resp.json()) as { message?: string }).message ?? code);
      } catch {
        /* plain-text error */
      }
      throw { code, message: code };
    },
  };
}

/** WS error code (`unauthorized`, `ai_unavailable`, …) of a failed call, if any. */
export function errorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/**
 * One id per user save. The panel also runs on plain http, where `crypto.randomUUID` is
 * missing; this never calls it.
 */
export function newRequestId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
