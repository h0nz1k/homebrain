import { expect, it } from 'vitest';
import type { Leaflet } from './api.js';
import {
  count,
  fold,
  leafletSummary,
  moreLabel,
  searchPlaceholder,
  startsOn,
  validUntil,
  zFor,
} from './format.js';

const NOW = new Date(2026, 11, 28, 10, 0);
const nb = (text: string) => text.replace(/\u00a0/g, ' ');

it('uses correct Czech plurals and prepositions', () => {
  expect(nb(count(1, 'výrobek', 'výrobky', 'výrobků'))).toBe('1 výrobek');
  expect(nb(count(4, 'výrobek', 'výrobky', 'výrobků'))).toBe('4 výrobky');
  expect(nb(count(1745, 'akce', 'akce', 'akcí'))).toBe('1 745 akcí');
  expect(nb(searchPlaceholder(1))).toBe('Hledat v 1 akci');
  expect(nb(searchPlaceholder(1745))).toBe('Hledat v 1 745 akcích');
  expect(searchPlaceholder(0)).toBe('Hledat v akcích');
  expect(moreLabel(120, 20)).toBe('Načíst dalších 20');
  expect(moreLabel(3, 20)).toBe('Načíst další 3');
  expect(moreLabel(1, 20)).toBe('Načíst další 1');
  expect([3, 4, 5, 7, 12, 100, 1745].map(zFor)).toEqual(['ze', 'ze', 'z', 'ze', 'z', 'ze', 'z']);
});

it('words validity relative to today', () => {
  expect(validUntil('2026-12-28', NOW)).toBe('jen dnes');
  expect(validUntil('2026-12-29', NOW)).toBe('do zítřka');
  expect(nb(validUntil('2027-01-03', NOW)!)).toBe('do 3. 1. 2027');
  expect(validUntil(null, NOW)).toBeNull();
  expect(startsOn('2026-12-29', NOW)).toBe('od zítřka');
  expect(nb(startsOn('2026-12-31', NOW))).toBe('od čtvrtka 31. 12.');
});

it('summarises leaflets with facts only', () => {
  const leaflet = (source: string, stale: boolean): Leaflet => ({
    source,
    fetched_at: '2026-12-28T05:12:00Z',
    valid_to: '2027-01-03',
    valid: stale ? 0 : 10,
    upcoming: 0,
    shops: [source],
    stale,
  });
  expect(nb(leafletSummary([leaflet('albert', false), leaflet('lidl', true)]))).toBe(
    'Letáky: 1 z 2 platné · Lidl: žádné platné akce',
  );
  expect(nb(leafletSummary([1, 2, 3].map((n) => leaflet(`s${n}`, false))))).toBe(
    'Letáky: 3 ze 3 platné',
  );
  expect(leafletSummary([])).toBe('Zatím žádné letáky');
  expect(fold('Máslo ŽERVÉ')).toBe('maslo zerve');
});
