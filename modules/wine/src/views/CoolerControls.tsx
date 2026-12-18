/**
 * Controls of the cooler card (WIN-028): light switch, zone target −/+ with an optional
 * preset, the „Jen čtení“ hint of an unbound zone, and the warning when zone targets moved
 * after a light command.
 *
 * Presentation only – what is sent and when a control is released is decided by
 * `createCoolerController` (`../cooler.ts`). Values shown are the ones HA reports, never
 * the requested ones. Not used on the kiosk / Dnes.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { ConnectionLike } from '@homebrain/ha-client';
import {
  IDLE_CONTROLS,
  celsius,
  createCoolerController,
  limitReason,
  presetLabel,
  stepTarget,
} from '../cooler.js';
import type {
  ControlKey,
  CoolerControlState,
  CoolerController,
  CoolerZone,
  Observed,
  ZoneClimate,
  ZoneReset,
  ZoneTargets,
} from '../cooler.js';

const SENDING = 'Odesílám…';
const noop = () => () => {};
const idle = () => IDLE_CONTROLS;

/** Controller bound to the HA connection; null (read-only card) without a connection. */
export function useCoolerControls(
  connection: ConnectionLike | undefined,
  observed: Observed,
  targets: ZoneTargets,
): { controller: CoolerController | null; state: CoolerControlState } {
  const controller = useMemo(
    () => (connection ? createCoolerController(connection) : null),
    [connection],
  );
  useEffect(() => () => controller?.dispose(), [controller]);
  const state = useSyncExternalStore(
    controller?.subscribe ?? noop,
    controller?.getState ?? idle,
    controller?.getState ?? idle,
  );
  const seen = JSON.stringify([observed, targets]);
  useEffect(() => {
    const [nextObserved, nextTargets] = JSON.parse(seen) as [Observed, ZoneTargets];
    controller?.observe(nextObserved, nextTargets);
  }, [controller, seen]);
  return { controller, state };
}

/**
 * Status line under a control: sending → error / not confirmed → reason for a disabled ±.
 * While sending, the spinner and „Odesílám…“ sit side by side in this one element.
 */
