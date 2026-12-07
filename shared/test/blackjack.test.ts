import { describe, expect, it } from 'vitest';
import { BlackjackRound, handValue, isNatural, settleHand, type BjHand } from '../src/blackjack.js';
import { c, type Card } from '../src/cards.js';

const hand = (cards: string[], bet = 10, extra: Partial<BjHand> = {}): BjHand => ({
  cards: cards.map(c), bet, doubled: false, fromSplit: false, done: true, ...extra,
});
/** Card source that deals the listed cards in order. */
const stack = (cards: string[]) => {
  const q: Card[] = cards.map(c);
  return () => { const x = q.shift(); if (!x) throw new Error('stack empty'); return x; };
};

describe('blackjack totals', () => {
  it('counts faces as ten and aces as one or eleven', () => {
    expect(handValue([c('Ks'), c('Qh')])).toEqual({ total: 20, soft: false });
    expect(handValue([c('As'), c('6h')])).toEqual({ total: 17, soft: true });
    expect(handValue([c('As'), c('6h'), c('9c')])).toEqual({ total: 16, soft: false });
    expect(handValue([c('As'), c('Ah'), c('9c')])).toEqual({ total: 21, soft: true });
    expect(handValue([c('As'), c('Ah'), c('Ac'), c('Ad')])).toEqual({ total: 14, soft: true });
    expect(handValue([c('10s'), c('6h'), c('Kd')])).toEqual({ total: 26, soft: false });
  });
  it('a natural is two cards to 21, never after a split', () => {
    expect(isNatural({ cards: [c('As'), c('Jd')], fromSplit: false })).toBe(true);
    expect(isNatural({ cards: [c('As'), c('Jd')], fromSplit: true })).toBe(false);
    expect(isNatural({ cards: [c('7s'), c('7d'), c('7h')], fromSplit: false })).toBe(false);
  });
});

describe('blackjack settlement', () => {
  it('pays 3:2 on a natural, rounding odd chips down', () => {
    expect(settleHand(hand(['As', 'Kd'], 10), [c('9s'), c('8d')])).toEqual({ outcome: 'blackjack', payout: 25 });
    expect(settleHand(hand(['As', 'Kd'], 5), [c('9s'), c('8d')])).toEqual({ outcome: 'blackjack', payout: 12 });
  });
  it('natural against dealer natural pushes', () => {
    expect(settleHand(hand(['As', 'Kd']), [c('Ah'), c('Qc')])).toEqual({ outcome: 'push', payout: 10 });
  });
  it('dealer natural beats a three-card 21', () => {
    expect(settleHand(hand(['7s', '7d', '7c']), [c('Ah'), c('Qc')])).toEqual({ outcome: 'lose', payout: 0 });
  });
  it('equal totals push, higher wins, bust loses even if dealer busts', () => {
    expect(settleHand(hand(['10s', '8d']), [c('9h'), c('9c')])).toEqual({ outcome: 'push', payout: 10 });
    expect(settleHand(hand(['10s', '9d']), [c('9h'), c('9c')])).toEqual({ outcome: 'win', payout: 20 });
    expect(settleHand(hand(['10s', '6d', '9s']), [c('10h'), c('6c'), c('Kc')])).toEqual({ outcome: 'bust', payout: 0 });
    expect(settleHand(hand(['10s', '2d']), [c('10h'), c('6c'), c('Kc')])).toEqual({ outcome: 'win', payout: 20 });
  });
});

describe('blackjack round', () => {
  it('plays a full round: hit, stand, dealer stands on soft 17', () => {
    // deal order: p1, dealer up, p1, dealer hole, then draws
    const r = new BlackjackRound([{ playerId: 'p1', seat: 0, bet: 10 }], stack(['10s', '6h', '4d', 'Ac', '5s']));
    r.start();
    expect(r.phase).toBe('player');
    expect(r.legalActions('p1')).toEqual(['hit', 'stand', 'double']);
    r.act('p1', 'hit'); // 10+4+5 = 19
    r.act('p1', 'stand');
    expect(r.phase).toBe('dealer');
    r.playDealer(); // dealer 6+A = soft 17, stands
    expect(r.dealer.length).toBe(2);
    expect(r.results()).toEqual([expect.objectContaining({ playerId: 'p1', staked: 10, payout: 20 })]);
  });

  it('dealer peek ends the round at once on a dealer blackjack', () => {
    const r = new BlackjackRound([{ playerId: 'p1', seat: 0, bet: 10 }], stack(['9s', 'Ah', '9d', 'Kc']));
    r.start();
    expect(r.phase).toBe('done');
    expect(r.results()[0].payout).toBe(0);
  });

  it('doubles take one card and double the stake', () => {
    const r = new BlackjackRound([{ playerId: 'p1', seat: 0, bet: 10 }], stack(['6s', '9h', '5d', '7c', 'Ks', '10d']));
    r.start();
    expect(r.extraStake('p1', 'double')).toBe(10);
    r.act('p1', 'double'); // 6+5+K = 21
    r.playDealer(); // 9+7 = 16, draws 10 → bust
    const res = r.results()[0];
    expect(res.staked).toBe(20);
    expect(res.payout).toBe(40);
    expect(res.hands[0].cards).toHaveLength(3);
  });

  it('splits a pair into two hands; ace-ten after a split is 21, not blackjack', () => {
    const r = new BlackjackRound([{ playerId: 'p1', seat: 0, bet: 10 }], stack(['As', '9h', 'Ad', '8c', 'Ks', '5d']));
    r.start();
    expect(r.legalActions('p1')).toContain('split');
    r.act('p1', 'split'); // hands: A+K, A+5, both done (split aces)
    expect(r.phase).toBe('dealer');
    r.playDealer(); // 9+8 = 17 stands
    const res = r.results()[0];
    expect(res.staked).toBe(20);
    expect(res.hands.map((h) => h.outcome)).toEqual(['win', 'lose']);
    expect(res.payout).toBe(20);
  });

  it('turn order follows seats and only the acting player may act', () => {
    const r = new BlackjackRound(
      [{ playerId: 'b', seat: 3, bet: 10 }, { playerId: 'a', seat: 1, bet: 10 }],
      stack(['10s', '10h', '5d', '7c', '8d', '9s']),
    );
    r.start();
    expect(r.actingPlayer).toBe('a');
    expect(r.legalActions('b')).toEqual([]);
    expect(() => r.act('b', 'stand')).toThrow();
    r.act('a', 'stand');
    expect(r.actingPlayer).toBe('b');
  });

  it('dealer skips drawing when every hand has busted', () => {
    const r = new BlackjackRound([{ playerId: 'p1', seat: 0, bet: 10 }], stack(['10s', '5h', '6d', '7c', 'Kd']));
    r.start();
    r.act('p1', 'hit'); // 26 bust
    expect(r.phase).toBe('done');
    expect(r.dealer).toHaveLength(2);
  });
});
