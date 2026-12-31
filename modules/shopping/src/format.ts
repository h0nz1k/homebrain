/**
 * Czech texts of the Nákupy page (#291): view names, plurals, validity and leaflet facts.
 * Pure functions with an explicit `now`, so tests and screenshots do not depend on the clock.
 * Leaflet texts state facts only (no valid offers, fetched at); HomeBrain never claims why.
 */
import { NBSP, czPlural } from '@homebrain/ui';
import { dayLabel, shopName } from '@homebrain/module-family';
import type { Leaflet, View } from './api.js';

export const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: 'for_you', label: 'Pro vás' },
  { id: 'usual', label: 'Co kupujete' },
  { id: 'all', label: 'Vše' },
  { id: 'gluten_free', label: 'Bez lepku' },
  { id: 'lactose_free', label: 'Bez laktózy' },
  { id: 'soy_free', label: 'Bez sóji' },
];

export const GROUP_TITLES = {
  usual: 'Co kupujete',
  diet: 'Bez lepku nebo bez laktózy',
} as const;

/** Legend after the symbols: diet wording, soy only from shop-stated allergens. */
export const LEGEND =
  'bez laktózy píše leták nebo název. Sóju ukazujeme jen když ji obchod uvede. Bez symbolu nevíme, rozhoduje obal.';

export const SOY_FREE_NOTE =
  'Jen zboží, u kterého obchod uvádí alergeny a sója mezi nimi není. U letáků složení neznáme.';

export const LIST_SORT_KEY = 'homebrain.shopping.listSort';

/** Czech A–Z: č after c, ch after h; a view only, never written back to the list. */
export function compareCs(a: string, b: string): number {
  return a.localeCompare(b, 'cs', { numeric: true, sensitivity: 'base' });
}

export function readListSort(): 'manual' | 'az' {
  try {
    return localStorage.getItem(LIST_SORT_KEY) === 'az' ? 'az' : 'manual';
  } catch {
    return 'manual';
  }
}

export function writeListSort(value: 'manual' | 'az') {
  try {
    localStorage.setItem(LIST_SORT_KEY, value);
  } catch {
    /* private mode or blocked storage: keep the in-memory choice */
  }
}

const numberFormat = new Intl.NumberFormat('cs-CZ');

/** Case- and diacritics-insensitive form (same idea as the backend `fold`). */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLocaleLowerCase('cs')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Folded list text without the label suffix the backend adds on `list/add`
 * („Těstoviny (bez lepku)“ is the offer „Těstoviny“ for „už na seznamu“).
 */
export function listKey(text: string): string {
  return fold(text).replace(/\s*\(bez (?:lepku|laktozy)(?:, bez (?:lepku|laktozy))?\)$/, '');
}

/** „1 745“ with a no-break thousands space. */
export function num(n: number): string {
  return numberFormat.format(n).replace(/\s/g, NBSP);
}

/** „5 položek“, „1 výrobek“ … with a no-break space. */
export function count(n: number, one: string, few: string, many: string): string {
  return `${num(n)}${NBSP}${czPlural(n, one, few, many)}`;
}

export const items = (n: number) => count(n, 'položka', 'položky', 'položek');
export const products = (n: number) => count(n, 'výrobek', 'výrobky', 'výrobků');
export const offers = (n: number) => count(n, 'akce', 'akce', 'akcí');

/** Placeholder of the search field: „Prohledat 1 akci / 3 akce / 1 745 akcí“ (no „v + číslo“). */
export function searchPlaceholder(total: number): string {
  return total > 0
    ? `Prohledat ${num(total)}${NBSP}${czPlural(total, 'akci', 'akce', 'akcí')}`
    : 'Prohledat akce';
}

/**
 * Keeps a number with its unit on one line: „1,5 %“, „120 g“, „4 × 100 g“ (no-break spaces),
 * and „bez lepku“ / „bez laktózy“.
 * Only the space between a digit and a unit, „×“ or „%“ changes; the rest wraps normally.
 */
export function keepUnits(text: string): string {
  return text
    .replace(/(\d) (?=(?:%|×|x|ks|kg|g|mg|ml|l|cl|dl|m|cm|mm|Kč)(?![\p{L}\d]))/gu, `$1${NBSP}`)
    .replace(/(×) (?=\d)/g, `$1${NBSP}`)
    .replace(/(bez) (?=lepku|laktózy)/gi, `$1${NBSP}`);
}

