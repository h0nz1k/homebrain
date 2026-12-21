// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEntityStore } from '@homebrain/ha-client';
import type { ConnectionLike, EntityStateLike } from '@homebrain/ha-client';
import { CONFIRM_MS } from '../cooler.js';
import { CoolerCard, useCooler } from './parts.js';
import { wineStyles } from './wineStyles.js';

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

type Signals = Parameters<typeof CoolerCard>[0]['signals'];
function Harness(props: {
  store: ReturnType<typeof createEntityStore>;
  bindings: Record<string, string>;
  connection?: ConnectionLike;
  signals?: Signals;
}) {
  const cooler = useCooler(props);
  return <CoolerCard cooler={cooler} signals={props.signals ?? []} connection={props.connection} />;
}

/** Toggle the card between the collapsed strip and the full overview. */
const toggle = () => fireEvent.click(screen.getByTestId('wine-cooler-strip'));
/** The expanded part of the card (absent while collapsed). */
const body = () => screen.queryByTestId('wine-cooler-body');

/** Render the card; the tests of the full card start with it expanded (`expand`). */
function mount(
  bindings: Record<string, string> = FULL,
  initial: States = states(),
  { expand = true, signals = [] as Signals }: { expand?: boolean; signals?: Signals } = {},
) {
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
  render(<Harness store={store} bindings={bindings} connection={connection} signals={signals} />);
  if (expand) toggle();
  return {
    sent,
    update: (next: States) => act(() => store.update(next)),
    ok: () => act(async () => settle!.resolve({ ok: true })),
    fail: (error: unknown) => act(async () => settle!.reject(error)),
  };
}
const el = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
/** Text of a test id; the °C / % of HA values use a non-breaking space, compared as a space. */
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/\u00a0/g, ' ');
const sheet = () => screen.queryByTestId('wine-cooler-sheet');
/** Lit state of the illustration on the card (`data-light` of the wine-cooler DeviceIcon). */
const lit = (root: Element) =>
  root.querySelector('svg[data-kind="wine-cooler"] [data-light]')?.getAttribute('data-light');
/** Open the settings dialog from the zone tile on the card. */
const open = (zone = 1) => fireEvent.click(el(`wine-zone-${zone}-open`));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('karta je přehled: ilustrace, dlaždice zón, světlo; ovládání až v dialogu', () => {
  mount();
  const card = screen.getByTestId('wine-cellar-chip');
  expect(card.textContent).toContain('Zóna 1 · horní');
  expect(text('wine-zone-1-temp')).toBe('11,8 °C');
  expect(text('wine-zone-1-goal')).toBe('cíl 12 °C');
  // Preset as an icon chip with the Czech name, tone as icon + word on every tile.
  expect(card.textContent).toContain('Bílé');
  expect(card.querySelectorAll('.wine-preset-chip svg')).toHaveLength(2);
  expect(card.querySelectorAll('.wine-zone-tone svg').length).toBeGreaterThan(0);
  expect(text('wine-cooler-light')).toContain('Světlo vypnuto');
  expect(lit(card)).toBe('off');
  // No −/+ or preset tiles on the card itself; the tile opens the dialog.
  expect(screen.queryByTestId('wine-zone-1-plus')).toBeNull();
  expect(screen.queryByTestId('wine-preset-white')).toBeNull();
  expect(el('wine-zone-1-open').getAttribute('aria-haspopup')).toBe('dialog');
  const light = el('wine-cooler-light-switch');
  expect(light.getAttribute('aria-pressed')).toBe('false');
  expect(light.getAttribute('aria-label')).toBe('Světlo');
  expect(screen.queryByTestId('wine-zone-1-readonly')).toBeNull();
  expect(document.querySelector('input, select')).toBeNull();
  expect(card.textContent).not.toMatch(/iot_|sparkling|white/);
});

