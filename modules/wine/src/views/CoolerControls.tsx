/**
 * Controls of the cooler (WIN-028): light toggle (card quick button and dialog tile), zone
 * target −/+ with its scale, the preset tiles, the „Jen čtení“ hint of an unbound zone, and
 * the warning when zone targets moved after a light command.
 *
 * Presentation only – what is sent and when a control is released is decided by
 * `createCoolerController` (`../cooler.ts`). Values shown are the ones HA reports, never
 * the requested ones. Not used on the kiosk / Dnes.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import type { ConnectionLike } from '@homebrain/ha-client';
import { Icon as UiIcon } from '@homebrain/ui';
import type { IconName as UiIconName } from '@homebrain/ui';
import {
  IDLE_CONTROLS,
  celsius,
  createCoolerController,
  limitReason,
  presetBand,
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

/** Glass icon and wine tint of a preset (shape = kind of wine; the label is always shown). */
const PRESET_LOOK: Record<string, { icon: UiIconName; tint: string }> = {
  red: { icon: 'glassWine', tint: 'red' },
  white: { icon: 'glassWine', tint: 'white' },
  iot_rose: { icon: 'glassWine', tint: 'rose' },
  sparkling: { icon: 'glassFlute', tint: 'white' },
  iot_champagne: { icon: 'glassFlute', tint: 'gold' },
  iot_dessert: { icon: 'glassDessert', tint: 'gold' },
  iot_fortified: { icon: 'glassDessert', tint: 'red' },
  iot_whisky: { icon: 'glassTumbler', tint: 'orange' },
};

