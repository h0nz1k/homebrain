/**
 * Synthetic Účtenky API for the dev host, unit tests and e2e (`?uctenky=<scenario>`).
 *
 * Invented shops, streets and barcodes only. Summaries, paging and search are derived from
 * the mock's own records, not from hardcoded totals. It is not the source of truth.
 *
 * Scenarios: `full` (default), `empty`, `loading` (never answers), `error` (first load fails),
 * `noaccess`, `noai` (reading unavailable), `readfail` (read times out), `readwarn` (reader
 * warnings and a duplicate), `longnames`.
 */
import type {
  BarcodeFormat,
  PhotoCapability,
  ReceiptDetail,
  ReceiptDraft,
  ReceiptItem,
  ReceiptRow,
  ReceiptSave,
  ReceiptsApi,
  ReceiptsPage,
  ReceiptsQuery,
  WarrantyDraft,
  WarrantyRow,
  WarrantySave,
  WarrantyState,
} from './api.js';
import { fold } from './format.js';

const PHOTO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320"><rect fill="#f4efe6" width="240" height="320"/><text x="20" y="36" font-size="18" fill="#333">Účtenka</text><rect x="20" y="56" width="160" height="8" fill="#c8c0b4"/><rect x="20" y="76" width="190" height="8" fill="#c8c0b4"/><rect x="20" y="96" width="140" height="8" fill="#c8c0b4"/><rect x="20" y="130" width="200" height="2" fill="#333"/><text x="20" y="160" font-size="14" fill="#333">Testov</text></svg>',
  );

interface StoredItem {
  name: string;
  code: string | null;
  qty: number;
  unit: string | null;
  unit_price_h: number | null;
  total_h: number | null;
  discount_h: number | null;
}

interface StoredReceipt {
  id: string;
  shop: string;
  store: string | null;
  at: string;
  day: string;
  total_h: number;
  origin: 'import' | 'manual';
  number: string | null;
  barcode: string | null;
  barcode_format: BarcodeFormat | null;
  unexplained_h: number | null;
  items: StoredItem[];
  photo_ids: string[];
}

interface StoredWarranty {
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
  photo_ids: string[];
}

function paidH(item: StoredItem): number | null {
  if (item.qty < 0) return null;
  if (item.total_h != null) return Math.round((item.total_h - (item.discount_h ?? 0)) / item.qty);
  return item.unit_price_h;
}

function lineDiff(items: StoredItem[], total_h: number): number {
  return (
    items.reduce((sum, item) => sum + (item.total_h ?? 0) - (item.discount_h ?? 0), 0) - total_h
  );
}