it('dialog: otevření z dlaždice, přepnutí zóny, zavření Esc i tlačítkem s návratem fokusu', () => {
  mount();
  const tile = el('wine-zone-2-open');
  tile.focus();
  fireEvent.click(tile);
  const dialog = sheet()!;
  expect(dialog.getAttribute('role')).toBe('dialog');
  const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
  expect(title?.textContent).toBe('Vinotéka');
  // Opened on the zone of the tile.
  expect(el('wine-zone-tab-2').getAttribute('aria-selected')).toBe('true');
  expect(text('wine-zone-2-target')).toBe('16 °C');
  expect(text('wine-zone-2-current')).toBe('aktuálně 15,8 °C');
  fireEvent.click(el('wine-zone-tab-1'));
  expect(el('wine-zone-tab-1').getAttribute('aria-selected')).toBe('true');
  expect(text('wine-zone-1-target')).toBe('12 °C');
  expect(screen.queryByTestId('wine-zone-2-target')).toBeNull();
  // Arrow keys move between the zone tabs.
  fireEvent.keyDown(el('wine-zone-tab-1'), { key: 'ArrowRight' });
  expect(el('wine-zone-tab-2').getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(tile);
  open(1);
  fireEvent.click(screen.getByRole('button', { name: 'Zavřít' }));
  expect(sheet()).toBeNull();
  // A click on the backdrop closes it as well.
  open(1);
  fireEvent.click(sheet()!.parentElement!);
  expect(sheet()).toBeNull();
});

it('dialog: cíl −/+ a šipky jako spinbutton, předvolby jako dlaždice', () => {
  const view = mount();
  open(1);
  const spin = screen.getByRole('spinbutton');
  expect(spin.getAttribute('aria-valuemin')).toBe('5');
  expect(spin.getAttribute('aria-valuemax')).toBe('20');
  expect(spin.getAttribute('aria-valuenow')).toBe('12');
  expect(spin.getAttribute('aria-valuetext')).toBe('Cíl 12\u00a0°C');
  expect(el('wine-zone-1-plus').getAttribute('aria-label')).toBe('Zvýšit cíl na 13\u00a0°C');
  fireEvent.keyDown(spin, { key: 'ArrowUp' });
  expect(view.sent[0]).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 13 });
  cleanup();
  const second = mount();
  open(1);
  fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'ArrowDown' });
  expect(second.sent[0]).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 11 });
  cleanup();
  const third = mount();
  open(1);
  const group = screen.getByRole('radiogroup');
  const tiles = Array.from(group.querySelectorAll('[role="radio"]'));
  expect(tiles.map((t) => t.textContent)).toEqual(['Šumivé', 'Bílé', 'Červené', 'Růžové']);
  expect(el('wine-preset-white').getAttribute('aria-checked')).toBe('true');
  expect(el('wine-preset-red').getAttribute('aria-checked')).toBe('false');
  for (const tile of tiles) expect(tile.querySelector('svg')).toBeTruthy();
  // Recommended band for the preset is named next to the scale.
  expect(text('wine-scale-legend')).toBe('Doporučeno pro bílé: 8–12 °C');
  fireEvent.click(el('wine-preset-white'));
  expect(third.sent).toHaveLength(0);
  fireEvent.click(el('wine-preset-red'));
  expect(third.sent).toEqual([
    expect.objectContaining({ action: 'set_preset', zone: 1, preset: 'red' }),
  ]);
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
});

