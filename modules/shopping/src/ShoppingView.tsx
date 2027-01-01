import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import {
  Button,
  Card,
  Chip,
  DietIcon,
  ErrorState,
  Icon,
  SearchField,
  Skeleton,
  SoyIcon,
  toast,
} from '@homebrain/ui';
import { listCoversUsual } from '@homebrain/module-family';
import {
  errorCode,
  getShoppingApi,
  type FrequentItem,
  type ListItem,
  type OfferRow as Offer,
  type OffersPage,
  type Sort,
  type View,
} from './api.js';
import {
  GROUP_TITLES,
  LEGEND,
  SOY_FREE_NOTE,
  VIEWS,
  fetchedLabel,
  listKey,
  leafletSummary,
  moreLabel,
  num,
  offers as offersLabel,
  products,
  searchPlaceholder,
  sourceName,
  zFor,
} from './format.js';
import { dayLabel } from '@homebrain/module-family';
import { OfferRow } from './OfferRow.js';
import { ShopName } from './ShopName.js';
import { ShopLogosContext, useShopLogos } from './shopLogos.js';
import { ShoppingList } from './ShoppingList.js';
import { shoppingStyles } from './styles.js';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 250;
const SORTS: Record<Sort, string> = {
  ending: 'Končí nejdřív',
  price: 'Nejlevnější',
  name: 'Podle názvu',
};

type Status = 'loading' | 'ready' | 'error' | 'noaccess';

/** Accent-insensitive key of an offer or list text (what „už na seznamu“ compares). */
const key = listKey;

