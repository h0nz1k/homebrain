/**
 * Plans and validates the robot panel’s direct Home Assistant service calls. Room starts
 * (incl. `vac_then_mop`) go through the backend `robots/start`. A drawn zone uses Roborock's
 * own zone service directly, with the robot's current cleaning settings.
 */
import type { ConnectionLike } from '@homebrain/ha-client';
import { ServiceNotAllowedError } from '@homebrain/ha-client';
import { RESOLVABLE_DOCK_ERROR_CODES } from './errors.js';
import { zoneFromCorners, type ZoneRect } from './map/geometry.js';

/** Home Assistant service for a single Roborock rectangle. */
export const ZONE_CLEAN_SERVICE = 'roborock.set_vacuum_zoned_cleaning';
// HA describes 0 as one pass. V1 forwards repeats unchanged and Q10 sends repeats + 1.
// Confirm this default on real hardware.
const ZONE_CLEAN_REPEATS = 1;

/** Every HA service the Roboti panel may call (AGENTS.md rule 4, label writes-to-ha). */
export const ROBOT_SERVICE_ALLOWLIST = [
  'vacuum.send_command',
  'vacuum.start',
  'vacuum.pause',
  'vacuum.return_to_base',
  'vacuum.set_fan_speed',
  'select.select_option',
  // Roborock „reset consumable“ buttons (Údržba → návod → Hotovo, vynulovat počítadlo).
  'button.press',
  'switch.turn_on',
  'switch.turn_off',
  // Settings sheet (#272): only the robot's own bound settings entities (`SettingsTargets`).
  'number.set_value',
  'time.set_value',
  'vacuum.locate',
  ZONE_CLEAN_SERVICE,
] as const;
export type RobotService = (typeof ROBOT_SERVICE_ALLOWLIST)[number];
/** Vendor „vacuum, then mop“ switch – sent only by the backend start (needs wire codes). */
const SEQUENCE_COMMAND = 'app_set_clean_sequence_type';

export interface ServiceCallPlan {
  service: RobotService;
  entityId: string;
  data?: Record<string, unknown>;
  /** Czech line for the confirmation sheet. */
  summary: string;
}

/**
 * `vac_then_mop` (#272): the whole selection is vacuumed first, then mopped. The select shows
 * `vac_and_mop`; the backend adds the vendor sequence command, so a robot never reads back as
 * `vac_then_mop` (the setting cannot be read from it).
 */
export type CleanMode = 'vacuum' | 'mop' | 'both' | 'vac_then_mop';
export const CLEAN_MODE_LABELS: Record<CleanMode, string> = {
  vacuum: 'Vysát',
  mop: 'Mopovat',
  both: 'Obojí',
  vac_then_mop: 'Vysát, potom vytřít',
};
/** Help line under the selected `vac_then_mop` mode. */
export const VAC_THEN_MOP_HELP = 'Nejdřív vysaje všechny vybrané místnosti, pak je vytře.';
// `both` before `vac_then_mop`: `vac_and_mop` maps back to „Obojí“.
const MODE_OPTION: Record<CleanMode, string> = {
  vacuum: 'vacuum',
  mop: 'mop',
  both: 'vac_and_mop',
  vac_then_mop: 'vac_and_mop',
};
const CLEAN_MODES = Object.keys(MODE_OPTION) as CleanMode[];

/** Map the select's current option back to a mode (unknown/custom → null). */
export function modeFromOption(option: string | null | undefined): CleanMode | null {
  const entry = Object.entries(MODE_OPTION).find(([, value]) => value === option);
  return entry ? (entry[0] as CleanMode) : null;
}
export function modeOptionAvailable(mode: CleanMode, options: string[]): boolean {
  return options.includes(MODE_OPTION[mode]);
}
/**
 * Modes a robot offers: its select has the option, and `vac_then_mop` additionally needs the
 * robot's own capability (`vac_then_mop` from `robots/get`) – never a model list.
 */
export function availableModes(options: string[], vacThenMop: boolean): CleanMode[] {
  return CLEAN_MODES.filter(
    (mode) => modeOptionAvailable(mode, options) && (mode !== 'vac_then_mop' || vacThenMop),
  );
}
/**
 * Vacuum AND mop in one run (together or one after the other): every rule of „Obojí“
 * (no Max+, deep routes → standard, water shown, time estimate) goes through this helper.
 */
