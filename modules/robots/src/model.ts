/** Builds the robot view from slot configuration and bound entity state. */
import type { ConnectionLike, EntityStateLike } from '@homebrain/ha-client';
import {
  consumableInfo,
  sortConsumables,
  type ConsumableInfo,
  type ConsumableKind,
} from './consumables.js';
import { describeError, type ErrorAdvice } from './errors.js';
import { describeStatus, type RobotStatus } from './status.js';
import { activeMap, type RobotMap, type Room } from './rooms.js';
import { normRotation, type MapRotation } from './map/geometry.js';
import {
  DOCK_ACTION_KEYS,
  DUST_LABELS,
  fanChoices,
  modeFromOption,
  mopRouteChoices,
  parseVacThenMop,
  waterChoices,
  type CleanMode,
  type DockAction,
  type DockSwitchBindings,
  type VacThenMopSupport,
  type SettingsTargets,
} from './commands.js';
import { maxPassesForModel } from './passes.js';

export const ROBOT_SLOTS = [1, 2, 3] as const;

/** One robot from `homebrain/robots/get` (display settings + room lists). */
export interface RobotMeta {
  slot: number;
  name: string;
  floor: string;
  image: string;
  /** Clockwise map rotation in degrees (0/90/180/270; older backends omit it). */
  rotation?: number;
  vacuum: string;
  maps: RobotMap[];
  maps_error: string | null;
  maps_updated_at: string | null;
  /** HA device model (e.g. ``roborock.vacuum.a144``). */
  model?: string | null;
  max_passes?: number;
  /** „Vysát, potom vytřít“: `native` (#272), `two_phase` (#277) or none; older backends: boolean. */
  vac_then_mop?: boolean | 'native' | 'two_phase' | null;
}

export interface TankInfo {
  key: 'clean_water' | 'dirty_water' | 'cleaning_fluid' | 'water_shortage';
  label: string;
  ok: boolean;
  text: string;
}

/**
 * Robot settings sheet (#272): values of the robot's own settings entities. A value is null when
 * the entity is unbound OR unavailable/unknown – the sheet then shows „Nedostupné“, never a
 * guessed default. `*Entity` is null only when the binding is missing.
 */
export interface RobotSettings extends SettingsTargets {
  /** Volume 0–100 (null = unavailable). */
  volume: number | null;
  dnd: boolean | null;
  /** „HH:MM:SS“ (null = unavailable). */
  dndStart: string | null;
  dndEnd: string | null;
  childLock: boolean | null;
  /** Current dust collection option key (null = unavailable). */
  dustCollection: string | null;
  /** Offered options that have a Czech label (`DUST_LABELS`, without `unknown`). */
  dustCollectionOptions: string[];
}

export interface RobotModel {
  slot: number;
  name: string;
  floor: string;
  image: string;
  /** Clockwise map rotation (per-robot option). */
  rotation: MapRotation;
  vacuum: string;
  available: boolean;
  status: RobotStatus;
  battery: number | null;
  room: string | null;
  progress: number | null;
  error: ErrorAdvice | null;
  dockError: ErrorAdvice | null;
  dockSwitches: DockSwitchBindings;
  dockSwitchStates: Partial<Record<DockAction, string>>;
  /** HA `last_changed` of `dock_error` (acknowledgement key for refill-type dock faults). */
  dockErrorStamp: string | null;
  consumables: ConsumableInfo[];
  tanks: TankInfo[];
  fan: string | null;
  fanChoices: string[];
  mode: CleanMode | null;
  modeSelect: string | null;
  modeOptions: string[];
  /** Mop water level select (`select.*_mop_intensity`) – null when not bound. */
  water: SelectModel | null;
  /** Mop route select (`select.*_mop_mode`: fast/standard/deep/deep_plus). */
  mopRoute: SelectModel | null;
  rooms: Room[];
  mapName: string | null;
  mapsError: string | null;
  mapImage: string | null;
  /** State of the map image entity (changes whenever HA refreshes the map). */
  mapStamp: string | null;
  /** Max cleaning passes per room for this model. */
  maxPasses: number;
  /** „Vysát, potom vytřít“ support (backend; older backends' `true` → native). */
  vacThenMop: VacThenMopSupport;
  model: string | null;
  /** Newest `last_updated` of the robot's live state entities (data age). */
  updatedAt: string | null;
  /** When HA last refreshed the map image (`image.*` state is its timestamp). */
  mapUpdatedAt: string | null;
  /** Settings sheet data – null when no settings entity is bound. */
  settings: RobotSettings | null;
}