/** „Načíst dalších 20“ / „Načíst další 3“ / „Načíst další 1“. */
export function moreLabel(remaining: number, pageSize: number): string {
  const n = Math.min(remaining, pageSize);
  return `Načíst ${czPlural(n, 'další', 'další', 'dalších')} ${num(n)}`;
}

const WEEKDAY_FROM = ['neděle', 'pondělí', 'úterý', 'středy', 'čtvrtka', 'pátku', 'soboty'];

function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

function daysBetween(now: Date, day: string): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDay(day).getTime() - today.getTime()) / 86_400_000);
}

/** Validity of a running offer: „do 3. 1.“, „jen dnes“, „do zítřka“; null without an end. */
export function validUntil(validTo: string | null, now: Date = new Date()): string | null {
  if (!validTo) return null;
  const left = daysBetween(now, validTo);
  if (left <= 0) return 'jen dnes';
  if (left === 1) return 'do zítřka';
  return `do ${dayLabel(validTo, now)}`;
}

/** Start of an offer that has not started yet: „od zítřka“, „od čtvrtka 31. 12.“. */
export function startsOn(validFrom: string, now: Date = new Date()): string {
  const ahead = daysBetween(now, validFrom);
  if (ahead === 1) return 'od zítřka';
  const weekday = WEEKDAY_FROM[parseDay(validFrom).getDay()]!;
  return ahead > 1 && ahead < 7
    ? `od ${weekday} ${dayLabel(validFrom, now)}`
    : `od ${dayLabel(validFrom, now)}`;
}

/**
 * Validity line of an offer: the end of a running one („do 3. 1.“), the start of a later one
 * („od čtvrtka 31. 12.“). Without `valid_to`: „platnost neuvedena“, or with a start date
 * „od …, konec neuveden“ – a missing end is never shown as „no limit“.
 */
export function validity(
  validFrom: string | null,
  validTo: string | null,
  now: Date = new Date(),
): { text: string; later: boolean; soon?: boolean } {
  const later = validFrom !== null && daysBetween(now, validFrom) > 0;
  if (!validTo) {
    return validFrom
      ? { text: `${startsOn(validFrom, now)}, konec${NBSP}neuveden`, later }
      : { text: 'platnost neuvedena', later: false };
  }
  return later
    ? { text: startsOn(validFrom!, now), later }
    : {
        text: validUntil(validTo, now)!,
        later,
        ...(daysBetween(now, validTo) <= 1 && { soon: true }),
      };
}

/** The importer's Kupi search source (the chains' own leaflets are `letaky-<chain>`). */
export const KUPI_SOURCE = 'letaky-kupi';

/** Name of a leaflet source: its shop(s) („Lidl“, „Albert a Penny“), else the source id. */
export function sourceName(leaflet: Leaflet): string {
  const names = (leaflet.shops.length ? leaflet.shops : [leaflet.source]).map(shopName);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} a ${names.at(-1)}` : names[0]!;
}

/** „28. 12. 6:12“ (local time) of an ISO timestamp. */
export function fetchedLabel(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${dayLabel(day, now)}${NBSP}${time}`;
}

/** Czech preposition before a number: „ze 3“, „ze 4“, „ze 7“, „ze 100“, else „z 5“. */
export function zFor(n: number): string {
  const digits = String(Math.abs(Math.trunc(n)));
  const first = digits[0];
  return first === '3' || first === '4' || first === '7' || (first === '1' && digits.length === 3)
    ? 'ze'
    : 'z';
}

/** One-line leaflet summary for the page: „Letáky: 3 ze 4 platné · Lidl neplatný“ (details below). */
export function leafletSummary(leaflets: Leaflet[]): string {
  if (!leaflets.length) return 'Zatím žádné letáky';
  const stale = leaflets.filter((l) => l.stale);
  const ok = leaflets.length - stale.length;
  const head = `Letáky: ${num(ok)} ${zFor(leaflets.length)}${NBSP}${num(leaflets.length)} platné`;
  if (!stale.length) return head;
  const names = stale.map(sourceName);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} a ${names.at(-1)}` : names[0];
  return `${head} · ${list} ${names.length > 1 ? 'neplatné' : 'neplatný'}`;
}
