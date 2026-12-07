/**
 * Jacks or Better video poker, the full-pay 9/6 table: five cards, hold any, draw once. Pays per
 * coin; a royal flush pays 800 a coin at five coins (250 below). Returns about 99.5% with perfect
 * strategy.
 */
import type { Card } from './cards.js';
import { CAT, evaluate5, type HandValue } from './poker.js';

export const VP_COINS = 5;
export const VP_COIN_SIZES = [1, 5, 25, 100];

export const VP_PAYS: { key: string; label: string; pays: number }[] = [
  { key: 'royal', label: 'Royal flush', pays: 250 },
  { key: 'straight-flush', label: 'Straight flush', pays: 50 },
  { key: 'quads', label: 'Four of a kind', pays: 25 },
  { key: 'full-house', label: 'Full house', pays: 9 },
  { key: 'flush', label: 'Flush', pays: 6 },
  { key: 'straight', label: 'Straight', pays: 4 },
  { key: 'trips', label: 'Three of a kind', pays: 3 },
  { key: 'two-pair', label: 'Two pair', pays: 2 },
  { key: 'jacks', label: 'Jacks or better', pays: 1 },
];
export const VP_ROYAL_MAX = 800;

/** Which pay line a final hand hits, or null. */
export function vpLine(cards: Card[]): string | null {
  const v: HandValue = evaluate5(cards);
  if (v.cat === CAT.STRAIGHT_FLUSH) return v.ranks[0] === 14 ? 'royal' : 'straight-flush';
  if (v.cat === CAT.QUADS) return 'quads';
  if (v.cat === CAT.FULL_HOUSE) return 'full-house';
  if (v.cat === CAT.FLUSH) return 'flush';
  if (v.cat === CAT.STRAIGHT) return 'straight';
  if (v.cat === CAT.TRIPS) return 'trips';
  if (v.cat === CAT.TWO_PAIR) return 'two-pair';
  if (v.cat === CAT.PAIR && v.ranks[0] >= 11) return 'jacks';
  return null;
}

/** Chips back for a final hand (stake included), for `coins` coins of `coinSize`. */
export function vpPayout(cards: Card[], coins: number, coinSize: number): { line: string | null; payout: number; per: number } {
  const line = vpLine(cards);
  if (!line) return { line, payout: 0, per: 0 };
  const per = line === 'royal' && coins === VP_COINS ? VP_ROYAL_MAX : VP_PAYS.find((p) => p.key === line)!.pays;
  // Video poker pays "for" not "to": the pay includes the bet.
  return { line, payout: per * coins * coinSize, per };
}

/**
 * A simple good hold, used when time runs out: keep a paying hand or four to a royal/straight
 * flush/flush, a pair, then high cards (jacks or better). Returns positions to hold.
 */
export function vpAutoHold(cards: Card[]): number[] {
  const line = vpLine(cards);
  if (line && line !== 'jacks' && line !== 'two-pair' && line !== 'trips') return [0, 1, 2, 3, 4];
  const v = (c: Card) => ({ A: 14, K: 13, Q: 12, J: 11 } as Record<string, number>)[c.r] ?? Number(c.r);
  const counts = new Map<number, number[]>();
  cards.forEach((c, i) => counts.set(v(c), [...(counts.get(v(c)) ?? []), i]));
  const groups = [...counts.values()].filter((g) => g.length >= 2).flat();
  if (groups.length) return groups.sort((a, b) => a - b);
  for (const s of ['spades', 'hearts', 'clubs', 'diamonds']) {
    const same = cards.map((c, i) => (c.s === s ? i : -1)).filter((i) => i >= 0);
    if (same.length === 4) return same;
  }
  const high = cards.map((c, i) => (v(c) >= 11 ? i : -1)).filter((i) => i >= 0);
  return high.slice(0, 2);
}
