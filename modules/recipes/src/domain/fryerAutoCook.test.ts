import { describe, expect, it, vi } from 'vitest';
import { createMockFryerApi, createWsFryerApi } from '../api.js';
import { fryerAutoCookDemoStates, fryerDemoStates } from '../mock.js';
import {
  autoCookBlocker,
  autoCookCapability,
  autoCookPrograms,
  autoCookSections,
  type AutoCookHistory,
} from './fryerAutoCook.js';
import { detectFryerEntities } from './fryerLive.js';
import { blockerText } from './fryerManual.js';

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
    ['mainmenu', undefined],
    ['idle', undefined],
    ['standby', 'AIRFRYER_WAKE_PANEL'],
    ['finish', 'AIRFRYER_WAKE_PANEL'],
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

  it('asks to wake the panel before other blockers and in the asleep demo', () => {
    const states = fryerAutoCookDemoStates('asleep', now);
    const entities = detectFryerEntities(Object.keys(states))!;
    states['binary_sensor.demo_fryer_drawer']!.state = 'on';
    expect(autoCookBlocker(entities, (id) => states[id])).toBe('AIRFRYER_WAKE_PANEL');
    expect(blockerText('AIRFRYER_WAKE_PANEL')).toBe('Probuďte fritézu na panelu (hlavní menu)');
    const present = fryerAutoCookDemoStates('present', now);
    expect(autoCookBlocker(entities, (id) => present[id])).toBeUndefined();
  });

  it('groups favourites, recent and all programs and hides empty sections', () => {
    const options = ['Žitné toasty', 'Pečené brambory', 'Kuřecí kousky'];
    const titles = (history: AutoCookHistory, search = '') =>
      autoCookSections(options, history, search).map(({ title, programs }) => [title, programs]);
    expect(titles({ favourites: [], recent: [] })).toEqual([['Všechny programy', options]]);
    expect(
      titles({
        favourites: ['Kuřecí kousky', 'Odebraný program'],
        recent: ['Kuřecí kousky', 'Pečené brambory'],
      }),
    ).toEqual([
      ['Oblíbené', ['Kuřecí kousky']],
      ['Naposledy', ['Pečené brambory']],
      ['Všechny programy', options],
    ]);
    expect(titles({ favourites: ['Kuřecí kousky'], recent: [] }, 'e')).toEqual([
      ['Výsledky hledání', ['Kuřecí kousky', 'Žitné toasty', 'Pečené brambory']],
    ]);
    expect(titles({ favourites: [], recent: [] }, 'xyz')).toEqual([]);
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

  it('does not write while the dev fryer display is asleep', async () => {
    const log: Parameters<typeof createMockFryerApi>[1] = [];
    const api = createMockFryerApi({ autoCook: 'asleep' }, log);
    await expect(api.startAutoCook(select, 'Pečené brambory', true)).rejects.toMatchObject({
      code: 'AIRFRYER_WAKE_PANEL',
    });
    expect(log).toEqual([]);
  });
});
