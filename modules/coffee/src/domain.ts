import { czPlural } from '@homebrain/ui';

export const EXPIRY_SOON_DAYS = 60;
export const OPENED_HINT_DAYS = 30;
export const ROAST_LEVEL_MAX = 5;
const DAY_MS = 86_400_000;

export const FORMS = {
  beans: 'Zrnková',
  ground: 'Mletá',
  capsules: 'Kapsle',
  instant: 'Instantní',
  other: 'Jiná',
} as const;
export const SPECIES = { arabica: 'Arabika', robusta: 'Robusta', blend: 'Směs' } as const;
export const STATES = { sealed: 'Zavřené', opened: 'Otevřené', finished: 'Dopité' } as const;
export const EXPIRY = {
  expired: 'Po datu trvanlivosti',
  soon: 'Brzy vyprší',
  ok: 'V trvanlivosti',
  unknown: 'Datum chybí',
} as const;

export const TASTE_LABELS = {
  intensity: 'Intenzita',
  acidity: 'Kyselost',
  bitterness: 'Hořkost',
  body: 'Plnost',
  sweetness: 'Sladkost',
  roastLevel: 'Pražení',
} as const;
export const TASTE_SOURCES = {
  producer: 'Podle výrobce',
  retailer: 'Podle obchodu',
  own: 'Vlastní hodnocení',
} as const;
export const CARD_TASTE_FIELDS = ['intensity', 'acidity', 'bitterness'] as const;

export interface CoffeeFields {
  name: string;
  brand: string | null;
  line: string | null;
  originCountry: string | null;
  originRegion: string | null;
  process: string | null;
  roastLevel: number | null;
  intensity: number | null;
  acidity: number | null;
  bitterness: number | null;
  body: number | null;
  sweetness: number | null;
  tasteSource: keyof typeof TASTE_SOURCES | null;
  species: keyof typeof SPECIES | null;
  arabicaPercent: number | null;
  form: keyof typeof FORMS | null;
  defaultWeightG: number | null;
  flavourNotes: string | null;
  description: string | null;
  brewMethods: string | null;
  ean: string | null;
  favourite: boolean;
  rating: number | null;
  note: string | null;
  source: string | null;
  confidence: string | null;
  archived: boolean;
}

export interface PackageFields {
  weightG: number | null;
  bestBefore: string | null;
  roastedOn: string | null;
  openedOn: string | null;
  finishedOn: string | null;
  purchasedOn: string | null;
  priceCzk: number | null;
  seller: string | null;
}

export interface CoffeePackage extends PackageFields {
  id: string;
  coffeeId: string;
  state: keyof typeof STATES;
  bestBeforePrecision: 'day' | 'month' | null;
  createdAt: string;
  updatedAt: string;
}

export interface Coffee extends CoffeeFields {
  id: string;
  image: { url: string; fullUrl: string | null; sourceUrl: string | null } | null;
  packages: CoffeePackage[];
  createdAt: string;
  updatedAt: string;
}

export type Expiry = keyof typeof EXPIRY;
export type Sort = 'urgent' | 'intensity' | 'name' | 'rating' | 'purchase';
export interface Filters {
  search: string;
  inStock: boolean;
  favourite: boolean;
  form: '' | keyof typeof FORMS;
  expiry: '' | Expiry;
  missing: boolean;
  archived: boolean;
}

export const EMPTY_FILTERS: Filters = {
  search: '',
  inStock: false,
  favourite: false,
  form: '',
  expiry: '',
  missing: false,
  archived: false,
};