export const modeCombined = (mode: CleanMode | null) => mode === 'both' || mode === 'vac_then_mop';

export const FAN_LABELS: Record<string, string> = {
  quiet: 'Tiché',
  balanced: 'Vyvážené',
  turbo: 'Turbo',
  max: 'Max',
  max_plus: 'Max+',
  smart_mode: 'Chytré',
  off: 'Vypnuto',
  custom: 'Vlastní',
};
// Max+ is core too, but the views only offer it in vacuum-only mode (`fansForMode`).
const CORE_FANS = ['quiet', 'balanced', 'turbo', 'max', 'max_plus'];
/** Fan speeds shown as segments in power order: the core ones + the current one (Chytré). */
export function fanChoices(list: string[], current: string | null = null): string[] {
  return Object.keys(FAN_LABELS).filter(
    (speed) => list.includes(speed) && (CORE_FANS.includes(speed) || speed === current),
  );
}

/**
 * Mop water (HA Roborock `select.*_mop_intensity`, key water_box_mode). Option keys are the
 * integration's state keys; models expose different subsets, shown in this power order.
 */
export const WATER_LABELS: Record<string, string> = {
  off: 'Bez vody',
  slight: 'Minimum',
  min: 'Minimum',
  low: 'Nízká',
  mild: 'Nízká',
  medium: 'Střední',
  moderate: 'Středně vysoká',
  standard: 'Střední',
  high: 'Vysoká',
  intense: 'Vysoká',
  max: 'Maximum',
  extreme: 'Maximum',
  custom: 'Vlastní',
  custom_water_flow: 'Vlastní',
  smart_mode: 'Chytré',
};
/** Mop route (HA Roborock `select.*_mop_mode`): speed vs thoroughness. */
export const MOP_ROUTE_LABELS: Record<string, string> = {
  fast: 'Rychle',
  standard: 'Standardně',
  deep: 'Důkladně',
  deep_plus: 'Důkladně+',
  custom: 'Vlastní',
  smart_mode: 'Chytré',
};
const WATER_CORE = [
  'off',
  'slight',
  'min',
  'low',
  'mild',
  'medium',
  'moderate',
  'standard',
  'high',
  'intense',
  'max',
  'extreme',
];
const ROUTE_CORE = ['fast', 'standard', 'deep', 'deep_plus'];
/**
 * Segments for a select: known options in power order (app-only modes like „custom“ only
 * when they are the current value), at most one option per label (mild/low both = „Nízká“).
 */
export function selectChoices(
  options: string[],
  current: string | null,
  labels: Record<string, string>,
  core: string[],
): string[] {
  const seen = new Set<string>();
  return Object.keys(labels).filter((key) => {
    if (!options.includes(key) || !(core.includes(key) || key === current)) return false;
    const label = labels[key]!;
    if (seen.has(label) && key !== current) return false;
    seen.add(label);
    return true;
  });
}
export const waterChoices = (options: string[], current: string | null) =>
  selectChoices(options, current, WATER_LABELS, WATER_CORE);
export const mopRouteChoices = (options: string[], current: string | null) =>
  selectChoices(options, current, MOP_ROUTE_LABELS, ROUTE_CORE);
export const modeMops = (mode: CleanMode | null) => mode === 'mop' || modeCombined(mode);

/** One optional select change („Voda: Vysoká“) – only when the value really changes. */
export interface SelectChange {
  entity: string | null;
  value: string | null;
  current: string | null;
}

export interface CleanPlanInput {
  vacuum: string;
  rooms: { id: number; name: string }[];
  mode: CleanMode | null;
  currentMode: CleanMode | null;
  modeSelect: string | null;
  fan: string | null;
  currentFan: string | null;
  /** Passes per room (`repeat` of app_segment_clean; model max 1–3). */
  repeat?: number;
  water?: SelectChange;
  mopRoute?: SelectChange;
}

