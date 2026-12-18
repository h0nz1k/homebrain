// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEntityStore } from '@homebrain/ha-client';
import type { ConnectionLike, EntityStateLike } from '@homebrain/ha-client';
import { CONFIRM_MS } from '../cooler.js';
import { CoolerCard, useCooler } from './parts.js';

const LIGHT = 'light.demo_wine_light';
const ZONE = (n: number) => `climate.demo_wine_zone_${n}`;
const FULL = {
  wine_zone_1_temperature: 'sensor.demo_wine_zone_1_temperature',
  wine_zone_1_target: 'sensor.demo_wine_zone_1_target',
  wine_zone_2_temperature: 'sensor.demo_wine_zone_2_temperature',
  wine_zone_2_target: 'sensor.demo_wine_zone_2_target',
  wine_light: LIGHT,
  wine_zone_1_climate: ZONE(1),
  wine_zone_2_climate: ZONE(2),
};
const READ_ONLY = { ...FULL, wine_zone_1_climate: '', wine_zone_2_climate: '' };

type States = Record<string, EntityStateLike>;
const entity = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({
  entity_id: id,
  state,
  last_updated: new Date().toISOString(),
  attributes,
});
const climate = (n: number, target: number, over: Record<string, unknown> = {}) =>
  entity(ZONE(n), 'cool', {
    min_temp: 5,
    max_temp: 20,
    target_temp_step: 1,
    temperature: target,
    current_temperature: target - 0.2,
    preset_modes: ['sparkling', 'white', 'red', 'iot_rose'],
    preset_mode: 'white',
    ...over,
  });
const states = (z1 = 12, z2 = 16, light = 'off'): States => ({
  'sensor.demo_wine_zone_1_temperature': entity('sensor.demo_wine_zone_1_temperature', '11.8'),
  'sensor.demo_wine_zone_1_target': entity('sensor.demo_wine_zone_1_target', String(z1)),
  'sensor.demo_wine_zone_2_temperature': entity('sensor.demo_wine_zone_2_temperature', '15.6'),
  'sensor.demo_wine_zone_2_target': entity('sensor.demo_wine_zone_2_target', String(z2)),
  [LIGHT]: entity(LIGHT, light, { supported_color_modes: ['onoff'] }),
  [ZONE(1)]: climate(1, z1),
  [ZONE(2)]: climate(2, z2),
});

function Harness(props: {
  store: ReturnType<typeof createEntityStore>;
  bindings: Record<string, string>;
  connection?: ConnectionLike;
}) {
  const cooler = useCooler(props);
  return <CoolerCard cooler={cooler} signals={[]} connection={props.connection} />;
}

function mount(bindings: Record<string, string> = FULL, initial: States = states()) {
  const store = createEntityStore();
  store.update(initial);
  const sent: Array<Record<string, unknown>> = [];
  let settle: { resolve: (v: unknown) => void; reject: (e: unknown) => void } | null = null;
  const connection: ConnectionLike = {
    sendMessagePromise<T>(message: { type: string }) {
      sent.push(message as Record<string, unknown>);
      return new Promise<T>((resolve, reject) => {
        settle = { resolve: resolve as (v: unknown) => void, reject };
      });
    },
  };
  render(<Harness store={store} bindings={bindings} connection={connection} />);
  return {
    sent,
    update: (next: States) => act(() => store.update(next)),
    ok: () => act(async () => settle!.resolve({ ok: true })),
    fail: (error: unknown) => act(async () => settle!.reject(error)),
  };
}
const el = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const text = (id: string) => screen.getByTestId(id).textContent ?? '';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('s bindingy: přepínač světla, cíl s −/+ a česká předvolba', () => {
  mount();
  const card = text('wine-cellar-chip');
  expect(card).toContain('Zóna 1 · horní');
  expect(text('wine-zone-1-target')).toBe('Cíl 12 °C');
  expect(text('wine-zone-2-target')).toBe('Cíl 16 °C');
  expect(text('wine-cooler-light')).toContain('Světlo');
  expect(text('wine-cooler-light')).toContain('vypnuto');
  const light = el('wine-cooler-light-switch');
  expect(light.getAttribute('role')).toBe('switch');
  expect(light.getAttribute('aria-checked')).toBe('false');
  // The whole „Světlo vypnuto“ row is the switch's label, not a button around a button.
  expect(light.closest('label')?.textContent).toBe('Světlovypnuto');
  expect(screen.queryByTestId('wine-zone-1-readonly')).toBeNull();
  expect(el('wine-zone-1-plus').getAttribute('aria-label')).toBe('Zvýšit cíl na 13 °C');
  const preset = screen.getByTestId('wine-zone-1-preset') as HTMLSelectElement;
  expect(preset.value).toBe('white');
  expect(Array.from(preset.options).map((o) => o.textContent)).toEqual([
    'Šumivé',
    'Bílé',
    'Červené',
    'Růžové',
  ]);
  // No free text input and no raw preset codes anywhere on the card.
  expect(document.querySelector('input')).toBeNull();
  expect(card).not.toMatch(/iot_|sparkling|white/);
});

