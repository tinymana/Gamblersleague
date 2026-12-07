/**
 * Pai Gow Poker (house-banked). 53-card deck with one joker. Seven cards are set into a
 * five-card high hand and a two-card low hand; the high hand must outrank the low hand.
 *
 * Joker: counts as an ace, or completes a straight, flush or straight flush.
 * Win both hands: win 1:1 less 5% commission (rounded down). Win one: push. Lose both: lose.
 * Ties on a hand ("copies") go to the dealer.
 */
import { freshDeck, type Card } from './cards.js';
import { CAT, RANK_VALUE, compareHands, evaluate5Joker, isJoker, type HandValue, type PokerCard } from './poker.js';

export const pgDeck = (): PokerCard[] => [...freshDeck(), { joker: true }];

/** Joker counts as an ace everywhere except when it completes a straight or flush. */
const val = (c: PokerCard) => (isJoker(c) ? 14 : RANK_VALUE[c.r]);

const NAMES: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };

export function evaluateLow(two: PokerCard[]): HandValue {
  const [a, b] = two.map(val).sort((x, y) => y - x);
  if (a === b) return { cat: 1, ranks: [a], name: `Pair of ${a === 6 ? 'Sixes' : `${NAMES[a]}s`}` };
  return { cat: 0, ranks: [a, b], name: `${NAMES[a]}-${NAMES[b]}` };
}

export const evaluateHigh = (five: PokerCard[]): HandValue => evaluate5Joker(five);

export interface PgSetting {
  high: PokerCard[];
  low: PokerCard[];
}

/** Indices (into the 7 cards) of the two low cards → a setting. */
export function settingFrom(cards: PokerCard[], low: [number, number]): PgSetting {
  const set = new Set(low);
  return { low: low.map((i) => cards[i]), high: cards.filter((_, i) => !set.has(i)) };
}

/** A setting is legal when the high hand beats or equals the low hand ("no fouls"). */
export function isLegal(s: PgSetting): boolean {
  const hi = evaluateHigh(s.high);
  const lo = evaluateLow(s.low);
  // Compare the low hand against the high hand's own top two "shape".
  if (lo.cat === 1) {
    // Low is a pair: high needs a pair or better at least as high.
    if (hi.cat === CAT.HIGH) return false;
    if (hi.cat === CAT.PAIR) return hi.ranks[0] >= lo.ranks[0];
    return true;
  }
  if (hi.cat > CAT.HIGH) return true;
  // Both unpaired: compare highest cards, then second.
  for (let i = 0; i < 2; i++) {
    if (hi.ranks[i] !== lo.ranks[i]) return hi.ranks[i] > lo.ranks[i];
  }
  return true;
}

const ALL_SPLITS: [number, number][] = [];
for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) ALL_SPLITS.push([i, j]);

/** Compare two settings by what each hand earns, used to rank candidate settings. */
function lowScore(s: PgSetting) {
  const v = evaluateLow(s.low);
  return v.cat * 100 + v.ranks[0] + (v.ranks[1] ?? 0) / 100;
}

/**
 * The house way used by the dealer (and the "House way" button). Documented in the rules
 * panel. Summary:
 * - No pair: highest card stays high, next two go low.
 * - One pair: pair high, next two cards low.
 * - Two pairs: split them (higher pair high, lower pair low), unless both pairs are 6s or lower
 *   and there is an ace to play low — then keep both pairs high and put the ace low.
 * - Three pairs: highest pair goes low.
 * - Trips: keep high (three aces: a pair of aces high, an ace low).
 * - Two trips: the higher trips' pair goes low.
 * - Straight / flush: play it high while keeping the best possible low hand, unless a pair can
 *   be played low by splitting two pairs (handled above) or a full house exists (below).
 * - Full house: pair goes low, trips stay high.
 * - Four of a kind: 2s–6s stay together; 7s–10s split unless an ace or king can go low; J+ split.
 * - Five aces: pair of aces low.
 */