type Get = (entityId: string | undefined) => EntityStateLike | undefined;
const key = (slot: number, suffix: string) => `robot${slot}_${suffix}`;

function num(state: EntityStateLike | undefined): number | null {
  if (!state) return null;
  const value = Number.parseFloat(state.state);
  return Number.isFinite(value) ? value : null;
}
function text(state: EntityStateLike | undefined): string | null {
  if (!state || state.state === 'unavailable' || state.state === 'unknown') return null;
  return state.state;
}

const TANKS: [TankInfo['key'], string, string, string][] = [
  ['clean_water', 'Čistá voda', 'Doplnit', 'V pořádku'],
  ['dirty_water', 'Špinavá voda', 'Vylít', 'V pořádku'],
  ['cleaning_fluid', 'Saponát', 'Došel', 'V pořádku'],
  ['water_shortage', 'Voda v robotu', 'Chybí', 'V pořádku'],
];
const CONSUMABLES: ConsumableKind[] = [
  'main_brush',
  'side_brush',
  'filter',
  'sensors',
  'dock_strainer',
  'dock_brush',
];

/** Picture URL of an `image.*` entity (HA image proxy with the entity's access token). */
export function imageUrl(state: EntityStateLike | undefined): string | null {
  if (!state || state.state === 'unavailable') return null;
  const picture = state.attributes.entity_picture;
  if (typeof picture === 'string' && picture) return picture;
  const token = state.attributes.access_token;
  return typeof token === 'string'
    ? `/api/image_proxy/${state.entity_id}?token=${encodeURIComponent(token)}`
    : null;
}

/** Slots the owner configured: from the WS answer, else from bound vacuums only. */
export function configuredSlots(
  bindings: Record<string, string>,
  metas: RobotMeta[] | null,
): number[] {
  if (metas?.length) return metas.map((meta) => meta.slot);
  return ROBOT_SLOTS.filter((slot) => bindings[key(slot, 'vacuum')]);
}

/** A bound select with ≥ 2 offered choices (else null → the control is hidden). */
function selectModel(
  entity: string | undefined,
  get: Get,
  choices: (options: string[], current: string | null) => string[],
): SelectModel | null {
  const state = entity ? get(entity) : undefined;
  if (!entity || !state || state.state === 'unavailable') return null;
  const options = Array.isArray(state.attributes.options)
    ? state.attributes.options.filter((v): v is string => typeof v === 'string')
    : [];
  const value = text(state);
  const list = choices(options, value);
  return list.length > 1 ? { entity, value, choices: list } : null;
}

function onOff(state: EntityStateLike | undefined): boolean | null {
  const value = text(state);
  return value === 'on' ? true : value === 'off' ? false : null;
}

/**
 * Settings of one robot from its own bindings only; a stale binding of another vacuum
 * (`robotN_vacuum` ≠ the robot) yields null, so the sheet cannot write to a foreign device.
 */
