import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8');
function luminance(hex: string) {
  const channels = hex.match(/[\da-f]{2}/gi)!.map((value) => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}
function contrast(a: string, b: string) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi! + 0.05) / (lo! + 0.05);
}
it('keeps micro-label contrast at least 4.5 against both surfaces in every palette', () => {
  const palettes = [...css.matchAll(/\{([^{}]*--hb-bg:[^{}]*)\}/g)];
  expect(palettes).toHaveLength(3); // default dark, light/system, system dark
  for (const [, block] of palettes) {
    const tokens = Object.fromEntries(
      [...block!.matchAll(/--hb-([\w-]+):\s*(#[\da-f]{6})/gi)].map(([, key, value]) => [
        key,
        value,
      ]),
    );
    for (const surface of ['s1', 'bg'])
      expect(contrast(tokens.t3!, tokens[surface]!)).toBeGreaterThanOrEqual(4.5);
  }
});
it('preserves the requested motion and accessibility overrides', () => {
  for (const [name, value] of Object.entries({
    'drift-far': '240s',
    'drift-near': '180s',
    glow: '90s',
    rain: '60s',
    xfade: '3s',
    enter: '900ms',
    stagger: '120ms',
    pulse: '2.4s',
    night: '20s',
  })) {
    expect(css).toContain(`--hb-m-${name}: ${value};`);
  }
  expect(css).toMatch(
    /prefers-reduced-motion: reduce[^}]*--hb-m-xfade: 0?\.2s;\s*--hb-m-enter: 0s;/,
  );
});
it('defines the Dnes display tokens from the signals spec', () => {
  for (const token of ['--hb-display-w', '--hb-radius-hero', '--hb-glow', '--hb-space-page'])
    expect(css).toContain(`${token}:`);
  expect(css).toMatch(/--hb-radius-hero:\s*18px/);
});

it('has one name per token: --hb-sp-* for spacing, --hb-radius-<size> for radii (review §11.5)', () => {
  // Retired aliases must be neither defined nor used anywhere in the panel sources.
  const retired = /--hb-space-\d|--hb-r-[a-z]|--hb-radius(?![-\w])/;
  const root = join(import.meta.dirname, '../../..');
  const files = execFileSync('git', ['ls-files', '*.css', '*.ts', '*.tsx'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => f && !f.endsWith('tokens.test.ts'));
  const offenders = files.filter((f) => retired.test(readFileSync(join(root, f), 'utf8')));
  expect(offenders).toEqual([]);
});

it('keeps high-contrast primary labels at least 4.5:1 in all themes and hover states', () => {
  for (const [, block] of css.matchAll(/\{([^{}]*--hb-bg:[^{}]*)\}/g)) {
    const tokens = Object.fromEntries(
      [...block!.matchAll(/--hb-([\w-]+):\s*(#[\da-f]{6})/gi)].map(([, key, value]) => [
        key,
        value,
      ]),
    );
    expect(contrast(tokens['on-ac']!, tokens['ac-solid']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens['on-ac']!, tokens['ac-solid-hover']!)).toBeGreaterThanOrEqual(4.5);
  }
});
it('keeps rating text at 4.5:1 and star edges at 3:1 on cards and page in every palette (#273)', () => {
  const palettes = [...css.matchAll(/\{([^{}]*--hb-bg:[^{}]*)\}/g)];
  expect(palettes).toHaveLength(3);
  for (const [, block] of palettes) {
    const tokens = Object.fromEntries(
      [...block!.matchAll(/--hb-([\w-]+):\s*(#[\da-f]{6})/gi)].map(([, key, value]) => [
        key,
        value,
      ]),
    );
    for (const surface of ['s1', 's2', 'bg']) {
      expect(contrast(tokens['rating-ink']!, tokens[surface]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokens['rating-edge']!, tokens[surface]!)).toBeGreaterThanOrEqual(3);
      expect(contrast(tokens.t3!, tokens[surface]!)).toBeGreaterThanOrEqual(3); // empty star
    }
    expect(tokens['rating-fill']).not.toBe(tokens.warn);
  }
});
