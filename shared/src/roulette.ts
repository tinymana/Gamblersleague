/**
 * Single-zero roulette: bet validation and payouts. Inside bets are validated against the
 * full list of legal number groups so a client can never invent a bet.
 */

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const colorOf = (n: number): 'red' | 'black' | 'green' => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');

export type InsideKind = 'straight' | 'split' | 'street' | 'trio' | 'corner' | 'first-four' | 'six-line';
export type OutsideKind =
  | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'
  | 'dozen-1' | 'dozen-2' | 'dozen-3' | 'column-1' | 'column-2' | 'column-3';
export type RouletteBetKind = InsideKind | OutsideKind;

export const INSIDE_KINDS: InsideKind[] = ['straight', 'split', 'street', 'trio', 'corner', 'first-four', 'six-line'];
export const OUTSIDE_KINDS: OutsideKind[] = [
  'red', 'black', 'odd', 'even', 'low', 'high', 'dozen-1', 'dozen-2', 'dozen-3', 'column-1', 'column-2', 'column-3',
];

/** How many numbers each inside bet covers. */
export const INSIDE_SIZE: Record<InsideKind, number> = {
  straight: 1, split: 2, street: 3, trio: 3, corner: 4, 'first-four': 4, 'six-line': 6,
};

export const BET_LABEL: Record<RouletteBetKind, string> = {
  straight: 'Straight', split: 'Split', street: 'Street', trio: 'Trio', corner: 'Corner', 'first-four': 'First Four',
  'six-line': 'Six Line', red: 'Red', black: 'Black', odd: 'Odd', even: 'Even', low: '1–18', high: '19–36',
  'dozen-1': '1st 12', 'dozen-2': '2nd 12', 'dozen-3': '3rd 12', 'column-1': 'Column 1', 'column-2': 'Column 2', 'column-3': 'Column 3',
};

/** Numbers 1–36 on the layout: column c (1..3) holds n where n % 3 === c % 3. Row r (0..11) holds 3r+1..3r+3. */
const key = (nums: number[]) => [...nums].sort((a, b) => a - b).join('-');

function buildGroups(): Record<InsideKind, Set<string>> {
  const g: Record<InsideKind, Set<string>> = {
    straight: new Set(), split: new Set(), street: new Set(), trio: new Set(), corner: new Set(), 'first-four': new Set(), 'six-line': new Set(),
  };
  for (let n = 0; n <= 36; n++) g.straight.add(key([n]));
  for (let n = 1; n <= 36; n++) {
    if (n % 3 !== 0) g.split.add(key([n, n + 1])); // same row, neighbouring columns
    if (n + 3 <= 36) g.split.add(key([n, n + 3])); // neighbouring rows
  }
  for (const n of [1, 2, 3]) g.split.add(key([0, n]));
  for (let r = 0; r < 12; r++) g.street.add(key([3 * r + 1, 3 * r + 2, 3 * r + 3]));
  g.trio.add(key([0, 1, 2]));
  g.trio.add(key([0, 2, 3]));
  for (let n = 1; n <= 32; n++) if (n % 3 !== 0) g.corner.add(key([n, n + 1, n + 3, n + 4]));
  g['first-four'].add(key([0, 1, 2, 3]));
  for (let r = 0; r < 11; r++) g['six-line'].add(key([3 * r + 1, 3 * r + 2, 3 * r + 3, 3 * r + 4, 3 * r + 5, 3 * r + 6]));
  return g;
}
const GROUPS = buildGroups();

export function outsideNumbers(kind: OutsideKind): number[] {
  const all = Array.from({ length: 36 }, (_, i) => i + 1);
  switch (kind) {
    case 'red': return all.filter((n) => RED.has(n));
    case 'black': return all.filter((n) => !RED.has(n));
    case 'odd': return all.filter((n) => n % 2 === 1);
    case 'even': return all.filter((n) => n % 2 === 0);
    case 'low': return all.filter((n) => n <= 18);
    case 'high': return all.filter((n) => n >= 19);
    case 'dozen-1': return all.filter((n) => n <= 12);
    case 'dozen-2': return all.filter((n) => n >= 13 && n <= 24);
    case 'dozen-3': return all.filter((n) => n >= 25);
    case 'column-1': return all.filter((n) => n % 3 === 1);
    case 'column-2': return all.filter((n) => n % 3 === 2);
    case 'column-3': return all.filter((n) => n % 3 === 0);
  }
}

export interface RouletteBet {
  kind: RouletteBetKind;
  numbers: number[];
}

const isInside = (k: RouletteBetKind): k is InsideKind => (INSIDE_KINDS as string[]).includes(k);
const isOutside = (k: RouletteBetKind): k is OutsideKind => (OUTSIDE_KINDS as string[]).includes(k);

/** Validate and normalise a bet. Inside bets must list exactly the numbers of a legal group. */
export function validateBet(kind: string, numbers: unknown): { ok: true; bet: RouletteBet } | { ok: false; error: string } {
  const k = kind as RouletteBetKind;
  if (isOutside(k)) return { ok: true, bet: { kind: k, numbers: outsideNumbers(k) } };
  if (!isInside(k)) return { ok: false, error: 'Unknown bet type' };
  if (!Array.isArray(numbers) || !numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36)) {
    return { ok: false, error: 'Pick numbers on the layout' };
  }
  const nums = [...new Set(numbers as number[])].sort((a, b) => a - b);
  if (nums.length !== INSIDE_SIZE[k]) return { ok: false, error: `${BET_LABEL[k]} covers ${INSIDE_SIZE[k]} number${INSIDE_SIZE[k] > 1 ? 's' : ''}` };
  if (!GROUPS[k].has(key(nums))) return { ok: false, error: `Those numbers don’t form a ${BET_LABEL[k]}` };
  return { ok: true, bet: { kind: k, numbers: nums } };
}

/** Winnings multiple (x:1). */
export function payoutMultiple(kind: RouletteBetKind): number {
  if (isInside(kind)) return 36 / INSIDE_SIZE[kind] - 1;
  return kind.startsWith('dozen') || kind.startsWith('column') ? 2 : 1;
}

/** Chips returned for a bet of `amount` when the ball lands on `result` (0 on a loss). */
export function betPayout(bet: RouletteBet, amount: number, result: number): number {
  return bet.numbers.includes(result) ? amount * (payoutMultiple(bet.kind) + 1) : 0;
}

export function describeBet(bet: RouletteBet): string {
  return isInside(bet.kind) ? `${BET_LABEL[bet.kind]} ${bet.numbers.join('-')}` : BET_LABEL[bet.kind];
}