it('bez bindingu termostatu je zóna jen pro čtení, bez spojení se dialog neotvírá', () => {
  const view = mount(READ_ONLY);
  expect(screen.queryByTestId('wine-zone-1-open')).toBeNull();
  expect(screen.queryByTestId('wine-zone-1-controls')).toBeNull();
  expect(text('wine-cellar-chip')).toContain('cíl 12 °C');
  expect(screen.getByTestId('wine-cooler-light-switch')).toBeTruthy();
  for (const zone of [1, 2]) expect(text(`wine-zone-${zone}-readonly`)).toBe('Jen čtení');
  cleanup();
  // The light bound to a non-light entity: nothing to press, the state is still shown.
  mount(
    { ...READ_ONLY, wine_light: 'sensor.demo_wine_light_state' },
    {
      ...states(),
      'sensor.demo_wine_light_state': entity('sensor.demo_wine_light_state', 'on'),
    },
  );
  expect(text('wine-cooler-light')).toContain('zapnuto');
  expect(lit(screen.getByTestId('wine-cellar-chip'))).toBe('on');
  // The strip is the only button; the full card has nothing to press.
  expect(body()!.querySelector('button')).toBeNull();
  cleanup();
  // No connection (kiosk, read-only roles): values only, no dialog, no buttons.
  const store = createEntityStore();
  store.update(states());
  render(<Harness store={store} bindings={FULL} />);
  toggle();
  expect(body()!.querySelector('button, select')).toBeNull();
  expect(screen.queryByTestId('wine-zone-1-open')).toBeNull();
  expect(text('wine-cellar-chip')).toContain('cíl 12 °C');
  expect(view.sent).toHaveLength(0);
});

it('−/+ na mezích jsou vypnuté s viditelným důvodem z atributů entity', () => {
  const view = mount(FULL, {
    ...states(5, 20),
    [ZONE(2)]: climate(2, 9, { min_temp: 7, max_temp: 9, target_temp_step: 0.5 }),
  });
  open(1);
  expect(el('wine-zone-1-minus').disabled).toBe(true);
  expect(el('wine-zone-1-plus').disabled).toBe(false);
  expect(text('wine-zone-1-note')).toBe('minimum 5 °C');
  fireEvent.click(el('wine-zone-1-minus'));
  fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'ArrowDown' });
  expect(view.sent).toHaveLength(0);
  fireEvent.click(el('wine-zone-tab-2'));
  expect(el('wine-zone-2-plus').disabled).toBe(true);
  expect(text('wine-zone-2-note')).toBe('maximum 9 °C');
  fireEvent.click(el('wine-zone-2-minus'));
  expect(view.sent[0]).toMatchObject({ action: 'set_temperature', zone: 2, temperature: 8.5 });
});

it('odesílání: vše vypnuté, „Odesílám…“, hodnota až ze stavu HA', async () => {
  const view = mount();
  open(1);
  fireEvent.click(el('wine-zone-1-plus'));
  fireEvent.click(el('wine-zone-1-plus'));
  fireEvent.click(el('wine-light-toggle'));
  expect(view.sent).toHaveLength(1);
  expect(view.sent[0]).toMatchObject({
    type: 'homebrain/wine/cooler_command',
    action: 'set_temperature',
    zone: 1,
    temperature: 13,
  });
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
  expect(el('wine-zone-1-controls').getAttribute('data-state')).toBe('sending');
  expect(el('wine-zone-1-controls').getAttribute('aria-busy')).toBe('true');
  for (const id of ['wine-zone-1-plus', 'wine-zone-1-minus', 'wine-preset-red'])
    expect(el(id).disabled).toBe(true);
  expect(el('wine-light-toggle').disabled).toBe(true);
  expect(el('wine-cooler-light-switch').disabled).toBe(true);
  // The other zone only waits (locked), it is not the one being sent.
  fireEvent.click(el('wine-zone-tab-2'));
  expect(el('wine-zone-2-controls').getAttribute('data-state')).toBe('locked');
  expect(el('wine-zone-2-controls').hasAttribute('aria-busy')).toBe(false);
  expect(el('wine-zone-2-plus').disabled).toBe(true);
  fireEvent.click(el('wine-zone-tab-1'));
  // Not optimistic: still the reported 12 °C after the backend accepted the command.
  await view.ok();
  expect(text('wine-zone-1-target')).toBe('12 °C');
  expect(text('wine-zone-1-note')).toBe('Odesílám…');
  view.update(states(13));
  expect(text('wine-zone-1-target')).toBe('13 °C');
  expect(text('wine-zone-1-note')).toBe('');
  expect(el('wine-zone-1-plus').disabled).toBe(false);
  expect(el('wine-zone-1-controls').getAttribute('data-state')).toBe('idle');
});

