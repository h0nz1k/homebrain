import { Icon } from './icons.js';

/**
 * Diet and allergen symbols (issues #291, #302): one look on every surface that lists
 * products – offer rows, the Nákupní seznam and the Rodina shopping card.
 *
 * Where it ends: the component only draws marks it is given (from a leaflet, explicit
 * wording, or allergens the shop stated). There is deliberately no „unsuitable“ symbol
 * and no „without soy“ mark: a missing symbol means „not labelled“, nothing more.
 * Filtering, the legend text and the decision which products carry a label stay with
 * the module. The Rodina card keeps the slotted look; Nákupy uses `inline`.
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

/** Marks drawn after a product name on the Nákupy page, in this fixed order. */
export type InlineMark =
  'gluten_free' | 'lactose_free' | 'soy' | 'soy_may' | 'k_free' | 'mixed' | 'info';

export const INLINE_ORDER: readonly InlineMark[] = [
  'gluten_free',
  'lactose_free',
  'soy',
  'soy_may',
  'k_free',
  'mixed',
  'info',
];

/** Accessible name of each inline mark. Soy copy only repeats what the shop stated. */
export const INLINE_TEXT: Readonly<Record<InlineMark, string>> = {
  gluten_free: 'bez lepku',
  lactose_free: 'bez laktózy',
  soy: 'obsahuje sóju',
  soy_may: 'může obsahovat sóju',
  k_free: 'možná bez lepku, ověř na obalu',
  mixed: 'možná jen některé druhy, ověř na obalu',
  info: 'složení nabídky',
};

export type AllergenList = { contains: string[]; may: string[] };

/** Czech names of the closed allergen list, for the composition sheet. */
export const ALLERGEN_TEXT: Readonly<Record<string, string>> = {
  gluten: 'lepek',
  milk: 'mléko',
  soy: 'sója',
  egg: 'vejce',
  mustard: 'hořčice',
  sulphites: 'siřičitany',
  nuts: 'skořápkové plody',
  celery: 'celer',
  fish: 'ryby',
  sesame: 'sezam',
  peanut: 'arašídy',
  crustaceans: 'korýši',
  molluscs: 'měkkýši',
  lupin: 'lupina',
  other: 'jiné',
};

/** Keeps only known labels (an unknown value from the API is ignored, never drawn). */
export function dietLabels(values: readonly string[] | null | undefined): DietLabel[] {
  const set = new Set(values ?? []);
  return DIET_LABELS.filter((label) => set.has(label));
}

/**
 * Marks for one offer or list item. Soy comes only from stated allergens; a missing
 * composition never becomes a soy mark. The info mark appears only when allergens
 * are stated and none of the other marks apply.
 */
