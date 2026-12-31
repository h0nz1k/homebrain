/**
 * Účtenky page (#296, variant B): list and detail for parents, plus warranties.
 *
 * Where it ends: filters ask the backend again; month sums come from `months`, never from
 * the loaded page. Saving happens only after Uložit. Child, kiosk and guest get a no-access
 * state. Phone Back closes the detail (`useBackClosable`).
 */
import { useBackClosable, type ModuleViewProps } from '@homebrain/ha-client';
import {
  Button,
  Chip,
  ConfirmDialog,
  ErrorState,
  Icon,
  SearchField,
  SegmentedControl,
  Skeleton,
} from '@homebrain/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddReceipt } from './AddReceipt.js';
import {
  errorCode,
  getReceiptsApi,
  type ReceiptDetail as Detail,
  type ReceiptsPage,
} from './api.js';
import {
  czk,
  dayNumber,
  itemLineTotal,
  monthAside,
  monthTitle,
  parsePriceFilter,
  shopName,
  unitPriceLabel,
  weekdayShort,
} from './format.js';
import { RcIcon } from './icons.js';
import { ReceiptDetail } from './ReceiptDetail.js';
import { ShopMark } from './ShopMark.js';
import { receiptsStyles } from './styles.js';
import { WarrantyPane, type WarrantySeed } from './WarrantyPane.js';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 250;
type Status = 'loading' | 'ready' | 'error' | 'noaccess';
type View = 'receipts' | 'warranties';

