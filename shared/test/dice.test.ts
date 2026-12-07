import { describe, expect, it } from 'vitest';
import { POINTS, nextPoint, oddsWin, placeWin, resolveCraps, sicBoPayout, validSicBo, type CrapsBet, type SicBoBet } from '../src/dice.js';

const W = (bet: CrapsBet, amount = 10, point: number | null = null, odds = 0) => ({ bet, amount, point, odds });
const ALL2 = [1, 2, 3, 4, 5, 6].flatMap((a) => [1, 2, 3, 4, 5, 6].map((b) => [a, b] as const));

/** Exact expected return of a line bet played to resolution (enumerating every roll). */
function lineReturn(bet: 'pass' | 'dont_pass'): number {
  let total = 0;
  for (const [a, b] of ALL2) {
    const r = resolveCraps(W(bet), a, b, null);
    if (r.kind === 'win') total += r.payout / 36;
    else if (r.kind === 'push') total += 10 / 36;
    else if (r.kind === 'stay') {
      const pt = a + b;
      // From here only the point or a 7 decides it.
      const win = ALL2.filter(([x, y]) => x + y === pt).length, lose = 6;
      const pWin = bet === 'pass' ? win / (win + lose) : lose / (win + lose);
      total += (pWin * 20) / 36;
    }
  }
  return total / 10;
}

describe('craps', () => {
  it('Pass and Don’t Pass return their textbook rates (98.59% and 98.64%)', () => {
    expect(lineReturn('pass')).toBeCloseTo(1 - 0.01414, 4);
    expect(lineReturn('dont_pass')).toBeCloseTo(1 - 0.01364, 4);
  });

  it('come-out: 7/11 win the line, 2/3/12 lose, 12 pushes Don’t Pass, points stay', () => {
    expect(resolveCraps(W('pass'), 3, 4, null)).toEqual({ kind: 'win', payout: 20 });
    expect(resolveCraps(W('pass'), 1, 1, null)).toEqual({ kind: 'lose' });
    expect(resolveCraps(W('dont_pass'), 6, 6, null)).toEqual({ kind: 'push' });
    expect(resolveCraps(W('dont_pass'), 1, 2, null)).toEqual({ kind: 'win', payout: 20 });
    expect(resolveCraps(W('pass'), 2, 4, null)).toEqual({ kind: 'stay' });
    expect(resolveCraps(W('come'), 2, 4, 8)).toEqual({ kind: 'stay', moveTo: 6 });
  });

  it('true odds behind a point pay with no edge, rounding down', () => {
    expect(resolveCraps(W('pass', 10, null, 30), 2, 2, 4)).toEqual({ kind: 'win', payout: 20 + 30 + 60 });
    expect(resolveCraps(W('pass', 10, null, 20), 4, 5, 9)).toEqual({ kind: 'win', payout: 20 + 20 + 30 });
    expect(resolveCraps(W('pass', 10, null, 25), 3, 3, 6)).toEqual({ kind: 'win', payout: 20 + 25 + 30 });
    expect(resolveCraps(W('dont_pass', 10, null, 30), 3, 4, 6)).toEqual({ kind: 'win', payout: 20 + 30 + 25 });
    expect(oddsWin(5, 15, false)).toBe(22); // 3:2 on 15 is 22.5, rounded down
    expect(resolveCraps(W('pass', 10, null, 30), 3, 4, 6)).toEqual({ kind: 'lose' });
  });

  it('come odds are off on the come-out roll: returned, never paid or lost', () => {
    expect(resolveCraps(W('come', 10, 6, 20), 3, 4, null)).toEqual({ kind: 'win', payout: 20 }); // flat lost, odds back
    expect(resolveCraps(W('come', 10, 6, 20), 3, 3, null)).toEqual({ kind: 'win', payout: 40 }); // flat wins, odds back
    expect(resolveCraps(W('dont_come', 10, 6, 20), 3, 3, null)).toEqual({ kind: 'win', payout: 20 }); // flat lost, odds back
  });

  it('place bets and hardways are off on the come-out and ride until they win or lose', () => {
    expect(resolveCraps(W('point_6', 12), 3, 3, null)).toEqual({ kind: 'stay' });
    expect(resolveCraps(W('point_6', 12), 2, 4, 8)).toEqual({ kind: 'win', payout: 12 + placeWin(6, 12) });
    expect(placeWin(6, 12)).toBe(14);
    expect(resolveCraps(W('hard_8'), 4, 4, 5)).toEqual({ kind: 'win', payout: 100 });
    expect(resolveCraps(W('hard_8'), 3, 5, 5)).toEqual({ kind: 'lose' });
    expect(resolveCraps(W('hard_8'), 3, 4, 5)).toEqual({ kind: 'lose' });
    expect(resolveCraps(W('hard_8'), 1, 2, 5)).toEqual({ kind: 'stay' });
  });

  it('one-roll bets: field, any seven, any craps, horn, C & E', () => {
    expect(resolveCraps(W('field'), 1, 1, 6)).toEqual({ kind: 'win', payout: 30 });
    expect(resolveCraps(W('field'), 2, 3, 6)).toEqual({ kind: 'lose' });
    expect(resolveCraps(W('any_seven'), 1, 6, 6)).toEqual({ kind: 'win', payout: 50 });
    expect(resolveCraps(W('horn', 8), 6, 6, null)).toEqual({ kind: 'win', payout: 8 + 54 });
    expect(resolveCraps(W('c_and_e'), 5, 6, null)).toEqual({ kind: 'win', payout: 80 });
    expect(resolveCraps(W('horn_11'), 5, 6, null)).toEqual({ kind: 'win', payout: 160 });
  });

  it('the point is set on 4–10, cleared when made or on a seven', () => {
    for (const p of POINTS) expect(nextPoint(null, p)).toBe(p);
    expect(nextPoint(null, 7)).toBeNull();
    expect(nextPoint(6, 6)).toBeNull();
    expect(nextPoint(6, 7)).toBeNull();
    expect(nextPoint(6, 9)).toBe(6);
  });
});

