/**
 * Red Dog, League rules (Inside / Outside), one shared hand for everyone on the rail. Pure rules.
 *  - Two cards are dealt face up first. Aces are high. A pair, back-to-back cards or a deuce and an
 *    ace are burned and dealt again, so every hand has room both inside and outside.
 *  - Bet Inside (the third card lands strictly between the two) or Outside (strictly below the low
 *    card or above the high one), or both. A third card that matches either end is "on the post":
 *    every bet loses.
 *  - Each side pays by how many of the 13 ranks win it (the spread for Inside, 11 minus the spread
 *    for Outside). The table keeps a house edge of about 2.5–7% on every bet (6 decks).
 */
import type { Card } from './cards.js';

export type RdSide = 'inside' | 'outside';
export const RD_SIDES: RdSide[] = ['inside', 'outside'];

/** Winnings per chip by winning ranks (1–10), as [numerator, denominator]. */
export const RD_PAY: Record<number, [number, number]> = {
  1: [11, 1], 2: [5, 1], 3: [3, 1], 4: [2, 1], 5: [3, 2], 6: [1, 1], 7: [4, 5], 8: [1, 2], 9: [2, 5], 10: [1, 4],
};
export const payLabel = (ranks: number): string => {
  const p = RD_PAY[ranks];
  return p ? `${p[0]}:${p[1]}` : '–';
};

const RANK_VALUE: Record<string, number> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, '10': 10, J: 11, Q: 12, K: 13, A: 14 };
export const rdValue = (c: Card): number => RANK_VALUE[c.r] ?? Number(c.r);

/** Cards strictly between the two (ranks), or null when the pair has to be dealt again. */
export function rdSpread(a: Card, b: Card): number | null {
  const s = Math.abs(rdValue(a) - rdValue(b)) - 1;
  return s >= 1 && s <= 10 ? s : null;
}

/** How many of the 13 ranks win this side. */
export const winningRanks = (spread: number, side: RdSide): number => (side === 'inside' ? spread : 11 - spread);

export type RdOutcome = RdSide | 'post';

export function rdOutcome(cards: Card[]): RdOutcome {
  const [a, b, c] = cards;
  const lo = Math.min(rdValue(a), rdValue(b)), hi = Math.max(rdValue(a), rdValue(b));
  const v = rdValue(c);
  return v > lo && v < hi ? 'inside' : v < lo || v > hi ? 'outside' : 'post';
}

/** Chips returned for a bet on `side` once the third card is out (stake included; rounded down). */
export function rdPayout(cards: Card[], side: RdSide, amount: number): number {
  const spread = rdSpread(cards[0], cards[1]);
  if (spread == null || rdOutcome(cards) !== side) return 0;
  const [n, d] = RD_PAY[winningRanks(spread, side)];
  return amount + Math.floor((amount * n) / d);
}
