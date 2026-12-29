import { Button, DietSymbols, Icon, NBSP } from '@homebrain/ui';
import { czk, shopName, unitPriceLabel } from '@homebrain/module-family';
import type { ReactNode } from 'react';
import type { OfferRow as Offer } from './api.js';
import { KUPI_SOURCE, keepUnits, validity } from './format.js';

/**
 * Parts shown as „a · b · c“: the dot is CSS (`.sp-dots`) and disappears where a line breaks;
 * screen readers get a hidden comma instead.
 */
function Dots({ className, parts }: { className: string; parts: ReactNode[] }) {
  const shown = parts.filter((part) => part !== null && part !== false && part !== '');
  return (
    <span className={`${className} sp-dots`}>
      {shown.map((part, i) => (
        <span key={i}>
          {i > 0 && <span className="hb-sr-only">, </span>}
          {part}
        </span>
      ))}
    </span>
  );
}

/**
 * One offer of the Nákupy page (#291), layout of mockup B: product info on the left with the
 * diet symbols as pills („bez lepku“ / „bez laktózy“) in the tag line under it, the price with
 * „s kartou“ (and „bez karty …“ on its own line) top right and the add button – or „už na
 * seznamu“ – a fixed gap under the price, on the phone too. Validity has its own line under
 * the shop; „·“ separators vanish where a line breaks. No reserved symbol column. Numbers
 * keep their units on one line.
 *
 * Where it ends: shows what the backend returned; no discount is computed (there is no
 * regular price), a missing symbol means only „not labelled“. An offer only the Kupi search
 * found says „zdroj Kupi“ in the meta line (duplicates are merged by the backend).
 */
export function OfferRow({
  offer,
  now,
  busy,
  listAvailable,
  onAdd,
}: {
  offer: Offer;
  now: Date;
  busy: boolean;
  listAvailable: boolean;
  onAdd: (offer: Offer) => void;
}) {
  const unit = unitPriceLabel(offer.unit_price);
  const when = validity(offer.valid_from, offer.valid_to, now);
  return (
    <li className="sp-row" data-testid="sp-row">
      <div className="sp-row-main">
        <p className="sp-row-name">{keepUnits(offer.name)}</p>
        {offer.detail && (
          <p className="sp-row-detail">
            <Dots className="sp-row-parts" parts={keepUnits(offer.detail).split(/\s+·\s+/)} />
          </p>
        )}
        <p className="sp-row-meta">
          <Dots
            className="sp-row-parts"
            parts={[
              <strong key="shop">{shopName(offer.shop)}</strong>,
              unit,
              offer.source === KUPI_SOURCE && (
                <span key="source" className="sp-row-source">
                  zdroj Kupi
                </span>
              ),
            ]}
          />
        </p>
        <p className={when.later ? 'sp-row-when sp-row-later' : 'sp-row-when'}>
          {when.later && <Icon name="clock" size={16} />}
          <span>{when.text}</span>
        </p>
        {offer.usual && (
          <p className="sp-row-usual">
            <Icon name="check" size={16} />
            <Dots
              className="sp-row-parts"
              parts={[
                `obvykle ${czk(offer.usual.price_h)}`,
                `ušetříš ${czk(offer.usual.saving_h)}`,
              ]}
            />
          </p>
        )}
        {(offer.diet.length > 0 || offer.diet_note || offer.max_qty) && (
          <p className="sp-row-tags">
            <DietSymbols diet={offer.diet} look="pills" />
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
      <div className="sp-row-side">
        <p className="sp-row-price">
          <strong>{czk(offer.price_h)}</strong>
          {offer.needs_card && <span className="sp-row-card">s kartou</span>}
          {offer.needs_card && offer.price_without_card_h !== null && (
            <span className="sp-row-nocard">bez karty {czk(offer.price_without_card_h)}</span>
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
      </div>
    </li>
  );
}
