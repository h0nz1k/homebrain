/**
 * Warranties view of the Účtenky page (#296): list by end date, add/edit/delete with or
 * without a receipt, optional photo reading. The end date is typed by a person or printed
 * on the paper; this view never invents it. `warranty/save` replaces the stored snapshot, so
 * edit always sends `price_h` (from the row, or the receipt line total when watching an item).
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { Button, ConfirmDialog, Icon, SearchField, Sheet } from '@homebrain/ui';
import { useEffect, useState } from 'react';
import {
  errorCode,
  type PhotoRef,
  type ReceiptsApi,
  type WarrantyDraft,
  type WarrantyRow,
  type WarrantyState,
} from './api.js';
import {
  calendarDate,
  capabilityHint,
  czk,
  dayInput,
  parseDay,
  WARRANTY_STATE,
  warningText,
} from './format.js';
import { Overlay } from './Overlay.js';
import { ShopMark } from './ShopMark.js';

const STATE_ICON: Record<WarrantyState, 'check' | 'clock' | 'alert'> = {
  active: 'check',
  ends_soon: 'clock',
  ended: 'alert',
};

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

/** List warranties and open the shared form with an optional receipt or item seed. */
export function WarrantyPane({
  api,
  seed,
  onConsumedSeed,
}: {
  api: ReceiptsApi;
  seed: WarrantySeed | null;
  onConsumedSeed: () => void;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<WarrantyRow[] | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<WarrantyRow | 'new' | null>(seed ? 'new' : null);
  const [removing, setRemoving] = useState<WarrantyRow | null>(null);
  const [reload, setReload] = useState(0);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const openPhoto =
    rows?.flatMap((row) => row.photos).find((entry) => entry.id === photoId) ?? null;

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

  const refreshPhotos = () => setReload((n) => n + 1);
  const empty = !error && rows?.length === 0 && !text.trim();

  return (
    <div className="rc-warr" data-testid="rc-warranties">
      <div className="rc-warr-toolbar">
        <SearchField
          value={text}
          onChange={setText}
          label="Hledat záruku"
          placeholder="Hledat záruku…"
        />
        {!empty && (
          <Button variant="primary" contrast="high" onClick={() => setEditing('new')}>
            Přidat záruku
          </Button>
        )}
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
              <Button variant="primary" contrast="high" onClick={() => setEditing('new')}>
                Přidat záruku
              </Button>
            </>
          )}
        </div>
      )}
      {rows?.map((row) => (
        <article className="rc-warr-row" key={row.id} data-testid="rc-warranty">
          <div className="rc-warr-info">
            {row.photos.length > 0 && (
              <div className="rc-photos">
                {row.photos.map((entry, index) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setPhotoId(entry.id)}
                    aria-label={`Fotka záruky ${index + 1}`}
                  >
                    <img src={entry.url} alt="" onError={refreshPhotos} />
                  </button>
                ))}
              </div>
            )}
            <div className="rc-warr-main">
              <strong>{row.name}</strong>
              <div className="rc-muted rc-warr-shop">
                {row.shop && <ShopMark shop={row.shop} size={22} />}
                {row.shop ? `${row.shop} · ` : ''}do {calendarDate(row.until)}
              </div>
              <div className="rc-state" data-state={row.state}>
                <Icon name={STATE_ICON[row.state]} size={16} />
                {WARRANTY_STATE[row.state]}
              </div>
            </div>
          </div>
          {row.price_h != null && <span className="rc-price">{czk(row.price_h)}</span>}
          <div className="rc-actions">
            <Button onClick={() => setEditing(row)}>Upravit</Button>
            <Button variant="danger" onClick={() => setRemoving(row)}>
              Smazat
            </Button>
          </div>
        </article>
      ))}
      {editing && (
        <WarrantyForm
          api={api}
          row={editing === 'new' ? null : editing}
          seed={editing === 'new' ? seed : null}
          onClose={() => {
            setEditing(null);
            onConsumedSeed();
          }}
          onSaved={() => {
            setEditing(null);
            onConsumedSeed();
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
            setReload((n) => n + 1);
          }}
        >
          Záruka zmizí i s fotkami. Účtenka zůstane.
        </ConfirmDialog>
      )}
      <Overlay open={!!openPhoto} title="Fotka záruky" onClose={() => setPhotoId(null)}>
        {openPhoto && <img src={openPhoto.url} alt="Fotka záruky" onError={refreshPhotos} />}
      </Overlay>
    </div>
  );
}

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
  onSaved: () => void;
}) {
  const [name, setName] = useState(row?.name ?? seed?.line_name ?? '');
  const [untilText, setUntilText] = useState(dayInput(row?.until ?? ''));
  const [boughtText, setBoughtText] = useState(dayInput(row?.bought_on ?? seed?.bought_on ?? ''));
  const [shop, setShop] = useState(row?.shop ?? seed?.shop ?? '');
  const [serial, setSerial] = useState(row?.serial ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [priceH, setPriceH] = useState<number | null>(row?.price_h ?? seed?.price_h ?? null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<PhotoPick[]>([]);
  const [stored, setStored] = useState<PhotoRef[]>(row?.photos ?? []);
  const [picking, setPicking] = useState(false);
  const [reading, setReading] = useState(false);
  const [capability, setCapability] = useState<{ available: boolean; hint: string } | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = stored.find((entry) => entry.id === previewId) ?? null;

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

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setPicking(true);
    setError(null);
    const next = [...photos];
    try {
      for (const file of Array.from(files)) {
        if (next.length >= 4) break;
        const dataUrl = await preparePhoto(file);
        const blob = await (await fetch(dataUrl)).blob();
        next.push({ key: `${Date.now()}-${next.length}`, file: blob, preview: dataUrl });
      }
      setPhotos(next);
    } catch {
      setError('Fotku se nepodařilo načíst');
    } finally {
      setPicking(false);
    }
  };

  const read = async () => {
    if (!photos.length) return;
    setReading(true);
    setError(null);
    try {
      const next = [...photos];
      const ids: string[] = [];
      for (let i = 0; i < next.length; i++) {
        if (!next[i]!.photo_id) {
          const uploaded = await api.upload(next[i]!.file);
          next[i] = { ...next[i]!, photo_id: uploaded.photo_id };
        }
        ids.push(next[i]!.photo_id!);
      }
      setPhotos(next);
      const draft: WarrantyDraft = await api.readWarranty(ids);
      if (draft.name) setName(draft.name);
      if (draft.bought_on) setBoughtText(dayInput(draft.bought_on));
      if (draft.until) setUntilText(dayInput(draft.until));
      if (draft.shop) setShop(draft.shop);
      if (draft.serial) setSerial(draft.serial);
      if (draft.price_h != null) setPriceH(draft.price_h);
      setWarnings(draft.warnings);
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

  const save = async () => {
    const until = parseDay(untilText);
    const bought = boughtText.trim() ? parseDay(boughtText) : null;
    if (!name.trim() || !untilText.trim()) {
      setError('Doplňte název a konec záruky');
      return;
    }
    if (!until) {
      setError('Zadejte platné datum');
      return;
    }
    if (boughtText.trim() && !bought) {
      setError('Zadejte platné datum nákupu');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const photo_ids: string[] = [];
      const next = [...photos];
      for (let i = 0; i < next.length; i++) {
        if (!next[i]!.photo_id) {
          const uploaded = await api.upload(next[i]!.file);
          next[i] = { ...next[i]!, photo_id: uploaded.photo_id };
        }
        photo_ids.push(next[i]!.photo_id!);
      }
      setPhotos(next);
      await api.saveWarranty({
        warranty_id: row?.id,
        name: name.trim(),
        until,
        bought_on: bought,
        receipt_id: row?.receipt_id ?? seed?.receipt_id ?? null,
        line_name: row?.line_name ?? seed?.line_name ?? null,
        shop: shop || null,
        price_h: priceH,
        serial: serial || null,
        note: note || null,
        photo_ids,
      });
      onSaved();
    } catch {
      setError('Nepodařilo se uložit – zkusit znovu');
    } finally {
      setBusy(false);
    }
  };

  const canRead = !!capability?.available && photos.length > 0 && !reading;

  return (
    <Sheet
      title={row ? 'Upravit záruku' : 'Přidat záruku'}
      onClose={onClose}
      stickyFooter
      closeLabel="Zavřít"
      data-testid="rc-warranty-form"
      footer={
        <Button
          variant="primary"
          contrast="high"
          onClick={save}
          loading={busy}
          disabled={busy || reading}
        >
          Uložit
        </Button>
      }
    >
      <div className="rc-form">
        <label className="rc-file">
          Vyfotit doklad
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void pick(e.target.files)}
          />
        </label>
        {picking && (
          <p className="rc-muted" role="status">
            Načítám fotky…
          </p>
        )}
        {reading && (
          <p className="rc-muted" role="status">
            Čtu fotky…
          </p>
        )}
        {stored.length > 0 && (
          <div className="rc-photos">
            {stored.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setPreviewId(entry.id)}
                aria-label={`Uložená fotka ${index + 1}`}
              >
                <img src={entry.url} alt="" onError={refreshStored} />
              </button>
            ))}
          </div>
        )}
        {photos.length > 0 && (
          <div className="rc-photo-pick">
            {photos.map((entry, index) => (
              <figure key={entry.key}>
                <img src={entry.preview} alt="" />
                <figcaption>{index + 1}.</figcaption>
                <Button
                  aria-label={`Odebrat fotku ${index + 1}`}
                  onClick={() => setPhotos((current) => current.filter((p) => p.key !== entry.key))}
                >
                  Odebrat
                </Button>
              </figure>
            ))}
          </div>
        )}
        {capability && !capability.available && <p className="rc-warn">{capability.hint}</p>}
        {photos.length > 0 && (
          <Button onClick={() => void read()} disabled={!canRead} loading={reading}>
            Přečíst fotky
          </Button>
        )}
        {warnings.map((code) => (
          <p className="rc-warn" key={code}>
            {warningText(code)}
          </p>
        ))}
        <label className="rc-field">
          Název
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="rc-field">
          Konec záruky
          <input
            inputMode="numeric"
            placeholder="DD. MM. RRRR"
            value={untilText}
            onChange={(e) => setUntilText(e.target.value)}
          />
        </label>
        <label className="rc-field">
          Datum nákupu
          <input
            inputMode="numeric"
            placeholder="DD. MM. RRRR"
            value={boughtText}
            onChange={(e) => setBoughtText(e.target.value)}
          />
        </label>
        <label className="rc-field">
          Obchod
          <input value={shop} onChange={(e) => setShop(e.target.value)} />
        </label>
        <label className="rc-field">
          Sériové číslo
          <input value={serial} onChange={(e) => setSerial(e.target.value)} />
        </label>
        <label className="rc-field">
          Poznámka
          <textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && (
          <p className="rc-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <Overlay open={!!preview} title="Fotka záruky" onClose={() => setPreviewId(null)}>
        {preview && <img src={preview.url} alt="Fotka záruky" onError={refreshStored} />}
      </Overlay>
    </Sheet>
  );
}
