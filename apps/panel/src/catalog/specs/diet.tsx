import { useState } from 'react';
import { Chip, DIET_LABELS, DIET_TEXT, DietIcon, DietSymbols, SearchField } from '@homebrain/ui';
import type { Spec } from '../types';

/** Rows of a list: fixed slots before the name (Rodina) and inline icons after it (Nákupy). */
function DietDemo() {
  const rows: Array<[string, string[]]> = [
    ['Těstoviny penne bez lepku', ['gluten_free']],
    ['Mléko bez laktózy 1,5 %', ['lactose_free']],
    ['Dezert bez lepku a laktózy', ['gluten_free', 'lactose_free']],
    ['Rohlík', []],
  ];
  const list = (text: 'never' | 'wide', width: number) => (
    <ul className="cat-diet-list" style={{ width, containerType: 'inline-size' }}>
      {rows.map(([name, diet]) => (
        <li key={name}>
          <DietSymbols diet={diet} text={text} reserve stack={text === 'wide'} />
          <span>{name}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="cat-col" data-testid="cat-diet">
      {list('never', 300)}
      <div className="cat-diet-host">{list('wide', 560)}</div>
      <ul className="cat-diet-list" style={{ width: 320 }}>
        {rows.map(([name, diet]) => (
          <li key={name}>
            <span>
              {name}
              <DietSymbols diet={diet} look="inline" />
            </span>
          </li>
        ))}
        <li>
          <span>
            Tofu
            <DietSymbols look="inline" marks={['soy']} />
          </span>
        </li>
        <li>
          <span>
            Omáčka
            <DietSymbols look="inline" marks={['soy_may']} />
          </span>
        </li>
      </ul>
      <div className="cat-row">
        {DIET_LABELS.map((label) => (
          <Chip key={label} pressed={label === 'gluten_free'} look="soft" onPress={() => undefined}>
            <DietIcon diet={label} />
            {DIET_TEXT[label]}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function SearchDemo() {
  const [value, setValue] = useState('máslo');
  return (
    <div className="cat-col" style={{ maxWidth: 420 }}>
      <SearchField
        value={value}
        onChange={setValue}
        label="Hledat v akcích"
        placeholder="Prohledat 1 745 akcí"
      />
      <SearchField
        value=""
        onChange={() => undefined}
        label="Hledat (prázdné)"
        placeholder="Prohledat akce"
      />
    </div>
  );
}

/** Nákupy (#291, #302): dietní symboly a vyhledávací pole. */
export const dietSpecs: Spec[] = [
  {
    id: 'diet-symbols',
    name: 'DietSymbols',
    summary:
      'Symboly „bez lepku“ a „bez laktózy“ u názvu výrobku: řádky akcí, Nákupní seznam, karta Nákup v Rodině.',
    importName: 'DietSymbols, DietIcon, DIET_TEXT',
    states: [
      'bez lepku · bez laktózy · obojí · nic',
      'reserve (prázdný sloupec drží zarovnání)',
      'stack (sloty pod sebou před víceřádkovým názvem)',
      'text = never | wide (≥ 520 px kontejneru hb-diet-host)',
      'DietIcon v chipu filtru (vždy s textem)',
      'look = inline (ikony 18 px hned za posledním slovem názvu: Nákupy)',
    ],
    doText:
      'Pevné sloty před názvem (lepek vždy první) v Rodině. Na Nákupy ikony za názvem, sója jen podle údajů obchodu.',
    dontText:
      'Symbol „nevhodné“, odvozování ze složení, tvrzení že výrobek je bez sóji, barva jako jediné rozlišení.',
    notes:
      'Každý symbol má role="img" a český název. Sója je lusk: plný = obchod uvádí sóju, obrys s otazníkem = může obsahovat. Rodina nechává sloty.',
    render: () => <DietDemo />,
  },
  {
    id: 'search-field',
    name: 'SearchField',
    summary: 'Hledací pole s lupou a tlačítkem Vymazat hledání (44 px).',
    importName: 'SearchField',
    states: ['prázdné s placeholderem', 'vyplněné s křížkem'],
    doText:
      'Placeholder s počtem („Prohledat 1 745 akcí“, bez „v + číslo“), label pro čtečky vždy.',
    dontText: 'Placeholder místo názvu pole, vlastní kopie v modulu.',
    notes: 'type="search", písmo 16 px (iOS nezoomuje), okraj 3:1 vůči povrchu.',
    render: () => <SearchDemo />,
  },
];
