/**
 * Add or edit a receipt (#296). A new receipt starts with a choice (camera, gallery, manual);
 * picked photos are uploaded and read into a proposal when reading is available. The review
 * shows the photo next to the data (one column without a photo): a summary card that opens
 * the receipt fields, compact item rows that open one inline editor, and a live sum check.
 *
 * Where it ends: nothing is stored until Uložit; one `client_request_id` per form. Untouched
 * quantities and prices are saved exactly as stored. A price offer (quantity × unit price)
 * is applied only on a tap. Invalid text blocks the save and focuses the field. It does not
 * invent a barcode format or highlight lines on the photo (the reader returns no positions).
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { Button, Icon, NBSP, Sheet, type IconName } from '@homebrain/ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  errorCode,
  newRequestId,
  type BarcodeFormat,
  type PhotoRef,
  type ReceiptDetail,
  type ReceiptDraft,
  type ReceiptsApi,
} from './api.js';
import {
  amount2,
  capabilityHint,
  count,
  czk,
  czkInput,
  formatLabel,
  items as itemsLabel,
  parseCzk,
  parseLocalStamp,
  qtyInput,
  qtyLabel,
  shopName,
  warningText,
} from './format.js';
import { RcIcon, type RcIconName } from './icons.js';
import { PhotoPane, type ShownPhoto } from './PhotoPane.js';
import {
  itemsForSave,
  rowLine,
  rowPrice,
  rowQty,
  rowUnitPrice,
  rowsOf,
  suggestion,
  sumStatus,
  type ItemRow,
  type RowField,
  type SumStatus,
} from './review.js';
import { ShopMark } from './ShopMark.js';

interface PhotoPick {
  key: string;
  file: Blob;
  preview: string;
  photo_id?: string;
}

interface Head {
  shop: string;
  store: string;
  date: string;
  time: string;
  total: string;
  number: string;
  barcode: string;
  format: BarcodeFormat | null;
}

type Focus =
  | { kind: 'field'; key: number; field: 'name' | RowField }
  | { kind: 'row'; key: number }
  | { kind: 'head'; field: 'date' | 'time' | 'total' | 'shop' }
  | { kind: 'sum' };

const WEEKDAY = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'] as const;

function localDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}

function localTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function headOf(draft: ReceiptDraft): Head {
  return {
    shop: draft.shop ?? '',
    store: draft.store ?? '',
    date: localDate(draft.at),
    time: localTime(draft.at),
    total: czkInput(draft.total_h),
    number: draft.number ?? '',
    barcode: draft.barcode ?? '',
    format: draft.barcode_format,
  };
}

function blankHead(): Head {
  const now = new Date().toISOString();
  return {
    shop: '',
    store: '',
    date: localDate(now),
    time: localTime(now),
    total: '',
    number: '',
    barcode: '',
    format: null,
  };
}

const emptyRow = (key: number): ItemRow => ({
  key,
  base: { name: '', qty: 1, unit: 'ks', unit_price_h: null, total_h: null, discount_h: null },
  name: '',
  unit: 'ks',
  qty: null,
  unitPrice: null,
  price: null,
});

/** „ne 20. 12. 2026 · 11:00“ for the summary card, or the typed text when it is invalid. */
function stampLabel(head: Head): string {
  const stamp = parseLocalStamp(head.date, head.time);
  if (!stamp.ok) return [head.date, head.time].filter(Boolean).join(' ');
  const at = new Date(stamp.iso);
  const day = `${WEEKDAY[at.getDay()]}${NBSP}${at.getDate()}.${NBSP}${at.getMonth() + 1}.${NBSP}${at.getFullYear()}`;
  return head.time.trim() ? `${day} · ${head.time.trim()}` : day;
}

function unitPriceTitle(unit: string): string {
  const u = unit.trim().toLowerCase();
  if (!u || u === 'ks') return 'Cena za kus';
  return `Cena za ${u}`;
}

