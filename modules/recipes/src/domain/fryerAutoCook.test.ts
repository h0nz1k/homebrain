import { describe, expect, it, vi } from 'vitest';
import { createMockFryerApi, createWsFryerApi } from '../api.js';
import { fryerAutoCookDemoStates, fryerDemoStates } from '../mock.js';
import { autoCookBlocker, autoCookCapability, autoCookPrograms } from './fryerAutoCook.js';
import { detectFryerEntities } from './fryerLive.js';

const now = new Date('2026-01-01T00:00:00Z');
const select = 'select.demo_fryer_autocook_program';
const send = 'button.demo_fryer_send_autocook_program';

describe('AutoCook capability', () => {
  it('uses the bound fryer siblings and options, including before the first button press', () => {
    const states = fryerAutoCookDemoStates('present', now);
    const entities = detectFryerEntities(Object.keys(states))!;
    expect(autoCookCapability(entities, (id) => states[id])).toEqual({
      select,
      programs: states[select]!.attributes.options,
    });
    const otherStatus = 'sensor.other_demo_fryer_cooking_status';
    const other = detectFryerEntities([...Object.keys(states), otherStatus], {
      recipes_airfryer_status: otherStatus,
    })!;
    expect(autoCookCapability(other, (id) => states[id])).toBeNull();
  });

  it.each([select, send])('requires %s to be present and available', (entity) => {
    const states = fryerAutoCookDemoStates('present', now);
    const entities = detectFryerEntities(Object.keys(states))!;
    states[entity]!.state = 'unavailable';
    expect(autoCookCapability(entities, (id) => states[id])).toBeNull();
    delete states[entity];
    expect(autoCookCapability(entities, (id) => states[id])).toBeNull();
  });

  it('hides the feature without options', () => {
    const states = fryerAutoCookDemoStates('present', now);
    states[select]!.attributes.options = [null, ''];
    const entities = detectFryerEntities(Object.keys(states))!;
    expect(autoCookCapability(entities, (id) => states[id])).toBeNull();
    expect(
      detectFryerEntities(Object.keys(fryerDemoStates('off', now)))?.autoCookSelect,
    ).toBeUndefined();
  });

  it.each([
    ['standby', undefined],
    ['idle', undefined],
    ['mainmenu', undefined],
    ['cooking', 'AIRFRYER_BUSY'],
    ['pause', 'AIRFRYER_BUSY'],
    ['setting', 'AIRFRYER_NOT_IDLE'],
    ['unavailable', 'AIRFRYER_UNAVAILABLE'],
  ])('checks actual status %s', (status, blocker) => {
    const states = fryerAutoCookDemoStates('present', now);
    const entities = detectFryerEntities(Object.keys(states))!;
    states[entities.status!]!.state = status;
    expect(autoCookBlocker(entities, (id) => states[id])).toBe(blocker);
  });

  it('searches accent-insensitively and sorts only available favourites and recent programs', () => {
    const options = ['Žitné toasty', 'Pečené brambory', 'Pečené čipsy', 'Pečené kuře'];
    const history = {
      favourites: ['Pečené kuře', 'Neznámý program'],
      recent: ['Pečené čipsy', 'Pečené kuře'],
    };
    expect(autoCookPrograms(options, history, ' PECENE ')).toEqual([
      'Pečené kuře',
      'Pečené čipsy',
      'Pečené brambory',
    ]);
  });
});

describe('AutoCook transport', () => {
  it('sends one confirmed WS command and refuses a disconnected transport', async () => {
    const connection = {
      connected: true,
      sendMessagePromise: vi.fn().mockResolvedValue({ verified: true }),
    };
    const api = createWsFryerApi(connection);
    await expect(api.startAutoCook(select, 'Pečené brambory', true)).resolves.toEqual({
      verified: true,
    });
    expect(connection.sendMessagePromise).toHaveBeenCalledExactlyOnceWith({
      type: 'homebrain/fryer/autocook/start',
      select_entity_id: select,
      option: 'Pečené brambory',
      confirmed: true,
    });
    connection.connected = false;
    await expect(api.startAutoCook(select, 'Pečené brambory', true)).rejects.toMatchObject({
      code: 'AIRFRYER_UNAVAILABLE',
    });
    expect(connection.sendMessagePromise).toHaveBeenCalledTimes(1);
  });

  it('records select then press in the dev mock, only after confirmation', async () => {
    const log: Parameters<typeof createMockFryerApi>[1] = [];
    const api = createMockFryerApi({ autoCook: 'present' }, log);
    await expect(api.startAutoCook(select, 'Pečené brambory', false)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
    });
    expect(log).toEqual([]);
    await api.startAutoCook(select, 'Pečené brambory', true);
    expect(log).toEqual([
      { kind: 'select.select_option', payload: { entity_id: select, option: 'Pečené brambory' } },
      { kind: 'button.press', payload: { entity_id: send } },
    ]);
  });

  it('does not write while the dev fryer is running', async () => {
    const log: Parameters<typeof createMockFryerApi>[1] = [];
    const api = createMockFryerApi({ autoCook: 'running' }, log);
    await expect(api.startAutoCook(select, 'Pečené brambory', true)).rejects.toMatchObject({
      code: 'AIRFRYER_BUSY',
    });
    expect(log).toEqual([]);
  });
});