it('bez bindingu termostatu je zóna jen pro čtení, bez světla jen stav', () => {
  const view = mount(READ_ONLY);
  expect(screen.queryByTestId('wine-zone-1-controls')).toBeNull();
  expect(screen.queryByTestId('wine-zone-2-minus')).toBeNull();
  expect(text('wine-cellar-chip')).toContain('cíl 12 °C');
  expect(screen.getByTestId('wine-cooler-light-switch')).toBeTruthy();
  for (const zone of [1, 2]) expect(text(`wine-zone-${zone}-readonly`)).toBe('Jen čtení');
  cleanup();
  // The light bound to a non-light entity, or no connection at all: nothing to press.
  mount(
    { ...READ_ONLY, wine_light: 'sensor.demo_wine_light_state' },
    {
      ...states(),
      'sensor.demo_wine_light_state': entity('sensor.demo_wine_light_state', 'on'),
    },
  );
  expect(text('wine-cooler-light')).toContain('zapnuto');
  expect(document.querySelector('button')).toBeNull();
  cleanup();
  const store = createEntityStore();
  store.update(states());
  render(<Harness store={store} bindings={FULL} />);
  expect(document.querySelector('button, select')).toBeNull();
  expect(text('wine-cellar-chip')).toContain('cíl 12 °C');
  expect(view.sent).toHaveLength(0);
});

it('−/+ na mezích jsou vypnuté s viditelným důvodem z atributů entity', () => {
  const view = mount(FULL, {
    ...states(5, 20),
    [ZONE(2)]: climate(2, 9, { min_temp: 7, max_temp: 9, target_temp_step: 0.5 }),
  });
  expect(el('wine-zone-1-minus').disabled).toBe(true);
  expect(el('wine-zone-1-plus').disabled).toBe(false);
  expect(text('wine-zone-1-note')).toBe('minimum 5 °C');
  expect(el('wine-zone-2-plus').disabled).toBe(true);
  expect(text('wine-zone-2-note')).toBe('maximum 9 °C');
  fireEvent.click(el('wine-zone-1-minus'));
  expect(view.sent).toHaveLength(0);
  fireEvent.click(el('wine-zone-2-minus'));
  expect(view.sent[0]).toMatchObject({ action: 'set_temperature', zone: 2, temperature: 8.5 });
});

it('odesílání: vše vypnuté, „Odesílám…“, hodnota až ze stavu HA', async () => {
  const view = mount();
  fireEvent.click(el('wine-zone-1-plus'));
  fireEvent.click(el('wine-zone-1-plus'));
  fireEvent.click(el('wine-cooler-light-switch'));
  expect(view.sent).toHaveLength(1);
  expect(view.sent[0]).toMatchObject({
    type: 'homebrain/wine/cooler_command',
    action: 'set_temperature',
    zone: 1,
    temperature: 13,
  });
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
  // The zone being sent is marked busy, the other one only locked.
  expect(el('wine-zone-1-controls').getAttribute('data-state')).toBe('sending');
  expect(el('wine-zone-1-controls').getAttribute('aria-busy')).toBe('true');
  expect(el('wine-zone-2-controls').getAttribute('data-state')).toBe('locked');
  expect(el('wine-zone-2-controls').hasAttribute('aria-busy')).toBe(false);
  for (const id of ['wine-zone-1-plus', 'wine-zone-1-minus', 'wine-zone-2-plus'])
    expect(el(id).disabled).toBe(true);
  expect(el('wine-cooler-light-switch').disabled).toBe(true);
  // Not optimistic: still the reported 12 °C after the backend accepted the command.
  await view.ok();
  expect(text('wine-zone-1-target')).toBe('Cíl 12 °C');
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
  view.update(states(13));
  expect(text('wine-zone-1-target')).toBe('Cíl 13 °C');
  expect(text('wine-zone-1-note')).toBe('');
  expect(el('wine-zone-1-plus').disabled).toBe(false);
  for (const zone of [1, 2])
    expect(el(`wine-zone-${zone}-controls`).getAttribute('data-state')).toBe('idle');
});

