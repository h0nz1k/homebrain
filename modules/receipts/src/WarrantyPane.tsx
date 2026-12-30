/**
 * Warranties view of the Účtenky page (#296): list by end date, add/edit/delete with or
 * without a receipt, optional photo reading. The end date is typed by a person or printed
 * on the paper; this view never invents it.
 */
import { preparePhoto } from '@homebrain/catalogue-media';
import { Button, ConfirmDialog, Icon, SearchField, Sheet } from '@homebrain/ui';
import { useEffect, useState } from 'react';
import {
  errorCode,
  type ReceiptsApi,
  type WarrantyDraft,
  type WarrantyRow,
  type WarrantyState,
} from './api.js';
import { calendarDate, czk, WARRANTY_STATE, warningText } from './format.js';

const STATE_ICON: Record<WarrantyState, 'check' | 'clock' | 'alert'> = {
  active: 'check',
  ends_soon: 'clock',
  ended: 'alert',
};

export function WarrantyPane({
  api,
  seed,
  onConsumedSeed,
}: {
  api: ReceiptsApi;
  seed: { receipt_id: string; line_name?: string; shop: string; bought_on: string } | null;
  onConsumedSeed: () => void;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<WarrantyRow[] | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<WarrantyRow | 'new' | null>(seed ? 'new' : null);
  const [removing, setRemoving] = useState<WarrantyRow | null>(null);
  const [reload, setReload] = useState(0);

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

  return (
    <div className="rc-warr" data-testid="rc-warranties">
      <div className="rc-head">
        <SearchField
          value={text}
          onChange={setText}
          label="Hledat záruku"
          placeholder="Hledat záruku…"
        />
        <Button variant="primary" onClick={() => setEditing('new')}>
          Přidat záruku
        </Button>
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
          <p>Přidejte záruku k účtence nebo bez ní.</p>
        </div>
      )}
      {rows?.map((row) => (
        <article className="rc-warr-row" key={row.id} data-testid="rc-warranty">
          <div>
            <strong>{row.name}</strong>
            <div className="rc-muted">
              {row.shop ? `${row.shop} · ` : ''}do {calendarDate(row.until)}
            </div>
            <div className="rc-state">
              <Icon name={STATE_ICON[row.state]} size={16} />
              {WARRANTY_STATE[row.state]}
            </div>
          </div>
          <div className="rc-actions">
            {row.price_h != null && <span className="rc-price">{czk(row.price_h)}</span>}
            <Button onClick={() => setEditing(row)}>Upravit</Button>
            <Button variant="ghost" onClick={() => setRemoving(row)}>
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
  seed: { receipt_id: string; line_name?: string; shop: string; bought_on: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(row?.name ?? seed?.line_name ?? '');
  const [until, setUntil] = useState(row?.until ?? '');
  const [bought, setBought] = useState(row?.bought_on ?? seed?.bought_on ?? '');
  const [shop, setShop] = useState(row?.shop ?? seed?.shop ?? '');
  const [serial, setSerial] = useState(row?.serial ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoIds, setPhotoIds] = useState<string[]>([]);

  const read = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    try {
      const ids: string[] = [];
      for (const file of Array.from(files).slice(0, 4)) {
        const dataUrl = await preparePhoto(file);
        const blob = await (await fetch(dataUrl)).blob();
        ids.push((await api.upload(blob)).photo_id);
      }
      setPhotoIds(ids);
      const draft: WarrantyDraft = await api.readWarranty(ids);
      if (draft.name) setName(draft.name);
      if (draft.bought_on) setBought(draft.bought_on);
      if (draft.until) setUntil(draft.until);
      if (draft.shop) setShop(draft.shop);
      if (draft.serial) setSerial(draft.serial);
      setWarnings(draft.warnings);
      if (!draft.until) setError('Konec záruky na dokladu není – doplňte datum.');
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'ai_timeout'
          ? 'Čtení trvalo příliš dlouho – vyplňte záruku ručně'
          : 'Záruku se nepodařilo přečíst – vyplňte ji ručně',
      );
    }
  };

  const save = async () => {
    if (!name.trim() || !until) {
      setError('Doplňte název a konec záruky');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.saveWarranty({
        warranty_id: row?.id,
        name: name.trim(),
        until,
        bought_on: bought || null,
        receipt_id: row?.receipt_id ?? seed?.receipt_id ?? null,
        line_name: row?.line_name ?? seed?.line_name ?? null,
        shop: shop || null,
        serial: serial || null,
        note: note || null,
        photo_ids: photoIds,
      });
      onSaved();
    } catch {
      setError('Nepodařilo se uložit – zkusit znovu');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={row ? 'Upravit záruku' : 'Přidat záruku'}
      onClose={onClose}
      closeLabel="Zavřít"
      data-testid="rc-warranty-form"
      footer={
        <Button variant="primary" onClick={save} loading={busy} disabled={busy}>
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
            onChange={(e) => void read(e.target.files)}
          />
        </label>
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
          <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
        <label className="rc-field">
          Datum nákupu
          <input type="date" value={bought} onChange={(e) => setBought(e.target.value)} />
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
    </Sheet>
  );
}
