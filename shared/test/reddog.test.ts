import { describe, expect, it } from 'vitest';
import { RD_PAY, rdOutcome, rdPayout, rdSpread, winningRanks } from '../src/reddog.js';
import { freshShoe, shuffle, type Card } from '../src/cards.js';

const c = (r: string): Card => ({ r, s: 'spades' }) as unknown as Card;

describe('Red Dog (Inside / Outside)', () => {
  it('only deals hands with room both inside and outside', () => {
    expect(rdSpread(c('7'), c('8'))).toBeNull(); // back to back
    expect(rdSpread(c('Q'), c('Q'))).toBeNull(); // pair
    expect(rdSpread(c('2'), c('A'))).toBeNull(); // deuce-ace: nothing outside
    expect(rdSpread(c('5'), c('9'))).toBe(3);
    expect(rdSpread(c('A'), c('3'))).toBe(10);
    expect(winningRanks(3, 'inside')).toBe(3);
    expect(winningRanks(3, 'outside')).toBe(8);
  });

  it('settles inside, outside and on the post', () => {
    const hand = (x: string) => [c('5'), c('9'), c(x)];
    expect(rdOutcome(hand('7'))).toBe('inside');
    expect(rdOutcome(hand('K'))).toBe('outside');
    expect(rdOutcome(hand('3'))).toBe('outside');
    expect(rdOutcome(hand('9'))).toBe('post');
    // Spread 3: inside wins on 3 ranks (3:1), outside on 8 (1:2).
    expect(rdPayout(hand('7'), 'inside', 10)).toBe(40);
    expect(rdPayout(hand('7'), 'outside', 10)).toBe(0);
    expect(rdPayout(hand('K'), 'outside', 10)).toBe(15);
    expect(rdPayout(hand('5'), 'inside', 10)).toBe(0);
    expect(rdPayout(hand('5'), 'outside', 10)).toBe(0);
  });

  it('every bet keeps a house edge (6 decks, exact count)', () => {
    for (let s = 1; s <= 10; s++) {
      for (const side of ['inside', 'outside'] as const) {
        const n = winningRanks(s, side);
        const [a, b] = RD_PAY[n];
        const p = (24 * n) / 310; // the two showing cards are out of the shoe; neither end wins
        const ret = p * (1 + a / b);
        expect(ret, `spread ${s} ${side}`).toBeLessThan(0.98);
        expect(ret, `spread ${s} ${side}`).toBeGreaterThan(0.9);
      }
    }
  });

  it('a simulated shoe returns about what the pay table says', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    let shoe = shuffle(freshShoe(6), rnd);
    let bet = 0, back = 0;
    for (let i = 0; i < 60_000; i++) {
      if (shoe.length < 40) shoe = shuffle(freshShoe(6), rnd);
      let x = shoe.pop()!, y = shoe.pop()!;
      while (rdSpread(x, y) == null) { x = shoe.pop()!; y = shoe.pop()!; if (shoe.length < 10) shoe = shuffle(freshShoe(6), rnd); }
      const hand = [x, y, shoe.pop()!];
      for (const side of ['inside', 'outside'] as const) { bet += 10; back += rdPayout(hand, side, 10); }
    }
    expect(back / bet).toBeGreaterThan(0.9);
    expect(back / bet).toBeLessThan(0.98);
  });
});
