/**
 * SVG barcodes for a receipt shown at the till (#296). Encodes only `itf`, `code128` and
 * `ean13` when the backend named the format; it never guesses a format from the digits.
 * Bars are black on white with a quiet zone so a scanner can read them in both themes.
 * This file does not render unknown formats and does not talk to the camera.
 */

export type BarcodeFormat = 'itf' | 'code128' | 'ean13';

export interface EncodedBarcode {
  format: BarcodeFormat;
  value: string;
  /** Module widths, 1 = bar, 0 = space, including start/stop but not the quiet zone. */
  modules: number[];
}

const QUIET = 10;

const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const EAN_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];
const EAN_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];
const EAN_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

const ITF = [
  '00110',
  '10001',
  '01001',
  '11000',
  '00101',
  '10100',
  '01100',
  '00011',
  '10010',
  '01010',
];

/** Code 128 patterns: 11 modules, stop is 13. Index = symbol value. */
const C128 = [
  '11011001100',
  '11001101100',
  '11001100110',
  '10010011000',
  '10010001100',
  '10001001100',
  '10011001000',
  '10011000100',
  '10001100100',
  '11001001000',
  '11001000100',
  '11000100100',
  '10110011100',
  '10011011100',
  '10011001110',
  '10111001100',
  '10011101100',
  '10011100110',
  '11001110010',
  '11001011100',
  '11001001110',
  '11011100100',
  '11001110100',
  '11101101110',
  '11101001100',
  '11100101100',
  '11100100110',
  '11101100100',
  '11100110100',
  '11100110010',
  '11011011000',
  '11011000110',
  '11000110110',
  '10100011000',
  '10001011000',
  '10001000110',
  '10110001000',
  '10001101000',
  '10001100010',
  '11010001000',
  '11000101000',
  '11000100010',
  '10110111000',
  '10110001110',
  '10001101110',
  '10111011000',
  '10111000110',
  '10001110110',
  '11101110110',
  '11010001110',
  '11000101110',
  '11011101000',
  '11011100010',
  '11011101110',
  '11101011000',
  '11101000110',
  '11100010110',
  '11101101000',
  '11101100010',
  '11100011010',
  '11101111010',
  '11001000010',
  '11110001010',
  '10100110000',
  '10100001100',
  '10010110000',
  '10010000110',
  '10000101100',
  '10000100110',
  '10110010000',
  '10110000100',
  '10011010000',
  '10011000010',
  '10000110100',
  '10000110010',
  '11000010010',
  '11001010000',
  '11110111010',
  '11000010100',
  '10001111010',
  '10100111100',
  '10010111100',
  '10010011110',
  '10111100100',
  '10011110100',
  '10011110010',
  '11110100100',
  '11110010100',
  '11110010010',
  '11011011110',
  '11011110110',
  '11110110110',
  '10101111000',
  '10100011110',
  '10001011110',
  '10111101000',
  '10111100010',
  '11110101000',
  '11110100010',
  '10111011110',
  '10111101110',
  '11101011110',
  '11110101110',
  '11010000100',
  '11010010000',
  '11010011100',
  '1100011101011',
];

const C128_START_B = 104;
const C128_START_C = 105;

function bits(pattern: string): number[] {
  return [...pattern].map((c) => (c === '1' ? 1 : 0));
}

function digitsOnly(value: string): boolean {
  return /^[0-9]+$/.test(value);
}

function eanChecksum(body12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

function encodeEan13(value: string): number[] | null {
  if (!digitsOnly(value) || (value.length !== 12 && value.length !== 13)) return null;
  const body = value.length === 12 ? value + String(eanChecksum(value)) : value;
  if (eanChecksum(body.slice(0, 12)) !== Number(body[12])) return null;
  const parity = EAN_PARITY[Number(body[0])]!;
  const modules = [...bits('101')];
  for (let i = 0; i < 6; i++) {
    const d = Number(body[i + 1]);
    modules.push(...bits(parity[i] === 'L' ? EAN_L[d]! : EAN_G[d]!));
  }
  modules.push(...bits('01010'));
  for (let i = 7; i < 13; i++) modules.push(...bits(EAN_R[Number(body[i])]!));
  modules.push(...bits('101'));
  return modules;
}

function encodeItf(value: string): number[] | null {
  if (!digitsOnly(value) || value.length < 2 || value.length % 2 !== 0) return null;
  const modules = [1, 0, 1, 0];
  for (let i = 0; i < value.length; i += 2) {
    const bars = ITF[Number(value[i])]!;
    const spaces = ITF[Number(value[i + 1])]!;
    for (let k = 0; k < 5; k++) {
      modules.push(...Array(bars[k] === '1' ? 3 : 1).fill(1));
      modules.push(...Array(spaces[k] === '1' ? 3 : 1).fill(0));
    }
  }
  modules.push(1, 1, 1, 0, 1);
  return modules;
}

function encodeCode128(value: string): number[] | null {
  if (!value || value.length > 64) return null;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 126) return null;
  }
  // Digits only and an even count: set C packs two digits per symbol, about half the width.
  const packed = digitsOnly(value) && value.length % 2 === 0;
  const symbols = [packed ? C128_START_C : C128_START_B];
  if (packed) for (let i = 0; i < value.length; i += 2) symbols.push(Number(value.slice(i, i + 2)));
  else for (const ch of value) symbols.push(ch.charCodeAt(0) - 32);
  let sum = symbols[0]!;
  for (let i = 1; i < symbols.length; i++) sum += symbols[i]! * i;
  symbols.push(sum % 103);
  symbols.push(106);
  return symbols.flatMap((s) => bits(C128[s]!));
}