/** Sum status line: icon, headline and the exact amounts. */
function statusView(status: SumStatus): {
  tone: 'ok' | 'warn' | 'info';
  icon: IconName;
  title: string;
  detail?: string;
} {
  switch (status.kind) {
    case 'match':
      return { tone: 'ok', icon: 'check', title: 'Součet položek sedí' };
    case 'over':
    case 'under':
      return {
        tone: 'warn',
        icon: 'alert',
        title: `Součet položek je o ${czk(Math.abs(status.diff_h))} ${status.kind === 'over' ? 'vyšší' : 'nižší'}`,
        detail: `${amount2(status.items_h)} místo ${amount2(status.total_h)}${NBSP}Kč`,
      };
    case 'unknown':
      return {
        tone: 'info',
        icon: 'info',
        title: 'Součet nejde ověřit',
        detail: `U ${count(status.missing, 'položky', 'položek', 'položek')} chybí cena`,
      };
    case 'empty':
      return { tone: 'info', icon: 'info', title: 'Součet nejde ověřit', detail: 'Bez položek' };
    default:
      return { tone: 'info', icon: 'info', title: 'Doplňte celkovou částku' };
  }
}

/** One choice of the start sheet (camera, gallery, manual). */
function StartOption({
  icon,
  title,
  note,
  onClick,
  primary,
  disabled,
}: {
  icon: RcIconName | 'edit';
  title: string;
  note: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="rc-opt"
      data-primary={primary || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="rc-opt-icon" aria-hidden="true">
        {icon === 'edit' ? <Icon name="edit" size={24} /> : <RcIcon name={icon} size={24} />}
      </span>
      <span className="rc-opt-text">
        <b>{title}</b>
        <span>{note}</span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

/** Review photos or edit a receipt draft before submitting it through the receipt API. */
export function AddReceipt({
  api,
  open,
  editing,
  onClose,
  onSaved,
}: {
  api: ReceiptsApi;
  open: boolean;
  editing: ReceiptDetail | null;
  onClose: () => void;
  onSaved: (receiptId: string) => void;
}) {
  const [stage, setStage] = useState<'start' | 'review'>(editing ? 'review' : 'start');
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [stored, setStored] = useState<PhotoRef[]>(editing?.photos ?? []);
  const [head, setHead] = useState<Head>(() =>
    editing ? headOf(fromDetail(editing)) : blankHead(),
  );
  const [rows, setRows] = useState<ItemRow[]>(() =>
    editing ? rowsOf(fromDetail(editing).items) : [emptyRow(0)],
  );
  const nextKey = useRef(1000);
  const [meta, setMeta] = useState<{ duplicate: boolean; warnings: string[] }>({
    duplicate: false,
    warnings: [],
  });
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [headOpen, setHeadOpen] = useState(false);
  const [identOpen, setIdentOpen] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [capability, setCapability] = useState<{ available: boolean; hint: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(newRequestId());
  const [reading, setReading] = useState(false);
  const [readKeys, setReadKeys] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const replace = useRef(false);
  const form = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api
      .capability()
      .then((value) =>
        setCapability({ available: value.available, hint: capabilityHint(value.hint) }),
      )
      .catch(() => setCapability({ available: false, hint: capabilityHint(null) }));
  }, [open, api]);

  // Move focus after the editor opened or closed (the target exists only after render).
  useLayoutEffect(() => {
    if (!focus || !form.current) return;
    const root = form.current;
    const target =
      focus.kind === 'field'
        ? root.querySelector<HTMLElement>(`[data-row="${focus.key}"] [data-field="${focus.field}"]`)
        : focus.kind === 'row'
          ? root.querySelector<HTMLElement>(`[data-row="${focus.key}"] .rc-ir`)
          : focus.kind === 'head'
            ? root.querySelector<HTMLElement>(`[data-head="${focus.field}"]`)
            : root.querySelector<HTMLElement>('.rc-sum');
    target?.focus();
    target?.scrollIntoView?.({ block: 'nearest' });
    setFocus(null);
  }, [focus]);

  const status = sumStatus(rows, parseCzk(head.total));
  const mismatch = status.kind === 'over' || status.kind === 'under';
  const photoKeys = photos.map((p) => p.key).join('|');

  const applyDraft = (next: ReceiptDraft) => {
    setHead(headOf(next));
    const key = nextKey.current;
    nextKey.current += next.items.length + 1;
    setRows(next.items.length ? rowsOf(next.items, key) : [emptyRow(key)]);
    // The live sum check replaces the reader's one-off `sum_mismatch`: it stays true after edits.
    setMeta({
      duplicate: !!next.duplicate_of,
      warnings: next.warnings.filter((code) => code !== 'sum_mismatch'),
    });
    setOpenRow(null);
    setHeadOpen(!next.shop && next.total_h == null);
  };

  const uploadAll = async (list: PhotoPick[]) => {
    const ids: string[] = [];
    const next = [...list];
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

  const readPhotos = async (list: PhotoPick[]) => {
    setReading(true);
    setError(null);
    try {
      const ids = await uploadAll(list);
      const proposal = await api.read(ids);
      applyDraft(proposal);
      setReadKeys(list.map((p) => p.key).join('|'));
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'ai_timeout'
          ? 'Čtení trvalo příliš dlouho – vyplňte účtenku ručně'
          : code === 'ai_unavailable'
            ? capabilityHint(null)
            : 'Účtenku se nepodařilo přečíst – vyplňte ji ručně',
      );
      setHeadOpen(true);
    } finally {
      setReading(false);
    }
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setPicking(true);
    const fresh = replace.current;
    replace.current = false;
    const next = fresh ? [] : [...photos];
    for (const file of Array.from(files)) {
      if (next.length >= 4) break;
      try {
        const dataUrl = await preparePhoto(file);
        const blob = await (await fetch(dataUrl)).blob();
        next.push({ key: `${Date.now()}-${next.length}`, file: blob, preview: dataUrl });
      } catch {
        setError('Fotku se nepodařilo načíst');
      }
    }
    setPhotos(next);
    setPicking(false);
    if (!next.length) return;
    const first = stage === 'start' || fresh;
    setStage('review');
    if (first) {
      if (capability?.available !== false) void readPhotos(next);
      else setHeadOpen(true);
    }
  };

  const openPicker = (which: 'camera' | 'gallery', fresh = false) => {
    const input = which === 'camera' ? cameraInput.current : galleryInput.current;
    replace.current = fresh;
    if (input) input.value = '';
    input?.click();
  };

  const startManual = () => {
    setStage('review');
    setHeadOpen(true);
  };

  const patchRow = (key: number, patch: Partial<ItemRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const openEditor = (key: number) => {
    setOpenRow(key);
    setFocus({ kind: 'field', key, field: 'name' });
  };
  const closeEditor = (key: number) => {
    setOpenRow(null);
    setFocus({ kind: 'row', key });
  };
  const removeRow = (key: number) => {
    const index = rows.findIndex((row) => row.key === key);
    const rest = rows.filter((row) => row.key !== key);
    setRows(rest);
    setOpenRow(null);
    const neighbour = rest[Math.min(index, rest.length - 1)];
    setFocus(neighbour ? { kind: 'row', key: neighbour.key } : { kind: 'sum' });
  };
  const addRow = () => {
    const key = nextKey.current++;
    setRows((current) => [...current, emptyRow(key)]);
    openEditor(key);
  };

  const save = async () => {
    const stamp = parseLocalStamp(head.date, head.time);
    if (!stamp.ok) {
      setError(stamp.reason === 'time' ? 'Zadejte platný čas' : 'Zadejte platné datum');
      setHeadOpen(true);
      setFocus({ kind: 'head', field: stamp.reason === 'time' ? 'time' : 'date' });
      return;
    }
    const total_h = parseCzk(head.total);
    if (total_h == null) {
      setError(head.total.trim() ? 'Zadejte platnou částku' : 'Doplňte datum a celkovou částku');
      setHeadOpen(true);
      setFocus({ kind: 'head', field: 'total' });
      return;
    }
    const checked = itemsForSave(rows);
    if (!checked.ok) {
      setError(checked.field === 'qty' ? 'Zadejte platné množství' : 'Zadejte platnou částku');
      setOpenRow(checked.key);
      setFocus({ kind: 'field', key: checked.key, field: checked.field });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const photo_ids = photos.length ? await uploadAll(photos) : [];
      const saved = await api.save({
        receipt_id: editing?.id,
        client_request_id: requestId.current,
        shop: head.shop,
        store: head.store || null,
        at: stamp.iso,
        total_h,
        number: head.number || null,
        barcode: head.barcode || null,
        barcode_format: head.format,
        items: checked.items,
        photo_ids,
      });
      onSaved(saved.receipt_id);
    } catch {
      setError('Nepodařilo se uložit – zkusit znovu');
    } finally {
      setBusy(false);
    }
  };

  const refreshStored = () => {
    if (!editing) return;
    void api
      .get(editing.id)
      .then((detail) => setStored(detail.photos))
      .catch(() => undefined);
  };

  if (!open) return null;

  const inputs = (
    <>
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-testid="rc-camera-input"
        onChange={(event) => void pick(event.target.files)}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="rc-gallery-input"
        onChange={(event) => void pick(event.target.files)}
      />
    </>
  );

  if (stage === 'start') {
    return (
      <Sheet title="Přidat účtenku" onClose={onClose} closeLabel="Zavřít" data-testid="rc-start">
        <div className="rc-start">
          {inputs}
          <StartOption
            icon="camera"
            title="Vyfotit"
            note={
              capability?.available === false
                ? 'Fotka se uloží, údaje vyplníte'
                : 'Údaje se přečtou z fotky'
            }
            primary
            disabled={picking}
            onClick={() => openPicker('camera')}
          />
          <StartOption
            icon="image"
            title="Vybrat z galerie"
            note="Až 4 fotky jedné účtenky"
            disabled={picking}
            onClick={() => openPicker('gallery')}
          />
          <StartOption
            icon="edit"
            title="Zadat ručně"
            note="Bez fotky"
            disabled={picking}
            onClick={startManual}
          />
          {capability && !capability.available && <p className="rc-warn">{capability.hint}</p>}
          {picking && (
            <p className="rc-muted" role="status">
              Načítám fotky…
            </p>
          )}
          {error && (
            <p className="rc-error" role="alert">
              {error}
            </p>
          )}
          <p className="rc-muted rc-start-note">Nic se neuloží, dokud účtenku nezkontrolujete.</p>
        </div>
      </Sheet>
    );
  }

  const shown: ShownPhoto[] = photos.length
    ? photos.map((p) => ({ key: p.key, url: p.preview, removable: true }))
    : stored.map((p) => ({ key: p.id, url: p.url }));
  const hasPhoto = shown.length > 0;
  const title = editing ? 'Upravit účtenku' : hasPhoto ? 'Zkontroluj účtenku' : 'Přidat účtenku';
  const view = statusView(status);
  const changedPhotos =
    !editing && !!capability?.available && readKeys !== null && readKeys !== photoKeys;
  const named = rows.filter((row) => row.name.trim()).length;

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    extra: {
      mode?: 'numeric' | 'decimal';
      placeholder?: string;
      data?: Record<string, string>;
      className?: string;
      invalid?: boolean;
      warn?: boolean;
    } = {},
  ) => (
    <label
      className={`rc-f ${extra.className ?? ''}`}
      data-invalid={extra.invalid || undefined}
      data-warn={extra.warn || undefined}
    >
      <span>{label}</span>
      <input
        value={value}
        inputMode={extra.mode}
        placeholder={extra.placeholder}
        aria-invalid={extra.invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
        {...extra.data}
      />
    </label>
  );

  const setHeadField = (key: keyof Head) => (value: string) =>
    setHead((current) => ({ ...current, [key]: value }));

  const stampCheck = parseLocalStamp(head.date, head.time);
  const stampOk = stampCheck.ok;
  const stampBad = stampCheck.ok ? null : stampCheck.reason;
  const totalOk = parseCzk(head.total) != null;

  const summary = headOpen ? (
    <div className="rc-head-fields" id="rc-head-fields">
      <div className="rc-fg">
        {field('Obchod', head.shop, setHeadField('shop'), {
          className: 'rc-f-wide',
          data: { 'data-head': 'shop' },
        })}
        {field('Prodejna', head.store, setHeadField('store'), { className: 'rc-f-wide' })}
        {field('Datum', head.date, setHeadField('date'), {
          mode: 'numeric',
          placeholder: 'DD. MM. RRRR',
          data: { 'data-head': 'date' },
          invalid: stampBad === 'date' || stampBad === 'empty',
        })}
        {field('Čas', head.time, setHeadField('time'), {
          mode: 'numeric',
          placeholder: 'HH:MM',
          data: { 'data-head': 'time' },
          invalid: stampBad === 'time',
        })}
        {field('Celkem (Kč)', head.total, setHeadField('total'), {
          mode: 'decimal',
          className: 'rc-f-total',
          data: { 'data-head': 'total' },
          invalid: !!head.total.trim() && !totalOk,
        })}
      </div>
      <div className="rc-ed-actions">
        <Button
          variant="primary"
          contrast="high"
          onClick={() => {
            setHeadOpen(false);
            setFocus({ kind: 'sum' });
          }}
        >
          Hotovo
        </Button>
      </div>
    </div>
  ) : (
    <button
      type="button"
      className="rc-sum"
      aria-expanded={false}
      aria-controls="rc-head-fields"
      onClick={() => {
        setHeadOpen(true);
        setFocus({ kind: 'head', field: 'shop' });
      }}
    >
      <ShopMark shop={head.shop} size={40} />
      <span className="rc-sum-main">
        <b>{shopName(head.shop) || 'Obchod nevyplněn'}</b>
        {head.store && <span>{head.store}</span>}
        <span data-invalid={!stampOk || undefined}>{stampLabel(head) || 'Datum nevyplněno'}</span>
      </span>
      <strong className="rc-sum-total" data-invalid={!totalOk || undefined}>
        {totalOk ? `${amount2(parseCzk(head.total)!)}${NBSP}Kč` : head.total || '–'}
      </strong>
      <Icon name="chevron" size={16} />
      <span className="rc-vh">Upravit obchod, datum a částku</span>
    </button>
  );

  const itemRow = (row: ItemRow) => {
    const tip = suggestion(row);
    const qty = rowQty(row);
    const unit = rowUnitPrice(row);
    const price = rowPrice(row);
    const invalid = !qty.ok || !unit.ok || !price.ok;
    const discount = row.base.discount_h ?? 0;
    if (openRow === row.key) {
      const label = row.name.trim() || 'Nová položka';
      return (
        <li className="rc-ed" key={row.key} data-row={row.key}>
          <div className="rc-ed-grid" role="group" aria-label={`Položka: ${label}`}>
            <div className="rc-ed-name">
              {field('Název', row.name, (name) => patchRow(row.key, { name }), {
                data: { 'data-field': 'name' },
              })}
              <Button
                className="rc-ed-remove"
                aria-label="Odebrat položku"
                icon={<Icon name="trash" size={20} />}
                onClick={() => removeRow(row.key)}
              />
            </div>
            {field(
              'Množství',
              row.qty ?? qtyInput(row.base.qty),
              (text) => patchRow(row.key, { qty: text }),
              { mode: 'decimal', data: { 'data-field': 'qty' }, invalid: !qty.ok },
            )}
            {field('Jednotka', row.unit, (text) => patchRow(row.key, { unit: text }))}
            {field(
              unitPriceTitle(row.unit),
              row.unitPrice ?? czkInput(row.base.unit_price_h ?? null),
              (text) => patchRow(row.key, { unitPrice: text }),
              { mode: 'decimal', data: { 'data-field': 'unitPrice' }, invalid: !unit.ok },
            )}
            {field(
              'Cena řádku (Kč)',
              row.price ?? czkInput(row.base.total_h ?? null),
              (text) => patchRow(row.key, { price: text }),
              {
                mode: 'decimal',
                data: { 'data-field': 'price' },
                invalid: !price.ok,
                warn: !!tip,
              },
            )}
          </div>
          {discount !== 0 && (
            <p className="rc-muted rc-ed-note">Sleva {czk(discount)} se odečte od ceny řádku.</p>
          )}
          {tip && (
            <p className="rc-hint">
              <Icon name="alert" size={18} />
              <span>
                Zadáno {amount2(tip.typed_h)}, ale {qtyInput(tip.qty)} × {amount2(tip.unit_price_h)}{' '}
                je <b>{amount2(tip.expected_h)}</b>
              </span>
            </p>
          )}
          <div className="rc-ed-actions">
            {tip ? (
              <>
                <Button onClick={() => closeEditor(row.key)}>Nechat {amount2(tip.typed_h)}</Button>
                <Button
                  variant="primary"
                  contrast="high"
                  onClick={() => {
                    patchRow(row.key, { price: czkInput(tip.expected_h) });
                    closeEditor(row.key);
                  }}
                >
                  Použít {amount2(tip.expected_h)}
                </Button>
              </>
            ) : (
              <Button variant="primary" contrast="high" onClick={() => closeEditor(row.key)}>
                Hotovo
              </Button>
            )}
          </div>
        </li>
      );
    }
    const line = rowLine(row);
    const flagged = invalid || (mismatch && !!tip);
    const unitShown = unit.ok && unit.value != null && qty.ok && qty.value !== 1;
    return (
      <li key={row.key} data-row={row.key}>
        <button
          type="button"
          className="rc-ir"
          aria-expanded={false}
          data-flag={flagged || undefined}
          onClick={() => openEditor(row.key)}
        >
          <span className="rc-ir-name">
            <span>{row.name.trim() || 'Nová položka'}</span>
            {discount > 0 && <em>sleva {czk(discount)}</em>}
          </span>
          <span className="rc-ir-qty">
            {qty.ok && qty.value != null ? qtyLabel(qty.value, row.unit || null) : row.qty}
            {unitShown && <span className="rc-ir-unit"> × {amount2(unit.value!)}</span>}
          </span>
          <span className="rc-ir-price" data-missing={line == null || undefined}>
            {line != null ? amount2(line) : 'bez ceny'}
          </span>
          {flagged ? (
            <span className="rc-ir-flag">
              <Icon name="alert" size={16} />
              <span className="rc-vh">
                {invalid ? 'Neplatný údaj' : 'Cena nesedí s množstvím a cenou za kus'}
              </span>
            </span>
          ) : (
            <Icon name="chevron" size={16} />
          )}
        </button>
      </li>
    );
  };

  const identSummary = [head.number, head.barcode].filter(Boolean).join(' · ');

  return (
    <Sheet
      title={title}
      onClose={onClose}
      stickyFooter
      closeLabel="Zavřít"
      data-testid="rc-add"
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
          {!editing && hasPhoto && (
            <Button
              className="rc-retake"
              icon={<RcIcon name="camera" size={18} />}
              disabled={reading || picking || busy}
              onClick={() => openPicker('camera', true)}
            >
              Vyfotit znovu
            </Button>
          )}
          <div className="rc-check" data-tone={view.tone} role="status" aria-live="polite">
            <Icon name={view.icon} size={20} />
            <span>
              <b>{view.title}</b>
              {view.detail && <span>{view.detail}</span>}
            </span>
          </div>
          <Button
            className="rc-save"
            variant={mismatch ? 'secondary' : 'primary'}
            contrast={mismatch ? undefined : 'high'}
            onClick={save}
            loading={busy}
            disabled={busy || reading}
          >
            {mismatch ? 'Uložit i s rozdílem' : 'Uložit účtenku'}
          </Button>
        </div>
      }
    >
      {inputs}
      <div className="rc-review" data-photo={hasPhoto || undefined}>
        {hasPhoto && (
          <PhotoPane
            photos={shown}
            label="Fotka účtenky"
            onError={editing ? refreshStored : undefined}
            onRemove={
              editing ? undefined : (key) => setPhotos((list) => list.filter((p) => p.key !== key))
            }
            onAdd={editing ? undefined : () => openPicker('gallery')}
            viewer={viewer}
            onViewer={setViewer}
          />
        )}
        <div className="rc-review-data rc-form" ref={form}>
          {reading && (
            <p className="rc-reading" role="status">
              <span className="hb-btn-spinner" aria-hidden="true" />
              Čtu účtenku…
            </p>
          )}
          {picking && (
            <p className="rc-muted" role="status">
              Načítám fotky…
            </p>
          )}
          {!editing && hasPhoto && capability && !capability.available && (
            <p className="rc-warn">{capability.hint}</p>
          )}
          {changedPhotos && (
            <div className="rc-notice">
              <span>Fotky se změnily.</span>
              <Button onClick={() => void readPhotos(photos)} disabled={reading || !photos.length}>
                Přečíst znovu
              </Button>
            </div>
          )}
          {meta.duplicate && (
            <p className="rc-warn">Podobná účtenka už v přehledu je. Uložit můžete i tak.</p>
          )}
          {meta.warnings.map((code) => (
            <p className="rc-warn" key={code}>
              {warningText(code)}
            </p>
          ))}
          {error && (
            <p className="rc-error" role="alert">
              {error}
            </p>
          )}
          {summary}
          <div className="rc-lh">
            <h3>Položky</h3>
            <span>{itemsLabel(named)}</span>
          </div>
          <ul className="rc-irows">{rows.map(itemRow)}</ul>
          <button type="button" className="rc-addl" onClick={addRow}>
            <Icon name="plus" size={18} />
            Přidat položku
          </button>
          <div className="rc-fold-box">
            <button
              type="button"
              className="rc-fold"
              aria-expanded={identOpen}
              aria-controls="rc-ident-fields"
              onClick={() => setIdentOpen((v) => !v)}
            >
              <span>
                <b>Číslo a čárový kód</b>
                <span>
                  {identSummary || 'Nevyplněno'}
                  {head.barcode && head.format ? ` · ${formatLabel(head.format)}` : ''}
                </span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            {identOpen && (
              <div className="rc-fg rc-ident-fields" id="rc-ident-fields">
                {field('Číslo účtenky', head.number, setHeadField('number'))}
                {field('Čárový kód', head.barcode, setHeadField('barcode'))}
                <label className="rc-f">
                  <span>Typ kódu</span>
                  <select
                    value={head.format ?? ''}
                    onChange={(event) =>
                      setHead((current) => ({
                        ...current,
                        format: (event.target.value || null) as BarcodeFormat | null,
                      }))
                    }
                  >
                    {(['', 'itf', 'code128', 'ean13'] as const).map((format) => (
                      <option key={format || 'none'} value={format}>
                        {format ? formatLabel(format) : 'Neznámý'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

function fromDetail(detail: ReceiptDetail): ReceiptDraft {
  return {
    shop: detail.shop,
    store: detail.store,
    at: detail.at,
    total_h: detail.total_h,
    number: detail.number,
    barcode: detail.barcode,
    barcode_format: detail.barcode_format,
    items: detail.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      unit: item.unit,
      code: item.code,
      unit_price_h: item.unit_price_h,
      total_h: item.total_h,
      discount_h: item.discount_h,
    })),
    unexplained_h: detail.unexplained_h,
    warnings: [],
    duplicate_of: null,
  };
}
