// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createEntityStore,
  type ConnectionLike,
  type HomeBrainSession,
} from '@homebrain/ha-client';
import { createRobotsDemo, type RobotsScenario } from '../demo.js';
import { createSchedulesDemo } from '../schedules.js';
import { demoVectorMap } from '../map/demo.js';
import { toast, Toaster } from '@homebrain/ui';
import RobotsView from './RobotsView.js';

afterEach(cleanup);

it('Údržba: klik na díl otevře návod; bez tlačítka resetu v HA jen „Hotovo“', async () => {
  const { sent } = setup();
  fireEvent.click(await screen.findByTestId('robots-guide-open-side_brush'));
  const sheet = screen.getByTestId('robots-guide');
  expect(sheet.textContent).toContain('obecný postup');
  expect(
    sheet.querySelectorAll('.hb-stepper[data-variant=instructions] li').length,
  ).toBeGreaterThan(2);
  // Generic fallback has no reset entity → only „Hotovo“ closes the sheet.
  expect(screen.queryByTestId('robots-guide-reset')).toBeNull();
  fireEvent.click(screen.getByText('Hotovo'));
  expect(screen.queryByTestId('robots-guide')).toBeNull();
  expect(sent).toEqual([]);
});

it('Údržba: reset tlačítko robota v HA se najde samo (bez soukromého návodu)', async () => {
  setup();
  fireEvent.click(await screen.findByTestId('robots-guide-open-main_brush'));
  fireEvent.click(screen.getByTestId('robots-guide-reset'));
  expect((await screen.findByTestId('robots-confirm')).textContent).toContain(
    'Vynulovat počítadlo: Hlavní kartáč',
  );
});

it('Údržba: díl po termínu má prázdný kroužek (ne plný) a souhrn rozliší čeká / brzy', async () => {
  setup();
  fireEvent.click(await screen.findByTestId('robots-floor-3'));
  const sensors = await screen.findByTestId('robots-part-sensors');
  expect(sensors.getAttribute('data-rb-tone')).toBe('crit');
  const ring = sensors.querySelector('.hb-ring');
  expect(ring?.getAttribute('data-value')).toBe('0.000');
  expect(ring?.querySelector('.hb-ring-arc')).toBeNull();
  expect(sensors.querySelector('.rb-maint-pct')?.textContent).toBe('0');
  // Red: sensors + dirty dock water; amber dock brush is only „brzy“.
  expect(screen.getByTestId('robots-maint-summary').textContent).toBe('2 věci čekají · 1 brzy');
  expect(screen.getByTestId('robots-part-dirty_water').textContent).toContain('Vylít');
});

const SESSION: HomeBrainSession = {
  role: 'custom',
  visibleModules: ['robots'],
  modules: { robots: 'write' },
  robotSlots: null,
  sidebarLock: false,
  isAdmin: false,
  kiosk: false,
  unavailableModules: [],
};

it('jen pro čtení: stav je vidět, ovládací a zápisové prvky jsou skryté nebo zakázané', async () => {
  const { sent } = setup('off', undefined, 'default', { ...SESSION, modules: { robots: 'read' } });
  expect((await screen.findByTestId('robots-readonly')).textContent).toContain('Jen pro čtení');
  expect(screen.getByTestId('robots-state').textContent).toBe('Uklízí místnosti');
  fireEvent.click(await screen.findByTestId('robots-room-2'));
  expect((screen.getByTestId('robots-start') as HTMLButtonElement).disabled).toBe(true);
  for (const id of [
    'robots-preset-add',
    'robots-defaults-edit',
    'robots-presets-manage',
    'robots-schedule-add',
    'robots-schedules-settings',
  ])
    expect(screen.queryByTestId(id)).toBeNull();
  await screen.findByTestId('robots-schedules');
  for (const toggle of screen.queryAllByTestId('robots-schedule-toggle'))
    expect((toggle as HTMLInputElement).disabled).toBe(true);
  expect(sent).toEqual([]);
});

