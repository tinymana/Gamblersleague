import { describe, expect, it } from 'vitest';
import { c, type Card } from '../src/cards.js';
import { CAT, CAT3, bestOf, compareHands, evaluate3, evaluate5, evaluate5Joker, type PokerCard } from '../src/poker.js';
import { CARIBBEAN, THREE_CARD, settleStud } from '../src/stud.js';
import { bacPayout, bacTotal, bankerDraws, playCoup } from '../src/baccarat.js';
import { evaluateLow, houseWay, isLegal, settingFrom, settlePaiGow } from '../src/paigow.js';

const H = (s: string) => s.split(' ').map(c);
const J: PokerCard = { joker: true };
const stack = (cards: Card[]) => () => { const x = cards.shift(); if (!x) throw new Error('empty'); return x; };

describe('five-card evaluator', () => {
  it('ranks every category', () => {
    expect(evaluate5(H('As Ks Qs Js 10s')).name).toBe('Royal flush');
    expect(evaluate5(H('9h 8h 7h 6h 5h')).cat).toBe(CAT.STRAIGHT_FLUSH);
    expect(evaluate5(H('9h 9d 9s 9c 5h')).cat).toBe(CAT.QUADS);
    expect(evaluate5(H('9h 9d 9s 5c 5h')).cat).toBe(CAT.FULL_HOUSE);
    expect(evaluate5(H('2h 9h Jh 4h 5h')).cat).toBe(CAT.FLUSH);
    expect(evaluate5(H('Ah 2d 3s 4c 5h'))).toMatchObject({ cat: CAT.STRAIGHT, ranks: [5] });
    expect(evaluate5(H('10h Jd Qs Kc Ah'))).toMatchObject({ cat: CAT.STRAIGHT, ranks: [14] });
    expect(evaluate5(H('7h 7d 7s Kc 2h')).cat).toBe(CAT.TRIPS);
    expect(evaluate5(H('7h 7d Ks Kc 2h'))).toMatchObject({ cat: CAT.TWO_PAIR, ranks: [13, 7, 2] });
    expect(evaluate5(H('7h 7d Ks Qc 2h')).cat).toBe(CAT.PAIR);
    expect(evaluate5(H('Ah Jd 8s 4c 2h')).cat).toBe(CAT.HIGH);
  });
  it('breaks ties by kickers and finds the best five of seven', () => {
    expect(compareHands(evaluate5(H('Ah Ad Ks 4c 2h')), evaluate5(H('As Ac Qs Jc 10h')))).toBeGreaterThan(0);
    expect(compareHands(evaluate5(H('Ah 2d 3s 4c 5h')), evaluate5(H('2h 3d 4s 5c 6h')))).toBeLessThan(0);
    expect(bestOf(H('2h 3h 9c Kh Ks 4h 5h')).value.cat).toBe(CAT.FLUSH);
  });
  it('joker plays as an ace or completes straights and flushes only', () => {
    expect(evaluate5Joker([...H('As Ad Ah Ac'), J]).cat).toBe(CAT.FIVE_KIND);
    expect(evaluate5Joker([...H('Ks Kd 7h 4c'), J])).toMatchObject({ cat: CAT.PAIR, ranks: [13, 14, 7, 4] });
    expect(evaluate5Joker([...H('9s 8d 7h 6c'), J])).toMatchObject({ cat: CAT.STRAIGHT, ranks: [10] });
    expect(evaluate5Joker([...H('2h 7h Jh 4h'), J])).toMatchObject({ cat: CAT.FLUSH, ranks: [14, 11, 7, 4, 2] });
    // Joker does not make a second pair of a non-ace rank
    expect(evaluate5Joker([...H('Ks Kd 7h 7c'), J])).toMatchObject({ cat: CAT.TWO_PAIR, ranks: [13, 7, 14] });
  });
});

describe('three-card evaluator', () => {
  it('straight beats flush and A-2-3 is the lowest straight', () => {
    expect(evaluate3(H('As Ks Qs')).cat).toBe(CAT3.STRAIGHT_FLUSH);
    expect(evaluate3(H('8h 8d 8s')).cat).toBe(CAT3.TRIPS);
    expect(evaluate3(H('Ah 2d 3s'))).toMatchObject({ cat: CAT3.STRAIGHT, ranks: [3] });
    expect(evaluate3(H('Ah Kd Qs'))).toMatchObject({ cat: CAT3.STRAIGHT, ranks: [14] });
    expect(evaluate3(H('2h 7h Jh')).cat).toBe(CAT3.FLUSH);
    expect(evaluate3(H('Jh Jd 3s'))).toMatchObject({ cat: CAT3.PAIR, ranks: [11, 3] });
  });
});

