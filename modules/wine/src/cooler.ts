/**
 * Wine cooler control (WIN-028): pure helpers behind the cooler card's light switch, zone
 * target stepper and zone preset.
 *
 * Why: the card may now write to the appliance, so everything that decides *what* is sent
 * lives here, testable without React. The panel never calls an HA service itself – it sends
 * `homebrain/wine/cooler_command` and the backend picks the bound entity and re-validates
 * (allowlist of four services, range, step, preset).
 *
 * Boundaries: range and step always come from the thermostat's own attributes; nothing is
 * hard-coded and nothing is optimistic – the card shows the value HA reports. No retries.
 */
import type { ConnectionLike, EntityStateLike } from '@homebrain/ha-client';

/** How long the card waits for HA to report the changed value before saying so. */
export const CONFIRM_MS = 15_000;
/** How long after a light command the zone targets are watched for an unrequested change. */
export const LIGHT_WATCH_MS = 60_000;

const num1 = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
/** „16 °C“ / „12,5 °C“: Czech decimal comma, non-breaking space before the unit. */
export const celsius = (value: number) => `${num1.format(value)}\u00a0°C`;

const PRESET_CS: Record<string, string> = {
  sparkling: 'Šumivé',
  white: 'Bílé',
  red: 'Červené',
  iot_rose: 'Růžové',
  iot_champagne: 'Šampaňské',
  iot_dessert: 'Dezertní',
  iot_fortified: 'Fortifikované',
  iot_whisky: 'Whisky',
};
/** Czech label of a thermostat preset; anything else is named as unknown, never hidden. */
export const presetLabel = (raw: string) => PRESET_CS[raw] ?? `neznámá předvolba (${raw})`;

/**
 * Usual serving/storage band per preset (°C), only to draw the recommended band on the
 * target scale in the cooler dialog. General guidance, not the appliance's own setting:
 * the target is never derived from it and nothing is sent because of it. Unknown → none.
 */
const PRESET_BAND: Record<string, readonly [number, number]> = {
  sparkling: [6, 8],
  iot_champagne: [6, 9],
  white: [8, 12],
  iot_rose: [8, 12],
  iot_dessert: [10, 14],
  iot_fortified: [12, 16],
  red: [14, 18],
  iot_whisky: [15, 20],
};
export const presetBand = (raw: string | null): readonly [number, number] | null =>
  (raw && PRESET_BAND[raw]) || null;

