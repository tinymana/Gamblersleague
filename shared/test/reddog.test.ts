import { describe, expect, it } from 'vitest';
import { opening, rdPayout } from '../src/reddog.js';
import type { Card } from '../src/cards.js';

const c = (r: string): Card => ({ r, s: 'spades' }) as unknown as Card;
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

describe('Red Dog', () => {
  it('reads the opening: consecutive, pair, spread', () => {
    expect(opening(c('7'), c('8'))).toEqual({ kind: 'consecutive' });
    expect(opening(c('Q'), c('Q'))).toEqual({ kind: 'pair' });
    expect(opening(c('2'), c('A'))).toEqual({ kind: 'spread', spread: 11 });
    expect(opening(c('9'), c('J'))).toEqual({ kind: 'spread', spread: 1 });
  });

  it('pays by spread on ante plus raise, trips 11:1, pushes otherwise', () => {
    expect(rdPayout([c('9'), c('J'), c('10')], 10, 10)).toBe(120); // spread 1: 5:1 on 20
    expect(rdPayout([c('4'), c('8'), c('5')], 10, 0)).toBe(30); // spread 3: 2:1
    expect(rdPayout([c('2'), c('A'), c('K')], 10, 10)).toBe(40); // 4+: even money
    expect(rdPayout([c('2'), c('A'), c('A')], 10, 10)).toBe(0); // matching an end card loses
    expect(rdPayout([c('5'), c('6')], 10, 0)).toBe(10); // consecutive: push
    expect(rdPayout([c('K'), c('K'), c('K')], 10, 0)).toBe(120);
    expect(rdPayout([c('K'), c('K'), c('2')], 10, 0)).toBe(10);
  });

  it('house edge near the published 2–4% with sensible raising (raise on a spread of 7+)', () => {
    let ret = 0, staked = 0;
    for (const a of RANKS) for (const b of RANKS) for (const t of RANKS) {
      const o = opening(c(a), c(b));
      const raise = o.kind === 'spread' && o.spread >= 7 ? 1 : 0;
      ret += rdPayout([c(a), c(b), c(t)], 1, raise);
      staked += 1 + raise;
    }
    const edge = 1 - ret / staked;
    expect(edge).toBeGreaterThan(0.02);
    expect(edge).toBeLessThan(0.05);
  });
});
