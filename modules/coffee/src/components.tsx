import { useId, useRef, useState, type FormEvent } from 'react';
import { LabelViewer, preparePhoto } from '@homebrain/catalogue-media';
import { Icon, Rating, RatingInput, formatRating, type IconName } from '@homebrain/ui';
import { EVENT_LABELS, errorText, type CoffeeEvent, type DetailData, type Write } from './api.js';
import {
  EXPIRY,
  FORMS,
  ROAST_LEVEL_MAX,
  SPECIES,
  STATES,
  TASTE_LABELS,
  TASTE_SOURCES,
  displayDate,
  expiryStatus,
  firstPackage,
  missingDateNote,
  missingDates,
  money,
  number,
  openedHint,
  pricePer100,
  stockLabel,
  type Coffee,
  type CoffeePackage,
  type Expiry,
} from './domain.js';
import { UNKNOWN, type PackageFormMode, type Save } from './forms.js';

export type OpenPackage = (mode: PackageFormMode, coffee: Coffee, pkg?: CoffeePackage) => void;

const STATUS_ICONS: Record<Expiry, string> = { expired: '!', soon: '◷', ok: '✓', unknown: '–' };

/** A readable expiry label for the package's quality date; `text` replaces the general wording. */
export function ExpiryTag({ status, text = EXPIRY[status] }: { status: Expiry; text?: string }) {
  return (
    <span className="cf-tag" data-expiry={status}>
      <span aria-hidden="true">{STATUS_ICONS[status]}</span> {text}
    </span>
  );
}

/** Show the selected photo variant, with a studio tile for a sourced product shot. */
export function PackArt({ coffee, full = false }: { coffee: Coffee; full?: boolean }) {
  const product = Boolean(coffee.image?.sourceUrl);
  const src = full ? (coffee.image?.fullUrl ?? coffee.image?.url) : coffee.image?.url;
  return (
    <span
      className="cf-art"
      data-form={coffee.form ?? undefined}
      data-product={product || undefined}
    >
      {src ? (
        <>
          {!product && <img className="cf-art-backdrop" src={src} alt="" aria-hidden="true" />}
          <img
            key={src}
            className={product ? undefined : 'cf-art-photo'}
            src={src}
            alt=""
            onLoad={
              product
                ? ({ currentTarget: img }) => {
                    const ratio = Math.max(1, window.devicePixelRatio || 1);
                    img.style.setProperty('--cf-natural-width', `${img.naturalWidth / ratio}px`);
                    img.style.setProperty('--cf-natural-height', `${img.naturalHeight / ratio}px`);
                  }
                : undefined
            }
          />
        </>
      ) : (
        <svg viewBox="0 0 168 160" aria-hidden="true">
          <ellipse cx="84" cy="142" rx="50" ry="7" fill="#65412d" opacity=".15" />
          {coffee.form === 'capsules' ? (
            <>
              <path d="M56 60h56l-8 61H64Z" fill="#8576a0" />
              <ellipse cx="84" cy="60" rx="39" ry="10" fill="#a396bd" />
              <path d="M64 71h39l-5 37H70Z" fill="#dacee7" />
            </>
          ) : coffee.form === 'instant' ? (
            <>
              <rect x="53" y="52" width="62" height="82" rx="14" fill="#8d694a" />
              <rect x="51" y="40" width="66" height="20" rx="5" fill="#594835" />
              <rect x="57" y="78" width="54" height="38" rx="5" fill="#e1c5a0" />
            </>
          ) : (
            <>
              <path
                d="M49 32h70l9 96q1 10-10 10H50q-11 0-10-10Z"
                fill={coffee.form === 'ground' ? '#a65742' : '#527b67'}
              />
              <path d="M49 32h70v12H49Z" fill={coffee.form === 'ground' ? '#783d30' : '#365647'} />
              <path d="M54 68q0-5 5-5h50q5 0 5 5v38q0 5-5 5H59q-5 0-5-5Z" fill="#f3e5cb" />
              <ellipse cx="84" cy="87" rx="9" ry="13" transform="rotate(32 84 87)" fill="#8d5b41" />
              <path d="M89 77q-10 8-10 20" fill="none" stroke="#f3e5cb" strokeWidth="2" />
            </>
          )}
        </svg>
      )}
    </span>
  );
}

