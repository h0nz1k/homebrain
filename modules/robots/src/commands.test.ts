import { describe, expect, it } from 'vitest';
import {
  CLEAN_MODE_LABELS,
  availableModes,
  modeCombined,
  modeFromOption,
  modeHelp,
  modeMops,
  parseVacThenMop,
  DOCK_ACTION_KEYS,
  findResetButton,
  mopRouteChoices,
  planCleanRooms,
  planDockAction,
  planResolveDockError,
  runPlan,
  WATER_LABELS,
  waterChoices,
} from './commands.js';
import { ServiceNotAllowedError, type ConnectionLike } from '@homebrain/ha-client';
import { statusWithBattery } from './views/RobotsView.js';

const base = {
  vacuum: 'vacuum.demo_robot_1',
  rooms: [{ id: 3, name: 'Jídelna' }],
  mode: 'both' as const,
  currentMode: 'both' as const,
  modeSelect: 'select.demo_robot_1_cleaning_mode',
  fan: 'balanced',
  currentFan: 'balanced',
};

describe('clean plan: water, mop route, passes', () => {
  it('labels the combined mode with the Czech „Obojí“', () => {
    expect(CLEAN_MODE_LABELS.both).toBe('Obojí');
    expect(CLEAN_MODE_LABELS.vac_then_mop).toBe('Vysát, potom vytřít');
  });
  it('offers „Vysát, potom vytřít“ only with capability and the vac_and_mop option', () => {
    const options = ['vacuum', 'vac_and_mop', 'mop'];
    expect(availableModes(options, 'native')).toEqual(['vacuum', 'mop', 'both', 'vac_then_mop']);
    expect(availableModes(options, null)).toEqual(['vacuum', 'mop', 'both']);
    expect(availableModes(['vacuum', 'mop'], 'native')).toEqual(['vacuum', 'mop']);
    // The select reads back as „Obojí“ (the sequence setting is not readable).
    expect(modeFromOption('vac_and_mop')).toBe('both');
  });
  it('two-phase robots (#277): vacuum + mop options, help line, old boolean tolerated', () => {
    expect(availableModes(['vacuum', 'mop', 'custom'], 'two_phase')).toEqual([
      'vacuum',
      'mop',
      'vac_then_mop',
    ]);
    expect(availableModes(['vacuum', 'vac_and_mop'], 'two_phase')).toEqual(['vacuum', 'both']);
    expect(parseVacThenMop(true)).toBe('native');
    expect(parseVacThenMop('native')).toBe('native');
    expect(parseVacThenMop('two_phase')).toBe('two_phase');
    expect(parseVacThenMop(false)).toBeNull();
    expect(parseVacThenMop(undefined)).toBeNull();
    expect(modeHelp('two_phase')).toBe(
      'Nejdřív vysaje všechny vybrané místnosti, pak je vytře. Spouští se jako dva úklidy.',
    );
    expect(modeHelp('native')).toBe('Nejdřív vysaje všechny vybrané místnosti, pak je vytře.');
    // Mop rules for phase 2: the deep route stays; phase 1 is described as vacuum.
    expect(modeCombined('vac_then_mop', 'two_phase')).toBe(false);
    expect(modeMops('vac_then_mop')).toBe(true);
    const plan = planCleanRooms({
      ...base,
      mode: 'vac_then_mop',
      vacThenMop: 'two_phase',
      mopRoute: { entity: 'select.r_route', value: 'deep', current: 'fast' },
    });
    expect(plan.find((step) => step.summary.startsWith('Mopování'))?.data).toEqual({
      option: 'deep',
    });
  });
  it('sequential mode: deep route falls back to standard like „Obojí“', () => {
    const plan = planCleanRooms({
      ...base,
      mode: 'vac_then_mop',
      mopRoute: { entity: 'select.r_route', value: 'deep', current: 'fast' },
    });
    expect(plan.find((step) => step.summary.startsWith('Mopování'))?.data).toEqual({
      option: 'standard',
    });
  });

  it('sets water + mop route only when they change and the run mops', () => {
    const plan = planCleanRooms({
      ...base,
      repeat: 2,
      water: { entity: 'select.demo_robot_1_mop_intensity', value: 'intense', current: 'moderate' },
      mopRoute: { entity: 'select.demo_robot_1_mop_mode', value: 'standard', current: 'standard' },
    });
    expect(plan.map((p) => p.service)).toEqual(['select.select_option', 'vacuum.send_command']);
    expect(plan[0]!.data).toEqual({ option: 'intense' });
    expect(plan[0]!.summary).toBe('Voda: Vysoká');
    expect(plan[1]!.data).toEqual({
      command: 'app_segment_clean',
      params: [{ segments: [3], repeat: 2 }],
    });
    expect(plan[1]!.summary).toContain('2× každou');
    const vacuumOnly = planCleanRooms({
      ...base,
      mode: 'vacuum',
      water: { entity: 'select.demo_robot_1_mop_intensity', value: 'intense', current: 'moderate' },
    });
    expect(vacuumOnly.some((p) => p.entityId.endsWith('_mop_intensity'))).toBe(false);
  });

  it('offers known options in power order, one per label, custom only when current', () => {
    expect(waterChoices(['off', 'mild', 'moderate', 'intense', 'custom'], 'moderate')).toEqual([
      'off',
      'mild',
      'moderate',
      'intense',
    ]);
    expect(waterChoices(['low', 'mild', 'high', 'custom'], 'custom')).toEqual([
      'low',
      'high',
      'custom',
    ]);
    expect(mopRouteChoices(['standard', 'deep', 'deep_plus', 'custom'], 'standard')).toEqual([
      'standard',
      'deep',
      'deep_plus',
    ]);
  });

  it('Kraken water options: unique Czech labels in the segmented control', () => {
    const kraken = ['off', 'slight', 'low', 'medium', 'moderate', 'high', 'extreme'];
    const keys = waterChoices(kraken, 'moderate');
    const labels = keys.map((key) => WATER_LABELS[key]!);
    expect(labels.length).toBe(new Set(labels).size);
    expect(WATER_LABELS.moderate).toBe('Středně vysoká');
    expect(WATER_LABELS.medium).toBe('Střední');
  });
});

