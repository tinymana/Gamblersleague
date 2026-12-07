/**
 * Blackjack rule engine: totals, legal actions, dealer play and settlement.
 * Pure and deterministic given a card source. The server wraps it with timers and the ledger.
 *
 * House rules (documented on the table): 6 decks, dealer stands on all 17s, dealer peeks under
 * an ace or ten, double on any two cards incl. after split, one split per hand, split aces get one
 * card, no insurance or surrender, blackjack pays 3:2 rounded down to whole chips.
 */
import type { Card } from './cards.js';

export type BjAction = 'hit' | 'stand' | 'double' | 'split';
export type BjOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface BjHand {
  cards: Card[];
  /** Total stake on this hand, including any double. */
  bet: number;
  doubled: boolean;
  fromSplit: boolean;
  done: boolean;
  outcome?: BjOutcome;
  /** Chips returned at settlement (stake + winnings); 0 for a loss. */
  payout?: number;
}

export interface BjSeatHands {
  playerId: string;
  seat: number;
  hands: BjHand[];
}

export type BjPhase = 'player' | 'dealer' | 'done';

export const cardPoints = (c: Card): number =>
  c.r === 'A' ? 1 : c.r === 'J' || c.r === 'Q' || c.r === 'K' ? 10 : Number(c.r);

/** Best total; `soft` when an ace is counted as 11. */
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += cardPoints(card);
    if (card.r === 'A') aces++;
  }
  if (aces > 0 && total + 10 <= 21) return { total: total + 10, soft: true };
  return { total, soft: false };
}

export const isNatural = (h: Pick<BjHand, 'cards' | 'fromSplit'>): boolean =>
  !h.fromSplit && h.cards.length === 2 && handValue(h.cards).total === 21;

/** Dealer draws to 16 and stands on every 17, hard or soft. */
export const dealerShouldDraw = (cards: Card[]): boolean => handValue(cards).total < 17;

/** Settle one finished hand against the dealer's final cards. */
export function settleHand(hand: BjHand, dealer: Card[]): { outcome: BjOutcome; payout: number } {
  const p = handValue(hand.cards).total;
  const dealerNatural = dealer.length === 2 && handValue(dealer).total === 21;
  if (p > 21) return { outcome: 'bust', payout: 0 };
  if (isNatural(hand)) {
    if (dealerNatural) return { outcome: 'push', payout: hand.bet };
    return { outcome: 'blackjack', payout: hand.bet + Math.floor((hand.bet * 3) / 2) };
  }
  if (dealerNatural) return { outcome: 'lose', payout: 0 };
  const d = handValue(dealer).total;
  if (d > 21 || p > d) return { outcome: 'win', payout: hand.bet * 2 };
  if (p === d) return { outcome: 'push', payout: hand.bet };
  return { outcome: 'lose', payout: 0 };
}

export class BlackjackRound {
  phase: BjPhase = 'player';
  seats: BjSeatHands[];
  dealer: Card[] = [];
  /** Index into seats / hands of the hand that must act, or null. */
  turn: { seat: number; hand: number } | null = null;
  holeRevealed = false;

  constructor(entries: { playerId: string; seat: number; bet: number }[], private draw: () => Card) {
    if (entries.length === 0) throw new Error('no bets');
    this.seats = [...entries]
      .sort((a, b) => a.seat - b.seat)
      .map((e) => ({ playerId: e.playerId, seat: e.seat, hands: [{ cards: [], bet: e.bet, doubled: false, fromSplit: false, done: false }] }));
  }

