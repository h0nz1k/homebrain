import { useEffect, useMemo, useRef, useId, useState } from 'react';
import { navigatePanel, navigateUp, type ModuleViewProps } from '@homebrain/ha-client';
import { viewerStyles } from '@homebrain/catalogue-media';
import {
  EVENT_LABELS,
  errorText,
  getCoffeeApi,
  operationId,
  type DetailData,
  type Write,
} from './api.js';
import {
  CoffeeCard,
  CoffeeDetail,
  ExpiryTag,
  type Feedback,
  type OpenPackage,
} from './components.js';
import {
  EMPTY_FILTERS,
  EXPIRY,
  FORMS,
  catalogue,
  expiryStatus,
  firstPackage,
  kindCount,
  missingDates,
  packageCount,
  urgentReason,
  type Coffee,
  type CoffeePackage,
  type Filters,
  type Sort,
} from './domain.js';
import {
  CoffeeForm,
  CoffeeSheet,
  PACKAGE_TITLES,
  PackageForm,
  type PackageFormMode,
} from './forms.js';
import { CoffeeMakerStrip } from './CoffeeMakerStrip.js';
import { coffeeStyles } from './styles.js';

type Overlay =
  | { type: 'add' | 'edit' }
  | { type: 'package'; mode: PackageFormMode; coffee: Coffee; pkg?: CoffeePackage };

const SORTS: Record<Sort, string> = {
  urgent: 'Vypít dřív',
  name: 'Název A–Z',
  intensity: 'Síla',
  rating: 'Hodnocení',
  purchase: 'Poslední nákup',
};

