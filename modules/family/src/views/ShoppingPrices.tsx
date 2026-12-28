/**
 * Nákupy (#288) inside the Family shopping card: last paid price and offers under each open
 * item, one-tap confirm / reject of the automatic match, repeat-purchase suggestions, shop
 * totals and the paged receipt history sheet. Shown only when `canSeeShopping` allows it; the
 * card works unchanged without it. It never edits receipts – import and delete stay admin WS.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useBackClosable } from '@homebrain/ha-client';
import { Button, Icon, NBSP, Sheet, Skeleton, czCount } from '@homebrain/ui';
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

/** One match a „Je to ono?“ question decides: the paid product or the shown offer. */
export interface MatchSubject {
  kind: 'product' | 'offer';
  name: string;
  input: Omit<ShoppingMatchInput, 'action'>;
}

/**
 * Splits the item's matches: `uncertain` ones get their own block that asks right away (the
 * product first – with both uncertain the offer is asked next time), `correctable` sure ones
 * are asked only after a tap on the caption. Confirmed matches are in neither list.
 */
export function matchSubjects(item: OverviewItem): {
  uncertain: MatchSubject[];
  correctable: MatchSubject[];
} {
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  const all: Array<[MatchSubject, string]> = [];
  if (last)
    all.push([
      {
        kind: 'product',
        name: last.name,
        input: { text: item.summary, product_id: last.product_id },
      },
      last.match,
    ]);
  if (offer)
    all.push([
      {
        kind: 'offer',
        name: offer.name,
        input: { text: item.summary, offer: { shop: offer.shop, name: offer.name } },
      },
      offer.match,
    ]);
  return {
    uncertain: all.filter(([, m]) => m === 'maybe').map(([s]) => s),
    correctable: all.filter(([, m]) => m === 'sure').map(([s]) => s),
  };
}

/**
 * One caption line of „ · “-joined parts. A part never breaks inside; the separator belongs to
 * the part after it and is clipped at a line start, so no line starts or ends with a lone „·“.
 */
function PriceLine({
  parts,
  tone,
  testId,
  trail,
}: {
  parts: Array<string | null | false | undefined>;
  tone?: string;
  testId?: string;
  trail?: ReactNode;
}) {
  const shown = parts.filter((p): p is string => !!p);
  return (
    <span className="fam-price-line" data-tone={tone} data-testid={testId}>
      <span className="fam-chunks">
        {shown.map((part, i) => (
          <span key={i} className="fam-chunk">
            {i > 0 && <span className="fam-sep"> · </span>}
            {part.replace(/ /g, NBSP)}
            {i === shown.length - 1 && trail}
          </span>
        ))}
      </span>
    </span>
  );
}

/** „Je to ono?“ with text Ano / Ne right under the caption it decides about. */
function MatchAsk({
  question,
  subject,
  summary,
  busy,
  onMatch,
}: {
  question: string;
  subject: MatchSubject;
  summary: string;
  busy: boolean;
  onMatch(input: ShoppingMatchInput): void;
}) {
  return (
    <p className="fam-ask" data-testid="family-shop-ask">
      <span className="fam-ask-q">{question}</span>
      <button
        type="button"
        className="fam-ask-btn"
        data-testid="family-shop-confirm"
        disabled={busy}
        aria-label={`Potvrdit, že „${summary}“ je ${subject.name}`}
        onClick={() => onMatch({ action: 'confirm', ...subject.input })}
      >
        Ano
      </button>
      <button
        type="button"
        className="fam-ask-btn"
        data-testid="family-shop-reject"
        disabled={busy}
        aria-label={`Není to ono: „${summary}“ není ${subject.name}`}
        onClick={() => onMatch({ action: 'reject', ...subject.input })}
      >
        Ne
      </button>
    </p>
  );
}

/**
 * Captions under one list item. Sure prices are a quiet block that opens a correction question
 * on tap (SHP-016); each uncertain match is its own neutral block that starts with „Možná“ and
 * asks „Je to ono?“ below. It only reports the answer – saving and reloading is the caller's.
 */