/** „Uklidit vybrané“: optional mode + suction change, then rooms in the chosen order. */
export function planCleanRooms(input: CleanPlanInput): ServiceCallPlan[] {
  const plan: ServiceCallPlan[] = [];
  if (input.mode && input.modeSelect && input.mode !== input.currentMode)
    plan.push({
      service: 'select.select_option',
      entityId: input.modeSelect,
      data: { option: MODE_OPTION[input.mode] },
      summary: `Režim: ${CLEAN_MODE_LABELS[input.mode]}`,
    });
  if (input.fan && input.fan !== input.currentFan)
    plan.push({
      service: 'vacuum.set_fan_speed',
      entityId: input.vacuum,
      data: { fan_speed: input.fan },
      summary: `Sání: ${FAN_LABELS[input.fan] ?? input.fan}`,
    });
  // Water + mop route only matter when the run mops.
  const mops = modeMops(input.mode ?? input.currentMode);
  const runMode = input.mode ?? input.currentMode;
  const deepRoute = input.mopRoute?.value === 'deep' || input.mopRoute?.value === 'deep_plus';
  const mopRouteValue = deepRoute && modeCombined(runMode) ? 'standard' : input.mopRoute?.value;
  const mopRoute =
    input.mopRoute && mopRouteValue !== input.mopRoute.value
      ? { ...input.mopRoute, value: mopRouteValue ?? input.mopRoute.value }
      : input.mopRoute;
  for (const [change, title, labels] of [
    [input.water, 'Voda', WATER_LABELS],
    [mopRoute, 'Mopování', MOP_ROUTE_LABELS],
  ] as const)
    if (mops && change?.entity && change.value && change.value !== change.current)
      plan.push({
        service: 'select.select_option',
        entityId: change.entity,
        data: { option: change.value },
        summary: `${title}: ${labels[change.value] ?? change.value}`,
      });
  if (input.rooms.length)
    plan.push({
      service: 'vacuum.send_command',
      entityId: input.vacuum,
      data: {
        command: 'app_segment_clean',
        params: [{ segments: input.rooms.map((room) => room.id), repeat: input.repeat ?? 1 }],
      },
      summary: `Uklidit: ${input.rooms.map((room, index) => `${index + 1}. ${room.name}`).join(' → ')}${(input.repeat ?? 1) > 1 ? ` · ${input.repeat}× každou` : ''}`,
    });
  return plan;
}

export function planSimple(action: 'pause' | 'resume' | 'home', vacuum: string): ServiceCallPlan[] {
  const map = {
    pause: ['vacuum.pause', 'Pozastavit úklid'],
    resume: ['vacuum.start', 'Pokračovat v úklidu'],
    home: ['vacuum.return_to_base', 'Poslat zpět do doku'],
  } as const;
  const [service, summary] = map[action];
  return [{ service, entityId: vacuum, summary }];
}

/**
 * „Hotovo – pokračovat“ under a robot error: the user confirms the fix (brush freed, tank
 * emptied …) and the robot resumes via the allowlisted `vacuum.start`. Nothing is sent
 * before the confirmation sheet; the error itself is cleared by the robot, not by us.
 */
export function planResumeAfterFix(vacuum: string, problem: string): ServiceCallPlan[] {
  return [
    {
      service: 'vacuum.start',
      entityId: vacuum,
      summary: `Závada „${problem}“ je odstraněná – pokračovat v úklidu`,
    },
  ];
}

/** Physically fixed dock tank fault — Roborock `resolve_error` on the vacuum entity. */
export function planResolveDockError(
  vacuum: string,
  errorCode: number,
  title: string,
): ServiceCallPlan[] {
  if (!RESOLVABLE_DOCK_ERROR_CODES.has(errorCode)) return [];
  return [
    {
      service: 'vacuum.send_command',
      entityId: vacuum,
      data: { command: 'resolve_error', params: { error_code: errorCode } },
      summary: `Potvrdit chybu doku: ${title}`,
    },
  ];
}

/**
 * `button.press` is allowlisted ONLY for Roborock consumable-reset buttons of a configured robot:
 * `button.<vacuum object id>_[dock_](reset|resetovat)_<part>` (HA names them after the vacuum
 * device, Czech UI → `resetovat`). Any other button (garage, doorbell, …) is refused.
 */
export function isRobotResetButton(button: string, vacuum: string): boolean {
  const robot = /^vacuum\.([a-z0-9_]+)$/.exec(vacuum)?.[1];
  if (!robot) return false;
  return new RegExp(`^button\\.${robot}_(?:dock_)?(?:reset|resetovat)_[a-z0-9_]+$`).test(button);
}

