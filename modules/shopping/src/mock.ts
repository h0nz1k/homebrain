/**
 * Synthetic Nákupy API for the dev host, unit tests and e2e (`?shopping=<scenario>`).
 *
 * Invented products and brands only; chain ids as shops. It mirrors the backend contract of
 * `homebrain/shopping/offers` (views, counts, paging, sort) closely enough for the UI, but it
 * is not the source of truth – labels and „Co kupujete“ are fixed here, not computed.
 *
 * Scenarios: `full` (default), `start` (no receipts, empty list), `nolist` (list unavailable),
 * `listfail` (adding fails), `error` (first load fails, retry works), `loading` (never
 * answers), `stale` (every leaflet without valid offers), `noaccess` (offers for adults only).
 */
import type {
  AllergenList,
  DietValue,
  OfferImage,
  Leaflet,
  ListItem,
  OfferRow,
  OffersPage,
  OffersQuery,
  FrequentItem,
  ShoppingApi,
  Usual,
  View,
} from './api.js';
import { listCoversUsual } from '@homebrain/module-family';
import { KUPI_SOURCE, fold, listKey } from './format.js';
import { MOCK_PICTURES } from './mockPictures.js';

const GF: DietValue = 'gluten_free';
const LF: DietValue = 'lactose_free';

// Same wording rules as the backend `shopping/diet.py` (folded text, no diacritics).
const G = String.raw`(?:bez\s+lepku|bezlepkov\w*)`;
const L = String.raw`(?:bez\s+laktozy|bezlaktozov\w*)`;
const AND = String.raw`(?:\s*(?:,|&)\s*|\s+(?:a|i)\s+)`;
const BOTH = new RegExp(
  String.raw`\b${G}${AND}(?:${L}|laktozy)\b|\b${L}${AND}(?:${G}|lepku)\b|\bgluten\s*(?:a|and|&|,)\s*lactose[\s-]*free\b|\blactose\s*(?:a|and|&|,)\s*gluten[\s-]*free\b`,
  'g',
);
/** Any of these words drops the symbol, wherever it stands; `§` is a diet phrase. */
const DOUBT = new RegExp(
  String.raw`\b(?:ne|nikoli\w*|zaruk\w*|muze|mohou|stop(?:y|ove|ach)|ne(?:ni|jsou|jde|lze|musi|vhodn|urcen|zaruc|garant|certifik|deklar|oznac|doporuc)\w*)\b` +
    String.raw`|\b(?:i|nebo|anebo|ci|take|taky|tez|rovnez|jen|jenom|pouze|nekter\w*|vybran\w*|varian\w*|klasick\w*|bezn\w*|normaln\w*|standardn\w*|nejen\w*|krome|mimo|vyjma|vyjim\w*|cast|casti|castecn\w*|temer|skoro|drive|puvodn\w*|dle|podle|vcetne|napriklad|popripade|pripadne|respektive|eventualne|navic|dale|plus|zejmena|hlavne|jin[eyai]|jinych|ostatni\w*|dalsi\w*|sortiment\w*|vyber\w*|nabid\w*|vc|napr|popr|prip|resp|event|ev|mj|aj|apod|atd|vybr|klas|nekt|dal|bezn|norm|std)\b` +
    String.raw`|[/+]\s*§|§\s*[/+]|\b(?:lep(?:ek|ku|kem)|laktoz\w*|gluten|lactose)\b`,
);
const PET = new RegExp(
  String.raw`\bpro\s+(?:psy|psa|pejsky|kocky|kocku|kotata|stenata|mazlicky|zvirata)\b` +
    String.raw`|\b(?:psi|kocici)\b|\bkrmivo\b|\bgranule\b|\bpamlsk\w*|\bkapsick\w*\s+pro\b|\b(?:dog|cat|pet)\s*food\b`,
);
const GLUTEN = /\bbez\s+lepku\b|\bbezlepkov\w*|\bgluten[\s-]*free\b/g;
const LACTOSE = /\bbez\s+laktozy\b|\bbezlaktozov\w*|\blactose[\s-]*free\b/g;

