/**
 * Chip denominations and stack composition. All accounting is in integer chips;
 * the "$" on chip art is a cosmetic label. Chips have no cash value.
 */

export const DENOMINATIONS = [
  1, 5, 10, 50, 100, 500, 1_000, 5_000, 10_000, 50_000, 100_000, 500_000,
  1_000_000, 5_000_000, 10_000_000, 50_000_000, 100_000_000, 500_000_000,
] as const;

export interface StackPart {
  value: number;
  count: number;
}

/** Greedy breakdown of an amount into chip sprites, largest first. Exact for any integer >= 0. */
export function composeStack(amount: number): StackPart[] {
  assertChips(amount);
  const out: StackPart[] = [];
  let left = amount;
  for (let i = DENOMINATIONS.length - 1; i >= 0 && left > 0; i--) {
    const d = DENOMINATIONS[i];
    const count = Math.floor(left / d);
    if (count > 0) {
      out.push({ value: d, count });
      left -= count * d;
    }
  }
  return out;
}

export function assertChips(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`chip amounts must be non-negative integers (got ${n})`);
}

/** "$1K"-style label matching the chip art. */
export function chipLabel(value: number): string {
  if (value >= 1_000_000) return `$${value / 1_000_000}M`;
  if (value >= 1_000) return `$${value / 1_000}K`;
  return `$${value}`;
}

/** Exact total with separators, e.g. "1,250,000". */
export const fmt = (n: number): string => n.toLocaleString('en-US');

/** Short form for tight UI, e.g. 1.25M. Always pair with an exact total somewhere visible. */
export function fmtShort(n: number): string {
  const abs = Math.abs(n);
  const trim = (x: number) => (Math.round(x * 100) / 100).toString();
  if (abs >= 1_000_000_000) return `${trim(n / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (abs >= 10_000) return `${trim(n / 1_000)}K`;
  return fmt(n);
}
