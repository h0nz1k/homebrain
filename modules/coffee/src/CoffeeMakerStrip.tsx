import { useEffect, useId, useState } from 'react';
import type { EntityStore, ModuleViewProps } from '@homebrain/ha-client';
import { applianceKey, fetchApplianceToday } from '@homebrain/module-energy';
import { DeviceIcon, DisclosureStrip, Icon, formatPower, formatQuantity } from '@homebrain/ui';
import {
  coffeePowerState,
  coffeeWatts,
  observeCoffeePower,
  type CoffeePower,
} from './coffeePower.js';

const POWER_KEY = applianceKey('coffee_maker', 'power');
const ENERGY_KEY = applianceKey('coffee_maker', 'energy');

const STATUS = {
  off: { label: 'Vypnutý', icon: 'minus', device: 'off' },
  idle: { label: 'Zapnutý', icon: 'check', device: 'idle' },
  running: { label: 'Pracuje', icon: 'clock', device: 'running' },
  unknown: { label: 'Stav neznámý', icon: 'info', device: 'off' },
} as const;

/** Observe just the bound power sensor and wake the view when a burst hold expires. */
function useCoffeePower(store: EntityStore, powerId: string) {
  const read = () => coffeeWatts(store.getSnapshot(powerId));
  const [reading, setReading] = useState(() => {
    const watts = read();
    return { watts, state: coffeePowerState({ watts, holdUntil: null }, Date.now()) };
  });
  useEffect(() => {
    let power: CoffeePower = { watts: coffeeWatts(store.getSnapshot(powerId)), holdUntil: null };
    let timer: ReturnType<typeof setTimeout>;
    // Re-arm after an early timer so the hold cannot outlive its deadline.
    const publish = () => {
      clearTimeout(timer);
      const now = Date.now();
      setReading({ watts: power.watts, state: coffeePowerState(power, now) });
      if (power.holdUntil !== null && power.holdUntil > now)
        timer = setTimeout(publish, power.holdUntil - now);
    };

    publish();
    const unsubscribe = store.subscribe(powerId, () => {
      power = observeCoffeePower(power, coffeeWatts(store.getSnapshot(powerId)), Date.now());
      publish();
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [store, powerId]);

  return reading;
}

/** Read-only coffee maker disclosure for the catalogue. It occupies space only with a power binding. */
export function CoffeeMakerStrip({
  store,
  bindings,
  connection,
}: Pick<ModuleViewProps, 'store' | 'bindings' | 'connection'>) {
  const powerId = bindings[POWER_KEY]?.trim();
  const energyId = bindings[ENERGY_KEY]?.trim();
  if (!powerId) return null;
  return <BoundCoffeeMakerStrip key={powerId} {...{ store, connection, powerId, energyId }} />;
}

/** Show power from the store and reuse Energie's daily recorder statistics on expansion. */
function BoundCoffeeMakerStrip({
  store,
  connection,
  powerId,
  energyId,
}: Pick<ModuleViewProps, 'store' | 'connection'> & { powerId: string; energyId?: string }) {
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const [energy, setEnergy] = useState<{ id: string; kWh: number } | null>(null);
  const { watts, state } = useCoffeePower(store, powerId);
  const status = STATUS[state];

  useEffect(() => {
    if (!expanded || !connection || !energyId) return;
    let active = true;
    const refresh = async () => {
      const result = await fetchApplianceToday(connection, { [ENERGY_KEY]: energyId }, Date.now());
      if (!active) return;
      const kWh = result.coffee_maker;
      setEnergy(kWh == null ? null : { id: energyId, kWh });
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 300_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [connection, energyId, expanded]);

  return (
    <div className="cf-maker">
      <DisclosureStrip
        className="cf-maker-strip"
        testId="coffee-maker-strip"
        icon={<DeviceIcon kind="coffee-maker" size={32} state={status.device} />}
        title={<span className="cf-maker-title">Kávovar</span>}
        status={
          <span className="cf-maker-state" data-state={state}>
            <Icon name={status.icon} size={16} />
            {status.label}
          </span>
        }
        expanded={expanded}
        controls={detailsId}
        onToggle={() => setExpanded((open) => !open)}
      />
      <div id={detailsId} className="cf-maker-details" hidden={!expanded}>
        <dl>
          <div>
            <dt>Aktuální příkon</dt>
            <dd>
              {watts === null
                ? '–'
                : watts < 1000
                  ? formatQuantity(watts, 'W')
                  : formatPower(watts)}
            </dd>
          </div>
          {energy && energy.id === energyId && (
            <div>
              <dt>Spotřeba dnes</dt>
              <dd>{formatQuantity(energy.kWh, 'kWh')}</dd>
            </div>
          )}
        </dl>
        <p>Stav se pozná podle spotřeby. „Pracuje“ znamená i nahřívání nebo proplach.</p>
      </div>
    </div>
  );
}
