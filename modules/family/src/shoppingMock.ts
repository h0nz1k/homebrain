/**
 * Synthetic Nákupy backend for dev and tests (#288). It accepts the same import payload as
 * `homebrain/shopping/import` (Kč amounts) and answers overview / history / match in the
 * backend's shape. The matching here is a rough word-prefix stand-in for the UI only – the
 * real rules (sizes, `bez laktózy`, codes, decisions) live in the Python backend.
 */
import type {
  MatchLevel,
  OverviewItem,
  Receipt,
  ShoppingHistory,
  ShoppingHistoryQuery,
  ShoppingMatchInput,
  ShoppingOffer,
  ShoppingOverview,
} from './shopping.js';

export interface MockImportLine {
  name: string;
  qty: number;
  unit: string;
  unit_price: number | null;
  total: number | null;
  discount?: number;
}
export interface MockImportReceipt {
  id: string;
  shop: string;
  store: string | null;
  at: string;
  total: number | null;
  items: MockImportLine[];
}

const SHOPS = ['lidl', 'albert', 'kaufland', 'billa'];
const CATALOG: Array<[name: string, price: number, unit: string]> = [
  ['Mléko polotučné test 1 l', 21.9, 'ks'],
  ['Rohlík tukový test', 2.9, 'ks'],
  ['Jablka červená test', 34.9, 'kg'],
  ['Prací gel test 1,5 l', 189, 'ks'],
  ['Máslo test 250 g', 52.9, 'ks'],
  ['Vejce test M 10 ks', 49.9, 'ks'],
  ['Chléb kmínový test', 39.9, 'ks'],
  ['Banány test', 32.9, 'kg'],
  ['Jogurt bílý test 150 g', 12.9, 'ks'],
  ['Kuřecí řízky test', 159, 'kg'],
  ['Těstoviny penne test 500 g', 29.9, 'ks'],
  ['Káva zrnková test 1 kg', 399, 'ks'],
];

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (text: string) =>
  fold(text)
    .replace(/\d+([,.]\d+)?\s*(x|×|ks|g|kg|l|ml)?/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && w !== 'test');
const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Deterministic synthetic receipts in the import format, newest `now`, spread over the past. */
export function syntheticReceipts(count: number, now: Date): MockImportReceipt[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    const shop = SHOPS[i % SHOPS.length]!;
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - Math.floor(i * 1.3) - 1);
    at.setHours(8 + (i % 10), (i * 7) % 60);
    const lines = Array.from({ length: 3 + Math.floor(rnd() * 6) }, () => {
      const [name, price, unit] = CATALOG[Math.floor(rnd() * CATALOG.length)]!;
      const qty = unit === 'kg' ? Math.round((0.4 + rnd()) * 100) / 100 : 1 + Math.floor(rnd() * 2);
      const shopFactor = 1 + SHOPS.indexOf(shop) * 0.04;
      const unitPrice = Math.round(price * shopFactor * (0.9 + rnd() * 0.2) * 10) / 10;
      return {
        name,
        qty,
        unit,
        unit_price: unitPrice,
        total: Math.round(unitPrice * qty * 100) / 100,
      };
    });
    const total = Math.round(lines.reduce((s, l) => s + (l.total ?? 0), 0) * 100) / 100;
    return {
      id: `${shop}:${1000 + i}`,
      shop,
      store: 'Testov, Dlouhá 1',
      at: at.toISOString(),
      total,
      items: lines,
    };
  });
}

export interface ShoppingMock {
  importReceipts(receipts: MockImportReceipt[]): { added: number };
  overview(openItems: Array<{ uid: string; summary: string }>): ShoppingOverview;
  history(query: ShoppingHistoryQuery): ShoppingHistory;
  match(input: ShoppingMatchInput): { ok: true };
}

