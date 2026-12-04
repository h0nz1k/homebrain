/**
 * deviceKind — maps a device role + optional model info to a DeviceKind discriminant.
 * Used by Steps B (Server page) and C (Network page) to pick the right DeviceIcon.
 *
 * Rules are intentionally explicit and table-driven so they are easy to extend.
 * Does NOT import anything from React; pure TypeScript utility.
 */

export type DeviceKind =
  | 'minipc' // small square desktop PC (Proxmox host): front power button, USB, vent lines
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
  | 'generic'; // neutral rounded box fallback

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
  role: 'ap' | 'switch' | 'gateway' | 'nas' | 'host' | 'vm' | 'ct' | 'internet';
  model?: string | null;
  model_label?: string | null;
  ports?: number | null;
}): DeviceKind {
  const { role, model = '', model_label = '', ports } = input;
  const m = model ?? '';
  const l = model_label ?? '';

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
    default:
      return 'generic';
  }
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
