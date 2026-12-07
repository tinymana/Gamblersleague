import { describe, expect, it } from 'vitest';
import { KENO_PAYS, WHEEL_COUNTS, WHEEL_PAYS, WHEEL_SEGMENTS, drawKeno, kenoPayout, validKenoTicket, wheelPayout, type WheelSpot } from '../src/draws.js';

const comb = (n: number, k: number): number => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

describe('keno', () => {
  it('every pick returns 84–95% (exact hypergeometric odds)', () => {
    for (const [k, table] of Object.entries(KENO_PAYS)) {
      const n = Number(k);
      const rtp = Object.entries(table).reduce((a, [h, m]) => a + (m * comb(n, Number(h)) * comb(80 - n, 20 - Number(h))) / comb(80, 20), 0);
      expect(rtp, `pick ${n}`).toBeGreaterThan(0.84);
      expect(rtp, `pick ${n}`).toBeLessThan(0.95);
    }
  });

  it('draws 20 different balls from 1–80', () => {
    let s = 7;
    const rng = (n: number) => (s = (s * 1103515245 + 12345) % 2 ** 31) % n;
    const d = drawKeno(rng);
    expect(d).toHaveLength(20);
    expect(new Set(d).size).toBe(20);
    expect(d.every((n) => n >= 1 && n <= 80)).toBe(true);
  });

  it('pays by hits and validates tickets', () => {
    expect(kenoPayout([1, 2, 3, 4, 5], [1, 2, 3, 4, 9, 10], 10)).toEqual({ hits: 4, payout: 250 });
    expect(kenoPayout([7], [1, 2], 10)).toEqual({ hits: 0, payout: 0 });
    expect(kenoPayout([1], [1], 5)).toEqual({ hits: 1, payout: 17 });
    expect(validKenoTicket([1, 80])).toBe(true);
    expect(validKenoTicket([])).toBe(false);
    expect(validKenoTicket([1, 1])).toBe(false);
    expect(validKenoTicket([0])).toBe(false);
    expect(validKenoTicket([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])).toBe(false);
  });
});

describe('Big Six', () => {
  it('has 54 segments with the real counts, spread around the wheel', () => {
    expect(WHEEL_SEGMENTS).toHaveLength(54);
    for (const [spot, n] of Object.entries(WHEEL_COUNTS)) expect(WHEEL_SEGMENTS.filter((s) => s === spot)).toHaveLength(n);
    for (let i = 0; i < 54; i++) if (WHEEL_SEGMENTS[i] !== 'one') expect(WHEEL_SEGMENTS[(i + 1) % 54]).not.toBe(WHEEL_SEGMENTS[i]);
  });

  it('returns the classic Big Six rates (GL 92.6% down to 77.8% on $5 and $20)', () => {
    const rtp = (spot: WheelSpot) => (WHEEL_COUNTS[spot] * (WHEEL_PAYS[spot] + 1)) / 54;
    expect(rtp('special')).toBeCloseTo(0.926, 3);
    expect(rtp('one')).toBeCloseTo(0.889, 3);
    expect(rtp('five')).toBeCloseTo(0.778, 3);
    expect(wheelPayout('ten', 10, 'ten')).toBe(110);
    expect(wheelPayout('ten', 10, 'one')).toBe(0);
  });
});