it('zápis s omezením na robota 1: ostatní roboti nejsou vidět, společná pauza také ne', async () => {
  setup('off', undefined, 'default', { ...SESSION, robotSlots: [1] });
  expect(await screen.findByTestId('robots-floor-1')).toBeTruthy();
  expect(screen.queryByTestId('robots-floor-2')).toBeNull();
  expect(screen.queryByTestId('robots-floor-3')).toBeNull();
  expect(screen.queryByTestId('robots-readonly')).toBeNull();
  expect(screen.getByTestId('robots-preset-add')).toBeTruthy();
  expect(await screen.findByTestId('robots-schedule-add')).toBeTruthy();
  expect(screen.queryByTestId('robots-schedules-settings')).toBeNull();
});

it('zápis bez omezení: pauza plánů ano, noční klid a upozornění jen s úrovní „full“', async () => {
  const write = setup('off', undefined, 'default', SESSION);
  fireEvent.click(await screen.findByTestId('robots-schedules-settings'));
  expect(screen.getByTestId('robots-schedules-pause-until')).toBeTruthy();
  expect(screen.queryByTestId('robots-quiet-start')).toBeNull();
  write.unmount();
  setup('off', undefined, 'default', { ...SESSION, modules: { robots: 'full' } });
  fireEvent.click(await screen.findByTestId('robots-schedules-settings'));
  expect(screen.getByTestId('robots-quiet-start')).toBeTruthy();
});

function setup(
  vector: 'demo' | 'broken' | 'off' = 'off',
  hold?: Promise<void>,
  scenario: RobotsScenario = 'default',
  session?: HomeBrainSession,
  /** `homebrain/robots/history` answer (default: no history). */
  history: () => unknown = () => ({ robots: {} }),
  cancel: () => boolean | Promise<boolean> = () => true,
) {
  const demo = createRobotsDemo(Date.now(), scenario);
  const store = createEntityStore();
  store.update(demo.states);
  const sent: Record<string, unknown>[] = [];
  const connection: ConnectionLike = {
    async sendMessagePromise<T>(message: { type: string }) {
      if (message.type === 'frontend/get_user_data') return { value: null } as T;
      if (message.type === 'frontend/set_user_data') return { success: true } as T;
      if (message.type === 'homebrain/robots/get') return demo.ws as T;
      if (message.type === 'homebrain/robots/presets/list') return { robots: {} } as T;
      // Cleaning history (read-only) and the „HomeBrain started it“ mark are not robot calls.
      if (message.type === 'homebrain/robots/history') return history() as T;
      if (message.type.startsWith('homebrain/robots/history')) return { robots: {} } as T;
      if (message.type === 'homebrain/robots/schedules/list')
        return createSchedulesDemo().handlers['homebrain/robots/schedules/list']() as T;
      if (message.type === 'homebrain/robots/map') {
        const slot = (message as { slot?: number }).slot ?? 0;
        if (vector === 'off') return { available: false, reason: 'unsupported_ha' } as T;
        const result = demoVectorMap(slot, 0);
        if (vector === 'broken' && result.available) {
          // Passes validation but makes rendering throw → error boundary → PNG fallback.
          Object.defineProperty(result.map, 'floor', {
            get() {
              throw new Error('boom');
            },
          });
        }
        return result as T;
      }
      if (message.type === 'homebrain/robots/start') {
        sent.push(message as Record<string, unknown>);
        const sequential =
          (message as { settings?: { mode?: string } }).settings?.mode === 'vac_then_mop';
        // Robot 3 of the demo gets „Vysát, potom vytřít“ as two runs (#277).
        const twoPhase = sequential && (message as { slot?: number }).slot === 3;
        return {
          started: true,
          applied: ['start'],
          skipped: [],
          unconfirmed: sequential && !twoPhase ? ['sequence'] : [],
          ...(twoPhase ? { two_phase: true } : {}),
        } as T;
      }
      sent.push(message as Record<string, unknown>);
      if (message.type === 'homebrain/robots/two_phase/cancel')
        return { cancelled: await cancel() } as T;
      if (hold && message.type === 'call_service') await hold;
      return undefined as T;
    },
  };
  const view = render(
    <>
      <RobotsView
        store={store}
        bindings={demo.bindings}
        connection={connection}
        session={session}
      />
      <Toaster />
    </>,
  );
  return { sent, store, demo, unmount: view.unmount };
}

