/**
 * Casino War, standard Las Vegas rules: one card each against the dealer, aces high, six decks.
 * Higher card wins even money. A tie: surrender half your bet, or go to war (raise as much again);
 * three cards are burned, one more each; if you beat or tie the dealer's war card the raise wins
 * even money, and a tie in the war also pays the original bet (the bonus); otherwise you lose both.
 * The tie bet pays 10:1 on a first-card tie. House edge about 2.9% going to war (Wizard of Odds).
 */
import { freshDeck, type Card } from './cards.js';

export const WAR_TIE_PAYS = 10;
export const WAR_DECKS = 6;

const V: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11 };
export const warValue = (c: Card) => V[c.r] ?? Number(c.r);

export const warShoe = (): Card[] => Array.from({ length: WAR_DECKS }, () => freshDeck()).flat();

export interface WarBets { bet: number; tie: number }
export interface WarResult {
  outcome: 'win' | 'lose' | 'surrender' | 'war-win' | 'war-tie' | 'war-lose';
  staked: number;
  payout: number;
  lines: string[];
}

/**
 * Settle one player. `war` is null when the first cards didn't tie; otherwise the choice and, for
 * war, the war cards.
 */
export function settleWar(b: WarBets, player: Card, dealer: Card, war: { go: false } | { go: true; player: Card; dealer: Card } | null): WarResult {
  const p = warValue(player), d = warValue(dealer);
  const lines: string[] = [];
  let payout = 0;
  let staked = b.bet + b.tie;
  if (b.tie) {
    if (p === d) { payout += b.tie * (WAR_TIE_PAYS + 1); lines.push(`Tie bet pays ${WAR_TIE_PAYS}:1`); } else lines.push('Tie bet loses');
  }
  if (p > d) return { outcome: 'win', staked, payout: payout + b.bet * 2, lines: ['Your card is higher: 1:1', ...lines] };
  if (p < d) return { outcome: 'lose', staked, payout, lines: ['Dealer’s card is higher', ...lines] };
  if (!war || !war.go) return { outcome: 'surrender', staked, payout: payout + Math.floor(b.bet / 2), lines: ['You surrender half your bet', ...lines] };
  staked += b.bet;
  const wp = warValue(war.player), wd = warValue(war.dealer);
  if (wp === wd) return { outcome: 'war-tie', staked, payout: payout + b.bet * 4, lines: ['A tie in the war: raise and bet both pay 1:1', ...lines] };
  if (wp > wd) return { outcome: 'war-win', staked, payout: payout + b.bet * 3, lines: ['You win the war: the raise pays 1:1, your bet pushes', ...lines] };
  return { outcome: 'war-lose', staked, payout, lines: ['The dealer wins the war', ...lines] };
}
