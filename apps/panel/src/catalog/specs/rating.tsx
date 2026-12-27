import { useState } from 'react';
import { Rating, RatingInput } from '@homebrain/ui';
import type { Spec } from '../types';

/** Every read-only state: null, 0,5, 3,5, 5 in both sizes and the compact row variant. */
function RatingDemo() {
  return (
    <div className="cat-col" data-testid="cat-rating">
      <div className="cat-row">
        <Rating value={null} />
        <Rating value={null} emptyText="Bez hodnocení" />
      </div>
      {[0.5, 3.5, 5].map((value) => (
        <div className="cat-row" key={value}>
          <Rating value={value} />
          <Rating value={value} size="detail" showValue />
          <Rating value={value} variant="compact" />
        </div>
      ))}
    </div>
  );
}

/** Live input plus the fixed states: null, half star, busy and disabled. */
function RatingInputDemo() {
  const [value, setValue] = useState<number | null>(3.5);
  return (
    <div className="cat-col" data-testid="cat-rating-input">
      <RatingInput value={value} onChange={setValue} label="Hodnocení (živě)" />
      <RatingInput value={null} onChange={() => undefined} label="Bez hodnocení" />
      <RatingInput value={0.5} onChange={() => undefined} label="Půl hvězdy" />
      <RatingInput value={5} onChange={() => undefined} busy label="Ukládá se" />
      <RatingInput value={2} onChange={() => undefined} disabled label="Nedostupné" />
    </div>
  );
}

/** Hodnocení hvězdami – sdílené pro Vinotéku a Kávu (#273). */
export const ratingSpecs: Spec[] = [
  {
    id: 'rating',
    name: 'Rating',
    summary: 'Hodnocení 0–5 hvězdami jen pro čtení: karta, detail a kompaktní řádek.',
    importName: 'Rating',
    states: [
      'null (nic / emptyText „Bez hodnocení“)',
      '0,5 · 3,5 · 5',
      'size = card | detail',
      'variant = compact',
      'showValue',
    ],
    doText:
      'Pět hvězd na kartách katalogu (vlastní řádek, když je karta úzká), compact v tabulkách a seznamech.',
    dontText:
      'Vlastní hvězdy v modulu, barva --hb-warn (hodnocení není varování), ★ jako hodnocení.',
    notes:
      'role="img", název „Hodnocení 4,5 z 5“. Hvězdy se zaokrouhlují na půl, číslo ukazuje skutečnou hodnotu s čárkou. Barvy --hb-rating-fill/-edge/-ink/-empty.',
    render: () => <RatingDemo />,
  },
  {
    id: 'rating-input',
    name: 'RatingInput',
    summary:
      'Zadání hodnocení: pět tlačítek 44 px, klik = celá hvězda, klik na aktuální hodnotu = o půl méně.',
    importName: 'RatingInput',
    states: ['bez hodnocení', 'půl hvězdy', 'Smazat', 'busy', 'disabled'],
    doText:
      'Uložit hned po klepnutí (jen pole hodnocení); při chybě ukázat chybu a vrátit uloženou hodnotu.',
    dontText:
      'Výběr ze seznamu hodnot, tlačítko „Uložit hodnocení“, spojení s jiným polem formuláře.',
    notes:
      'role="group" s popisem aktuální hodnoty („3,5 z 5“); napůl plná hvězda má aria-pressed="mixed". Ukládání a hlášky řeší modul.',
    render: () => <RatingInputDemo />,
  },
];
