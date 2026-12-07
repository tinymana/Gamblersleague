/**
 * Red Dog (acey-deucey), one shared hand for everyone on the rail. Pure rules.
 *  - Ante, then two cards face up. Aces are high.
 *  - Consecutive cards (a spread of 0): push.
 *  - A pair: a third card is dealt. Three of a kind pays 11:1; anything else pushes.
 *  - Otherwise the spread (cards strictly between) is called, and everyone may raise up to their
 *    ante before the third card. A third card strictly between wins, paid on the ante and the
 *    raise: spread 1 pays 5:1, 2 pays 4:1, 3 pays 2:1, 4 or more pays 1:1. Anything else loses.
 */
import type { Card } from './cards.js';

export const RD_PAYS: Record<number, number> = { 1: 5, 2: 4, 3: 2 };
export const rdPay = (spread: number) => RD_PAYS[spread] ?? 1;
export const TRIPS_PAY = 11;

const RANK_VALUE: Record<string, number> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, '10': 10, J: 11, Q: 12, K: 13, A: 14 };
export const rdValue = (c: Card): number => RANK_VALUE[c.r] ?? Number(c.r);

export type RdOpening = { kind: 'consecutive' } | { kind: 'pair' } | { kind: 'spread'; spread: number };

export function opening(a: Card, b: Card): RdOpening {
  const x = rdValue(a), y = rdValue(b);
  if (x === y) return { kind: 'pair' };
  const spread = Math.abs(x - y) - 1;
  return spread === 0 ? { kind: 'consecutive' } : { kind: 'spread', spread };
}

/** Chips returned for an ante (plus any raise) once the hand is known. */
export function rdPayout(cards: Card[], ante: number, raise: number): number {
  const [a, b, c] = cards;
  const o = opening(a, b);
  if (o.kind === 'consecutive') return ante + raise;
  if (o.kind === 'pair') return c && rdValue(c) === rdValue(a) ? ante * (TRIPS_PAY + 1) : ante;
  const lo = Math.min(rdValue(a), rdValue(b)), hi = Math.max(rdValue(a), rdValue(b));
  const v = rdValue(c);
  return v > lo && v < hi ? (ante + raise) * (rdPay(o.spread) + 1) : 0;
}

/** Does this opening deal a third card? (Pairs do, for trips; spreads do; consecutive cards don't.) */
export const needsThird = (o: RdOpening) => o.kind !== 'consecutive';
export const canRaise = (o: RdOpening) => o.kind === 'spread';