export function houseWay(cards: PokerCard[]): [number, number] {
  if (cards.length !== 7) throw new Error('seven cards');
  const legal = ALL_SPLITS.filter((sp) => isLegal(settingFrom(cards, sp)));
  const v = cards.map(val);
  const counts = new Map<number, number[]>();
  v.forEach((x, i) => counts.set(x, [...(counts.get(x) ?? []), i]));
  const groups = [...counts.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
  const pairs = groups.filter(([, idx]) => idx.length === 2).map(([value, idx]) => ({ value, idx }));
  const trips = groups.filter(([, idx]) => idx.length === 3).map(([value, idx]) => ({ value, idx }));
  const quads = groups.find(([, idx]) => idx.length === 4);
  const fives = groups.find(([, idx]) => idx.length >= 5);
  const singles = groups.filter(([, idx]) => idx.length === 1).map(([value, idx]) => ({ value, i: idx[0] })).sort((a, b) => b.value - a.value);
  const pick = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);
  const lowOfTopSingles = (exclude: Set<number>): [number, number] => {
    const rest = v.map((x, i) => ({ x, i })).filter((o) => !exclude.has(o.i)).sort((a, b) => b.x - a.x);
    return pick(rest[0].i, rest[1].i);
  };
  const choose = (sp: [number, number]): [number, number] =>
    legal.some((l) => l[0] === sp[0] && l[1] === sp[1]) ? sp : bestByHighThenLow(cards, legal);

  // Straight or flush available among the seven (joker allowed)?
  const sfSplits = legal.filter((sp) => {
    const c = evaluateHigh(settingFrom(cards, sp).high).cat;
    return c === CAT.STRAIGHT || c === CAT.FLUSH || c === CAT.STRAIGHT_FLUSH;
  });

  if (fives) return choose(pick(fives[1][0], fives[1][1]));
  if (quads) {
    const q = quads[0];
    const hasAceOrKing = singles.some((s) => s.value >= 13) || pairs.some((p) => p.value >= 13);
    if (q <= 6 || (q <= 10 && hasAceOrKing)) return choose(lowOfTopSingles(new Set(quads[1])));
    return choose(pick(quads[1][0], quads[1][1]));
  }
  if (trips.length >= 2) return choose(pick(trips[0].idx[0], trips[0].idx[1]));
  if (trips.length === 1 && pairs.length >= 1) return choose(pick(pairs[0].idx[0], pairs[0].idx[1]));
  if (sfSplits.length && pairs.length < 2) {
    // Keep the straight/flush high with the best low hand.
    return [...sfSplits].sort((a, b) => lowScore(settingFrom(cards, b)) - lowScore(settingFrom(cards, a)))[0];
  }
  if (pairs.length >= 3) return choose(pick(pairs[0].idx[0], pairs[0].idx[1]));
  if (pairs.length === 2) {
    const [hiP, loP] = pairs;
    const ace = singles.find((s) => s.value === 14);
    if (hiP.value <= 6 && ace) {
      const other = singles.filter((s) => s.i !== ace.i)[0];
      return choose(pick(ace.i, other.i));
    }
    return choose(pick(loP.idx[0], loP.idx[1]));
  }
  if (trips.length === 1) {
    if (trips[0].value === 14) {
      const lone = trips[0].idx[2];
      return choose(pick(lone, singles[0].i));
    }
    return choose(lowOfTopSingles(new Set(trips[0].idx)));
  }
  if (pairs.length === 1) return choose(lowOfTopSingles(new Set(pairs[0].idx)));
  // No pair: highest card high, next two low.
  return choose(pick(singles[1].i, singles[2].i));
}

/** Fallback: strongest high hand, then strongest low hand. */
function bestByHighThenLow(cards: PokerCard[], legal: [number, number][]): [number, number] {
  return [...legal].sort((a, b) => {
    const sa = settingFrom(cards, a), sb = settingFrom(cards, b);
    return compareHands(evaluateHigh(sb.high), evaluateHigh(sa.high)) || lowScore(sb) - lowScore(sa);
  })[0];
}

export type PgOutcome = 'win' | 'push' | 'lose';

/** Settle a player's setting against the dealer's. Copies go to the dealer. */
export function settlePaiGow(player: PgSetting, dealer: PgSetting, ante: number): { outcome: PgOutcome; payout: number; high: number; low: number } {
  const high = compareHands(evaluateHigh(player.high), evaluateHigh(dealer.high));
  const low = compareHands(evaluateLow(player.low), evaluateLow(dealer.low));
  const winHigh = high > 0, winLow = low > 0;
  if (winHigh && winLow) return { outcome: 'win', payout: ante + Math.floor(ante * 0.95), high, low };
  if (winHigh || winLow) return { outcome: 'push', payout: ante, high, low };
  return { outcome: 'lose', payout: 0, high, low };
}

export const cardOrJoker = (c: PokerCard): Card | { joker: true } => c;
