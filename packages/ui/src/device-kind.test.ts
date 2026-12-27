/**
 * Tests for deviceKind() helper and nasBays() — table-driven, no jest-dom.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { DeviceIcon } from './device-icon.js';
import { applianceKind, deviceKind, nasBays } from './device-kind.js';
import type { DeviceKind } from './device-kind.js';

describe('deviceKind — role-only rules', () => {
  it('host → minipc', () => expect(deviceKind({ role: 'host' })).toBe('minipc'));
  it('nas → nas', () => expect(deviceKind({ role: 'nas' })).toBe('nas'));
  it('vm → vm', () => expect(deviceKind({ role: 'vm' })).toBe('vm'));
  it('ct → ct', () => expect(deviceKind({ role: 'ct' })).toBe('ct'));
  it('gateway → router', () => expect(deviceKind({ role: 'gateway' })).toBe('router'));
  it('internet → internet', () => expect(deviceKind({ role: 'internet' })).toBe('internet'));
});

describe('deviceKind — switch by ports', () => {
  it('ports 16 → switch-large', () =>
    expect(deviceKind({ role: 'switch', ports: 16 })).toBe('switch-large'));
  it('ports 12 → switch-large', () =>
    expect(deviceKind({ role: 'switch', ports: 12 })).toBe('switch-large'));
  it('ports 8 → switch-compact', () =>
    expect(deviceKind({ role: 'switch', ports: 8 })).toBe('switch-compact'));
  it('ports 6 → switch-compact', () =>
    expect(deviceKind({ role: 'switch', ports: 6 })).toBe('switch-compact'));
  it('ports 5 → switch-mini', () =>
    expect(deviceKind({ role: 'switch', ports: 5 })).toBe('switch-mini'));
  it('ports 4 → switch-mini', () =>
    expect(deviceKind({ role: 'switch', ports: 4 })).toBe('switch-mini'));
});

describe('deviceKind — switch by model/label (no ports)', () => {
  it('USL16LP → switch-large', () =>
    expect(deviceKind({ role: 'switch', model: 'USL16LP' })).toBe('switch-large'));
  it('USM8P → switch-compact', () =>
    expect(deviceKind({ role: 'switch', model: 'USM8P' })).toBe('switch-compact'));
  it('USWED35 → switch-mini', () =>
    expect(deviceKind({ role: 'switch', model: 'USWED35' })).toBe('switch-mini'));
  it('USMINI → switch-mini', () =>
    expect(deviceKind({ role: 'switch', model: 'USMINI' })).toBe('switch-mini'));
  it('label "USW Flex 2.5G 5" → switch-mini', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Flex 2.5G 5' })).toBe('switch-mini'));
  it('label "USW Lite 16" → switch-large', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Lite 16' })).toBe('switch-large'));
  it('label "USW Lite 8" → switch-compact', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Lite 8' })).toBe('switch-compact'));
  it('label "USW Enterprise 48" → switch-large', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Enterprise 48' })).toBe('switch-large'));
  it('label "USW Ultra" → switch-compact', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Ultra' })).toBe('switch-compact'));
  it('label "USW Mini" → switch-mini', () =>
    expect(deviceKind({ role: 'switch', model_label: 'USW Mini' })).toBe('switch-mini'));
  it('no model → switch-compact fallback', () =>
    expect(deviceKind({ role: 'switch' })).toBe('switch-compact'));
  it('ports override wins over model pattern', () =>
    expect(deviceKind({ role: 'switch', model: 'USMINI', ports: 24 })).toBe('switch-large'));
});

describe('deviceKind — AP kind', () => {
  it('U7PRO → ap-ceiling-square', () =>
    expect(deviceKind({ role: 'ap', model: 'U7PRO' })).toBe('ap-ceiling-square'));
  it('U6PRO → ap-ceiling', () =>
    expect(deviceKind({ role: 'ap', model: 'U6PRO' })).toBe('ap-ceiling'));
  it('U7 Outdoor → ap-outdoor', () =>
    expect(deviceKind({ role: 'ap', model_label: 'U7 Outdoor' })).toBe('ap-outdoor'));
  it('UAP6MP → ap-ceiling', () =>
    expect(deviceKind({ role: 'ap', model: 'UAP6MP' })).toBe('ap-ceiling'));
  it('U7IW → ap-wall', () => expect(deviceKind({ role: 'ap', model: 'U7IW' })).toBe('ap-wall'));
  it('U6IW → ap-wall', () => expect(deviceKind({ role: 'ap', model: 'U6IW' })).toBe('ap-wall'));
  it('UHDIW → ap-wall', () => expect(deviceKind({ role: 'ap', model: 'UHDIW' })).toBe('ap-wall'));
  it('UAPA6A5 → ap-wall', () =>
    expect(deviceKind({ role: 'ap', model: 'UAPA6A5' })).toBe('ap-wall'));
  it('label "In-Wall HD" → ap-wall', () =>
    expect(deviceKind({ role: 'ap', model_label: 'In-Wall HD' })).toBe('ap-wall'));
  it('U6M → ap-outdoor', () => expect(deviceKind({ role: 'ap', model: 'U6M' })).toBe('ap-outdoor'));
  it('UMA → ap-outdoor', () => expect(deviceKind({ role: 'ap', model: 'UMA' })).toBe('ap-outdoor'));
  it('UKPW → ap-outdoor', () =>
    expect(deviceKind({ role: 'ap', model: 'UKPW' })).toBe('ap-outdoor'));
  it('UAPA6A4 → ap-outdoor', () =>
    expect(deviceKind({ role: 'ap', model: 'UAPA6A4' })).toBe('ap-outdoor'));
  it('label "U6 Outdoor Mesh" → ap-outdoor', () =>
    expect(deviceKind({ role: 'ap', model_label: 'U6 Outdoor Mesh' })).toBe('ap-outdoor'));
  it('no model → ap-ceiling fallback', () => expect(deviceKind({ role: 'ap' })).toBe('ap-ceiling'));
});

describe('applianceKind — alias table', () => {
  const table: Array<[string | null | undefined, DeviceKind | null]> = [
    ['dishwasher', 'dishwasher'],
    ['washer', 'washer'],
    ['washing_machine', 'washer'],
    ['Washing Machine', 'washer'],
    ['dryer', 'dryer'],
    ['tumble-dryer', 'dryer'],
    ['heat_pump', 'heat-pump'],
    ['heat-pump', 'heat-pump'],
    ['HeatPump', 'heat-pump'],
    ['tv', 'tv'],
    ['television', 'tv'],
    ['dehumidifier', 'dehumidifier'],
    ['  Dehumidifier ', 'dehumidifier'],
    ['wine_cooler', 'wine-cooler'],
    ['Wine Cellar', 'wine-cooler'],
    ['wine', 'wine-cooler'],
    ['wine-fridge', null],
    ['coffee_maker', 'coffee-maker'],
    ['COFFEE-MACHINE', 'coffee-maker'],
    ['dish', null],
    ['', null],
    [null, null],
    [undefined, null],
  ];
  for (const [key, kind] of table)
    it(`${JSON.stringify(key)} → ${kind}`, () => expect(applianceKind(key)).toBe(kind));

  it('never returns a network kind', () => {
    for (const key of ['router', 'nas', 'switch', 'minipc', 'generic', 'internet'])
      expect(applianceKind(key)).toBeNull();
  });
});

describe('deviceKind — appliance role', () => {
  it('resolves the appliance key', () => {
    expect(deviceKind({ role: 'appliance', appliance: 'heat_pump' })).toBe('heat-pump');
    expect(deviceKind({ role: 'appliance', appliance: 'washer' })).toBe('washer');
  });
  it('unknown or missing appliance → generic', () => {
    expect(deviceKind({ role: 'appliance', appliance: 'coffee_maker' })).toBe('coffee-maker');
    expect(deviceKind({ role: 'appliance' })).toBe('generic');
  });
  it('appliance key is ignored for other roles', () =>
    expect(deviceKind({ role: 'host', appliance: 'washer' })).toBe('minipc'));
});

describe('nasBays', () => {
  it('null → 2', () => expect(nasBays(null)).toBe(2));
  it('undefined → 2', () => expect(nasBays(undefined)).toBe(2));
  it('0 → 1', () => expect(nasBays(0)).toBe(1));
  it('1 → 1', () => expect(nasBays(1)).toBe(1));
  it('2 → 2', () => expect(nasBays(2)).toBe(2));
  it('3 → 2', () => expect(nasBays(3)).toBe(2));
  it('4 → 4', () => expect(nasBays(4)).toBe(4));
  it('8 → 4', () => expect(nasBays(8)).toBe(4));
});

describe('printer kinds', () => {
  it('renders the printer alias as a simple icon with a status dot at 24 px', () => {
    const kind = deviceKind({ role: 'appliance', appliance: 'printer' });
    expect(kind).toBe('printer');
    const icon = renderToStaticMarkup(createElement(DeviceIcon, { kind, size: 24 }));
    expect(icon).toContain('data-detail="simple"');
    expect(icon).toContain('hb-dev-printer-dot');
    expect(icon).not.toContain('var(--hb-dev-cyan)');
  });

  it.each(['printer', 'mfp', 'Laser Printer', 'laser_printer', 'ipp'])(
    'resolves alias %s',
    (alias) => expect(applianceKind(alias)).toBe('printer'),
  );
  it.each([
    'Color LaserJet Pro 3302',
    'OfficeJet Pro',
    'DeskJet 2700',
    'Label printer',
    'Demo MFP',
  ])('resolves model %s', (model) =>
    expect(deviceKind({ role: 'appliance', model })).toBe('printer'),
  );
});