  /** Deal two cards each, peek, and move to the first decision (or straight to settlement). */
  start(): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.seats) s.hands[0].cards.push(this.draw());
      this.dealer.push(this.draw());
    }
    for (const s of this.seats) if (isNatural(s.hands[0])) s.hands[0].done = true;
    const up = this.dealer[0];
    if ((up.r === 'A' || cardPoints(up) === 10) && handValue(this.dealer).total === 21) {
      for (const s of this.seats) for (const h of s.hands) h.done = true;
      this.finish();
      return;
    }
    this.advance();
  }

  get upcard(): Card {
    return this.dealer[0];
  }

  private hand(): { seat: BjSeatHands; hand: BjHand } | null {
    if (!this.turn) return null;
    const seat = this.seats[this.turn.seat];
    return { seat, hand: seat.hands[this.turn.hand] };
  }

  /** The player whose decision it is, if any. */
  get actingPlayer(): string | null {
    return this.hand()?.seat.playerId ?? null;
  }

  legalActions(playerId: string): BjAction[] {
    const cur = this.hand();
    if (this.phase !== 'player' || !cur || cur.seat.playerId !== playerId) return [];
    const { hand, seat } = cur;
    const acts: BjAction[] = ['hit', 'stand'];
    if (hand.cards.length === 2) {
      acts.push('double');
      const [a, b] = hand.cards;
      if (seat.hands.length === 1 && cardPoints(a) === cardPoints(b) && (a.r === b.r || cardPoints(a) === 10)) acts.push('split');
    }
    return acts;
  }

  /** Extra chips the player must commit before this action is applied. */
  extraStake(playerId: string, action: BjAction): number {
    if (!this.legalActions(playerId).includes(action)) return 0;
    return action === 'double' || action === 'split' ? this.hand()!.hand.bet : 0;
  }

  act(playerId: string, action: BjAction): void {
    if (!this.legalActions(playerId).includes(action)) throw new Error(`illegal action ${action}`);
    const { seat, hand } = this.hand()!;
    switch (action) {
      case 'hit': {
        hand.cards.push(this.draw());
        const t = handValue(hand.cards).total;
        if (t >= 21) hand.done = true;
        break;
      }
      case 'stand':
        hand.done = true;
        break;
      case 'double':
        hand.bet *= 2;
        hand.doubled = true;
        hand.cards.push(this.draw());
        hand.done = true;
        break;
      case 'split': {
        const [a, b] = hand.cards;
        const aces = a.r === 'A';
        const first: BjHand = { cards: [a, this.draw()], bet: hand.bet, doubled: false, fromSplit: true, done: aces };
        const second: BjHand = { cards: [b, this.draw()], bet: hand.bet, doubled: false, fromSplit: true, done: aces };
        for (const h of [first, second]) if (handValue(h.cards).total === 21) h.done = true;
        seat.hands = [first, second];
        this.turn!.hand = 0;
        break;
      }
    }
    this.advance();
  }

  /** Move the turn to the next unfinished hand, or hand over to the dealer. */
  private advance(): void {
    for (let s = 0; s < this.seats.length; s++) {
      for (let h = 0; h < this.seats[s].hands.length; h++) {
        if (!this.seats[s].hands[h].done) {
          this.turn = { seat: s, hand: h };
          return;
        }
      }
    }
    this.turn = null;
    this.phase = 'dealer';
    this.holeRevealed = true;
    if (!this.dealerNeedsToPlay()) this.finish();
  }

  /** Dealer only draws if some hand is still live (not bust and not a natural). */
  private dealerNeedsToPlay(): boolean {
    return this.seats.some((s) => s.hands.some((h) => handValue(h.cards).total <= 21 && !isNatural(h)));
  }

  /** One dealer step: draw a card if required. Returns false once the round is finished. */
  dealerStep(): boolean {
    if (this.phase !== 'dealer') return false;
    if (dealerShouldDraw(this.dealer)) {
      this.dealer.push(this.draw());
      if (!dealerShouldDraw(this.dealer)) this.finish();
      return true;
    }
    this.finish();
    return false;
  }

  /** Run the dealer to completion (tests and fast paths). */
  playDealer(): void {
    while (this.phase === 'dealer') this.dealerStep();
  }

  private finish(): void {
    this.phase = 'done';
    this.turn = null;
    this.holeRevealed = true;
    for (const s of this.seats) {
      for (const h of s.hands) {
        const r = settleHand(h, this.dealer);
        h.outcome = r.outcome;
        h.payout = r.payout;
        h.done = true;
      }
    }
  }

  /** Per-player totals once done: stake committed and chips returned. */
  results(): { playerId: string; staked: number; payout: number; hands: BjHand[] }[] {
    if (this.phase !== 'done') throw new Error('round not finished');
    return this.seats.map((s) => ({
      playerId: s.playerId,
      staked: s.hands.reduce((a, h) => a + h.bet, 0),
      payout: s.hands.reduce((a, h) => a + (h.payout ?? 0), 0),
      hands: s.hands,
    }));
  }
}
