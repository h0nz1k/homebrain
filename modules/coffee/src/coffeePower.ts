import type { EntityStateLike } from '@homebrain/ha-client';
import { COFFEE_MAKER_RUNNING_W, readNumber } from '@homebrain/module-energy';

export type CoffeePowerState = 'off' | 'idle' | 'running' | 'unknown';
const HOLD_MS = 30_000;
const WATT_UNITS = { W: 1, kW: 1000 };

export interface CoffeePower {
  watts: number | null;
  holdUntil: number | null;
}

/** Read the current watts from a change-only sensor. A steady reading has no age limit. */
export function coffeeWatts(entity: EntityStateLike | undefined): number | null {
  const { value } = readNumber(entity, WATT_UNITS, Infinity, 0);
  return value !== null && Number.isFinite(value) ? value : null;
}

/** Advance the hold when a known running reading is replaced by a standby reading. */
export function observeCoffeePower(
  previous: CoffeePower,
  watts: number | null,
  now: number,
): CoffeePower {
  if (watts === null || watts < 1 || watts >= COFFEE_MAKER_RUNNING_W)
    return { watts, holdUntil: null };

  // HA reports changes only. The previous high reading was current until this change.
  const wasRunning = previous.watts !== null && previous.watts >= COFFEE_MAKER_RUNNING_W;
  return { watts, holdUntil: wasRunning ? now + HOLD_MS : previous.holdUntil };
}

/** Translate observed watts and the local hold deadline into a display state. */
export function coffeePowerState({ watts, holdUntil }: CoffeePower, now: number): CoffeePowerState {
  if (watts === null) return 'unknown';
  if (watts < 1) return 'off';
  return watts >= COFFEE_MAKER_RUNNING_W || (holdUntil !== null && now < holdUntil)
    ? 'running'
    : 'idle';
}
