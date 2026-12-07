import { describe, expect, it } from 'vitest';
import { c } from '../src/cards.js';
import { compareHands, CAT } from '../src/poker.js';
import { bestWild, evaluateLow5, exposedNatural, omahaLow, partial } from '../src/handRank.js';

const cs = (s: string) => s.split(' ').map(c);
const low = (s: string) => evaluateLow5(cs(s));

describe('ace-to-five low (Omaha Low)', () => {
  it('a suited wheel is the best low: straights and flushes are ignored', () => {
    expect(low('Ah 2h 3h 4h 5h').name).toMatch(/Wheel/);
    expect(compareHands(low('Ah 2h 3h 4h 5h'), low('Ac 2d 3s 4h 6c'))).toBeGreaterThan(0);
  });
  it('compares highest card first, taking the lower rank at the first difference', () => {
    expect(compareHands(low('8c 5d 4h 3s 2c'), low('8d 6c 3h 2s Ac'))).toBeGreaterThan(0); // 8-5 beats 8-6
    expect(compareHands(low('7c 6d 4h 3s 2c'), low('8d 3c 2h As 4c'))).toBeGreaterThan(0); // 7 beats 8
    expect(compareHands(low('9c 6d 4h 3s 2c'), low('9d 6c 4s 3h 2d'))).toBe(0); // exact tie
  });
  it('an unpaired king-high low beats a pair of aces; pairs rank by pair then kickers', () => {
    expect(compareHands(low('Kc Qd Jh 9s 8c'), low('Ac Ad 2h 3s 4c'))).toBeGreaterThan(0);
    expect(compareHands(low('2c 2d 5h 4s 3c'), low('3c 3d Ah 2s 4c'))).toBeGreaterThan(0); // pair of 2s beats pair of 3s
    expect(compareHands(low('Ac Ad 2h 3s 4c'), low('Ac Ad 2h 3s 5c'))).toBeGreaterThan(0); // same pair, lower kickers
  });
  it('Omaha Low uses exactly two hole cards and three board cards', () => {
    // Board A-2-3-4-5: playing the board alone isn't allowed.
    const board = cs('Ah 2h 3h 4h 5h');
    expect(omahaLow(cs('Kc Kd Qs Qc'), board).name).not.toMatch(/Wheel/);
    // Three hole cards can't be used: A-2-3 in hand with a 4-5 board is no wheel.
    expect(omahaLow(cs('As 2s 3s Kd'), cs('4c 5d Qh Jc Ts'.replace('Ts', '10s'))).name).not.toMatch(/Wheel/);
    // Two hole + three board makes the suited wheel.
    expect(omahaLow(cs('Ah 2h Kc Kd'), cs('3h 4h 5h Qc Jd')).name).toMatch(/Wheel/);
  });
  it('a nine-high low can win, and a paired hand wins when the board forces pairs', () => {
    const board = cs('9c 9d 9h Kc Ks');
    const a = omahaLow(cs('2c 3d Qh Jd'), board); // must play at least a pair of nines or kings
    const b = omahaLow(cs('4c 5d Qs Jc'), board);
    expect(a.cat).toBeLessThan(5); // paired
    expect(compareHands(a, b)).toBeGreaterThan(0);
    const nine = omahaLow(cs('2c 3d Kh Kd'), cs('9s 7c 5h Qc Jd'));
    expect(nine.name).toBe('Nine-Seven low');
  });
});