function Note({
  state,
  keys,
  reason,
  testId,
}: {
  state: CoolerControlState;
  keys: ControlKey[];
  reason?: string | null;
  testId: string;
}) {
  const sending = state.pending !== null && keys.includes(state.pending);
  const note = keys.map((key) => state.notes[key]).find(Boolean);
  const text = sending ? SENDING : (note?.text ?? reason ?? '');
  return (
    <span
      className="wine-ctl-note"
      data-kind={sending ? 'sending' : (note?.kind ?? (reason ? 'limit' : 'none'))}
      role={!sending && note?.kind === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      {sending && <span className="wine-zone-spin" aria-hidden="true" />}
      {text}
    </span>
  );
}

/**
 * Light row „Světlo vypnuto [přepínač]“: one `<label>`, so a tap anywhere on the row flips
 * the switch (no boxed button around it). The text is the state HA reports.
 */
export function LightSwitch({
  on,
  available,
  controller,
  state,
}: {
  on: boolean;
  available: boolean;
  controller: CoolerController;
  state: CoolerControlState;
}) {
  return (
    <>
      <label className="wine-light-row">
        <span className="wine-zone-l">Světlo</span>
        <strong>{!available ? 'nedostupné' : on ? 'zapnuto' : 'vypnuto'}</strong>
        <button
          type="button"
          className="wine-switch"
          role="switch"
          aria-checked={on}
          aria-label="Světlo"
          disabled={!available || state.pending !== null}
          onClick={() => void controller.run('light', { action: 'light', on: !on })}
          data-testid="wine-cooler-light-switch"
        >
          <span className="wine-switch-track" aria-hidden="true">
            <span className="wine-switch-thumb" />
          </span>
        </button>
      </label>
      <Note state={state} keys={['light']} testId="wine-cooler-light-note" />
    </>
  );
}

/**
 * Hint under a zone without a thermostat binding (`wine_zone_<n>_climate`): says why the
 * zone has no −/+ instead of the controls silently missing. Shown to every role.
 */
export function ZoneReadOnly({ zone }: { zone: CoolerZone }) {
  return (
    <span
      className="wine-zone-ro"
      title={`Termostat zóny není přiřazen (wine_zone_${zone}_climate)`}
      data-testid={`wine-zone-${zone}-readonly`}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M6 11h12v9H6Zm2 0V8a4 4 0 0 1 8 0v3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Jen čtení
    </span>
  );
}

/**
 * −/+ of the zone target and its preset. `data-state` on the block says what the card is
 * doing: `sending` (this zone's command is on its way, also `aria-busy`), `locked` (another
 * command is running, the zone only waits) or `idle`. Styling only – the lock itself is
 * the controller's single `pending` command.
 */
export function ZoneControls({
  zone,
  label,
  climate,
  controller,
  state,
}: {
  zone: CoolerZone;
  label: string;
  climate: ZoneClimate;
  controller: CoolerController;
  state: CoolerControlState;
}) {
  const busy = state.pending !== null || !climate.available;
  const down = stepTarget(climate, -1);
  const up = stepTarget(climate, 1);
  const tempKey = `temp-${zone}` as const;
  const presetKey = `preset-${zone}` as const;
  const sending = state.pending === tempKey || state.pending === presetKey;
  const blockState = sending ? 'sending' : state.pending !== null ? 'locked' : 'idle';
  const known = climate.preset !== null && climate.presets.includes(climate.preset);
  const set = (temperature: number) =>
    void controller.run(tempKey, { action: 'set_temperature', zone, temperature });
  return (
    <div
      className="wine-zone-ctl"
      data-state={blockState}
      aria-busy={sending || undefined}
      data-testid={`wine-zone-${zone}-controls`}
    >
      <div className="wine-stepper2" role="group" aria-label={`Cílová teplota – ${label}`}>
        <button
          type="button"
          className="wine-step"
          aria-label={down === null ? 'Snížit cíl' : `Snížit cíl na ${celsius(down)}`}
          disabled={busy || down === null}
          onClick={() => down !== null && set(down)}
          data-testid={`wine-zone-${zone}-minus`}
        >
          <span aria-hidden="true">−</span>
        </button>
        <span className="wine-zone-target" data-testid={`wine-zone-${zone}-target`}>
          Cíl {climate.target === null ? '–\u00a0°C' : celsius(climate.target)}
        </span>
        <button
          type="button"
          className="wine-step"
          aria-label={up === null ? 'Zvýšit cíl' : `Zvýšit cíl na ${celsius(up)}`}
          disabled={busy || up === null}
          onClick={() => up !== null && set(up)}
          data-testid={`wine-zone-${zone}-plus`}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      <Note
        state={state}
        keys={[tempKey, presetKey]}
        reason={climate.available ? limitReason(climate) : 'chladnička není dostupná'}
        testId={`wine-zone-${zone}-note`}
      />
      {climate.presets.length > 0 && (
        <label className="wine-preset">
          <span>Předvolba</span>
          <select
            value={known ? (climate.preset ?? '') : ''}
            disabled={busy}
            onChange={(event) => {
              const preset = event.target.value;
              if (preset && preset !== climate.preset && climate.presets.includes(preset))
                void controller.run(presetKey, { action: 'set_preset', zone, preset });
            }}
            data-testid={`wine-zone-${zone}-preset`}
          >
            {!known && (
              <option value="" disabled>
                {climate.preset ? presetLabel(climate.preset) : 'nezvolena'}
              </option>
            )}
            {climate.presets.map((preset) => (
              <option key={preset} value={preset}>
                {presetLabel(preset)}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * One warning for all zones whose target moved after a light command: a single alert with
 * one heading, then a row per zone „Zóna N: X → Y °C“ with „Vrátit X °C“ (primary) and
 * „Ponechat Y °C“ (quiet). No „Vrátit vše“ – the controller runs one command at a time.
 */
export function ResetWarnings({
  resets,
  restorable,
  controller,
  state,
}: {
  resets: ZoneReset[];
  restorable: (zone: CoolerZone) => boolean;
  controller: CoolerController;
  state: CoolerControlState;
}) {
  if (!resets.length) return null;
  return (
    <div className="wine-resets" role="alert" data-testid="wine-cooler-resets">
      <h3 className="wine-resets-title" data-testid="wine-cooler-resets-title">
        {resets.length > 1
          ? 'Po přepnutí světla se změnily cílové teploty zón'
          : 'Po přepnutí světla se změnila cílová teplota'}
      </h3>
      <ul>
        {resets.map((reset) => {
          const key = `temp-${reset.zone}` as const;
          const note = state.notes[key];
          return (
            <li key={reset.zone} data-testid={`wine-cooler-reset-${reset.zone}`}>
              <span className="wine-resets-text">
                Zóna {reset.zone}: {celsius(reset.from).replace('\u00a0°C', '')} →{' '}
                {celsius(reset.to)}
              </span>
              <span className="wine-resets-actions">
                {restorable(reset.zone) && (
                  <button
                    type="button"
                    className="wine-ctl-btn wine-ctl-btn--primary"
                    disabled={state.pending !== null}
                    onClick={() =>
                      void controller.run(key, {
                        action: 'set_temperature',
                        zone: reset.zone,
                        temperature: reset.from,
                      })
                    }
                    data-testid={`wine-cooler-restore-${reset.zone}`}
                  >
                    {state.pending === key ? SENDING : `Vrátit ${celsius(reset.from)}`}
                  </button>
                )}
                <button
                  type="button"
                  className="wine-ctl-btn wine-ctl-btn--quiet"
                  disabled={state.pending !== null}
                  onClick={() => controller.keepReset(reset.zone)}
                  data-testid={`wine-cooler-keep-${reset.zone}`}
                >
                  Ponechat {celsius(reset.to)}
                </button>
              </span>
              {note && state.pending !== key && (
                <span className="wine-ctl-note" data-kind={note.kind}>
                  {note.text}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
