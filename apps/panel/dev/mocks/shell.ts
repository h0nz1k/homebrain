import { PANEL_PATHS_BY_MODULE } from '@homebrain/ha-client';
import type { WsHandlers } from './shared.js';

/** Zprávy: recent notification audit; `?messages=empty`. */
export function communicationHandlers(): WsHandlers {
  return {
    'homebrain/communication/recent': {
      messages:
        new URLSearchParams(location.search).get('messages') === 'empty'
          ? []
          : [
              {
                id: 'audit-demo-1',
                notification_id: 'demo-1',
                recipient: 'demo',
                title: 'Připomenutí domácnosti',
                message: 'Zkušební úkol je hotový.',
                priority: 'high',
                at: '2026-11-12T12:00:00Z',
                channel: 'push',
                status: 'acknowledged',
                reason: '',
                ack: true,
              },
              {
                id: 'audit-demo-2',
                notification_id: 'demo-2',
                recipient: 'other',
                title: 'Denní souhrn',
                message: 'Dvě nové informační zprávy.',
                priority: 'info',
                at: '2026-11-12T07:00:00Z',
                channel: 'email',
                status: 'sent',
                reason: 'service_accepted',
                ack: false,
              },
            ],
    },
  };
}

// `?session=adult|child|kiosk|guest|custom|custom-read`: answer `homebrain/session/get` like the
// integration does for a non-admin HA user with that role (guest = unmapped -> „Nemáte přístup“).
// `custom` = „Děda“ (issue #249): five panels with `full`, only robot 1. `custom-read` = the
// same user with Roboti and Počasí read-only. Absent = no session.
const DEV_VISIBLE: Record<string, string[]> = {
  // HA admin owner (e.g. „Otevřít zařízení“ in Hlídání domu opens the HA device page).
  owner: Object.keys(PANEL_PATHS_BY_MODULE),
  adult: [
    'coffee',
    'kitchen',
    'energy',
    'family',
    'heating',
    'network',
    'recipes',
    'shopping',
    'today',
    'waste',
    'weather',
  ],
  child: ['family', 'heating', 'recipes', 'shopping', 'today', 'waste', 'weather'],
  kiosk: ['kitchen', 'energy', 'family', 'recipes', 'shopping', 'today', 'waste', 'weather'],
  guest: ['about'],
};
const DEV_CUSTOM: Record<
  string,
  { modules: Record<string, string>; robot_slots: number[] | null }
> = {
  custom: {
    modules: { energy: 'full', heating: 'full', weather: 'full', waste: 'full', robots: 'full' },
    robot_slots: [1],
  },
  'custom-read': { modules: { weather: 'read', robots: 'read' }, robot_slots: null },
};

export function devSessionHandlers(): WsHandlers {
  const devSession = new URLSearchParams(location.search).get('session') ?? '';
  const custom = DEV_CUSTOM[devSession];
  const visible = custom ? Object.keys(custom.modules) : DEV_VISIBLE[devSession];
  if (!visible) return {};
  const admin = devSession === 'owner';
  return {
    'homebrain/session/get': {
      role: custom ? 'custom' : devSession,
      visible_modules: visible,
      modules:
        custom?.modules ?? Object.fromEntries(visible.map((m) => [m, admin ? 'full' : 'write'])),
      robot_slots: custom?.robot_slots ?? null,
      sidebar_lock: false,
      unavailable_modules: [],
      disabled_modules: [],
      is_admin: admin,
      kiosk: devSession === 'kiosk',
    },
  };
}