/** Calendar-day comparison that ignores DST and the viewer's time zone. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** Convert the printed month to its last day for quality-date comparisons. */
export function endDate(value: string): string {
  if (value.length !== 7) return value;
  const date = new Date(`${value}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

/** Accept Czech full dates and month/year, plus their stored ISO equivalents. */
export function parseDate(value: string, allowMonth = false): string | null | undefined {
  const clean = value.trim().replace(/\s/g, '');
  if (!clean) return null;
  const day = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(clean);
  const month = /^(\d{1,2})\/(\d{4})$/.exec(clean);
  const iso = day
    ? `${day[3]}-${day[2]!.padStart(2, '0')}-${day[1]!.padStart(2, '0')}`
    : month
      ? `${month[2]}-${month[1]!.padStart(2, '0')}`
      : clean;
  if (!/^(?!0000)\d{4}-\d{2}(-\d{2})?$/.test(iso)) return undefined;
  if (iso.length === 7 && !allowMonth) return undefined;
  const parsed = new Date(iso.length === 7 ? `${iso}-01` : iso);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(iso)
    ? iso
    : undefined;
}

/** Present the recorded precision without implying an exact day for a month. */
export function displayDate(value: string | null): string {
  if (!value) return 'Neuvedeno';
  const [year, month, day] = value.slice(0, 10).split('-');
  return day ? `${day}.${month}.${year}` : `${month}/${year}`;
}

/** Derive a quality status only for an unfinished package. */
export function expiryStatus(pkg: CoffeePackage, today: string): Expiry | null {
  if (pkg.state === 'finished') return null;
  if (!pkg.bestBefore) return 'unknown';
  const remaining = daysBetween(today, endDate(pkg.bestBefore));
  return remaining < 0 ? 'expired' : remaining <= EXPIRY_SOON_DAYS ? 'soon' : 'ok';
}

/** Give a mild freshness hint starting on day 31. */
export function openedHint(pkg: CoffeePackage, today: string): string | null {
  const days = pkg.state === 'opened' && pkg.openedOn ? daysBetween(pkg.openedOn, today) : 0;
  return days > OPENED_HINT_DAYS
    ? `Otevřeno ${days}\u00a0${czPlural(days, 'den', 'dny', 'dní')}`
    : null;
}

function urgency(pkg: CoffeePackage | undefined, today: string): [number, string] {
  if (!pkg || pkg.state === 'finished') return [5, ''];
  const status = expiryStatus(pkg, today);
  const date = pkg.bestBefore ? endDate(pkg.bestBefore) : '';
  if (status === 'expired') return [0, date];
  if (status === 'soon') return [1, date];
  if (pkg.state === 'opened') return [2, pkg.openedOn ?? ''];
  if (status === 'ok') return [3, date];
  return [4, ''];
}

function comparePackages(
  left: CoffeePackage | undefined,
  right: CoffeePackage | undefined,
  today: string,
) {
  const [a, ad] = urgency(left, today);
  const [b, bd] = urgency(right, today);
  return a - b || ad.localeCompare(bd);
}

/** Pick the first unfinished package in Vypít dřív order. */
export function firstPackage(coffee: Coffee, today: string): CoffeePackage | undefined {
  return coffee.packages
    .filter((pkg) => pkg.state !== 'finished')
    .sort((a, b) => comparePackages(a, b, today))[0];
}

/** Find unfinished bags whose date can be entered later. */
export function missingDates(coffee: Coffee): CoffeePackage[] {
  return coffee.packages.filter((pkg) => pkg.state !== 'finished' && pkg.bestBefore === null);
}

/** Count undated bags for the card only when other unfinished bags of the coffee have a date. */
export function missingDateNote(coffee: Coffee): string | null {
  const missing = missingDates(coffee).length;
  const unfinished = coffee.packages.filter((pkg) => pkg.state !== 'finished').length;
  return missing > 0 && missing < unfinished ? `${packageCount(missing)} bez data` : null;
}

/** Stock line agreeing with the neuter „balení“; a state without bags is left out. */
export function stockLabel(coffee: Coffee): string {
  const count = (state: CoffeePackage['state']) =>
    coffee.packages.filter((pkg) => pkg.state === state).length;
  const sealed = count('sealed');
  const opened = count('opened');
  const parts = [
    sealed && `${sealed}\u00a0${czPlural(sealed, 'zavřené', 'zavřená', 'zavřených')}`,
    opened && `${opened}\u00a0${czPlural(opened, 'otevřené', 'otevřená', 'otevřených')}`,
  ].filter(Boolean);
  return parts.join(' · ') || 'Bez zásoby';
}

/** Name one physical bag by the facts on record: state, weight and purchase date when known. */
export function packageLabel(pkg: CoffeePackage): string {
  return [
    STATES[pkg.state],
    pkg.weightG !== null && `${number(pkg.weightG)}\u00a0g`,
    pkg.purchasedOn && `nakoupeno ${displayDate(pkg.purchasedOn)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Say why a bag leads „Vypít dřív“; mirrors the ranks in `urgency`, states only recorded dates. */
export function urgentReason(pkg: CoffeePackage, today: string): string {
  const status = expiryStatus(pkg, today);
  if (status === 'expired') return `Po datu trvanlivosti od ${displayDate(pkg.bestBefore)}`;
  if (status === 'soon') return `Minimální trvanlivost do ${displayDate(pkg.bestBefore)}`;
  if (pkg.state === 'opened')
    return pkg.openedOn ? `Otevřeno ${displayDate(pkg.openedOn)}` : 'Otevřené balení';
  if (status === 'ok') return `Minimální trvanlivost do ${displayDate(pkg.bestBefore)}`;
  return EXPIRY.unknown;
}

const fold = (value: string | null) =>
  (value ?? '').trim().toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu, '');

function lastPurchase(coffee: Coffee): string {
  return (
    coffee.packages
      .map((pkg) => pkg.purchasedOn ?? '')
      .sort()
      .at(-1) ?? ''
  );
}

/** Apply catalogue facets and deterministic sorting to the same set of packages as the cards. */
export function catalogue(
  coffees: readonly Coffee[],
  filters: Filters,
  sort: Sort,
  today: string,
): Coffee[] {
  const query = fold(filters.search);
  return coffees
    .filter(
      (coffee) =>
        coffee.archived === filters.archived &&
        (!query ||
          fold(
            [coffee.name, coffee.brand, coffee.line, coffee.originCountry, coffee.ean].join(' '),
          ).includes(query)) &&
        (!filters.inStock || firstPackage(coffee, today)) &&
        (!filters.favourite || coffee.favourite) &&
        (!filters.form || filters.form === coffee.form) &&
        (!filters.expiry ||
          coffee.packages.some((pkg) => expiryStatus(pkg, today) === filters.expiry)) &&
        (!filters.missing || missingDates(coffee).length),
    )
    .sort((a, b) => {
      const name = a.name.localeCompare(b.name, 'cs') || a.id.localeCompare(b.id);
      if (sort === 'name') return name;
      if (sort === 'intensity') return (b.intensity ?? 0) - (a.intensity ?? 0) || name;
      if (sort === 'rating') return (b.rating ?? -1) - (a.rating ?? -1) || name;
      if (sort === 'purchase') return lastPurchase(b).localeCompare(lastPurchase(a)) || name;
      return comparePackages(firstPackage(a, today), firstPackage(b, today), today) || name;
    });
}

/** Match a known barcode or the same explicitly entered brand and name. */
export function duplicateCoffee(
  coffees: readonly Coffee[],
  input: Partial<CoffeeFields>,
): Coffee | undefined {
  if (input.ean) {
    const barcode = coffees.find((coffee) => coffee.ean === input.ean);
    if (barcode) return barcode;
  }
  if (!input.brand || !input.name) return undefined;
  return coffees.find(
    (coffee) =>
      fold(coffee.name) === fold(input.name!) && fold(coffee.brand) === fold(input.brand!),
  );
}

/** Format package and kind totals with Czech plural forms. */
export const packageCount = (n: number) => `${n}\u00a0${czPlural(n, 'balení', 'balení', 'balení')}`;
export const kindCount = (n: number) => `${n}\u00a0${czPlural(n, 'druh', 'druhy', 'druhů')}`;
export const number = (n: number) =>
  new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 }).format(n);
export const money = (n: number) => `${number(n)}\u00a0Kč`;

/** Price comparison is meaningful only with a known positive weight. */
export const pricePer100 = (pkg: PackageFields) =>
  pkg.priceCzk !== null && pkg.weightG !== null && pkg.weightG > 0
    ? (pkg.priceCzk * 100) / pkg.weightG
    : null;
