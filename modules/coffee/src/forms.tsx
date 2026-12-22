import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackClosable } from '@homebrain/ha-client';
import { Sheet, czPlural } from '@homebrain/ui';
import { decodeImageFile, normalizeEan, preparePhoto } from '@homebrain/catalogue-media';
import {
  errorText,
  type CoffeeApi,
  type PackageInput,
  type Proposal,
  type ProposedImage,
  type Write,
} from './api.js';
import {
  FORMS,
  ROAST_LEVEL_MAX,
  SPECIES,
  TASTE_LABELS,
  TASTE_SOURCES,
  displayDate,
  duplicateCoffee,
  missingDates,
  number,
  packageCount,
  packageLabel,
  parseDate,
  type Coffee,
  type CoffeeFields,
  type CoffeePackage,
  type PackageFields,
} from './domain.js';

export type Save = (input: Write, message?: string) => Promise<boolean>;
export const UNKNOWN = 'Neuvedeno';
const SOURCE_LABELS: Record<string, string> = {
  openfoodfacts: 'Open Food Facts',
  ai_task: 'Čtení etikety',
  web_page: 'Produktová stránka',
};
const DATE_FIELDS = {
  bestBefore: 'Minimální trvanlivost',
  roastedOn: 'Praženo',
  purchasedOn: 'Nakoupeno',
  openedOn: 'Otevřeno',
  finishedOn: 'Dopito dne',
} as const;

