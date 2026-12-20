import { expect, it } from 'vitest';
import type { ConnectionLike, HomeBrainSession } from '@homebrain/ha-client';
import { allowedPanels, syncSidebarLock } from './sidebarLock';

const DEDA: HomeBrainSession = {
  role: 'custom',
  visibleModules: ['energy', 'heating', 'robots', 'waste', 'weather'],
  modules: { energy: 'full', heating: 'full', robots: 'full', waste: 'full', weather: 'full' },
  robotSlots: [1],
  sidebarLock: true,
  isAdmin: false,
  kiosk: false,
  unavailableModules: [],
};
const ALLOWED = [
  'homebrain-pocasi',
  'homebrain-energie',
  'homebrain-topeni',
  'homebrain-odpady',
  'homebrain-roboti',
];
const PANELS = Object.fromEntries(
  ['lovelace', 'energy', 'config', 'profile', 'homebrain-dnes', 'homebrain-rodina', ...ALLOWED].map(
    (path) => [path, { url_path: path }],
  ),
);
const HIDDEN = ['energy', 'homebrain-dnes', 'homebrain-rodina', 'lovelace'];

/** `hass.callWS`-style mock: stored user data per key, every message recorded. */
function mockHass(userData: Record<string, unknown> = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const connection: ConnectionLike = {
    async sendMessagePromise<T>(message: { type: string }) {
      const msg = message as Record<string, unknown> & { type: string };
      sent.push(msg);
      if (msg.type === 'get_panels') return PANELS as T;
      if (msg.type === 'frontend/get_user_data')
        return { value: userData[msg.key as string] ?? null } as T;
      if (msg.type === 'frontend/set_user_data') userData[msg.key as string] = msg.value;
      return undefined as T;
    },
  };
  const writes = () => sent.filter((msg) => msg.type === 'frontend/set_user_data');
  return { connection, sent, writes, userData };
}

it('lists the allowed panels in panel order', () => {
  expect(allowedPanels(DEDA)).toEqual(ALLOWED);
});

it('first load writes the sidebar and the default panel of the session user', async () => {
  const hass = mockHass({ core: { showEntityIdPicker: true } });
  expect(await syncSidebarLock(hass.connection, DEDA)).toBe(true);
  expect(hass.writes()).toEqual([
    {
      type: 'frontend/set_user_data',
      key: 'sidebar',
      value: { panelOrder: ALLOWED, hiddenPanels: HIDDEN },
    },
    {
      type: 'frontend/set_user_data',
      key: 'core',
      // The stored value is replaced as a whole: other fields must survive.
      value: { showEntityIdPicker: true, default_panel: 'homebrain-pocasi' },
    },
  ]);
});

it('writes nothing when the stored values already match (no loop)', async () => {
  const hass = mockHass();
  await syncSidebarLock(hass.connection, DEDA);
  const before = hass.writes().length;
  expect(await syncSidebarLock(hass.connection, DEDA)).toBe(false);
  expect(await syncSidebarLock(hass.connection, DEDA)).toBe(false);
  expect(hass.writes()).toHaveLength(before);
});

it('keeps a default panel the user picked among the allowed ones', async () => {
  const hass = mockHass({
    sidebar: { panelOrder: ALLOWED, hiddenPanels: HIDDEN },
    core: { default_panel: 'homebrain-roboti' },
  });
  expect(await syncSidebarLock(hass.connection, DEDA)).toBe(false);
  expect(hass.writes()).toEqual([]);
});

it('rewrites only what differs', async () => {
  const hass = mockHass({
    sidebar: { panelOrder: ALLOWED, hiddenPanels: ['lovelace'] },
    core: { default_panel: 'homebrain-pocasi' },
  });
  expect(await syncSidebarLock(hass.connection, DEDA)).toBe(true);
  expect(hass.writes().map((msg) => msg.key)).toEqual(['sidebar']);
});

it('does nothing without the lock, for an admin, or without any allowed panel', async () => {
  for (const session of [
    { ...DEDA, sidebarLock: false },
    { ...DEDA, isAdmin: true },
    { ...DEDA, modules: {} },
  ]) {
    const hass = mockHass();
    expect(await syncSidebarLock(hass.connection, session)).toBe(false);
    expect(hass.sent).toEqual([]);
  }
});

it('a Home Assistant without user data support does not break the panel', async () => {
  const connection: ConnectionLike = {
    sendMessagePromise: () => Promise.reject(new Error('unknown_command')),
  };
  expect(await syncSidebarLock(connection, DEDA)).toBe(false);
});