describe('Caribbean Stud', () => {
  const bets = { ante: 10, side: 0 };
  it('folding loses the ante', () => {
    expect(settleStud(CARIBBEAN, bets, false, H('2h 3d 7s 9c Jh'), H('As Kd 4s 5c 8h'))).toMatchObject({ outcome: 'fold', staked: 10, payout: 0 });
  });
  it('dealer not qualifying pays the ante and pushes the raise', () => {
    expect(settleStud(CARIBBEAN, bets, true, H('2h 3d 7s 9c Jh'), H('As Qd 4s 5c 8h'))).toMatchObject({ outcome: 'no-qualify', staked: 30, payout: 40 });
  });
  it('a winning raise pays the paytable', () => {
    // flush vs dealer pair: ante 1:1 (20) + raise 20 at 5:1 (120)
    expect(settleStud(CARIBBEAN, bets, true, H('2h 7h 9h Jh Kh'), H('As Ad 4s 5c 8h'))).toMatchObject({ outcome: 'win', payout: 140 });
    // royal flush pays 100:1 on the raise
    expect(settleStud(CARIBBEAN, bets, true, H('As Ks Qs Js 10s'), H('Ah Ad 4s 5c 8h')).payout).toBe(20 + 20 * 101);
  });
  it('ties push and losses lose both', () => {
    expect(settleStud(CARIBBEAN, bets, true, H('As Kd 4h 5c 8s'), H('Ah Kc 4s 5d 8h'))).toMatchObject({ outcome: 'push', payout: 30 });
    expect(settleStud(CARIBBEAN, bets, true, H('As Kd 4h 5c 8s'), H('2h 2c 4s 5d 9h'))).toMatchObject({ outcome: 'lose', payout: 0 });
  });
});

describe('Three Card Poker', () => {
  it('pays ante bonus and Pair Plus independently of the dealer', () => {
    // straight vs dealer that doesn't qualify: ante 1:1 + play push + ante bonus 1:1 + pair plus 6:1
    const r = settleStud(THREE_CARD, { ante: 10, side: 5 }, true, H('4h 5d 6s'), H('2c 7d 9h'));
    expect(r.outcome).toBe('no-qualify');
    expect(r.payout).toBe(20 + 10 + 10 + 35);
    expect(r.staked).toBe(25);
  });
  it('Pair Plus still resolves after a fold', () => {
    expect(settleStud(THREE_CARD, { ante: 10, side: 5 }, false, H('Jh Jd 3s'), H('Ac Kd 9h'))).toMatchObject({ outcome: 'fold', payout: 10, staked: 15 });
  });
  it('queen-high qualifies the dealer', () => {
    expect(settleStud(THREE_CARD, { ante: 10, side: 0 }, true, H('Kh 9d 3s'), H('Qc 8d 2h'))).toMatchObject({ outcome: 'win', payout: 40 });
  });
});