/** Identity, rating and the four main taste scales, then stock and expiry with its date and the missing-date action. */
export function CoffeeCard({
  coffee,
  today,
  busy,
  writable,
  onOpen,
  onPackage,
  save,
}: {
  coffee: Coffee;
  today: string;
  busy: boolean;
  writable: boolean;
  onOpen: () => void;
  onPackage: OpenPackage;
  save: Save;
}) {
  const first = firstPackage(coffee, today);
  const expiry = first && expiryStatus(first, today);
  const missing = missingDates(coffee)[0];
  const dates = [
    first?.bestBefore && `Do ${displayDate(first.bestBefore)}`,
    first?.state === 'opened' && first.openedOn && `Otevřeno ${displayDate(first.openedOn)}`,
    missingDateNote(coffee),
  ].filter((text): text is string => Boolean(text));
  const canFillDate = writable && missing;
  const ratingId = useId();
  const tasteId = useId();
  const hasTaste = CARD_TASTES.some(([field]) => coffee[field] != null);
  const describedBy = [coffee.rating == null ? null : ratingId, hasTaste ? tasteId : null]
    .filter(Boolean)
    .join(' ');
  return (
    <li className="cf-card">
      <button
        className="cf-card-main"
        type="button"
        onClick={onOpen}
        aria-label={coffee.name}
        aria-describedby={describedBy || undefined}
      >
        <PackArt coffee={coffee} />
        <span className="cf-card-copy">
          <strong className="cf-name">{coffee.name}</strong>
          <span className="cf-card-brand">
            <span className="cf-muted">{coffee.brand ?? UNKNOWN}</span>
          </span>
          <Rating id={ratingId} value={coffee.rating} showValue emptyText="Bez hodnocení" />
          {hasTaste && <TasteScale coffee={coffee} rows={CARD_TASTES} id={tasteId} />}
          {first && <span className="cf-stock">{stockLabel(coffee)}</span>}
        </span>
      </button>
      {writable && (
        <button
          className="cf-heart"
          type="button"
          aria-pressed={coffee.favourite}
          aria-label={
            coffee.favourite
              ? `Odebrat z oblíbených: ${coffee.name}`
              : `Přidat do oblíbených: ${coffee.name}`
          }
          disabled={busy}
          onClick={() =>
            void save(
              { action: 'update', coffee_id: coffee.id, changes: { favourite: !coffee.favourite } },
              coffee.favourite ? 'Odebráno z oblíbených.' : 'Přidáno do oblíbených.',
            )
          }
        >
          <span aria-hidden="true">{coffee.favourite ? '♥' : '♡'}</span>
        </button>
      )}
      <div className="cf-card-footer">
        {expiry ? (
          <ExpiryTag status={expiry} />
        ) : (
          <span className="cf-muted">{stockLabel(coffee)}</span>
        )}
        {dates.length > 0 && (
          <span className="cf-card-dates">
            {dates.map((text) => (
              <span key={text}>{text}</span>
            ))}
          </span>
        )}
        {canFillDate && (
          <button type="button" disabled={busy} onClick={() => onPackage('date', coffee, missing)}>
            Doplnit datum
          </button>
        )}
      </div>
    </li>
  );
}

