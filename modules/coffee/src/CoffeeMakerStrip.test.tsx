// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createEntityStore, type ConnectionLike } from '@homebrain/ha-client';
import { CoffeeMakerStrip } from './CoffeeMakerStrip.js';
import { coffeePowerState, coffeeWatts, observeCoffeePower } from './coffeePower.js';

const POWER = 'energy_appliance_coffee_maker_power';
const ENERGY = 'energy_appliance_coffee_maker_energy';
const ID = 'sensor.demo_power';
const reading = (state: string, unit = 'W') => ({
  entity_id: ID,
  state,
  attributes: { unit_of_measurement: unit },
  last_updated: '2000-01-01T00:00:00Z',
});
const strip = () => screen.getByTestId('coffee-maker-strip');

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ['0', 'W', 'off'],
  ['0.999', 'W', 'off'],
  ['1', 'W', 'idle'],
  ['14.999', 'W', 'idle'],
  ['15', 'W', 'running'],
  ['0.015', 'kW', 'running'],
  ['0.004', 'kW', 'idle'],
  ['unavailable', 'W', 'unknown'],
  ['unknown', 'W', 'unknown'],
  ['NaN', 'W', 'unknown'],
  ['', 'W', 'unknown'],
  ['1', 'V', 'unknown'],
])('classifies %s %s as %s without history', (value, unit, expected) => {
  const watts = coffeeWatts(reading(value, unit));
  expect(coffeePowerState({ watts, holdUntil: null }, Date.now())).toBe(expected);
});

it('treats a missing entity as unknown and clears a previous hold across outages', () => {
  const empty = { watts: coffeeWatts(undefined), holdUntil: null };
  let power = observeCoffeePower(empty, 1330, 0);
  power = observeCoffeePower(power, 5, 60_000);
  expect(coffeePowerState(power, 60_000)).toBe('running');
  power = observeCoffeePower(power, null, 65_000);
  expect(coffeePowerState(power, 65_000)).toBe('unknown');
  power = observeCoffeePower(power, 5, 66_000);
  expect(coffeePowerState(power, 66_000)).toBe('idle');
});

it('replays heating, short and long pauses, a rinse and shutdown', () => {
  vi.useFakeTimers();
  const store = createEntityStore();
  const bindings = { [POWER]: ID };
  const set = (value: string) => act(() => store.update({ [ID]: reading(value) }));
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const expectState = (label: string, device: string) => {
    expect(within(strip()).getByText(label)).toBeTruthy();
    expect(strip().querySelector('[data-kind="coffee-maker"]')?.getAttribute('data-state')).toBe(
      device,
    );
  };

  set('0');
  const view = render(<CoffeeMakerStrip store={store} bindings={bindings} />);
  expect(strip().getAttribute('aria-expanded')).toBe('false');
  expectState('Vypnutý', 'off');
  set('1');
  expectState('Zapnutý', 'idle');
  advance(5000);
  set('1330');
  advance(60_000);
  expectState('Pracuje', 'running');
  set('4');
  advance(5000);
  set('1500');
  advance(8000);
  set('3');
  advance(10_000);
  set('5');
  advance(19_999);
  expectState('Pracuje', 'running');
  advance(1);
  expectState('Zapnutý', 'idle');
  advance(70_000);
  expectState('Zapnutý', 'idle');
  set('54');
  advance(20_000);
  expectState('Pracuje', 'running');
  set('0');
  expectState('Vypnutý', 'off');
  set('unknown');
  expectState('Stav neznámý', 'off');

  set('20');
  set('3');
  expectState('Pracuje', 'running');
  set('0');
  expectState('Vypnutý', 'off');
  set('3');
  expectState('Zapnutý', 'idle');
  set('20');
  set('3');
  expectState('Pracuje', 'running');
  view.unmount();
  render(<CoffeeMakerStrip store={store} bindings={bindings} />);
  expectState('Zapnutý', 'idle');
});

it('re-arms the hold when its timer fires before the deadline', () => {
  vi.useFakeTimers();
  const store = createEntityStore();
  const set = (value: string) => act(() => store.update({ [ID]: reading(value) }));
  render(<CoffeeMakerStrip store={store} bindings={{ [POWER]: ID }} />);
  set('1330');
  set('4');
  // The timer is due in 30 s, but the clock lags 50 ms behind it.
  vi.setSystemTime(Date.now() - 50);
  act(() => vi.advanceTimersByTime(30_000));
  expect(within(strip()).getByText('Pracuje')).toBeTruthy();
  act(() => vi.advanceTimersByTime(50));
  expect(within(strip()).getByText('Zapnutý')).toBeTruthy();
});

it('omits the strip when only the energy binding exists', () => {
  const { container } = render(
    <CoffeeMakerStrip store={createEntityStore()} bindings={{ [ENERGY]: 'sensor.demo_energy' }} />,
  );
  expect(container.firstChild).toBeNull();
});

it('requests daily energy only from its existing statistic when expanded', async () => {
  const store = createEntityStore();
  store.update({ [ID]: reading('1.33', 'kW') });
  const send = vi.fn<(message: { type: string }) => Promise<{ change: number }>>();
  send.mockResolvedValue({ change: 0.02 });
  const connection: ConnectionLike = {
    sendMessagePromise: async <T,>(message: { type: string }) => (await send(message)) as T,
  };
  render(
    <CoffeeMakerStrip
      store={store}
      bindings={{ [POWER]: ID, [ENERGY]: 'sensor.demo_energy' }}
      connection={connection}
    />,
  );
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(strip());
  expect(strip().getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('1,33 kW')).toBeTruthy();
  expect(await screen.findByText('0,02 kWh')).toBeTruthy();
  expect(send).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      type: 'recorder/statistic_during_period',
      statistic_id: 'sensor.demo_energy',
    }),
  );
  expect(screen.getAllByRole('button')).toEqual([strip()]);
});

it('shows only power and its explanation when there is no daily energy source', () => {
  render(<CoffeeMakerStrip store={createEntityStore()} bindings={{ [POWER]: ID }} />);
  fireEvent.click(strip());
  expect(screen.getByText('Aktuální příkon')).toBeTruthy();
  expect(screen.getByText(/„Pracuje“ znamená i nahřívání nebo proplach/)).toBeTruthy();
  expect(screen.queryByText('Spotřeba dnes')).toBeNull();
});