describe('sic bo', () => {
  const ALL3 = [1, 2, 3, 4, 5, 6].flatMap((a) => [1, 2, 3, 4, 5, 6].flatMap((b) => [1, 2, 3, 4, 5, 6].map((c) => [a, b, c])));
  const rtp = (bet: SicBoBet) => ALL3.reduce((a, d) => a + sicBoPayout(bet, 1, d), 0) / 216;

  it('every bet returns less than it takes, and Small/Big lose on triples (97.2%)', () => {
    expect(rtp('small')).toBeCloseTo(0.9722, 4);
    expect(rtp('big')).toBeCloseTo(0.9722, 4);
    expect(sicBoPayout('small', 10, [2, 2, 2])).toBe(0);
    for (let n = 4; n <= 17; n++) expect(rtp(`total_${n}`)).toBeLessThan(1);
    for (let n = 1; n <= 6; n++) expect(rtp(`single_${n}`)).toBeCloseTo(0.9213, 3);
  });

  it('singles pay per matching die', () => {
    expect(sicBoPayout('single_5', 10, [5, 5, 1])).toBe(30);
    expect(sicBoPayout('single_5', 10, [5, 5, 5])).toBe(40);
    expect(sicBoPayout('single_5', 10, [1, 2, 3])).toBe(0);
  });

  it('accepts only the felt’s spots', () => {
    for (const ok of ['small', 'big', 'total_4', 'total_17', 'single_1', 'single_6']) expect(validSicBo(ok)).toBe(true);
    for (const bad of ['total_3', 'total_18', 'single_0', 'single_7', 'triple', '']) expect(validSicBo(bad)).toBe(false);
  });
});