function PackageRow({
  coffee,
  pkg,
  today,
  busy,
  writable,
  save,
  onPackage,
  events,
}: {
  coffee: Coffee;
  pkg: CoffeePackage;
  today: string;
  busy: boolean;
  writable: boolean;
  save: Save;
  onPackage: OpenPackage;
  events: CoffeeEvent[];
}) {
  const status = expiryStatus(pkg, today);
  const age = openedHint(pkg, today);
  const unit = pricePer100(pkg);
  const transition = events.find(
    (e) =>
      e.packageId === pkg.id &&
      (e.action === 'open_package' || e.action === 'finish_package') &&
      !events.some((u) => u.undoes === e.id),
  );
  const keys = { coffee_id: coffee.id, package_id: pkg.id };
  return (
    <li className="cf-package">
      <div className="cf-package-head">
        <strong>{STATES[pkg.state]}</strong>
        {pkg.weightG !== null && <span>{number(pkg.weightG)}&nbsp;g</span>}
        {status && <ExpiryTag status={status} />}
      </div>
      <dl className="cf-pkg-facts">
        <div>
          <dt>Minimální trvanlivost</dt>
          <dd>{displayDate(pkg.bestBefore)}</dd>
        </div>
        {pkg.openedOn && (
          <div>
            <dt>Otevřeno</dt>
            <dd>{displayDate(pkg.openedOn)}</dd>
          </div>
        )}
        {pkg.finishedOn && (
          <div>
            <dt>Dopito dne</dt>
            <dd>{displayDate(pkg.finishedOn)}</dd>
          </div>
        )}
        {pkg.roastedOn && (
          <div>
            <dt>Praženo</dt>
            <dd>{displayDate(pkg.roastedOn)}</dd>
          </div>
        )}
        {pkg.purchasedOn && (
          <div>
            <dt>Nakoupeno</dt>
            <dd>{displayDate(pkg.purchasedOn)}</dd>
          </div>
        )}
        {pkg.priceCzk !== null && (
          <div>
            <dt>Cena</dt>
            <dd>
              {money(pkg.priceCzk)}
              {unit !== null && ` · ${money(unit)} / 100\u00a0g`}
            </dd>
          </div>
        )}
        {pkg.seller && (
          <div>
            <dt>Prodejce</dt>
            <dd>{pkg.seller}</dd>
          </div>
        )}
      </dl>
      {age && <p className="cf-freshness">{age}</p>}
      {writable && (
        <div className="cf-actions">
          {pkg.state !== 'finished' && !pkg.bestBefore && (
            <button type="button" disabled={busy} onClick={() => onPackage('date', coffee, pkg)}>
              Doplnit datum
            </button>
          )}
          {pkg.state === 'sealed' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ ...keys, action: 'open_package' })}
            >
              Otevřít balení
            </button>
          )}
          {pkg.state !== 'finished' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ ...keys, action: 'finish_package' })}
            >
              Dopito
            </button>
          )}
          {transition && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ ...keys, action: 'undo', event_id: transition.id })}
            >
              Vrátit zpět
            </button>
          )}
          <details className="cf-package-more">
            <summary>Další akce</summary>
            <div className="cf-actions">
              <button type="button" disabled={busy} onClick={() => onPackage('edit', coffee, pkg)}>
                Upravit balení
              </button>
              {pkg.state === 'sealed' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPackage('open', coffee, pkg)}
                >
                  Otevřít k jinému datu
                </button>
              )}
              {pkg.state !== 'finished' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPackage('finish', coffee, pkg)}
                >
                  Dopito k jinému datu
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => onPackage('delete', coffee, pkg)}
              >
                Smazat balení
              </button>
            </div>
          </details>
        </div>
      )}
    </li>
  );
}

/**
 * Household rating and note in the detail (#273). Stars save on tap like the wine detail; the
 * note keeps its own draft and button. Each write sends only its own field, so saving stars keeps
 * the note being typed and the stored note, and a failed save leaves the stored value on screen.
 */