/** Keep input sheets inside the current panel theme and its browser back stack. */
export function CoffeeSheet({
  title,
  children,
  onClose,
  busy,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy: boolean;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const close = () => {
    if (!busy) onClose();
  };
  useBackClosable(onClose);
  useLayoutEffect(() => {
    setHost(anchor.current?.closest<HTMLElement>('[data-theme]') ?? null);
  }, []);
  return (
    <>
      <span ref={anchor} hidden />
      {host &&
        createPortal(
          <Sheet
            title={title}
            onClose={close}
            placement="side"
            appearance="raised"
            closeLabel="Zavřít"
            width="md"
          >
            <div className="cf-sheet">{children}</div>
          </Sheet>,
          host,
        )}
    </>
  );
}

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const numeric = (form: FormData, key: string) => (text(form, key) ? Number(text(form, key)) : null);
const dateText = (date: string | null | undefined) => (date ? displayDate(date) : '');

/**
 * Free-text date input with its accepted format written under the field. The hint is a described-by
 * text rather than a placeholder, so it stays readable while typing; it does not validate.
 */
function DateField({
  field,
  value,
  autoFocus = false,
}: {
  field: keyof typeof DATE_FIELDS;
  value?: string | null;
  autoFocus?: boolean;
}) {
  const hint = useId();
  return (
    <div className="cf-field">
      <label>
        {DATE_FIELDS[field]}
        <input
          name={field}
          defaultValue={dateText(value)}
          data-autofocus={autoFocus || undefined}
          aria-describedby={hint}
        />
      </label>
      <span className="cf-hint" id={hint}>
        {field === 'bestBefore' ? 'Např. 15.08.2027 nebo 08/2027' : 'Např. 15.08.2027'}
      </span>
    </div>
  );
}

function readDates(form: FormData): Partial<PackageFields> {
  const changes: Partial<PackageFields> = {};
  for (const [field, label] of Object.entries(DATE_FIELDS)) {
    if (!form.has(field)) continue;
    const value = parseDate(text(form, field), field === 'bestBefore');
    if (value === undefined) throw new Error(`${label}: zkontrolujte formát data.`);
    changes[field as keyof typeof DATE_FIELDS] = value;
  }
  return changes;
}

function readPackage(form: FormData): PackageInput {
  return {
    ...readDates(form),
    ...(form.has('count') ? { count: Number(text(form, 'count')) } : {}),
    ...(text(form, 'weightG') ? { weightG: numeric(form, 'weightG') } : {}),
    priceCzk: numeric(form, 'priceCzk'),
    seller: text(form, 'seller') || null,
  };
}

function PackageInputs({
  pkg,
  weight,
  shared = false,
  initialDates,
}: {
  pkg?: CoffeePackage;
  weight?: number | null;
  shared?: boolean;
  initialDates?: Partial<PackageFields>;
}) {
  const additional = (
    <>
      <label>
        Hmotnost (g)
        <input
          name="weightG"
          type="number"
          min="0.01"
          step="0.01"
          max="100000"
          defaultValue={pkg?.weightG ?? weight ?? ''}
        />
      </label>
      <label>
        Cena balení (Kč)
        <input
          name="priceCzk"
          type="number"
          min="0"
          step="0.01"
          max="10000000"
          defaultValue={pkg?.priceCzk ?? ''}
        />
      </label>
      <DateField field="roastedOn" value={pkg?.roastedOn ?? initialDates?.roastedOn} />
      <DateField field="purchasedOn" value={pkg?.purchasedOn} />
      <label>
        Prodejce
        <input name="seller" maxLength={400} defaultValue={pkg?.seller ?? ''} />
      </label>
      {pkg && (pkg.state === 'opened' || pkg.openedOn !== null) && (
        <DateField field="openedOn" value={pkg.openedOn} />
      )}
      {pkg?.state === 'finished' && <DateField field="finishedOn" value={pkg.finishedOn} />}
    </>
  );
  return (
    <div className="cf-fields">
      {shared && (
        <label>
          Počet balení
          <input name="count" type="number" min="1" max="100" step="1" required defaultValue="1" />
        </label>
      )}
      <DateField field="bestBefore" value={pkg?.bestBefore ?? initialDates?.bestBefore} />
      {shared ? (
        <details className="cf-more">
          <summary>Další údaje o balení</summary>
          <div className="cf-fields">{additional}</div>
        </details>
      ) : (
        additional
      )}
    </div>
  );
}

export type PackageFormMode = 'add' | 'date' | 'edit' | 'open' | 'finish' | 'delete';
export const PACKAGE_TITLES: Record<PackageFormMode, string> = {
  add: 'Přidat balení',
  date: 'Doplnit datum',
  edit: 'Upravit balení',
  open: 'Otevřít balení',
  finish: 'Dopito',
  delete: 'Smazat balení',
};

/**
 * Edit a single bag or set the identical starting facts for several new bags.
 *
 * In `date` mode the same date can also go to the coffee's other undated bags. That is one write
 * per bag, each `save` call with its own operation id (no batch command); it stops at the first
 * failure and reports how many bags were saved, leaving the sheet open for a retry.
 */
export function PackageForm({
  mode,
  coffee,
  pkg,
  today,
  busy,
  save,
  onClose,
}: {
  mode: PackageFormMode;
  coffee: Coffee;
  pkg?: CoffeePackage;
  today: string;
  busy: boolean;
  save: Save;
  onClose: () => void;
}) {
  const [error, setError] = useState('');
  const running = useRef(false);
  const undated = mode === 'date' && pkg ? missingDates(coffee) : [];
  const others = undated.filter((item) => item.id !== pkg?.id);

  async function saveDates(form: FormData) {
    if (!pkg || running.current) return;
    const changes = readDates(form);
    if (!changes.bestBefore) throw new Error(`${DATE_FIELDS.bestBefore}: zadejte datum.`);
    const targets = (form.has('allUndated') ? [pkg, ...others] : [pkg]).filter(
      (item) => item.bestBefore !== changes.bestBefore,
    );
    const message =
      targets.length > 1 ? `Datum uloženo u ${packageCount(targets.length)}.` : 'Datum uloženo.';
    running.current = true;
    let saved = 0;
    try {
      for (const target of targets) {
        const input: Write = {
          action: 'update_package',
          coffee_id: coffee.id,
          package_id: target.id,
          changes,
        };
        if (!(await save(input, message))) break;
        saved += 1;
      }
    } finally {
      running.current = false;
    }
    if (saved === targets.length) onClose();
    else if (targets.length > 1) {
      const left = targets.length - saved;
      setError(
        `Datum je uložené u ${packageCount(saved)}. ${czPlural(left, 'Zbývá', 'Zbývají', 'Zbývá')} ${left}, zkuste to znovu.`,
      );
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let input: Write;
    try {
      const form = new FormData(event.currentTarget);
      if (mode === 'date') {
        setError('');
        await saveDates(form);
        return;
      }
      if (mode === 'add') {
        input = { action: 'add_packages', coffee_id: coffee.id, packages: readPackage(form) };
      } else {
        if (!pkg) return;
        const id = { coffee_id: coffee.id, package_id: pkg.id };
        if (mode === 'delete') input = { ...id, action: 'delete_package' };
        else if (mode === 'open' || mode === 'finish') {
          const field = mode === 'open' ? 'openedOn' : 'finishedOn';
          const date = readDates(form)[field] ?? today;
          input = { ...id, action: mode === 'open' ? 'open_package' : 'finish_package', date };
        } else {
          const changes = { ...readPackage(form), weightG: numeric(form, 'weightG') };
          input = { ...id, action: 'update_package', changes };
        }
      }
    } catch (reason) {
      setError((reason as Error).message);
      return;
    }
    setError('');
    if (await save(input)) onClose();
  }

  return (
    <form className="cf-form" onSubmit={(event) => void submit(event)}>
      <p className="cf-muted">{coffee.name}</p>
      {mode === 'date' && pkg && <p>Balení: {packageLabel(pkg)}</p>}
      <fieldset disabled={busy}>
        {mode === 'add' && <PackageInputs weight={coffee.defaultWeightG} shared />}
        {mode === 'edit' && pkg && <PackageInputs pkg={pkg} />}
        {mode === 'date' && <DateField field="bestBefore" value={pkg?.bestBefore} autoFocus />}
        {others.length > 0 && (
          <label className="cf-check">
            <input type="checkbox" name="allUndated" />
            Použít pro všechna balení bez data ({undated.length})
          </label>
        )}
        {mode === 'open' && <DateField field="openedOn" value={today} />}
        {mode === 'finish' && <DateField field="finishedOn" value={today} />}
        {mode === 'delete' && <p>Balení se odebere z katalogu. Záznam zůstane v historii.</p>}
      </fieldset>
      {error && (
        <p role="alert" className="cf-error">
          {error}
        </p>
      )}
      <button className="cf-primary" type="submit" disabled={busy}>
        {mode === 'edit' || mode === 'date' ? 'Uložit' : PACKAGE_TITLES[mode]}
      </button>
    </form>
  );
}

const FACTS = {
  brand: 'Značka / pražírna',
  line: 'Řada',
  originCountry: 'Země původu',
  originRegion: 'Oblast',
  process: 'Zpracování',
  brewMethods: 'Příprava',
  description: 'Popis',
} as const;

type Draft = Partial<CoffeeFields & Pick<PackageFields, 'bestBefore' | 'roastedOn'>>;

function CoffeeInputs({ draft, patch }: { draft: Draft; patch: (next: Draft) => void }) {
  return (
    <div className="cf-fields">
      <label>
        Název
        <input
          name="coffeeName"
          maxLength={4000}
          required
          value={draft.name ?? ''}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>
      <label>
        {FACTS.brand}
        <input
          name="brand"
          maxLength={4000}
          value={draft.brand ?? ''}
          onChange={(e) => patch({ brand: e.target.value })}
        />
      </label>
      <label>
        Forma
        <select name="form" defaultValue={draft.form ?? ''}>
          <option value="">{UNKNOWN}</option>
          {Object.entries(FORMS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        EAN
        <input
          name="ean"
          inputMode="numeric"
          value={draft.ean ?? ''}
          onChange={(e) => patch({ ean: e.target.value })}
        />
      </label>
      <fieldset className="cf-taste-form">
        <legend>Chuťový profil</legend>
        <div className="cf-fields">
          {Object.entries(TASTE_LABELS).map(([field, label]) => {
            const step = field === 'roastLevel' ? 1 : 0.5;
            return (
              <label key={field}>
                {label}
                <select
                  name={field}
                  value={draft[field as keyof typeof TASTE_LABELS] ?? ''}
                  onChange={(event) =>
                    patch({ [field]: event.target.value ? Number(event.target.value) : null })
                  }
                >
                  <option value="">{UNKNOWN}</option>
                  {Array.from({ length: (ROAST_LEVEL_MAX - 1) / step + 1 }, (_, index) => {
                    const value = 1 + index * step;
                    return (
                      <option key={value} value={value}>
                        {number(value)} z {ROAST_LEVEL_MAX}
                      </option>
                    );
                  })}
                </select>
              </label>
            );
          })}
          <label>
            Zdroj profilu
            <select
              name="tasteSource"
              value={draft.tasteSource ?? ''}
              onChange={(event) =>
                patch({ tasteSource: (event.target.value || null) as CoffeeFields['tasteSource'] })
              }
            >
              <option value="">{UNKNOWN}</option>
              {Object.entries(TASTE_SOURCES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Chuťové tóny
            <input
              name="flavourNotes"
              maxLength={4000}
              value={draft.flavourNotes ?? ''}
              onChange={(event) => patch({ flavourNotes: event.target.value })}
            />
          </label>
        </div>
      </fieldset>
      <details className="cf-more">
        <summary>Další údaje o kávě</summary>
        <div className="cf-fields">
          {Object.entries(FACTS)
            .filter(([field]) => field !== 'brand')
            .map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  name={field}
                  maxLength={4000}
                  defaultValue={draft[field as keyof typeof FACTS] ?? ''}
                />
              </label>
            ))}
          <label>
            Druh zrn
            <select name="species" defaultValue={draft.species ?? ''}>
              <option value="">{UNKNOWN}</option>
              {Object.entries(SPECIES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Arabika (%)
            <input
              name="arabicaPercent"
              type="number"
              min="0"
              max="100"
              step="0.1"
              defaultValue={draft.arabicaPercent ?? ''}
            />
          </label>
          <label>
            Výchozí hmotnost (g)
            <input
              name="defaultWeightG"
              type="number"
              min="0.01"
              max="100000"
              step="0.01"
              defaultValue={draft.defaultWeightG ?? ''}
            />
          </label>
        </div>
      </details>
    </div>
  );
}

function proposalLabel(field: string, value: string | number | boolean): ReactNode {
  if (field === 'form') return FORMS[value as keyof typeof FORMS];
  if (field === 'species') return SPECIES[value as keyof typeof SPECIES];
  if (field === 'bestBefore' || field === 'roastedOn') return displayDate(String(value));
  if (field === 'tasteSource') return TASTE_SOURCES[value as keyof typeof TASTE_SOURCES];
  if (field in TASTE_LABELS) return `${number(Number(value))} z ${ROAST_LEVEL_MAX}`;
  return String(value);
}

const PROPOSAL_FIELDS: Record<string, string> = {
  name: 'Název',
  ...FACTS,
  ...DATE_FIELDS,
  form: 'Forma',
  species: 'Druh zrn',
  ean: 'EAN',
  defaultWeightG: 'Výchozí hmotnost (g)',
  arabicaPercent: 'Arabika (%)',
  ...TASTE_LABELS,
  tasteSource: 'Zdroj profilu',
  flavourNotes: 'Chuťové tóny',
};

/** Show the Home Assistant preview with the pixel dimensions of its source. */
function ProductPreview({ image }: { image: ProposedImage }) {
  return (
    <figure className="cf-product-preview">
      <img src={image.previewUrl} alt="Produktová fotka kávy" />
      <figcaption>
        {image.width} × {image.height} px
      </figcaption>
    </figure>
  );
}

/** Gather catalogue facts manually, or review an EAN or photo proposal before saving. */
export function CoffeeForm({
  api,
  inventory,
  busy,
  save,
  coffee,
  onClose,
}: {
  api: CoffeeApi;
  inventory: readonly Coffee[];
  busy: boolean;
  save: Save;
  coffee?: Coffee;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(coffee ?? {});
  const [revision, setRevision] = useState(0);
  const [method, setMethod] = useState<'manual' | 'ean' | 'photo' | 'url'>('manual');
  const [addStock, setAddStock] = useState(true);
  const [photo, setPhoto] = useState<string>();
  const [proposal, setProposal] = useState<Proposal>();
  const [includeImage, setIncludeImage] = useState(false);
  const [productImage, setProductImage] = useState<ProposedImage>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const [input, setInput] = useState('');
  const readLock = useRef(false);
  const validEan = normalizeEan(draft.ean ?? '');
  const duplicate = !coffee && duplicateCoffee(inventory, { ...draft, ean: validEan });
  const patch = (next: Draft) => setDraft((current) => ({ ...current, ...next }));

  async function runRead(task: () => Promise<void>) {
    if (readLock.current) return;
    readLock.current = true;
    setReading(true);
    setProposal(undefined);
    setIncludeImage(false);
    setError('');
    setHint('');
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      readLock.current = false;
      setReading(false);
    }
  }

  async function lookup(query: { ean: string } | { photo: string } | { url: string }) {
    const { proposals } = await api.lookup(query);
    setProposal(proposals[0]);
    if (!proposals.length) setHint('Žádné údaje jsme nenašli. Zadejte je ručně.');
  }

  async function barcode(value: string) {
    const ean = normalizeEan(value);
    if (!ean) {
      setError('Zadejte platný EAN.');
      return;
    }
    setInput(ean);
    patch({ ean });
    const known = duplicateCoffee(inventory, { ean });
    if (known) patch({ name: known.name, brand: known.brand });
    else await lookup({ ean });
  }

  async function readPhoto(file: File | undefined, scan: boolean) {
    if (!file) return;
    await runRead(async () => {
      if (scan) {
        const ean = await decodeImageFile(file);
        if (ean) await barcode(ean);
        else setError('EAN se nepodařilo načíst. Zadejte číslo ručně.');
      } else {
        const prepared = await preparePhoto(file);
        setPhoto(prepared);
        setProductImage(undefined);
        await lookup({ photo: prepared });
      }
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    let packages: PackageInput | undefined;
    try {
      if (!coffee && (addStock || duplicate)) packages = readPackage(form);
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    if (duplicate) {
      if (await save({ action: 'add_packages', coffee_id: duplicate.id, packages: packages ?? {} }))
        onClose();
      return;
    }
    if (draft.ean && !validEan) {
      setError('Zkontrolujte EAN.');
      return;
    }
    if (!draft.name?.trim()) {
      setError('Zadejte název kávy.');
      return;
    }
    const changes: Partial<CoffeeFields> = {
      name: draft.name.trim(),
      ean: validEan,
      form: (text(form, 'form') || null) as CoffeeFields['form'],
      species: (text(form, 'species') || null) as CoffeeFields['species'],
      defaultWeightG: numeric(form, 'defaultWeightG'),
      arabicaPercent: numeric(form, 'arabicaPercent'),
      ...Object.fromEntries(
        Object.keys(TASTE_LABELS).map((field) => [field, numeric(form, field)]),
      ),
      tasteSource: (text(form, 'tasteSource') || null) as CoffeeFields['tasteSource'],
      flavourNotes: text(form, 'flavourNotes') || null,
      ...Object.fromEntries(Object.keys(FACTS).map((field) => [field, text(form, field) || null])),
      source: draft.source ?? null,
      confidence: draft.confidence ?? null,
    };
    const write: Write = coffee
      ? { action: 'update', coffee_id: coffee.id, changes }
      : {
          action: 'create',
          coffee: changes,
          ...(packages ? { packages } : {}),
          ...(photo ? { photo } : productImage ? { image_url: productImage.sourceUrl } : {}),
        };
    if (await save(write)) onClose();
  }

  return (
    <form className="cf-form" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy || reading}>
        {!coffee && (
          <>
            <div className="cf-methods" role="group" aria-label="Způsob přidání">
              {(
                [
                  ['manual', 'Ručně'],
                  ['ean', 'EAN'],
                  ['photo', 'Fotka etikety'],
                  ['url', 'Odkaz'],
                ] as const
              ).map(([key, label]) => (
                <button
                  type="button"
                  aria-pressed={method === key}
                  key={key}
                  onClick={() => {
                    setMethod(key);
                    setInput('');
                    setHint('');
                    setError('');
                    setProposal(undefined);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {method === 'ean' && (
              <>
                <div className="cf-lookup">
                  <label>
                    Číslo EAN
                    <input
                      inputMode="numeric"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                    />
                  </label>
                  <button type="button" onClick={() => void runRead(() => barcode(input))}>
                    Vyhledat EAN
                  </button>
                </div>
                <label className="cf-file">
                  Naskenovat EAN
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void readPhoto(e.target.files?.[0], true)}
                  />
                </label>
              </>
            )}
            {method === 'url' && (
              <div className="cf-lookup">
                <label>
                  Odkaz na kávu
                  <input type="url" value={input} onChange={(e) => setInput(e.target.value)} />
                </label>
                <button type="button" onClick={() => void runRead(() => lookup({ url: input }))}>
                  Načíst údaje
                </button>
              </div>
            )}
            {method === 'photo' && (
              <label className="cf-file">
                Vyfotit etiketu
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void readPhoto(e.target.files?.[0], false)}
                />
              </label>
            )}
            {photo && <img className="cf-photo-preview" src={photo} alt="Vybraná etiketa" />}
            {proposal && (
              <section className="cf-proposal">
                <h3>{SOURCE_LABELS[proposal.provider] ?? 'Návrh údajů'}</h3>
                <dl>
                  {Object.entries(proposal.fields).map(
                    ([field, value]) =>
                      value != null &&
                      PROPOSAL_FIELDS[field] && (
                        <div key={field}>
                          <dt>{PROPOSAL_FIELDS[field]}</dt>
                          <dd>{proposalLabel(field, value)}</dd>
                        </div>
                      ),
                  )}
                </dl>
                {proposal.image && (
                  <>
                    <ProductPreview image={proposal.image} />
                    <label className="cf-check">
                      <input
                        type="checkbox"
                        checked={includeImage}
                        onChange={(event) => setIncludeImage(event.target.checked)}
                      />
                      Použít produktovou fotku
                    </label>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (includeImage && proposal.image) {
                      setProductImage(proposal.image);
                      setPhoto(undefined);
                    }
                    patch({
                      ...Object.fromEntries(
                        Object.entries(proposal.fields).filter(([, v]) => v != null),
                      ),
                      source: proposal.provider,
                      confidence: proposal.provider === 'ai_task' ? 'label' : 'matched',
                    });
                    setRevision((n) => n + 1);
                    setProposal(undefined);
                  }}
                >
                  Použít údaje
                </button>
              </section>
            )}
          </>
        )}
        {productImage && (
          <section className="cf-proposal" aria-label="Vybraná produktová fotka">
            <ProductPreview image={productImage} />
            <button type="button" onClick={() => setProductImage(undefined)}>
              Odebrat vybranou fotku
            </button>
          </section>
        )}
        <CoffeeInputs key={`coffee-${revision}`} draft={draft} patch={patch} />
        {duplicate && (
          <p role="status" className="cf-proposal">
            Tuto kávu už máte v katalogu. Balení se přidá ke kávě {duplicate.name}.
          </p>
        )}
        {!coffee && !duplicate && (
          <label className="cf-check">
            <input
              type="checkbox"
              checked={addStock}
              onChange={(e) => setAddStock(e.target.checked)}
            />{' '}
            Přidat balení
          </label>
        )}
        {!coffee && (addStock || duplicate) && (
          <PackageInputs
            key={`package-${revision}`}
            weight={draft.defaultWeightG ?? (duplicate ? duplicate.defaultWeightG : null)}
            initialDates={draft}
            shared
          />
        )}
      </fieldset>
      {reading && <p role="status">Načítám údaje…</p>}
      {hint && <p role="status">{hint}</p>}
      {error && (
        <p role="alert" className="cf-error">
          {error}
        </p>
      )}
      <div className="cf-coffee-form-actions">
        <button className="cf-primary" type="submit" disabled={busy || reading}>
          {coffee ? 'Uložit' : duplicate ? 'Přidat balení' : 'Uložit kávu'}
        </button>
      </div>
    </form>
  );
}
