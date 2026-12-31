import { expect, it } from 'vitest';
import { barcodeSvg, decodeBarcode, encodeBarcode } from './barcode.js';

it('round-trips ean13, itf and code128', () => {
  const samples = [
    ['ean13', '8590000000282'],
    ['itf', '202612270012'],
    ['code128', 'RHK-20261226-01'],
  ] as const;
  for (const [format, value] of samples) {
    const encoded = encodeBarcode(value, format);
    expect(encoded, format).not.toBeNull();
    expect(decodeBarcode(encoded!)).toBe(value);
  }
});

it('never guesses a format and draws black bars on white', () => {
  expect(encodeBarcode('8590000000282', null)).toBeNull();
  const encoded = encodeBarcode('8590000000282', 'ean13')!;
  const svg = barcodeSvg(encoded);
  expect(svg).toContain('fill="#000"');
  expect(svg).toContain('fill="#fff"');
  expect(svg).not.toContain('fill="#fff" fill="#000"');
});

it('rejects a value that does not fit the named format', () => {
  expect(encodeBarcode('ABC', 'ean13')).toBeNull();
  expect(encodeBarcode('123', 'itf')).toBeNull();
});
