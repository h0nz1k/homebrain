/**
 * Cooler settings dialog (WIN-028), modelled on HA's „more-info“: the card is the overview,
 * everything that changes the appliance lives here – the light tile next to the picture on
 * top, then zone target −/+ with its scale and the preset tiles for the zone picked in the
 * segmented switch.
 *
 * Why: on a phone the controls inline in the card were cramped and shifted to the left; a
 * `Sheet` (bottom sheet on phones, centred dialog on larger screens) gives them the full
 * width and keeps the card readable at a glance. Opened only with a connection and a bound
 * zone thermostat (the card decides); the dialog itself never decides what is sent – that
 * stays with `createCoolerController`. Nothing optimistic: values are the ones HA reports.
 */
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { DeviceIcon, Sheet } from '@homebrain/ui';
import type { CoolerControlState, CoolerController, CoolerZone } from '../cooler.js';
import {
  BandLegend,
  LightToggle,
  PresetGrid,
  ResetWarnings,
  TargetControl,
  ZoneReadOnly,
  lightText,
} from './CoolerControls.js';
import type { Cooler } from './parts.js';

export function CoolerSheet({
  cooler,
  zone,
  onZone,
  controller,
  state,
  onClose,
}: {
  cooler: Cooler;
  zone: CoolerZone;
  onZone: (zone: CoolerZone) => void;
  controller: CoolerController;
  state: CoolerControlState;
  onClose: () => void;
}) {
  const zones = cooler.zones.filter((z): z is typeof z & { n: CoolerZone } => z.n !== null);
  const current = zones.find((z) => z.n === zone) ?? zones[0];
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const onTabKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + zones.length) % zones.length;
    onZone(zones[next]!.n);
    tabs.current[next]?.focus();
  };
  const lit = cooler.lightOn === true && cooler.lightAvailable;
  return (
    <Sheet
      title="Chladnička na víno"
      onClose={onClose}
      closeLabel="Zavřít"
      dismissOnScrim
      isolation="strong"
      data-testid="wine-cooler-sheet"
    >
      <div className="wine-cs">
        <div className="wine-cs-top">
          <div className="wine-cs-hero">
            <div className="wine-cs-art" data-lit={lit ? '' : undefined}>
              <DeviceIcon
                kind="wine-cooler"
                size={128}
                state={lit ? 'running' : 'idle'}
                title={
                  cooler.lightOn === null
                    ? 'Chladnička na víno'
                    : `Chladnička na víno, světlo ${lightText(cooler.lightOn, cooler.lightAvailable)}`
                }
              />
            </div>
            {/* The light sits next to the picture, so switching it is seen at once. */}
            {cooler.lightOn !== null && cooler.lightControllable && (
              <LightToggle
                on={cooler.lightOn}
                available={cooler.lightAvailable}
                controller={controller}
                state={state}
                variant="tile"
                testId="wine-light-toggle"
                noteTestId="wine-sheet-light-note"
              />
            )}
          </div>
          {zones.length > 1 && (
            <div className="wine-cs-seg" role="tablist" aria-label="Zóna">
              {zones.map((z, i) => (
                <button
                  key={z.key}
                  ref={(node) => {
                    tabs.current[i] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`wine-zone-tab-${z.n}`}
                  aria-selected={z.n === current?.n}
                  aria-controls="wine-zone-panel"
                  tabIndex={z.n === current?.n ? 0 : -1}
                  onClick={() => onZone(z.n)}
                  onKeyDown={(event) => onTabKey(event, i)}
                  data-testid={`wine-zone-tab-${z.n}`}
                >
                  {z.n === 1 ? 'Horní zóna' : 'Dolní zóna'}
                </button>
              ))}
            </div>
          )}
        </div>
        {current && (
          <div
            className="wine-cs-zone"
            id="wine-zone-panel"
            role={zones.length > 1 ? 'tabpanel' : undefined}
            aria-labelledby={zones.length > 1 ? `wine-zone-tab-${current.n}` : undefined}
            data-testid={`wine-cs-zone-${current.n}`}
          >
            {current.climate ? (
              <>
                <TargetControl
                  zone={current.n}
                  label={current.label}
                  climate={current.climate}
                  controller={controller}
                  state={state}
                />
                <BandLegend preset={current.climate.preset} />
                <PresetGrid
                  zone={current.n}
                  climate={current.climate}
                  controller={controller}
                  state={state}
                />
              </>
            ) : (
              <ZoneReadOnly zone={current.n} />
            )}
          </div>
        )}
        <ResetWarnings
          resets={state.resets}
          restorable={(n) => cooler.zones.some((z) => z.n === n && z.climate?.available)}
          controller={controller}
          state={state}
        />
      </div>
    </Sheet>
  );
}
