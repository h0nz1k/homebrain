/**
 * Nákupy (#288) inside the Family shopping card: last paid price and offers under each open
 * item, one-tap confirm / reject of the automatic match, repeat-purchase suggestions, shop
 * totals and the paged receipt history sheet. Shown only when `canSeeShopping` allows it; the
 * card works unchanged without it. It never edits receipts – import and delete stay admin WS.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useBackClosable } from '@homebrain/ha-client';
import { Button, Icon, NBSP, Pill, Sheet, Skeleton, czCount } from '@homebrain/ui';
import type { FamilyApi } from '../api.js';
import {
  bestOffer,
  czk,
  dayHeading,
  dayLabel,
  groupByDay,
  offerValidity,
  shopName,
  suggestionHint,
  type OverviewItem,
  type Receipt,
  type ShoppingHistory,
  type ShoppingMatchInput,
  type ShoppingOverview,
  type ShoppingSuggestion,
} from '../shopping.js';

/**
 * Loads `shopping/overview` while `enabled`; `listKey` (the open item uids) reloads it when the
 * list changes. Any failure just hides the prices – the list itself never depends on it.
 */
export function useShoppingOverview(api: FamilyApi, enabled: boolean, listKey: string) {
  const [overview, setOverview] = useState<ShoppingOverview | null>(null);
  const request = useRef(0);
  const reload = useCallback(async () => {
    if (!enabled || !api.shoppingOverview) return;
    const id = ++request.current;
    try {
      const next = await api.shoppingOverview();
      if (id === request.current) setOverview(next);
    } catch {
      if (id === request.current) setOverview(null);
    }
  }, [api, enabled]);
  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload, listKey]);
  return { overview: enabled ? overview : null, reload };
}

/** What the ✓ / ✗ buttons decide about and the name they name. */
export interface MatchSubject {
  kind: 'product' | 'offer';
  name: string;
  maybe: boolean;
  input: Omit<ShoppingMatchInput, 'action'>;
}

/**
 * The one match the feedback buttons decide: an uncertain one first (the paid product before
 * the offer, so with both uncertain the product goes first and the offer next time), else the
 * paid product, else the shown offer. Confirmed matches are never asked again.
 */
export function matchSubject(item: OverviewItem): MatchSubject | null {
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  const product = (): MatchSubject | null =>
    last && last.match !== 'confirmed'
      ? {
          kind: 'product',
          name: last.name,
          maybe: last.match === 'maybe',
          input: { text: item.summary, product_id: last.product_id },
        }
      : null;
  const shown = (): MatchSubject | null =>
    offer && offer.match !== 'confirmed'
      ? {
          kind: 'offer',
          name: offer.name,
          maybe: offer.match === 'maybe',
          input: { text: item.summary, offer: { shop: offer.shop, name: offer.name } },
        }
      : null;
  if (last?.match === 'maybe') return product();
  if (offer?.match === 'maybe') return shown();
  return last ? product() : shown();
}

/** Caption parts joined by „ · “; a line may break only between parts, never inside one. */
function chunks(...parts: Array<string | null | false | undefined>): string {
  return parts
    .filter((p): p is string => !!p)
    .map((p) => p.replace(/ /g, NBSP))
    .join(' · ');
}

/** Caption lines under one list item plus the ✓ / ✗ match buttons. */
export function ItemPrice({
  item,
  busy,
  onMatch,
}: {
  item: OverviewItem;
  busy: boolean;
  onMatch(input: ShoppingMatchInput): void;
}) {
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  if (!last && !offer) return null;
  const subject = matchSubject(item);
  const validity = offer && offerValidity(offer);
  const maybeLine = subject?.maybe && (
    <span className="fam-price-line" data-tone="maybe" data-testid="family-shop-maybe">
      Možná: {subject.name}
    </span>
  );
  return (
    <div className="fam-price" data-testid="family-shop-price">
      <p className="fam-price-lines">
        {last && (
          <span className="fam-price-line" data-testid="family-shop-last">
            {chunks(`Naposledy ${czk(last.paid_h)}`, shopName(last.shop), dayLabel(last.day))}
          </span>
        )}
        {subject?.kind === 'product' && maybeLine}
        {offer && (
          <span
            className="fam-price-line"
            data-tone={offer.from ? 'upcoming' : 'offer'}
            data-testid="family-shop-offer"
          >
            {chunks(
              `${offer.from ? 'Akce brzy' : 'Akce'}: ${shopName(offer.shop)} ${czk(offer.price_h)}`,
              validity,
              offer.needs_card && 's kartou',
              item.offers.length > 1 && `+${item.offers.length - 1}`,
              offer.match === 'maybe' && subject?.kind !== 'offer' && 'nejisté',
            )}
          </span>
        )}
        {subject?.kind === 'offer' && maybeLine}
      </p>
      {subject && (
        <span className="fam-price-act">
          <button
            type="button"
            className="fam-match"
            data-testid="family-shop-confirm"
            disabled={busy}
            aria-label={`Potvrdit, že „${item.summary}“ je ${subject.name}`}
            onClick={() => onMatch({ action: 'confirm', ...subject.input })}
          >
            <Icon name="check" size={18} />
          </button>
          <button
            type="button"
            className="fam-match"
            data-testid="family-shop-reject"
            disabled={busy}
            aria-label={`Není to ono: „${item.summary}“ není ${subject.name}`}
            onClick={() => onMatch({ action: 'reject', ...subject.input })}
          >
            <Icon name="close" size={18} />
          </button>
        </span>
      )}
    </div>
  );
}