function buildSettings(
  b: (suffix: string) => string | undefined,
  vacuumId: string,
  get: Get,
): RobotSettings | null {
  if (b('vacuum') !== vacuumId) return null;
  const id = (suffix: string) => b(suffix) ?? null;
  const targets: SettingsTargets = {
    volumeEntity: id('volume'),
    dndEntity: id('do_not_disturb'),
    dndStartEntity: id('dnd_start'),
    dndEndEntity: id('dnd_end'),
    childLockEntity: id('child_lock'),
    dustCollectionEntity: id('dust_collection'),
  };
  if (Object.values(targets).every((entity) => entity === null)) return null;
  const volume = num(get(targets.volumeEntity ?? undefined));
  const time = (entity: string | null) => {
    const value = text(get(entity ?? undefined));
    return value && /^\d{2}:\d{2}(:\d{2})?$/.test(value)
      ? value.length === 5
        ? `${value}:00`
        : value
      : null;
  };
  const dust = get(targets.dustCollectionEntity ?? undefined);
  const dustValue = text(dust);
  const dustOptions = Array.isArray(dust?.attributes.options) ? dust.attributes.options : [];
  return {
    ...targets,
    volume: volume !== null && volume >= 0 && volume <= 100 ? Math.round(volume) : null,
    dnd: onOff(get(targets.dndEntity ?? undefined)),
    dndStart: time(targets.dndStartEntity),
    dndEnd: time(targets.dndEndEntity),
    childLock: onOff(get(targets.childLockEntity ?? undefined)),
    dustCollection: dustValue && dustValue in DUST_LABELS ? dustValue : null,
    dustCollectionOptions: Object.keys(DUST_LABELS).filter((key) => dustOptions.includes(key)),
  };
}

/** Return the reason a manual action cannot run against the robot’s current dock state. */
export function dockActionBlockReason(robot: RobotModel, action: DockAction): string | null {
  if (robot.dockError) return 'Nejdřív vyřeš chybu doku';
  const { tone, code } = robot.status;
  const dockBusy =
    tone === 'emptying' || code === 'washing_the_mop' || code === 'washing_the_mop_2';
  if (tone !== 'docked' && tone !== 'charging' && !dockBusy) return 'Robot není v doku';
  const state = robot.dockSwitchStates[action];
  if (state === 'unavailable' || !state) return 'Akce není dostupná';
  if (dockBusy && state !== 'on') return 'Dok právě pracuje';
  return null;
}

