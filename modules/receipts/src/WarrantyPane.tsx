/**
 * Warranties view of the Účtenky page (#296): a list with a remaining-time ring (ending soon,
 * valid, then ended in a quiet group), a detail with everything stored (beside the list on
 * wide screens, full screen on phones; phone Back closes it), and add/edit with or without a
 * receipt and optional photo reading.
 *
 * Where it ends: the state comes from the backend; remaining days are counted by the Prague
 * calendar day. The end date is typed by a person or printed on the paper; this view never
 * invents it. `warranty/save` replaces the stored snapshot, so edit always sends `price_h`.
 * Upravit/Smazat live only in the detail; delete asks first.
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { useBackClosable } from '@homebrain/ha-client';
import {
  Button,
  ConfirmDialog,
  Icon,
  NBSP,
  ProgressRing,
  SearchField,
  Sheet,
  type ProgressRingTone,
} from '@homebrain/ui';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  errorCode,
  type PhotoRef,
  type ReceiptsApi,
  type WarrantyDraft,
  type WarrantyRow,
} from './api.js';
import {
  capabilityHint,
  czk,
  czkInput,
  dayInput,
  parseCzk,
  parseDay,
  shopName,
  warningText,
} from './format.js';
import { RcIcon } from './icons.js';
import { MoreMenu } from './MoreMenu.js';
import { Overlay } from './Overlay.js';
import { PhotoPane, type ShownPhoto } from './PhotoPane.js';
import { ShopMark } from './ShopMark.js';
import { daysLeft, groupWarranties, pragueDay, remainingLabel, shareLeft } from './warranty.js';

export interface WarrantySeed {
  receipt_id: string;
  line_name?: string;
  shop: string;
  bought_on: string;
  price_h: number | null;
}

interface PhotoPick {
  key: string;
  file: Blob;
  preview: string;
  photo_id?: string;
}

/** „12. 1. 2027“ with no-break spaces. */
function shortDate(day: string | null): string {
  if (!day) return '';
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return `${d}.${NBSP}${m}.${NBSP}${y}`;
}

/** Ring of a list row; `held` (dashed) = running, but the purchase date is unknown. */
function ringOf(
  row: WarrantyRow,
  today: string,
): { value: number; tone: ProgressRingTone; held?: boolean } {
  if (row.state === 'ended') return { value: 0, tone: 'muted' };
  const share = shareLeft(row, today);
  if (share == null) return { value: 0, tone: 'muted', held: true };
  return { value: Math.max(0.03, share), tone: row.state === 'ends_soon' ? 'warn' : 'ok' };
}