export function inlineMarks(input: {
  diet?: readonly string[] | null;
  diet_note?: 'k_free' | 'mixed' | null;
  allergens?: AllergenList | null;
}): InlineMark[] {
  const labels = dietLabels(input.diet);
  const stated = input.allergens ?? null;
  const contains = new Set(stated?.contains ?? []);
  const may = new Set(stated?.may ?? []);
  const marks: InlineMark[] = [];
  if (labels.includes('gluten_free')) marks.push('gluten_free');
  if (labels.includes('lactose_free')) marks.push('lactose_free');
  if (contains.has('soy')) marks.push('soy');
  else if (may.has('soy')) marks.push('soy_may');
  if (input.diet_note === 'k_free' && !labels.includes('gluten_free')) marks.push('k_free');
  if (input.diet_note === 'mixed') marks.push('mixed');
  if (stated && marks.length === 0) marks.push('info');
  return marks;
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
 * Soybean pod: filled = the shop lists soy; outline + question = may contain soy;
 * `crossed` = the diet-chip look for „Bez sóji“ (same diagonal as the other chips).
 *
 * Where it ends: it only draws the glyph it is asked for. It never decides whether a
 * product contains soy, and the crossed variant is not a „free from“ claim.
 */
export function SoyIcon({
  may = false,
  crossed = false,
  size = 18,
}: {
  may?: boolean;
  crossed?: boolean;
  size?: number;
}) {
  const outline = may || crossed;
  return (
    <svg
      className="hb-svg-icon hb-soy-icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={outline ? 'none' : 'currentColor'}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-crossed={crossed ? '' : undefined}
    >
      {/* Diagonal pod with a stem and three beans: the silhouette stays a pod at 16–18 px. */}
      <path d="M17.8 4.2c.6 1.4.2 2.8-.8 3.6 1.6.8 2.4 2.6 1.8 4.3-.4 1.2-1.5 2-2.7 2.2 1.2 1.1 1.4 3 .4 4.4-1.1 1.5-3.2 2-4.8 1.2-1.4 1.6-3.8 1.8-5.4.5-1.6-1.3-1.8-3.7-.5-5.2-1.6-.7-2.4-2.6-1.7-4.3.6-1.5 2.2-2.3 3.7-2.1C8.2 7.2 9.4 5.6 11.2 5.2c1.5-.4 3 .2 3.9 1.3.8-1.3 2.2-2.1 2.7-2.3z" />
      <path d="M18.6 3.2c.8-.8 1.8-1.2 2.8-1.2" fill="none" />
      <circle
        cx="15.2"
        cy="8.6"
        r="1.35"
        fill={outline ? 'none' : 'var(--hb-s1, #fff)'}
        stroke={outline ? 'currentColor' : 'none'}
      />
      <circle
        cx="12.2"
        cy="12.4"
        r="1.35"
        fill={outline ? 'none' : 'var(--hb-s1, #fff)'}
        stroke={outline ? 'currentColor' : 'none'}
      />
      <circle
        cx="9.2"
        cy="16.2"
        r="1.35"
        fill={outline ? 'none' : 'var(--hb-s1, #fff)'}
        stroke={outline ? 'currentColor' : 'none'}
      />
      {may && (
        <>
          <path d="M19.1 16.6c.2-1.2 1.7-1.3 1.7-.2 0 .7-.7.9-1 1.5" fill="none" />
          <circle cx="19.8" cy="19.5" r=".55" fill="currentColor" stroke="none" />
        </>
      )}
      {crossed && <path d="M4 4l16 16" fill="none" />}
    </svg>
  );
}

function QuestionMark() {
  return (
    <span className="hb-diet-q" aria-hidden="true">
      ?
    </span>
  );
}

function InlineIcon({ mark, size }: { mark: InlineMark; size: number }) {
  if (mark === 'soy' || mark === 'soy_may') {
    return (
      <span className="hb-diet-icon hb-diet-soy" data-mark={mark} aria-hidden="true">
        <SoyIcon may={mark === 'soy_may'} size={size} />
      </span>
    );
  }
  if (mark === 'info') {
    return (
      <span className="hb-diet-icon hb-diet-info" data-mark={mark} aria-hidden="true">
        <Icon name="info" size={size} />
      </span>
    );
  }
  const diet: DietLabel = mark === 'lactose_free' ? 'lactose_free' : 'gluten_free';
  return (
    <span className="hb-diet-icon" data-diet={diet} data-mark={mark} aria-hidden="true">
      <Icon name={ICON[diet]} size={size} />
      {(mark === 'k_free' || mark === 'mixed') && <QuestionMark />}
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
 * - `look="inline"`: 18 px icons in a row, no slots and no reserved column. Used after the
 *   last word of a name on Nákupy. `text`, `reserve` and `stack` do not apply.
 *
 * Each present symbol has `role="img"` with its Czech name.
 */
export function DietSymbols({
  diet,
  text = 'never',
  reserve = false,
  stack = false,
  look = 'slots',
  marks,
  className = '',
}: {
  diet?: readonly string[] | null | undefined;
  text?: 'never' | 'wide';
  reserve?: boolean;
  stack?: boolean;
  look?: 'slots' | 'inline';
  marks?: readonly InlineMark[];
  className?: string;
}) {
  if (look === 'inline') {
    const shown = marks ?? inlineMarks({ diet });
    if (!shown.length) return null;
    return (
      <span className={`hb-diet-inline ${className}`}>
        {shown.map((mark) => (
          <span
            key={mark}
            className="hb-diet-inline-mark"
            role="img"
            aria-label={INLINE_TEXT[mark]}
          >
            <InlineIcon mark={mark} size={18} />
          </span>
        ))}
      </span>
    );
  }
  const present = dietLabels(diet);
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
