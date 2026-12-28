import { Button, DietSymbols, Icon, NBSP } from '@homebrain/ui';
import { czk, shopName, unitPriceLabel } from '@homebrain/module-family';
import type { OfferRow as Offer } from './api.js';
import { startsOn, validUntil } from './format.js';

/**
 * One offer of the Nákupy page (#291): diet symbols in a fixed column before the name, the
 * price with „s kartou“ right at it, shop and validity, „Co kupujete“ facts and the add
 * button – or „už na seznamu“ when an open list item already names it.
 *
 * Where it ends: shows what the backend returned; no discount is computed (there is no
 * regular price), a missing symbol means only „not labelled“.
 */
export function OfferRow({
  offer,
  now,
  busy,
  listAvailable,
  reserve,
  onAdd,
}: {
  offer: Offer;
  now: Date;
  busy: boolean;
  listAvailable: boolean;
  /** Keep the symbol column when another row of the list has a label (names line up). */
  reserve: boolean;
  onAdd: (offer: Offer) => void;
}) {
  const unit = unitPriceLabel(offer.unit_price);
  const when = offer.starts_later && offer.valid_from ? null : validUntil(offer.valid_to, now);
  return (
    <li className="sp-row" data-testid="sp-row">
      <DietSymbols diet={offer.diet} text="wide" stack reserve={reserve} className="sp-row-diet" />
      <div className="sp-row-main">
        <p className="sp-row-name">{offer.name}</p>
        {offer.detail && <p className="sp-row-detail">{offer.detail}</p>}
        <p className="sp-row-meta">
          <strong>{shopName(offer.shop)}</strong>
          {when && <span>{when}</span>}
          {offer.starts_later && offer.valid_from && (
            <span className="sp-row-later">
              <Icon name="clock" size={16} />
              {startsOn(offer.valid_from, now)}
            </span>
          )}
          {unit && <span>{unit}</span>}
        </p>
        {offer.usual && (
          <p className="sp-row-usual">
            <Icon name="check" size={16} />
            <span>
              obvykle {czk(offer.usual.price_h)} · ušetříš {czk(offer.usual.saving_h)}
            </span>
          </p>
        )}
        {(offer.diet_note || offer.max_qty) && (
          <p className="sp-row-tags">
            {offer.diet_note === 'k_free' && (
              <span className="hb-pill sp-tag">řada K-Free, ověř na obalu</span>
            )}
            {offer.diet_note === 'mixed' && (
              <span className="hb-pill sp-tag">jen některé druhy, ověř na obalu</span>
            )}
            {offer.max_qty && (
              <span className="hb-pill sp-tag">
                max.{NBSP}
                {offer.max_qty}
                {NBSP}ks
              </span>
            )}
          </p>
        )}
      </div>
      <p className="sp-row-price">
        <strong>{czk(offer.price_h)}</strong>
        {offer.needs_card && (
          <span className="sp-row-card">
            s kartou
            {offer.price_without_card_h !== null && (
              <>
                {' · bez ní '}
                {czk(offer.price_without_card_h)}
              </>
            )}
          </span>
        )}
      </p>
      <div className="sp-row-action">
        {offer.on_list ? (
          <span className="sp-row-onlist">
            <Icon name="check" size={18} />
            už na seznamu
          </span>
        ) : (
          listAvailable && (
            <Button
              size="md"
              className="sp-add"
              icon={<Icon name="plus" />}
              loading={busy}
              aria-label={`Na seznam: ${offer.name}`}
              onClick={() => onAdd(offer)}
            >
              Na seznam
            </Button>
          )
        )}
      </div>
    </li>
  );
}