function seed(longnames: boolean): { receipts: StoredReceipt[]; warranties: StoredWarranty[] } {
  const shop = (name: string) =>
    longnames ? `${name} – hypermarket s velmi dlouhým názvem pobočky` : name;
  const store = (text: string) =>
    longnames ? `${text}, Testov, Dlouhá 1, vchod z náměstí u kašny` : text;
  const receipts: StoredReceipt[] = [
    rec(
      'r-albert-28',
      shop('Albert'),
      store('Dlouhá 1'),
      '2026-12-28T16:10:00Z',
      20300,
      'import',
      [
        item('Rohlík', 4, 'ks', 400, 1600),
        item('Mléko', 2, 'ks', 2490, 4980),
        item('Máslo', 1, 'ks', 4590, 4590),
        item('Jablka', 1.5, 'kg', 6087, 9130),
      ],
      { barcode: '8590000000282', barcode_format: 'ean13', number: 'A-10028' },
    ),
    rec(
      'r-lidl-27',
      shop('Lidl'),
      store('Krátká 8'),
      '2026-12-27T18:22:00Z',
      26400,
      'manual',
      [
        item('Pivo Kozel', 6, 'ks', 2650, 15900),
        item('Brambůrky paprika', 2, 'bal', 2500, 5000),
        item('Chléb žitný', 1, 'ks', 5500, 5500),
      ],
      {
        barcode: '2026122700120000345678',
        barcode_format: 'itf',
        number: '09990012320261227012345',
        photos: ['p-lidl-1'],
      },
    ),
    rec(
      'r-rohlik-26',
      shop('Rohlik.cz'),
      'Online objednávka',
      '2026-12-26T09:05:00Z',
      218500,
      'import',
      [item('Týdenní nákup', 1, 'ks', 218500, 218500)],
      { barcode: 'RHK-20261226-01', barcode_format: 'code128', number: 'R-9026' },
    ),
    rec(
      'r-kaufland-24',
      shop('Kaufland'),
      store('Polní 2'),
      '2026-12-24T11:40:00Z',
      40400,
      'import',
      [item('Kuře', 1.25, 'kg', 19920, 24900), item('Brambory', 2, 'kg', 7750, 15500)],
      { barcode: '9200001234567890123456789012', barcode_format: null, number: '10244' },
    ),
    rec(
      'r-albert-23',
      shop('Albert'),
      store('Dlouhá 1'),
      '2026-12-23T17:02:00Z',
      249000,
      'manual',
      [item('Rychlovarná konvice', 1, 'ks', 249000, 249000)],
      { photos: ['p-albert-1'], number: 'A-10023' },
    ),
    rec(
      'r-penny-22',
      shop('Penny'),
      store('Luční 3'),
      '2026-12-22T08:15:00Z',
      13400,
      'import',
      [item('Jogurt', 4, 'ks', 1800, 7200), item('Banány', 1.1, 'kg', 5636, 6200)],
      {},
    ),
    rec(
      'r-kaufland-29n',
      shop('Kaufland'),
      store('Polní 2'),
      '2026-11-29T15:00:00Z',
      38800,
      'import',
      [item('Prací gel', 1, 'ks', 38800, 38800)],
      { number: 'K-1129' },
    ),
  ];
  const warranties: StoredWarranty[] = [
    {
      id: 'w-beer',
      name: 'Pivo Kozel',
      bought_on: '2026-12-27',
      until: '2027-03-01',
      receipt_id: 'r-lidl-27',
      line_name: 'Pivo Kozel',
      shop: shop('Lidl'),
      price_h: 15900,
      serial: null,
      note: null,
      photo_ids: [],
    },
    {
      id: 'w-kettle',
      name: 'Rychlovarná konvice',
      bought_on: '2026-12-23',
      until: '2028-12-23',
      receipt_id: 'r-albert-23',
      line_name: 'Rychlovarná konvice',
      shop: shop('Albert'),
      price_h: 249000,
      serial: 'SN-TEST-4421',
      note: null,
      photo_ids: ['p-kettle-1'],
    },
    {
      id: 'w-ended',
      name: 'Topinkovač',
      bought_on: '2024-01-10',
      until: '2026-01-10',
      receipt_id: null,
      line_name: null,
      shop: shop('Penny'),
      price_h: 79900,
      serial: null,
      note: 'Bez účtenky',
      photo_ids: [],
    },
    {
      id: 'w-soon',
      name: 'Mixér',
      bought_on: '2026-06-01',
      until: '2027-01-12',
      receipt_id: null,
      line_name: null,
      shop: shop('Kaufland'),
      price_h: 129000,
      serial: null,
      note: null,
      photo_ids: [],
    },
    {
      id: 'w-lamp',
      name: 'Stolní lampa',
      bought_on: '2025-02-24',
      until: '2027-02-24',
      receipt_id: null,
      line_name: null,
      shop: shop('Lidl'),
      price_h: 54900,
      serial: null,
      note: null,
      photo_ids: [],
    },
    {
      id: 'w-headphones',
      name: 'Sluchátka',
      bought_on: null,
      until: '2028-11-20',
      receipt_id: null,
      line_name: null,
      shop: shop('Testshop'),
      price_h: null,
      serial: 'SN-TEST-1120',
      note: 'Doklad v krabici',
      photo_ids: [],
    },
  ];
  return { receipts, warranties };
}

