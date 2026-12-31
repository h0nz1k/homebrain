import { Button, Icon, NBSP } from '@homebrain/ui';
import { czk, shopName, unitPriceLabel } from '@homebrain/module-family';
import type { ReactNode } from 'react';
import type { OfferRow as Offer } from './api.js';
import { KUPI_SOURCE, keepUnits, validity } from './format.js';
import { NameWithMarks } from './MarksButton.js';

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
 * One offer of the Nákupy page (#291, #302): product name with small diet and allergen
 * icons right after the last word, then the detail line (package, unit price, max. N ks),
 * then shop and validity. On the right the price and the add button.
 *
 * Where it ends: shows what the backend returned; no discount is computed, a missing
 * symbol means only „not labelled“, and soy appears only when the shop stated it.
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
  const limit = offer.max_qty ? (
    <span key="max" className="sp-row-max">
      max.{NBSP}
      {offer.max_qty}
      {NBSP}ks
    </span>
  ) : null;
  return (
    <li className="sp-row" data-testid="sp-row">
      <div className="sp-row-main">
        <div className="sp-row-info">
          <div className="sp-row-name">
            <NameWithMarks
              name={keepUnits(offer.name)}
              diet={offer.diet}
              dietNote={offer.diet_note}
              allergens={offer.allergens}
            />
          </div>
          {(offer.detail || unit || limit) && (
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
                  limit,
                ]}
              />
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
