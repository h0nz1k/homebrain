import { expect, it } from 'vitest';
import type { WarrantyRow } from './api.js';
import {
  daysLeft,
  groupWarranties,
  orderedWarranties,
  pragueDay,
  remainingLabel,
  shareLeft,
} from './warranty.js';

const sp = (text: string | null) => text?.replace(/\u00a0/g, ' ');

const row = (
  id: string,
  until: string,
  state: WarrantyRow['state'],
  bought_on: string | null = null,
): WarrantyRow => ({
  id,
  name: id,
  bought_on,
  until,
  receipt_id: null,
  line_name: null,
  shop: null,
  price_h: null,
  serial: null,
  note: null,
  state,
  photos: [],
});

it('counts the Prague calendar day, not UTC', () => {
  // 23:30 UTC on 31 Dec is already 1 Jan in Prague
  expect(pragueDay(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  expect(pragueDay(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
  // summer time: 22:30 UTC is 00:30 the next day
  expect(pragueDay(new Date('2027-06-30T22:30:00Z'))).toBe('2027-07-01');
});

it('words the remaining days with Czech plurals and the last day', () => {
  const today = '2026-12-31';
  expect(daysLeft('2026-12-31', today)).toBe(0);
  expect(remainingLabel('2026-12-31', today)).toBe('Končí dnes');
  expect(sp(remainingLabel('2027-01-01', today))).toBe('1 den');
  expect(sp(remainingLabel('2027-01-03', today))).toBe('3 dny');
  expect(sp(remainingLabel('2027-01-12', today))).toBe('12 dní');
  expect(sp(remainingLabel('2027-02-24', today))).toBe('55 dní');
  expect(sp(remainingLabel('2027-09-14', today))).toBe('8 měsíců');
  expect(sp(remainingLabel('2027-03-31', today))).toBe('3 měsíce');
  expect(sp(remainingLabel('2028-12-23', today))).toBe('1 rok 11 měs.');
  expect(sp(remainingLabel('2028-12-31', today))).toBe('2 roky');
  expect(remainingLabel('2026-12-30', today)).toBeNull();
});

it('orders running warranties by the nearest end and ended ones last', () => {
  const rows = [
    row('konvice', '2028-12-23', 'active'),
    row('topinkovac', '2026-01-10', 'ended'),
    row('mixer', '2027-01-12', 'ends_soon'),
    row('lampa', '2027-02-24', 'active'),
    row('stary', '2025-05-01', 'ended'),
  ];
  expect(orderedWarranties(rows).map((r) => r.id)).toEqual([
    'mixer',
    'lampa',
    'konvice',
    'topinkovac',
    'stary',
  ]);
  const groups = groupWarranties(rows);
  expect(groups.soon).toHaveLength(1);
  expect(groups.ended.map((r) => r.id)).toEqual(['topinkovac', 'stary']);
});

it('has no share without a purchase date', () => {
  expect(shareLeft(row('x', '2028-12-23', 'active'), '2026-12-31')).toBeNull();
  expect(shareLeft(row('x', '2027-01-12', 'active', '2026-06-01'), '2026-12-31')).toBeCloseTo(
    12 / 225,
  );
  expect(shareLeft(row('x', '2026-01-10', 'ended', '2024-01-10'), '2026-12-31')).toBe(0);
});
