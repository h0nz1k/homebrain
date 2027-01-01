import { useState } from 'react';
import { Button, Icon, NBSP, Sheet, inlineMarks } from '@homebrain/ui';
import { czk, unitPriceLabel } from '@homebrain/module-family';
import type { OfferRow as Offer } from './api.js';
import { KUPI_SOURCE, keepUnits, validity } from './format.js';
import { MarksDetails } from './MarksButton.js';
import { OfferPicture, PICTURE_ERROR } from './OfferPicture.js';
import { Dots } from './OfferRow.js';
import { ShopName } from './ShopName.js';

/**
 * Detail of one offer (#303): the one sheet a row opens, from its name, detail line or icons.
 *
 * Order: picture, full name, price (with / without card), package and unit price, max. N ks,
 * shop with logo, validity, usual price, then symbols and allergens exactly as the icon sheet
 * of #302 showed them, „Na seznam“ and „Otevřít u obchodu“. A picture that fails to load is
 * dropped; a muted note then sits above the actions, so the name stays the first line.
 * Where it ends: repeats what the backend returned; no discount is computed and the picture
 * is requested only now, never in the list.
 */
export function OfferSheet({
  offer,
  now,
  busy,
  listAvailable,
  onAdd,
  onClose,
}: {
  offer: Offer;
  now: Date;
  busy: boolean;
  listAvailable: boolean;
  onAdd: (offer: Offer) => void;
  onClose: () => void;
}) {
  const name = keepUnits(offer.name);
  const unit = unitPriceLabel(offer.unit_price);
  const when = validity(offer.valid_from, offer.valid_to, now);
  const marks = inlineMarks({
    diet: offer.diet,
    diet_note: offer.diet_note,
    allergens: offer.allergens,
  });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = !!offer.image && failedUrl === offer.image.url;
  return (
    <Sheet
      title={<span className="hb-sr-only">{name}</span>}
      onClose={onClose}
      closeLabel="Zavřít"
      appearance="raised"
      dismissOnScrim
      data-testid="sp-offer-sheet"
    >
      <div className="sp-od" data-autofocus tabIndex={-1}>
        {offer.image && !failed && (
          <OfferPicture
            key={offer.image.url}
            image={offer.image}
            name={name}
            onError={() => setFailedUrl(offer.image?.url ?? null)}
          />
        )}
        <p className="sp-od-name" aria-hidden="true">
          {name}
        </p>
        <p className="sp-od-price">
          <strong>{czk(offer.price_h)}</strong>
          {offer.needs_card && <span className="sp-row-card">s kartou</span>}
          {offer.needs_card && offer.price_without_card_h !== null && (
            <span className="sp-od-nocard">bez karty {czk(offer.price_without_card_h)}</span>
          )}
        </p>
        {(offer.detail || unit || offer.max_qty) && (
          <p className="sp-od-detail">
            <Dots
              className="sp-row-parts"
              parts={[
                ...(offer.detail ? keepUnits(offer.detail).split(/\s+·\s+/) : []),
                unit && (
                  <span key="unit" className="sp-row-unit">
                    {unit}
                  </span>
                ),
                offer.max_qty && (
                  <span key="max" className="sp-row-max">
                    max.{NBSP}
                    {offer.max_qty}
                    {NBSP}ks
                  </span>
                ),
              ]}
            />
          </p>
        )}
        <p className="sp-od-shop">
          <ShopName shop={offer.shop} size="detail" />
          {offer.source === KUPI_SOURCE && <span className="sp-row-source">zdroj Kupi</span>}
        </p>
        <p className={when.later ? 'sp-od-when sp-row-later' : 'sp-od-when'}>
          {when.later && <Icon name="clock" size={16} />}
          {when.text}
        </p>
        {offer.usual && (
          <p className="sp-od-usual">
            Obvykle platíš {czk(offer.usual.price_h)}, ušetříš {czk(offer.usual.saving_h)}
            {offer.needs_card ? ' s kartou' : ''}
          </p>
        )}
        {marks.length > 0 && (
          <div className="sp-marks-sheet sp-od-marks">
            <MarksDetails marks={marks} allergens={offer.allergens} />
          </div>
        )}
        {failed && (
          <p className="sp-pic-error" data-testid="sp-pic-error">
            {PICTURE_ERROR}
          </p>
        )}
        <div className="sp-od-actions">
          {offer.on_list ? (
            <span className="sp-row-onlist">
              <Icon name="check" size={18} />
              už na seznamu
            </span>
          ) : (
            listAvailable && (
              <Button
                size="md"
                variant="primary"
                icon={<Icon name="plus" />}
                loading={busy}
                aria-label={`Na seznam: ${offer.name}`}
                onClick={() => onAdd(offer)}
              >
                Na seznam
              </Button>
            )
          )}
          {offer.url && (
            <a className="sp-od-link" href={offer.url} target="_blank" rel="noopener noreferrer">
              Otevřít u obchodu
            </a>
          )}
        </div>
      </div>
    </Sheet>
  );
}