export function createShoppingMock(now: () => Date): ShoppingMock {
  const receipts: Receipt[] = [];
  const products = new Map<string, number>();
  const decisions = new Map<string, 'confirmed' | 'rejected'>();
  const productId = (name: string) => {
    if (!products.has(name)) products.set(name, products.size + 1);
    return products.get(name)!;
  };
  const productName = (id: number) => [...products].find(([, pid]) => pid === id)?.[0] ?? '';
  const today = now();
  const offers: ShoppingOffer[] = [
    ['albert', 'Mléko polotučné test', '1 l', 1590, 0, 3, true],
    ['lidl', 'Prací gel test', '1,5 l', 14990, 0, 5, false],
    ['kaufland', 'Jablka test', '1 kg', 2490, 2, 8, false],
  ].map(([shop, name, detail, price, from, to, card]) => ({
    source: 'demo',
    shop: shop as string,
    name: name as string,
    detail: detail as string,
    price_h: price as number,
    unit_price: null,
    valid_from: dayKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + (from as number) - 1),
    ),
    valid_to: dayKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + (to as number)),
    ),
    from: (from as number) > 0,
    needs_card: card as boolean,
    max_qty: null,
    match: 'sure' as MatchLevel,
    url: null,
  }));
  const level = (text: string, candidate: string): MatchLevel | null => {
    const want = words(text);
    const have = words(candidate);
    if (!want.length) return null;
    const hits = want.filter((w) =>
      have.some((h) => h.startsWith(stem(w)) || w.startsWith(stem(h))),
    );
    if (!hits.length) return null;
    return hits.length === want.length ? 'sure' : 'maybe';
  };
  const decided = (subject: string, target: string, auto: MatchLevel | null): MatchLevel | null => {
    const d = decisions.get(`${subject}|${target}`);
    return d === 'rejected' ? null : d === 'confirmed' ? 'confirmed' : auto;
  };
  const rank = { confirmed: 0, sure: 1, maybe: 2 } as const;

  return {
    importReceipts(input) {
      for (const r of input) {
        const at = new Date(r.at);
        receipts.push({
          id: r.id,
          shop: r.shop,
          store: r.store,
          at: at.toISOString(),
          day: dayKey(at),
          total_h: r.total == null ? null : Math.round(r.total * 100),
          currency: 'CZK',
          unexplained_h: 0,
          items: r.items.map((l) => {
            const total = l.total == null ? null : Math.round(l.total * 100);
            const discount = Math.round((l.discount ?? 0) * 100);
            return {
              product_id: productId(l.name),
              name: l.name,
              code: null,
              qty: l.qty,
              unit: l.unit,
              unit_price_h: l.unit_price == null ? null : Math.round(l.unit_price * 100),
              total_h: total,
              discount_h: discount,
              paid_h: total == null ? null : Math.round((total - discount) / l.qty),
              returned: l.qty < 0,
            };
          }),
        });
      }
      receipts.sort((a, b) => b.at.localeCompare(a.at));
      return { added: input.length };
    },
    overview(openItems) {
      const items: OverviewItem[] = openItems.map(({ uid, summary }) => {
        const subject = words(summary).join(' ');
        let last: OverviewItem['last_paid'] = null;
        const found = new Map<number, MatchLevel>();
        for (const r of receipts) {
          for (const line of r.items) {
            const pid = line.product_id!;
            const m = decided(subject, `p:${pid}`, level(summary, line.name));
            if (!m || line.returned || line.paid_h == null) continue;
            if (!found.has(pid)) found.set(pid, m);
            if (!last || rank[m] < rank[last.match])
              last = {
                product_id: pid,
                name: line.name,
                shop: r.shop,
                day: r.day,
                paid_h: line.paid_h,
                unit: line.unit,
                unit_price: null,
                match: m,
              };
          }
        }
        const itemOffers = offers.flatMap((o) => {
          const m = decided(subject, `o:${o.shop}:${fold(o.name)}`, level(summary, o.name));
          return m ? [{ ...o, match: m }] : [];
        });
        return {
          uid,
          summary,
          qty: 1,
          subject,
          products: [...found].map(([id, match]) => ({ id, name: productName(id), match })),
          last_paid: last,
          offers: itemOffers,
          eshop: [],
        };
      });
      const shops = SHOPS.map((shop) => {
        let sum = 0;
        const missing: string[] = [];
        const card: string[] = [];
        for (const item of items) {
          const offer = item.offers.find((o) => o.shop === shop && !o.from && o.match !== 'maybe');
          const paid = receipts
            .find(
              (r) =>
                r.shop === shop &&
                r.items.some((l) =>
                  item.products.some((p) => p.id === l.product_id && p.match !== 'maybe'),
                ),
            )
            ?.items.find((l) => item.products.some((p) => p.id === l.product_id));
          if (offer) {
            sum += offer.price_h;
            if (offer.needs_card) card.push(item.uid);
          } else if (paid?.paid_h != null) sum += paid.paid_h;
          else missing.push(item.uid);
        }
        return {
          shop,
          sum_h: sum,
          priced: items.length - missing.length,
          missing: missing.length,
          missing_items: missing,
          old_items: [],
          card_items: card,
        };
      }).filter((s) => s.priced > 0);
      const lines = receipts.reduce((n, r) => n + r.items.length, 0);
      const onList = new Set(items.flatMap((i) => i.products.map((p) => p.id)));
      const suggestions = receipts.length
        ? [...products]
            .filter(([, id]) => !onList.has(id))
            .map(([name, id]) => {
              const days = [
                ...new Set(
                  receipts
                    .filter((r) => r.items.some((l) => l.product_id === id))
                    .map((r) => r.day),
                ),
              ];
              const ago = days[0]
                ? Math.round(
                    (today.getTime() - new Date(`${days[0]}T12:00:00`).getTime()) / 86_400_000,
                  )
                : 0;
              const every =
                days.length > 1
                  ? Math.max(
                      1,
                      Math.round(
                        (Date.parse(days[0]!) - Date.parse(days[days.length - 1]!)) /
                          86_400_000 /
                          (days.length - 1),
                      ),
                    )
                  : 0;
              return {
                product_id: id,
                name,
                every_days: every,
                last_days_ago: ago,
                times: days.length,
              };
            })
            .filter(
              (s) =>
                s.times >= 3 &&
                s.every_days &&
                s.last_days_ago >= 0.8 * s.every_days &&
                s.last_days_ago <= 3 * s.every_days,
            )
            .slice(0, 3)
        : [];
      return {
        list: { available: true, items },
        suggestions,
        totals: { shops, common: { items: [], sums_h: {} } },
        counts: {
          receipts: receipts.length,
          lines,
          products: products.size,
          offers: offers.length,
        },
      };
    },
    history({ shop, text, page = 0, page_size = 20 }) {
      const needle = text ? fold(text.trim()) : '';
      const hits = receipts.filter(
        (r) =>
          (!shop || r.shop === shop) &&
          (!needle || r.items.some((l) => fold(l.name).includes(needle))),
      );
      return {
        total: hits.length,
        page,
        page_size,
        receipts: hits.slice(page * page_size, (page + 1) * page_size),
      };
    },
    match({ action, text, product_id, offer }) {
      const target = offer ? `o:${offer.shop}:${fold(offer.name)}` : `p:${product_id}`;
      const key = `${words(text).join(' ')}|${target}`;
      if (action === 'reset') decisions.delete(key);
      else decisions.set(key, action === 'confirm' ? 'confirmed' : 'rejected');
      return { ok: true };
    },
  };
}