/**
 * HA Roborock reset buttons per part (object-id suffix after the vacuum's object id). HA names
 * them after the device in the UI language: Czech `resetovat_*`, English `reset_*`.
 */
const RESET_SUFFIXES: Partial<Record<string, string[]>> = {
  main_brush: ['resetovat_hlavni_kartac', 'reset_main_brush', 'reset_main_brush_consumable'],
  side_brush: ['resetovat_bocni_kartac', 'reset_side_brush', 'reset_side_brush_consumable'],
  filter: ['resetovat_vzduchovy_filtr', 'reset_air_filter', 'reset_filter'],
  sensors: ['resetovat_senzor', 'reset_sensor', 'reset_sensor_consumable'],
  dock_strainer: ['dock_resetovat_sitko', 'dock_reset_strainer', 'reset_strainer'],
  dock_brush: ['dock_resetovat_cistici_kartac', 'dock_reset_cleaning_brush', 'reset_dock_brush'],
};

/** The robot's existing reset button for a part (first match in HA), else undefined. */
export function findResetButton(
  part: string,
  vacuum: string,
  hasEntity: (entityId: string) => boolean,
): string | undefined {
  const robot = vacuum.startsWith('vacuum.') ? vacuum.slice('vacuum.'.length) : '';
  if (!robot) return undefined;
  return (RESET_SUFFIXES[part] ?? [])
    .map((suffix) => `button.${robot}_${suffix}`)
    .find((id) => isRobotResetButton(id, vacuum) && hasEntity(id));
}

/** „Hotovo, vynulovat počítadlo“: presses the robot's reset button after confirmation. */
export function planResetCounter(button: string, vacuum: string, part: string): ServiceCallPlan[] {
  if (!isRobotResetButton(button, vacuum)) return [];
  return [{ service: 'button.press', entityId: button, summary: `Vynulovat počítadlo: ${part}` }];
}

/** Binding suffixes for the only switches the Roboti panel can operate. */
export const DOCK_ACTION_KEYS = [
  'dock_dust_emptying',
  'dock_mop_washing',
  'dock_mop_drying',
] as const;
export type DockAction = (typeof DOCK_ACTION_KEYS)[number];
export type DockSwitchBindings = Partial<Record<DockAction, string>>;

/** Czech controls and confirmation sentences for each discovered switch. */
export const DOCK_ACTION_LABELS = {
  dock_dust_emptying: {
    start: 'Vysypat prach',
    running: 'Vysypává…',
    stop: 'Zastavit',
    on: 'Dok vysype prachovou nádobku robota.',
    off: 'Dok zastaví vysypávání prachu.',
  },
  dock_mop_washing: {
    start: 'Umýt mop',
    running: 'Pere mop…',
    stop: 'Zastavit',
    on: 'Dok umyje mop robota.',
    off: 'Dok zastaví mytí mopu.',
  },
  dock_mop_drying: {
    start: 'Sušit mop',
    running: 'Suší mop',
    stop: 'Vypnout',
    on: 'Dok zapne sušení mopu.',
    off: 'Dok vypne sušení mopu.',
  },
} as const;

/** Require an exact discovery binding for this robot, regardless of the switch's localized ID. */
export function isRobotDockSwitch(entityId: string, dockSwitches: DockSwitchBindings): boolean {
  return (
    /^switch\.[a-z0-9_]+$/.test(entityId) &&
    DOCK_ACTION_KEYS.some((key) => dockSwitches[key] === entityId)
  );
}

/** The robot's own Nerušit / Dětský zámek switch (settings sheet). */
function isSettingsSwitch(entityId: string, settings: Partial<SettingsTargets>): boolean {
  return (
    /^switch\.[a-z0-9_]+$/.test(entityId) &&
    (entityId === settings.dndEntity || entityId === settings.childLockEntity)
  );
}

/** Plan a single explicit start or stop on a discovered dock switch. */
export function planDockAction(
  action: DockAction,
  turnOn: boolean,
  dockSwitches: DockSwitchBindings,
): ServiceCallPlan[] {
  const entityId = dockSwitches[action];
  if (!entityId || !isRobotDockSwitch(entityId, dockSwitches)) return [];
  return [
    {
      service: turnOn ? 'switch.turn_on' : 'switch.turn_off',
      entityId,
      summary: DOCK_ACTION_LABELS[action][turnOn ? 'on' : 'off'],
    },
  ];
}

