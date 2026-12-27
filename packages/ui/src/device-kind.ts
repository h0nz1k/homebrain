/**
 * deviceKind — maps a device role + optional model info to a DeviceKind discriminant.
 * Used by the Server and Network pages to pick the right DeviceIcon; applianceKind()
 * does the same for household appliances (Energie).
 *
 * Rules are intentionally explicit and table-driven so they are easy to extend.
 * Does NOT import anything from React; pure TypeScript utility.
 */

export type DeviceKind =
  | 'minipc' // fanless mini PC (Proxmox host): finned heatsink top, front power/HDMI/USB/RJ45
  | 'nas' // upright desktop NAS box, front with N hot-swap drive bays + status LEDs
  | 'vm' // virtual machine: stacked window/screen glyph (lighter, "virtual")
  | 'ct' // container: cube/box glyph in the same visual family as vm
  | 'router' // flat wide desktop router box, row of RJ45 ports on the front + LEDs
  | 'switch-large' // wide flat switch, 12+ ports in two rows, a few PoE ports (amber accent)
  | 'switch-compact' // small square-ish desktop switch, ~8 ports in one row
  | 'switch-mini' // tiny switch, 5 ports on the front
  | 'ap-ceiling' // round ceiling access point (disc in 3/4 view, white body, LED ring)
  | 'ap-ceiling-square' // rounded-square ceiling AP (U7 gen): corner radius ≈ 22 % of side, LED ring
  | 'ap-wall' // in-wall access point: tall wall plate with LED bar and small ports at bottom
  | 'ap-outdoor' // outdoor AP: vertical rounded slab on a short pole/mount
  | 'internet' // globe / ISP cloud
  | 'generic' // neutral rounded box fallback
  | 'dishwasher' // freestanding dishwasher: control band, bar handle, rack-with-plates motif
  | 'washer' // front-loading washing machine: light door ring, glass half full of water
  | 'dryer' // tumble dryer: same cabinet as washer, dark door, pinwheel vanes, filter flap
  | 'heat-pump' // ground-source heat pump, indoor unit: tall cabinet with controller panel
  | 'tv' // large flat-panel TV on a pedestal foot
  | 'dehumidifier' // portable dehumidifier: louvres, drop emblem, water tank
  | 'wine-cooler' // two-zone wine cooler: tall black body, glass door, bottles on shelves
  | 'coffee-maker' // built-in 45 cm fully automatic machine
  | 'printer'; // multifunction laser printer, with a compact silhouette for small icons

/** model/label substring patterns, case-insensitive */
const SW_LARGE_PAT = /16|24|48|pro|enterprise|lite\s*16/i;
const SW_COMPACT_PAT = /ultra|lite\s*8|\b8\b/i;
const SW_MINI_PAT = /flex|mini|\b5\b/i;

/** Specific model codes that force switch-mini (USW Flex 2.5G 5) */
const SW_MINI_CODES = new Set(['uswed35', 'usmini']);
/** Specific model codes that force switch-compact */
const SW_COMPACT_CODES = new Set(['usm8p']);
/** Specific model codes that force switch-large */
const SW_LARGE_CODES = new Set(['usl16lp']);

/** AP model codes / label patterns for ap-wall */
const AP_WALL_PAT = /in.?wall|iw/i;
const AP_WALL_CODES = new Set(['uapa6a5', 'u7iw', 'uhdiw', 'u6iw']);

/** AP model codes / label patterns for ap-outdoor */
const AP_OUTDOOR_PAT = /outdoor|mesh/i;
const AP_OUTDOOR_CODES = new Set(['ukpw', 'uma', 'u6m', 'uapa6a4']);

function matchSwitch(model: string, label: string, ports: number | null | undefined): DeviceKind {
  // Rule: ports known → use port count first (overrides model heuristics)
  if (ports != null) {
    if (ports >= 12) return 'switch-large';
    if (ports >= 6) return 'switch-compact';
    return 'switch-mini';
  }

  const code = model.toLowerCase();
  if (SW_MINI_CODES.has(code)) return 'switch-mini';
  if (SW_COMPACT_CODES.has(code)) return 'switch-compact';
  if (SW_LARGE_CODES.has(code)) return 'switch-large';

  const haystack = `${model} ${label}`;
  if (SW_LARGE_PAT.test(haystack)) return 'switch-large';
  if (SW_MINI_PAT.test(haystack)) return 'switch-mini';
  if (SW_COMPACT_PAT.test(haystack)) return 'switch-compact';
  return 'switch-compact'; // fallback
}

