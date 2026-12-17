import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CONFIRM_MS,
  LIGHT_WATCH_MS,
  UNCONFIRMED_TEXT,
  celsius,
  coolerErrorText,
  createCoolerController,
  detectZoneResets,
  limitReason,
  presetLabel,
  readClimate,
  stepTarget,
} from './cooler.js';

const zone = (target: number | null, over: Record<string, unknown> = {}) =>
  readClimate({
    entity_id: 'climate.demo_wine_zone_1',
    state: 'cool',
    last_updated: '2026-01-01T00:00:00Z',
    attributes: {
      min_temp: 5,
      max_temp: 20,
      target_temp_step: 1,
      temperature: target,
      current_temperature: 11.8,
      preset_modes: ['white', 'red'],
      preset_mode: 'white',
      ...over,
    },
  })!;

function fakeConnection() {
  const sent: Array<Record<string, unknown>> = [];
  let settle: { resolve: () => void; reject: (error: unknown) => void } | null = null;
  return {
    sent,
    connection: {
      sendMessagePromise<T>(message: { type: string }) {
        sent.push(message as Record<string, unknown>);
        return new Promise<T>((resolve, reject) => {
          settle = { resolve: () => resolve({ ok: true } as T), reject };
        });
      },
    },
    async ok() {
      settle!.resolve();
      await Promise.resolve();
      await Promise.resolve();
    },
    async fail(error: unknown) {
      settle!.reject(error);
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

it('česká čísla s nezlomitelnou mezerou a popisky předvoleb', () => {
  expect(celsius(16)).toBe('16 °C');
  expect(celsius(12.5)).toBe('12,5 °C');
  expect(presetLabel('sparkling')).toBe('Šumivé');
  expect(presetLabel('iot_fortified')).toBe('Fortifikované');
  expect(presetLabel('iot_whisky')).toBe('Whisky');
  expect(presetLabel('eco_night')).toBe('neznámá předvolba (eco_night)');
});

it('krok a meze jen z atributů termostatu', () => {
  expect(stepTarget(zone(12), 1)).toBe(13);
  expect(stepTarget(zone(12), -1)).toBe(11);
  expect(stepTarget(zone(5), -1)).toBeNull();
  expect(limitReason(zone(5))).toBe('minimum 5 °C');
  expect(stepTarget(zone(20), 1)).toBeNull();
  expect(limitReason(zone(20))).toBe('maximum 20 °C');
  expect(limitReason(zone(12))).toBeNull();
  const half = zone(8, { min_temp: 7, max_temp: 9, target_temp_step: 0.5 });
  expect(stepTarget(half, 1)).toBe(8.5);
  expect(stepTarget({ ...half, target: 9 }, 1)).toBeNull();
  // Off-grid value snaps to the next grid point instead of leaving the grid.
  expect(stepTarget(zone(12.4), 1)).toBe(13);
  expect(stepTarget(zone(12.4), -1)).toBe(12);
  // No range or step stated → no command can be built.
  const blind = zone(12, { target_temp_step: undefined });
  expect(stepTarget(blind, 1)).toBeNull();
  expect(limitReason(blind)).toBe('chladnička neuvádí rozsah');
});

it('hlídání zón po světle: beze změny nic, změna = varování, mimo okno nic', () => {
  const watch = { since: 1_000, targets: { 1: 12, 2: 16 } };
  expect(detectZoneResets(watch, { 1: 12, 2: 16 }, 30_000)).toEqual([]);
  expect(detectZoneResets(watch, { 1: 5, 2: 16 }, 30_000)).toEqual([{ zone: 1, from: 12, to: 5 }]);
  expect(detectZoneResets(watch, { 1: 5, 2: 5 }, 1_000 + LIGHT_WATCH_MS)).toHaveLength(2);
  expect(detectZoneResets(watch, { 1: 5, 2: 5 }, 1_001 + LIGHT_WATCH_MS)).toEqual([]);
  expect(detectZoneResets(null, { 1: 5, 2: 5 }, 30_000)).toEqual([]);
  // A zone we changed ourselves is no longer in the watch; an unknown target is not a change.
  expect(detectZoneResets({ since: 1_000, targets: { 2: 16 } }, { 1: 5, 2: 16 }, 2_000)).toEqual(
    [],
  );
  expect(detectZoneResets(watch, { 1: null, 2: 16 }, 2_000)).toEqual([]);
});

it('chybová hláška: zpráva backendu jen pro kódy chladničky', () => {
  expect(
    coolerErrorText({ code: 'COOLER_DEVICE_FAILED', message: 'Chladnička příkaz nepřijala.' }),
  ).toBe('Chladnička příkaz nepřijala.');
  expect(coolerErrorText({ code: 'unauthorized', message: 'Unauthorized' })).toBe(
    'K ovládání chladničky nemáte oprávnění.',
  );
  expect(coolerErrorText(new Error('socket closed'))).toBe('Příkaz se nepodařilo odeslat.');
});

it('jeden příkaz na akci: opakované ťuknutí během odesílání nic nepošle', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ light: 'off', 'temp-1': '12' }, { 1: 12 });
  void controller.run('light', { action: 'light', on: true });
  void controller.run('light', { action: 'light', on: true });
  void controller.run('temp-1', { action: 'set_temperature', zone: 1, temperature: 13 });
  expect(fake.sent).toHaveLength(1);
  expect(fake.sent[0]).toMatchObject({
    type: 'homebrain/wine/cooler_command',
    action: 'light',
    on: true,
  });
  expect(String(fake.sent[0]!.client_request_id).length).toBeGreaterThanOrEqual(8);
  expect(controller.getState().pending).toBe('light');
  // Accepted, but HA still reports the old value → stays pending (nothing optimistic).
  await fake.ok();
  expect(controller.getState().pending).toBe('light');
  controller.observe({ light: 'on', 'temp-1': '12' }, { 1: 12 });
  expect(controller.getState()).toEqual({ pending: null, notes: {}, resets: [] });
  // Each new action gets its own id.
  void controller.run('temp-1', { action: 'set_temperature', zone: 1, temperature: 13 });
  expect(fake.sent).toHaveLength(2);
  expect(fake.sent[1]!.client_request_id).not.toBe(fake.sent[0]!.client_request_id);
});