it('switches floors and shows the Czech fix for a robot error', async () => {
  setup();
  expect(await screen.findByTestId('robots-room-2')).toBeTruthy();
  expect(screen.getByTestId('robots-state').textContent).toBe('Uklízí místnosti');
  fireEvent.click(screen.getByTestId('robots-floor-2'));
  expect(screen.getByTestId('robots-problem').textContent).toContain('Zamotaný hlavní kartáč');
});

it('selects rooms in order and sends only after confirmation', async () => {
  const { sent } = setup();
  fireEvent.click(await screen.findByTestId('robots-room-3'));
  fireEvent.click(screen.getByTestId('robots-room-1'));
  expect(screen.getByTestId('robots-room-3').textContent).toMatch(/^1/);
  expect(screen.getByTestId('robots-room-1').textContent).toMatch(/^2/);
  fireEvent.click(screen.getByTestId('robots-start'));
  expect(screen.getByTestId('robots-confirm').textContent).toContain(
    '1. Jídelna → 2. Obývací pokoj',
  );
  expect(sent).toHaveLength(0);
  await act(async () => {
    fireEvent.click(screen.getByTestId('robots-confirm-send'));
  });
  // The backend applies the settings, waits for HA and only then starts (rooms in order).
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    type: 'homebrain/robots/start',
    slot: 1,
    rooms: [3, 1],
    settings: { passes: 1 },
  });
  expect((await screen.findAllByText(/Čekám na skutečný stav/)).length).toBeGreaterThan(0);
  expect(screen.getByTestId('robots-room-3').getAttribute('aria-pressed')).toBe('false');
});

it('Vysát, potom vytřít: jen u robota se schopností, s nápovědou a neutrální poznámkou', async () => {
  const { sent } = setup();
  fireEvent.click(await screen.findByTestId('robots-room-3'));
  const option = screen.getByRole('radio', { name: 'Vysát, potom vytřít' });
  expect(screen.queryByTestId('robots-mode-help')).toBeNull();
  fireEvent.click(option);
  expect(screen.getByTestId('robots-mode-help').textContent).toBe(
    'Nejdřív vysaje všechny vybrané místnosti, pak je vytře.',
  );
  fireEvent.click(screen.getByTestId('robots-start'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('robots-confirm-send'));
  });
  expect(sent[0]).toMatchObject({ settings: { mode: 'vac_then_mop' } });
  expect(
    (await screen.findAllByText(/Robot přepnutí režimu nepotvrzuje\./)).length,
  ).toBeGreaterThan(0);
  // Robot 2 has no such capability: three modes only.
  fireEvent.click(screen.getByTestId('robots-floor-2'));
  expect(screen.queryByRole('radio', { name: 'Vysát, potom vytřít' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'Obojí' })).toBeTruthy();
});

it('Vysát, potom vytřít dvěma úklidy: nápověda, „Potom vytře“, zrušení a důvod (#277)', async () => {
  let twoPhase: unknown = null;
  const { sent } = setup('off', undefined, 'default', undefined, () => ({
    robots: twoPhase
      ? { '3': { last_cleaned: [], runs: [], active: null, two_phase: twoPhase } }
      : {},
  }));
  fireEvent.click(await screen.findByTestId('robots-floor-3'));
  fireEvent.click(await screen.findByTestId('robots-room-17'));
  fireEvent.click(screen.getByRole('radio', { name: 'Vysát, potom vytřít' }));
  expect(screen.getByTestId('robots-mode-help').textContent).toBe(
    'Nejdřív vysaje všechny vybrané místnosti, pak je vytře. Spouští se jako dva úklidy.',
  );
  expect(screen.queryByTestId('robots-two-phase')).toBeNull();
  fireEvent.click(screen.getByTestId('robots-start'));
  twoPhase = { state: 'vacuum' };
  await act(async () => {
    fireEvent.click(screen.getByTestId('robots-confirm-send'));
  });
  expect(sent[0]).toMatchObject({ slot: 3, settings: { mode: 'vac_then_mop' } });
  // Phase 1 runs: „Potom vytře“ with a cancel action (no „nepotvrzuje“: presets.test).
  expect((await screen.findByTestId('robots-two-phase')).textContent).toContain('Potom vytře');
  twoPhase = null;
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Zrušit vytírání' }));
  });
  expect(sent.at(-1)).toEqual({
    type: 'homebrain/robots/two_phase/cancel',
    slot: 3,
    reason: 'user',
  });
  expect(screen.queryByTestId('robots-two-phase')).toBeNull();
});