function matchAp(model: string, label: string): DeviceKind {
  const code = model.toLowerCase();
  if (AP_WALL_CODES.has(code) || AP_WALL_PAT.test(`${model} ${label}`)) return 'ap-wall';
  if (AP_OUTDOOR_CODES.has(code) || AP_OUTDOOR_PAT.test(`${model} ${label}`)) return 'ap-outdoor';
  // U7 family (codes/labels starting u7, except in-wall and outdoor already handled above)
  if (/^u7/i.test(model) || /^u7/i.test(label)) return 'ap-ceiling-square';
  return 'ap-ceiling';
}

/**
 * Map device role + optional model/label/ports to a DeviceKind.
 * All string matching is case-insensitive. Unknown inputs fall back to 'generic'.
 */
export function deviceKind(input: {
  role: 'ap' | 'switch' | 'gateway' | 'nas' | 'host' | 'vm' | 'ct' | 'internet' | 'appliance';
  model?: string | null;
  model_label?: string | null;
  ports?: number | null;
  /** role 'appliance' only: appliance key resolved through applianceKind(). */
  appliance?: string | null;
}): DeviceKind {
  const { role, model = '', model_label = '', ports } = input;
  const m = model ?? '';
  const l = model_label ?? '';
  if (/laserjet|officejet|deskjet|printer|mfp/i.test(`${m} ${l}`)) return 'printer';

  switch (role) {
    case 'host':
      return 'minipc';
    case 'nas':
      return 'nas';
    case 'vm':
      return 'vm';
    case 'ct':
      return 'ct';
    case 'gateway':
      return 'router';
    case 'internet':
      return 'internet';
    case 'switch':
      return matchSwitch(m, l, ports);
    case 'ap':
      return matchAp(m, l);
    case 'appliance':
      return applianceKind(input.appliance) ?? 'generic';
    default:
      return 'generic';
  }
}

/**
 * Appliance alias table: one row per drawn kind, aliases in normalised form
 * (lower case, `_` separators). Covers the energy appliance slots and common
 * Home Assistant-style names; extend by adding an alias, not a branch.
 */
const APPLIANCE_KINDS: ReadonlyArray<readonly [DeviceKind, readonly string[]]> = [
  ['dishwasher', ['dishwasher', 'dish_washer']],
  ['washer', ['washer', 'washing_machine', 'washingmachine']],
  ['dryer', ['dryer', 'tumble_dryer', 'clothes_dryer']],
  ['heat-pump', ['heat_pump', 'heatpump']],
  ['tv', ['tv', 'television', 'plasma_tv']],
  ['dehumidifier', ['dehumidifier']],
  ['wine-cooler', ['wine_cooler', 'wine_cellar', 'wine']],
  ['coffee-maker', ['coffee_maker', 'coffee_machine']],
  ['printer', ['printer', 'mfp', 'laser_printer', 'ipp']],
];
const APPLIANCE_BY_ALIAS: ReadonlyMap<string, DeviceKind> = new Map(
  APPLIANCE_KINDS.flatMap(([kind, aliases]) => aliases.map((alias) => [alias, kind] as const)),
);

/**
 * Map an appliance key (energy slot such as `heat_pump`, or a similar alias) to the
 * DeviceKind that has a drawn icon. Case-insensitive; spaces and dashes count as `_`.
 * Returns null for appliances without a drawing (e.g. coffee maker) so the caller
 * picks its own fallback. Pure lookup: reads no entities, knows no entity_id.
 */
export function applianceKind(key: string | null | undefined): DeviceKind | null {
  if (!key) return null;
  const norm = key
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return APPLIANCE_BY_ALIAS.get(norm) ?? null;
}

/**
 * Derive the number of visible NAS drive bays from a drive count.
 * null/undefined → 2 (safe default for unknown hardware).
 */
export function nasBays(driveCount: number | null | undefined): 1 | 2 | 4 {
  if (driveCount == null) return 2;
  if (driveCount <= 1) return 1;
  if (driveCount <= 3) return 2;
  return 4;
}
