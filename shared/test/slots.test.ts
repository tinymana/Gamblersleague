import { describe, expect, it } from 'vitest';
import { seededRng } from '../src/cards.js';
import { PAYLINES, SLOTS, STRIPS, evaluateSpin, jackpotShare, spinPayout, spinStops, type SlotSymbol } from '../src/slots.js';

/** Stops that put the given symbol on the middle row of each reel. */
function stopsFor(middle: SlotSymbol[]): number[] {
  return middle.map((s, r) => {
    const i = STRIPS[r].indexOf(s);
    if (i < 0) throw new Error(`${s} is not on reel ${r + 1}`);
    return (i - 1 + STRIPS[r].length) % STRIPS[r].length;
  });
}

describe('slots', () => {
  it('every strip has 32 stops and ten paylines cover all three rows', () => {
    expect(STRIPS.every((s) => s.length === 32)).toBe(true);
    expect(PAYLINES).toHaveLength(10);
    expect(new Set(PAYLINES.flat())).toEqual(new Set([0, 1, 2]));
  });

  it('pays left to right with wilds standing in, but never for crowns', () => {
    const sevens = evaluateSpin(stopsFor(['ruby-seven', 'holo-wild', 'ruby-seven', 'spade-shield', 'chrome-cherries']));
    const mid = sevens.lines.find((w) => w.line === 0)!;
    expect(mid).toMatchObject({ symbol: 'ruby-seven', count: 3, pays: 50 });
    const crowns = evaluateSpin(stopsFor(['jackpot-crown', 'holo-wild', 'jackpot-crown', 'jackpot-crown', 'jackpot-crown']));
    expect(crowns.jackpot).toBe(false); // a wild can't make the jackpot
    const jackpot = evaluateSpin(stopsFor(['jackpot-crown', 'jackpot-crown', 'jackpot-crown', 'jackpot-crown', 'jackpot-crown']));
    expect(jackpot.jackpot).toBe(true);
  });

  it('GL Chips pay anywhere as a scatter; payouts are whole chips', () => {
    const o = evaluateSpin(stopsFor(['gl-chip', 'gl-chip', 'gl-chip', 'spade-shield', 'chrome-cherries']));
    expect(o.scatter.count).toBeGreaterThanOrEqual(3);
    expect(o.scatter.pays).toBeGreaterThanOrEqual(2);
    expect(Number.isInteger(spinPayout(o, 10))).toBe(true);
    expect(jackpotShare(10)).toBe(0.1);
    expect(jackpotShare(200)).toBe(1);
  });

  it('returns about 92–94% before the jackpot over a million spins, with the jackpot rare', () => {
    const rng = seededRng(2026);
    const N = 1_000_000;
    let paid = 0, jackpots = 0, hits = 0;
    for (let i = 0; i < N; i++) {
      const o = evaluateSpin(spinStops(rng));
      const pay = spinPayout(o, 100);
      paid += pay;
      if (pay > 0) hits++;
      if (o.jackpot) jackpots++;
    }
    const rtp = paid / (N * 100);
    console.log(`RTP ${(rtp * 100).toFixed(2)}% · hit rate ${(hits / N * 100).toFixed(1)}% · jackpots ${jackpots} (1 in ${Math.round(N / Math.max(1, jackpots))})`);
    expect(rtp).toBeGreaterThan(0.9);
    expect(rtp).toBeLessThan(0.95);
    expect(jackpots).toBeGreaterThan(5);
    expect(jackpots).toBeLessThan(200);
    // With the 2% jackpot slice the player return stays under 100%.
    expect(rtp + SLOTS.jackpotRate).toBeLessThan(0.98);
  }, 300_000);
});
