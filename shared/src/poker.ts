/**
 * Poker hand evaluation shared by every poker-family game.
 * 5-card hands (with optional Pai Gow joker), best-5-of-N, and 3-card hands (Three Card Poker).
 */
import type { Card, Rank } from './cards.js';

export const RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
};
const VALUE_NAME: Record<number, string> = {
  1: 'Ace', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};
const plural = (v: number) => (v === 6 ? 'Sixes' : `${VALUE_NAME[v]}s`);

/** Five-card categories, low to high. */
export const CAT = {
  HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5, FULL_HOUSE: 6, QUADS: 7, STRAIGHT_FLUSH: 8, FIVE_KIND: 9,
} as const;

export interface HandValue {
  cat: number;
  /** Tie-break values, most significant first. */
  ranks: number[];
  name: string;
}

/** The Pai Gow joker. */
export interface Joker {
  joker: true;
}
export type PokerCard = Card | Joker;
export const isJoker = (c: PokerCard): c is Joker => 'joker' in c;

/** Compare two evaluated hands: >0 if a wins, <0 if b wins, 0 for a tie. */
export function compareHands(a: HandValue, b: HandValue): number {
  if (a.cat !== b.cat) return a.cat - b.cat;
  for (let i = 0; i < Math.max(a.ranks.length, b.ranks.length); i++) {
    const d = (a.ranks[i] ?? 0) - (b.ranks[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Highest card of a straight in these distinct values, or 0. Handles A-2-3-4-5 (returns 5). */
function straightHigh(values: number[]): number {
  const set = new Set(values);
  if (set.size !== 5) return 0;
  const sorted = [...set].sort((a, b) => b - a);
  if (sorted[0] - sorted[4] === 4) return sorted[0];
  if (sorted.join() === '14,5,4,3,2') return 5;
  return 0;
}

/** Evaluate exactly five natural cards. */
export function evaluate5(cards: Card[]): HandValue {
  if (cards.length !== 5) throw new Error('evaluate5 needs five cards');
  const values = cards.map((c) => RANK_VALUE[c.r]);
  const flush = cards.every((c) => c.s === cards[0].s);
  const sh = straightHigh(values);
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Groups ordered by size, then value.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map(([v]) => v);
  const sizes = groups.map(([, n]) => n);

  if (sizes[0] === 5) return { cat: CAT.FIVE_KIND, ranks: [byGroup[0]], name: `Five ${plural(byGroup[0])}` };
  if (sh && flush) return { cat: CAT.STRAIGHT_FLUSH, ranks: [sh], name: sh === 14 ? 'Royal flush' : `Straight flush, ${VALUE_NAME[sh]} high` };
  if (sizes[0] === 4) return { cat: CAT.QUADS, ranks: byGroup, name: `Four ${plural(byGroup[0])}` };
  if (sizes[0] === 3 && sizes[1] === 2) return { cat: CAT.FULL_HOUSE, ranks: byGroup, name: `${plural(byGroup[0])} full of ${plural(byGroup[1])}` };
  if (flush) return { cat: CAT.FLUSH, ranks: [...values].sort((a, b) => b - a), name: `Flush, ${VALUE_NAME[Math.max(...values)]} high` };
  if (sh) return { cat: CAT.STRAIGHT, ranks: [sh], name: `Straight, ${VALUE_NAME[sh]} high` };
  if (sizes[0] === 3) return { cat: CAT.TRIPS, ranks: byGroup, name: `Three ${plural(byGroup[0])}` };
  if (sizes[0] === 2 && sizes[1] === 2) return { cat: CAT.TWO_PAIR, ranks: byGroup, name: `${plural(byGroup[0])} and ${plural(byGroup[1])}` };
  if (sizes[0] === 2) return { cat: CAT.PAIR, ranks: byGroup, name: `Pair of ${plural(byGroup[0])}` };
  const hi = [...values].sort((a, b) => b - a);
  return { cat: CAT.HIGH, ranks: hi, name: `${VALUE_NAME[hi[0]]} high` };
}

const ALL_SUITS = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
const ALL_RANKS = Object.keys(RANK_VALUE) as Rank[];

/**
 * Five cards that may include the Pai Gow joker. The joker counts as an ace, or completes a
 * straight, flush or straight flush (the standard "bug" rule). Five aces is the top hand.
 */
export function evaluate5Joker(cards: PokerCard[]): HandValue {
  const naturals = cards.filter((c): c is Card => !isJoker(c));
  if (naturals.length === 5) return evaluate5(naturals);
  if (naturals.length !== 4) throw new Error('one joker per hand');
  let best: HandValue | null = null;
  for (const s of ALL_SUITS) {
    for (const r of ALL_RANKS) {
      const v = evaluate5([...naturals, { r, s }]);
      const allowed = r === 'A' || v.cat === CAT.STRAIGHT || v.cat === CAT.FLUSH || v.cat === CAT.STRAIGHT_FLUSH;
      if (allowed && (!best || compareHands(v, best) > 0)) best = v;
    }
  }
  return best!;
}

function combos<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const pick = (start: number, acc: T[]) => {
    if (acc.length === k) return void out.push([...acc]);
    for (let i = start; i < items.length; i++) {
      acc.push(items[i]);
      pick(i + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  return out;
}

/** Best five-card hand from any number of cards (Hold'em, Stud, Pai Gow checks). */
export function bestOf(cards: PokerCard[]): { value: HandValue; cards: PokerCard[] } {
  let best: { value: HandValue; cards: PokerCard[] } | null = null;
  for (const five of combos(cards, 5)) {
    const value = evaluate5Joker(five);
    if (!best || compareHands(value, best.value) > 0) best = { value, cards: five };
  }
  if (!best) throw new Error('need at least five cards');
  return best;
}

// ---- three-card poker --------------------------------------------------------------------

/** Three-card categories: straight beats flush; A-2-3 is the lowest straight. */
export const CAT3 = { HIGH: 0, PAIR: 1, FLUSH: 2, STRAIGHT: 3, TRIPS: 4, STRAIGHT_FLUSH: 5 } as const;

export function evaluate3(cards: Card[]): HandValue {
  if (cards.length !== 3) throw new Error('evaluate3 needs three cards');
  const vals = cards.map((c) => RANK_VALUE[c.r]).sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0].s);
  const distinct = new Set(vals).size === 3;
  let sh = 0;
  if (distinct && vals[0] - vals[2] === 2) sh = vals[0];
  if (vals.join() === '14,3,2') sh = 3;
  if (sh && flush) return { cat: CAT3.STRAIGHT_FLUSH, ranks: [sh], name: sh === 14 ? 'Mini royal' : `Straight flush, ${VALUE_NAME[sh]} high` };
  if (vals[0] === vals[2]) return { cat: CAT3.TRIPS, ranks: [vals[0]], name: `Three ${plural(vals[0])}` };
  if (sh) return { cat: CAT3.STRAIGHT, ranks: [sh], name: `Straight, ${VALUE_NAME[sh]} high` };
  if (flush) return { cat: CAT3.FLUSH, ranks: vals, name: `Flush, ${VALUE_NAME[vals[0]]} high` };
  if (vals[0] === vals[1] || vals[1] === vals[2]) {
    const pair = vals[1];
    const kicker = vals[0] === vals[1] ? vals[2] : vals[0];
    return { cat: CAT3.PAIR, ranks: [pair, kicker], name: `Pair of ${plural(pair)}` };
  }
  return { cat: CAT3.HIGH, ranks: vals, name: `${VALUE_NAME[vals[0]]} high` };
}