describe('dock resolve_error', () => {
  it('builds vacuum.send_command with error_code', () => {
    expect(planResolveDockError('vacuum.demo_robot_1', 38, 'Došla čistá voda')).toEqual([
      {
        service: 'vacuum.send_command',
        entityId: 'vacuum.demo_robot_1',
        data: { command: 'resolve_error', params: { error_code: 38 } },
        summary: 'Potvrdit chybu doku: Došla čistá voda',
      },
    ]);
    expect(planResolveDockError('vacuum.demo_robot_1', 34, 'Kanálek')).toEqual([]);
  });
  it('runPlan never sends the clean sequence (backend start only)', async () => {
    const sent: unknown[] = [];
    const connection = {
      async sendMessagePromise<T>(message: unknown) {
        sent.push(message);
        return undefined as T;
      },
    } satisfies ConnectionLike;
    await expect(
      runPlan(
        connection,
        [
          {
            service: 'vacuum.send_command',
            entityId: 'vacuum.demo_robot_1',
            data: { command: 'app_set_clean_sequence_type', params: { type: 1 } },
            summary: 'x',
          },
        ],
        ['vacuum.demo_robot_1'],
      ),
    ).rejects.toBeInstanceOf(ServiceNotAllowedError);
    expect(sent).toEqual([]);
  });
  it('runPlan refuses unknown resolve_error codes', async () => {
    const connection = {
      async sendMessagePromise<T>() {
        return undefined as T;
      },
    } satisfies ConnectionLike;
    await expect(
      runPlan(
        connection,
        [
          {
            service: 'vacuum.send_command',
            entityId: 'vacuum.demo_robot_1',
            data: { command: 'resolve_error', params: { error_code: 34 } },
            summary: 'x',
          },
        ],
        ['vacuum.demo_robot_1'],
      ),
    ).rejects.toBeInstanceOf(ServiceNotAllowedError);
  });
});