it('nepotvrzeno do 15 s → poznámka; zmizí, až HA nahlásí změnu', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ 'temp-1': '12' }, { 1: 12 });
  void controller.run('temp-1', { action: 'set_temperature', zone: 1, temperature: 13 });
  await fake.ok();
  vi.advanceTimersByTime(CONFIRM_MS - 1);
  expect(controller.getState().pending).toBe('temp-1');
  vi.advanceTimersByTime(1);
  expect(controller.getState()).toEqual({
    pending: null,
    notes: { 'temp-1': { kind: 'unconfirmed', text: UNCONFIRMED_TEXT } },
    resets: [],
  });
  controller.observe({ 'temp-1': '13' }, { 1: 13 });
  expect(controller.getState().notes).toEqual({});
});

it('chyba služby zůstane u ovládacího prvku a další pokus ji smaže', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ 'temp-2': '16' }, { 2: 16 });
  void controller.run('temp-2', { action: 'set_temperature', zone: 2, temperature: 15 });
  await fake.fail({ code: 'COOLER_DEVICE_FAILED', message: 'Chladnička příkaz nepřijala.' });
  expect(controller.getState()).toEqual({
    pending: null,
    notes: { 'temp-2': { kind: 'error', text: 'Chladnička příkaz nepřijala.' } },
    resets: [],
  });
  void controller.run('temp-2', { action: 'set_temperature', zone: 2, temperature: 15 });
  expect(controller.getState().notes).toEqual({});
  expect(fake.sent).toHaveLength(2);
});

it('po světle beze změny zón žádné varování', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ light: 'off' }, { 1: 12, 2: 16 });
  void controller.run('light', { action: 'light', on: true });
  await fake.ok();
  controller.observe({ light: 'on' }, { 1: 12, 2: 16 });
  vi.advanceTimersByTime(LIGHT_WATCH_MS + 1);
  controller.observe({ light: 'on' }, { 1: 12, 2: 16 });
  expect(controller.getState()).toEqual({ pending: null, notes: {}, resets: [] });
  // A change after the 60 s window is not blamed on the light.
  controller.observe({ light: 'on' }, { 1: 5, 2: 16 });
  expect(controller.getState().resets).toEqual([]);
});

it('po světle změna zóny → varování; „Vrátit“ pošle původní cíl a varování zmizí', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ light: 'off', 'temp-1': '12', 'temp-2': '16' }, { 1: 12, 2: 16 });
  void controller.run('light', { action: 'light', on: true });
  await fake.ok();
  vi.advanceTimersByTime(5_000);
  controller.observe({ light: 'on', 'temp-1': '5', 'temp-2': '5' }, { 1: 5, 2: 5 });
  expect(controller.getState().resets).toEqual([
    { zone: 1, from: 12, to: 5 },
    { zone: 2, from: 16, to: 5 },
  ]);
  // The warning outlives the watch window until it is resolved.
  vi.advanceTimersByTime(LIGHT_WATCH_MS * 2);
  controller.observe({ light: 'on', 'temp-1': '5', 'temp-2': '5' }, { 1: 5, 2: 5 });
  expect(controller.getState().resets).toHaveLength(2);
  void controller.run('temp-1', { action: 'set_temperature', zone: 1, temperature: 12 });
  expect(fake.sent.at(-1)).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 12 });
  expect(controller.getState().resets).toHaveLength(2);
  await fake.ok();
  controller.observe({ light: 'on', 'temp-1': '12', 'temp-2': '5' }, { 1: 12, 2: 5 });
  expect(controller.getState()).toEqual({
    pending: null,
    notes: {},
    resets: [{ zone: 2, from: 16, to: 5 }],
  });
  controller.keepReset(2);
  expect(controller.getState().resets).toEqual([]);
});

it('vlastní změna cíle během hlídání není reset', async () => {
  const fake = fakeConnection();
  const controller = createCoolerController(fake.connection);
  controller.observe({ light: 'off', 'temp-1': '12' }, { 1: 12, 2: 16 });
  void controller.run('light', { action: 'light', on: true });
  await fake.ok();
  controller.observe({ light: 'on', 'temp-1': '12' }, { 1: 12, 2: 16 });
  void controller.run('temp-1', { action: 'set_temperature', zone: 1, temperature: 13 });
  await fake.ok();
  controller.observe({ light: 'on', 'temp-1': '13' }, { 1: 13, 2: 16 });
  expect(controller.getState()).toEqual({ pending: null, notes: {}, resets: [] });
});
