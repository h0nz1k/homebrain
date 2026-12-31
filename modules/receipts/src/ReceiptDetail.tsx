/**
 * Detail of one receipt (#296): shop, total, items, unexplained difference, photos, barcode
 * and parent actions. Line price on the right is the total after discount; `paid_h` is shown
 * only as a unit price. Imported receipts cannot be edited or deleted here.
 */
import { Button, Icon, Sheet } from '@homebrain/ui';
import { useEffect, useState } from 'react';
import type { ReceiptDetail as Detail, ReceiptsApi } from './api.js';
import { barcodeSvg, encodeBarcode } from './barcode.js';
import {
  czk,
  formatLabel,
  itemLineTotal,
  items,
  longDate,
  qtyLabel,
  shopName,
  unexplainedLabel,
  unitPriceLabel,
  warrantyUntil,
} from './format.js';
import { Overlay } from './Overlay.js';
import { ShopMark } from './ShopMark.js';

/** Show one receipt and pass the chosen warranty target to the parent form. */
export function ReceiptDetail({
  api,
  receiptId,
  phone,
  onBack,
  onEdit,
  onDelete,
  onWatch,
  reloadToken,
}: {
  api: ReceiptsApi;
  receiptId: string;
  phone: boolean;
  onBack: () => void;
  onEdit: (detail: Detail) => void;
  onDelete: (detail: Detail) => void;
  onWatch: (detail: Detail, lineName?: string) => void;
  reloadToken: number;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [choosingWarranty, setChoosingWarranty] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .get(receiptId)
      .then((value) => {
        if (!live) return;
        setDetail(value);
        setError(false);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [api, receiptId, reloadToken, tick]);

  // Signed photo URLs last five minutes; a failed image asks for a fresh receipt.
  const refreshPhotos = () => setTick((n) => n + 1);

  if (error) {
    return (
      <div className="rc-detail" data-testid="rc-detail">
        {phone && (
          <button
            type="button"
            className="rc-icon-btn rc-detail-back"
            onClick={onBack}
            aria-label="Zpět"
          >
            <Icon name="chevron" size={22} />
          </button>
        )}
        <p className="rc-error">Účtenku se nepodařilo načíst</p>
        <Button onClick={() => setTick((n) => n + 1)}>Zkusit znovu</Button>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="rc-detail" data-testid="rc-detail" role="status">
        Načítám účtenku…
      </div>
    );
  }

  const encoded = detail.barcode ? encodeBarcode(detail.barcode, detail.barcode_format) : null;
  const warrantyFor = (name: string) => detail.warranties.find((w) => w.line_name === name);

  const availableItems = detail.items.filter((item) => !warrantyFor(item.name));

  return (
    <article className="rc-detail" data-testid="rc-detail">
      {phone && (
        <div className="rc-phone-bar">
          <button type="button" className="rc-icon-btn" onClick={onBack} aria-label="Zpět">
            <Icon name="chevron" size={22} />
          </button>
          <h2>Účtenka</h2>
        </div>
      )}
      <div className="rc-detail-top">
        <div>
          <h2 className="rc-detail-shop">
            <ShopMark shop={detail.shop} size={36} />
            {shopName(detail.shop) || 'Bez obchodu'}
          </h2>
          <p className="rc-total">{czk(detail.total_h)}</p>
          {detail.store && <p>{detail.store}</p>}
          <p className="rc-muted">{longDate(detail.day)}</p>
        </div>
      </div>
      {detail.unexplained_h ? (
        <p className="rc-warn">{unexplainedLabel(detail.unexplained_h)}</p>
      ) : null}
      <div>
        <div className="rc-month">
          <strong>Položky</strong>
          <span>{items(detail.items.length)}</span>
        </div>
        {detail.items.length === 0 ? (
          <p className="rc-muted">Na účtence nejsou žádné položky</p>
        ) : (
          <ul className="rc-items">
            {detail.items.map((item) => {
              const total = itemLineTotal(item);
              const warranty = warrantyFor(item.name);
              const unit = unitPriceLabel(item.paid_h, item.unit);
              return (
                <li className="rc-item" key={`${item.position}-${item.name}`}>
                  <div className="rc-item-main">
                    <div className="rc-item-name">{item.name}</div>
                    <div className="rc-muted">
                      {qtyLabel(item.qty, item.unit)}
                      {unit && item.qty !== 1 && ` · ${unit}`}
                    </div>
                    {warranty && (
                      <span className="rc-war">
                        <Icon name="lock" size={14} />
                        {warrantyUntil(warranty.until)}
                      </span>
                    )}
                  </div>
                  <div className="rc-price">{total != null ? czk(total) : ''}</div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {detail.photos.length > 0 && (
        <div className="rc-photos">
          {detail.photos.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setPhoto(entry.url)}
              aria-label={`Fotka účtenky ${index + 1}`}
            >
              <img src={entry.url} alt="" onError={refreshPhotos} />
            </button>
          ))}
        </div>
      )}
      {(detail.number || detail.barcode) && (
        <div className="rc-ident">
          {detail.number && <p className="rc-muted">Číslo {detail.number}</p>}
          {detail.barcode && (
            <button
              type="button"
              className="rc-barcode"
              data-testid="rc-barcode"
              onClick={() => setBarcodeOpen(true)}
            >
              {encoded ? (
                <span dangerouslySetInnerHTML={{ __html: barcodeSvg(encoded) }} />
              ) : (
                <>
                  <span className="rc-barcode-digits">{detail.barcode}</span>
                  <span>Typ kódu neznámý</span>
                  <span>Ukažte číslo nebo fotku účtenky.</span>
                </>
              )}
              {encoded && <span className="rc-barcode-digits">{detail.barcode}</span>}
            </button>
          )}
        </div>
      )}
      <div className="rc-actions rc-detail-actions">
        <Button
          onClick={() => {
            if (availableItems.length) setChoosingWarranty(true);
            else onWatch(detail);
          }}
        >
          Hlídat záruku
        </Button>
        {detail.origin === 'manual' && (
          <>
            <Button onClick={() => onEdit(detail)}>Upravit</Button>
            <Button variant="danger" onClick={() => onDelete(detail)}>
              Smazat
            </Button>
          </>
        )}
      </div>
      {choosingWarranty && (
        <Sheet
          title="Které zboží?"
          closeLabel="Zavřít"
          dismissOnScrim
          onClose={() => setChoosingWarranty(false)}
          data-testid="rc-warranty-picker"
        >
          <div className="rc-warranty-choices">
            {availableItems.map((item) => (
              <Button key={item.position} onClick={() => onWatch(detail, item.name)}>
                {item.name}
              </Button>
            ))}
            <Button onClick={() => onWatch(detail)}>Celá účtenka</Button>
          </div>
        </Sheet>
      )}
      <Overlay open={!!photo} title="Fotka účtenky" onClose={() => setPhoto(null)}>
        {photo && <img src={photo} alt="Fotka účtenky" onError={refreshPhotos} />}
      </Overlay>
      <Overlay open={barcodeOpen} title="Čárový kód" onClose={() => setBarcodeOpen(false)}>
        <div className="rc-barcode" data-testid="rc-barcode-full">
          <span className="rc-barcode-meta">
            {shopName(detail.shop) || 'Bez obchodu'} · {longDate(detail.day)}
          </span>
          {encoded ? (
            <>
              <span dangerouslySetInnerHTML={{ __html: barcodeSvg(encoded, 3, 120) }} />
              <span className="rc-barcode-digits">{detail.barcode}</span>
              <span>{formatLabel(detail.barcode_format)}</span>
            </>
          ) : (
            <>
              <span className="rc-barcode-digits">{detail.barcode}</span>
              <span>Typ kódu neznámý</span>
              <span>Ukažte číslo nebo fotku účtenky.</span>
            </>
          )}
        </div>
      </Overlay>
    </article>
  );
}