/** One product only: any sign not listed here, a loose dash, conjunction or abbreviation is a list. */
const NAME_LIST = /[^\w\s§%.'’!®™×-]|(?<!\w)-|-(?!\w)|\b(?:a|i|vs)\b|\b(?!dr\.)[a-z]{1,6}\./;
/** Said of an ingredient, a side or a purpose: „s bezlepkovou omáčkou“. */
const NAME_PART =
  /(?<![\w'’-])(?:s|se|v|ve|na|k|ke|ku|do|od|z|ze|pro|pri|po|u|o|za|pod|nad|proti|mezi|pred|vedle|misto)(?![\w'’-]).*§/;
const NAME_USE =
  /\b(?:(?:na|ke?)\s+(?:vareni|slehani|peceni|smazeni|grilovani)|do\s+kavy|ve\s+spreji)\b|^smes\s+na\s+\w+(?:\s+\w+)?(?=\s+§)/g;
const OBLIQUE = /\bbez(?:lepkov|laktozov)(?!(?:y|a|e|i)\b)\w*/;
const SUFFIX = /\s*\((bez (?:lepku|laktozy)(?:, bez (?:lepku|laktozy))?)\)$/;
const GRAIN = /\b(?:lepkov|psenic|psenicn|zitn|spald|semolin|jecmen|jecn)\w*/;

function marked(folded: string): string {
  return folded.replace(BOTH, '§').replace(GLUTEN, '§').replace(LACTOSE, '§');
}

function blocked(folded: string): boolean {
  return PET.test(folded) || DOUBT.test(marked(folded));
}

/**
 * Diet labels a name states (the mock's copy of `diet.from_wording`): only one product with
 * plain wording counts; a list, a doubt word, a negation or pet food gives none.
 */
export function wordingDiet(text: string): DietValue[] {
  const folded = fold(text.trim().replace(/\s*[\r\n]+\s*/g, ' | '));
  if (!folded || blocked(folded) || OBLIQUE.test(folded)) return [];
  const rest = marked(folded)
    .replace(/\d+[.,]\d+/g, '0')
    .replace(/(§.*?)\s[-–—]\s(?=\d)/, '$1 ');
  if (NAME_LIST.test(rest) || NAME_PART.test(rest.replace(NAME_USE, ' '))) return [];
  const has = (pattern: RegExp) => folded.search(pattern) >= 0;
  const grain = GRAIN.test(rest);
  return [
    ...(!grain && (has(BOTH) || has(GLUTEN)) ? [GF] : []),
    ...(has(BOTH) || has(LACTOSE) ? [LF] : []),
  ];
}

/** Labels of a list item (`diet.item_labels`): the suffix of `add` counts for any name. */
function itemDiet(summary: string): DietValue[] {
  const folded = fold(summary);
  const suffix = SUFFIX.exec(folded)?.[1];
  const stem = folded.replace(SUFFIX, '');
  if (!suffix || blocked(stem)) return wordingDiet(summary);
  const said = wordingDiet(stem);
  return [GF, LF].filter((d) => {
    if (said.includes(d)) return true;
    const word = d === GF ? 'lepk' : 'laktoz';
    return suffix.includes(word) && !stem.includes(word) && !(d === GF && GRAIN.test(stem));
  });
}

function isoDay(base: Date, days: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type Seed = {
  name: string;
  detail?: string;
  shop: string;
  price: number;
  ends?: number | null;
  starts?: number;
  diet?: DietValue[];
  note?: 'k_free' | 'mixed';
  card?: number | true;
  unit?: [number, string];
  usual?: [number, number, number];
  /** Found only by the importer's Kupi search (source `letaky-kupi`). */
  kupi?: true;
  allergens?: AllergenList | null;
  max?: number;
  /** #303: generated picture (product photo, leaflet cut-out, broken). */
  image?: OfferImage;
  url?: string;
};

/** Curated rows: „Co kupujete“, both diet groups, card prices, upcoming, K-Free and a mixed offer. */
const SEEDS: Seed[] = [
  {
    name: 'Polotučné mléko 1,5 %',
    image: MOCK_PICTURES.product,
    url: 'https://example.org/akce/mleko',
    detail: 'Modrý vrch · 1 l',
    shop: 'albert',
    price: 17.9,
    ends: 6,
    unit: [17.9, 'l'],
    usual: [24.9, 7, 9],
  },
  {
    name: 'Toustový chléb celozrnný',
    detail: 'Pekárna Ráno · 500 g',
    shop: 'kaufland',
    price: 29.9,
    ends: 2,
    card: 34.9,
    unit: [59.8, 'kg'],
    usual: [39.9, 10, 7],
  },
  {
    name: 'Vejce M',
    detail: 'Farma Lipová · 10 ks',
    shop: 'penny',
    price: 39.9,
    ends: 1,
    unit: [3.99, 'ks'],
    usual: [52.9, 13, 5],
  },
  {
    name: 'Banány',
    detail: '1 kg',
    shop: 'albert',
    price: 24.9,
    ends: 6,
    unit: [24.9, 'kg'],
    usual: [32.9, 8, 11],
  },
  {
    name: 'Mletá káva',
    image: MOCK_PICTURES.portrait,
    detail: 'Zrnko · 250 g',
    shop: 'kaufland',
    price: 89.9,
    ends: null,
    unit: [359.6, 'kg'],
    usual: [119, 29.1, 4],
  },
  {
    name: 'Bílý jogurt',
    image: MOCK_PICTURES.landscape,
    detail: 'Bělka · 4 × 150 g',
    shop: 'kaufland',
    price: 32.9,
    starts: 3,
    ends: 9,
    unit: [54.83, 'kg'],
    usual: [41.9, 9, 6],
  },
  {
    name: 'Těstoviny penne bez lepku',
    detail: 'Glutenka · 400 g',
    shop: 'kaufland',
    price: 44.9,
    ends: 2,
    diet: [GF],
    unit: [112.25, 'kg'],
  },
  {
    name: 'Mléko bez laktózy 1,5 %',
    detail: 'Modrý vrch · 1 l',
    shop: 'kaufland',
    price: 21.9,
    ends: 2,
    diet: [LF],
    card: 25.9,
    unit: [21.9, 'l'],
  },
  {
    name: 'Čokoládový dezert bez laktózy a lepku',
    detail: 'Bělka · 4 × 100 g',
    shop: 'albert',
    price: 49.9,
    ends: 6,
    diet: [GF, LF],
    unit: [124.75, 'kg'],
  },
  {
    name: 'Eidam 30 % plátky bez laktózy',
    image: MOCK_PICTURES.broken,
    detail: 'Sýrárna Hora · 100 g',
    shop: 'penny',
    price: 26.9,
    ends: 1,
    diet: [LF],
    unit: [269, 'kg'],
  },
  {
    name: 'Kukuřičné chlebíčky',
    detail: 'bezlepkové · 120 g',
    shop: 'albert',
    price: 27.9,
    ends: 6,
    diet: [GF],
    unit: [232.5, 'kg'],
  },
  {
    name: 'Ovesné vločky bez lepku',
    detail: 'Vrchovina · 500 g',
    shop: 'penny',
    price: 54.9,
    ends: 1,
    diet: [GF],
    card: 64.9,
    unit: [109.8, 'kg'],
  },
  {
    name: 'Rýžové sušenky',
    detail: 'gluten free · 150 g',
    shop: 'albert',
    price: 34.9,
    ends: null,
    diet: [GF],
    unit: [232.67, 'kg'],
  },
  {
    name: 'Řecký jogurt bez laktózy',
    detail: 'Bělka · 140 g',
    shop: 'albert',
    price: 19.9,
    ends: 6,
    diet: [LF],
    unit: [142.14, 'kg'],
  },
  {
    name: 'Univerzální mouka bez lepku',
    detail: 'Glutenka · 1 kg',
    shop: 'kaufland',
    price: 69.9,
    starts: 3,
    ends: 9,
    diet: [GF],
    unit: [69.9, 'kg'],
  },
  {
    name: 'Máslo',
    detail: 'Polabí · 250 g',
    shop: 'kaufland',
    price: 49.9,
    ends: 2,
    unit: [199.6, 'kg'],
  },
  {
    name: 'K-Free mléčný nápoj',
    detail: 'Bělka · 1 l',
    shop: 'kaufland',
    price: 24.9,
    ends: 2,
    note: 'k_free',
    unit: [24.9, 'l'],
  },
  {
    name: 'Těstoviny fusilli',
    detail: 'klasické i bezlepkové · 500 g',
    shop: 'albert',
    price: 34.9,
    ends: 3,
    note: 'mixed',
    unit: [69.8, 'kg'],
  },
  {
    name: 'Mléko se sníženým obsahem laktózy',
    detail: 'Modrý vrch · 1 l',
    shop: 'penny',
    price: 23.9,
    ends: 1,
    unit: [23.9, 'l'],
  },
  {
    name: 'Sušenky bez cukru',
    detail: 'Křupka · 200 g',
    shop: 'penny',
    kupi: true,
    price: 39.9,
    ends: 1,
    card: true,
    unit: [199.5, 'kg'],
  },
  {
    name: 'Granule pro psy bez lepku',
    detail: 'Psík · 2 kg',
    shop: 'kaufland',
    price: 129.9,
    ends: 2,
    unit: [64.95, 'kg'],
  },
  {
    name: 'Tofu natural',
    detail: 'Sójka · 180 g',
    shop: 'albert',
    price: 29.9,
    ends: 4,
    allergens: { contains: ['soy'], may: [] },
  },
  {
    name: 'Zeleninová omáčka',
    detail: 'Kotlík · 350 g',
    shop: 'penny',
    price: 34.9,
    ends: 3,
    allergens: { contains: [], may: ['soy'] },
  },
  {
    name: 'Rýže jasmínová',
    detail: 'Pole · 1 kg',
    shop: 'kaufland',
    price: 49.9,
    ends: 5,
    allergens: { contains: [], may: [] },
  },
  {
    name: 'Jablka Gala výběr',
    detail: '1 kg',
    shop: 'albert',
    price: 32.9,
    ends: 4,
    allergens: null,
  },
  {
    name: 'Chléb bez lepku světlý',
    detail: 'Pekárna Ráno · 400 g',
    shop: 'albert',
    price: 54.9,
    ends: 2,
    allergens: { contains: ['gluten'], may: [] },
  },
  {
    name: 'Mléko bez laktózy 1,5 % extra dlouhý název pro zalomení na dva řádky v úzkém sloupci',
    detail: 'Modrý vrch · 1 l',
    shop: 'albert',
    price: 22.9,
    ends: 3,
    diet: [LF],
    allergens: { contains: ['milk'], may: [] },
  },
  {
    name: 'Dezert bez lepku a laktózy se sójou',
    detail: 'Bělka · 4 × 100 g',
    shop: 'kaufland',
    price: 52.9,
    ends: 4,
    diet: [GF, LF],
    allergens: { contains: ['soy', 'milk'], may: [] },
  },
  {
    name: 'Sýr eidam 250 g limit',
    detail: 'Polabí · 250 g',
    shop: 'penny',
    price: 47.9,
    ends: 2,
    max: 2,
    allergens: { contains: ['milk'], may: [] },
  },
];

const FILLER = [
  'Jablka Gala',
  'Hrušky',
  'Rajčata keříková',
  'Okurka hadovka',
  'Brambory',
  'Cibule',
  'Mrkev',
  'Paprika červená',
  'Kuřecí prsa',
  'Vepřová kotleta',
  'Párky',
  'Šunka',
  'Gouda plátky',
  'Tvaroh',
  'Smetana na vaření',
  'Rohlík',
  'Chléb Šumava',
  'Kaiserka',
  'Rýže dlouhozrnná',
  'Špagety',
  'Olej slunečnicový',
  'Cukr krystal',
  'Sůl',
  'Čaj černý',
  'Minerální voda',
  'Pomerančový džus',
  'Pivo světlé',
  'Prací gel',
  'Toaletní papír',
  'Zubní pasta',
  'Šampon',
  'Mýdlo',
  'Houbičky na nádobí',
  'Pečivo sladké',
  'Müsli',
];

function makeOffers(base: Date): OfferRow[] {
  const shops = ['albert', 'kaufland', 'penny'];
  const rows: OfferRow[] = SEEDS.map((s, i) => {
    const usual: Usual | null = s.usual
      ? {
          product_id: i + 1,
          price_h: Math.round(s.usual[0] * 100),
          unit_price: { value_h: null, per: null, reason: null },
          saving_h: Math.round(s.usual[1] * 100),
          days: s.usual[2],
        }
      : null;
    return {
      id: i + 1,
      source: s.kupi ? KUPI_SOURCE : `letaky-${s.shop}`,
      shop: s.shop,
      name: s.name,
      detail: s.detail ?? null,
      price_h: Math.round(s.price * 100),
      price_without_card_h: typeof s.card === 'number' ? Math.round(s.card * 100) : null,
      needs_card: s.card !== undefined,
      kind: 'promo',
      url: s.url ?? null,
      image: s.image ?? null,
      valid_from: s.starts ? isoDay(base, s.starts) : isoDay(base, -2),
      valid_to: s.ends === null ? null : isoDay(base, s.ends ?? 5),
      starts_later: Boolean(s.starts),
      unit_price: s.unit
        ? { value_h: Math.round(s.unit[0] * 100), per: s.unit[1], reason: null }
        : null,
      diet: s.diet ?? [],
      diet_note: s.note ?? null,
      allergens: s.allergens === undefined ? null : s.allergens,
      max_qty: s.max ?? null,
      usual,
      on_list: false,
      group: null,
    };
  });
  let id = 100;
  for (let round = 0; round < 4; round++) {
    FILLER.forEach((name, i) => {
      const shop = shops[(i + round) % shops.length]!;
      const price = 990 + ((i * 37 + round * 101) % 9000);
      rows.push({
        ...rows[rows.length - 1]!,
        id: id++,
        source: `letaky-${shop}`,
        shop,
        name: round ? `${name} ${['', 'Výběr', 'Klasik', 'Domácí'][round]}`.trim() : name,
        detail: null,
        price_h: price,
        price_without_card_h: null,
        needs_card: false,
        valid_to: isoDay(base, 1 + ((i + round) % 6)),
        valid_from: isoDay(base, -1),
        starts_later: false,
        unit_price: null,
        diet: [],
        diet_note: null,
        allergens: null,
        image: null,
        url: null,
        max_qty: null,
        usual: null,
      });
    });
  }
  return rows;
}

function inView(row: OfferRow, view: View): boolean {
  if (view === 'all') return true;
  if (view === 'usual') return row.usual !== null;
  if (view === 'for_you') return row.usual !== null || row.diet.length > 0;
  if (view === 'soy_free') {
    if (!row.allergens) return false;
    const listed = new Set([...row.allergens.contains, ...row.allergens.may]);
    return !listed.has('soy');
  }
  return row.diet.includes(view as DietValue);
}

export interface MockShoppingApi extends ShoppingApi {
  /** Calls made so far (tests read them). */
  calls: Array<{ type: string; payload: unknown }>;
}

/** Synthetic API; `now` fixes the dates (tests), default = today. */
export function createMockShoppingApi(
  scenario?: string | null,
  now: Date = new Date(),
): MockShoppingApi {
  const kind = scenario || 'full';
  const receipts = kind !== 'start';
  const all = makeOffers(now).filter((row) => receipts || row.usual === null);
  const offers = kind === 'stale' ? [] : all;
  let list: ListItem[] =
    kind === 'start'
      ? []
      : [
          { uid: 'm1', summary: 'Mléko', diet: [], done: false },
          { uid: 'm2', summary: 'Chléb bez lepku', diet: [GF], done: false },
          { uid: 'm3', summary: 'Banány', diet: [], done: false },
          { uid: 'm4', summary: 'Prací gel', diet: [], done: false },
          { uid: 'm5', summary: 'Dárek pro babičku', diet: [], done: false },
          { uid: 'm6', summary: 'Máslo', diet: [], done: true },
        ];
  const listAvailable = kind !== 'nolist';
  let failedOnce = false;
  let next = 10;
  const calls: MockShoppingApi['calls'] = [];
  const usualSeed: FrequentItem[] = receipts
    ? [
        { key: 'g:rohliky', name: 'Rohlíky', times: 12, product_ids: [1] },
        { key: 'g:jogurt', name: 'Jogurt', times: 9, product_ids: [2] },
        { key: 'g:maslo', name: 'Máslo', times: 8, product_ids: [3] },
        { key: 'g:mleko', name: 'Mléko', times: 8, product_ids: [4] },
        { key: 'g:chleb', name: 'Chléb', times: 7, product_ids: [5] },
        { key: 'g:banany', name: 'Banány', times: 7, product_ids: [6] },
        { key: 'g:jablka', name: 'Jablka', times: 6, product_ids: [7] },
        { key: 'g:kava', name: 'Káva', times: 5, product_ids: [8] },
        { key: 'g:cukr', name: 'Cukr', times: 5, product_ids: [9] },
        { key: 'g:sunka', name: 'Šunka', times: 4, product_ids: [10] },
        { key: 'g:okurky', name: 'Okurky', times: 4, product_ids: [11] },
        { key: 'p:12', name: 'Těstoviny penne', times: 3, product_ids: [12] },
      ]
    : [];
  const frequentNow = () =>
    usualSeed.filter(
      (row) => !list.some((item) => !item.done && listCoversUsual(item.summary, row.name)),
    );
  const leaflets = (): Leaflet[] => {
    const per = (shop: string, fetchedDays: number, stale = false): Leaflet => ({
      source: `letaky-${shop}`,
      fetched_at: `${isoDay(now, -fetchedDays)}T05:12:00Z`,
      valid_to: isoDay(now, stale ? -2 : 6),
      valid: stale ? 0 : offers.filter((o) => o.shop === shop && !o.starts_later).length,
      upcoming: stale ? 0 : offers.filter((o) => o.shop === shop && o.starts_later).length,
      shops: [shop],
      stale,
    });
    const allStale = kind === 'stale';
    return [
      per('albert', 0, allStale),
      per('kaufland', 0, allStale),
      per('lidl', 9, true),
      per('penny', 1, allStale),
    ];
  };
  const onList = (row: OfferRow) =>
    list.some((item) => !item.done && listKey(item.summary) === fold(row.name));

  return {
    calls,
    async offers(query: OffersQuery): Promise<OffersPage> {
      calls.push({ type: 'offers', payload: query });
      if (kind === 'loading') return new Promise(() => undefined);
      if (kind === 'noaccess') throw { code: 'unauthorized', message: 'Unauthorized' };
      if (kind === 'error' && !failedOnce) {
        failedOnce = true;
        throw { code: 'unknown_error', message: 'boom' };
      }
      const words = fold(query.text ?? '')
        .split(' ')
        .filter(Boolean);
      const wanted = new Set(query.shops ?? []);
      const texted = offers.filter((o) => {
        const hay = fold(`${o.name} ${o.detail ?? ''}`);
        return words.every((w) => hay.includes(w));
      });
      const shopped = texted.filter((o) => !wanted.size || wanted.has(o.shop));
      const views = Object.fromEntries(
        (['for_you', 'usual', 'gluten_free', 'lactose_free', 'soy_free', 'all'] as View[]).map(
          (v) => [v, shopped.filter((o) => inView(o, v)).length],
        ),
      ) as Record<View, number>;
      const shops: Record<string, number> = {};
      for (const o of offers) shops[o.shop] = 0;
      for (const o of texted) if (inView(o, query.view)) shops[o.shop]! += 1;
      const group = (o: OfferRow) => (query.view === 'for_you' && o.usual ? 0 : 1);
      const key = (o: OfferRow): string | number =>
        query.sort === 'price'
          ? o.price_h
          : query.sort === 'name'
            ? fold(o.name)
            : `${o.valid_to ?? '9999-12-31'}${o.starts_later ? 1 : 0}`;
      const selected = shopped
        .filter((o) => inView(o, query.view))
        .sort((a, b) => {
          const ka = key(a);
          const kb = key(b);
          return (
            group(a) - group(b) ||
            (typeof ka === 'number' && typeof kb === 'number'
              ? ka - kb
              : String(ka).localeCompare(String(kb), 'cs')) ||
            fold(a.name).localeCompare(fold(b.name), 'cs')
          );
        });
      const size = query.page_size ?? 20;
      const rows = selected.slice(query.page * size, query.page * size + size).map((o) => ({
        ...o,
        on_list: listAvailable && onList(o),
        group: query.view === 'for_you' ? (o.usual ? ('usual' as const) : ('diet' as const)) : null,
      }));
      return {
        rows,
        total: selected.length,
        page: query.page,
        page_size: size,
        offers_total: offers.length,
        counts: { views, shops },
        leaflets: leaflets(),
        has_receipts: receipts,
        list: {
          available: listAvailable,
          items: listAvailable ? [...list] : [],
          can_move: listAvailable,
        },
      };
    },
    async overview() {
      calls.push({ type: 'overview', payload: {} });
      return { frequent: frequentNow() };
    },
    async add(name: string, labels: DietValue[] = []) {
      calls.push({ type: 'add', payload: name });
      if (!listAvailable) throw { code: 'not_configured', message: 'Nákupní seznam není nastaven' };
      if (kind === 'listfail') throw { code: 'service_failed', message: 'Nedostupný' };
      // Same as the backend `diet.item_text`: labels the name does not say go in brackets.
      const said = wordingDiet(name);
      const missing = blocked(fold(name)) ? [] : labels.filter((d) => !said.includes(d));
      const summary = missing.length
        ? `${name} (${missing.map((d) => (d === GF ? 'bez lepku' : 'bez laktózy')).join(', ')})`
        : name;
      const diet = itemDiet(summary);
      const item = { uid: `m${next++}`, summary, diet, done: false };
      list = [...list, item];
      return item;
    },
    async undo(uid: string) {
      calls.push({ type: 'undo', payload: uid });
      if (!list.some((item) => item.uid === uid)) {
        throw { code: 'not_found', message: 'Položku už nejde vrátit' };
      }
      list = list.filter((item) => item.uid !== uid);
      return { ok: true as const };
    },
    async update(uid: string, patch: { summary?: string; done?: boolean }) {
      calls.push({ type: 'update', payload: { uid, ...patch } });
      const item = list.find((row) => row.uid === uid);
      if (!item) throw { code: 'not_found', message: 'Položka na seznamu není' };
      if (patch.summary !== undefined) {
        item.summary = patch.summary;
        item.diet = itemDiet(patch.summary);
      }
      if (patch.done !== undefined) item.done = patch.done;
      return { ok: true as const };
    },
    async remove(uid: string) {
      calls.push({ type: 'remove', payload: uid });
      if (!list.some((item) => item.uid === uid)) {
        throw { code: 'not_found', message: 'Položka na seznamu není' };
      }
      list = list.filter((item) => item.uid !== uid);
      return { ok: true as const };
    },
    async clearDone() {
      calls.push({ type: 'clear_done', payload: {} });
      const removed = list.filter((item) => item.done).length;
      list = list.filter((item) => !item.done);
      return { ok: true as const, removed };
    },
    async move(uid: string, previousUid?: string | null) {
      calls.push({ type: 'move', payload: { uid, previousUid } });
      const index = list.findIndex((item) => item.uid === uid);
      if (index < 0 || list[index]!.done)
        throw { code: 'not_found', message: 'Položka na seznamu není' };
      if (previousUid) {
        const prev = list.find((item) => item.uid === previousUid);
        if (!prev || prev.done) throw { code: 'not_found', message: 'Položka na seznamu není' };
      }
      const [item] = list.splice(index, 1);
      const dest = previousUid ? list.findIndex((row) => row.uid === previousUid) + 1 : 0;
      list.splice(dest, 0, item!);
      return { ok: true as const };
    },
  };
}