it('nepotvrzeno do 15 s a chyba služby jsou inline u prvku', async () => {
  const view = mount();
  open(2);
  fireEvent.click(el('wine-zone-2-minus'));
  await view.ok();
  act(() => void vi.advanceTimersByTime(CONFIRM_MS));
  expect(text('wine-zone-2-note')).toBe('Vinotéka zatím nepotvrdila změnu');
  expect(el('wine-zone-2-minus').disabled).toBe(false);
  fireEvent.click(el('wine-zone-2-minus'));
  await view.fail({ code: 'COOLER_OUT_OF_RANGE', message: 'Teplota je mimo rozsah.' });
  const zoneNote = screen.getByTestId('wine-zone-2-note');
  expect(zoneNote.textContent).toBe('Teplota je mimo rozsah.');
  expect(zoneNote.getAttribute('role')).toBe('alert');
  expect(text('wine-zone-2-target')).toBe('16 °C');
  fireEvent.click(el('wine-light-toggle'));
  await view.fail({ code: 'COOLER_DEVICE_FAILED', message: 'Vinotéka příkaz nepřijala.' });
  // The light error is shown at the dialog's light tile and at the card's quick button.
  for (const id of ['wine-sheet-light-note', 'wine-cooler-light-note']) {
    expect(text(id)).toBe('Vinotéka příkaz nepřijala.');
    expect(screen.getByTestId(id).getAttribute('role')).toBe('alert');
  }
  expect(text('wine-light-toggle')).toContain('vypnuto');
  expect(el('wine-light-toggle').disabled).toBe(false);
});

it('neznámá předvolba je pojmenovaná a žádná dlaždice není vybraná', () => {
  mount(FULL, { ...states(), [ZONE(2)]: climate(2, 16, { preset_mode: 'eco_x' }) });
  expect(text('wine-cellar-chip')).toContain('neznámá předvolba (eco_x)');
  open(2);
  expect(text('wine-zone-2-preset-unknown')).toContain('neznámá předvolba (eco_x)');
  expect(document.querySelector('[role="radio"][aria-checked="true"]')).toBeNull();
  expect(screen.queryByTestId('wine-scale-legend')).toBeNull();
});

it('světlo na kartě i v dialogu přepíná a ilustrace se rozsvítí podle stavu HA', async () => {
  const view = mount();
  const card = screen.getByTestId('wine-cellar-chip');
  fireEvent.click(el('wine-cooler-light-switch'));
  expect(view.sent[0]).toMatchObject({ action: 'light', on: true });
  // Nothing optimistic: still dark until HA reports the light on.
  expect(lit(card)).toBe('off');
  await view.ok();
  view.update(states(12, 16, 'on'));
  expect(el('wine-cooler-light-switch').getAttribute('aria-pressed')).toBe('true');
  expect(lit(card)).toBe('on');
  expect(text('wine-cooler-light')).toContain('Světlo zapnuto');
  expect(screen.queryByTestId('wine-cooler-resets')).toBeNull();
  open(1);
  const dialogArt = () => lit(sheet()!);
  expect(dialogArt()).toBe('on');
  expect(el('wine-light-toggle').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(el('wine-light-toggle'));
  expect(view.sent[1]).toMatchObject({ action: 'light', on: false });
  await view.ok();
  view.update(states(12, 16, 'off'));
  expect(dialogArt()).toBe('off');
  expect(el('wine-light-toggle').getAttribute('aria-pressed')).toBe('false');
  expect(text('wine-light-toggle')).toContain('vypnuto');
});

it('po přepnutí světla změna cíle → varování s „Vrátit“', async () => {
  const view = mount();
  fireEvent.click(el('wine-cooler-light-switch'));
  await view.ok();
  view.update(states(5, 16, 'on'));
  expect(text('wine-cooler-resets-title')).toBe('Po přepnutí světla se změnila cílová teplota');
  expect(text('wine-cooler-reset-1')).toContain('Zóna 1: 12 → 5 °C');
  expect(screen.queryByTestId('wine-cooler-reset-2')).toBeNull();
  const restore = el('wine-cooler-restore-1');
  expect(restore.textContent).toBe('Vrátit 12\u00a0°C');
  fireEvent.click(restore);
  expect(view.sent[1]).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 12 });
  expect(el('wine-cooler-restore-1').textContent).toBe('Odesílám…');
  await view.ok();
  view.update(states(12, 16, 'on'));
  expect(screen.queryByTestId('wine-cooler-resets')).toBeNull();
});

