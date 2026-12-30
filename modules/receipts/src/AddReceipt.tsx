/**
 * Add or edit a receipt (#296). Photos are uploaded and optionally read into a proposal;
 * nothing is stored until the person presses Uložit. Manual entry without a photo works,
 * and reading can be off (`photo/capability`). One `client_request_id` per save tap.
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { Button, Sheet } from '@homebrain/ui';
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
import { capabilityHint, czkInput, parseCzk, warningText } from './format.js';

interface PhotoPick {
  key: string;
  file: Blob;
  preview: string;
  photo_id?: string;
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

function joinLocal(day: string, time: string): string | null {
  const match = day.trim().match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (!match) return null;
  const stamp = new Date(
    Number(match[3]),
    Number(match[2]) - 1,
    Number(match[1]),
    Number((time || '00:00').split(':')[0] ?? 0),
    Number((time || '00:00').split(':')[1] ?? 0),
  );
  return Number.isNaN(stamp.getTime()) ? null : stamp.toISOString();
}

const emptyItem = (): ReceiptDraftItem => ({
  name: '',
  qty: 1,
  unit: 'ks',
  unit_price_h: null,
  total_h: null,
  discount_h: null,
});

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
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [draft, setDraft] = useState<ReceiptDraft | null>(editing ? fromDetail(editing) : null);
  const [dateText, setDateText] = useState(editing ? localDate(editing.at) : '');
  const [timeText, setTimeText] = useState(editing ? localTime(editing.at) : '');
  const [capability, setCapability] = useState<{ available: boolean; hint: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(newRequestId());
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(!!editing);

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

  const pick = async (files: FileList | null) => {
    if (!files) return;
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
      setDraft(proposal);
      setDateText(localDate(proposal.at));
      setTimeText(localTime(proposal.at));
      setManual(true);
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'ai_timeout'
          ? 'Čtení trvalo příliš dlouho – vyplňte účtenku ručně'
          : code === 'ai_unavailable'
            ? capabilityHint(null)
            : 'Účtenku se nepodařilo přečíst – vyplňte ji ručně',
      );
      setManual(true);
      setDraft((current) => {
        if (current) return current;
        const at = new Date().toISOString();
        setDateText(localDate(at));
        setTimeText(localTime(at));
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
      });
    } finally {
      setReading(false);
    }
  };

  const startManual = () => {
    const at = new Date().toISOString();
    setManual(true);
    setDateText(localDate(at));
    setTimeText(localTime(at));
    setDraft({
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
    });
  };

  const save = async () => {
    if (!draft || draft.total_h == null || !draft.at) {
      setError('Doplňte datum a celkovou částku');
      return;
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
        at: draft.at,
        total_h: draft.total_h,
        number: draft.number,
        barcode: draft.barcode,
        barcode_format: draft.barcode_format,
        items: draft.items.filter((item) => item.name.trim()),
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
          <Button variant="primary" onClick={save} loading={busy} disabled={busy}>
            Uložit
          </Button>
        ) : null
      }
    >
      <div className="rc-form">
        {!editing && (
          <>
            <label className="rc-file">
              Vyfotit
              <input
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                onChange={(event) => void pick(event.target.files)}
              />
            </label>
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
            {capability && !capability.available && <p className="rc-warn">{capability.hint}</p>}
            <div className="rc-actions">
              <Button
                onClick={() => void readPhotos()}
                disabled={!canRead || reading}
                loading={reading}
              >
                Přečíst fotky
              </Button>
              <Button onClick={startManual}>Zadat ručně</Button>
            </div>
          </>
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
            <label className="rc-field">
              Datum
              <input
                inputMode="numeric"
                placeholder="30. 12. 2026"
                value={dateText}
                onChange={(e) => {
                  setDateText(e.target.value);
                  setDraft({ ...draft, at: joinLocal(e.target.value, timeText) });
                }}
              />
            </label>
            <label className="rc-field">
              Čas
              <input
                inputMode="numeric"
                placeholder="18:22"
                value={timeText}
                onChange={(e) => {
                  setTimeText(e.target.value);
                  setDraft({ ...draft, at: joinLocal(dateText, e.target.value) });
                }}
              />
            </label>
            <label className="rc-field">
              Celkem (Kč)
              <input
                inputMode="decimal"
                value={czkInput(draft.total_h)}
                onChange={(e) => setDraft({ ...draft, total_h: parseCzk(e.target.value) })}
              />
            </label>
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
            {items.map((item, index) => (
              <fieldset className="rc-form" key={index}>
                <legend>Položka {index + 1}</legend>
                <label className="rc-field">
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
                    value={String(item.qty)}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, qty: Number(e.target.value.replace(',', '.')) || 0 };
                      setDraft({ ...draft, items: next });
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
                  Cena řádku (Kč)
                  <input
                    inputMode="decimal"
                    value={czkInput(item.total_h ?? null)}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, total_h: parseCzk(e.target.value) };
                      setDraft({ ...draft, items: next });
                    }}
                  />
                </label>
              </fieldset>
            ))}
            <Button onClick={() => setDraft({ ...draft, items: [...draft.items, emptyItem()] })}>
              Přidat položku
            </Button>
          </>
        )}
        {manual && !draft && <p>Vyplňte účtenku</p>}
        {error && (
          <p className="rc-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
