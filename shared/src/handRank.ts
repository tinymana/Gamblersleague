/**
 * Hand rankings for the League's poker variants (docs/POKER_VARIANTS_SPEC.md):
 *  - ace-to-five low (Omaha Low): exactly two hole + three board cards, lowest wins, no qualifier;
 *  - wild-card high (Follow the Queen, Baseball, Midnight Baseball), where five of a kind is top;
 *  - exposed-card comparisons for stud action order and Midnight Baseball reveals.
 * Every function returns a HandValue where a larger value is a better hand (compareHands).
 */
import { SUITS, type Card, type Rank, type Suit } from './cards.js';
import { CAT, RANK_VALUE, evaluate5, type HandValue } from './poker.js';

const VALUE_RANK: Record<number, Rank> = Object.fromEntries(Object.entries(RANK_VALUE).map(([r, v]) => [v, r as Rank]));
const NAME: Record<number, string> = { 1: 'Ace', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const PLURAL: Record<number, string> = { 1: 'Aces', 2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights', 9: 'Nines', 10: 'Tens', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces' };

function combos<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const pick = (start: number, acc: T[]) => {
    if (acc.length === k) return void out.push(acc.slice());
    for (let i = start; i <= items.length - (k - acc.length); i++) { acc.push(items[i]); pick(i + 1, acc); acc.pop(); }
  };
  pick(0, []);
  return out;
}

// ---- Ace-to-five low ---------------------------------------------------------------------------

/** Low categories, best first. Straights and flushes don't count. */
const LOW = { UNPAIRED: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, FULL_HOUSE: 4, QUADS: 5 } as const;

/**
 * Five cards as an ace-to-five low. Ace is 1. Within a category, the lower hand wins at the first
 * difference (pair rank, then kickers high to low, and so on). Suits never matter.
 */
export function evaluateLow5(cards: Card[]): HandValue {
  if (cards.length !== 5) throw new Error('evaluateLow5 needs five cards');
  const vals = cards.map((c) => (c.r === 'A' ? 1 : RANK_VALUE[c.r]));
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Groups by size (bigger first), then rank high to low — the order low hands are compared in.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const sizes = groups.map(([, n]) => n);
  const keys = groups.map(([v]) => v);
  const cat = sizes[0] === 4 ? LOW.QUADS : sizes[0] === 3 && sizes[1] === 2 ? LOW.FULL_HOUSE : sizes[0] === 3 ? LOW.TRIPS
    : sizes[0] === 2 && sizes[1] === 2 ? LOW.TWO_PAIR : sizes[0] === 2 ? LOW.PAIR : LOW.UNPAIRED;
  const name = cat === LOW.UNPAIRED ? (keys[0] === 5 ? 'Wheel (Five-Four low)' : `${NAME[keys[0]]}-${NAME[keys[1]]} low`)
    : cat === LOW.PAIR ? `Pair of ${PLURAL[keys[0]]}` : cat === LOW.TWO_PAIR ? `${PLURAL[keys[0]]} and ${PLURAL[keys[1]]}`
    : cat === LOW.TRIPS ? `Three ${PLURAL[keys[0]]}` : cat === LOW.FULL_HOUSE ? `${PLURAL[keys[0]]} full of ${PLURAL[keys[1]]}` : `Four ${PLURAL[keys[0]]}`;
  // Larger is better: invert the category and every rank.
  return { cat: 5 - cat, ranks: keys.map((v) => 15 - v), name };
}

/** Best Omaha low: exactly two of the four hole cards with exactly three board cards. */
export function omahaLow(hole: Card[], board: Card[]): HandValue {
  let best: HandValue | null = null;
  for (const h of combos(hole, 2)) for (const b of combos(board, 3)) {
    const v = evaluateLow5([...h, ...b]);
    if (!best || compare(v, best) > 0) best = v;
  }
  return best!;
}

/** Best Omaha high (exactly two hole + three board), for Omaha high-only tables. */
export function omahaHigh(hole: Card[], board: Card[]): HandValue {
  let best: HandValue | null = null;
  for (const h of combos(hole, 2)) for (const b of combos(board, 3)) {
    const v = evaluate5([...h, ...b]);
    if (!best || compare(v, best) > 0) best = v;
  }
  return best!;
}

/**
 * Omaha Hi-Lo and Big O's low half: exactly two hole cards and three board cards making five
 * different ranks, all eight or lower (ace low). Null when there's no qualifying low.
 */
