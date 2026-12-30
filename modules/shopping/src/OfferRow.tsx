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
 * One offer of the Nákupy page (#291), layout of mockup B: product info on the left (the unit
 * price, always of the big price, stands by the package size) with the
 * diet symbols as pills („bez lepku“ / „bez laktózy“) in the tag line under it, then one line
 * with shop and validity, then the saving. On the right the price with „s kartou“, „bez karty …“
 * right after it, and the add button, or „už na seznamu“, a fixed gap
 * under it. On a phone the name runs up to the price, the tags take the full width and the
 * button closes the row on the right, level with the shop. Rows from 600 px show the shop and the saving in their own column, from 700 px
 * the button stands beside the price. „·“ separators vanish where a line breaks. No reserved
 * symbol column. Numbers keep their units on one line.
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
        <div className="sp-row-info">
          <p className="sp-row-name">{keepUnits(offer.name)}</p>
          {(offer.detail || unit) && (
            <p className="sp-row-detail">
              <Dots
                className="sp-row-parts"
                parts={[
                  ...(offer.detail ? keepUnits(offer.detail).split(/\s+·\s+/) : []),
                  unit && (
                    <span key="unit" className="sp-row-unit">
                      {unit}
                    </span>
                  ),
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
                <span className="hb-pill sp-tag">možná jen některé druhy, ověř na obalu</span>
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
        <div className="sp-row-facts">
          <p className="sp-row-meta">
            <Dots
              className="sp-row-parts"
              parts={[
                <strong key="shop">{shopName(offer.shop)}</strong>,
                <span
                  key="when"
                  className={when.later ? 'sp-row-when sp-row-later' : 'sp-row-when'}
                  data-soon={when.soon || undefined}
                >
                  {when.later && <Icon name="clock" size={16} />}
                  {when.text}
                </span>,
                offer.source === KUPI_SOURCE && (
                  <span key="source" className="sp-row-source">
                    zdroj Kupi
                  </span>
                ),
              ]}
            />
          </p>
          {offer.usual && (
            <p className="sp-row-usual">
              <Dots
                className="sp-row-parts"
                parts={[
                  `ušetříš ${czk(offer.usual.saving_h)}${offer.needs_card ? ' s kartou' : ''}`,
                  <span key="usual" className="sp-row-before">
                    obvykle {czk(offer.usual.price_h)}
                  </span>,
                ]}
              />
            </p>
          )}
        </div>
      </div>
      <div className="sp-row-side">
        <p className="sp-row-price">
          <strong>{czk(offer.price_h)}</strong>
          {offer.needs_card && (
            <span className="sp-row-cond">
              <span className="sp-row-card">s kartou</span>
              {offer.price_without_card_h !== null && (
                <span className="sp-row-nocard">bez karty {czk(offer.price_without_card_h)}</span>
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
      </div>
    </li>
  );
}