/** Assemble a robot from its configured slot and the latest states of its bound entities. */
export function buildRobot(
  slot: number,
  bindings: Record<string, string>,
  get: Get,
  meta: RobotMeta | undefined,
  dailyHours = 1,
): RobotModel {
  const b = (suffix: string) => bindings[key(slot, suffix)];
  const vacuumId = meta?.vacuum ?? b('vacuum') ?? '';
  const vacuum = get(vacuumId);
  const available = !!vacuum && vacuum.state !== 'unavailable';
  const status = available
    ? describeStatus(text(get(b('status'))), vacuum.state)
    : describeStatus(null, null);
  const consumables = sortConsumables(
    CONSUMABLES.flatMap((kind) => {
      const hours = num(get(b(kind)));
      return hours === null ? [] : [consumableInfo(kind, hours, dailyHours)];
    }),
  );
  const tanks = TANKS.flatMap(([suffix, label, bad, good]) => {
    const state = text(get(b(suffix)));
    if (state !== 'on' && state !== 'off') return [];
    return [{ key: suffix, label, ok: state === 'off', text: state === 'off' ? good : bad }];
  });
  const dockSwitches: DockSwitchBindings = {};
  const dockSwitchStates: RobotModel['dockSwitchStates'] = {};
  for (const action of DOCK_ACTION_KEYS) {
    if (b('vacuum') !== vacuumId) break;
    const entityId = b(action);
    if (!entityId) continue;
    dockSwitches[action] = entityId;
    dockSwitchStates[action] = get(entityId)?.state ?? 'unavailable';
  }
  const modeSelectId = b('cleaning_mode') ?? null;
  const modeState = get(modeSelectId ?? undefined);
  const options = modeState?.attributes.options;
  const map = activeMap(meta?.maps ?? [], text(get(b('selected_map'))));
  const fanList = vacuum?.attributes.fan_speed_list;
  const fan = vacuum?.attributes.fan_speed;
  const errorCode = text(get(b('error')));
  const model =
    meta?.model ?? (typeof vacuum?.attributes.model === 'string' ? vacuum.attributes.model : null);
  const maxPasses = meta?.max_passes ?? maxPassesForModel(model);
  return {
    slot,
    name:
      meta?.name ||
      (typeof vacuum?.attributes.friendly_name === 'string'
        ? vacuum.attributes.friendly_name
        : `Robot ${slot}`),
    floor: meta?.floor || '',
    image: meta?.image ?? '',
    rotation: normRotation(meta?.rotation),
    vacuum: vacuumId,
    available,
    status,
    battery:
      num(get(b('battery'))) ??
      (typeof vacuum?.attributes.battery_level === 'number'
        ? vacuum.attributes.battery_level
        : null),
    room: text(get(b('current_room'))),
    progress: status.tone === 'cleaning' ? num(get(b('cleaning_progress'))) : null,
    error: describeError('robot', errorCode),
    dockError: describeError('dock', text(get(b('dock_error')))),
    dockSwitches,
    dockSwitchStates,
    dockErrorStamp: (() => {
      const dockState = get(b('dock_error'));
      const changed = (dockState as { last_changed?: string } | undefined)?.last_changed;
      return changed ?? dockState?.last_updated ?? null;
    })(),
    consumables,
    tanks,
    fan: typeof fan === 'string' ? fan : null,
    fanChoices: Array.isArray(fanList)
      ? fanChoices(
          fanList.filter((v): v is string => typeof v === 'string'),
          typeof fan === 'string' ? fan : null,
        )
      : [],
    mode: modeFromOption(text(modeState)),
    modeSelect: modeState ? modeSelectId : null,
    modeOptions: Array.isArray(options)
      ? options.filter((v): v is string => typeof v === 'string')
      : [],
    water: selectModel(b('mop_intensity'), get, waterChoices),
    mopRoute: selectModel(b('mop_mode'), get, mopRouteChoices),
    rooms: map?.rooms ?? [],
    mapName: map ? map.name || null : null,
    mapsError: meta ? meta.maps_error : null,
    mapImage: imageUrl(get(b('map_image'))),
    mapStamp: text(get(b('map_image'))),
    maxPasses,
    vacThenMop: parseVacThenMop(meta?.vac_then_mop),
    model,
    updatedAt: newest(
      [
        vacuumId,
        b('status'),
        b('current_room'),
        b('cleaning_progress'),
        b('battery'),
        b('error'),
      ].map((id) => get(id)?.last_updated),
    ),
    mapUpdatedAt: (() => {
      const image = get(b('map_image'));
      const stamp = text(image);
      return stamp && Number.isFinite(Date.parse(stamp)) ? stamp : (image?.last_updated ?? null);
    })(),
    settings: buildSettings(b, vacuumId, get),
  };
}

function newest(stamps: (string | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const stamp of stamps) {
    const ms = stamp ? Date.parse(stamp) : NaN;
    if (Number.isFinite(ms) && ms > bestMs) [best, bestMs] = [stamp!, ms];
  }
  return best;
}

export interface SelectModel {
  entity: string;
  value: string | null;
  choices: string[];
}
/** Overall attention for the floor switcher dot. */
export function attention(robot: RobotModel): 'crit' | 'warn' | 'ok' {
  if (robot.error?.severity === 'error' || robot.dockError || robot.status.tone === 'error')
    return 'crit';
  if (
    robot.error ||
    robot.consumables.some((c) => c.tone !== 'ok') ||
    robot.tanks.some((t) => !t.ok)
  )
    return 'warn';
  return 'ok';
}

export async function fetchRobots(
  connection: ConnectionLike,
  refresh = false,
): Promise<RobotMeta[]> {
  const message = { type: 'homebrain/robots/get', refresh };
  const response = await connection.sendMessagePromise<{ robots?: unknown }>(message);
  return Array.isArray(response?.robots) ? (response.robots as RobotMeta[]) : [];
}