function RatingSection({ coffee, busy, save }: { coffee: Coffee; busy: boolean; save: Save }) {
  const [note, setNote] = useState(coffee.note ?? '');
  function rate(next: number | null) {
    void save(
      { action: 'update', coffee_id: coffee.id, changes: { rating: next } },
      next === null ? 'Hodnocení smazáno' : `Hodnocení uloženo: ${formatRating(next)} z 5`,
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void save(
      { action: 'update', coffee_id: coffee.id, changes: { note: note.trim() || null } },
      'Poznámka uložena',
    );
  }
  return (
    <>
      <RatingInput value={coffee.rating} busy={busy} onChange={rate} data-testid="cf-rate" />
      <form className="cf-form" onSubmit={submit}>
        <label>
          Poznámka
          <textarea
            name="note"
            maxLength={4000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
        </label>
        <button type="submit" disabled={busy}>
          Uložit poznámku
        </button>
      </form>
    </>
  );
}

type TasteField = keyof typeof TASTE_LABELS;

/** Card scales in fixed order, each with its shared icon; the detail adds body and roast after them. */
const CARD_TASTES: readonly [TasteField, IconName][] = [
  ['intensity', 'bean'],
  ['bitterness', 'chocolate'],
  ['acidity', 'citrus'],
  ['sweetness', 'sugar'],
];
const DETAIL_TASTES: readonly [TasteField, IconName | null][] = [
  ...CARD_TASTES,
  ['body', null],
  ['roastLevel', null],
];
/** „neuvedena/neuvedeno“ agrees with the word: every scale is feminine except Pražení. */
const UNSET: Record<TasteField, string> = {
  intensity: 'neuvedena',
  bitterness: 'neuvedena',
  acidity: 'neuvedena',
  sweetness: 'neuvedena',
  body: 'neuvedena',
  roastLevel: 'neuvedeno',
};

/**
 * The one taste scale for card and detail: icon, word, five dots (half points fill half a dot)
 * and the number. A null value keeps its row with an en dash so cards line up. Screen readers get
 * one sentence per row („Síla 4 z 5“, „Hořkost neuvedena“); dots, icons and digits are hidden.
 * It only renders values – it does not hide rows, edit or sort; callers choose the rows.
 */
export function TasteScale({
  coffee,
  rows,
  id,
  size = 'card',
}: {
  coffee: Coffee;
  rows: readonly (readonly [TasteField, IconName | null])[];
  id?: string;
  size?: 'card' | 'detail';
}) {
  return (
    <span className="cf-scale" id={id} data-size={size}>
      {rows.map(([field, icon], index) => {
        const label = TASTE_LABELS[field];
        const value = coffee[field];
        return (
          <span key={field} className="cf-scale-row" data-field={field}>
            <span className="cf-visually-hidden">
              {value == null
                ? `${label} ${UNSET[field]}`
                : `${label} ${number(value)} z ${ROAST_LEVEL_MAX}`}
            </span>
            {index < rows.length - 1 && <span className="cf-visually-hidden">, </span>}
            <span className="cf-scale-icon" aria-hidden="true">
              {icon && <Icon name={icon} size={17} />}
            </span>
            <span className="cf-scale-word" aria-hidden="true">
              {label}
            </span>
            <span className="cf-scale-dots" aria-hidden="true">
              {value != null &&
                Array.from({ length: ROAST_LEVEL_MAX }, (_, step) => (
                  <span key={step} data-fill={Math.max(0, Math.min(1, value - step))} />
                ))}
            </span>
            <span
              className="cf-scale-num"
              aria-hidden="true"
              data-empty={value == null || undefined}
            >
              {value == null ? '–' : number(value)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Show recorded sensory values, notes and their shared attribution. */
function TasteProfile({
  coffee,
  onEdit,
  busy,
}: {
  coffee: Coffee;
  onEdit?: () => void;
  busy: boolean;
}) {
  const rows = DETAIL_TASTES.filter(([field]) => coffee[field] != null);
  return (
    <section className="cf-box cf-taste" aria-label="Chuťový profil">
      <h2>Chuťový profil</h2>
      {rows.length > 0 ? (
        <TasteScale coffee={coffee} rows={rows} size="detail" />
      ) : (
        <div className="cf-taste-empty">
          <p className="cf-muted">Hodnoty zatím nejsou uvedené.</p>
          {onEdit && (
            <button type="button" disabled={busy} onClick={onEdit}>
              Doplnit profil
            </button>
          )}
        </div>
      )}
      {coffee.flavourNotes && (
        <p>
          <strong>Chuťové tóny</strong> · {coffee.flavourNotes}
        </p>
      )}
      {(coffee.tasteSource || rows.length > 0) && (
        <p className="cf-muted">
          {coffee.tasteSource ? TASTE_SOURCES[coffee.tasteSource] : 'Zdroj neuveden'}
        </p>
      )}
    </section>
  );
}

/** Display catalogue facts and package operations with separate purchase and event histories. */
export function CoffeeDetail({
  coffee,
  data,
  today,
  busy,
  writable,
  onBack,
  onEdit,
  onPackage,
  save,
}: {
  coffee: Coffee;
  data?: DetailData;
  today: string;
  busy: boolean;
  writable: boolean;
  onBack: () => void;
  onEdit: () => void;
  onPackage: OpenPackage;
  save: Save;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const photoLock = useRef(false);
  const [zoom, setZoom] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const facts: [string, string | number | null][] = [
    ['Řada', coffee.line],
    ['Země původu', coffee.originCountry],
    ['Oblast', coffee.originRegion],
    ['Zpracování', coffee.process],
    ['Druh zrn', coffee.species && SPECIES[coffee.species]],
    [
      'Podíl arabiky',
      coffee.arabicaPercent === null ? null : `${number(coffee.arabicaPercent)}\u00a0%`,
    ],
    ['Forma', coffee.form && FORMS[coffee.form]],
    [
      'Výchozí hmotnost',
      coffee.defaultWeightG === null ? null : `${number(coffee.defaultWeightG)}\u00a0g`,
    ],
    ['Příprava', coffee.brewMethods],
    ['EAN', coffee.ean],
  ];
  const prices = [
    ...(data?.priceHistory ?? coffee.packages.filter((p) => p.priceCzk !== null)),
  ].sort((a, b) => (b.purchasedOn ?? '').localeCompare(a.purchasedOn ?? ''));
  const events = data?.events ?? [];
  const target = { coffee_id: coffee.id };
  const ratingId = useId();
  async function changePhoto(file: File | undefined) {
    if (!file || photoLock.current) return;
    photoLock.current = true;
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const photo = await preparePhoto(file);
      await save({ ...target, action: 'set_image', photo });
    } catch (err) {
      setPhotoError(errorText(err));
    } finally {
      photoLock.current = false;
      setPhotoBusy(false);
    }
  }

  return (
    <>
      <button className="cf-back" type="button" onClick={onBack}>
        ‹ Zpět do katalogu
      </button>
      <section className="cf-box cf-hero">
        {coffee.image?.url ? (
          <button
            className="cf-zoom"
            type="button"
            ref={trigger}
            aria-label="Zvětšit fotku etikety"
            onClick={() => setZoom(true)}
          >
            <PackArt coffee={coffee} full />
          </button>
        ) : (
          <PackArt coffee={coffee} />
        )}
        {zoom && coffee.image?.url && (
          <LabelViewer
            name={coffee.name}
            thumbUrl={coffee.image.url}
            fullUrl={coffee.image.fullUrl}
            triggerRef={trigger}
            onClose={() => setZoom(false)}
          />
        )}
        <div className="cf-hero-copy">
          <h1>{coffee.name}</h1>
          <p className="cf-muted">{coffee.brand ?? UNKNOWN}</p>
          <Rating value={coffee.rating} size="detail" showValue emptyText="Bez hodnocení" />
          {coffee.archived && <p>Archivováno</p>}
          {writable && (
            <div className="cf-actions">
              <button type="button" disabled={busy} onClick={onEdit}>
                Upravit kávu
              </button>
              <button
                type="button"
                disabled={busy}
                aria-pressed={coffee.favourite}
                onClick={() =>
                  void save({
                    ...target,
                    action: 'update',
                    changes: { favourite: !coffee.favourite },
                  })
                }
              >
                {coffee.favourite ? 'Odebrat z oblíbených' : 'Přidat do oblíbených'}
              </button>
            </div>
          )}
        </div>
      </section>
      <div className="cf-detail-grid">
        <TasteProfile coffee={coffee} onEdit={writable ? onEdit : undefined} busy={busy} />
        <div className="cf-detail-stock">
          <section className="cf-box">
            <div className="cf-section-head">
              <h2>Balení</h2>
              {writable && (
                <button
                  type="button"
                  className="cf-primary"
                  disabled={busy}
                  onClick={() => onPackage('add', coffee)}
                >
                  Přidat balení
                </button>
              )}
            </div>
            {coffee.packages.length ? (
              <ul className="cf-packages">
                {[...coffee.packages]
                  .sort((a, b) => Number(a.state === 'finished') - Number(b.state === 'finished'))
                  .map((pkg) => (
                    <PackageRow
                      key={pkg.id}
                      {...{ coffee, pkg, today, busy, writable, save, onPackage, events }}
                    />
                  ))}
              </ul>
            ) : (
              <p className="cf-muted">Tato káva zatím nemá žádné balení.</p>
            )}
          </section>
          <section className="cf-box">
            <h2>Historie cen</h2>
            {prices.length ? (
              <ul className="cf-timeline">
                {prices.map((pkg) => {
                  const unit = pricePer100(pkg);
                  return (
                    <li key={pkg.id}>
                      <strong>{money(pkg.priceCzk!)}</strong>
                      {unit !== null && <span>{money(unit)} / 100&nbsp;g</span>}
                      <span>
                        {displayDate(pkg.purchasedOn)}
                        {pkg.seller && ` · ${pkg.seller}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="cf-muted">Zatím bez záznamu ceny.</p>
            )}
          </section>
          <section className="cf-box">
            <h2>Historie změn</h2>
            {events.length ? (
              <ul className="cf-timeline">
                {events.map((event) => (
                  <li key={event.id}>
                    <strong>{EVENT_LABELS[event.action] ?? 'Změna'}</strong>
                    <span>
                      {new Intl.DateTimeFormat('cs-CZ', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Europe/Prague',
                      }).format(new Date(event.recordedAt))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cf-muted">Zatím bez zaznamenaných změn.</p>
            )}
          </section>
        </div>
        <div className="cf-detail-info">
          <section className="cf-box">
            <h2>O kávě</h2>
            {coffee.description && <p>{coffee.description}</p>}
            <dl className="cf-facts">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? UNKNOWN}</dd>
                </div>
              ))}
            </dl>
            {coffee.source === 'openfoodfacts' && (
              <p className="cf-muted">Údaje od přispěvatelů Open Food Facts (ODbL).</p>
            )}
            {writable && (
              <div className="cf-actions">
                <label className="cf-file">
                  {coffee.image ? 'Změnit fotku' : 'Přidat fotku'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy || photoBusy}
                    onChange={(e) => void changePhoto(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save(
                      { ...target, action: 'update', changes: { archived: !coffee.archived } },
                      coffee.archived ? 'Káva obnovena.' : 'Káva archivována.',
                    )
                  }
                >
                  {coffee.archived ? 'Obnovit z archivu' : 'Archivovat kávu'}
                </button>
              </div>
            )}
            {photoError && (
              <p role="alert" className="cf-error">
                {photoError}
              </p>
            )}
          </section>
          <section className="cf-box" aria-labelledby={`${ratingId}-h`}>
            <h2 id={`${ratingId}-h`}>
              Hodnocení{' '}
              {coffee.rating != null && (
                <strong className="cf-rating-v">{formatRating(coffee.rating)} z 5</strong>
              )}
            </h2>
            {writable ? (
              <RatingSection coffee={coffee} busy={busy} save={save} />
            ) : (
              <>
                <Rating value={coffee.rating} size="detail" emptyText="Bez hodnocení" />
                {coffee.note && <p>{coffee.note}</p>}
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

export type Feedback = { text: string; error?: boolean; undo?: Write };