it.each(['available', 'unavailable'])(
  'nepotvrzené zrušení vytírání nepředstírá úspěch při stavu %s',
  async (availability) => {
    const errorToast = vi.spyOn(toast, 'error');
    const { sent, store, demo } = setup(
      'off',
      undefined,
      'default',
      undefined,
      () => ({
        robots: {
          '3': { last_cleaned: [], runs: [], active: null, two_phase: { state: 'waiting' } },
        },
      }),
      () => false,
    );
    fireEvent.click(await screen.findByTestId('robots-floor-3'));
    const button = await screen.findByTestId<HTMLButtonElement>('robots-two-phase-cancel');
    const id = demo.bindings.robot3_vacuum!;
    if (availability === 'unavailable') {
      act(() =>
        store.update({ ...demo.states, [id]: { ...demo.states[id]!, state: availability } }),
      );
    }
    expect(button.disabled).toBe(false);
    await act(async () => fireEvent.click(button));
    expect(sent.at(-1)).toMatchObject({ type: 'homebrain/robots/two_phase/cancel', slot: 3 });
    expect(errorToast).toHaveBeenCalledWith('Vytírání se nepodařilo zrušit.');
    errorToast.mockRestore();
  },
);

it.each([
  ['nikdy neodpoví', () => new Promise<boolean>(() => {})],
  ['selže', () => Promise.reject(new Error('timeout'))],
])('do doku nečeká na zrušení vytírání, které %s; zrušení odejde první', async (_label, cancel) => {
  const { sent, store, demo } = setup('off', undefined, 'default', undefined, undefined, cancel);
  fireEvent.click(await screen.findByTestId('robots-floor-3'));
  const id = demo.bindings.robot3_vacuum!;
  const status = demo.bindings.robot3_status!;
  act(() =>
    store.update({
      ...demo.states,
      [id]: { ...demo.states[id]!, state: 'cleaning' },
      [status]: { ...demo.states[status]!, state: 'cleaning' },
    }),
  );
  fireEvent.click(await screen.findByTestId('robots-home'));
  await act(async () => fireEvent.click(screen.getByTestId('robots-confirm-send')));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[0]).toEqual({ type: 'homebrain/robots/two_phase/cancel', slot: 3, reason: 'stop' });
  expect(sent[1]).toMatchObject({ type: 'call_service', service: 'return_to_base' });
});

it('Vysát, potom vytřít dvěma úklidy: automatické zrušení ukáže důvod jednou větou', async () => {
  setup('off', undefined, 'default', undefined, () => ({
    robots: {
      '3': {
        last_cleaned: [],
        runs: [],
        active: null,
        two_phase: {
          state: 'cancelled',
          reason: 'started_elsewhere',
          at: new Date().toISOString(),
        },
      },
    },
  }));
  fireEvent.click(await screen.findByTestId('robots-floor-3'));
  expect((await screen.findByTestId('robots-two-phase-cancelled')).textContent).toBe(
    'Vytírání zrušeno – robot mezitím spustil jiný úklid.',
  );
  expect(screen.queryByTestId('robots-two-phase')).toBeNull();
});

it('resumes after a fixed error only through the confirmation sheet', async () => {
  const { sent } = setup();
  await screen.findByTestId('robots-room-2');
  fireEvent.click(screen.getByTestId('robots-floor-2'));
  fireEvent.click(screen.getByTestId('robots-fixed-resume'));
  expect(screen.getByTestId('robots-confirm').textContent).toContain('Zamotaný hlavní kartáč');
  expect(sent).toHaveLength(0);
  await act(async () => {
    fireEvent.click(screen.getByTestId('robots-confirm-send'));
  });
  expect(sent).toEqual([
    {
      type: 'call_service',
      domain: 'vacuum',
      service: 'start',
      service_data: {},
      target: { entity_id: 'vacuum.demo_robot_2' },
    },
  ]);
});