describe('Punto Banco', () => {
  it('scores the last digit', () => {
    expect(bacTotal(H('9h 8d'))).toBe(7);
    expect(bacTotal(H('Kh Qd As'))).toBe(1);
  });
  it('follows the banker tableau', () => {
    expect(bankerDraws(3, c('8h'))).toBe(false);
    expect(bankerDraws(3, c('9h'))).toBe(true);
    expect(bankerDraws(4, c('Ah'))).toBe(false);
    expect(bankerDraws(4, c('2h'))).toBe(true);
    expect(bankerDraws(5, c('4h'))).toBe(true);
    expect(bankerDraws(5, c('3h'))).toBe(false);
    expect(bankerDraws(6, c('7h'))).toBe(true);
    expect(bankerDraws(6, null)).toBe(false);
    expect(bankerDraws(5, null)).toBe(true);
    expect(bankerDraws(7, c('6h'))).toBe(false);
  });
  it('plays coups with naturals and third cards', () => {
    // P: 9,10 = 9 natural; B: 2,3
    expect(playCoup(stack(H('9h 2d Kd 3s')))).toMatchObject({ playerTotal: 9, bankerTotal: 5, natural: true, winner: 'player' });
    // P: 2,3 = 5 draws 4 → 9; B: 7,K = 7 stands
    expect(playCoup(stack(H('2h 7d 3d Ks 4c')))).toMatchObject({ playerTotal: 9, bankerTotal: 7, winner: 'player' });
    // P: 10,6 stands; B: 2,3 = 5 draws (player stood) A → 6; tie
    expect(playCoup(stack(H('10h 2d 6d 3s Ac')))).toMatchObject({ playerTotal: 6, bankerTotal: 6, winner: 'tie' });
  });
  it('pays commission on banker and pushes sides on a tie', () => {
    expect(bacPayout('banker', 100, { winner: 'banker' })).toBe(195);
    expect(bacPayout('banker', 10, { winner: 'banker' })).toBe(19);
    expect(bacPayout('player', 100, { winner: 'player' })).toBe(200);
    expect(bacPayout('tie', 10, { winner: 'tie' })).toBe(90);
    expect(bacPayout('player', 10, { winner: 'tie' })).toBe(10);
    expect(bacPayout('banker', 10, { winner: 'player' })).toBe(0);
  });
});

describe('Pai Gow Poker', () => {
  const seven = (s: string): PokerCard[] => s.split(' ').map((x) => (x === 'JK' ? J : c(x)));
  it('low hands rank pairs over high cards, joker as ace', () => {
    expect(evaluateLow([c('2h'), c('2d')]).cat).toBe(1);
    expect(evaluateLow([J, c('Kd')])).toMatchObject({ cat: 0, ranks: [14, 13] });
    expect(evaluateLow([J, c('Ad')]).cat).toBe(1);
  });
  it('rejects fouled settings', () => {
    const cards = seven('Ah Kd 9s 7c 5h 3d 2s');
    expect(isLegal(settingFrom(cards, [0, 1]))).toBe(false); // A-K low, 9 high
    expect(isLegal(settingFrom(cards, [1, 2]))).toBe(true);
  });
  it('house way: no pair keeps the top card high', () => {
    const cards = seven('Ah Kd 9s 7c 5h 3d 2s');
    expect(houseWay(cards)).toEqual([1, 2]);
  });
  it('house way: one pair high, next two low', () => {
    const cards = seven('8h 8d As Qc 5h 3d 2s');
    expect(houseWay(cards).sort()).toEqual([2, 3]);
  });
  it('house way: splits two pairs, or keeps small pairs with an ace', () => {
    const big = seven('Kh Kd 9s 9c 5h 3d 2s');
    expect(houseWay(big).sort()).toEqual([2, 3]);
    const small = seven('6h 6d 4s 4c Ah 9d 2s');
    const sp = settingFrom(small, houseWay(small));
    expect(sp.low.some((x) => 'r' in x && x.r === 'A')).toBe(true);
  });
  it('house way: full house puts the pair low', () => {
    const cards = seven('9h 9d 9s 4c 4h Kd 2s');
    expect(houseWay(cards).sort()).toEqual([3, 4]);
  });
  it('house way always produces a legal setting', () => {
    for (const hand of ['As Ad Ah Ac JK 2d 3s', '2h 2d 2s 2c 7h 9d Js', 'Jh Jd Js Jc 7h 9d As', '9h 8h 7h 6h 2h Kd Ks', 'JK Kd Qs Jc 10h 3d 2s', '5h 5d 4s 4c 3h 3d Ks']) {
      const cards = seven(hand);
      expect(isLegal(settingFrom(cards, houseWay(cards)))).toBe(true);
    }
  });
  it('settles win / push / lose with copies to the dealer', () => {
    const cards = seven('Ah Ad Ks Qc 5h 3d 2s');
    const player = settingFrom(cards, [2, 3]); // high: A A 5 3 2, low: K Q
    const weak = settingFrom(seven('Jh Jd 9s 8c 5c 4d 2d'), [2, 3]); // high J J, low 9 8
    expect(settlePaiGow(player, weak, 100)).toMatchObject({ outcome: 'win', payout: 195 });
    expect(settlePaiGow(weak, player, 100)).toMatchObject({ outcome: 'lose', payout: 0 });
    expect(settlePaiGow(player, player, 100)).toMatchObject({ outcome: 'lose' }); // both copies → dealer
  });
});
