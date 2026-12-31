/**
 * Detail of one receipt (#296): shop, date, total, items, unexplained difference, barcode for
 * a claim, number and the actions „Fotka účtenky“ (only with a photo) and „Hlídat záruku“.
 * Line price on the right is the total after discount; `paid_h` is shown only as a unit
 * price. Upravit/Smazat sit behind one „Další akce“ button and only for manual receipts;
 * imported receipts cannot be edited or deleted here. Signed photo URLs are refreshed on error.
 */
import { Button, Icon, NBSP, Sheet } from '@homebrain/ui';
import { useEffect, useState } from 'react';
import type { ReceiptDetail as Detail, ReceiptsApi } from './api.js';
import { barcodeSvg, encodeBarcode } from './barcode.js';
import {
  amount2,
  czk,
  formatLabel,
  itemLineTotal,
  items,
  longDate,
  qtyLabel,
  shopName,
  unexplainedLabel,
  warrantyUntil,
} from './format.js';
import { RcIcon } from './icons.js';
import { MoreMenu } from './MoreMenu.js';
import { Overlay } from './Overlay.js';
import { PhotoViewer } from './PhotoPane.js';
import { ShopMark } from './ShopMark.js';

const WEEKDAY = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'] as const;

/** „po 28. 12. 2026“ */
function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  const date = new Date(y, m - 1, d);
  return `${WEEKDAY[date.getDay()]}${NBSP}${d}.${NBSP}${m}.${NBSP}${y}`;
}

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
  const [photoAt, setPhotoAt] = useState<number | null>(null);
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

  const phoneBar = phone && (
    <div className="rc-phone-bar">
      <button type="button" className="rc-round" onClick={onBack} aria-label="Zpět">
        <Icon name="chevron" size={22} />
      </button>
      <h2>Účtenka</h2>
    </div>
  );

  if (error) {
    return (
      <div className="rc-detail" data-testid="rc-detail">
        {phoneBar}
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
  const photos = detail.photos.map((p) => ({ key: p.id, url: p.url }));
  const manual = detail.origin === 'manual';

  return (
    <article className="rc-detail rc-rdetail" data-testid="rc-detail">
      {phoneBar}
      <div className="rc-dbody">
        <div className="rc-dh">
          <div className="rc-dh-main">
            <h2 className="rc-detail-shop">
              <ShopMark shop={detail.shop} size={36} />
              <span>{shopName(detail.shop) || 'Bez obchodu'}</span>
            </h2>
            <p className="rc-dh-meta">
              <span title={longDate(detail.day)}>{shortDay(detail.day)}</span>
              {detail.store && <span>{detail.store}</span>}
            </p>
          </div>
          <div className="rc-dh-acts">
            <strong className="rc-total">{czk(detail.total_h)}</strong>
            {manual && (
              <MoreMenu
                actions={[
                  { label: 'Upravit', onSelect: () => onEdit(detail) },
                  { label: 'Smazat', onSelect: () => onDelete(detail), danger: true },
                ]}
              />
            )}
          </div>
        </div>
        <div className="rc-dcols" data-aside={detail.number || detail.barcode ? '' : undefined}>
          <div className="rc-dmain">
            {detail.unexplained_h ? (
              <p className="rc-warn rc-unexplained">{unexplainedLabel(detail.unexplained_h)}</p>
            ) : null}
            <h3 className="rc-lines-head">{items(detail.items.length)}</h3>
            {detail.items.length === 0 ? (
              <p className="rc-muted">Na účtence nejsou žádné položky</p>
            ) : (
              <ul className="rc-lines">
                {detail.items.map((item) => {
                  const total = itemLineTotal(item);
                  const warranty = warrantyFor(item.name);
                  const unit = item.paid_h != null && item.qty !== 1 ? amount2(item.paid_h) : null;
                  return (
                    <li key={`${item.position}-${item.name}`}>
                      <span className="rc-line-name">
                        <span>{item.name}</span>
                        {warranty && (
                          <span className="rc-war">
                            <RcIcon name="shield" size={14} />
                            {warrantyUntil(warranty.until)}
                          </span>
                        )}
                      </span>
                      <span className="rc-line-qty">
                        {qtyLabel(item.qty, item.unit)}
                        {unit && ` × ${unit}`}
                      </span>
                      <span className="rc-line-price">{total != null ? czk(total) : ''}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="rc-detail-actions">
              {photos.length > 0 && (
                <Button icon={<RcIcon name="image" size={18} />} onClick={() => setPhotoAt(0)}>
                  Fotka účtenky
                </Button>
              )}
              <Button
                icon={<RcIcon name="shield" size={18} />}
                onClick={() => {
                  if (availableItems.length) setChoosingWarranty(true);
                  else onWatch(detail);
                }}
              >
                Hlídat záruku
              </Button>
            </div>
          </div>
          {(detail.number || detail.barcode) && (
            <aside className="rc-ident">
              {detail.barcode && (
                <>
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
                  <p className="rc-cap">Kód pro reklamaci</p>
                </>
              )}
              {detail.number && (
                <dl className="rc-number">
                  <dt>Číslo účtenky</dt>
                  <dd>{detail.number}</dd>
                </dl>
              )}
            </aside>
          )}
        </div>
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
      <PhotoViewer
        photos={photos}
        index={photoAt ?? 0}
        onIndex={setPhotoAt}
        open={photoAt != null}
        onClose={() => setPhotoAt(null)}
        label="Fotka účtenky"
        onError={refreshPhotos}
      />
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
