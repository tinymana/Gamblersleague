import { describe, expect, it } from 'vitest';
import { betPayout, colorOf, payoutMultiple, validateBet, WHEEL_ORDER } from '../src/roulette.js';

const ok = (kind: string, nums: number[] = []) => {
  const v = validateBet(kind, nums);
  if (!v.ok) throw new Error(v.error);
  return v.bet;
};

describe('roulette', () => {
  it('wheel has 37 pockets once each', () => {
    expect(new Set(WHEEL_ORDER).size).toBe(37);
    expect(colorOf(0)).toBe('green');
    expect(colorOf(32)).toBe('red');
    expect(colorOf(15)).toBe('black');
  });
  it('validates inside bets against the layout', () => {
    expect(validateBet('split', [1, 2]).ok).toBe(true);
    expect(validateBet('split', [3, 4]).ok).toBe(false); // across the row edge
    expect(validateBet('split', [2, 5]).ok).toBe(true);
    expect(validateBet('split', [0, 2]).ok).toBe(true);
    expect(validateBet('street', [4, 5, 6]).ok).toBe(true);
    expect(validateBet('street', [5, 6, 7]).ok).toBe(false);
    expect(validateBet('corner', [1, 2, 4, 5]).ok).toBe(true);
    expect(validateBet('corner', [2, 3, 5, 6]).ok).toBe(true);
    expect(validateBet('corner', [3, 4, 6, 7]).ok).toBe(false);
    expect(validateBet('six-line', [31, 32, 33, 34, 35, 36]).ok).toBe(true);
    expect(validateBet('straight', [37]).ok).toBe(false);
    expect(validateBet('straight', [1, 2]).ok).toBe(false);
    expect(validateBet('nonsense', [1]).ok).toBe(false);
  });
  it('pays standard single-zero odds', () => {
    expect(payoutMultiple('straight')).toBe(35);
    expect(payoutMultiple('split')).toBe(17);
    expect(payoutMultiple('street')).toBe(11);
    expect(payoutMultiple('trio')).toBe(11);
    expect(payoutMultiple('corner')).toBe(8);
    expect(payoutMultiple('first-four')).toBe(8);
    expect(payoutMultiple('six-line')).toBe(5);
    expect(payoutMultiple('dozen-2')).toBe(2);
    expect(payoutMultiple('red')).toBe(1);
    expect(betPayout(ok('straight', [17]), 10, 17)).toBe(360);
    expect(betPayout(ok('red'), 10, 1)).toBe(20);
    expect(betPayout(ok('red'), 10, 0)).toBe(0);
    expect(betPayout(ok('column-3'), 10, 36)).toBe(30);
    expect(betPayout(ok('low'), 10, 19)).toBe(0);
  });
});