function FiltersBar({
  filters,
  patch,
  sort,
  setSort,
}: {
  filters: Filters;
  patch: (changes: Partial<Filters>) => void;
  sort: Sort;
  setSort: (sort: Sort) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const hintId = useId();
  const count =
    Number(filters.inStock) +
    Number(filters.favourite) +
    Number(Boolean(filters.form)) +
    Number(Boolean(filters.expiry)) +
    Number(filters.missing) +
    Number(filters.archived);
  return (
    <div className="cf-toolbar">
      <div className="cf-toolbar-main">
        <label className="cf-search">
          <span className="cf-visually-hidden">Hledat kávu</span>
          <input
            type="search"
            placeholder="Hledat kávu"
            value={filters.search}
            onChange={(e) => patch({ search: e.target.value })}
          />
        </label>
        <label className="cf-sort">
          Řadit podle
          <select
            value={sort}
            aria-describedby={sort === 'urgent' ? hintId : undefined}
            onChange={(e) => setSort(e.target.value as Sort)}
          >
            {Object.entries(SORTS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          Filtry{count ? ` (${count})` : ''}
        </button>
        {sort === 'urgent' && (
          <p className="cf-hint cf-sort-hint" id={hintId}>
            Nejdřív prošlé a brzy končící, pak otevřené.
          </p>
        )}
      </div>
      {expanded && (
        <div className="cf-filters">
          {(
            [
              ['inStock', 'Skladem'],
              ['favourite', 'Oblíbené'],
              ['missing', 'Datum chybí'],
              ['archived', 'Archiv'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="cf-check">
              <input
                type="checkbox"
                checked={filters[key]}
                onChange={(e) => patch({ [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
          <label>
            Forma
            <select
              value={filters.form}
              onChange={(e) => patch({ form: e.target.value as Filters['form'] })}
            >
              <option value="">Všechny</option>
              {Object.entries(FORMS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trvanlivost
            <select
              value={filters.expiry}
              onChange={(e) => patch({ expiry: e.target.value as Filters['expiry'] })}
            >
              <option value="">Všechny</option>
              {Object.entries(EXPIRY).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {count > 0 && (
            <button
              type="button"
              onClick={() => patch({ ...EMPTY_FILTERS, search: filters.search })}
            >
              Zrušit filtry
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** HomeBrain panel for tracking coffee kinds, physical bags and shared ratings. */
export function CoffeeView(props: ModuleViewProps) {
  const api = useMemo(() => getCoffeeApi(props.connection), [props.connection]);
  const [inventory, setInventory] = useState<{ coffees: Coffee[]; today: string }>();
  const [loadError, setLoadError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [reload, setReload] = useState(0);
  const [localId, setLocalId] = useState<string>();
  const [data, setData] = useState<DetailData>();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>('urgent');
  const [overlay, setOverlay] = useState<Overlay>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const lock = useRef(false);
  const pendingRequest = useRef<{ key: string; id: string } | null>(null);
  const selectedId = props.route ? props.route.path.split('/').filter(Boolean)[0] : localId;
  const today = inventory?.today ?? '';
  const writable =
    !props.session ||
    props.session.modules?.coffee === 'write' ||
    props.session.modules?.coffee === 'full';
  const canLoad = !props.kiosk;
  const coffees = inventory?.coffees ?? [];
  const selected = coffees.find((coffee) => coffee.id === selectedId);
  const matchingData = data?.coffee.id === selectedId ? data : undefined;

  useEffect(() => {
    if (!api || !canLoad) return;
    let active = true;
    void api.list().then(
      (result) => {
        if (active) {
          setInventory(result);
          setLoadError('');
        }
      },
      (error: unknown) => {
        if (active) setLoadError(errorText(error));
      },
    );
    return () => {
      active = false;
    };
  }, [api, canLoad, reload]);

  useEffect(() => {
    if (!api || !selectedId || !canLoad) return;
    let active = true;
    void api.get(selectedId).then(
      (result) => {
        if (active) {
          setData(result);
          setDetailError('');
        }
      },
      (error: unknown) => {
        if (active) setDetailError(errorText(error));
      },
    );
    return () => {
      active = false;
    };
  }, [api, selectedId, canLoad]);

  function open(id: string) {
    setFeedback(undefined);
    setDetailError('');
    if (props.route) navigatePanel(`/coffee/${encodeURIComponent(id)}`);
    else setLocalId(id);
  }

  function back() {
    setFeedback(undefined);
    if (props.route) navigateUp('/coffee');
    else setLocalId(undefined);
  }

  const onPackage: OpenPackage = (mode, coffee, pkg) => {
    setFeedback(undefined);
    setOverlay({ type: 'package', mode, coffee, pkg });
  };

  function close() {
    setOverlay(undefined);
    setFeedback((previous) => (previous?.error ? undefined : previous));
  }

  async function save(input: Write, message?: string) {
    if (!api || lock.current || !writable) return false;
    lock.current = true;
    setBusy(true);
    setFeedback(undefined);
    const key = JSON.stringify(input);
    const id = pendingRequest.current?.key === key ? pendingRequest.current.id : operationId();
    pendingRequest.current = { key, id };
    try {
      const result = await api.write(input, id);
      pendingRequest.current = null;
      const coffee = result.coffee;
      setInventory(
        (current) =>
          current && {
            ...current,
            coffees: current.coffees.some((item) => item.id === coffee.id)
              ? current.coffees.map((item) => (item.id === coffee.id ? coffee : item))
              : [...current.coffees, coffee],
          },
      );
      let undo: Write | undefined;
      if (input.action === 'open_package' || input.action === 'finish_package') {
        undo = {
          action: 'undo',
          coffee_id: input.coffee_id,
          package_id: input.package_id,
          event_id: result.eventId,
        };
      }
      setFeedback({ text: message ?? `${EVENT_LABELS[input.action]}.`, undo });
      if (selectedId === coffee.id) {
        try {
          const detail = await api.get(coffee.id);
          setData(detail);
          setDetailError('');
        } catch (error) {
          setDetailError(errorText(error));
        }
      }
      return true;
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'DUPLICATE_COFFEE'
      ) {
        setReload((n) => n + 1);
      }
      setFeedback({ error: true, text: errorText(error) });
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (!canLoad) return null;
  const visible = catalogue(coffees, filters, sort, today);
  const inStock = catalogue(coffees, { ...EMPTY_FILTERS, inStock: true }, 'urgent', today);
  const count = inStock.reduce(
    (n, coffee) => n + coffee.packages.filter((pkg) => pkg.state !== 'finished').length,
    0,
  );
  const missing = inStock.reduce((n, coffee) => n + missingDates(coffee).length, 0);
  const missingKinds = inStock.filter((coffee) => missingDates(coffee).length).length;
  const first = inStock[0];
  const urgent = first && firstPackage(first, today);
  const urgentStatus = urgent && expiryStatus(urgent, today);
  // The sheet edits the live record: a multi-bag date save can stay open after a partial failure.
  const packageOverlay =
    overlay?.type === 'package'
      ? (() => {
          const coffee = coffees.find((item) => item.id === overlay.coffee.id) ?? overlay.coffee;
          const pkg = coffee.packages.find((item) => item.id === overlay.pkg?.id) ?? overlay.pkg;
          return { ...overlay, coffee, pkg };
        })()
      : undefined;

  return (
    <section className="cf-page" aria-label="Katalog kávy">
      <style>{coffeeStyles + viewerStyles}</style>
      {!selectedId && <CoffeeMakerStrip {...props} />}
      {feedback && !overlay && (
        <div className="cf-feedback" role={feedback.error ? 'alert' : 'status'}>
          {feedback.text}
          {feedback.undo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => feedback.undo && void save(feedback.undo)}
            >
              Vrátit zpět
            </button>
          )}
        </div>
      )}
      {!api || loadError ? (
        <section className="cf-box cf-empty">
          <h1>Káva</h1>
          <p role="alert">{loadError || 'Připojení ke katalogu není k dispozici.'}</p>
          {api && (
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Zkusit znovu
            </button>
          )}
        </section>
      ) : !inventory ? (
        <p role="status">Načítám kávu…</p>
      ) : selectedId ? (
        <>
          {detailError && (
            <p role="alert" className="cf-error">
              {detailError}
            </p>
          )}
          {selected ? (
            <CoffeeDetail
              key={selected.id}
              coffee={selected}
              data={matchingData}
              {...{ today, busy, writable, onPackage, save }}
              onBack={back}
              onEdit={() => {
                setFeedback(undefined);
                setOverlay({ type: 'edit' });
              }}
            />
          ) : (
            <section className="cf-box cf-empty">
              <p>Káva v katalogu chybí.</p>
              <button type="button" onClick={back}>
                Zpět do katalogu
              </button>
            </section>
          )}
        </>
      ) : (
        <>
          <header className="cf-heading">
            <h1>Káva</h1>
            {writable && (
              <button
                type="button"
                className="cf-primary"
                disabled={busy}
                onClick={() => {
                  setFeedback(undefined);
                  setOverlay({ type: 'add' });
                }}
              >
                Přidat kávu
              </button>
            )}
          </header>
          <section className="cf-summary" aria-label="Přehled zásoby">
            <div className="cf-metric">
              <span>Zásoba</span>
              <strong>{packageCount(count)}</strong>
              <span>{kindCount(inStock.length)}</span>
            </div>
            <div className="cf-metric cf-metric-urgent">
              <span>Vypít dřív</span>
              {first && urgent ? (
                <>
                  <button type="button" onClick={() => open(first.id)}>
                    {first.name}
                  </button>
                  {urgentStatus === 'expired' || urgentStatus === 'soon' ? (
                    <ExpiryTag status={urgentStatus} text={urgentReason(urgent, today)} />
                  ) : (
                    <span>{urgentReason(urgent, today)}</span>
                  )}
                </>
              ) : (
                <strong>Bez zásoby</strong>
              )}
            </div>
            <button
              type="button"
              className="cf-metric cf-metric-button"
              aria-pressed={filters.missing}
              onClick={() =>
                setFilters((current) => ({ ...EMPTY_FILTERS, missing: !current.missing }))
              }
            >
              <span>Datum chybí</span>
              <strong>{packageCount(missing)}</strong>
              <span>
                {filters.missing
                  ? 'Zobrazit vše'
                  : missing
                    ? kindCount(missingKinds)
                    : 'Vše doplněno'}
              </span>
            </button>
          </section>
          <FiltersBar
            filters={filters}
            patch={(changes) => setFilters((current) => ({ ...current, ...changes }))}
            {...{ sort, setSort }}
          />
          {visible.length ? (
            <ul className="cf-cards">
              {visible.map((coffee) => (
                <CoffeeCard
                  key={coffee.id}
                  {...{ coffee, today, busy, writable, onPackage, save }}
                  onOpen={() => open(coffee.id)}
                />
              ))}
            </ul>
          ) : (
            <section className="cf-box cf-empty">
              <h2>{coffees.length ? 'Žádná odpovídající káva' : 'Katalog je prázdný'}</h2>
              {coffees.length ? (
                <button type="button" onClick={() => setFilters(EMPTY_FILTERS)}>
                  Zrušit filtry
                </button>
              ) : (
                <p>Přidejte první kávu a její balení.</p>
              )}
            </section>
          )}
        </>
      )}
      {overlay && api && (
        <CoffeeSheet
          title={
            packageOverlay
              ? PACKAGE_TITLES[packageOverlay.mode]
              : overlay.type === 'add'
                ? 'Přidat kávu'
                : 'Upravit kávu'
          }
          onClose={close}
          busy={busy}
        >
          {feedback?.error && (
            <p className="cf-error" role="alert">
              {feedback.text}
            </p>
          )}
          {packageOverlay ? (
            <PackageForm {...packageOverlay} {...{ today, busy, save }} onClose={close} />
          ) : (
            <CoffeeForm
              api={api}
              inventory={coffees}
              {...{ busy, save }}
              coffee={overlay.type === 'edit' ? selected : undefined}
              onClose={close}
            />
          )}
        </CoffeeSheet>
      )}
    </section>
  );
}

export default CoffeeView;