it('nepotvrzeno do 15 s a chyba služby jsou inline u prvku', async () => {
  const view = mount();
  fireEvent.click(el('wine-zone-2-minus'));
  await view.ok();
  act(() => void vi.advanceTimersByTime(CONFIRM_MS));
  expect(text('wine-zone-2-note')).toBe('Chladnička zatím nepotvrdila změnu');
  expect(el('wine-zone-2-minus').disabled).toBe(false);
  fireEvent.click(el('wine-cooler-light-switch'));
  await view.fail({ code: 'COOLER_DEVICE_FAILED', message: 'Chladnička příkaz nepřijala.' });
  const note = screen.getByTestId('wine-cooler-light-note');
  expect(note.textContent).toBe('Chladnička příkaz nepřijala.');
  expect(note.getAttribute('role')).toBe('alert');
  expect(text('wine-cooler-light')).toContain('vypnuto');
  expect(el('wine-cooler-light-switch').disabled).toBe(false);
});

it('předvolba: jen hodnota ze seznamu entity, neznámá je pojmenovaná', () => {
  const view = mount(FULL, { ...states(), [ZONE(2)]: climate(2, 16, { preset_mode: 'eco_x' }) });
  const second = screen.getByTestId('wine-zone-2-preset') as HTMLSelectElement;
  expect(second.options[0]!.textContent).toBe('neznámá předvolba (eco_x)');
  expect(second.options[0]!.disabled).toBe(true);
  fireEvent.change(screen.getByTestId('wine-zone-1-preset'), { target: { value: 'red' } });
  expect(view.sent).toEqual([
    expect.objectContaining({ action: 'set_preset', zone: 1, preset: 'red' }),
  ]);
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
});

it('po přepnutí světla beze změny zón žádné varování', async () => {
  const view = mount();
  fireEvent.click(el('wine-cooler-light-switch'));
  expect(view.sent[0]).toMatchObject({ action: 'light', on: true });
  await view.ok();
  view.update(states(12, 16, 'on'));
  expect(el('wine-cooler-light-switch').getAttribute('aria-checked')).toBe('true');
  expect(screen.queryByTestId('wine-cooler-resets')).toBeNull();
});

it('po přepnutí světla změna cíle → varování s „Vrátit“', async () => {
  const view = mount();
  fireEvent.click(el('wine-cooler-light-switch'));
  await view.ok();
  view.update(states(5, 16, 'on'));
  expect(text('wine-cooler-resets-title')).toBe('Po přepnutí světla se změnila cílová teplota');
  expect(text('wine-cooler-reset-1')).toContain('Zóna 1: 12 → 5\u00a0°C');
  expect(screen.queryByTestId('wine-cooler-reset-2')).toBeNull();
  const restore = el('wine-cooler-restore-1');
  expect(restore.textContent).toBe('Vrátit 12 °C');
  fireEvent.click(restore);
  expect(view.sent[1]).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 12 });
  expect(el('wine-cooler-restore-1').textContent).toBe('Odesílám…');
  await view.ok();
  view.update(states(12, 16, 'on'));
  expect(screen.queryByTestId('wine-cooler-resets')).toBeNull();
});

it('po přepnutí světla změna obou zón → jedno varování s řádkem na zónu', async () => {
  const view = mount();
  fireEvent.click(el('wine-cooler-light-switch'));
  await view.ok();
  view.update(states(5, 6, 'on'));
  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(1);
  expect(alerts[0]!.getAttribute('data-testid')).toBe('wine-cooler-resets');
  const headings = screen.getAllByRole('heading');
  expect(headings).toHaveLength(1);
  expect(headings[0]!.textContent).toBe('Po přepnutí světla se změnily cílové teploty zón');
  expect(alerts[0]!.querySelectorAll('li')).toHaveLength(2);
  expect(text('wine-cooler-reset-1')).toContain('Zóna 1: 12 → 5\u00a0°C');
  expect(text('wine-cooler-reset-2')).toContain('Zóna 2: 16 → 6\u00a0°C');
  // „Vrátit“ is the primary action, „Ponechat“ the quiet one; no „Vrátit vše“.
  expect(el('wine-cooler-restore-2').className).toContain('wine-ctl-btn--primary');
  expect(el('wine-cooler-keep-2').className).toContain('wine-ctl-btn--quiet');
  expect(screen.queryByText(/Vrátit vše/)).toBeNull();
  fireEvent.click(el('wine-cooler-keep-1'));
  expect(screen.queryByTestId('wine-cooler-reset-1')).toBeNull();
  expect(screen.getByRole('heading').textContent).toBe(
    'Po přepnutí světla se změnila cílová teplota',
  );
  expect(view.sent).toHaveLength(1);
});