/** Dust collection modes of the dock select (`unknown` is never offered). */
export const DUST_LABELS: Record<string, string> = {
  smart: 'Automaticky',
  light: 'Nízký',
  balanced: 'Vyvážený',
  max: 'Maximum',
};

/**
 * Settings entities bound to ONE robot (#272). `runPlan` accepts settings writes only to these
 * targets; a number/time/switch/select of another device is refused even if the service is
 * allowlisted. Values are read in `buildRobot`; nothing here talks to HA.
 */
export interface SettingsTargets {
  volumeEntity: string | null;
  dndEntity: string | null;
  dndStartEntity: string | null;
  dndEndEntity: string | null;
  childLockEntity: string | null;
  dustCollectionEntity: string | null;
}
export type SettingsSwitch = 'dnd' | 'childLock';
const SETTING_SWITCH_LABELS: Record<SettingsSwitch, [string, string]> = {
  dnd: ['Nerušit zapnuto', 'Nerušit vypnuto'],
  childLock: ['Dětský zámek zapnut', 'Dětský zámek vypnut'],
};
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HH_MM_SS = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

/** „Hlasitost na 40 %“ – `number.set_value` with a whole 0–100 value. */
export function planVolume(entityId: string, value: number): ServiceCallPlan {
  return {
    service: 'number.set_value',
    entityId,
    data: { value },
    summary: `Hlasitost na ${value} %`,
  };
}
/** Turn the robot's Nerušit / Dětský zámek switch on or off. */
export function planSettingSwitch(
  kind: SettingsSwitch,
  entityId: string,
  on: boolean,
): ServiceCallPlan {
  return {
    service: on ? 'switch.turn_on' : 'switch.turn_off',
    entityId,
    summary: SETTING_SWITCH_LABELS[kind][on ? 0 : 1],
  };
}
/** Nerušit start/end from a complete `HH:MM` (HA `time.set_value` takes `time: HH:MM:SS`). */
export function planDndTime(
  edge: 'start' | 'end',
  entityId: string,
  hhmm: string,
): ServiceCallPlan | null {
  if (!HH_MM.test(hhmm)) return null;
  return {
    service: 'time.set_value',
    entityId,
    data: { time: `${hhmm}:00` },
    summary: `Nerušit ${edge === 'start' ? 'od' : 'do'} ${hhmm}`,
  };
}
export function planDustCollection(entityId: string, option: string): ServiceCallPlan | null {
  if (!(option in DUST_LABELS)) return null;
  return {
    service: 'select.select_option',
    entityId,
    data: { option },
    summary: `Vyprazdňování: ${DUST_LABELS[option]}`,
  };
}
/** „Pípnout“: the robot announces itself (HA `vacuum.locate`). */
export function planLocate(vacuum: string): ServiceCallPlan {
  return { service: 'vacuum.locate', entityId: vacuum, summary: 'Lokalizovat robota' };
}

/** Plan a single rectangle; runPlan checks the target binding and the rounded payload. */
export function zoneCleanPlan(vacuum: string, [ax, ay, bx, by]: ZoneRect): ServiceCallPlan {
  const [x1, y1, x2, y2] = zoneFromCorners(
    [Math.round(ax), Math.round(ay)],
    [Math.round(bx), Math.round(by)],
  );
  return {
    service: ZONE_CLEAN_SERVICE,
    entityId: vacuum,
    data: { x1, y1, x2, y2, repeats: ZONE_CLEAN_REPEATS },
    summary: 'Uklidit označené místo',
  };
}

/** Reject unbound/non-vacuum targets and payloads outside the zone service schema. */
function zoneViolation(step: ServiceCallPlan, vacuums: readonly string[]): boolean {
  if (!/^vacuum\.[a-z0-9_]+$/.test(step.entityId) || !vacuums.includes(step.entityId)) return true;
  const data = step.data ?? {};
  const fields = ['x1', 'y1', 'x2', 'y2', 'repeats'] as const;
  if (
    Object.keys(data).length !== fields.length ||
    !fields.every((field) => Object.hasOwn(data, field) && Number.isInteger(data[field]))
  )
    return true;
  const { x1, y1, x2, y2, repeats } = data as Record<(typeof fields)[number], number>;
  return x1 >= x2 || y1 >= y2 || repeats < 0 || repeats > 2;
}