function rec(
  id: string,
  shop: string,
  store: string | null,
  at: string,
  total_h: number,
  origin: 'import' | 'manual',
  items: StoredItem[],
  extra: Partial<StoredReceipt> & { photos?: string[] },
): StoredReceipt {
  const day = at.slice(0, 10);
  return {
    id,
    shop,
    store,
    at,
    day,
    total_h,
    origin,
    number: extra.number ?? null,
    barcode: extra.barcode ?? null,
    barcode_format: extra.barcode_format ?? null,
    unexplained_h: extra.unexplained_h ?? lineDiff(items, total_h),
    items,
    photo_ids: extra.photos ?? extra.photo_ids ?? [],
  };
}

function item(
  name: string,
  qty: number,
  unit: string,
  unit_price_h: number,
  total_h: number,
  discount_h: number | null = null,
): StoredItem {
  return { name, code: null, qty, unit, unit_price_h, total_h, discount_h };
}

function warrantyState(until: string, today: string): WarrantyState {
  if (until < today) return 'ended';
  const end = new Date(`${today}T00:00:00`);
  end.setDate(end.getDate() + 30);
  const limit = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  return until <= limit ? 'ends_soon' : 'active';
}

function toItem(item: StoredItem, position: number): ReceiptItem {
  return {
    position,
    product_id: null,
    name: item.name,
    code: item.code,
    qty: item.qty,
    unit: item.unit,
    unit_price_h: item.unit_price_h,
    total_h: item.total_h,
    discount_h: item.discount_h,
    paid_h: paidH(item),
    returned: item.qty < 0,
  };
}

function photoUrl(id: string) {
  return { id, url: `${PHOTO}#${id}` };
}

export interface MockReceiptsApi extends ReceiptsApi {
  calls: Array<{ type: string; payload?: unknown }>;
}