describe('wild cards', () => {
  const queens = (x: { r: string }) => x.r === 'Q';
  const baseball = (x: { r: string }) => x.r === '3' || x.r === '9';
  it('five of a kind beats a straight flush', () => {
    const five = bestWild(cs('Kc Kd Kh Ks Qc 2d 7h'), queens);
    expect(five.cat).toBe(CAT.FIVE_KIND);
    const sf = bestWild(cs('9h 10h Jh Kh Ah 2c 3d'), queens);
    expect(sf.cat).toBe(CAT.FLUSH); // no queen: natural flush, not a straight flush
    expect(compareHands(five, bestWild(cs('9h 10h Jh Qh Kh 2c 4d'), () => false))).toBeGreaterThan(0);
  });
  it('wilds make the best hand with distinct cards, and identical hands tie whatever the wild count', () => {
    expect(bestWild(cs('Ah Kh Qc 2c 7d 8s 4d'), queens).name).toMatch(/Ace/); // pair of aces
    expect(bestWild(cs('10h Jh Kh Ah Qd 2c 3d'), queens).name).toBe('Royal flush');
    expect(bestWild(cs('10h Jh Qd Ah 2c 3d 5s'), queens).name).toBe('Straight, Five high'); // wild fills the wheel's four
    expect(bestWild(cs('Ah Ad Ac 9s 2c 4d 5h'), baseball).cat).toBe(CAT.QUADS); // nine is wild
    const a = bestWild(cs('Kc Kd Kh 3s 2c 7d 8h'), baseball); // four kings via a wild 3
    const b = bestWild(cs('Kc Kd Kh Ks 2c 7d 8h'), () => false); // natural four kings
    expect(a.cat).toBe(CAT.QUADS);
    expect(compareHands(a, b)).toBe(0);
  });
});

describe('exposed cards', () => {
  it('stud boards compare pairs and trips with up to four cards, ace high, no wilds', () => {
    expect(compareHands(exposedNatural(cs('Qc Qd')), exposedNatural(cs('Ac Kd')))).toBeGreaterThan(0);
    expect(compareHands(exposedNatural(cs('Ac Kd 2c')), exposedNatural(cs('Ac Kd')))).toBeGreaterThan(0); // a kicker beats a missing kicker
    expect(exposedNatural(cs('Qc Qd Qh')).name).toBe('Three Queens');
  });
  it('Midnight Baseball reveals count wilds as soon as they can make a pair', () => {
    const wild = (x: { r: string }) => x.r === '3' || x.r === '9';
    expect(partial(cs('5c 3d'), wild).name).toBe('Pair of Fives');
    expect(compareHands(partial(cs('5c 7d'), wild), partial(cs('Jc'), wild))).toBeLessThan(0); // 7-high loses to a jack
    expect(compareHands(partial(cs('5c 7d 5h'), wild), partial(cs('Jc'), wild))).toBeGreaterThan(0); // pair of fives leads
  });
});

describe('wild evaluator against brute force', () => {
  it('matches trying every card for every wild (300 random seven-card hands, one or two wilds)', async () => {
    const { freshDeck, seededRng, shuffle } = await import('../src/cards.js');
    const { evaluate5 } = await import('../src/poker.js');
    const rng = seededRng(5);
    const deck = freshDeck();
    const isWild = (x: { r: string }) => x.r === '3' || x.r === '9';
    let checked = 0;
    for (let t = 0; t < 2000 && checked < 300; t++) {
      const hand = shuffle(deck, rng).slice(0, 7);
      const W = hand.filter(isWild).length;
      if (W < 1 || W > 2) continue;
      checked++;
      let best: ReturnType<typeof evaluate5> | null = null;
      const idx = [0, 1, 2, 3, 4, 5, 6];
      const fives: number[][] = [];
      for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) fives.push(idx.filter((i) => i !== a && i !== b));
      for (const f of fives) {
        const cards = f.map((i) => hand[i]);
        const nat = cards.filter((x) => !isWild(x));
        const w = cards.length - nat.length;
        const key = (x: { r: string; s: string }) => x.r + x.s;
        const subs = (k: number, acc: typeof deck): void => {
          if (k === 0) {
            const v = evaluate5([...nat, ...acc]);
            if (!best || compareHands(v, best) > 0) best = v;
            return;
          }
          for (const d of deck) if (![...nat, ...acc].some((x) => key(x) === key(d))) subs(k - 1, [...acc, d]);
        };
        subs(w, []);
        // Five of a kind is allowed even though it needs a repeated card.
        const ranks = new Set(nat.map((x) => x.r));
        if (w > 0 && ranks.size === 1 && nat.length + w === 5) {
          const r = [...ranks][0];
          const v = evaluate5(Array.from({ length: 5 }, () => ({ r, s: 'spades' }) as never));
          if (compareHands(v, best!) > 0) best = v;
        }
      }
      const mine = bestWild(hand, isWild);
      expect(compareHands(mine, best!), `${hand.map((x) => x.r + x.s[0]).join(' ')}: ${mine.name} vs ${best!.name}`).toBe(0);
    }
    expect(checked).toBe(300);
  }, 120_000);
});
