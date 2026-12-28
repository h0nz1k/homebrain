import { Icon } from './icons.js';

/**
 * Diet symbols „bez lepku“ / „bez laktózy“ (issue #291): one look on every surface that lists
 * products – offer rows, the Nákupní seznam and the Rodina shopping card.
 *
 * Where it ends: the component only draws labels it is given (from a leaflet or explicit
 * wording on the product, decided by the backend). There is deliberately no „unsuitable“
 * symbol: a missing symbol means „not labelled“, nothing more. Filtering, the legend text and
 * the decision which products carry a label stay with the module.
 */
export type DietLabel = 'gluten_free' | 'lactose_free';

/** Fixed order of the slots: gluten free always first, lactose free always second. */
export const DIET_LABELS: readonly DietLabel[] = ['gluten_free', 'lactose_free'];

/** Short Czech text and accessible name of each label. */
export const DIET_TEXT: Readonly<Record<DietLabel, string>> = {
  gluten_free: 'bez lepku',
  lactose_free: 'bez laktózy',
};

const ICON = { gluten_free: 'glutenFree', lactose_free: 'lactoseFree' } as const;

/** Keeps only known labels (an unknown value from the API is ignored, never drawn). */
export function dietLabels(values: readonly string[] | null | undefined): DietLabel[] {
  const set = new Set(values ?? []);
  return DIET_LABELS.filter((label) => set.has(label));
}

/** One decorative diet icon (for chips and legends that carry the text next to it). */
export function DietIcon({ diet, size = 20 }: { diet: DietLabel; size?: number }) {
  return (
    <span className="hb-diet-icon" data-diet={diet} aria-hidden="true">
      <Icon name={ICON[diet]} size={size} />
    </span>
  );
}

/**
 * Symbols next to a product name, in fixed slots so they line up when scanning a list.
 *
 * - Both slots always take their place (an empty slot is invisible), so gluten free and
 *   lactose free sit at the same spot in every row. Rows without any label still reserve the
 *   column when `reserve` is set, which keeps the names aligned too.
 * - `stack`: slots under each other (a 24 px column before a multi-line name, offer rows);
 *   default side by side (one-line lists).
 * - `text`: `never` = symbols only; `wide` = the short text next to each symbol where the
 *   nearest `hb-diet-host` container is at least 520 px wide (rows on tablet / desktop).
 *
 * - `look="pills"`: each present label as a pill with its symbol (20 px) and text, always
 *   (also on the phone), no slots and no reserved column – for tag lines under the product
 *   info (Nákupy rows, Nákupní seznam). `text`, `reserve` and `stack` do not apply.
 *
 * Each present symbol has `role="img"` with the name „bez lepku“ / „bez laktózy“.
 */
export function DietSymbols({
  diet,
  text = 'never',
  reserve = false,
  stack = false,
  look = 'slots',
  className = '',
}: {
  diet: readonly string[] | null | undefined;
  text?: 'never' | 'wide';
  reserve?: boolean;
  stack?: boolean;
  look?: 'slots' | 'pills';
  className?: string;
}) {
  const present = dietLabels(diet);
  if (look === 'pills') {
    if (!present.length) return null;
    return (
      <span className={`hb-diet-pills ${className}`}>
        {present.map((label) => (
          <span
            key={label}
            className="hb-diet-pill"
            data-diet={label}
            role="img"
            aria-label={DIET_TEXT[label]}
          >
            <DietIcon diet={label} size={20} />
            <span aria-hidden="true">{DIET_TEXT[label]}</span>
          </span>
        ))}
      </span>
    );
  }
  if (!present.length && !reserve) return null;
  return (
    <span className={`hb-diet ${className}`} data-text={text} data-stack={stack ? '' : undefined}>
      {DIET_LABELS.map((label) =>
        present.includes(label) ? (
          <span
            key={label}
            className="hb-diet-slot"
            data-diet={label}
            role="img"
            aria-label={DIET_TEXT[label]}
          >
            <DietIcon diet={label} />
            <span className="hb-diet-text" aria-hidden="true">
              {DIET_TEXT[label]}
            </span>
          </span>
        ) : (
          <span key={label} className="hb-diet-slot" data-empty="" aria-hidden="true" />
        ),
      )}
    </span>
  );
}
