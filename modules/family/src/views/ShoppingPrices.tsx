/**
 * Nákupy (#288) inside the Family shopping card: a two-line row per priced open item (last
 * price, best offer) that opens a detail sheet where the automatic match is confirmed or
 * rejected, repeat-purchase chips, shop totals and the paged receipt history sheet. Shown only
 * when `canSeeShopping` allows it; the card works unchanged without it. It never edits
 * receipts – import and delete stay admin WS.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBackClosable } from '@homebrain/ha-client';
import {
  Button,
  DIET_TEXT,
  DietSymbols,
  Icon,
  NBSP,
  Sheet,
  Skeleton,
  czCount,
  dietLabels,
} from '@homebrain/ui';
import type { FamilyApi } from '../api.js';
import {
  bestOffer,
  czk,
  dayHeading,
  dayLabel,
  groupByDay,
  shopName,
  suggestionHint,
  type MatchLevel,
  type OverviewItem,
  type Receipt,
  type ShoppingHistory,
  type ShoppingMatchInput,
  type ShoppingOffer,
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

/** Line 2 of a priced row: the best offer, else whether the last price needs a check. */
type NoteTone = 'offer' | 'upcoming' | 'maybe' | 'verify' | 'none';

/** True when the item has anything to show beyond its name (a last price or an offer). */
export function hasPriceData(item: OverviewItem | undefined): item is OverviewItem {
  return !!item && (!!item.last_paid || !!bestOffer(item.offers));
}

/**
 * „od 29. 12. do 5. 1.“ / „do 31. 12.“ – both ends the backend gives, never guessed.
 * `withStart: false` when the lead already says the start (an uncertain future offer).
 */
