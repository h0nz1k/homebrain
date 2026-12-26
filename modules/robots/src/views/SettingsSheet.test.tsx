// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRobotsDemo } from '../demo.js';
import { buildRobot, type RobotModel } from '../model.js';
import type { ServiceCallPlan } from '../commands.js';
import { SettingsSheet, VOLUME_SETTLE_MS } from './SettingsSheet.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function robot(
  slot = 1,
  patch: (states: ReturnType<typeof createRobotsDemo>['states']) => void = () => {},
) {
  const demo = createRobotsDemo(Date.parse('2026-11-03T10:00:00Z'), 'docked');
  patch(demo.states);
  return buildRobot(
    slot,
    demo.bindings,
    (id) => (id ? demo.states[id] : undefined),
    demo.ws.robots.find((m) => m.slot === slot),
  );
}
function mount(model: RobotModel, fail = false) {
  const calls: ServiceCallPlan[] = [];
  const onCall = vi.fn(async (plan: ServiceCallPlan) => {
    calls.push(plan);
    if (fail) throw new Error('Robot neodpovídá');
  });
  const view = render(
    <SettingsSheet robot={model} busy={false} onClose={() => {}} onCall={onCall} />,
  );
  return { calls, view };
}
const flush = () => act(async () => {});

it('volume: several steps write once, after the user stops', async () => {
  const { calls } = mount(robot());
  const plus = screen.getByRole('button', { name: 'Zvýšit: Hlasitost' });
  fireEvent.click(plus);
  fireEvent.click(plus);
  fireEvent.change(screen.getByLabelText('Hlasitost: posuvník'), { target: { value: '47' } });
  expect(calls).toEqual([]);
  await act(async () => vi.advanceTimersByTime(VOLUME_SETTLE_MS));
  expect(calls.map((c) => [c.service, c.entityId, c.data])).toEqual([
    ['number.set_value', 'number.demo_robot_1_volume', { value: 47 }],
  ]);
});

it('volume: back to the same value sends nothing', async () => {
  const { calls } = mount(robot());
  fireEvent.click(screen.getByRole('button', { name: 'Zvýšit: Hlasitost' }));
  fireEvent.click(screen.getByRole('button', { name: 'Snížit: Hlasitost' }));
  await act(async () => vi.advanceTimersByTime(VOLUME_SETTLE_MS * 2));
  expect(calls).toEqual([]);
});

it('volume: a failed write shows an error and returns to the real value', async () => {
  const { calls } = mount(robot(), true);
  fireEvent.click(screen.getByRole('button', { name: 'Zvýšit: Hlasitost' }));
  await act(async () => vi.advanceTimersByTime(VOLUME_SETTLE_MS));
  await flush();
  expect(calls).toHaveLength(1);
  expect(screen.getByTestId('settings-error').textContent).toContain('Robot neodpovídá');
  expect((screen.getByLabelText('Hlasitost') as HTMLInputElement).value).toBe('40');
});

it('time: typing writes nothing; blur writes a complete changed time once', async () => {
  const { calls } = mount(robot());
  const start = screen.getByTestId('settings-dnd-start') as HTMLInputElement;
  expect(start.value).toBe('22:00');
  fireEvent.focus(start);
  fireEvent.change(start, { target: { value: '23:15' } });
  expect(calls).toEqual([]);
  fireEvent.blur(start);
  await flush();
  expect(calls.map((c) => [c.service, c.entityId, c.data])).toEqual([
    ['time.set_value', 'time.demo_robot_1_dnd_start', { time: '23:15:00' }],
  ]);
  // Unchanged or incomplete → nothing, the field shows HA's value again.
  const end = screen.getByTestId('settings-dnd-end') as HTMLInputElement;
  fireEvent.focus(end);
  fireEvent.blur(end);
  fireEvent.focus(end);
  fireEvent.change(end, { target: { value: '' } });
  fireEvent.blur(end);
  await flush();
  expect(calls).toHaveLength(1);
  expect(end.value).toBe('07:30');
});

it('time: a failed write shows the error and restores the time', async () => {
  mount(robot(), true);
  const start = screen.getByTestId('settings-dnd-start') as HTMLInputElement;
  fireEvent.focus(start);
  fireEvent.change(start, { target: { value: '21:00' } });
  fireEvent.keyDown(start, { key: 'Enter' });
  fireEvent.blur(start);
  await flush();
  expect(screen.getByRole('alert').textContent).toContain('Nerušit od 21:00');
  expect(start.value).toBe('22:00');
});

it('switches, dust mode and locate send one call each', async () => {
  const { calls } = mount(robot());
  fireEvent.click(screen.getByTestId('settings-dnd'));
  await flush();
  fireEvent.click(screen.getByTestId('settings-child-lock'));
  await flush();
  fireEvent.click(screen.getByRole('radio', { name: 'Maximum' }));
  await flush();
  fireEvent.click(screen.getByTestId('settings-locate'));
  await flush();
  expect(calls.map((c) => [c.service, c.entityId])).toEqual([
    ['switch.turn_off', 'switch.demo_robot_1_do_not_disturb'],
    ['switch.turn_on', 'switch.demo_robot_1_child_lock'],
    ['select.select_option', 'select.demo_robot_1_dust_collection'],
    ['vacuum.locate', 'vacuum.demo_robot_1'],
  ]);
  // `unknown` is never offered.
  expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
    'Automaticky',
    'Nízký',
    'Vyvážený',
    'Maximum',
  ]);
});

it('unavailable entities show „Nedostupné“ with a disabled control, no made-up value', () => {
  const model = robot(1, (states) => {
    states['switch.demo_robot_1_child_lock']!.state = 'unavailable';
    states['number.demo_robot_1_volume']!.state = 'unknown';
    states['time.demo_robot_1_dnd_end']!.state = 'unavailable';
  });
  mount(model);
  const volume = screen.getByTestId('settings-volume');
  expect(volume.textContent).toContain('Nedostupné');
  expect(volume.querySelector('input')).toBeNull();
  const lock = screen.getByTestId('settings-child-lock') as HTMLButtonElement;
  expect(lock.disabled).toBe(true);
  expect(lock.getAttribute('aria-label')).toBe('Dětský zámek: nedostupné');
  const end = screen.getByTestId('settings-dnd-end') as HTMLInputElement;
  expect(end.disabled).toBe(true);
  expect(end.value).toBe('');
});

it('shows only bound sections (locate always)', () => {
  const model = { ...robot(), settings: null };
  mount(model);
  expect(screen.queryByTestId('settings-volume')).toBeNull();
  expect(screen.queryByTestId('settings-dnd')).toBeNull();
  expect(screen.getByTestId('settings-locate')).toBeTruthy();
});
