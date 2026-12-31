/**
 * Add or edit a receipt (#296). Photos are uploaded and optionally read into a proposal;
 * nothing is stored until the person presses Uložit. Manual entry without a photo works,
 * and reading can be off (`photo/capability`). Amount, quantity, date and time stay as typed
 * text and are parsed on change and save; invalid text blocks Uložit. One `client_request_id`
 * per save tap. This form does not invent a barcode format.
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { Button, Icon, Sheet } from '@homebrain/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  errorCode,
  newRequestId,
  type BarcodeFormat,
  type ReceiptDetail,
  type ReceiptDraft,
  type ReceiptDraftItem,
  type ReceiptsApi,
} from './api.js';
import {
  capabilityHint,
  czkInput,
  parseCzk,
  parseLocalStamp,
  parseQty,
  qtyInput,
  warningText,
} from './format.js';

interface PhotoPick {
  key: string;
  file: Blob;
  preview: string;
  photo_id?: string;
}

interface ItemText {
  qty: string | null;
  price: string;
}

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

const emptyItem = (): ReceiptDraftItem => ({
  name: '',
  qty: 1,
  unit: 'ks',
  unit_price_h: null,
  total_h: null,
  discount_h: null,
});

function itemTextsOf(items: ReceiptDraftItem[]): ItemText[] {
  return items.map((item) => ({
    qty: null,
    price: czkInput(item.total_h ?? null),
  }));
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

function blankDraft(at: string): ReceiptDraft {
  return {
    shop: '',
    store: '',
    at,
    total_h: null,
    number: null,
    barcode: null,
    barcode_format: null,
    items: [emptyItem()],
    unexplained_h: null,
    warnings: [],
    duplicate_of: null,
  };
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
  const initial = editing ? fromDetail(editing) : null;
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [draft, setDraft] = useState<ReceiptDraft | null>(initial);
  const [dateText, setDateText] = useState(editing ? localDate(editing.at) : '');
  const [timeText, setTimeText] = useState(editing ? localTime(editing.at) : '');
  const [totalText, setTotalText] = useState(editing ? czkInput(editing.total_h) : '');
  const [itemTexts, setItemTexts] = useState<ItemText[]>(initial ? itemTextsOf(initial.items) : []);
  const [capability, setCapability] = useState<{ available: boolean; hint: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(newRequestId());
  const [reading, setReading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'photo' | 'manual'>('photo');
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    api
      .capability()
      .then((value) =>
        setCapability({ available: value.available, hint: capabilityHint(value.hint) }),
      )
      .catch(() => setCapability({ available: false, hint: capabilityHint(null) }));
  }, [open, api]);

  const canRead = !!capability?.available && photos.length > 0 && photos.length <= 4;
  const readHint = !capability
    ? null
    : !capability.available
      ? capability.hint
      : photos.length === 0
        ? 'Nejdřív vyberte fotku účtenky.'
        : photos.length > 4
          ? 'Najednou lze číst nejvýše 4 fotky.'
          : null;

  const applyDraft = (next: ReceiptDraft) => {
    setDraft(next);
    setDateText(localDate(next.at));
    setTimeText(localTime(next.at));
    setTotalText(czkInput(next.total_h));
    setItemTexts(itemTextsOf(next.items));
  };

  const pick = async (files: FileList | null) => {
    if (!files) return;
    setPicking(true);
    const next = [...photos];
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
  };

  const uploadAll = async () => {
    const ids: string[] = [];
    const next = [...photos];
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

  const readPhotos = async () => {
    setReading(true);
    setError(null);
    try {
      const ids = await uploadAll();
      const proposal = await api.read(ids);
      applyDraft(proposal);
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'ai_timeout'
          ? 'Čtení trvalo příliš dlouho – vyplňte účtenku ručně'
          : code === 'ai_unavailable'
            ? capabilityHint(null)
            : 'Účtenku se nepodařilo přečíst – vyplňte ji ručně',
      );
      setMode('manual');
      setDraft((current) => {
        if (current) return current;
        const at = new Date().toISOString();
        const next = blankDraft(at);
        setDateText(localDate(at));
        setTimeText(localTime(at));
        setTotalText('');
        setItemTexts(itemTextsOf(next.items));
        return next;
      });
    } finally {
      setReading(false);
    }
  };

  const startManual = () => {
    setMode('manual');
    if (!draft) applyDraft(blankDraft(new Date().toISOString()));
  };

  const save = async () => {
    if (!draft) return;
    const stamp = parseLocalStamp(dateText, timeText);
    if (!stamp.ok) {
      setError(stamp.reason === 'time' ? 'Zadejte platný čas' : 'Zadejte platné datum');
      return;
    }
    const total_h = parseCzk(totalText);
    if (total_h == null) {
      setError(totalText.trim() ? 'Zadejte platnou částku' : 'Doplňte datum a celkovou částku');
      return;
    }
    const items: ReceiptDraftItem[] = [];
    for (let i = 0; i < draft.items.length; i++) {
      const item = draft.items[i]!;
      const texts = itemTexts[i] ?? {
        qty: null,
        price: czkInput(item.total_h ?? null),
      };
      if (!item.name.trim()) continue;
      const qty = texts.qty === null ? item.qty : parseQty(texts.qty);
      if (qty == null || qty === 0) {
        setError('Zadejte platné množství');
        return;
      }
      const line = texts.price.trim() ? parseCzk(texts.price) : null;
      if (texts.price.trim() && line == null) {
        setError('Zadejte platnou částku');
        return;
      }
      items.push({ ...item, qty, total_h: line });
    }
    setBusy(true);
    setError(null);
    try {
      const photo_ids = photos.length ? await uploadAll() : [];
      const saved = await api.save({
        receipt_id: editing?.id,
        client_request_id: requestId.current,
        shop: draft.shop,
        store: draft.store,
        at: stamp.iso,
        total_h,
        number: draft.number,
        barcode: draft.barcode,
        barcode_format: draft.barcode_format,
        items,
        photo_ids,
      });
      onSaved(saved.receipt_id);
    } catch {
      setError('Nepodařilo se uložit – zkusit znovu');
    } finally {
      setBusy(false);
    }
  };

  const title = editing ? 'Upravit účtenku' : 'Přidat účtenku';
  const formats: Array<BarcodeFormat | ''> = ['', 'itf', 'code128', 'ean13'];

  const items = useMemo(() => draft?.items ?? [], [draft]);

  if (!open) return null;
  return (
    <Sheet
      title={title}
      onClose={onClose}
      stickyFooter
      closeLabel="Zavřít"
      data-testid="rc-add"
      footer={
        draft ? (
          <Button variant="primary" contrast="high" onClick={save} loading={busy} disabled={busy}>
            Uložit
          </Button>
        ) : null
      }
    >
      <div className="rc-form">
        {!editing && (
          <div className="rc-choice" role="group" aria-label="Způsob zadání">
            <Button
              className="rc-choice-btn"
              aria-pressed={mode === 'photo'}
              icon={mode === 'photo' ? <Icon name="check" size={16} /> : undefined}
              disabled={reading || picking}
              onClick={() => {
                setMode('photo');
                photoInput.current?.click();
              }}
            >
              Vyfotit
            </Button>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              hidden
              onChange={(event) => void pick(event.target.files)}
            />
            <Button
              className="rc-choice-btn"
              aria-pressed={mode === 'manual'}
              icon={mode === 'manual' ? <Icon name="check" size={16} /> : undefined}
              disabled={reading || picking}
              onClick={startManual}
            >
              Zadat ručně
            </Button>
          </div>
        )}
        {picking && (
          <p className="rc-muted" role="status">
            Načítám fotky…
          </p>
        )}
        {!editing && (mode === 'photo' || photos.length > 0) && (
          <div className="rc-photo-controls">
            {photos.length > 0 && (
              <div className="rc-photo-pick">
                {photos.map((photo, index) => (
                  <figure key={photo.key}>
                    <img src={photo.preview} alt="" />
                    <figcaption>{index + 1}.</figcaption>
                    <Button
                      aria-label={`Odebrat fotku ${index + 1}`}
                      onClick={() =>
                        setPhotos((current) => current.filter((p) => p.key !== photo.key))
                      }
                    >
                      Odebrat
                    </Button>
                  </figure>
                ))}
              </div>
            )}
            {mode === 'photo' && (
              <Button
                onClick={() => void readPhotos()}
                disabled={!canRead || reading || picking}
                loading={reading}
              >
                Přečíst fotky
              </Button>
            )}
          </div>
        )}
        {!editing && mode === 'photo' && !canRead && readHint && (
          <p className={capability?.available ? 'rc-muted' : 'rc-warn'}>{readHint}</p>
        )}
        {draft && (
          <>
            {draft.duplicate_of && (
              <p className="rc-warn">Podobná účtenka už v přehledu je. Uložit můžete i tak.</p>
            )}
            {draft.warnings.map((code) => (
              <p className="rc-warn" key={code}>
                {warningText(code)}
              </p>
            ))}
            <div className="rc-form-row">
              <label className="rc-field">
                Obchod
                <input
                  value={draft.shop ?? ''}
                  onChange={(e) => setDraft({ ...draft, shop: e.target.value })}
                />
              </label>
              <label className="rc-field">
                Prodejna
                <input
                  value={draft.store ?? ''}
                  onChange={(e) => setDraft({ ...draft, store: e.target.value })}
                />
              </label>
            </div>
            <div className="rc-form-row">
              <label className="rc-field">
                Datum
                <input
                  inputMode="numeric"
                  placeholder="DD. MM. RRRR"
                  value={dateText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDateText(next);
                    const stamp = parseLocalStamp(next, timeText);
                    setDraft({ ...draft, at: stamp.ok ? stamp.iso : null });
                  }}
                />
              </label>
              <label className="rc-field">
                Čas
                <input
                  inputMode="numeric"
                  placeholder="HH:MM"
                  value={timeText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTimeText(next);
                    const stamp = parseLocalStamp(dateText, next);
                    setDraft({ ...draft, at: stamp.ok ? stamp.iso : null });
                  }}
                />
              </label>
            </div>
            <div className="rc-form-row">
              <label className="rc-field">
                Celkem (Kč)
                <input
                  inputMode="decimal"
                  value={totalText}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTotalText(next);
                    setDraft({ ...draft, total_h: parseCzk(next) });
                  }}
                />
              </label>
              <label className="rc-field">
                Typ kódu
                <select
                  value={draft.barcode_format ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      barcode_format: (e.target.value || null) as BarcodeFormat | null,
                    })
                  }
                >
                  {formats.map((format) => (
                    <option key={format || 'none'} value={format}>
                      {format === 'itf'
                        ? 'ITF'
                        : format === 'code128'
                          ? 'Code 128'
                          : format === 'ean13'
                            ? 'EAN-13'
                            : 'Neznámý'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="rc-form-row">
              <label className="rc-field">
                Číslo účtenky
                <input
                  value={draft.number ?? ''}
                  onChange={(e) => setDraft({ ...draft, number: e.target.value || null })}
                />
              </label>
              <label className="rc-field">
                Čárový kód
                <input
                  value={draft.barcode ?? ''}
                  onChange={(e) => setDraft({ ...draft, barcode: e.target.value || null })}
                />
              </label>
            </div>
            {items.map((item, index) => (
              <fieldset className="rc-item-fields" key={index}>
                <legend>Položka {index + 1}</legend>
                <label className="rc-field rc-span">
                  Název
                  <input
                    value={item.name}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, name: e.target.value };
                      setDraft({ ...draft, items: next });
                    }}
                  />
                </label>
                <label className="rc-field">
                  Množství
                  <input
                    inputMode="decimal"
                    value={itemTexts[index]?.qty ?? qtyInput(item.qty)}
                    onChange={(e) => {
                      const qty = e.target.value;
                      const nextTexts = [...itemTexts];
                      nextTexts[index] = { qty, price: nextTexts[index]?.price ?? '' };
                      setItemTexts(nextTexts);
                    }}
                  />
                </label>
                <label className="rc-field">
                  Jednotka
                  <input
                    value={item.unit ?? ''}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, unit: e.target.value };
                      setDraft({ ...draft, items: next });
                    }}
                  />
                </label>
                <label className="rc-field">
                  Cena řádku
                  <input
                    aria-label="Cena řádku (Kč)"
                    inputMode="decimal"
                    value={itemTexts[index]?.price ?? ''}
                    onChange={(e) => {
                      const price = e.target.value;
                      const nextTexts = [...itemTexts];
                      nextTexts[index] = {
                        qty: nextTexts[index]?.qty ?? null,
                        price,
                      };
                      setItemTexts(nextTexts);
                      const next = [...items];
                      next[index] = { ...item, total_h: parseCzk(price) };
                      setDraft({ ...draft, items: next });
                    }}
                  />
                </label>
              </fieldset>
            ))}
            <Button
              onClick={() => {
                setDraft({ ...draft, items: [...draft.items, emptyItem()] });
                setItemTexts((current) => [...current, { qty: null, price: '' }]);
              }}
            >
              Přidat položku
            </Button>
          </>
        )}
        {error && (
          <p className="rc-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