/** Synthetic API; `now` fixes warranty states (tests), default = today. */
export function createMockReceiptsApi(
  scenario?: string | null,
  now: Date = new Date(),
): MockReceiptsApi {
  const kind = scenario || 'full';
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const data = kind === 'empty' ? { receipts: [], warranties: [] } : seed(kind === 'longnames');
  let receipts = data.receipts;
  let warranties = data.warranties;
  const staged = new Map<string, string>();
  const saves = new Map<string, string>();
  let failedOnce = false;
  let photoSeq = 1;
  let receiptSeq = 1;
  let warrantySeq = 1;
  const calls: MockReceiptsApi['calls'] = [];

  const deny = () => {
    throw { code: 'unauthorized', message: 'Unauthorized' };
  };
  const hang = () => new Promise<never>(() => undefined);

  const warrantyRows = (receiptId?: string | null): WarrantyRow[] =>
    warranties
      .filter((w) => (receiptId ? w.receipt_id === receiptId : true))
      .map((w) => ({
        ...w,
        state: warrantyState(w.until, today),
        photos: w.photo_ids.map(photoUrl),
      }))
      .sort((a, b) => a.until.localeCompare(b.until) || a.id.localeCompare(b.id));

  const matches = (receipt: StoredReceipt, words: string[]): ReceiptRow['matched'] => {
    if (!words.length) return [];
    const header = fold(`${receipt.shop} ${receipt.store ?? ''} ${receipt.number ?? ''}`);
    const found: ReceiptRow['matched'] = [];
    receipt.items.forEach((line, position) => {
      const hay = `${header} ${fold(line.name)} ${fold(line.code ?? '')}`;
      if (words.every((w) => hay.includes(w))) {
        found.push({ name: line.name, code: line.code, paid_h: paidH(line), position });
      }
    });
    if (found.length) return found.slice(0, 3);
    if (words.every((w) => header.includes(w))) return [];
    return [];
  };

  const filtered = (query: ReceiptsQuery): StoredReceipt[] => {
    const words = fold(query.text ?? '')
      .split(' ')
      .filter(Boolean);
    const shops = new Set(query.shops ?? []);
    return receipts
      .filter((r) => {
        if (shops.size && !shops.has(r.shop)) return false;
        if (query.date_from && r.day < query.date_from) return false;
        if (query.date_to && r.day > query.date_to) return false;
        if (query.only_warranty && !warranties.some((w) => w.receipt_id === r.id)) return false;
        if (!words.length) {
          if (query.price_from_h != null && r.total_h < query.price_from_h) return false;
          if (query.price_to_h != null && r.total_h > query.price_to_h) return false;
          return true;
        }
        const header = fold(`${r.shop} ${r.store ?? ''} ${r.number ?? ''}`);
        const headerHit = words.every((w) => header.includes(w));
        const lineHit = r.items.some((line) => {
          const hay = `${header} ${fold(line.name)} ${fold(line.code ?? '')}`;
          if (!words.every((w) => hay.includes(w))) return false;
          const paid = paidH(line);
          if (query.price_from_h != null && (paid == null || paid < query.price_from_h))
            return false;
          if (query.price_to_h != null && (paid == null || paid > query.price_to_h)) return false;
          return true;
        });
        if (query.price_from_h != null || query.price_to_h != null) return lineHit;
        return headerHit || lineHit;
      })
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  };

  const pageOf = (query: ReceiptsQuery): ReceiptsPage => {
    const rows = filtered(query);
    const months = new Map<string, { month: string; count: number; sum_h: number }>();
    const shopCounts = new Map<string, number>();
    let sum_h = 0;
    for (const row of rows) {
      const month = row.day.slice(0, 7);
      const entry = months.get(month) ?? { month, count: 0, sum_h: 0 };
      entry.count += 1;
      entry.sum_h += row.total_h;
      months.set(month, entry);
      shopCounts.set(row.shop, (shopCounts.get(row.shop) ?? 0) + 1);
      sum_h += row.total_h;
    }
    const size = query.page_size ?? 20;
    const page = query.page ?? 0;
    const words = fold(query.text ?? '')
      .split(' ')
      .filter(Boolean);
    return {
      rows: rows.slice(page * size, page * size + size).map((r) => ({
        id: r.id,
        shop: r.shop,
        store: r.store,
        at: r.at,
        day: r.day,
        total_h: r.total_h,
        origin: r.origin,
        items_count: r.items.length,
        matched: matches(r, words),
        has_warranty: warranties.some((w) => w.receipt_id === r.id),
        has_photo: r.photo_ids.length > 0,
      })),
      total: rows.length,
      sum_h,
      months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
      shops: [...shopCounts.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'cs'))
        .map(([shop, count]) => ({ shop, count })),
    };
  };

  const detailOf = (id: string): ReceiptDetail => {
    const r = receipts.find((row) => row.id === id);
    if (!r) throw { code: 'not_found', message: 'not_found' };
    return {
      id: r.id,
      shop: r.shop,
      store: r.store,
      at: r.at,
      day: r.day,
      total_h: r.total_h,
      currency: 'CZK',
      unexplained_h: r.unexplained_h,
      origin: r.origin,
      number: r.number,
      barcode: r.barcode,
      barcode_format: r.barcode_format,
      items: r.items.map(toItem),
      photos: r.photo_ids.map(photoUrl),
      warranties: warrantyRows(r.id),
    };
  };

  return {
    calls,
    async receipts(query) {
      calls.push({ type: 'receipts', payload: query });
      if (kind === 'loading') return hang();
      if (kind === 'noaccess') deny();
      if (kind === 'error' && !failedOnce) {
        failedOnce = true;
        throw { code: 'unknown_error', message: 'boom' };
      }
      return pageOf(query);
    },
    async get(receiptId) {
      calls.push({ type: 'get', payload: receiptId });
      if (kind === 'noaccess') deny();
      return detailOf(receiptId);
    },
    async read(photoIds) {
      calls.push({ type: 'read', payload: photoIds });
      if (kind === 'noai') throw { code: 'ai_unavailable', message: 'ai_unavailable' };
      if (kind === 'readfail') throw { code: 'ai_timeout', message: 'ai_timeout' };
      const lines: Array<[string, number, string, number, number, number?]> = [
        ['Mouka hladká', 1, 'ks', 2490, 2490],
        ['Sůl jedlá', 1, 'ks', 990, 990],
        ['Máslo', 2, 'ks', 4590, 9180],
        ['Mléko polotučné', 4, 'ks', 2490, 9960],
        ['Rajčata', 0.5, 'kg', 5980, 2990],
        ['Jogurt bílý', 6, 'ks', 1490, 8940],
        ['Kuřecí prsa', 0.8, 'kg', 17900, 14320, 2000],
        ['Rohlík', 10, 'ks', 390, 3900],
        ['Prací gel', 1, 'ks', 18990, 18990],
      ];
      const draftItems = lines.map(([name, qty, unit, unit_price_h, total_h, discount_h]) => ({
        name,
        qty,
        unit,
        unit_price_h,
        total_h,
        discount_h: discount_h ?? 0,
      }));
      const total_h = 69760;
      const draft: ReceiptDraft = {
        shop: 'Lidl',
        store: 'Krátká 8',
        at: '2026-12-20T10:00:00Z',
        total_h,
        number: 'L-20001',
        barcode: '202612200018',
        barcode_format: 'itf',
        items: draftItems,
        unexplained_h:
          draftItems.reduce((sum, line) => sum + line.total_h - line.discount_h, 0) - total_h,
        warnings: kind === 'readwarn' ? ['invalid_item', 'sum_mismatch'] : [],
        duplicate_of:
          kind === 'readwarn' || receipts.some((r) => r.shop === 'Lidl' && r.total_h === total_h)
            ? 'r-lidl-27'
            : null,
      };
      return draft;
    },
    async save(payload: ReceiptSave) {
      calls.push({ type: 'save', payload });
      const prior = saves.get(payload.client_request_id);
      if (prior) return { receipt_id: prior };
      const items = (payload.items ?? []).map((line) =>
        item(
          line.name,
          line.qty,
          line.unit ?? 'ks',
          line.unit_price_h ?? 0,
          line.total_h ?? 0,
          line.discount_h ?? null,
        ),
      );
      if (payload.receipt_id) {
        const current = receipts.find((r) => r.id === payload.receipt_id);
        if (!current) throw { code: 'not_found', message: 'not_found' };
        if (current.origin !== 'manual')
          throw { code: 'imported_receipt', message: 'imported_receipt' };
        current.shop = payload.shop ?? current.shop;
        current.store = payload.store === undefined ? current.store : payload.store;
        current.at = payload.at;
        current.day = payload.at.slice(0, 10);
        current.total_h = payload.total_h;
        current.number = payload.number === undefined ? current.number : payload.number;
        current.barcode = payload.barcode === undefined ? current.barcode : payload.barcode;
        current.barcode_format =
          payload.barcode_format === undefined ? current.barcode_format : payload.barcode_format;
        if (payload.items) current.items = items;
        if (payload.photo_ids?.length) current.photo_ids.push(...payload.photo_ids);
        current.unexplained_h = lineDiff(current.items, current.total_h);
        saves.set(payload.client_request_id, current.id);
        return { receipt_id: current.id };
      }
      const id = `manual:${receiptSeq++}`;
      const stored: StoredReceipt = {
        id,
        shop: payload.shop ?? '',
        store: payload.store ?? null,
        at: payload.at,
        day: payload.at.slice(0, 10),
        total_h: payload.total_h,
        origin: 'manual',
        number: payload.number ?? null,
        barcode: payload.barcode ?? null,
        barcode_format: payload.barcode_format ?? null,
        unexplained_h: lineDiff(items, payload.total_h),
        items,
        photo_ids: payload.photo_ids ?? [],
      };
      receipts = [stored, ...receipts];
      saves.set(payload.client_request_id, id);
      return { receipt_id: id };
    },
    async remove(receiptId) {
      calls.push({ type: 'remove', payload: receiptId });
      const current = receipts.find((r) => r.id === receiptId);
      if (!current) throw { code: 'not_found', message: 'not_found' };
      if (current.origin !== 'manual')
        throw { code: 'imported_receipt', message: 'imported_receipt' };
      receipts = receipts.filter((r) => r.id !== receiptId);
      warranties = warranties.map((w) =>
        w.receipt_id === receiptId ? { ...w, receipt_id: null } : w,
      );
      return { deleted: true as const };
    },
    async warranties(query = {}) {
      calls.push({ type: 'warranties', payload: query });
      if (kind === 'loading') return hang();
      if (kind === 'noaccess') deny();
      const words = fold(query.text ?? '')
        .split(' ')
        .filter(Boolean);
      const rows = warrantyRows().filter((w) => {
        if (query.state && w.state !== query.state) return false;
        const hay = fold(
          `${w.name} ${w.shop ?? ''} ${w.line_name ?? ''} ${w.serial ?? ''} ${w.note ?? ''}`,
        );
        return words.every((word) => hay.includes(word));
      });
      return { rows };
    },
    async readWarranty(photoIds) {
      calls.push({ type: 'readWarranty', payload: photoIds });
      if (kind === 'noai') throw { code: 'ai_unavailable', message: 'ai_unavailable' };
      if (kind === 'readfail') throw { code: 'ai_failed', message: 'ai_failed' };
      const draft: WarrantyDraft = {
        name: 'Mixér',
        bought_on: '2026-12-18',
        until: null,
        shop: 'Kaufland',
        price_h: 129000,
        serial: 'SN-TEST-7788',
        warnings: [],
      };
      return draft;
    },
    async saveWarranty(payload: WarrantySave) {
      calls.push({ type: 'saveWarranty', payload });
      if (payload.warranty_id) {
        const current = warranties.find((w) => w.id === payload.warranty_id);
        if (!current) throw { code: 'not_found', message: 'not_found' };
        Object.assign(current, {
          name: payload.name,
          until: payload.until,
          bought_on: payload.bought_on ?? null,
          receipt_id: payload.receipt_id ?? null,
          line_name: payload.line_name ?? null,
          shop: payload.shop ?? null,
          price_h: payload.price_h ?? null,
          serial: payload.serial ?? null,
          note: payload.note ?? null,
        });
        if (payload.photo_ids?.length) current.photo_ids.push(...payload.photo_ids);
        return { warranty_id: current.id };
      }
      const id = `w-new-${warrantySeq++}`;
      warranties = [
        ...warranties,
        {
          id,
          name: payload.name,
          bought_on: payload.bought_on ?? null,
          until: payload.until,
          receipt_id: payload.receipt_id ?? null,
          line_name: payload.line_name ?? null,
          shop: payload.shop ?? null,
          price_h: payload.price_h ?? null,
          serial: payload.serial ?? null,
          note: payload.note ?? null,
          photo_ids: payload.photo_ids ?? [],
        },
      ];
      return { warranty_id: id };
    },
    async deleteWarranty(warrantyId) {
      calls.push({ type: 'deleteWarranty', payload: warrantyId });
      warranties = warranties.filter((w) => w.id !== warrantyId);
      return { deleted: true as const };
    },
    async capability(): Promise<PhotoCapability> {
      calls.push({ type: 'capability' });
      if (kind === 'noai') return { available: false, hint: 'ai_task_missing' };
      return { available: true, hint: null };
    },
    async upload(file) {
      calls.push({ type: 'upload', payload: file.size });
      const photo_id = `staged-${photoSeq++}`.padEnd(32, '0').slice(0, 32);
      staged.set(photo_id, PHOTO);
      return { photo_id };
    },
  };
}
