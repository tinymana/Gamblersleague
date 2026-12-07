/**
 * House-banked stud games played against one dealer hand: Caribbean Stud and Three Card Poker.
 * Pure settlement maths; the server table handles seats, timers and the ledger.
 */
import type { Card } from './cards.js';
import { CAT, CAT3, compareHands, evaluate3, evaluate5, type HandValue } from './poker.js';

export type StudGame = 'caribbean' | 'three-card';

export interface StudRules {
  game: StudGame;
  cards: number;
  /** Dealer cards shown face up before players decide. */
  dealerUp: number;
  /** Raise/Play size as a multiple of the ante. */
  playMultiple: number;
  evaluate(cards: Card[]): HandValue;
  dealerQualifies(v: HandValue): boolean;
  qualifyText: string;
}

export const CARIBBEAN: StudRules = {
  game: 'caribbean',
  cards: 5,
  dealerUp: 1,
  playMultiple: 2,
  evaluate: evaluate5,
  // Ace-King or better.
  dealerQualifies: (v) => v.cat > CAT.HIGH || (v.ranks[0] === 14 && v.ranks[1] === 13),
  qualifyText: 'Dealer qualifies with Ace-King or better',
};

export const THREE_CARD: StudRules = {
  game: 'three-card',
  cards: 3,
  dealerUp: 0,
  playMultiple: 1,
  evaluate: evaluate3,
  // Queen-high or better.
  dealerQualifies: (v) => v.cat > CAT3.HIGH || v.ranks[0] >= 12,
  qualifyText: 'Dealer qualifies with Queen high or better',
};

/** Caribbean Stud raise paytable (x:1), by five-card category; royal flush pays 100. */
export const CARIBBEAN_PAYS: Record<number, number> = {
  [CAT.HIGH]: 1, [CAT.PAIR]: 1, [CAT.TWO_PAIR]: 2, [CAT.TRIPS]: 3, [CAT.STRAIGHT]: 4,
  [CAT.FLUSH]: 5, [CAT.FULL_HOUSE]: 7, [CAT.QUADS]: 20, [CAT.STRAIGHT_FLUSH]: 50,
};
const caribbeanPay = (v: HandValue) => (v.cat === CAT.STRAIGHT_FLUSH && v.ranks[0] === 14 ? 100 : CARIBBEAN_PAYS[v.cat] ?? 1);

/** Three Card Poker ante bonus (paid on a played hand whatever the dealer has). */
export const TCP_ANTE_BONUS: Record<number, number> = { [CAT3.STRAIGHT]: 1, [CAT3.TRIPS]: 4, [CAT3.STRAIGHT_FLUSH]: 5 };
/** Three Card Poker Pair Plus (independent side bet). */
export const TCP_PAIR_PLUS: Record<number, number> = { [CAT3.PAIR]: 1, [CAT3.FLUSH]: 4, [CAT3.STRAIGHT]: 6, [CAT3.TRIPS]: 30, [CAT3.STRAIGHT_FLUSH]: 40 };

export interface StudBets {
  ante: number;
  /** Three Card Poker Pair Plus. */
  side: number;
}

export interface StudResult {
  outcome: 'fold' | 'no-qualify' | 'win' | 'push' | 'lose';
  staked: number;
  payout: number;
  lines: string[];
}

/**
 * Settle one player's hand. `played` = raised (Caribbean) / played (Three Card).
 * Returns chips staked in total and chips returned.
 */
export function settleStud(rules: StudRules, bets: StudBets, played: boolean, player: Card[], dealer: Card[]): StudResult {
  const pv = rules.evaluate(player);
  const dv = rules.evaluate(dealer);
  const raise = played ? bets.ante * rules.playMultiple : 0;
  const staked = bets.ante + raise + bets.side;
  let payout = 0;
  const lines: string[] = [];

  // Pair Plus stands alone, folded or not.
  if (bets.side > 0) {
    const m = TCP_PAIR_PLUS[pv.cat];
    if (m) {
      payout += bets.side * (m + 1);
      lines.push(`Pair Plus ${m}:1`);
    } else lines.push('Pair Plus loses');
  }
  if (!played) return { outcome: 'fold', staked, payout, lines: ['Folded', ...lines] };

  // Three Card ante bonus pays regardless of the dealer.
  if (rules.game === 'three-card' && TCP_ANTE_BONUS[pv.cat]) {
    payout += bets.ante * TCP_ANTE_BONUS[pv.cat];
    lines.push(`Ante bonus ${TCP_ANTE_BONUS[pv.cat]}:1`);
  }

  if (!rules.dealerQualifies(dv)) {
    payout += bets.ante * 2 + raise;
    return { outcome: 'no-qualify', staked, payout, lines: ['Dealer doesn’t qualify: ante pays 1:1, raise pushes', ...lines] };
  }
  const cmp = compareHands(pv, dv);
  if (cmp > 0) {
    const m = rules.game === 'caribbean' ? caribbeanPay(pv) : 1;
    payout += bets.ante * 2 + raise * (m + 1);
    return { outcome: 'win', staked, payout, lines: [rules.game === 'caribbean' ? `Raise pays ${m}:1` : 'Ante and Play pay 1:1', ...lines] };
  }
  if (cmp === 0) {
    payout += bets.ante + raise;
    return { outcome: 'push', staked, payout, lines: ['Tie: ante and raise push', ...lines] };
  }
  return { outcome: 'lose', staked, payout, lines: ['Dealer wins', ...lines] };
}
