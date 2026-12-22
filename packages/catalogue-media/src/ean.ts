/** EAN-8 / UPC-A / EAN-13 / GTIN-14 mod-10 check (same rule as the integration). */
export function gtinValid(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const total = digits.reverse().reduce((sum, d, n) => sum + d * (n % 2 === 0 ? 3 : 1), 0);
  return (10 - (total % 10)) % 10 === check;
}
/** Keep a valid barcode after stripping visual separators. */
export function normalizeEan(value: string): string | null {
  const code = value.replace(/[\s-]/g, '');
  return gtinValid(code) ? code : null;
}