/** Encode a receipt barcode, or `null` when the format is unknown or the value does not fit. */
export function encodeBarcode(value: string, format: BarcodeFormat | null): EncodedBarcode | null {
  if (!format || !value) return null;
  const modules =
    format === 'ean13'
      ? encodeEan13(value)
      : format === 'itf'
        ? encodeItf(value)
        : format === 'code128'
          ? encodeCode128(value)
          : null;
  if (!modules) return null;
  return { format, value, modules };
}

function runLength(modules: number[]): Array<{ bit: number; n: number }> {
  const runs: Array<{ bit: number; n: number }> = [];
  for (const bit of modules) {
    const last = runs[runs.length - 1];
    if (last && last.bit === bit) last.n += 1;
    else runs.push({ bit, n: 1 });
  }
  return runs;
}

function decodeEan13(modules: number[]): string | null {
  if (modules.length !== 95) return null;
  const take = (from: number, n: number) => modules.slice(from, from + n).join('');
  if (take(0, 3) !== '101' || take(45, 5) !== '01010' || take(92, 3) !== '101') return null;
  const left: number[] = [];
  const parity: string[] = [];
  for (let i = 0; i < 6; i++) {
    const chunk = take(3 + i * 7, 7);
    const l = EAN_L.indexOf(chunk);
    const g = EAN_G.indexOf(chunk);
    if (l >= 0) {
      left.push(l);
      parity.push('L');
    } else if (g >= 0) {
      left.push(g);
      parity.push('G');
    } else return null;
  }
  const first = EAN_PARITY.indexOf(parity.join(''));
  if (first < 0) return null;
  const right: number[] = [];
  for (let i = 0; i < 6; i++) {
    const d = EAN_R.indexOf(take(50 + i * 7, 7));
    if (d < 0) return null;
    right.push(d);
  }
  const value = `${first}${left.join('')}${right.join('')}`;
  return eanChecksum(value.slice(0, 12)) === Number(value[12]) ? value : null;
}

function decodeItf(modules: number[]): string | null {
  if (modules[0] !== 1 || modules[1] !== 0 || modules[2] !== 1 || modules[3] !== 0) return null;
  const stop = modules.slice(-5);
  if (stop.join('') !== '11101') return null;
  const body = modules.slice(4, -5);
  const runs = runLength(body);
  if (runs.length % 10 !== 0) return null;
  const unit = Math.min(...runs.map((r) => r.n));
  if (unit < 1) return null;
  const digits: string[] = [];
  for (let i = 0; i < runs.length; i += 10) {
    const bars = runs.slice(i, i + 10).filter((_, k) => k % 2 === 0);
    const spaces = runs.slice(i, i + 10).filter((_, k) => k % 2 === 1);
    if (bars.length !== 5 || spaces.length !== 5) return null;
    const pat = (group: typeof bars) => group.map((r) => (r.n / unit >= 2 ? '1' : '0')).join('');
    const a = ITF.indexOf(pat(bars));
    const b = ITF.indexOf(pat(spaces));
    if (a < 0 || b < 0) return null;
    digits.push(String(a), String(b));
  }
  return digits.join('');
}

function decodeCode128(modules: number[]): string | null {
  const pattern = modules.join('');
  if (!pattern.endsWith(C128[106]!)) return null;
  const body = pattern.slice(0, -13);
  if (body.length % 11 !== 0) return null;
  const symbols: number[] = [];
  for (let i = 0; i < body.length; i += 11) {
    const idx = C128.indexOf(body.slice(i, i + 11));
    if (idx < 0 || idx === 106) return null;
    symbols.push(idx);
  }
  const start = symbols[0]!;
  if ((start !== C128_START_B && start !== C128_START_C) || symbols.length < 3) return null;
  const check = symbols[symbols.length - 1]!;
  const data = symbols.slice(1, -1);
  let sum = start;
  for (let i = 0; i < data.length; i++) sum += data[i]! * (i + 1);
  if (sum % 103 !== check) return null;
  if (start === C128_START_C) {
    return data.every((s) => s < 100) ? data.map((s) => String(s).padStart(2, '0')).join('') : null;
  }
  return data.map((s) => String.fromCharCode(s + 32)).join('');
}

/** Decode modules produced by `encodeBarcode` (tests). Unknown patterns return null. */
export function decodeBarcode(encoded: EncodedBarcode): string | null {
  if (encoded.format === 'ean13') return decodeEan13(encoded.modules);
  if (encoded.format === 'itf') return decodeItf(encoded.modules);
  if (encoded.format === 'code128') return decodeCode128(encoded.modules);
  return null;
}

/** Inline SVG: black bars, white field, quiet zone. Width grows with the module count. */
export function barcodeSvg(encoded: EncodedBarcode, modulePx = 2, height = 72): string {
  const quiet = QUIET * modulePx;
  const width = encoded.modules.length * modulePx + quiet * 2;
  const bars: string[] = [];
  let x = quiet;
  // One rect per bar, not per module: scaled down, neighbours would leave light seams inside a bar.
  for (const { bit, n } of runLength(encoded.modules)) {
    const w = n * modulePx;
    if (bit) bars.push(`<rect x="${x}" y="8" width="${w}" height="${height}" fill="#000"/>`);
    x += w;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height + 16}" width="${width}" height="${height + 16}" role="img" aria-label="Čárový kód ${encoded.value}"><rect width="100%" height="100%" fill="#fff"/>${bars.join('')}</svg>`;
}
