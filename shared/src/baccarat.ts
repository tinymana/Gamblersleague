/**
 * Punto Banco (baccarat). Totals use the last digit; tens and faces count 0, aces 1.
 * The third-card tableau is fixed; nobody makes decisions after betting.
 */
import type { Card } from './cards.js';

export type BacSpot = 'player' | 'banker' | 'tie';

export const bacValue = (c: Card): number => (c.r === 'A' ? 1 : ['10', 'J', 'Q', 'K'].includes(c.r) ? 0 : Number(c.r));
export const bacTotal = (cards: Card[]): number => cards.reduce((a, c) => a + bacValue(c), 0) % 10;

/** Should the banker draw, given banker's two-card total and the player's third card (if any)? */
export function bankerDraws(bankerTotal: number, playerThird: Card | null): boolean {
  if (!playerThird) return bankerTotal <= 5;
  const v = bacValue(playerThird);
  switch (bankerTotal) {
    case 0: case 1: case 2: return true;
    case 3: return v !== 8;
    case 4: return v >= 2 && v <= 7;
    case 5: return v >= 4 && v <= 7;
    case 6: return v === 6 || v === 7;
    default: return false;
  }
}

export interface BacCoup {
  player: Card[];
  banker: Card[];
  playerTotal: number;
  bankerTotal: number;
  winner: BacSpot;
  natural: boolean;
}

/** Play one coup. Deal order: P, B, P, B, then third cards. */
export function playCoup(draw: () => Card): BacCoup {
  const player = [draw()];
  const banker = [draw()];
  player.push(draw());
  banker.push(draw());
  let pt = bacTotal(player), bt = bacTotal(banker);
  const natural = pt >= 8 || bt >= 8;
  if (!natural) {
    let third: Card | null = null;
    if (pt <= 5) {
      third = draw();
      player.push(third);
      pt = bacTotal(player);
    }
    if (bankerDraws(bt, third)) {
      banker.push(draw());
      bt = bacTotal(banker);
    }
  }
  return { player, banker, playerTotal: pt, bankerTotal: bt, natural, winner: pt > bt ? 'player' : bt > pt ? 'banker' : 'tie' };
}

/**
 * Chips returned for a bet. Player 1:1. Banker 1:1 less 5% commission, rounded down to whole
 * chips. Tie 8:1. Player and Banker bets push on a tie.
 */
export function bacPayout(spot: BacSpot, amount: number, coup: Pick<BacCoup, 'winner'>): number {
  if (coup.winner === 'tie') return spot === 'tie' ? amount * 9 : amount;
  if (spot !== coup.winner) return 0;
  return spot === 'player' ? amount * 2 : amount + Math.floor(amount * 0.95);
}