/** Preset chip „[sklenka] Červené“ shown on the zone tile; unknown presets keep their code. */
export function PresetChip({ preset }: { preset: string }) {
  const look = PRESET_LOOK[preset];
  return (
    <span className="wine-preset-chip" data-tint={look?.tint ?? 'none'}>
      <UiIcon name={look?.icon ?? 'glassWine'} size={16} />
      {presetLabel(preset)}
    </span>
  );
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

/** „zapnuto“ / „vypnuto“ / „nedostupné“ – the light state as HA reports it. */
export const lightText = (on: boolean, available: boolean) =>
  !available ? 'nedostupné' : on ? 'zapnuto' : 'vypnuto';

/**
 * Light toggle. `quick` = 48 px bulb button in the card header (the most common action);
 * `tile` = large tile in the dialog with icon, name and state. Both are `aria-pressed`
 * buttons named „Světlo“; pressed/not is also said by the bulb shape and the state text.
 */
export function LightToggle({
  on,
  available,
  controller,
  state,
  variant,
  testId,
  noteTestId,
}: {
  on: boolean;
  available: boolean;
  controller: CoolerController;
  state: CoolerControlState;
  variant: 'quick' | 'tile';
  testId: string;
  noteTestId: string;
}) {
  const text = lightText(on, available);
  const button = (
    <button
      type="button"
      className={variant === 'quick' ? 'wine-light-quick' : 'wine-light-tile'}
      aria-pressed={on}
      aria-label={variant === 'quick' ? 'Světlo' : undefined}
      title={variant === 'quick' ? `Světlo ${text}` : undefined}
      disabled={!available || state.pending !== null}
      onClick={() => void controller.run('light', { action: 'light', on: !on })}
      data-testid={testId}
    >
      <UiIcon name={on ? 'bulbOn' : 'bulb'} size={variant === 'quick' ? 24 : 28} />
      {variant === 'tile' && (
        <span className="wine-light-tile-t">
          <span>Světlo</span>
          <strong>{text}</strong>
        </span>
      )}
      {variant === 'tile' && (
        <span className="wine-light-tile-pill">{on ? 'Vypnout' : 'Zapnout'}</span>
      )}
    </button>
  );
  return (
    <div className="wine-light" data-variant={variant}>
      {button}
      <Note state={state} keys={['light']} testId={noteTestId} />
    </div>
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
      <UiIcon name="lock" size={14} />
      Jen čtení
    </span>
  );
}

/** Horizontal min–max scale: recommended band of the preset, target and current marks. */
function TargetScale({ climate }: { climate: ZoneClimate }) {
  const min = climate.min ?? 5;
  const max = climate.max ?? 20;
  const span = max - min || 1;
  const pos = (value: number) => `${((Math.min(max, Math.max(min, value)) - min) / span) * 100}%`;
  const band = presetBand(climate.preset);
  const ticks: number[] = [];
  for (let t = Math.ceil(min / 5) * 5; t <= max; t += 5) ticks.push(t);
  return (
    <div className="wine-scale" aria-hidden="true" data-testid="wine-scale">
      <div className="wine-scale-track">
        {band && (
          <span
            className="wine-scale-band"
            style={{ left: pos(band[0]), width: `calc(${pos(band[1])} - ${pos(band[0])})` }}
          />
        )}
        {climate.current !== null && (
          <span className="wine-scale-now" style={{ left: pos(climate.current) }} />
        )}
        {climate.target !== null && (
          <span className="wine-scale-target" style={{ left: pos(climate.target) }} />
        )}
      </div>
      <div className="wine-scale-ticks">
        {ticks.map((t) => (
          <span key={t} style={{ left: pos(t) } as CSSProperties}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Target temperature of one zone in the dialog: big value with round −/+ (56 px), the
 * current temperature under it and a 5–20 °C scale. The value is a `spinbutton` (arrows
 * step it, one command per press). `data-state` on the block says what the card is doing:
 * `sending` (this zone's command is on its way, also `aria-busy`), `locked` (another
 * command is running, the zone only waits) or `idle`. Styling only – the lock itself is
 * the controller's single `pending` command.
 */
export function TargetControl({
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
  const set = (temperature: number) =>
    void controller.run(tempKey, { action: 'set_temperature', zone, temperature });
  const onKey = (event: KeyboardEvent) => {
    const next =
      event.key === 'ArrowUp' || event.key === 'ArrowRight'
        ? up
        : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
          ? down
          : undefined;
    if (next === undefined) return;
    event.preventDefault();
    if (!busy && next !== null) set(next);
  };
  const value = climate.target === null ? '– °C' : celsius(climate.target);
  return (
    <div
      className="wine-tgt"
      data-state={blockState}
      aria-busy={sending || undefined}
      data-testid={`wine-zone-${zone}-controls`}
    >
      <div className="wine-tgt-row">
        <button
          type="button"
          className="wine-round"
          aria-label={down === null ? 'Snížit cíl' : `Snížit cíl na ${celsius(down)}`}
          disabled={busy || down === null}
          onClick={() => down !== null && set(down)}
          data-testid={`wine-zone-${zone}-minus`}
        >
          <UiIcon name="minus" size={26} />
        </button>
        <div
          className="wine-tgt-val"
          role="spinbutton"
          tabIndex={0}
          aria-label={`Cílová teplota – ${label}`}
          aria-valuemin={climate.min ?? undefined}
          aria-valuemax={climate.max ?? undefined}
          aria-valuenow={climate.target ?? undefined}
          aria-valuetext={`Cíl ${value}`}
          aria-disabled={busy || undefined}
          onKeyDown={onKey}
        >
          <span className="wine-tgt-cap">
            <UiIcon name="snowflake" size={14} />
            Cíl
          </span>
          <strong data-testid={`wine-zone-${zone}-target`}>{value}</strong>
          <span className="wine-tgt-now" data-testid={`wine-zone-${zone}-current`}>
            aktuálně {climate.current === null ? '– °C' : celsius(climate.current)}
          </span>
        </div>
        <button
          type="button"
          className="wine-round"
          aria-label={up === null ? 'Zvýšit cíl' : `Zvýšit cíl na ${celsius(up)}`}
          disabled={busy || up === null}
          onClick={() => up !== null && set(up)}
          data-testid={`wine-zone-${zone}-plus`}
        >
          <UiIcon name="plus" size={26} />
        </button>
      </div>
      <TargetScale climate={climate} />
      <Note
        state={state}
        keys={[tempKey, presetKey]}
        reason={climate.available ? limitReason(climate) : 'chladnička není dostupná'}
        testId={`wine-zone-${zone}-note`}
      />
    </div>
  );
}

/** Legend under the scale: what the band means, only when the preset has one. */
export function BandLegend({ preset }: { preset: string | null }) {
  const band = presetBand(preset);
  if (!band || !preset) return null;
  return (
    <p className="wine-scale-legend" data-testid="wine-scale-legend">
      <span className="wine-scale-key" aria-hidden="true" />
      Doporučeno pro {presetLabel(preset).toLowerCase()}: {band[0]}–{celsius(band[1])}
    </p>
  );
}

/**
 * Preset tiles of a zone (replaces the old `<select>`): a radiogroup of icon + Czech name,
 * the reported preset checked. Only presets the thermostat lists in `preset_modes`.
 */
export function PresetGrid({
  zone,
  climate,
  controller,
  state,
}: {
  zone: CoolerZone;
  climate: ZoneClimate;
  controller: CoolerController;
  state: CoolerControlState;
}) {
  if (!climate.presets.length) return null;
  const presetKey = `preset-${zone}` as const;
  const busy = state.pending !== null || !climate.available;
  const known = climate.preset !== null && climate.presets.includes(climate.preset);
  return (
    <section className="wine-presets" aria-labelledby={`wine-presets-${zone}`}>
      <h3 className="wine-cs-h" id={`wine-presets-${zone}`}>
        Předvolba
        {!known && (
          <span className="wine-muted" data-testid={`wine-zone-${zone}-preset-unknown`}>
            {' '}
            · {climate.preset ? presetLabel(climate.preset) : 'nezvolena'}
          </span>
        )}
      </h3>
      <div
        className="wine-preset-grid"
        role="radiogroup"
        aria-labelledby={`wine-presets-${zone}`}
        data-state={state.pending === presetKey ? 'sending' : busy ? 'locked' : 'idle'}
      >
        {climate.presets.map((preset) => {
          const look = PRESET_LOOK[preset];
          const checked = preset === climate.preset;
          return (
            <button
              key={preset}
              type="button"
              role="radio"
              aria-checked={checked}
              className="wine-preset-tile"
              data-tint={look?.tint ?? 'none'}
              disabled={busy}
              onClick={() => {
                if (!checked)
                  void controller.run(presetKey, { action: 'set_preset', zone, preset });
              }}
              data-testid={`wine-preset-${preset}`}
            >
              <UiIcon name={look?.icon ?? 'glassWine'} size={24} />
              <span>{presetLabel(preset)}</span>
              {checked && <UiIcon name="check" size={16} className="wine-preset-check" />}
            </button>
          );
        })}
      </div>
    </section>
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
                Zóna {reset.zone}: {celsius(reset.from).replace(' °C', '')} → {celsius(reset.to)}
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