/** List warranties, show one in detail and open the shared form. */
export function WarrantyPane({
  api,
  seed,
  onConsumedSeed,
  narrow,
  adding,
  onAdding,
  phoneOpen,
  onPhoneOpen,
  onOpenReceipt,
}: {
  api: ReceiptsApi;
  seed: WarrantySeed | null;
  onConsumedSeed: () => void;
  narrow: boolean;
  adding: boolean;
  onAdding: (open: boolean) => void;
  phoneOpen: boolean;
  onPhoneOpen: (open: boolean) => void;
  onOpenReceipt: (receiptId: string) => void;
}) {
  const [today] = useState(() => pragueDay(new Date()));
  const [text, setText] = useState('');
  const [rows, setRows] = useState<WarrantyRow[] | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<WarrantyRow | null>(null);
  const [removing, setRemoving] = useState<WarrantyRow | null>(null);
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .warranties({ text: text.trim() || undefined })
      .then((page) => {
        if (!live) return;
        setRows(page.rows);
        setError(false);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [api, text, reload]);

  useBackClosable(() => onPhoneOpen(false), narrow && phoneOpen);

  const groups = groupWarranties(rows ?? []);
  const ordered = [...groups.soon, ...groups.active, ...groups.ended];
  const selected =
    ordered.find((row) => row.id === selectedId) ?? (narrow ? null : (ordered[0] ?? null));
  const showDetail = !!selected && (!narrow || phoneOpen);
  const empty = !error && rows?.length === 0 && !text.trim();
  const refreshPhotos = () => setReload((n) => n + 1);

  const group = (title: string, list: WarrantyRow[], kind: 'soon' | 'active' | 'ended') =>
    list.length > 0 && (
      <section className="rc-wgroup" data-group={kind} key={kind}>
        <div className="rc-month rc-month-head">
          <h3>{title}</h3>
          <span>{list.length}</span>
        </div>
        <ul className="rc-rows">
          {list.map((row) => {
            const ring = ringOf(row, today);
            const left = row.state === 'ended' ? null : remainingLabel(row.until, today);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className="rc-wr"
                  data-testid="rc-warranty"
                  data-state={row.state}
                  aria-current={!narrow && selected?.id === row.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(row.id);
                    onPhoneOpen(true);
                  }}
                >
                  <ProgressRing
                    value={ring.value}
                    tone={ring.tone}
                    held={ring.held}
                    size={36}
                    thickness={4}
                  />
                  <span className="rc-wr-main">
                    <b>{row.name}</b>
                    {row.shop && (
                      <span className="rc-wr-shop">
                        <ShopMark shop={row.shop} size={18} />
                        {shopName(row.shop)}
                      </span>
                    )}
                  </span>
                  <span className="rc-wr-rem">
                    <b>{left ?? 'Skončila'}</b>
                    <span>
                      {row.state === 'ended' ? '' : `do${NBSP}`}
                      {shortDate(row.until)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div
      className="rc-split rc-warr"
      data-testid="rc-warranties"
      data-detail={narrow && showDetail ? 'open' : 'closed'}
    >
      <div className="rc-list-pane">
        <div className="rc-tools">
          <SearchField
            value={text}
            onChange={setText}
            label="Hledat záruku"
            placeholder="Hledat záruku"
            className="rc-search"
          />
        </div>
        {error && (
          <div className="rc-empty" role="alert">
            <p>Záruky se nepodařilo načíst</p>
            <Button onClick={() => setReload((n) => n + 1)}>Zkusit znovu</Button>
          </div>
        )}
        {!error && rows && rows.length === 0 && (
          <div className="rc-empty" role="status">
            <h3>{text ? 'Žádná záruka neodpovídá hledání' : 'Zatím žádné záruky'}</h3>
            {empty && (
              <>
                <p>Přidejte záruku k účtence nebo bez ní.</p>
                <Button variant="primary" contrast="high" onClick={() => onAdding(true)}>
                  Přidat záruku
                </Button>
              </>
            )}
          </div>
        )}
        {group('Brzy skončí', groups.soon, 'soon')}
        {group('Platí', groups.active, 'active')}
        {group('Skončily', groups.ended, 'ended')}
      </div>
      {showDetail && selected && (
        <div className="rc-detail-pane">
          <WarrantyDetail
            row={selected}
            today={today}
            phone={narrow}
            onBack={() => onPhoneOpen(false)}
            onEdit={() => setEditing(selected)}
            onDelete={() => setRemoving(selected)}
            onOpenReceipt={onOpenReceipt}
            onPhotoError={refreshPhotos}
          />
        </div>
      )}
      {(adding || editing) && (
        <WarrantyForm
          api={api}
          row={editing}
          seed={editing ? null : seed}
          onClose={() => {
            setEditing(null);
            onAdding(false);
            onConsumedSeed();
          }}
          onSaved={(id) => {
            setEditing(null);
            onAdding(false);
            onConsumedSeed();
            setSelectedId(id);
            setReload((n) => n + 1);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Smazat záruku?"
          confirmLabel="Smazat"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.deleteWarranty(removing.id);
            setSelectedId(null);
            onPhoneOpen(false);
            setReload((n) => n + 1);
          }}
        >
          Záruka zmizí i s fotkami. Účtenka zůstane.
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Everything stored about one warranty; actions live here once. */
function WarrantyDetail({
  row,
  today,
  phone,
  onBack,
  onEdit,
  onDelete,
  onOpenReceipt,
  onPhotoError,
}: {
  row: WarrantyRow;
  today: string;
  phone: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenReceipt: (receiptId: string) => void;
  onPhotoError: () => void;
}) {
  const [photoAt, setPhotoAt] = useState<number | null>(null);
  const left = remainingLabel(row.until, today);
  const share = row.state === 'ended' ? null : shareLeft(row, today);
  const days = daysLeft(row.until, today);
  const photo = photoAt == null ? null : row.photos[photoAt];
  const actions = [{ label: 'Smazat', onSelect: onDelete, danger: true }];
  const facts: Array<[string, string]> = [];
  if (row.serial) facts.push(['Sériové číslo', row.serial]);
  if (row.price_h != null) facts.push(['Cena', czk(row.price_h)]);
  if (!row.bought_on) facts.push(['Datum nákupu', 'Neuvedeno']);
  if (row.line_name && row.line_name !== row.name) facts.push(['Položka účtenky', row.line_name]);
  if (row.note) facts.push(['Poznámka', row.note]);

  return (
    <article className="rc-detail rc-wdetail" data-testid="rc-warranty-detail">
      {phone && (
        <div className="rc-phone-bar">
          <button type="button" className="rc-round" onClick={onBack} aria-label="Zpět">
            <Icon name="chevron" size={22} />
          </button>
          <h2>Záruka</h2>
          <button
            type="button"
            className="rc-round rc-round-quiet"
            onClick={onEdit}
            aria-label="Upravit"
          >
            <Icon name="edit" size={20} />
          </button>
          <MoreMenu actions={actions} />
        </div>
      )}
      <div className="rc-dh">
        <div className="rc-dh-main">
          <h2 className="rc-wname">{row.name}</h2>
          {row.shop && (
            <p className="rc-dh-sub">
              <ShopMark shop={row.shop} size={22} />
              {shopName(row.shop)}
            </p>
          )}
        </div>
        {!phone && (
          <div className="rc-dh-acts">
            <Button icon={<Icon name="edit" size={18} />} onClick={onEdit}>
              Upravit
            </Button>
            <MoreMenu actions={actions} />
          </div>
        )}
      </div>
      <div className="rc-life" data-state={row.state}>
        <div className="rc-life-top">
          <strong>{row.state === 'ended' || !left ? 'Skončila' : left}</strong>
          <span>
            {row.state === 'ended' || days < 0
              ? `${shortDate(row.until)}`
              : days === 0
                ? 'poslední den záruky'
                : 'zbývá do konce záruky'}
          </span>
        </div>
        {share != null && (
          <div
            className="rc-tl"
            role="img"
            aria-label={`Uplynulo ${Math.round((1 - share) * 100)} % záruky`}
            style={{ '--rc-elapsed': `${(1 - share) * 100}%` } as CSSProperties}
          >
            <span className="rc-tl-now" />
            <span className="rc-tl-label">dnes</span>
          </div>
        )}
        <div className="rc-life-ends">
          {row.bought_on && <span>Koupeno {shortDate(row.bought_on)}</span>}
          <span>Konec {shortDate(row.until)}</span>
        </div>
      </div>
      {(row.photos.length > 0 || facts.length > 0 || row.receipt_id) && (
        <div className="rc-wcols" data-photo={row.photos.length > 0 || undefined}>
          {row.photos.length > 0 && (
            <div className="rc-docs">
              {row.photos.map((entry, index) => (
                <button
                  key={entry.id}
                  type="button"
                  className="rc-doc"
                  onClick={() => setPhotoAt(index)}
                  aria-label={`Fotka záruky ${index + 1}`}
                >
                  <img src={entry.url} alt="" onError={onPhotoError} />
                  <span className="rc-doc-zoom" aria-hidden="true">
                    <RcIcon name="expand" size={20} />
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="rc-facts">
            {facts.length > 0 && (
              <dl>
                {facts.map(([term, value]) => (
                  <div key={term}>
                    <dt>{term}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {row.receipt_id && (
              <button
                type="button"
                className="rc-link"
                onClick={() => onOpenReceipt(row.receipt_id!)}
              >
                <RcIcon name="receipt" size={20} />
                <span>
                  <b>Účtenka z nákupu</b>
                  {row.bought_on && <span>{shortDate(row.bought_on)}</span>}
                </span>
                <Icon name="chevron" size={16} />
              </button>
            )}
          </div>
        </div>
      )}
      <Overlay open={!!photo} title="Fotka záruky" onClose={() => setPhotoAt(null)}>
        {photo && <img src={photo.url} alt="Fotka záruky" onError={onPhotoError} />}
      </Overlay>
    </article>
  );
}

type FormFocus = 'name' | 'until' | 'bought' | 'price' | 'note';

/** Add or edit a warranty: photo beside the data when there is one, one column otherwise. */
function WarrantyForm({
  api,
  row,
  seed,
  onClose,
  onSaved,
}: {
  api: ReceiptsApi;
  row: WarrantyRow | null;
  seed: WarrantySeed | null;
  onClose: () => void;
  onSaved: (warrantyId: string) => void;
}) {
  const [name, setName] = useState(row?.name ?? seed?.line_name ?? '');
  const [untilText, setUntilText] = useState(dayInput(row?.until ?? ''));
  const [boughtText, setBoughtText] = useState(dayInput(row?.bought_on ?? seed?.bought_on ?? ''));
  const [shop, setShop] = useState(row?.shop ?? seed?.shop ?? '');
  const [serial, setSerial] = useState(row?.serial ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [noteOpen, setNoteOpen] = useState(!!row?.note);
  const [priceH, setPriceH] = useState<number | null>(row?.price_h ?? seed?.price_h ?? null);
  const [priceText, setPriceText] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [stored, setStored] = useState<PhotoRef[]>(row?.photos ?? []);
  const [picking, setPicking] = useState(false);
  const [reading, setReading] = useState(false);
  const [readKeys, setReadKeys] = useState<string | null>(null);
  const [capability, setCapability] = useState<{ available: boolean; hint: string } | null>(null);
  const [viewer, setViewer] = useState(false);
  const pendingFocus = useRef<FormFocus | null>(null);
  const setFocus = (target: FormFocus) => {
    pendingFocus.current = target;
  };
  const input = useRef<HTMLInputElement>(null);
  const replace = useRef(false);
  const form = useRef<HTMLDivElement>(null);

  // Focus the field named by the last failed save or opened fold, after that render.
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    form.current?.querySelector<HTMLElement>(`[data-wfield="${target}"]`)?.focus();
  });

  const refreshStored = () => {
    if (!row) return;
    void api
      .warranties({})
      .then((page) => {
        const next = page.rows.find((entry) => entry.id === row.id);
        if (next) setStored(next.photos);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    api
      .capability()
      .then((value) =>
        setCapability({ available: value.available, hint: capabilityHint(value.hint) }),
      )
      .catch(() => setCapability({ available: false, hint: capabilityHint(null) }));
  }, [api]);

  const upload = async (list: PhotoPick[]) => {
    const next = [...list];
    const ids: string[] = [];
    for (let i = 0; i < next.length; i++) {
      if (!next[i]!.photo_id) {
        const uploaded = await api.upload(next[i]!.file);
        next[i] = { ...next[i]!, photo_id: uploaded.photo_id };
      }
      ids.push(next[i]!.photo_id!);
    }
    setPhotos(next);
    return ids;
  };

  const read = async (list: PhotoPick[]) => {
    if (!list.length) return;
    setReading(true);
    setError(null);
    try {
      const ids = await upload(list);
      const draft: WarrantyDraft = await api.readWarranty(ids);
      if (draft.name) setName(draft.name);
      if (draft.bought_on) setBoughtText(dayInput(draft.bought_on));
      if (draft.until) setUntilText(dayInput(draft.until));
      if (draft.shop) setShop(draft.shop);
      if (draft.serial) setSerial(draft.serial);
      if (draft.price_h != null) {
        setPriceH(draft.price_h);
        setPriceText(null);
      }
      setWarnings(draft.warnings);
      setReadKeys(list.map((p) => p.key).join('|'));
      if (!draft.until) setError('Konec záruky na dokladu není – doplňte datum.');
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'ai_timeout'
          ? 'Čtení trvalo příliš dlouho – vyplňte záruku ručně'
          : 'Záruku se nepodařilo přečíst – vyplňte ji ručně',
      );
    } finally {
      setReading(false);
    }
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setPicking(true);
    setError(null);
    const fresh = replace.current;
    replace.current = false;
    const next = fresh ? [] : [...photos];
    try {
      for (const file of Array.from(files)) {
        if (next.length >= 4) break;
        const dataUrl = await preparePhoto(file);
        const blob = await (await fetch(dataUrl)).blob();
        next.push({ key: `${Date.now()}-${next.length}`, file: blob, preview: dataUrl });
      }
    } catch {
      setError('Fotku se nepodařilo načíst');
    } finally {
      setPhotos(next);
      setPicking(false);
    }
    // A new warranty reads its paper right away; an edit reads only on Přečíst fotky.
    if (!row && capability?.available !== false && next.length) void read(next);
  };

  const openPicker = (fresh: boolean) => {
    replace.current = fresh;
    if (input.current) input.current.value = '';
    input.current?.click();
  };

  const save = async () => {
    const until = parseDay(untilText);
    const bought = boughtText.trim() ? parseDay(boughtText) : null;
    if (!name.trim() || !untilText.trim()) {
      setError('Doplňte název a konec záruky');
      setFocus(!name.trim() ? 'name' : 'until');
      return;
    }
    if (!until) {
      setError('Zadejte platné datum');
      setFocus('until');
      return;
    }
    if (boughtText.trim() && !bought) {
      setError('Zadejte platné datum nákupu');
      setFocus('bought');
      return;
    }
    let price_h = priceH;
    if (priceText !== null) {
      price_h = priceText.trim() ? parseCzk(priceText) : null;
      if (priceText.trim() && price_h == null) {
        setError('Zadejte platnou cenu');
        setFocus('price');
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const photo_ids = await upload(photos);
      const saved = await api.saveWarranty({
        warranty_id: row?.id,
        name: name.trim(),
        until,
        bought_on: bought,
        receipt_id: row?.receipt_id ?? seed?.receipt_id ?? null,
        line_name: row?.line_name ?? seed?.line_name ?? null,
        shop: shop || null,
        price_h,
        serial: serial || null,
        note: note || null,
        photo_ids,
      });
      onSaved(saved.warranty_id);
    } catch {
      setError('Nepodařilo se uložit – zkusit znovu');
    } finally {
      setBusy(false);
    }
  };

  const shown: ShownPhoto[] = [
    ...stored.map((p) => ({ key: p.id, url: p.url })),
    ...photos.map((p) => ({ key: p.key, url: p.preview, removable: true })),
  ];
  const hasPhoto = shown.length > 0;
  const keys = photos.map((p) => p.key).join('|');
  const canRead = !!capability?.available && photos.length > 0 && !reading && readKeys !== keys;
  const title = row ? 'Upravit záruku' : hasPhoto ? 'Zkontroluj záruku' : 'Přidat záruku';

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    opts: {
      key?: FormFocus;
      mode?: 'numeric' | 'decimal';
      placeholder?: string;
      wide?: boolean;
    } = {},
  ) => (
    <label className={`rc-f${opts.wide ? ' rc-f-full' : ''}`}>
      <span>{label}</span>
      <input
        value={value}
        inputMode={opts.mode}
        placeholder={opts.placeholder}
        data-wfield={opts.key}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );

  return (
    <Sheet
      title={title}
      onClose={onClose}
      stickyFooter
      closeLabel="Zavřít"
      data-testid="rc-warranty-form"
      aside={
        hasPhoto ? (
          <Button
            className="rc-head-expand"
            aria-label="Fotka na celou obrazovku"
            icon={<RcIcon name="expand" size={20} />}
            onClick={() => setViewer(true)}
          />
        ) : undefined
      }
      footer={
        <div className="rc-review-foot">
          <Button
            icon={<RcIcon name="camera" size={18} />}
            disabled={busy || reading || picking}
            onClick={() => openPicker(photos.length > 0)}
          >
            {photos.length ? 'Vyfotit znovu' : 'Vyfotit doklad'}
          </Button>
          <span className="rc-foot-gap" />
          <Button
            className="rc-save"
            variant="primary"
            contrast="high"
            onClick={save}
            loading={busy}
            disabled={busy || reading}
          >
            Uložit záruku
          </Button>
        </div>
      }
    >
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="rc-warranty-camera-input"
        onChange={(e) => void pick(e.target.files)}
      />
      <div className="rc-review" data-photo={hasPhoto || undefined}>
        {hasPhoto && (
          <PhotoPane
            photos={shown}
            label="Fotka záruky"
            onError={refreshStored}
            onRemove={(key) => setPhotos((list) => list.filter((p) => p.key !== key))}
            onAdd={() => openPicker(false)}
            viewer={viewer}
            onViewer={setViewer}
          />
        )}
        <div className="rc-review-data rc-form" ref={form}>
          {picking && (
            <p className="rc-muted" role="status">
              Načítám fotky…
            </p>
          )}
          {reading && (
            <p className="rc-reading" role="status">
              <span className="hb-btn-spinner" aria-hidden="true" />
              Čtu fotky…
            </p>
          )}
          {capability && !capability.available && <p className="rc-warn">{capability.hint}</p>}
          {canRead && (
            <div className="rc-notice">
              <span>{readKeys ? 'Fotky se změnily.' : 'Údaje lze přečíst z fotky.'}</span>
              <Button onClick={() => void read(photos)}>Přečíst fotky</Button>
            </div>
          )}
          {warnings.map((code) => (
            <p className="rc-warn" key={code}>
              {warningText(code)}
            </p>
          ))}
          {error && (
            <p className="rc-error" role="alert">
              {error}
            </p>
          )}
          <div className="rc-fg rc-wf">
            {field('Název', name, setName, { key: 'name', wide: true })}
            {field('Datum nákupu', boughtText, setBoughtText, {
              key: 'bought',
              mode: 'numeric',
              placeholder: 'DD. MM. RRRR',
            })}
            {field('Konec záruky', untilText, setUntilText, {
              key: 'until',
              mode: 'numeric',
              placeholder: 'DD. MM. RRRR',
            })}
            {field('Obchod', shop, setShop)}
            {field('Cena (Kč)', priceText ?? czkInput(priceH), setPriceText, {
              key: 'price',
              mode: 'decimal',
            })}
            {field('Sériové číslo', serial, setSerial, { wide: true })}
          </div>
          <div className="rc-fold-box rc-note-box">
            {noteOpen ? (
              <label className="rc-f rc-note">
                <span>Poznámka</span>
                <textarea
                  value={note}
                  data-wfield="note"
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            ) : (
              <button
                type="button"
                className="rc-fold"
                aria-expanded={false}
                onClick={() => {
                  setNoteOpen(true);
                  setFocus('note');
                }}
              >
                <span>
                  <b>Přidat poznámku</b>
                </span>
                <Icon name="plus" size={18} />
              </button>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
