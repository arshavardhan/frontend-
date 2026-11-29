// Exact money handling. Amounts are integers in minor units (paise) everywhere
// in Teklozy; Cashfree's API uses decimal rupees. Conversions go through
// strings so no floating-point arithmetic touches a price.

const DECIMAL = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

/** Cashfree decimal amount (number or string) → integer paise. Throws on anything ambiguous. */
export function toMinorUnits(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new Error('amount must be a number or string');
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('amount must be finite');
  // String(number) yields the shortest round-trip decimal, e.g. 300.5 → "300.5".
  const text = String(value).trim();
  const match = DECIMAL.exec(text);
  if (!match) throw new Error(`unsupported amount format: ${text}`);
  const rupees = Number(match[1]);
  const paise = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = rupees * 100 + paise;
  if (!Number.isSafeInteger(minor)) throw new Error('amount out of range');
  return minor;
}

/** Integer paise → decimal string with exactly two places, e.g. 30000 → "300.00". */
export function toDecimalString(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new Error('minor units must be a non-negative integer');
  const rupees = Math.floor(minor / 100);
  const paise = minor % 100;
  return `${rupees}.${String(paise).padStart(2, '0')}`;
}

/**
 * Integer paise → the JSON number Cashfree expects for order_amount.
 * Number("300.00") is exactly 300, and JSON serialises a two-decimal value
 * like Number("4.35") back as 4.35, so the sent amount is exact.
 */
export function toCashfreeAmount(minor: number): number {
  const amount = Number(toDecimalString(minor));
  if (toMinorUnits(amount) !== minor) throw new Error('amount conversion is not exact');
  return amount;
}