export function omahaLow8(hole: Card[], board: Card[]): HandValue | null {
  if (board.length < 3) return null;
  let best: HandValue | null = null;
  for (const h of combos(hole, 2)) for (const b of combos(board, 3)) {
    const five = [...h, ...b];
    const vals = five.map((c) => (c.r === 'A' ? 1 : RANK_VALUE[c.r]));
    if (new Set(vals).size !== 5 || Math.max(...vals) > 8) continue;
    const v = evaluateLow5(five);
    if (!best || compare(v, best) > 0) best = v;
  }
  return best;
}

const SUIT_NAME: Record<string, string> = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };
/** High Chicago: the highest spade among a player's face-down cards. Null without one. */
export function highSpadeInHole(down: Card[]): HandValue | null {
  const spades = down.filter((c) => c.s === 'spades');
  if (!spades.length) return null;
  const top = spades.reduce((a, c) => (RANK_VALUE[c.r] > RANK_VALUE[a.r] ? c : a));
  return { cat: 0, ranks: [RANK_VALUE[top.r]], name: `${top.r}${SUIT_NAME.spades} in the hole` };
}

function compare(a: HandValue, b: HandValue): number {
  if (a.cat !== b.cat) return a.cat - b.cat;
  for (let i = 0; i < Math.max(a.ranks.length, b.ranks.length); i++) {
    const d = (a.ranks[i] ?? 0) - (b.ranks[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// ---- Wild-card high ----------------------------------------------------------------------------

export type IsWild = (c: Card) => boolean;

/** Make concrete cards for a hand shape so evaluate5 names and values it consistently. */
function concrete(ranks: number[], flushSuit: Suit | null): Card[] {
  // Spread suits so a non-flush shape never reads as a flush.
  return ranks.map((v, i) => ({ r: VALUE_RANK[v], s: flushSuit ?? SUITS[i % 4] }));
}

/**
 * Best five-card high hand from any number of cards, where wild cards may stand for any card
 * not already in the chosen five, except that five of a kind is allowed (and beats a straight
 * flush). Ties are exact: suits and the number of wilds used never matter.
 */
export function bestWild(cards: Card[], isWild: IsWild): HandValue {
  const naturals = cards.filter((x) => !isWild(x));
  const W = cards.length - naturals.length;
  if (W === 0) return bestNatural(naturals);
  const count = new Map<number, number>();
  for (const x of naturals) count.set(RANK_VALUE[x.r], (count.get(RANK_VALUE[x.r]) ?? 0) + 1);
  const n = (v: number) => count.get(v) ?? 0;
  const has = (v: number, s: Suit) => naturals.some((x) => RANK_VALUE[x.r] === v && x.s === s);
  const desc = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  const naturalsDesc = [...new Set(naturals.map((x) => RANK_VALUE[x.r]))].sort((a, b) => b - a);
  const total = Math.min(5, cards.length);
  if (total < 5) return partial(cards, isWild);

  // Five of a kind.
  for (const v of desc) if (n(v) + W >= 5) return evaluate5(concrete([v, v, v, v, v], null));
  // Straight flush.
  let sf: { h: number; s: Suit } | null = null;
  for (const s of SUITS) for (let h = 14; h >= 5; h--) {
    const need = h === 5 ? [5, 4, 3, 2, 14] : [h, h - 1, h - 2, h - 3, h - 4];
    if (need.filter((v) => !has(v, s)).length <= W && (!sf || h > sf.h)) sf = { h, s };
  }
  if (sf) return evaluate5(concrete(sf.h === 5 ? [5, 4, 3, 2, 14] : [sf.h, sf.h - 1, sf.h - 2, sf.h - 3, sf.h - 4], sf.s));
  // Four of a kind (the kicker can be a spare wild, standing for the best card not yet used).
  for (const v of desc) {
    if (n(v) + W < 4) continue;
    const left = W - Math.max(0, 4 - n(v));
    const naturalKicker = naturalsDesc.find((k) => k !== v) ?? 0;
    const kicker = Math.max(naturalKicker, left > 0 ? (v === 14 ? 13 : 14) : 0);
    return evaluate5(concrete([v, v, v, v, kicker], null));
  }
  // Full house.
  for (const t of desc) for (const p of desc) {
    if (p === t) continue;
    if (Math.max(0, 3 - n(t)) + Math.max(0, 2 - n(p)) <= W) return evaluate5(concrete([t, t, t, p, p], null));
  }
  // Flush.
  let flush: number[] | null = null;
  let flushSuit: Suit | null = null;
  for (const s of SUITS) {
    const inSuit = naturals.filter((x) => x.s === s).length;
    if (inSuit + W < 5) continue;
    const pick: number[] = [];
    let w = W;
    for (const v of desc) {
      if (pick.length === 5) break;
      if (has(v, s)) pick.push(v);
      else if (w > 0) { pick.push(v); w--; }
    }
    if (!flush || compare(evaluate5(concrete(pick, s)), evaluate5(concrete(flush, flushSuit))) > 0) { flush = pick; flushSuit = s; }
  }
  if (flush) return evaluate5(concrete(flush, flushSuit));
  // Straight.
  for (let h = 14; h >= 5; h--) {
    const need = h === 5 ? [5, 4, 3, 2, 14] : [h, h - 1, h - 2, h - 3, h - 4];
    if (need.filter((v) => !n(v)).length <= W) return evaluate5(concrete(need, null));
  }
  // Three of a kind.
  for (const v of desc) {
    if (n(v) + W < 3) continue;
    const kick = naturalsDesc.filter((k) => k !== v).slice(0, 2);
    while (kick.length < 2) kick.push(desc.find((k) => k !== v && !kick.includes(k))!);
    return evaluate5(concrete([v, v, v, ...kick], null));
  }
  // One wild and no better hand: pair the highest natural card.
  const top = naturalsDesc[0];
  return evaluate5(concrete([top, top, ...naturalsDesc.slice(1, 4)], null));
}

function bestNatural(cards: Card[]): HandValue {
  if (cards.length < 5) return partial(cards, () => false);
  let best: HandValue | null = null;
  for (const five of combos(cards, 5)) {
    const v = evaluate5(five);
    if (!best || compare(v, best) > 0) best = v;
  }
  return best!;
}

/**
 * Fewer than five cards (exposed cards in stud or Midnight Baseball): pairs, two pair, trips and
 * quads count as soon as they can be made; straights and flushes need five cards; a missing kicker
 * loses to any kicker. Wilds pair up with the best natural rank.
 */
export function partial(cards: Card[], isWild: IsWild): HandValue {
  if (cards.length >= 5) return isWild === NO_WILDS ? bestNatural(cards) : bestWild(cards, isWild);
  const naturals = cards.filter((x) => !isWild(x)).map((x) => RANK_VALUE[x.r]).sort((a, b) => b - a);
  let W = cards.length - naturals.length;
  const count = new Map<number, number>();
  for (const v of naturals) count.set(v, (count.get(v) ?? 0) + 1);
  const groups = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  if (!groups.length) {
    // All wild: as many aces as there are cards.
    const v = 14, k = W;
    return k >= 4 ? { cat: CAT.QUADS, ranks: [v], name: 'Four Aces' } : k === 3 ? { cat: CAT.TRIPS, ranks: [v], name: 'Three Aces' } : k === 2 ? { cat: CAT.PAIR, ranks: [v], name: 'Pair of Aces' } : { cat: CAT.HIGH, ranks: [14], name: 'Ace high' };
  }
  // Wilds join the biggest group (highest rank on ties).
  groups[0][1] += W;
  W = 0;
  const sizes = groups.map(([, k]) => k);
  const keys = groups.map(([v]) => v);
  if (sizes[0] >= 4) return { cat: CAT.QUADS, ranks: keys, name: `Four ${PLURAL[keys[0]]}` };
  if (sizes[0] === 3) return { cat: CAT.TRIPS, ranks: keys, name: `Three ${PLURAL[keys[0]]}` };
  if (sizes[0] === 2 && sizes[1] === 2) return { cat: CAT.TWO_PAIR, ranks: keys, name: `${PLURAL[keys[0]]} and ${PLURAL[keys[1]]}` };
  if (sizes[0] === 2) return { cat: CAT.PAIR, ranks: keys, name: `Pair of ${PLURAL[keys[0]]}` };
  return { cat: CAT.HIGH, ranks: keys, name: `${NAME[keys[0]]} high` };
}

export const NO_WILDS: IsWild = () => false;

/** Stud action order: exposed cards only, printed ranks, ace high, no wilds. */
export function exposedNatural(up: Card[]): HandValue {
  return partial(up, NO_WILDS);
}