it('čekající příkaz: „Odesílám…“, pak zakázané tlačítko; ostatní akce zůstávají', async () => {
  let release = () => {};
  const hold = new Promise<void>((resolve) => (release = resolve));
  const { sent } = setup('off', hold);
  await screen.findByTestId('robots-room-2');
  fireEvent.click(screen.getByTestId('robots-pause'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('robots-confirm-send'));
  });
  const pause = () => screen.getByTestId('robots-pause') as HTMLButtonElement;
  const home = () => screen.getByTestId('robots-home') as HTMLButtonElement;
  expect(pause().textContent).toBe('Odesílám…');
  expect(pause().getAttribute('aria-busy')).toBe('true');
  expect(pause().disabled).toBe(true);
  expect(home().disabled).toBe(false);
  await act(async () => {
    release();
    await hold;
  });
  expect(sent).toHaveLength(1);
  // No reply yet: no second „Pauza“ (only „Zkusit znovu“ resends), „Zpět do doku“ still works.
  expect(screen.getByTestId('robots-pending').textContent).toContain('Odesláno');
  expect(pause().textContent).toBe('Pauza');
  expect(pause().disabled).toBe(true);
  expect((screen.getByTestId('robots-clean-pause') as HTMLButtonElement).disabled).toBe(true);
  expect(home().disabled).toBe(false);
});

it('shows an empty state without bound robots', () => {
  render(<RobotsView store={createEntityStore()} bindings={{}} />);
  expect(screen.getByTestId('robots-empty').textContent).toContain('Robot 1–3');
});

it('vector map: tapping a room selects it in order, synced with the chips', async () => {
  setup('demo');
  const kitchen = await screen.findByTestId('robots-map-room-2');
  fireEvent.click(screen.getByTestId('robots-map-room-3'));
  fireEvent.click(kitchen);
  expect(screen.getByTestId('robots-room-3').textContent).toMatch(/^1/);
  expect(screen.getByTestId('robots-room-2').textContent).toMatch(/^2/);
  expect(kitchen.getAttribute('data-selected')).toBe('true');
  const label = document.querySelector('[data-rv-label="2"]');
  expect(label?.textContent).toBe('2Kuchyně');
  // Chip click removes it from the map again.
  fireEvent.click(screen.getByTestId('robots-room-2'));
  expect(kitchen.getAttribute('data-selected')).toBeNull();
  expect(screen.getByTestId('robots-map-robot')).toBeTruthy();
  expect(screen.queryByTestId('robots-map')).toBeNull();
});

it('falls back to the map image when vector data is unavailable', async () => {
  setup('off');
  expect(await screen.findByTestId('robots-map')).toBeTruthy();
  expect(screen.queryByTestId('robots-vector-map')).toBeNull();
});

it('falls back to the map image when the vector map fails to render', async () => {
  const error = console.error;
  console.error = () => {};
  try {
    setup('broken');
    expect(await screen.findByTestId('robots-map')).toBeTruthy();
    expect(screen.queryByTestId('robots-vector-map')).toBeNull();
  } finally {
    console.error = error;
  }
});

it.each([
  ['docked', false, null],
  ['default', true, 'Robot není v doku'],
  ['dock-error', true, 'Nejdřív vyřeš chybu doku'],
] as const)('povoluje akce podle stavu doku (%s)', async (scenario, disabled, reason) => {
  setup('off', undefined, scenario);
  const dock = await screen.findByTestId('robots-dock-actions');
  const buttons = dock.querySelectorAll('button');
  expect(buttons).toHaveLength(3);
  const note = reason ? screen.getByText(reason, { exact: true }).closest('p') : null;
  if (reason) expect(dock.previousElementSibling).toBe(note);
  const block = dock.parentElement!;
  expect(block.className).toBe('rb-dock-action-block');
  expect(block.getAttribute('data-blocked')).toBe(String(!!reason));
  expect(note?.querySelector('circle')?.getAttribute('fill') ?? 'none').toBe('none');
  for (const button of buttons) {
    expect(button.disabled).toBe(disabled);
    expect(button.getAttribute('aria-describedby')).toBe(note?.id ?? null);
  }
});