export function ItemPrice({
  item,
  busy,
  onMatch,
}: {
  item: OverviewItem;
  busy: boolean;
  onMatch(input: ShoppingMatchInput): void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const last = item.last_paid;
  const offer = bestOffer(item.offers);
  if (!last && !offer) return null;
  const { uncertain, correctable } = matchSubjects(item);
  const lastSure = last && last.match !== 'maybe';
  const offerSure = offer && offer.match !== 'maybe';
  const lastParts = last && [
    `Naposledy ${czk(last.paid_h)}`,
    shopName(last.shop),
    dayLabel(last.day),
  ];
  const offerParts = (prefix: string) =>
    offer && [
      `${prefix}${shopName(offer.shop)} ${czk(offer.price_h)}`,
      offerValidity(offer),
      offer.needs_card && 's kartou',
      item.offers.length > 1 && `+${item.offers.length - 1}`,
    ];
  const surePrefix = offer?.from ? 'Akce brzy: ' : 'Akce: ';
  const sureLabel = [lastSure && lastParts, offerSure && offerParts(surePrefix)]
    .map((parts) => (parts || []).filter(Boolean).join(', '))
    .filter(Boolean)
    .join('. ');
  const sureLines = (chevron: boolean) => (
    <>
      {lastSure && (
        <PriceLine parts={lastParts!} testId="family-shop-last" trail={chevron && <Chevron />} />
      )}
      {offerSure && (
        <PriceLine
          parts={offerParts(surePrefix)!}
          tone={offer.from ? 'upcoming' : 'offer'}
          testId="family-shop-offer"
          trail={chevron && !lastSure && <Chevron />}
        />
      )}
    </>
  );
  const answer = (input: ShoppingMatchInput) => {
    setOpen(false);
    toggle.current?.focus();
    onMatch(input);
  };
  return (
    <div className="fam-price" data-testid="family-shop-price">
      {(lastSure || offerSure) &&
        (correctable.length ? (
          <button
            ref={toggle}
            type="button"
            className="fam-price-lines fam-price-toggle"
            aria-expanded={open}
            aria-controls={id}
            aria-label={`${sureLabel}. Zkontrolovat párování`}
            data-testid="family-shop-correct"
            onClick={() => setOpen((v) => !v)}
          >
            {sureLines(true)}
          </button>
        ) : (
          <p className="fam-price-lines">{sureLines(false)}</p>
        ))}
      {correctable.length > 0 && (
        <div id={id} className="fam-asks" hidden={!open}>
          {open &&
            correctable.map((subject) => (
              <MatchAsk
                key={subject.kind}
                question={
                  correctable.length > 1
                    ? `${subject.kind === 'product' ? 'Cena' : 'Akce'}: je to „${subject.name}“?`
                    : `Je to „${subject.name}“?`
                }
                subject={subject}
                summary={item.summary}
                busy={busy}
                onMatch={answer}
              />
            ))}
        </div>
      )}
      {uncertain.map((subject, i) => (
        <div
          key={subject.kind}
          className="fam-price-lines fam-maybe"
          data-testid="family-shop-maybe"
        >
          <span className="fam-price-line">
            {subject.kind === 'product' ? 'Možná: ' : 'Možná akce: '}
            {subject.name}
          </span>
          {subject.kind === 'product' ? (
            <PriceLine parts={lastParts!} tone="maybe" testId="family-shop-last" />
          ) : (
            <PriceLine parts={offerParts('')!} tone="maybe" testId="family-shop-offer" />
          )}
          {i === 0 && (
            <MatchAsk
              question="Je to ono?"
              subject={subject}
              summary={item.summary}
              busy={busy}
              onMatch={onMatch}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Small muted chevron after the first sure caption line: marks the block as tappable. */
function Chevron() {
  return <Icon name="chevron" size={12} className="fam-price-chev" />;
}

/** Repeat purchases that are probably due under one „Návrhy“ heading; „+“ adds the name. */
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
      <ul
        className="fam-items fam-suggest"
        aria-labelledby={heading}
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
              <span>{s.name}</span>
              <p className="fam-price-lines">
                <PriceLine parts={suggestionHint(s).split(' · ')} />
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Expandable per-shop sums of the open list (offers first, else the last price there). The
 * header says „Nejlevněji“ only when the first shop prices every item; otherwise it names the
 * coverage, because a lower sum with missing items is not the cheapest.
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
        className="fam-totals-h"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        data-testid="family-shop-totals-toggle"
      >
        <span className="fam-totals-title">Porovnání obchodů</span>
        <span className="fam-totals-best" data-testid="family-shop-totals-best">
          {best.missing
            ? `${shopName(best.shop)} ${czk(best.sum_h)} · ${best.priced} z ${count} ${count === 1 ? 'položky' : 'položek'}`
            : `Nejlevněji ${shopName(best.shop)} ${czk(best.sum_h)}`}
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

/** Prices, match questions and history styles (44 px targets, readable at 360 px). */
export const shoppingStyles = `
.fam-shop-body { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 6px 0 0; }
.fam-shop-body:not(:has(.fam-price-lines)) { padding-bottom: 6px; }
.fam:not([data-kiosk]) .fam-item:not([data-done]) .fam-shop-name { font-weight: 600; }
.fam-price { display: flex; flex-direction: column; }
/* Every caption block keeps the same 2 px under the name, with or without a toggle. */
.fam-item .fam-price-lines { flex: none; min-width: 0; display: flex; flex-direction: column; gap: 1px; margin: 0; padding: 2px 0 6px; }
.fam-item .fam-price-line, .fam-item .fam-totals-best { flex: none; color: var(--hb-t2); font-size: var(--hb-type-caption); line-height: 1.35; text-decoration: none; }
.fam-item .fam-price-line { display: block; overflow: hidden; }
/* Separators sit in a 0.9em slot before their part and are clipped off at a line start. */
.fam-item .fam-chunks { flex: none; display: flex; flex-wrap: wrap; margin-left: -.9em; }
.fam-item .fam-chunk { flex: none; max-width: 100%; overflow-wrap: anywhere; }
.fam-item .fam-chunk:first-child { padding-left: .9em; }
.fam-item .fam-chunk:has(.fam-price-chev) { white-space: nowrap; }
.fam-item .fam-sep { flex: none; display: inline-block; width: .9em; text-align: center; }
.fam-item .fam-price-line[data-tone='offer'] { color: var(--hb-ok, var(--hb-t1)); font-weight: 500; }
/* An offer that has not started yet must not read as a live (green) deal. */
.fam-item .fam-price-line[data-tone='upcoming'] { color: var(--hb-warn); font-weight: 500; }
/* The sure caption is a quiet button; its hit area reaches up under the name to 44 px. */
.fam-item .fam-price-toggle { position: relative; width: 100%; min-height: 44px; margin-top: -14px; padding-top: 16px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.fam-price-toggle:focus-visible { outline: none; }
.fam-price-toggle:focus-visible::after { content: ''; position: absolute; inset: 13px -4px 3px; border-radius: 6px; outline: 2px solid var(--hb-ac); pointer-events: none; }
.fam-item .fam-price-chev { display: inline-block; margin-left: 4px; vertical-align: -1px; opacity: .55; transform: rotate(90deg); transition: transform .2s; }
.fam-price-toggle[aria-expanded=true] .fam-price-chev { transform: rotate(-90deg); }
@media (hover: hover) { .fam-price-toggle:hover .fam-price-chev { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .fam-price-chev { transition: none; } }
.fam-item .fam-asks { flex: none; display: flex; flex-direction: column; padding-bottom: 6px; }
.fam-ask { display: flex; flex-wrap: wrap; align-items: center; column-gap: 2px; margin: 0; color: var(--hb-t2); font-size: var(--hb-type-caption); line-height: 1.35; }
.fam-item .fam-ask-q { flex: 0 1 auto; margin-right: 6px; }
/* Text answers: 44 × 44 hit area, a quieter 32 px pill inside. */
.fam-ask-btn { position: relative; isolation: isolate; min-width: 44px; height: 44px; margin-block: -6px; padding: 0 12px; border: 0; background: none; color: var(--hb-t1); font: inherit; font-weight: 600; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.fam-ask-btn::before { content: ''; position: absolute; inset: 6px 0; z-index: -1; border-radius: 8px; background: color-mix(in srgb, var(--hb-t1) 7%, transparent); }
.fam-ask-btn:hover::before { background: color-mix(in srgb, var(--hb-t1) 12%, transparent); }
.fam-ask-btn:focus-visible { outline: none; }
.fam-ask-btn:focus-visible::before { outline: 2px solid var(--hb-ac); }
.fam-ask-btn:disabled { opacity: .4; cursor: default; }
/* An uncertain match: its own neutral block, separated from the sure captions. */
.fam-item .fam-maybe .fam-price-line { color: var(--hb-t2); font-weight: 400; }
.fam-item .fam-maybe .fam-ask { margin-top: 2px; }
.fam-totals-h:focus-visible, .fam-receipt-h:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: -2px; }
.fam-suggest-h { margin: 18px 0 2px; color: var(--hb-t2); font-size: var(--hb-type-caption); font-weight: 600; }
.fam-suggest .fam-suggest-item:first-child { border-top: 0; }
.fam-suggest-item { border-top-style: dashed; }
.fam-suggest-add { border-style: dashed; color: var(--hb-t2); }
.fam-suggest-add svg { opacity: 1; }
.fam-shop-links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.fam-totals { margin-top: 10px; border-radius: 12px; background: color-mix(in srgb, var(--hb-t1) 5%, transparent); }
.fam-totals-h { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 8px; width: 100%; min-height: 44px; padding: 7px 12px; border: 0; background: none; color: var(--hb-t1); font: inherit; font-size: var(--hb-type-body); font-weight: 600; cursor: pointer; border-radius: 12px; text-align: left; }
.fam-totals-title { grid-row: 1; grid-column: 1; }
/* The best shop goes under the title, so „Nejlevněji …“ or the coverage fits at 360 px. */
.fam-totals-best { grid-row: 2; grid-column: 1; color: var(--hb-t2); font-weight: 500; font-size: var(--hb-type-caption); }
.fam-totals-chev { grid-row: 1 / 3; grid-column: 2; color: var(--hb-t2); transform: rotate(90deg); transition: transform .2s; }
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