export default function ReceiptsView({ connection, fetchWithAuth }: ModuleViewProps) {
  const api = useMemo(() => getReceiptsApi(connection, fetchWithAuth), [connection, fetchWithAuth]);
  const [view, setView] = useState<View>('receipts');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [shops, setShops] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [priceFrom, setPriceFrom] = useState('');
  const [priceTo, setPriceTo] = useState('');
  const [onlyWarranty, setOnlyWarranty] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState<ReceiptsPage | null>(null);
  const [rows, setRows] = useState<ReceiptsPage['rows']>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [reload, setReload] = useState(0);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Detail | null>(null);
  const [removing, setRemoving] = useState<Detail | null>(null);
  const [watchSeed, setWatchSeed] = useState<WarrantySeed | null>(null);
  const [warrantyAdding, setWarrantyAdding] = useState(false);
  const [warrantyOpen, setWarrantyOpen] = useState(false);
  const pinned = useRef<string | null>(null);
  const [catalogShops, setCatalogShops] = useState<string[]>([]);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [detailReload, setDetailReload] = useState(0);
  const request = useRef(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; status: Status } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const filters = useMemo(
    () => ({
      text: query || undefined,
      shops: shops.length ? shops : undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      price_from_h: (() => {
        const parsed = parsePriceFilter(priceFrom);
        return parsed == null ? undefined : parsed;
      })(),
      price_to_h: (() => {
        const parsed = parsePriceFilter(priceTo);
        return parsed == null ? undefined : parsed;
      })(),
      only_warranty: onlyWarranty || undefined,
    }),
    [query, shops, dateFrom, dateTo, priceFrom, priceTo, onlyWarranty],
  );
  const requestKey = JSON.stringify([filters, reload]);
  const status: Status = failure?.key === requestKey ? failure.status : page ? 'ready' : 'loading';

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    const box = root.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setNarrow(box.clientWidth < 720));
    observer.observe(box);
    setNarrow(box.clientWidth < 720);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!api || view !== 'receipts') return;
    const id = ++request.current;
    const key = JSON.stringify([filters, reload]);
    api
      .receipts({ ...filters, page: 0, page_size: PAGE_SIZE })
      .then((result) => {
        if (id !== request.current) return;
        setPage(result);
        setRows(result.rows);
        setLoadedKey(key);
        setFailure(null);
        setMoreError(null);
        setCatalogShops((current) => {
          const next = new Set(current);
          for (const shop of result.shops) next.add(shop.shop);
          for (const shop of filters.shops ?? []) next.add(shop);
          return [...next].sort((a, b) => a.localeCompare(b, 'cs'));
        });
        setSelected((current) =>
          current && (result.rows.some((row) => row.id === current) || current === pinned.current)
            ? current
            : (result.rows[0]?.id ?? null),
        );
      })
      .catch((error: unknown) => {
        if (id !== request.current) return;
        setFailure({ key, status: errorCode(error) === 'unauthorized' ? 'noaccess' : 'error' });
      });
  }, [api, filters, reload, view]);

  const loadMore = useCallback(() => {
    if (!api || !page) return;
    const id = request.current;
    setMore(true);
    setMoreError(null);
    api
      .receipts({ ...filters, page: Math.floor(rows.length / PAGE_SIZE), page_size: PAGE_SIZE })
      .then((result) => {
        if (id !== request.current) return;
        setRows((current) => {
          const seen = new Set(current.map((row) => row.id));
          return [...current, ...result.rows.filter((row) => !seen.has(row.id))];
        });
      })
      .catch(() => {
        if (id !== request.current) return;
        setMoreError('Další účtenky se nepodařilo načíst – zkusit znovu');
      })
      .finally(() => setMore(false));
  }, [api, page, filters, rows.length]);

  useBackClosable(() => setPhoneOpen(false), narrow && phoneOpen && view === 'receipts');

  const openReceipt = (id: string) => {
    pinned.current = id;
    setSelected(id);
    setPhoneOpen(true);
    setWarrantyOpen(false);
    setView('receipts');
  };
  const phoneDetail =
    narrow &&
    ((view === 'receipts' && phoneOpen && !!selected) || (view === 'warranties' && warrantyOpen));

  const grouped = groupByMonth(rows);
  const chipShops = [...new Set([...catalogShops, ...shops])].sort((a, b) =>
    a.localeCompare(b, 'cs'),
  );
  const filtersOn = !!(dateFrom || dateTo || priceFrom || priceTo);
  const priceFromInvalid = parsePriceFilter(priceFrom) === null;
  const priceToInvalid = parsePriceFilter(priceTo) === null;

  const listBody = () => {
    if (status === 'loading') return <Skeleton lines={6} label="Načítám účtenky…" />;
    if (status === 'error' || !page) {
      return (
        <ErrorState title="Účtenky se nepodařilo načíst" onRetry={() => setReload((n) => n + 1)}>
          Zkontroluj spojení s Home Assistantem a zkus to znovu.
        </ErrorState>
      );
    }
    if (rows.length === 0) {
      const nothing = page.total === 0 && !query && shops.length === 0 && !dateFrom && !dateTo;
      return (
        <div className="rc-empty" role="status">
          <h3>{nothing ? 'Zatím žádné účtenky' : 'Nic nevyhovuje hledání'}</h3>
          <p>
            {query
              ? 'Zkuste jiné slovo nebo zrušte filtry.'
              : 'Přidejte první účtenku fotkou nebo ručně.'}
          </p>
          {nothing && (
            <Button
              variant="primary"
              contrast="high"
              icon={<Icon name="plus" size={18} />}
              onClick={() => setAdding(true)}
            >
              Přidat první účtenku
            </Button>
          )}
        </div>
      );
    }
    return (
      <>
        {grouped.map((group) => {
          const summary = page.months.find((month) => month.month === group.month);
          return (
            <section key={group.month} className="rc-list">
              <div className="rc-month rc-month-head">
                <h3>{monthTitle(group.month)}</h3>
                {summary && <span data-testid="rc-summary">{monthAside(summary)}</span>}
              </div>
              <ul className="rc-rows">
                {group.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="rc-row"
                      data-testid="rc-row"
                      aria-current={!narrow && selected === row.id ? 'true' : undefined}
                      onClick={() => {
                        setSelected(row.id);
                        setPhoneOpen(true);
                      }}
                    >
                      <span className="rc-day">
                        <b>{dayNumber(row.day)}</b>
                        <span>{weekdayShort(row.day)}</span>
                      </span>
                      <ShopMark shop={row.shop} size={32} />
                      <span className="rc-row-main">
                        <b className="rc-row-shop">{shopName(row.shop) || 'Bez obchodu'}</b>
                        {(row.store || row.has_warranty) && (
                          <span className="rc-row-sub">
                            {row.store && <span className="rc-store">{row.store}</span>}
                            {row.has_warranty && (
                              <span className="rc-war">
                                <RcIcon name="shield" size={14} />
                                Záruka
                              </span>
                            )}
                          </span>
                        )}
                        {row.matched.map((match) => (
                          <span className="rc-matched" key={`${match.position}-${match.name}`}>
                            {match.name}
                            {match.paid_h != null ? ` · ${unitPriceLabel(match.paid_h, 'ks')}` : ''}
                          </span>
                        ))}
                      </span>
                      <span className="rc-price">{czk(row.total_h)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {rows.length < page.total && (
          <div className="rc-more">
            <Button onClick={loadMore} loading={more}>
              Načíst další
            </Button>
            {moreError && (
              <p className="rc-error" role="alert">
                {moreError}
              </p>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div
      className="rc-page"
      data-testid="receipts"
      data-phone-detail={phoneDetail ? 'open' : 'closed'}
      ref={root}
    >
      <style>{receiptsStyles}</style>
      <main className="rc-main" aria-labelledby="rc-title">
        <header className="rc-bar">
          <div className="rc-title">
            <h1 id="rc-title">Účtenky</h1>
            <span className="rc-badge">
              <Icon name="lock" size={14} /> Rodiče
            </span>
          </div>
          <SegmentedControl
            className="rc-tabs"
            label="Pohled"
            hideLabel
            value={view}
            onChange={setView}
            options={[
              ['receipts', 'Účtenky'],
              ['warranties', 'Záruky'],
            ]}
          />
          {status !== 'noaccess' && (
            <Button
              variant="primary"
              contrast="high"
              className="rc-add"
              icon={<Icon name="plus" size={18} />}
              onClick={() => (view === 'receipts' ? setAdding(true) : setWarrantyAdding(true))}
            >
              <span className="rc-add-label">
                {view === 'receipts' ? 'Přidat účtenku' : 'Přidat záruku'}
              </span>
            </Button>
          )}
        </header>
        {status === 'noaccess' ? (
          <div className="rc-empty" role="status" data-testid="rc-noaccess">
            <h2>Účtenky vidí jen rodiče</h2>
            <p>Dítě, kiosk a host sem nemají přístup.</p>
          </div>
        ) : view === 'warranties' && api ? (
          <WarrantyPane
            key={watchSeed ? `${watchSeed.receipt_id}-${watchSeed.line_name ?? ''}` : 'list'}
            api={api}
            seed={watchSeed}
            onConsumedSeed={() => setWatchSeed(null)}
            narrow={narrow}
            adding={warrantyAdding}
            onAdding={setWarrantyAdding}
            phoneOpen={warrantyOpen}
            onPhoneOpen={setWarrantyOpen}
            onOpenReceipt={openReceipt}
          />
        ) : (
          <div
            className="rc-split"
            data-detail={narrow && phoneOpen && selected && status === 'ready' ? 'open' : 'closed'}
            aria-busy={(status === 'ready' && loadedKey !== requestKey) || undefined}
          >
            <div className="rc-list-pane">
              <div className="rc-tools">
                <SearchField
                  value={text}
                  onChange={setText}
                  label="Hledat zboží nebo obchod"
                  placeholder="Hledat zboží nebo obchod"
                  className="rc-search"
                />
                <button
                  type="button"
                  className="rc-tool"
                  aria-expanded={filtersOpen}
                  aria-controls="rc-filter-fields"
                  data-on={filtersOn || undefined}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  <RcIcon name="filter" size={18} />
                  <span>Filtry</span>
                </button>
              </div>
              {filtersOpen && (
                <div className="rc-filters" id="rc-filter-fields">
                  <div className="rc-filter-fields">
                    <label>
                      Od
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                      />
                    </label>
                    <label>
                      Do
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                      />
                    </label>
                    <label>
                      Cena od (Kč)
                      <input
                        inputMode="decimal"
                        value={priceFrom}
                        onChange={(e) => setPriceFrom(e.target.value)}
                      />
                    </label>
                    <label>
                      Cena do (Kč)
                      <input
                        inputMode="decimal"
                        value={priceTo}
                        onChange={(e) => setPriceTo(e.target.value)}
                      />
                    </label>
                  </div>
                  {(priceFromInvalid || priceToInvalid) && (
                    <p className="rc-error" role="alert">
                      Zadejte platnou částku
                    </p>
                  )}
                </div>
              )}
              {(chipShops.length > 0 || onlyWarranty) && (
                <div className="rc-chips" role="group" aria-label="Obchody a záruka">
                  {chipShops.map((shop) => (
                    <Chip
                      key={shop}
                      className="rc-chip"
                      look="soft"
                      icon={
                        shops.includes(shop) ? (
                          <Icon name="check" size={16} />
                        ) : (
                          <ShopMark shop={shop} size={24} />
                        )
                      }
                      pressed={shops.includes(shop)}
                      data-shop={shopName(shop)}
                      onPress={() =>
                        setShops((current) =>
                          current.includes(shop)
                            ? current.filter((s) => s !== shop)
                            : [...current, shop],
                        )
                      }
                    >
                      {shopName(shop)}
                    </Chip>
                  ))}
                  <Chip
                    className="rc-filter-chip"
                    look="soft"
                    icon={<RcIcon name="shield" size={16} />}
                    pressed={onlyWarranty}
                    onPress={() => setOnlyWarranty((v) => !v)}
                  >
                    Jen se zárukou
                  </Chip>
                </div>
              )}
              {listBody()}
            </div>
            {status === 'ready' && page && rows.length > 0 && (
              <div className="rc-detail-pane">
                {selected && api ? (
                  <ReceiptDetail
                    api={api}
                    receiptId={selected}
                    phone={narrow}
                    reloadToken={detailReload}
                    onBack={() => setPhoneOpen(false)}
                    onEdit={setEditing}
                    onDelete={setRemoving}
                    onWatch={(detail, lineName) => {
                      const line = lineName
                        ? detail.items.find((item) => item.name === lineName)
                        : undefined;
                      setWatchSeed({
                        receipt_id: detail.id,
                        line_name: lineName,
                        shop: detail.shop,
                        bought_on: detail.day,
                        price_h: line ? itemLineTotal(line) : detail.total_h,
                      });
                      setWarrantyAdding(true);
                      setView('warranties');
                    }}
                  />
                ) : (
                  <div className="rc-empty" role="status">
                    <h3>Nic není vybrané</h3>
                    <p>Vyberte účtenku v seznamu.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
      {api && (adding || editing) && (
        <AddReceipt
          key={editing?.id ?? 'new'}
          api={api}
          open
          editing={editing}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={(id) => {
            setAdding(false);
            setEditing(null);
            setSelected(id);
            setReload((n) => n + 1);
            setDetailReload((n) => n + 1);
          }}
        />
      )}
      {removing && api && (
        <ConfirmDialog
          title="Smazat účtenku?"
          confirmLabel="Smazat"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.remove(removing.id);
            setSelected(null);
            setPhoneOpen(false);
            setReload((n) => n + 1);
          }}
        >
          Smaže se jen ruční účtenka a její fotky. Záruky zůstanou.
        </ConfirmDialog>
      )}
    </div>
  );
}

function groupByMonth(rows: ReceiptsPage['rows']) {
  const groups: Array<{ month: string; rows: ReceiptsPage['rows'] }> = [];
  for (const row of rows) {
    const month = row.day.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.rows.push(row);
    else groups.push({ month, rows: [row] });
  }
  return groups;
}