/** Repeat purchases that are probably due; „+“ adds the product name to the list. */
export function ShoppingSuggestions({
  suggestions,
  busy,
  onAdd,
}: {
  suggestions: ShoppingSuggestion[];
  busy: boolean;
  onAdd(name: string): void;
}) {
  if (!suggestions.length) return null;
  return (
    <ul
      className="fam-items fam-suggest"
      aria-label="Návrhy k nákupu"
      data-testid="family-shop-suggestions"
    >
      {suggestions.map((s) => (
        <li
          key={s.product_id}
          className="fam-item fam-suggest-item"
          data-testid="family-shop-suggestion"
        >
          <button
            type="button"
            className="fam-box fam-suggest-add"
            disabled={busy}
            aria-label={`Přidat na seznam: ${s.name}`}
            onClick={() => onAdd(s.name)}
          >
            <Icon name="plus" size={14} />
          </button>
          <div className="fam-shop-body">
            <span>
              {s.name}{' '}
              <Pill tone="accent" size="sm" className="fam-suggest-pill">
                Návrh
              </Pill>
            </span>
            <p className="fam-price-lines">
              <span className="fam-price-line">{suggestionHint(s)}</span>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Expandable per-shop sums of the open list (offers first, else the last price there). */
export function ShopTotals({ overview, count }: { overview: ShoppingOverview; count: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const shops = [...overview.totals.shops].sort((a, b) => b.priced - a.priced || a.sum_h - b.sum_h);
  if (!shops.length) return null;
  const best = shops[0]!;
  return (
    <div className="fam-totals" data-testid="family-shop-totals">
      <button
        type="button"
        className="fam-totals-h"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        data-testid="family-shop-totals-toggle"
      >
        <span>Porovnání obchodů</span>
        <span className="fam-totals-best">
          {shopName(best.shop)} {czk(best.sum_h)}
        </span>
        <Icon name="chevron" size={16} className="fam-totals-chev" />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <ul className="fam-totals-list">
            {shops.map((s) => (
              <li key={s.shop} data-testid="family-shop-total">
                <span className="fam-totals-shop">{shopName(s.shop)}</span>
                <span className="fam-totals-sum">{czk(s.sum_h)}</span>
                <span className="fam-totals-note">
                  {s.missing ? `oceněno ${s.priced} z ${count}` : 'oceněno vše'}
                  {s.card_items.length ? ' · část s kartou' : ''}
                  {s.old_items.length ? ' · část starší ceny' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ReceiptRow({ receipt }: { receipt: Receipt }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const time = new Date(receipt.at).toLocaleTimeString('cs-CZ', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <li className="fam-receipt" data-testid="family-receipt">
      <button
        type="button"
        className="fam-receipt-h"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fam-receipt-shop">{shopName(receipt.shop)}</span>
        <span className="fam-receipt-meta">
          {time} · {czCount(receipt.items.length, 'položka', 'položky', 'položek')}
        </span>
        <span className="fam-receipt-sum">
          {receipt.total_h == null ? '—' : czk(receipt.total_h)}
        </span>
        <Icon name="chevron" size={16} className="fam-receipt-chev" />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <ul className="fam-receipt-lines" data-testid="family-receipt-lines">
            {receipt.items.map((line, i) => (
              <li key={i} data-returned={line.returned || undefined}>
                <span className="fam-receipt-name">{line.name}</span>
                <span className="fam-receipt-qty">
                  {line.qty.toLocaleString('cs-CZ')} {line.unit}
                </span>
                <span className="fam-receipt-sum">
                  {line.total_h == null ? '—' : czk(line.total_h - line.discount_h)}
                </span>
              </li>
            ))}
            {receipt.unexplained_h !== 0 && (
              <li className="fam-receipt-note">Nevysvětlený rozdíl {czk(receipt.unexplained_h)}</li>
            )}
          </ul>
        )}
      </div>
    </li>
  );
}

const PAGE_SIZE = 20;

/** Paged receipt history: newest first, grouped by day, filter by shop and line text. */
export function ShoppingHistorySheet({
  api,
  shops,
  onClose,
}: {
  api: FamilyApi;
  shops: string[];
  onClose(): void;
}) {
  useBackClosable(onClose);
  const [shop, setShop] = useState('');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<ShoppingHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const load = useCallback(
    async (page: number) => {
      if (!api.shoppingHistory) return;
      const id = ++request.current;
      setLoading(true);
      setError(false);
      try {
        const next = await api.shoppingHistory({ shop, text: query, page, page_size: PAGE_SIZE });
        if (id !== request.current) return;
        setPages((prev) => (page === 0 ? [next] : [...prev, next]));
      } catch {
        if (id === request.current) setError(true);
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [api, shop, query],
  );
  useEffect(() => {
    void Promise.resolve().then(() => load(0));
  }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const receipts = pages.flatMap((p) => p.receipts);
  const total = pages[0]?.total ?? 0;
  const shopOptions = [...new Set([...shops, ...receipts.map((r) => r.shop)])].sort();
  return (
    <Sheet
      title="Historie nákupů"
      onClose={onClose}
      appearance="raised"
      isolation="strong"
      width="lg"
      closeLabel="Zavřít historii nákupů"
      data-testid="family-shop-history"
    >
      <div className="fam-shist">
        <div className="fam-shist-filter">
          <input
            type="search"
            value={text}
            maxLength={80}
            onChange={(e) => setText(e.target.value)}
            placeholder="Hledat položku…"
            aria-label="Hledat v položkách účtenek"
            data-testid="family-history-text"
          />
          <select
            value={shop}
            onChange={(e) => setShop(e.target.value)}
            aria-label="Obchod"
            data-testid="family-history-shop"
          >
            <option value="">Všechny obchody</option>
            {shopOptions.map((s) => (
              <option key={s} value={s}>
                {shopName(s)}
              </option>
            ))}
          </select>
        </div>
        {pages.length > 0 && (
          <p className="fam-hint" data-testid="family-history-total">
            {czCount(total, 'účtenka', 'účtenky', 'účtenek')}
          </p>
        )}
        {error && (
          <p className="fam-err" role="alert">
            Historii se nepodařilo načíst.
          </p>
        )}
        {!pages.length && loading && (
          <Skeleton variant="text" lines={4} label="Načítám historii…" />
        )}
        {pages.length > 0 && !receipts.length && (
          <p className="fam-empty">{query || shop ? 'Nic nenalezeno' : 'Zatím žádné účtenky'}</p>
        )}
        {groupByDay(receipts).map((group) => (
          <section key={group.day} className="fam-shist-day" data-testid="family-history-day">
            <h3>{dayHeading(group.day)}</h3>
            <ul>
              {group.receipts.map((r) => (
                <ReceiptRow key={r.id} receipt={r} />
              ))}
            </ul>
          </section>
        ))}
        {receipts.length < total && (
          <Button
            variant="secondary"
            disabled={loading}
            onClick={() => void load(pages.length)}
            data-testid="family-history-more"
          >
            {loading ? 'Načítám…' : `Načíst další (${total - receipts.length})`}
          </Button>
        )}
      </div>
    </Sheet>
  );
}

/** Prices, match feedback and history styles (44 px targets, readable at 360 px). */
export const shoppingStyles = `
.fam-shop-body { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 6px 0; }
/* Priced row: ✓ / ✗ sit on the title line, the captions get the full width below. */
.fam-shop-body:has(> .fam-price) { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 4px; }
.fam-price { display: contents; }
.fam-price-act { grid-row: 1; grid-column: 2; }
.fam-price .fam-price-lines { grid-column: 1 / -1; }
.fam-price-lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; margin: 0; }
.fam-item .fam-price-line, .fam-item .fam-totals-best { flex: none; color: var(--hb-t2); font-size: var(--hb-type-caption); line-height: 1.35; text-decoration: none; }
.fam-item .fam-price-line[data-tone='offer'] { color: var(--hb-ok, var(--hb-t1)); font-weight: 600; }
.fam-item .fam-price-line[data-tone='maybe'] { color: var(--hb-warn); }
/* An offer that has not started yet must not read as a live (green) deal. */
.fam-item .fam-price-line[data-tone='upcoming'] { color: var(--hb-warn); font-weight: 600; }
.fam-price-act { flex: none; display: flex; gap: 2px; }
.fam-match { width: 36px; height: 40px; display: grid; place-items: center; border: 0; border-radius: 10px; background: none; color: var(--hb-t2); cursor: pointer; padding: 0; }
.fam-match:hover { background: color-mix(in srgb, var(--hb-ac) 10%, transparent); color: var(--hb-t1); }
.fam-match:focus-visible, .fam-totals-h:focus-visible, .fam-receipt-h:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: -2px; }
.fam-match:disabled { opacity: .4; cursor: default; }
.fam-suggest { margin-top: 4px; }
.fam-suggest-item { border-top-style: dashed; }
.fam-suggest .fam-suggest-item:first-child { border-top: 1px dashed var(--hb-edge); }
.fam-suggest-add { border-style: dashed; color: var(--hb-t2); }
.fam-suggest-add svg { opacity: 1; }
.fam-item .fam-suggest-pill { flex: none; vertical-align: 1px; }
.fam-shop-links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.fam-totals { margin-top: 10px; border-radius: 12px; background: color-mix(in srgb, var(--hb-t1) 5%, transparent); }
.fam-totals-h { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 12px; border: 0; background: none; color: var(--hb-t1); font: inherit; font-size: var(--hb-type-body); font-weight: 600; cursor: pointer; border-radius: 12px; text-align: left; }
.fam-totals-h > span:first-child { flex: 1; min-width: 0; }
.fam-totals-best { color: var(--hb-t2); font-weight: 500; font-size: var(--hb-type-caption); white-space: nowrap; }
.fam-totals-chev { color: var(--hb-t2); transform: rotate(90deg); transition: transform .2s; }
.fam-totals-h[aria-expanded=true] .fam-totals-chev { transform: rotate(-90deg); }
.fam-totals .fam-totals-list { list-style: none; margin: 0; padding: 0 12px 10px; display: flex; flex-direction: column; }
.fam-totals-list li { display: grid; grid-template-columns: 1fr auto; column-gap: 8px; padding: 8px 0; border-top: 1px solid var(--hb-edge); }
.fam-totals-shop { font-weight: 600; }
.fam-totals-sum { font-variant-numeric: tabular-nums; font-weight: 650; text-align: right; }
.fam-totals-note { grid-column: 1 / -1; color: var(--hb-t2); font-size: var(--hb-type-caption); }
.fam-totals + .fam-done-h { margin-top: 16px; padding-top: 4px; border-top: 0; }
.fam-shist { display: flex; flex-direction: column; gap: 10px; }
.fam-shist-filter { display: flex; flex-wrap: wrap; gap: 8px; }
.fam-shist-filter input, .fam-shist-filter select { flex: 1 1 160px; min-width: 0; height: 44px; border-radius: 12px; border: 1px solid var(--hb-edge); padding: 0 12px; font: inherit; color: var(--hb-t1); background: var(--hb-surface-2, transparent); }
.fam-shist-day h3 { margin: 8px 0 2px; font-size: var(--hb-type-caption); font-weight: 650; color: var(--hb-t2); text-transform: capitalize; }
.fam-shist-day ul, .fam-receipt-lines { list-style: none; margin: 0; padding: 0; }
.fam-receipt { border-top: 1px solid var(--hb-edge); }
.fam-receipt:first-child { border-top: 0; }
.fam-receipt-h { display: grid; grid-template-columns: 1fr auto auto; align-items: center; column-gap: 8px; width: 100%; min-height: 52px; padding: 6px 4px; border: 0; background: none; color: var(--hb-t1); font: inherit; text-align: left; cursor: pointer; border-radius: 10px; }
.fam-receipt-shop { font-weight: 600; }
.fam-receipt-meta { grid-row: 2; color: var(--hb-t2); font-size: var(--hb-type-caption); }
.fam-receipt-h .fam-receipt-sum { grid-row: 1 / 3; grid-column: 2; }
.fam-receipt-chev { grid-row: 1 / 3; grid-column: 3; color: var(--hb-t2); transition: transform .2s; }
.fam-receipt-h[aria-expanded=true] .fam-receipt-chev { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .fam-receipt-chev { transition: none; } }
.fam-receipt-sum { font-variant-numeric: tabular-nums; font-weight: 600; text-align: right; white-space: nowrap; }
.fam-receipt-lines { padding: 0 4px 10px 12px; }
.fam-receipt-lines li { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; padding: 4px 0; font-size: var(--hb-type-caption); }
.fam-receipt-lines li[data-returned] { color: var(--hb-t2); }
.fam-receipt-name { min-width: 0; overflow-wrap: anywhere; }
.fam-receipt-qty { color: var(--hb-t2); white-space: nowrap; }
.fam-receipt-note { color: var(--hb-warn); }
`;