/** What the card needs from one zone thermostat (`climate.*`), read from its attributes. */
export interface ZoneClimate {
  available: boolean;
  target: number | null;
  current: number | null;
  min: number | null;
  max: number | null;
  step: number | null;
  presets: string[];
  preset: string | null;
  updatedAt: string;
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function readClimate(state: EntityStateLike | undefined): ZoneClimate | null {
  if (!state) return null;
  const a = state.attributes as Record<string, unknown>;
  const presets = Array.isArray(a.preset_modes)
    ? a.preset_modes.filter((p): p is string => typeof p === 'string')
    : [];
  return {
    available: state.state !== 'unavailable' && state.state !== 'unknown',
    target: finite(a.temperature),
    current: finite(a.current_temperature),
    min: finite(a.min_temp),
    max: finite(a.max_temp),
    step: finite(a.target_temp_step),
    presets,
    preset: typeof a.preset_mode === 'string' ? a.preset_mode : null,
    updatedAt: state.last_updated,
  };
}

const EPS = 1e-6;
const tidy = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Next target one step down/up on the thermostat's grid (anchored at `min`), or null when
 * the limit is reached or the thermostat does not state its range and step.
 */
export function stepTarget(
  climate: Pick<ZoneClimate, 'target' | 'min' | 'max' | 'step'>,
  direction: -1 | 1,
): number | null {
  const { target, min, max, step } = climate;
  if (target === null || min === null || max === null || step === null || step <= 0) return null;
  const position = (target - min) / step;
  const index = direction > 0 ? Math.floor(position + EPS) + 1 : Math.ceil(position - EPS) - 1;
  const next = tidy(min + index * step);
  return next < min - EPS || next > max + EPS ? null : next;
}

/** Visible reason for a disabled −/+ („minimum 5 °C“), null while both directions work. */
export function limitReason(
  climate: Pick<ZoneClimate, 'target' | 'min' | 'max' | 'step'>,
): string | null {
  const { target, min, max, step } = climate;
  if (target === null) return 'cíl není znám';
  if (min === null || max === null || step === null || step <= 0)
    return 'chladnička neuvádí rozsah';
  if (stepTarget(climate, -1) === null) return `minimum ${celsius(min)}`;
  if (stepTarget(climate, 1) === null) return `maximum ${celsius(max)}`;
  return null;
}

export type CoolerZone = 1 | 2;
export type CoolerCommand =
  | { action: 'light'; on: boolean }
  | { action: 'set_temperature'; zone: CoolerZone; temperature: number }
  | { action: 'set_preset'; zone: CoolerZone; preset: string };

/** One id per user action. The panel also runs on plain http: no `crypto.randomUUID`. */
export const newRequestId = () =>
  `cooler-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function sendCoolerCommand(
  connection: ConnectionLike,
  command: CoolerCommand,
  requestId: string,
): Promise<unknown> {
  const message: { type: string } & Record<string, unknown> = {
    type: 'homebrain/wine/cooler_command',
    ...command,
    client_request_id: requestId,
  };
  return connection.sendMessagePromise(message);
}

/** Inline Czech text for a failed command (the backend's own message for cooler codes). */
export function coolerErrorText(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && code.startsWith('COOLER_') && typeof message === 'string')
    return message;
  if (code === 'unauthorized') return 'K ovládání chladničky nemáte oprávnění.';
  return 'Příkaz se nepodařilo odeslat.';
}

/** Zone targets remembered when a light command was sent. */
export interface LightWatch {
  since: number;
  targets: Partial<Record<CoolerZone, number>>;
}
export interface ZoneReset {
  zone: CoolerZone;
  from: number;
  to: number;
}

/**
 * Known appliance-integration fault: switching the light used to reset the zone targets.
 * Zones whose target differs from the one remembered at the light command, while the watch
 * window is open. Zones we changed ourselves are removed from `watch.targets` by the caller.
 */
export function detectZoneResets(
  watch: LightWatch | null,
  targets: Partial<Record<CoolerZone, number | null>>,
  now: number,
): ZoneReset[] {
  if (!watch || now - watch.since > LIGHT_WATCH_MS || now < watch.since) return [];
  const resets: ZoneReset[] = [];
  for (const zone of [1, 2] as const) {
    const from = watch.targets[zone];
    const to = targets[zone];
    if (from === undefined || to === null || to === undefined) continue;
    if (Math.abs(to - from) > EPS) resets.push({ zone, from, to });
  }
  return resets;
}

/** One control of the card; a zone's −/+ and its „Vrátit“ button share `temp-<n>`. */
export type ControlKey = 'light' | 'temp-1' | 'temp-2' | 'preset-1' | 'preset-2';
/** The value HA currently reports per control (serialised), used to see a command land. */
export type Observed = Partial<Record<ControlKey, string>>;
export type ZoneTargets = Partial<Record<CoolerZone, number | null>>;
export interface ControlNote {
  kind: 'error' | 'unconfirmed';
  text: string;
}
export interface CoolerControlState {
  /** The control whose command is on its way; every control is disabled meanwhile. */
  pending: ControlKey | null;
  notes: Partial<Record<ControlKey, ControlNote>>;
  /** Targets that moved after a light command without a command of ours. */
  resets: ZoneReset[];
}
export const IDLE_CONTROLS: CoolerControlState = { pending: null, notes: {}, resets: [] };
export const UNCONFIRMED_TEXT = 'Chladnička zatím nepotvrdila změnu';

/**
 * State machine of the cooler card's controls, outside React so it can be tested alone.
 *
 * One command at a time: `run` while another is pending sends nothing. After the backend
 * accepts a command the control stays pending until HA reports a different value
 * (`observe`), at most `CONFIRM_MS`; then it is released with the „nepotvrdila“ note.
 * A failed command leaves an inline error on its control. After a light command both zone
 * targets are watched for `LIGHT_WATCH_MS` (`detectZoneResets`); a found reset stays listed
 * until the target is back or the user keeps the new one. It never sends anything on its own.
 */
export function createCoolerController(connection: ConnectionLike) {
  let state = IDLE_CONTROLS;
  let observed: Observed = {};
  let targets: ZoneTargets = {};
  let waiting: { key: ControlKey; baseline: string | undefined } | null = null;
  let unconfirmed: Partial<Record<ControlKey, string | undefined>> = {};
  let watch: LightWatch | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();
  const commit = (next: CoolerControlState) => {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };
  const stopTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const withoutNote = (key: ControlKey) => {
    const notes = { ...state.notes };
    delete notes[key];
    delete unconfirmed[key];
    return notes;
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    /** Feed the values HA reports now; settles a pending command and the reset watch. */
    observe(nextObserved: Observed, nextTargets: ZoneTargets) {
      observed = nextObserved;
      targets = nextTargets;
      let { pending, notes } = state;
      if (waiting && observed[waiting.key] !== waiting.baseline) {
        stopTimer();
        waiting = null;
        pending = null;
      }
      for (const key of Object.keys(unconfirmed) as ControlKey[])
        if (observed[key] !== unconfirmed[key]) {
          notes = { ...notes };
          delete notes[key];
          delete unconfirmed[key];
        }
      const found = detectZoneResets(watch, targets, Date.now());
      const resets: ZoneReset[] = [];
      for (const zone of [1, 2] as const) {
        const from =
          state.resets.find((r) => r.zone === zone)?.from ??
          found.find((r) => r.zone === zone)?.from;
        const to = targets[zone];
        if (from === undefined || to === null || to === undefined) continue;
        // Back at the remembered target (restored): nothing left to warn about.
        if (Math.abs(to - from) > EPS) resets.push({ zone, from, to });
      }
      commit({ pending, notes, resets });
    },
    /** Send one command for `key`; ignored while any command is pending. */
    async run(key: ControlKey, command: CoolerCommand): Promise<void> {
      if (state.pending !== null) return;
      const baseline = observed[key];
      let resets = state.resets;
      if (command.action === 'light') {
        const remembered: LightWatch['targets'] = {};
        for (const zone of [1, 2] as const) {
          const target = targets[zone];
          if (typeof target === 'number') remembered[zone] = target;
        }
        watch = { since: Date.now(), targets: remembered };
      } else {
        // Our own change of this zone is not a reset; „Vrátit“ keeps its warning until it lands.
        if (watch) delete watch.targets[command.zone];
        resets = resets.filter(
          (r) =>
            r.zone !== command.zone ||
            (command.action === 'set_temperature' && command.temperature === r.from),
        );
      }
      commit({ pending: key, notes: withoutNote(key), resets });
      try {
        await sendCoolerCommand(connection, command, newRequestId());
      } catch (error) {
        commit({
          ...state,
          pending: null,
          notes: { ...state.notes, [key]: { kind: 'error', text: coolerErrorText(error) } },
        });
        return;
      }
      if (observed[key] !== baseline) {
        commit({ ...state, pending: null });
        return;
      }
      waiting = { key, baseline };
      timer = setTimeout(() => {
        timer = null;
        waiting = null;
        unconfirmed[key] = baseline;
        commit({
          ...state,
          pending: null,
          notes: { ...state.notes, [key]: { kind: 'unconfirmed', text: UNCONFIRMED_TEXT } },
        });
      }, CONFIRM_MS);
    },
    /** „Ponechat“: the user keeps the changed target of a zone. */
    keepReset(zone: CoolerZone) {
      if (watch) delete watch.targets[zone];
      commit({ ...state, resets: state.resets.filter((r) => r.zone !== zone) });
    },
    dispose() {
      stopTimer();
      if (waiting) {
        waiting = null;
        commit({ ...state, pending: null });
      }
      unconfirmed = {};
    },
  };
}
export type CoolerController = ReturnType<typeof createCoolerController>;
