import { useState } from 'react';
import {
  ALLERGEN_TEXT,
  DietSymbols,
  INLINE_TEXT,
  Sheet,
  inlineMarks,
  type AllergenList,
  type InlineMark,
} from '@homebrain/ui';

/**
 * The icon group after a product name (#302): one button that opens the composition sheet.
 *
 * Where it ends: it only repeats marks and allergens it is given. It never claims a product
 * is without soy, and a missing composition is shown as unknown.
 */
export function MarksButton({
  name,
  diet,
  dietNote,
  allergens,
}: {
  name: string;
  diet?: readonly string[] | null;
  dietNote?: 'k_free' | 'mixed' | null;
  allergens?: AllergenList | null;
}) {
  const marks = inlineMarks({ diet, diet_note: dietNote, allergens });
  const [open, setOpen] = useState(false);
  if (!marks.length) return null;
  const label = marks.map((mark) => INLINE_TEXT[mark]).join(', ');
  return (
    <>
      <button
        type="button"
        className="sp-marks"
        aria-label={`${name}: ${label}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <DietSymbols look="inline" marks={marks} />
      </button>
      {open && (
        <Sheet
          title={name}
          onClose={() => setOpen(false)}
          closeLabel="Zavřít"
          appearance="raised"
          dismissOnScrim
          data-testid="sp-marks-sheet"
        >
          <div className="sp-marks-sheet" data-autofocus tabIndex={-1}>
            <MarksDetails marks={marks} allergens={allergens} />
          </div>
        </Sheet>
      )}
    </>
  );
}

/**
 * Marks and stated allergens of one offer or list item (#302), shared by the list's icon sheet
 * and the offer detail (#303) so both say exactly the same.
 *
 * Each fact is said once: a symbol line (with its icon) covers soy, so the „Obsahuje:“ /
 * „Může obsahovat:“ lines list only allergens no symbol line names.
 */
export function MarksDetails({
  marks,
  allergens,
}: {
  marks: readonly InlineMark[];
  allergens?: AllergenList | null;
}) {
  const contains = (allergens?.contains ?? []).filter(
    (code) => !(code === 'soy' && marks.includes('soy')),
  );
  const may = (allergens?.may ?? []).filter(
    (code) => !(code === 'soy' && marks.includes('soy_may')),
  );
  return (
    <>
      <ul className="sp-marks-lines">
        {marks
          .filter((mark) => mark !== 'info')
          .map((mark: InlineMark) => (
            <li key={mark}>
              <span aria-hidden="true">
                <DietSymbols look="inline" marks={[mark]} />
              </span>
              {INLINE_TEXT[mark]}
            </li>
          ))}
      </ul>
      {allergens ? (
        <>
          {contains.length > 0 && (
            <p>Obsahuje: {contains.map((code) => ALLERGEN_TEXT[code] ?? code).join(', ')}</p>
          )}
          {may.length > 0 && (
            <p>Může obsahovat: {may.map((code) => ALLERGEN_TEXT[code] ?? code).join(', ')}</p>
          )}
          {allergens.contains.length === 0 && allergens.may.length === 0 && (
            <p>Obchod u této nabídky neuvedl žádný alergen ze seznamu.</p>
          )}
          <p className="sp-marks-note">Podle údajů obchodu. Rozhoduje obal.</p>
        </>
      ) : (
        <p>Složení u této nabídky neznáme.</p>
      )}
    </>
  );
}

/** Last word of the name plus the marks, so the first icon never wraps alone. */
export function NameWithMarks({
  name,
  diet,
  dietNote,
  allergens,
  plain = false,
}: {
  name: string;
  diet?: readonly string[] | null;
  dietNote?: 'k_free' | 'mixed' | null;
  allergens?: AllergenList | null;
  /** Icons only, no button of their own: the offer row's detail button holds them (#303). */
  plain?: boolean;
}) {
  const parts = name.trim().split(/\s+/);
  const last = parts.pop() ?? name;
  const head = parts.join(' ');
  return (
    <>
      {head ? `${head} ` : null}
      <span className="sp-name-tail">
        {last}
        {plain ? (
          <PlainMarks marks={inlineMarks({ diet, diet_note: dietNote, allergens })} />
        ) : (
          <MarksButton name={name} diet={diet} dietNote={dietNote} allergens={allergens} />
        )}
      </span>
    </>
  );
}

function PlainMarks({ marks }: { marks: InlineMark[] }) {
  if (!marks.length) return null;
  return (
    <span className="sp-marks" data-plain="">
      <DietSymbols look="inline" marks={marks} />
    </span>
  );
}
