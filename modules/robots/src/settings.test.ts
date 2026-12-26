import { describe, expect, it } from 'vitest';
import { ServiceNotAllowedError, type ConnectionLike } from '@homebrain/ha-client';
import {
  planDndTime,
  planDustCollection,
  planLocate,
  planSettingSwitch,
  planVolume,
  runPlan,
  type ServiceCallPlan,
  type SettingsTargets,
} from './commands.js';
import { buildRobot } from './model.js';

const targets: SettingsTargets = {
  volumeEntity: 'number.robot_a_hlasitost',
  dndEntity: 'switch.robot_a_nerusit',
  dndStartEntity: 'time.robot_a_zacatek',
  dndEndEntity: 'time.robot_a_konec',
  childLockEntity: 'switch.robot_a_zamek',
  dustCollectionEntity: 'select.robot_a_vyprazdnovani',
};
const vacuum = 'vacuum.robot_a';

function connection() {
  const sent: Record<string, unknown>[] = [];
  const conn: ConnectionLike = {
    async sendMessagePromise<T>(message: object) {
      sent.push(message as Record<string, unknown>);
      return {} as T;
    },
    async subscribeMessage() {
      return async () => {};
    },
  };
  return { conn, sent };
}
const run = (plan: ServiceCallPlan, settings: Partial<SettingsTargets> = targets) => {
  const { conn, sent } = connection();
  return { sent, done: runPlan(conn, [plan], [vacuum], {}, settings) };
};

describe('settings calls (#272)', () => {
  it('sends each setting to its own entity with HA service data', async () => {
    const plans = [
      planVolume(targets.volumeEntity!, 40),
      planSettingSwitch('dnd', targets.dndEntity!, true),
      planSettingSwitch('childLock', targets.childLockEntity!, false),
      planDndTime('start', targets.dndStartEntity!, '22:15')!,
      planDustCollection(targets.dustCollectionEntity!, 'max')!,
      planLocate(vacuum),
    ];
    const { conn, sent } = connection();
    await runPlan(conn, plans, [vacuum], {}, targets);
    expect(sent.map((m) => [m.domain, m.service, m.service_data])).toEqual([
      ['number', 'set_value', { value: 40 }],
      ['switch', 'turn_on', {}],
      ['switch', 'turn_off', {}],
      ['time', 'set_value', { time: '22:15:00' }],
      ['select', 'select_option', { option: 'max' }],
      ['vacuum', 'locate', {}],
    ]);
    expect(plans.map((p) => p.summary)).toContain('Hlasitost na 40 %');
  });
  it('builds no plan for an incomplete time or an unknown dust option', () => {
    expect(planDndTime('end', targets.dndEndEntity!, '7:3')).toBeNull();
    expect(planDndTime('end', targets.dndEndEntity!, '')).toBeNull();
    expect(planDustCollection(targets.dustCollectionEntity!, 'unknown')).toBeNull();
  });
  it('rejects a foreign entity even with an allowlisted service', async () => {
    const foreign: ServiceCallPlan[] = [
      planVolume('number.garage_door_speed', 40),
      planSettingSwitch('dnd', 'switch.boiler', true),
      planDndTime('start', 'time.alarm_clock', '06:00')!,
      planLocate('vacuum.other_robot'),
    ];
    for (const plan of foreign) {
      const { sent, done } = run(plan);
      await expect(done).rejects.toBeInstanceOf(ServiceNotAllowedError);
      expect(sent).toEqual([]);
    }
    // Without this robot's bindings nothing settings-like passes.
    await expect(run(planVolume(targets.volumeEntity!, 40), {}).done).rejects.toBeInstanceOf(
      ServiceNotAllowedError,
    );
  });
  it('rejects out-of-range or malformed values', async () => {
    const bad: ServiceCallPlan[] = [
      { ...planVolume(targets.volumeEntity!, 40), data: { value: 101 } },
      { ...planVolume(targets.volumeEntity!, 40), data: { value: 4.5 } },
      { ...planVolume(targets.volumeEntity!, 40), data: { value: 40, entity_id: 'x' } },
      { ...planDndTime('start', targets.dndStartEntity!, '22:00')!, data: { time: '25:00:00' } },
      { ...planDustCollection(targets.dustCollectionEntity!, 'max')!, data: { option: 'unknown' } },
      { ...planSettingSwitch('dnd', targets.dndEntity!, true), data: { brightness: 1 } },
    ];
    for (const plan of bad)
      await expect(run(plan).done).rejects.toBeInstanceOf(ServiceNotAllowedError);
  });
});

describe('robot settings model', () => {
  const at = '2026-11-03T10:00:00Z';
  const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}) => ({
    entity_id,
    state: value,
    last_updated: at,
    attributes,
  });
  const states = Object.fromEntries(
    [
      state(vacuum, 'docked'),
      state(targets.volumeEntity!, '75', { min: 0, max: 100 }),
      state(targets.dndEntity!, 'on'),
      state(targets.dndStartEntity!, '22:00:00'),
      state(targets.dndEndEntity!, 'unknown'),
      state(targets.childLockEntity!, 'unavailable'),
      state(targets.dustCollectionEntity!, 'balanced', {
        options: ['unknown', 'smart', 'light', 'balanced', 'max'],
      }),
    ].map((s) => [s.entity_id, s]),
  );
  const get = (id: string | undefined) => (id ? states[id] : undefined);
  const bindings = {
    robot1_vacuum: vacuum,
    robot1_volume: targets.volumeEntity!,
    robot1_do_not_disturb: targets.dndEntity!,
    robot1_dnd_start: targets.dndStartEntity!,
    robot1_dnd_end: targets.dndEndEntity!,
    robot1_child_lock: targets.childLockEntity!,
    robot1_dust_collection: targets.dustCollectionEntity!,
  };
  it('settings null when no settings entities bound', () => {
    expect(buildRobot(1, { robot1_vacuum: vacuum }, get, undefined).settings).toBeNull();
  });
  it('reads values from the entity store; unavailable/unknown stay null', () => {
    const settings = buildRobot(1, bindings, get, undefined).settings;
    expect(settings).toMatchObject({
      volume: 75,
      volumeEntity: targets.volumeEntity,
      dnd: true,
      dndStart: '22:00:00',
      dndEnd: null,
      dndEndEntity: targets.dndEndEntity,
      childLock: null,
      childLockEntity: targets.childLockEntity,
      dustCollection: 'balanced',
      dustCollectionOptions: ['smart', 'light', 'balanced', 'max'],
    });
    expect(settings?.volumeEntity).toMatch(/^number\./);
  });
  it('a stale binding of another vacuum exposes no settings', () => {
    const meta = { slot: 1, vacuum: 'vacuum.robot_b' } as Parameters<typeof buildRobot>[3];
    expect(buildRobot(1, bindings, get, meta).settings).toBeNull();
  });
});
