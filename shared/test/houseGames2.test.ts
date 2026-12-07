import { describe, expect, it } from 'vitest';
import { c, seededRng, shuffle } from '../src/cards.js';
import { settleWar, warShoe } from '../src/war.js';
import { VP_COINS, vpAutoHold, vpLine, vpPayout } from '../src/videopoker.js';
import { THREE_CARD_DRAW, dealerSwap, settleStud } from '../src/stud.js';

const cards = (s: string) => s.split(' ').map(c);

describe('Casino War', () => {
  it('higher card wins even money; the tie bet pays 10:1 only on a tie', () => {
    expect(settleWar({ bet: 10, tie: 0 }, c('Kh'), c('9s'), null)).toMatchObject({ outcome: 'win', staked: 10, payout: 20 });
    expect(settleWar({ bet: 10, tie: 5 }, c('2h'), c('As'), null)).toMatchObject({ outcome: 'lose', staked: 15, payout: 0 });
    expect(settleWar({ bet: 10, tie: 5 }, c('7h'), c('7s'), { go: false })).toMatchObject({ outcome: 'surrender', staked: 15, payout: 55 + 5 });
  });
  it('war: win pays the raise and pushes the bet; a tie in the war pays both; losing loses both', () => {
    expect(settleWar({ bet: 10, tie: 0 }, c('Qh'), c('Qs'), { go: true, player: c('5d'), dealer: c('3c') })).toMatchObject({ outcome: 'war-win', staked: 20, payout: 30 });
    expect(settleWar({ bet: 10, tie: 0 }, c('Qh'), c('Qs'), { go: true, player: c('9d'), dealer: c('9c') })).toMatchObject({ outcome: 'war-tie', staked: 20, payout: 40 });
    expect(settleWar({ bet: 10, tie: 0 }, c('Qh'), c('Qs'), { go: true, player: c('2d'), dealer: c('Kc') })).toMatchObject({ outcome: 'war-lose', staked: 20, payout: 0 });
  });
  it('plays a six-deck shoe, and going to war returns about 97% (house edge near 2.9%)', () => {
    expect(warShoe()).toHaveLength(312);
    const rng = seededRng(4);
    let staked = 0, back = 0;
    for (let k = 0; k < 120_000; k++) {
      const shoe = shuffle(warShoe(), rng);
      const p = shoe.pop()!, d = shoe.pop()!;
      shoe.pop(); shoe.pop(); shoe.pop();
      const r = settleWar({ bet: 2, tie: 0 }, p, d, { go: true, player: shoe.pop()!, dealer: shoe.pop()! });
      staked += 2; back += r.payout - (r.staked - 2); // edge per original bet
    }
    const edge = (staked - back) / staked;
    expect(edge).toBeGreaterThan(0.015);
    expect(edge).toBeLessThan(0.045);
  });
});

describe('Jacks or Better', () => {
  it('names the pay lines', () => {
    expect(vpLine(cards('As Ks Qs Js 10s'))).toBe('royal');
    expect(vpLine(cards('9s Ks Qs Js 10s'))).toBe('straight-flush');
    expect(vpLine(cards('Jh Jd 4c 7s 9h'))).toBe('jacks');
    expect(vpLine(cards('10h 10d 4c 7s 9h'))).toBeNull(); // tens don't pay
    expect(vpLine(cards('2h 2d 4c 4s 9h'))).toBe('two-pair');
  });
  it('pays per coin, with the royal bonus at five coins', () => {
    expect(vpPayout(cards('As Ks Qs Js 10s'), VP_COINS, 1).payout).toBe(4000);
    expect(vpPayout(cards('As Ks Qs Js 10s'), 4, 1).payout).toBe(1000);
    expect(vpPayout(cards('Kh Kd Ks 7s 7h'), 5, 25).payout).toBe(9 * 5 * 25);
    expect(vpPayout(cards('Jh Jd 4c 7s 9h'), 1, 5).payout).toBe(5); // jacks give the bet back
  });
  it('the timeout hold keeps what a sensible player would', () => {
    expect(vpAutoHold(cards('2h 3h 4h 5h 6h'))).toEqual([0, 1, 2, 3, 4]);
    expect(vpAutoHold(cards('Jh Jd 4c 7s 9h'))).toEqual([0, 1]);
    expect(vpAutoHold(cards('Ah 7h 4h 2h Kc'))).toEqual([0, 1, 2, 3]);
    expect(vpAutoHold(cards('Ah Qd 4c 7s 9h'))).toEqual([0, 1]);
  });
});

describe('Three Card Draw', () => {
  it('the dealer keeps a pair and otherwise swaps the lowest card', () => {
    expect(dealerSwap(cards('9h 9d 2c'))).toBe(-1);
    expect(dealerSwap(cards('Kh 4d 9c'))).toBe(1);
  });
  it('the dealer not qualifying pushes the ante and the play; the ante bonus still pays', () => {
    const r = settleStud(THREE_CARD_DRAW, { ante: 10, side: 0 }, true, cards('Kh Kd Ks'), cards('9c 7d 2h'));
    expect(r.outcome).toBe('no-qualify');
    expect(r.payout).toBe(10 + 10 + 40); // ante and play back, trips bonus 4:1
    const w = settleStud(THREE_CARD_DRAW, { ante: 10, side: 0 }, true, cards('Ah Ad 3s'), cards('Qc 7d 2h'));
    expect(w).toMatchObject({ outcome: 'win', payout: 40 });
  });
});
