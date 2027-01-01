import { expect, it } from 'vitest';
import type { Leaflet } from './api.js';
import {
  compareCs,
  count,
  fold,
  keepUnits,
  leafletSummary,
  moreLabel,
  searchPlaceholder,
  startsOn,
  validUntil,
  validity,
  zFor,
} from './format.js';

const NOW = new Date(2026, 11, 28, 10, 0);
const nb = (text: string) => text.replace(/\u00a0/g, ' ');

it('uses correct Czech plurals and prepositions', () => {
  expect(nb(count(1, 'výrobek', 'výrobky', 'výrobků'))).toBe('1 výrobek');
  expect(nb(count(4, 'výrobek', 'výrobky', 'výrobků'))).toBe('4 výrobky');
  expect(nb(count(1745, 'akce', 'akce', 'akcí'))).toBe('1 745 akcí');
  expect(nb(searchPlaceholder(1))).toBe('Prohledat 1 akci');
  expect(nb(searchPlaceholder(3))).toBe('Prohledat 3 akce');
  expect(nb(searchPlaceholder(5))).toBe('Prohledat 5 akcí');
  expect(nb(searchPlaceholder(1745))).toBe('Prohledat 1 745 akcí');
  expect(searchPlaceholder(0)).toBe('Prohledat akce');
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

it('says when the end of an offer is missing', () => {
  expect(validity(null, null, NOW)).toEqual({ text: 'platnost neuvedena', later: false });
  expect(nb(validity('2026-12-31', null, NOW).text)).toBe('od čtvrtka 31. 12., konec neuveden');
  expect(validity('2026-12-31', null, NOW).later).toBe(true);
  expect(nb(validity('2026-12-20', null, NOW).text)).toBe('od 20. 12., konec neuveden');
  expect(nb(validity('2026-12-20', '2027-01-03', NOW).text)).toBe('do 3. 1. 2027');
  expect(validity('2026-12-29', '2027-01-03', NOW)).toEqual({ text: 'od zítřka', later: true });
});

it('keeps numbers with their units', () => {
  const nbsp = '\u00a0';
  expect(keepUnits('Mléko bez laktózy 1,5 %')).toBe(`Mléko bez${nbsp}laktózy 1,5${nbsp}%`);
  expect(keepUnits('Křupka · bezlepkové · 120 g')).toBe(`Křupka · bezlepkové · 120${nbsp}g`);
  expect(keepUnits('Bělka · 4 × 100 g')).toBe(`Bělka · 4${nbsp}×${nbsp}100${nbsp}g`);
  expect(keepUnits('Eidam 30 % plátky')).toBe(`Eidam 30${nbsp}% plátky`);
  expect(keepUnits('2 lahve a 3 gumy')).toBe('2 lahve a 3 gumy');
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
    'Letáky: 1 z 2 platné · Lidl neplatný',
  );
  expect(
    nb(leafletSummary([leaflet('albert', false), leaflet('lidl', true), leaflet('penny', true)])),
  ).toBe('Letáky: 1 ze 3 platné · Lidl a Penny neplatné');
  expect(nb(leafletSummary([1, 2, 3].map((n) => leaflet(`s${n}`, false))))).toBe(
    'Letáky: 3 ze 3 platné',
  );
  expect(leafletSummary([])).toBe('Zatím žádné letáky');
  expect(fold('Máslo ŽERVÉ')).toBe('maslo zerve');
});

it('sorts Czech names with č after c and ch after h', () => {
  expect(['chata', 'cukr', 'čaj', 'hora'].sort(compareCs)).toEqual([
    'cukr',
    'čaj',
    'hora',
    'chata',
  ]);
  expect(['položka 10', 'položka 2'].sort(compareCs)).toEqual(['položka 2', 'položka 10']);
});