describe('header status', () => {
  it('keeps the battery next to „Nabito“', () => {
    expect(statusWithBattery('Nabito, čeká v doku', 100)).toBe('Nabito 100\u00a0% · čeká v doku');
    expect(statusWithBattery('V doku', 64)).toBe('V doku · 64\u00a0%');
    expect(statusWithBattery('V doku', null)).toBe('V doku');
  });
});

describe('findResetButton', () => {
  const ha = new Set([
    'button.demo_robot_2_resetovat_hlavni_kartac',
    'button.demo_robot_2_dock_resetovat_cistici_kartac',
    'button.demo_robot_2_dock_resetovat_sitko',
    'button.garage_resetovat_hlavni_kartac',
  ]);
  const has = (id: string) => ha.has(id);
  it("finds the robot's own Czech/English reset button per part", () => {
    expect(findResetButton('main_brush', 'vacuum.demo_robot_2', has)).toBe(
      'button.demo_robot_2_resetovat_hlavni_kartac',
    );
    expect(findResetButton('dock_brush', 'vacuum.demo_robot_2', has)).toBe(
      'button.demo_robot_2_dock_resetovat_cistici_kartac',
    );
    expect(findResetButton('dock_strainer', 'vacuum.demo_robot_2', has)).toBe(
      'button.demo_robot_2_dock_resetovat_sitko',
    );
  });
  it('nothing for missing buttons, guide-only parts or another device', () => {
    expect(findResetButton('side_brush', 'vacuum.demo_robot_2', has)).toBeUndefined();
    expect(findResetButton('mop', 'vacuum.demo_robot_2', has)).toBeUndefined();
    expect(findResetButton('main_brush', 'vacuum.demo_robot_3', has)).toBeUndefined();
    expect(findResetButton('main_brush', '', has)).toBeUndefined();
  });
});

describe('discovered dock switches', () => {
  const switches = {
    dock_dust_emptying: 'switch.demo_robot_1_vysypavani',
    dock_mop_washing: 'switch.demo_robot_1_myti',
    dock_mop_drying: 'switch.demo_robot_1_suseni',
  };

  it.each(DOCK_ACTION_KEYS)('plans explicit on and off for %s', async (action) => {
    const sent: unknown[] = [];
    const connection: ConnectionLike = {
      async sendMessagePromise<T>(message: unknown) {
        sent.push(message);
        return undefined as T;
      },
    };
    for (const [on, service] of [
      [true, 'turn_on'],
      [false, 'turn_off'],
    ] as const) {
      const plan = planDockAction(action, on, switches);
      expect(plan).toEqual([
        {
          service: `switch.${service}`,
          entityId: switches[action],
          summary: expect.stringMatching(/\.$/),
        },
      ]);
      await runPlan(connection, plan, [], switches);
      expect(sent.at(-1)).toEqual({
        type: 'call_service',
        domain: 'switch',
        service,
        target: { entity_id: switches[action] },
        service_data: {},
      });
    }
  });

  it('refuses another switch, another robot, and extra service data', async () => {
    const connection: ConnectionLike = {
      async sendMessagePromise() {
        throw new Error('call must be rejected before sending');
      },
    };
    const [step] = planDockAction('dock_mop_drying', true, switches);
    for (const entityId of ['switch.demo_robot_1_child_lock', 'switch.demo_robot_2_suseni']) {
      await expect(
        runPlan(connection, [{ ...step!, entityId }], [], switches),
      ).rejects.toBeInstanceOf(ServiceNotAllowedError);
    }
    await expect(
      runPlan(
        connection,
        [
          {
            ...step!,
            data: { entity_id: 'switch.demo_robot_1_child_lock' },
          },
        ],
        [],
        switches,
      ),
    ).rejects.toBeInstanceOf(ServiceNotAllowedError);
    expect(planDockAction('dock_mop_drying', true, {})).toEqual([]);
  });
});
