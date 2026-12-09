import { describe, expect, it } from 'vitest';
import { applianceIcon } from './applianceIcon.js';
import { APPLIANCE_SLOTS, type ApplianceState } from './appliances.js';

describe('applianceIcon', () => {
  it('maps every slot to its drawn kind (table)', () => {
    expect(
      Object.fromEntries(APPLIANCE_SLOTS.map((s) => [s.slot, applianceIcon(s.slot, 'off').kind])),
    ).toEqual({
      heat_pump: 'heat-pump',
      dishwasher: 'dishwasher',
      coffee_maker: null,
      dehumidifier: 'dehumidifier',
    });
  });

  it('animates only a running appliance; the heat pump heats', () => {
    expect(applianceIcon('heat_pump', 'running').state).toBe('heating');
    expect(applianceIcon('dishwasher', 'running').state).toBe('running');
    expect(applianceIcon('dehumidifier', 'running').state).toBe('running');
    for (const state of ['standby', 'off', 'finished', 'unknown'] as ApplianceState[])
      for (const { slot } of APPLIANCE_SLOTS) expect(applianceIcon(slot, state).state).toBe('idle');
  });
});