it.each([
  ['emptying', 'dock_dust_emptying', 'Vysypává…', 'Zastavit'],
  ['washing', 'dock_mop_washing', 'Pere mop…', 'Zastavit'],
  ['drying', 'dock_mop_drying', 'Suší mop', 'Vypnout'],
] as const)('nabízí zastavení běžící akce (%s)', async (scenario, key, running, stop) => {
  const { sent } = setup('off', undefined, scenario);
  const button = (await screen.findByTestId(`robots-${key}`)) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  expect(button.textContent).toContain(running);
  expect(button.textContent).toContain(stop);
  fireEvent.click(button);
  await act(async () => fireEvent.click(screen.getByTestId('robots-confirm-send')));
  expect(sent).toEqual([expect.objectContaining({ domain: 'switch', service: 'turn_off' })]);
  expect(screen.getByText('Příkaz odeslán.')).toBeTruthy();
});

it('robota na nabíječce lze ovládat a bez vazby sušení nemá tlačítko', async () => {
  setup();
  fireEvent.click(await screen.findByTestId('robots-floor-3'));
  expect((screen.getByTestId('robots-dock_mop_washing') as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByTestId('robots-dock_mop_drying')).toBeNull();
});

it('dvojí potvrzení odešle jediný příkaz a při čekání zablokuje akci', async () => {
  let release!: () => void;
  const { sent } = setup(
    'off',
    new Promise<void>((resolve) => {
      release = resolve;
    }),
    'docked',
  );
  const action = (await screen.findByTestId('robots-dock_dust_emptying')) as HTMLButtonElement;
  fireEvent.click(action);
  const send = screen.getByTestId('robots-confirm-send') as HTMLButtonElement;
  act(() => {
    fireEvent.click(send);
    fireEvent.click(send);
  });
  expect(send.disabled).toBe(true);
  expect(action.disabled).toBe(true);
  expect(sent).toHaveLength(1);
  await act(async () => release());
  expect(action.disabled).toBe(false);
  expect(screen.getByText('Příkaz odeslán.')).toBeTruthy();
});

it('chybu odeslání zobrazí u akce', async () => {
  let fail!: (reason: Error) => void;
  setup(
    'off',
    new Promise<void>((_, reject) => {
      fail = reject;
    }),
    'docked',
  );
  const action = await screen.findByTestId('robots-dock_mop_drying');
  fireEvent.click(action);
  fireEvent.click(screen.getByTestId('robots-confirm-send'));
  await act(async () => fail(new Error('demo')));
  expect(action.parentElement?.textContent).toContain('Příkaz se nepodařilo odeslat.');
});

it('pokud robot při potvrzování opustí dok, příkaz se neodešle', async () => {
  const { sent, store, demo } = setup('off', undefined, 'docked');
  fireEvent.click(await screen.findByTestId('robots-dock_dust_emptying'));
  const id = demo.bindings.robot1_status!;
  act(() => store.update({ ...demo.states, [id]: { ...demo.states[id]!, state: 'docking' } }));
  fireEvent.click(screen.getByTestId('robots-confirm-send'));
  expect(screen.queryByTestId('robots-confirm')).toBeNull();
  expect(sent).toHaveLength(0);
});

it('Nastavení: jen v doku a pro správce; zápis jde hned jen na entitu robota', async () => {
  const { sent } = setup('off', undefined, 'docked');
  // Robot 1 waits in its dock; the gear opens the sheet without a confirmation step.
  fireEvent.click(await screen.findByTestId('open-settings'));
  expect(screen.getByTestId('robots-settings')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByTestId('settings-locate'));
  });
  expect(sent.filter((m) => m.type === 'call_service')).toEqual([
    {
      type: 'call_service',
      domain: 'vacuum',
      service: 'locate',
      service_data: {},
      target: { entity_id: 'vacuum.demo_robot_1' },
    },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Zavřít nastavení' }));
  expect(screen.queryByTestId('robots-settings')).toBeNull();
  // Cleaning robot (default scenario robot 1): no settings button.
  cleanup();
  setup();
  await screen.findByTestId('robots-room-2');
  expect(screen.queryByTestId('open-settings')).toBeNull();
});

it('Nastavení: uživatel bez správy robotů tlačítko nevidí', async () => {
  setup('off', undefined, 'docked', SESSION);
  await screen.findByTestId('robots-home');
  expect(screen.queryByTestId('open-settings')).toBeNull();
});
