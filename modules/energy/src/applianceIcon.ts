import { applianceKind, type DeviceIconState, type DeviceKind } from '@homebrain/ui';
import type { ApplianceSlot, ApplianceState } from './appliances.js';

/**
 * Appliance slot + state → props of the drawn DeviceIcon (Spotřebiče card, flow chips).
 *
 * Exists so the views never branch on slots: the drawing is picked by `applianceKind`
 * (table in @homebrain/ui) and the animated state by the table below. Pure presentation
 * mapping — it reads no entities and changes no data; slots without a drawing return
 * `kind: null` and the caller keeps its own fallback (line pictogram / generic box).
 */

/** How "running" is shown per slot; slots not listed animate as plain 'running'. */
const ACTIVE_STATE: Partial<Record<ApplianceSlot, DeviceIconState>> = {
  heat_pump: 'heating',
};

export interface ApplianceIcon {
  kind: DeviceKind | null;
  state: DeviceIconState;
}

export function applianceIcon(slot: ApplianceSlot, state: ApplianceState): ApplianceIcon {
  const kind = applianceKind(slot);
  // Unknown data does not represent a fault. Coffee has a dark display when power is unknown or off.
  const restingState =
    kind === 'coffee-maker' && (state === 'off' || state === 'unknown') ? 'off' : 'idle';
  return {
    kind,
    state: state === 'running' ? (ACTIVE_STATE[slot] ?? 'running') : restingState,
  };
}