it('varování po světle se ukáže i v otevřeném dialogu (jen jednou)', async () => {
  const view = mount();
  open(1);
  fireEvent.click(el('wine-light-toggle'));
  await view.ok();
  view.update(states(5, 16, 'on'));
  expect(screen.getAllByTestId('wine-cooler-resets')).toHaveLength(1);
  expect(sheet()!.contains(screen.getByTestId('wine-cooler-resets'))).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getAllByTestId('wine-cooler-resets')).toHaveLength(1);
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
  expect(text('wine-cooler-reset-1')).toContain('Zóna 1: 12 → 5 °C');
  expect(text('wine-cooler-reset-2')).toContain('Zóna 2: 16 → 6 °C');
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

it('dotykové plochy dialogu: značka cíle na škále i „Vypnout“ mají aspoň 44 px', () => {
  const rule = (selector: string) =>
    wineStyles.split('\n').find((line) => line.startsWith(`${selector}{`)) ?? '';
  expect(wineStyles).toContain('.wine-root{--wine-hit:44px;');
  const hit = rule('.wine-scale-target::after');
  expect(hit).toContain('width:var(--wine-hit,44px)');
  expect(hit).toContain('height:var(--wine-hit,44px)');
  expect(rule('.wine-light-tile-pill')).toContain('min-height:var(--wine-hit,44px)');
  // The mark the area belongs to is rendered in the dialog.
  mount();
  open();
  expect(document.querySelector('.wine-scale-target')).toBeTruthy();
  expect(document.querySelector('.wine-light-tile-pill')).toBeTruthy();
});

/* ---------- collapsed strip (default state) ---------- */
const stripEl = () => el('wine-cooler-strip');
const label = (id: string) =>
  (screen.getByTestId(id).getAttribute('aria-label') ?? '').replace(/\u00a0/g, ' ');
const signal = (id: string) => ({ id, title: `Upozornění ${id}`, context: 'kontext' });

it('výchozí stav je sbalený pruh; klik rozbalí plnou kartu a další ji sbalí', () => {
  mount(FULL, states(), { expand: false });
  const strip = stripEl();
  expect(strip.tagName).toBe('BUTTON');
  expect(strip.getAttribute('type')).toBe('button');
  expect(strip.getAttribute('aria-expanded')).toBe('false');
  // The controlled region exists but is hidden and empty: nothing of the full card is in the DOM.
  const region = document.getElementById(strip.getAttribute('aria-controls')!)!;
  expect(region.hidden).toBe(true);
  expect(region.childElementCount).toBe(0);
  expect(body()).toBeNull();
  for (const id of ['wine-zone-1-open', 'wine-cooler-light-switch', 'wine-zone-1-temp'])
    expect(screen.queryByTestId(id)).toBeNull();
  // Zone names are the short form of the labels from the data, values as HA reports them.
  expect(text('wine-strip-zone-z1')).toBe('Horní11,8 °C');
  expect(text('wine-strip-zone-z2')).toBe('Dolní15,6 °C');
  expect(label('wine-cooler-strip')).toBe(
    'Vinotéka: horní 11,8 °C, dolní 15,6 °C, v pořádku. Rozbalit.',
  );
  fireEvent.click(strip);
  expect(strip.getAttribute('aria-expanded')).toBe('true');
  expect(region.hidden).toBe(false);
  expect(body()).toBeTruthy();
  expect(region.contains(body())).toBe(true);
  expect(text('wine-zone-1-temp')).toBe('11,8 °C');
  expect(label('wine-cooler-strip')).toMatch(/v pořádku\. Sbalit\.$/);
  // The name is in the strip only – the expanded card does not repeat it.
  expect(body()!.querySelector('.wine-cooler-head')!.textContent).toBe('V pořádku');
  fireEvent.click(strip);
  expect(strip.getAttribute('aria-expanded')).toBe('false');
  expect(body()).toBeNull();
});

it('pruh je nativní tlačítko: fokus a aktivace z klávesnice přepínají', () => {
  mount(FULL, states(), { expand: false });
  const strip = stripEl();
  strip.focus();
  expect(document.activeElement).toBe(strip);
  expect(strip.disabled).toBe(false);
  // Enter / Space on a native <button> arrive as a click (the browser part is covered by e2e).
  act(() => strip.click());
  expect(strip.getAttribute('aria-expanded')).toBe('true');
  act(() => strip.click());
  expect(strip.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(strip);
});

it('pruh: v pořádku jen ikona; Pozor, Mimo rozsah a Chyba ikona se slovem', () => {
  mount(FULL, states(), { expand: false });
  const state = () => screen.getByTestId('wine-strip-state');
  expect(state().getAttribute('data-tone')).toBe('ok');
  expect(state().querySelector('svg')).toBeTruthy();
  expect(state().textContent).toBe('');
  expect(label('wine-strip-state')).toBe('V pořádku');
  expect(screen.getByTestId('wine-cellar-chip').getAttribute('data-tone')).toBe('ok');
  expect(stripEl().querySelector('.wine-strip-zl svg')).toBeNull();
  cleanup();
  // Zone 1 is 2.2 °C off its target → „Pozor“; the zone itself carries an icon, zone 2 does not.
  mount(FULL, states(14), { expand: false });
  expect(state().textContent).toBe('Pozor');
  expect(state().getAttribute('data-tone')).toBe('warn');
  expect(state().querySelector('svg')).toBeTruthy();
  expect(screen.getByTestId('wine-strip-zone-z1').querySelector('svg')).toBeTruthy();
  expect(screen.getByTestId('wine-strip-zone-z2').querySelector('svg')).toBeNull();
  expect(label('wine-cooler-strip')).toContain('horní 11,8 °C (pozor), dolní 15,6 °C, pozor.');
  cleanup();
  mount(FULL, states(16), { expand: false });
  expect(state().textContent).toBe('Mimo rozsah');
  expect(state().getAttribute('data-tone')).toBe('crit');
  expect(screen.getByTestId('wine-cellar-chip').getAttribute('data-tone')).toBe('crit');
  cleanup();
  // Appliance error: short word in the strip, the code in its name and in the expanded card.
  mount(
    { ...FULL, wine_error: 'sensor.demo_wine_error' },
    { ...states(), 'sensor.demo_wine_error': entity('sensor.demo_wine_error', 'E5') },
    { expand: false },
  );
  expect(state().textContent).toBe('Chyba');
  expect(label('wine-strip-state')).toBe('Chyba: E5');
  expect(state().getAttribute('title')).toBe('Chyba: E5');
  expect(label('wine-cooler-strip')).toContain('chyba: E5. Rozbalit.');
  toggle();
  expect(body()!.textContent).toContain('Chyba: E5');
});

/** ISO time `hours` ago (synthetic ages for the freshness tests). */
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
/** The given states with `last_updated` moved `hours` back (all of them, or just `ids`). */
const aged = (all: States, hours: number, ids = Object.keys(all)): States => {
  const next = { ...all };
  for (const id of ids) next[id] = { ...next[id]!, last_updated: ago(hours) };
  return next;
};
const HUMIDITY = 'sensor.demo_wine_zone_1_humidity';
const WITH_HUMIDITY = { ...FULL, wine_zone_1_humidity: HUMIDITY };

it('pruh: zastaralá data nejsou zelený stav', () => {
  // Every bound entity of the cooler is older than the limit → nothing proves it still reports.
  mount(FULL, aged(states(), 3), { expand: false });
  const state = screen.getByTestId('wine-strip-state');
  expect(state.textContent).toBe('Zastaralé');
  expect(state.getAttribute('data-tone')).toBe('neutral');
  toggle();
  expect(body()!.textContent).toContain('V pořádku · zastaralé');
});

it('stálá teplota není zastaralá, když jiná entita vinotéky přišla nedávno', () => {
  // The temperature sits on its target for 5 h (no new value); the humidity came 5 min ago.
  const all = aged(states(), 5);
  all[HUMIDITY] = { ...entity(HUMIDITY, '62'), last_updated: ago(5 / 60) };
  mount(WITH_HUMIDITY, all, { expand: false });
  const state = screen.getByTestId('wine-strip-state');
  expect(state.getAttribute('data-tone')).toBe('ok');
  expect(state.textContent).toBe('');
  expect(label('wine-cooler-strip')).toBe(
    'Vinotéka: horní 11,8 °C, dolní 15,6 °C, v pořádku. Rozbalit.',
  );
  toggle();
  expect(body()!.textContent).not.toContain('zastaralé');
  expect(text('wine-zone-1-temp')).toBe('11,8 °C');
});

it('nedostupná teplota zůstává bez hodnoty i vedle čerstvých sousedů', () => {
  const all = states();
  all['sensor.demo_wine_zone_1_temperature'] = entity(
    'sensor.demo_wine_zone_1_temperature',
    'unavailable',
  );
  mount(READ_ONLY, all);
  expect(text('wine-zone-1-temp')).toBe('– °C');
  expect(text('wine-zone-2-temp')).toBe('15,6 °C');
  expect(body()!.textContent).not.toContain('zastaralé');
});

it('nedostupná entita není známkou života: zbytek starý → zastaralé', () => {
  const all = aged(states(), 5);
  all[LIGHT] = entity(LIGHT, 'unavailable');
  mount(FULL, all, { expand: false });
  expect(screen.getByTestId('wine-strip-state').textContent).toBe('Zastaralé');
});

it('sklep se řídí vlastním stářím, ne čerstvostí vinotéky', () => {
  const CELLAR = 'sensor.demo_wine_cellar_temperature';
  const bindings = { ...FULL, wine_cellar_temperature: CELLAR };
  // Fresh cooler, cellar sensor silent for 3 h → the cellar reading is stale.
  mount(
    bindings,
    { ...states(), [CELLAR]: { ...entity(CELLAR, '12.5'), last_updated: ago(3) } },
    { expand: false },
  );
  expect(screen.getByTestId('wine-strip-state').textContent).toBe('Zastaralé');
  cleanup();
  // Silent cooler, fresh cellar sensor → the cellar does not vouch for the cooler.
  mount(bindings, { ...aged(states(), 3), [CELLAR]: entity(CELLAR, '12.5') }, { expand: false });
  expect(screen.getByTestId('wine-strip-state').textContent).toBe('Zastaralé');
  cleanup();
  mount(bindings, { ...states(), [CELLAR]: entity(CELLAR, '12.5') }, { expand: false });
  expect(screen.getByTestId('wine-strip-state').getAttribute('data-tone')).toBe('ok');
});

it('pruh nenakonfigurované vinotéky; rozbalení ukáže nápovědu', () => {
  mount({}, {}, { expand: false });
  const strip = stripEl();
  expect(strip.textContent).toBe('Vinotéka nenakonfigurována');
  expect(strip.querySelector('svg[data-kind="wine-cooler"]')).toBeTruthy();
  expect(screen.queryByTestId('wine-strip-state')).toBeNull();
  expect(label('wine-cooler-strip')).toBe('Vinotéka: nenakonfigurována. Rozbalit.');
  expect(screen.getByTestId('wine-cellar-chip').getAttribute('data-tone')).toBe('neutral');
  expect(screen.queryByTestId('wine-cooler-unconfigured')).toBeNull();
  toggle();
  expect(text('wine-cooler-unconfigured')).toContain('není připojená');
  expect(body()!.textContent).toContain('Nenakonfigurováno');
});

it('pruh: odznak s počtem upozornění, samotná upozornění až po rozbalení', () => {
  mount(FULL, states(), { expand: false });
  expect(screen.queryByTestId('wine-strip-signals')).toBeNull();
  cleanup();
  mount(FULL, states(), {
    expand: false,
    signals: [signal('a'), signal('b')] as unknown as Signals,
  });
  const badge = screen.getByTestId('wine-strip-signals');
  expect(badge.textContent).toBe('2');
  expect(badge.getAttribute('aria-label')).toBe('2 upozornění');
  expect(badge.querySelector('svg')).toBeTruthy();
  expect(label('wine-cooler-strip')).toContain('v pořádku, 2 upozornění. Rozbalit.');
  expect(screen.queryByTestId('wine-signals')).toBeNull();
  toggle();
  expect(text('wine-signals')).toContain('Upozornění a');
  expect(screen.getByTestId('wine-strip-signals')).toBeTruthy();
});

it('pruh: malá ilustrace svítí podle stavu světla z HA', () => {
  const view = mount(FULL, states(12, 16, 'on'), { expand: false });
  const art = () => stripEl().querySelector('.wine-strip-art')!;
  const icon = () => art().querySelector('svg[data-kind="wine-cooler"]')!;
  // Size 32 → the simplified drawing of the DeviceIcon.
  expect(icon().getAttribute('width')).toBe('32');
  expect(icon().getAttribute('data-detail')).toBe('simple');
  expect(lit(stripEl())).toBe('on');
  expect(art().hasAttribute('data-lit')).toBe(true);
  view.update(states(12, 16, 'off'));
  expect(lit(stripEl())).toBe('off');
  expect(art().hasAttribute('data-lit')).toBe(false);
  // An unavailable light is not shown as lit.
  view.update({ ...states(), [LIGHT]: entity(LIGHT, 'unavailable') });
  expect(lit(stripEl())).toBe('off');
});

it('varování po světle sbalením nezmizí a „Vrátit“ funguje i pod pruhem', async () => {
  const view = mount();
  fireEvent.click(el('wine-cooler-light-switch'));
  await view.ok();
  // Collapsed while the appliance is still reacting: the warning appears under the strip.
  toggle();
  expect(body()).toBeNull();
  view.update(states(5, 16, 'on'));
  expect(stripEl().getAttribute('aria-expanded')).toBe('false');
  expect(text('wine-cooler-reset-1')).toContain('Zóna 1: 12 → 5 °C');
  expect(screen.getAllByTestId('wine-cooler-resets')).toHaveLength(1);
  // Expanding and collapsing keeps the one warning.
  toggle();
  expect(body()).toBeTruthy();
  expect(screen.getAllByTestId('wine-cooler-resets')).toHaveLength(1);
  toggle();
  expect(screen.getAllByTestId('wine-cooler-resets')).toHaveLength(1);
  fireEvent.click(el('wine-cooler-restore-1'));
  expect(view.sent[1]).toMatchObject({ action: 'set_temperature', zone: 1, temperature: 12 });
  await view.ok();
  view.update(states(12, 16, 'on'));
  expect(screen.queryByTestId('wine-cooler-resets')).toBeNull();
  expect(body()).toBeNull();
});

it('styl pruhu: dotykový cíl, otočení šipky a vypnutí animací při reduced-motion', () => {
  const rule = (selector: string) =>
    wineStyles.split('\n').find((line) => line.startsWith(`${selector}{`)) ?? '';
  expect(rule('.wine-cooler-strip')).toContain('min-height:48px');
  expect(rule('.wine-cooler-strip')).toContain('width:100%');
  expect(rule('.wine-cooler-body[hidden]')).toContain('display:none');
  expect(rule('.wine-cooler-body')).toContain('animation:wine-cooler-open .2s');
  expect(rule('.wine-cooler-strip[aria-expanded=true] .wine-strip-chev')).toContain('rotate(');
  const reduced = wineStyles
    .split('\n')
    .find((line) => line.startsWith('@media (prefers-reduced-motion:reduce){.wine-zone-spin'))!;
  expect(reduced).toContain('.wine-cooler-body');
  expect(reduced).toContain('animation:none');
  expect(reduced).toContain('.wine-strip-chev{transition:none}');
});