/** True when a settings-type step targets another device or carries an invalid value. */
function settingsViolation(
  step: ServiceCallPlan,
  vacuums: readonly string[],
  settings: Partial<SettingsTargets>,
): boolean {
  const data = step.data ?? {};
  const keys = Object.keys(data);
  switch (step.service) {
    case 'number.set_value': {
      const value = data.value;
      return (
        !settings.volumeEntity ||
        step.entityId !== settings.volumeEntity ||
        keys.length !== 1 ||
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 100
      );
    }
    case 'time.set_value':
      return (
        !step.entityId ||
        (step.entityId !== settings.dndStartEntity && step.entityId !== settings.dndEndEntity) ||
        keys.length !== 1 ||
        typeof data.time !== 'string' ||
        !HH_MM_SS.test(data.time)
      );
    case 'vacuum.locate':
      return !vacuums.includes(step.entityId) || keys.length > 0;
    default:
      return false;
  }
}

/**
 * Sends the plan in order through HA `call_service`; rejects anything off the allowlist.
 * `button.press` additionally needs `vacuums` (the configured robots) and a reset-button target.
 * Switch calls require the current robot’s discovery bindings (or its Nerušit / Dětský zámek
 * binding) and carry no service data. Settings writes (`number`/`time`/`vacuum.locate`, the
 * dust select) need `settings` of the same robot and a value from the allowed range.
 * A Roborock zone requires a bound vacuum and five whole-number fields.
 */
export async function runPlan(
  connection: ConnectionLike,
  plan: ServiceCallPlan[],
  vacuums: readonly string[] = [],
  dockSwitches: DockSwitchBindings = {},
  settings: Partial<SettingsTargets> = {},
): Promise<void> {
  const allowed = new Set<string>(ROBOT_SERVICE_ALLOWLIST);
  for (const step of plan) {
    if (!allowed.has(step.service)) throw new ServiceNotAllowedError(step.service);
    if (step.service === ZONE_CLEAN_SERVICE && zoneViolation(step, vacuums))
      throw new ServiceNotAllowedError(`${step.service} ${step.entityId}`);
    if (
      step.service === 'button.press' &&
      !vacuums.some((vacuum) => isRobotResetButton(step.entityId, vacuum))
    )
      throw new ServiceNotAllowedError(`${step.service} ${step.entityId}`);
    if (
      (step.service === 'switch.turn_on' || step.service === 'switch.turn_off') &&
      ((!isRobotDockSwitch(step.entityId, dockSwitches) &&
        !isSettingsSwitch(step.entityId, settings)) ||
        Object.keys(step.data ?? {}).length)
    )
      throw new ServiceNotAllowedError(`${step.service} ${step.entityId}`);
    if (settingsViolation(step, vacuums, settings))
      throw new ServiceNotAllowedError(`${step.service} ${step.entityId}`);
    if (
      step.service === 'select.select_option' &&
      settings.dustCollectionEntity &&
      step.entityId === settings.dustCollectionEntity &&
      !(String(step.data?.option) in DUST_LABELS)
    )
      throw new ServiceNotAllowedError(`${step.service} ${String(step.data?.option)}`);
    // The clean sequence (#272) needs the robot's wire codes: backend `robots/start` only.
    if (step.service === 'vacuum.send_command' && step.data?.command === SEQUENCE_COMMAND)
      throw new ServiceNotAllowedError(`${step.service} ${SEQUENCE_COMMAND}`);
    if (step.service === 'vacuum.send_command' && step.data?.command === 'resolve_error') {
      const code = (step.data.params as { error_code?: number } | undefined)?.error_code;
      if (code === undefined || !RESOLVABLE_DOCK_ERROR_CODES.has(code))
        throw new ServiceNotAllowedError(`resolve_error ${String(code)}`);
    }
  }
  for (const step of plan) {
    const [domain, service] = step.service.split('.') as [string, string];
    const message = {
      type: 'call_service',
      domain,
      service,
      service_data: step.data ?? {},
      target: { entity_id: step.entityId },
    };
    await connection.sendMessagePromise(message);
  }
}