function Leaflets({ page, now }: { page: OffersPage; now: Date }) {
  const stale = page.leaflets.some((l) => l.stale);
  return (
    <details className="sp-leaflets" data-tone={stale ? 'warn' : undefined}>
      <summary>
        <Icon name={stale ? 'alert' : 'calendar'} size={18} />
        <span>{leafletSummary(page.leaflets)}</span>
        <Icon name="chevron" size={16} />
      </summary>
      <ul>
        {page.leaflets.map((leaflet) => (
          <li key={leaflet.source}>
            <strong>{sourceName(leaflet)}</strong>
            <span>
              {leaflet.stale
                ? 'žádné platné akce'
                : `${offersLabel(leaflet.valid)}${leaflet.upcoming ? ` · ${num(leaflet.upcoming)} později` : ''}`}
              {' · načteno '}
              {fetchedLabel(leaflet.fetched_at, now)}
              {leaflet.valid_to &&
                ` · ${leaflet.stale ? 'poslední leták platil' : 'leták'} do ${dayLabel(leaflet.valid_to, now)}`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What the symbols mean; stands where they are: the diet group, a diet view, else the end. */
function Legend() {
  return (
    <p className="sp-legend">
      <span className="sp-legend-pair">
        <DietIcon diet="gluten_free" size={16} />
        bez lepku
      </span>
      {' / '}
      <span className="sp-legend-pair">
        <DietIcon diet="lactose_free" size={16} />
        bez laktózy
      </span>
      {' píše leták nebo název. '}
      <span className="sp-legend-pair">
        <span className="hb-diet-icon hb-diet-soy" aria-hidden="true">
          <SoyIcon size={16} />
        </span>
        obsahuje sóju
      </span>
      {`. ${LEGEND}`}
    </p>
  );
}

function Empty({
  view,
  text,
  page,
  onAll,
}: {
  view: View;
  text: string;
  page: OffersPage;
  onAll: () => void;
}) {
  if (page.offers_total === 0) {
    return (
      <div className="sp-empty" role="status">
        <h3>Teď tu nejsou žádné platné akce</h3>
        <p>Objeví se, až se načtou nové letáky.</p>
      </div>
    );
  }
  if (view === 'usual' && !page.has_receipts && !text) {
    return (
      <div className="sp-empty" role="status">
        <h3>Zatím bez účtenek</h3>
        <p>
          Tady uvidíš, co z toho, co kupujete, je v akci levněji než obvykle. Naplní se po importu
          účtenek.
        </p>
      </div>
    );
  }
  return (
    <div className="sp-empty" role="status">
      <h3>{text ? `Pro „${text}“ tu nic není` : 'V tomhle výběru teď nic není'}</h3>
      {view !== 'all' && (
        <>
          <p>Zkus to ve všech akcích.</p>
          <Button onClick={onAll}>Hledat ve všech akcích</Button>
        </>
      )}
      {view === 'all' && text && <p>Zkus jiné slovo nebo zruš výběr obchodu.</p>}
    </div>
  );
}

/** Rows split into the „Pro vás“ groups (one heading where the group changes). */
function groups(rows: Offer[]): Array<{ group: Offer['group']; rows: Offer[] }> {
  const out: Array<{ group: Offer['group']; rows: Offer[] }> = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.group === row.group) last.rows.push(row);
    else out.push({ group: row.group, rows: [row] });
  }
  return out;
}

/**
 * Nákupy page (#291, variant B): search, views with counts, shop chips and one result list
 * with „Načíst další“; the „Nákupní seznam“ beside it (desktop) or in a bottom bar (phone).
 *
 * Where it ends: everything shown comes from `homebrain/shopping/offers`; this view only
 * filters by asking again. Adding goes through `list/add` (+ `list/undo` from the toast);
 * ticking items off stays in Rodina. Diet symbols mean „labelled“, never „suitable“.
 */
export default function ShoppingView({ connection }: ModuleViewProps) {
  const api = useMemo(() => getShoppingApi(connection), [connection]);
  // Rows wait (briefly) for the logo manifest so they do not shift when it arrives (#303).
  const logos = useShopLogos();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>('for_you');
  const [shops, setShops] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('ending');
  const [page, setPage] = useState<OffersPage | null>(null);
  const [rows, setRows] = useState<Offer[]>([]);
  const [more, setMore] = useState(false);
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<{ available: boolean; items: ListItem[]; can_move: boolean }>({
    available: true,
    items: [],
    can_move: false,
  });
  const [highlight, setHighlight] = useState<string | null>(null);
  const [frequent, setFrequent] = useState<FrequentItem[]>([]);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const request = useRef(0);
  const [now] = useState(() => new Date());
  // Which request the shown page / failure belongs to: no setState in the effect body.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; status: Status } | null>(null);
  const requestKey = JSON.stringify([query, shops, view, sort, reload]);
  const status: Status = failure?.key === requestKey ? failure.status : page ? 'ready' : 'loading';
  const fetching = status === 'ready' && loadedKey !== requestKey;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    if (!api) return;
    const id = ++request.current;
    const key = JSON.stringify([query, shops, view, sort, reload]);
    api
      .offers({ text: query || undefined, shops, view, sort, page: 0, page_size: PAGE_SIZE })
      .then((result) => {
        if (id !== request.current) return;
        setPage(result);
        setRows(result.rows);
        setList(result.list);
        setLoadedKey(key);
        setFailure(null);
        void api.overview().then(
          (view) => {
            if (id !== request.current) return;
            setFrequent(view.frequent ?? []);
          },
          () => undefined,
        );
      })
      .catch((error: unknown) => {
        if (id !== request.current) return;
        setFailure({ key, status: errorCode(error) === 'unauthorized' ? 'noaccess' : 'error' });
      });
  }, [api, query, shops, view, sort, reload]);

  const loadMore = useCallback(() => {
    if (!api || !page) return;
    const id = request.current;
    setMore(true);
    api
      .offers({
        text: query || undefined,
        shops,
        view,
        sort,
        page: Math.floor(rows.length / PAGE_SIZE),
        page_size: PAGE_SIZE,
      })
      .then((result) => {
        if (id !== request.current) return;
        setRows((current) => {
          const seen = new Set(current.map((row) => row.id));
          return [...current, ...result.rows.filter((row) => !seen.has(row.id))];
        });
      })
      .catch(() => toast.error('Další akce se nepodařilo načíst', { id: 'shopping-more' }))
      .finally(() => setMore(false));
  }, [api, page, query, shops, view, sort, rows.length]);

  const onList = useMemo(
    () => new Set(list.items.filter((item) => !item.done).map((item) => key(item.summary))),
    [list.items],
  );

  const add = useCallback(
    async (offer: { id: number; name: string; diet: Offer['diet'] }) => {
      if (!api) return;
      setBusy((current) => new Set(current).add(offer.id));
      try {
        const added = await api.add(offer.name, offer.diet);
        setList((current) => ({
          ...current,
          items: [...current.items, { ...added, done: false }],
        }));
        if (added.uid) {
          setHighlight(added.uid);
          window.setTimeout(
            () => setHighlight((current) => (current === added.uid ? null : current)),
            2000,
          );
        }
        void api.overview().then((view) => setFrequent(view.frequent ?? []));
        const uid = added.uid;
        if (uid) {
          toast.undo(
            `Přidáno na seznam: ${added.summary}`,
            () => {
              api
                .undo(uid)
                .then(() => {
                  setList((current) => ({
                    ...current,
                    items: current.items.filter((item) => item.uid !== uid),
                  }));
                  void api.overview().then((view) => setFrequent(view.frequent ?? []));
                })
                .catch(() =>
                  toast.error('Položku už nejde vrátit – odeber ji v Rodině', {
                    id: 'shopping-undo',
                  }),
                );
            },
            { id: 'shopping-add' },
          );
        } else {
          toast.success(`Přidáno na seznam: ${added.summary}`, { id: 'shopping-add' });
        }
      } catch (error) {
        const code = errorCode(error);
        if (code === 'not_configured') setList((current) => ({ ...current, available: false }));
        toast.error(
          code === 'unauthorized'
            ? 'Na seznam tady přidávat nemůžeš'
            : 'Nákupní seznam je nedostupný – zkus to později',
          { id: 'shopping-add' },
        );
      } finally {
        setBusy((current) => {
          const next = new Set(current);
          next.delete(offer.id);
          return next;
        });
      }
    },
    [api],
  );

  const toggleShop = (shop: string) =>
    setShops((current) =>
      current.includes(shop) ? current.filter((s) => s !== shop) : [...current, shop],
    );

  const dietView = view === 'gluten_free' || view === 'lactose_free' || view === 'soy_free';
  const viewLabel = VIEWS.find((v) => v.id === view)!.label;
  const shown = rows.map((row) => ({ ...row, on_list: row.on_list || onList.has(key(row.name)) }));
  const ready = status === 'ready' && logos.ready;

  return (
    <ShopLogosContext value={logos.logos}>
      <div className="sp-page" data-testid="shopping">
        <style>{shoppingStyles}</style>
        <div className="sp-layout">
          <main className="sp-main" aria-labelledby="sp-title">
            <h1 id="sp-title" className="hb-sr-only">
              Nákupy
            </h1>
            {status === 'noaccess' ? (
              <div className="sp-empty" role="status">
                <h2>Akce z letáků vidí jen dospělí</h2>
                <p>Nákupní seznam najdeš v Rodině.</p>
              </div>
            ) : (
              <>
                <SearchField
                  value={text}
                  onChange={setText}
                  label="Hledat v akcích"
                  placeholder={searchPlaceholder(page?.offers_total ?? 0)}
                  className="sp-search"
                />
                <div className="sp-chips" role="group" aria-label="Výběr">
                  {VIEWS.map((v) => (
                    <Chip
                      key={v.id}
                      look="soft"
                      pressed={view === v.id}
                      onPress={() => setView(v.id)}
                    >
                      {(v.id === 'gluten_free' || v.id === 'lactose_free') && (
                        <DietIcon diet={v.id} />
                      )}
                      {v.id === 'soy_free' && (
                        <span className="hb-diet-icon" aria-hidden="true">
                          <SoyIcon crossed size={18} />
                        </span>
                      )}
                      {v.label}
                      {page && (
                        <span className="sp-chip-count">{num(page.counts.views[v.id])}</span>
                      )}
                    </Chip>
                  ))}
                </div>
                <div className="sp-sources">
                  {page && Object.keys(page.counts.shops).length > 1 && (
                    <div className="sp-chips" role="group" aria-label="Obchody">
                      {Object.entries(page.counts.shops).map(([shop, n]) => (
                        <Chip
                          key={shop}
                          look="soft"
                          pressed={shops.includes(shop)}
                          onPress={() => toggleShop(shop)}
                        >
                          <ShopName shop={shop} size="chip" />
                          <span className="sp-chip-count">{num(n)}</span>
                        </Chip>
                      ))}
                    </div>
                  )}
                  {page && <Leaflets page={page} now={now} />}
                </div>
                <div className="sp-results-head">
                  <h2>
                    {viewLabel}
                    {page && status === 'ready' && (
                      <span className="sp-total">
                        {view === 'all' ? offersLabel(page.total) : products(page.total)}
                      </span>
                    )}
                  </h2>
                  <label className="sp-sort">
                    <span>Řadit</span>
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                      {Object.entries(SORTS).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {(status === 'loading' || (status === 'ready' && !ready)) && (
                  <Skeleton lines={6} label="Načítám akce…" />
                )}
                {status === 'error' && (
                  <ErrorState
                    title="Akce se nepodařilo načíst"
                    onRetry={() => setReload((n) => n + 1)}
                  >
                    Zkontroluj spojení s Home Assistantem a zkus to znovu.
                  </ErrorState>
                )}
                {ready && page && view === 'soy_free' && (
                  <p className="sp-soy-note">{SOY_FREE_NOTE}</p>
                )}
                {ready && page && (
                  <>
                    {shown.length === 0 ? (
                      <Empty view={view} text={query} page={page} onAll={() => setView('all')} />
                    ) : (
                      <Card className="sp-results" aria-busy={fetching || undefined}>
                        {groups(shown).map((block, index) => (
                          <div className="sp-group" key={`${block.group}-${index}`}>
                            {block.group && (
                              <h3 className="sp-group-title">{GROUP_TITLES[block.group]}</h3>
                            )}
                            {(block.group === 'diet' || dietView) && <Legend />}
                            <ul className="sp-rows">
                              {block.rows.map((row) => (
                                <OfferRow
                                  key={row.id}
                                  offer={row}
                                  now={now}
                                  busy={busy.has(row.id)}
                                  listAvailable={list.available}
                                  onAdd={add}
                                />
                              ))}
                            </ul>
                          </div>
                        ))}
                      </Card>
                    )}
                    {!dietView && !shown.some((row) => row.group === 'diet') && <Legend />}
                    {rows.length < page.total && (
                      <div className="sp-more">
                        <p>
                          Zobrazeno {num(rows.length)} {zFor(page.total)} {num(page.total)}
                        </p>
                        <Button onClick={loadMore} loading={more}>
                          {moreLabel(page.total - rows.length, PAGE_SIZE)}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </main>
          {status !== 'noaccess' && (
            <ShoppingList
              items={list.items}
              available={list.available}
              canMove={list.can_move}
              highlight={highlight}
              frequent={frequent.filter(
                (row) =>
                  !list.items.some((item) => !item.done && listCoversUsual(item.summary, row.name)),
              )}
              busy={busy.size > 0}
              onAddUsual={(name) => void add({ id: -1, name, diet: [] })}
              handlers={{
                onAdd: async (summary) => {
                  if (!api) return null;
                  try {
                    const added = await api.add(summary, []);
                    setList((current) => ({
                      ...current,
                      items: [...current.items, { ...added, done: false }],
                    }));
                    if (added.uid) {
                      setHighlight(added.uid);
                      window.setTimeout(
                        () => setHighlight((current) => (current === added.uid ? null : current)),
                        2000,
                      );
                    }
                    return { ...added, done: false };
                  } catch {
                    return null;
                  }
                },
                onUpdate: async (uid, patch) => {
                  if (!api) return false;
                  try {
                    await api.update(uid, patch);
                    setList((current) => ({
                      ...current,
                      items: current.items.map((item) =>
                        item.uid === uid
                          ? {
                              ...item,
                              summary: patch.summary ?? item.summary,
                              done: patch.done ?? item.done,
                            }
                          : item,
                      ),
                    }));
                    return true;
                  } catch {
                    return false;
                  }
                },
                onRemove: async (uid) => {
                  if (!api) return false;
                  try {
                    await api.remove(uid);
                    setList((current) => ({
                      ...current,
                      items: current.items.filter((item) => item.uid !== uid),
                    }));
                    return true;
                  } catch {
                    return false;
                  }
                },
                onClearDone: async () => {
                  if (!api) return false;
                  try {
                    await api.clearDone();
                    setList((current) => ({
                      ...current,
                      items: current.items.filter((item) => !item.done),
                    }));
                    return true;
                  } catch {
                    return false;
                  }
                },
                onMove: async (uid, previousUid) => {
                  if (!api) return false;
                  try {
                    await api.move(uid, previousUid);
                    setList((current) => {
                      const items = [...current.items];
                      const from = items.findIndex((item) => item.uid === uid);
                      if (from < 0) return current;
                      const [moved] = items.splice(from, 1);
                      const dest = previousUid
                        ? items.findIndex((item) => item.uid === previousUid) + 1
                        : 0;
                      items.splice(dest, 0, moved!);
                      return { ...current, items };
                    });
                    return true;
                  } catch {
                    return false;
                  }
                },
              }}
            />
          )}
        </div>
      </div>
    </ShopLogosContext>
  );
}