function offerDates(offer: ShoppingOffer, withStart = true): string {
  return [
    withStart && offer.from && offer.valid_from && `od ${dayLabel(offer.valid_from)}`,
    offer.valid_to && `do ${dayLabel(offer.valid_to)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Lead of an uncertain offer: one that has not started yet says so („Možná od 29. 12.“),
 * so it never reads as valid today. Shared by line 2 and the row's aria-label.
 */
function maybeLead(offer: ShoppingOffer): string {
  if (!offer.from) return 'Možná akce';
  return offer.valid_from ? `Možná od ${dayLabel(offer.valid_from)}` : 'Možná brzy akce';
}

function offerNote(
  item: OverviewItem,
  offer: ShoppingOffer | null,
): { tone: NoteTone; lead: string; price?: string; tail?: string } {
  if (!offer)
    return item.last_paid?.match === 'maybe'
      ? { tone: 'verify', lead: 'Ověřit cenu' }
      : { tone: 'none', lead: 'Bez akce' };
  const maybe = offer.match === 'maybe';
  const lead = maybe
    ? maybeLead(offer)
    : offer.from
      ? offer.valid_from
        ? `Od ${dayLabel(offer.valid_from)}`
        : 'Brzy akce'
      : 'Akce';
  return {
    tone: maybe ? 'maybe' : offer.from ? 'upcoming' : 'offer',
    lead,
    price: czk(offer.price_h),
    tail: `${shopName(offer.shop)}${offer.needs_card ? ' s kartou' : ''}`,
  };
}

/** Everything the two lines say, plus the dates and the card condition, for screen readers. */
function rowLabel(item: OverviewItem, offer: ShoppingOffer | null): string {
  const last = item.last_paid;
  const parts = [item.summary];
  if (last)
    parts.push(
      `Naposledy ${last.match === 'maybe' ? 'asi ' : ''}${czk(last.paid_h)}, ${shopName(last.shop)}, ${dayLabel(last.day)}`,
    );
  if (offer)
    parts.push(
      [
        `${offer.match === 'maybe' ? maybeLead(offer) : 'Akce'} ${czk(offer.price_h)}`,
        shopName(offer.shop),
        offer.needs_card && 's kartou',
        ...dietLabels(offer.diet).map((label) => DIET_TEXT[label]),
        offerDates(offer, offer.match !== 'maybe'),
      ]
        .filter(Boolean)
        .join(', '),
    );
  else parts.push(last?.match === 'maybe' ? 'Ověřit cenu' : 'Bez akce');
  if (item.offers.length > 1) parts.push(`Další akce: ${item.offers.length - 1}`);
  return `${parts.join('. ')}. Podrobnosti`;
}

/**
 * The tappable part of a priced list row (SHP-016): always two lines – name with the last
 * price, then the offer – and opens the detail sheet. The checkbox stays outside, in the card;
 * this row never asks or answers anything itself.
 */
export function PricedRow({ item, onOpen }: { item: OverviewItem; onOpen(): void }) {
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  const note = offerNote(item, offer);
  return (
    <button
      type="button"
      className="fam-sp-row"
      aria-label={rowLabel(item, offer)}
      aria-haspopup="dialog"
      data-testid="family-shop-price"
      onClick={onOpen}
    >
      <span className="fam-sp-l1">
        <span className="fam-sp-name">{item.summary}</span>
        {last && (
          <span className="fam-sp-last" data-testid="family-shop-last">
            {last.match === 'maybe' && `asi${NBSP}`}
            {czk(last.paid_h)}
          </span>
        )}
      </span>
      <Icon name="chevron" size={16} className="fam-sp-chev" />
      <span className="fam-sp-l2" data-tone={note.tone} data-testid="family-shop-offer">
        {offer && offer.diet && offer.diet.length > 0 && (
          <DietSymbols diet={offer.diet} className="fam-sp-diet" />
        )}
        <span className="fam-sp-lead">
          {note.lead}
          {note.price && (
            <>
              {' '}
              <b>{note.price}</b>
            </>
          )}
        </span>
        {note.tail && (
          <span className="fam-sp-tail">
            <span className="fam-sp-dot">{' · '}</span>
            {note.tail}
          </span>
        )}
      </span>
    </button>
  );
}

/** One match a sheet block decides about: the paid product or one offer. */
interface MatchSubject {
  name: string;
  level: MatchLevel;
  input: Omit<ShoppingMatchInput, 'action'>;
}

/**
 * The answer inside a block: „Je to ono?“ Ne / Ano for an uncertain match, one quiet
 * „Není to ono“ for a sure one, nothing for a confirmed one. Payloads are the `match` command's.
 */
function MatchAction({
  subject,
  summary,
  busy,
  onMatch,
}: {
  subject: MatchSubject;
  summary: string;
  busy: boolean;
  onMatch(input: ShoppingMatchInput): void;
}) {
  if (subject.level === 'confirmed') return null;
  const reject = () => onMatch({ action: 'reject', ...subject.input });
  const rejectLabel = `Není to ono: „${summary}“ není ${subject.name}`;
  if (subject.level === 'sure')
    return (
      <button
        type="button"
        className="fam-sd-wrong"
        disabled={busy}
        aria-label={rejectLabel}
        data-testid="family-shop-reject"
        onClick={reject}
      >
        Není to ono
      </button>
    );
  return (
    <div className="fam-sd-ask" data-testid="family-shop-ask">
      <span className="fam-sd-ask-q">Je to ono?</span>
      <Button
        variant="secondary"
        disabled={busy}
        aria-label={rejectLabel}
        data-testid="family-shop-reject"
        onClick={reject}
      >
        Ne
      </Button>
      <Button
        variant="primary"
        contrast="high"
        disabled={busy}
        aria-label={`Potvrdit, že „${summary}“ je ${subject.name}`}
        data-testid="family-shop-confirm"
        onClick={() => onMatch({ action: 'confirm', ...subject.input })}
      >
        Ano
      </Button>
    </div>
  );
}

/** One price block of the sheet: label with the price on one line, product, shop line. */
function PriceBlock({
  kind,
  small,
  label,
  tone,
  price,
  product,
  meta,
  diet,
  testId,
  children,
}: {
  kind: 'offer' | 'last';
  /** Diet labels of an offer (#291): symbols in front of the product name. */
  diet?: readonly string[];
  small?: boolean;
  label: string;
  tone?: string;
  price: string;
  product: string;
  meta: string;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <section
      className="fam-sd-blk"
      data-kind={kind}
      data-size={small ? 'sm' : undefined}
      data-testid={testId}
    >
      <p className="fam-sd-head">
        <span className="fam-sd-label" data-tone={tone}>
          {label}
        </span>
        <span className="fam-sd-price" data-tone={tone}>
          {price}
        </span>
      </p>
      <p className="fam-sd-product">
        {diet && diet.length > 0 && <DietSymbols diet={diet} className="fam-sd-diet" />}
        {product}
      </p>
      {meta && <p className="fam-sd-meta">{meta}</p>}
      {children}
    </section>
  );
}

function offerBlock(offer: ShoppingOffer) {
  const maybe = offer.match === 'maybe';
  // An uncertain label stays short; its dates go to the meta line so label and price never touch.
  const label = maybe
    ? 'Možná akce'
    : offer.from && offer.valid_from
      ? `Akce od ${dayLabel(offer.valid_from)}`
      : offer.valid_to
        ? `Akce do ${dayLabel(offer.valid_to)}`
        : 'Akce';
  const metaDates = maybe
    ? offerDates(offer)
    : offer.from && offer.valid_to
      ? `do ${dayLabel(offer.valid_to)}`
      : '';
  return {
    kind: 'offer' as const,
    label,
    tone: maybe ? 'maybe' : offer.from ? 'upcoming' : 'offer',
    price: czk(offer.price_h),
    product: [offer.name, offer.detail].filter(Boolean).join(' '),
    diet: offer.diet,
    meta: [shopName(offer.shop), offer.needs_card && 's kartou', metaDates]
      .filter(Boolean)
      .join(' · '),
  };
}

/**
 * Detail of one list item: the best offer (filled), the last purchase (outlined, quieter),
 * the other offers smaller below. Each uncertain block asks on its own; after an answer the
 * sheet stays open on the reloaded `item` with focus kept inside. Saving is the caller's.
 */
export function ShoppingItemSheet({
  item,
  busy,
  onMatch,
  onClose,
}: {
  item: OverviewItem;
  busy: boolean;
  onMatch(input: ShoppingMatchInput): void;
  onClose(): void;
}) {
  useBackClosable(onClose);
  const body = useRef<HTMLDivElement>(null);
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  const others = item.offers.filter((o) => o !== offer);
  const answer = (input: ShoppingMatchInput) => {
    // The answered buttons disappear with the reload: park focus on the sheet body first.
    body.current?.focus();
    onMatch(input);
  };
  return (
    <Sheet
      title={item.summary}
      onClose={onClose}
      appearance="raised"
      closeLabel="Zavřít podrobnosti"
      data-testid="family-shop-detail"
    >
      <div ref={body} className="fam-sd" tabIndex={-1} data-autofocus="">
        {offer && (
          <PriceBlock {...offerBlock(offer)} testId="family-shop-detail-offer">
            <MatchAction
              subject={{
                name: offer.name,
                level: offer.match,
                input: { text: item.summary, offer: { shop: offer.shop, name: offer.name } },
              }}
              summary={item.summary}
              busy={busy}
              onMatch={answer}
            />
          </PriceBlock>
        )}
        {last && (
          <PriceBlock
            kind="last"
            label={`Naposledy ${dayLabel(last.day)}`}
            tone={last.match === 'maybe' ? 'maybe' : undefined}
            price={czk(last.paid_h)}
            product={last.name}
            meta={[shopName(last.shop), last.unit && `za 1 ${last.unit}`]
              .filter(Boolean)
              .join(' · ')}
            testId="family-shop-detail-last"
          >
            <MatchAction
              subject={{
                name: last.name,
                level: last.match,
                input: { text: item.summary, product_id: last.product_id },
              }}
              summary={item.summary}
              busy={busy}
              onMatch={answer}
            />
          </PriceBlock>
        )}
        {!offer && !last && <p className="fam-empty">Žádná cena ani akce</p>}
        {others.length > 0 && (
          <>
            <h3 className="fam-sd-more-h">Další akce</h3>
            <ul className="fam-sd-more">
              {others.map((o) => (
                <li key={`${o.shop}:${o.name}`}>
                  <PriceBlock {...offerBlock(o)} small testId="family-shop-detail-other" />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Sheet>
  );
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (text: string) =>
  fold(text)
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3);
// At least 4 letters: with 3, „mléko“ would hide „mletá káva“ and „maso“ would hide „máslo“.
const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));

/**
 * Hides suggestions already on the card (open or among the shown bought items): a list text
 * covers a product when each of its words starts a word of the product name („Máslo“ →
 * „Máslo test 250 g“). A UI-only filter; the backend's suggestion rules stay as they are.
 */
export function visibleSuggestions(
  suggestions: ShoppingSuggestion[],
  texts: string[],
): ShoppingSuggestion[] {
  const lists = texts.map(words).filter((w) => w.length);
  return suggestions.filter((s) => {
    const have = words(s.name);
    return !lists.some((want) =>
      want.every((w) => have.some((h) => h.startsWith(stem(w)) || w.startsWith(stem(h)))),
    );
  });
}

/** Repeat purchases that are probably due: wrapping 44 px chips with „+“ under „Návrhy“. */
export function ShoppingSuggestions({
  suggestions,
  busy,
  onAdd,
}: {
  suggestions: ShoppingSuggestion[];
  busy: boolean;
  onAdd(name: string): void;
}) {
  const heading = useId();
  if (!suggestions.length) return null;
  return (
    <>
      <h3 id={heading} className="fam-suggest-h">
        Návrhy
      </h3>
      <ul className="fam-sp-chips" aria-labelledby={heading} data-testid="family-shop-suggestions">
        {suggestions.map((s) => (
          <li key={s.product_id} data-testid="family-shop-suggestion">
            <button
              type="button"
              className="fam-sp-chip"
              disabled={busy}
              aria-label={`Přidat na seznam: ${s.name}, ${suggestionHint(s)}`}
              onClick={() => onAdd(s.name)}
            >
              <Icon name="plus" size={14} />
              <span className="fam-sp-chip-t">{s.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Per-shop sums of the open list (offers first, else the last price there), expanding inline.
 * The second line says „Nejlevněji“ only when the first shop prices every item; otherwise it
 * names the coverage, because a lower sum with missing items is not the cheapest.
 */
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
        className="fam-sp-nav-row"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        data-testid="family-shop-totals-toggle"
      >
        <span className="fam-sp-nav-t">Porovnání obchodů</span>
        <span className="fam-sp-nav-sub" data-testid="family-shop-totals-best">
          {best.missing
            ? `${shopName(best.shop)} ${czk(best.sum_h)} · oceněno ${best.priced} z ${count}`
            : `Nejlevněji ${shopName(best.shop)} ${czk(best.sum_h)}`}
        </span>
        <Icon name="chevron" size={16} className="fam-sp-nav-chev" />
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

/** „Porovnání obchodů“ and „Historie nákupů“ as two equal rows; nothing when both are empty. */
export function ShoppingLinks({
  overview,
  count,
  onHistory,
}: {
  overview: ShoppingOverview;
  count: number;
  onHistory(): void;
}) {
  const totals = count > 0 && overview.totals.shops.length > 0;
  const receipts = overview.counts.receipts;
  if (!totals && !receipts) return null;
  return (
    <div className="fam-sp-nav">
      {totals && <ShopTotals overview={overview} count={count} />}
      {receipts > 0 && (
        <button
          type="button"
          className="fam-sp-nav-row"
          aria-haspopup="dialog"
          onClick={onHistory}
          data-testid="family-shop-history-open"
        >
          <span className="fam-sp-nav-t">Historie nákupů</span>
          <span className="fam-sp-nav-sub">
            {czCount(receipts, 'účtenka', 'účtenky', 'účtenek')}
          </span>
          <Icon name="chevron" size={16} className="fam-sp-nav-chev" />
        </button>
      )}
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

/** Priced rows, detail sheet, chips, shop rows and history styles (44 px targets, 360 px). */
export const shoppingStyles = `
.fam:not([data-kiosk]) .fam-item:not([data-done]) .fam-shop-name { font-weight: 600; }
/* Column heads above the priced rows; right edge = the price column (chevron 16 + gap 6). */
.fam-sp-colh { display: flex; justify-content: space-between; gap: 8px; padding: 2px 22px 2px 36px; color: var(--hb-t2); font-size: var(--hb-type-caption); line-height: 18px; }
/* Priced row (SHP-016): exactly two lines, 60 px; checkbox, name, price and chevron on line 1. */
.fam-item[data-priced] { align-items: flex-start; }
.fam-item[data-priced] > .fam-box { margin-top: 8px; }
.fam-sp-row { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) 16px; grid-template-rows: 22px minmax(20px, auto); column-gap: 6px; align-items: center; min-height: 60px; margin: 0; padding: 9px 0; border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.fam-sp-row:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.fam-item .fam-sp-l1, .fam-item .fam-sp-l2 { grid-column: 1; flex: none; display: flex; align-items: baseline; min-width: 0; overflow-wrap: normal; }
.fam-item .fam-sp-l1 { grid-row: 1; gap: 8px; line-height: 22px; }
/* The shop never gets cut: when it does not fit after the price it moves to its own line, where
   the clip hides its leading dot (the 14px start edge). */
.fam-item .fam-sp-l2 { grid-row: 2; flex-wrap: wrap; margin-left: -14px; clip-path: inset(-4px -4px -4px 14px); line-height: 20px; color: var(--hb-t2); font-size: var(--hb-font-body); }
/* Ellipsis only on text (name, shop); prices and the offer lead never shrink. */
.fam-item .fam-sp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.fam-item .fam-sp-last { flex: none; white-space: nowrap; color: var(--hb-t2); font-weight: 400; font-variant-numeric: tabular-nums; }
.fam-item .fam-sp-lead { flex: none; white-space: nowrap; }
.fam-item .fam-sp-lead b { font-size: var(--hb-type-body); font-weight: 700; font-variant-numeric: tabular-nums; }
.fam-item .fam-sp-l2 > :first-child { margin-left: 14px; }
.fam-item .fam-sp-tail { flex: 0 1 auto; min-width: 0; overflow-wrap: anywhere; }
.fam-item .fam-sp-dot { display: inline-block; width: 14px; text-align: center; white-space: pre; }
.fam-sp-chev { grid-column: 2; grid-row: 1; color: var(--hb-t2); opacity: .7; }
.fam-sp-l2[data-tone='offer'] { color: var(--hb-ok); }
/* Not started yet: amber, never the green of a live deal. Uncertain: accent, never green. */
.fam-sp-l2[data-tone='upcoming'] { color: var(--hb-warn); }
.fam-sp-l2[data-tone='maybe'], .fam-sp-l2[data-tone='verify'] { color: var(--hb-ac); }
@media (hover: hover) { .fam-sp-row:hover .fam-sp-chev { opacity: 1; } }
/* Bought items stay readable in dark theme (box fill ≥ 3:1 against the card). */
.fam-card[data-prices] .fam-item[data-done] .fam-box { background: color-mix(in srgb, var(--hb-t2) 45%, transparent); }
/* Detail sheet: filled offer block, outlined quieter last-purchase block. */
.fam-sd { display: flex; flex-direction: column; gap: 10px; color: var(--hb-t1); line-height: 1.35; outline: none; }
.fam-sd p { margin: 0; }
.fam-sd-blk { padding: 14px; border-radius: var(--hb-radius-md); background: var(--hb-fill-strong); }
/* The 1 px border is taken from the padding, so text edges line up with the filled block. */
.fam-sd-blk[data-kind='last'] { padding: 13px; background: none; border: 1px solid var(--hb-edge-strong); }
.fam-sd-blk[data-size='sm'] { padding: 10px 14px; }
.fam-sd-head { display: flex; align-items: baseline; gap: 12px; }
.fam-sd-label { flex: 1; min-width: 0; color: var(--hb-t2); font-size: var(--hb-type-caption); font-weight: 600; }
.fam-sd-price { flex: none; white-space: nowrap; color: var(--hb-t1); font-size: var(--hb-type-title); font-weight: 700; font-variant-numeric: tabular-nums; }
.fam-sd-blk[data-kind='last'] .fam-sd-price, .fam-sd-blk[data-size='sm'] .fam-sd-price { font-size: var(--hb-font-md); font-weight: 600; }
.fam-sd-blk[data-kind='last'] .fam-sd-price { color: var(--hb-t2); }
.fam-sd-label[data-tone='offer'], .fam-sd-price[data-tone='offer'] { color: var(--hb-ok); }
.fam-sd-label[data-tone='upcoming'], .fam-sd-price[data-tone='upcoming'] { color: var(--hb-warn); }
.fam-sd-label[data-tone='maybe'] { color: var(--hb-ac); }
.fam-sd-product { margin-top: 2px; font-weight: 600; overflow-wrap: anywhere; }
/* Diet symbols (#291): same look as the Nákupy page, before the offer text. */
.fam-sp-diet { align-self: center; margin-right: 6px; }
.fam-sd-diet { margin-right: 6px; vertical-align: -6px; }
.fam-sd-meta { color: var(--hb-t2); font-size: var(--hb-type-caption); overflow-wrap: anywhere; }
.fam-sd-ask { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
.fam-sd-ask-q { margin-right: auto; font-weight: 600; }
.fam-sd-ask .hb-btn { min-width: 64px; }
.fam-sd-wrong { display: inline-flex; align-items: center; min-height: 44px; margin: 2px 0 -10px; padding: 0; border: 0; background: none; color: var(--hb-t2); font: inherit; font-size: var(--hb-type-caption); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.fam-sd-wrong:hover:not(:disabled) { color: var(--hb-t1); }
.fam-sd-wrong:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; border-radius: 4px; }
.fam-sd-wrong:disabled { opacity: .5; cursor: default; }
.fam-sd-more-h { margin: 6px 0 0; color: var(--hb-t2); font-size: var(--hb-type-caption); font-weight: 600; }
.fam-sd-more { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
/* Návrhy: wrapping 44 px chips. */
.fam .fam-suggest-h { margin: 20px 0 8px; color: var(--hb-t2); font-size: var(--hb-type-caption); font-weight: 600; }
.fam-sp-chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.fam-sp-chips li { max-width: 100%; }
.fam-sp-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 44px; padding: 0 14px; border: 0; border-radius: var(--hb-radius-pill); background: color-mix(in srgb, var(--hb-t1) 6%, transparent); color: var(--hb-t1); font: inherit; font-size: var(--hb-font-body); font-weight: 500; cursor: pointer; }
.fam-sp-chip .hb-svg-icon { flex: none; color: var(--hb-ac); }
.fam-sp-chip-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fam-sp-chip:hover:not(:disabled) { background: color-mix(in srgb, var(--hb-t1) 11%, transparent); }
.fam-sp-chip:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.fam-sp-chip:disabled { opacity: .5; cursor: default; }
/* Porovnání obchodů / Historie nákupů: two equal rows with a hairline between. */
.fam-sp-nav { margin-top: 20px; border-top: 1px solid var(--hb-edge); }
.fam-sp-nav-row { display: grid; grid-template-columns: minmax(0, 1fr) 16px; column-gap: 8px; row-gap: 1px; align-items: center; width: 100%; min-height: 56px; padding: 8px 0; border: 0; border-radius: 8px; background: none; color: var(--hb-t1); font: inherit; text-align: left; cursor: pointer; }
.fam-sp-nav .fam-totals + .fam-sp-nav-row { border-top: 1px solid var(--hb-edge); border-radius: 0; }
/* Koupeno after the shop rows: hairline + 16 px, as between the rows above (\`.fam p\` resets it). */
.fam-card[data-prices] .fam-done-h { margin-top: 0; padding: 16px 0 4px; }
.fam-sp-nav-row:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.fam-sp-nav-t { grid-column: 1; font-size: var(--hb-type-body); font-weight: 600; }
.fam-sp-nav-sub { grid-column: 1; grid-row: 2; color: var(--hb-t2); font-size: var(--hb-type-caption); }
.fam-sp-nav-chev { grid-column: 2; grid-row: 1 / 3; color: var(--hb-t2); opacity: .7; transition: transform .2s; }
.fam-sp-nav-row[aria-expanded=true] .fam-sp-nav-chev { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .fam-sp-nav-chev { transition: none; } }
.fam-totals .fam-totals-list { list-style: none; margin: 0; padding: 0 0 10px; display: flex; flex-direction: column; }
.fam-totals-list li { display: grid; grid-template-columns: 1fr auto; column-gap: 8px; padding: 8px 0; border-top: 1px solid var(--hb-edge); }
.fam-totals-shop { font-weight: 600; }
.fam-totals-sum { font-variant-numeric: tabular-nums; font-weight: 650; text-align: right; }
.fam-totals-note { grid-column: 1 / -1; color: var(--hb-t2); font-size: var(--hb-type-caption); }
.fam-receipt-h:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: -2px; }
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
