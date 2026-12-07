/** Draw and wheel games: keno, bingo and the Big Six Money Wheel. Pure rules. */
import type { Rng } from './cards.js';

// ---- keno ----------------------------------------------------------------------------------

/** Total-return multiples by spots picked → hits. Return-to-player 84–94% (see tests). */
export const KENO_PAYS: Record<number, Record<number, number>> = {
  1: { 1: 3.4 }, 2: { 2: 14 }, 3: { 2: 2, 3: 45 }, 4: { 2: 1, 3: 6, 4: 140 }, 5: { 3: 3, 4: 25, 5: 600 },
  6: { 3: 1, 4: 7, 5: 100, 6: 1600 }, 7: { 3: 1, 4: 3, 5: 20, 6: 350, 7: 5000 }, 8: { 4: 2, 5: 12, 6: 90, 7: 1500, 8: 10000 },
  9: { 4: 1, 5: 6, 6: 45, 7: 350, 8: 4500, 9: 25000 }, 10: { 0: 3, 5: 2, 6: 22, 7: 140, 8: 1200, 9: 6000, 10: 60000 },
};

export function drawKeno(rng: Rng): number[] {
  const pool = Array.from({ length: 80 }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 20);
}

export function kenoPayout(spots: number[], drawn: number[], amount: number): { hits: number; payout: number } {
  const set = new Set(drawn);
  const hits = spots.filter((n) => set.has(n)).length;
  const mult = KENO_PAYS[spots.length]?.[hits] ?? 0;
  return { hits, payout: Math.floor(amount * mult) };
}

export function validKenoTicket(spots: unknown): spots is number[] {
  return Array.isArray(spots) && spots.length >= 1 && spots.length <= 10 && new Set(spots).size === spots.length && spots.every((n) => Number.isInteger(n) && n >= 1 && n <= 80);
}

// ---- bingo ---------------------------------------------------------------------------------

export const BINGO_BALLS = 30;
/** Total-return multiples. Four corners is a bonus on top of lines. Return ≈ 88% (simulated). */
export const BINGO_PAYS = { lines: [0, 3, 18, 120] as number[], corners: 8 };

/** A 75-ball card: card[col][row], columns B(1–15) I(16–30) N(31–45) G(46–60) O(61–75); centre is free (0). */
export function bingoCard(rng: Rng): number[][] {
  const card: number[][] = [];
  for (let col = 0; col < 5; col++) {
    const pool = Array.from({ length: 15 }, (_, i) => col * 15 + i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rng(i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    card.push(pool.slice(0, 5));
  }
  card[2][2] = 0;
  return card;
}

export function drawBingo(rng: Rng, count = BINGO_BALLS): number[] {
  const pool = Array.from({ length: 75 }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function scoreBingo(card: number[][], drawn: number[]): { lines: number; corners: boolean; mult: number } {
  const set = new Set(drawn);
  const m = (c: number, r: number) => card[c][r] === 0 || set.has(card[c][r]);
  const idx = [0, 1, 2, 3, 4];
  let lines = 0;
  for (const r of idx) if (idx.every((c) => m(c, r))) lines++;
  for (const c of idx) if (idx.every((r) => m(c, r))) lines++;
  if (idx.every((i) => m(i, i))) lines++;
  if (idx.every((i) => m(i, 4 - i))) lines++;
  const corners = m(0, 0) && m(4, 0) && m(0, 4) && m(4, 4);
  const mult = BINGO_PAYS.lines[Math.min(lines, 3)] + (corners ? BINGO_PAYS.corners : 0);
  return { lines, corners, mult };
}

// ---- Big Six Money Wheel -------------------------------------------------------------------

export type WheelSpot = 'one' | 'two' | 'five' | 'ten' | 'twenty' | 'special';
/** 54 segments: 24 × $1, 15 × $2, 7 × $5, 4 × $10, 2 × $20, 2 × GL. */
export const WHEEL_COUNTS: Record<WheelSpot, number> = { one: 24, two: 15, five: 7, ten: 4, twenty: 2, special: 2 };
/** Winnings multiple (x:1). */
export const WHEEL_PAYS: Record<WheelSpot, number> = { one: 1, two: 2, five: 5, ten: 10, twenty: 20, special: 24 };
export const WHEEL_LABEL: Record<WheelSpot, string> = { one: '$1 · 1:1', two: '$2 · 2:1', five: '$5 · 5:1', ten: '$10 · 10:1', twenty: '$20 · 20:1', special: 'GL · 24:1' };

/** Segment order around the wheel (spread out like a real Big Six). */
export const WHEEL_SEGMENTS: WheelSpot[] = (() => {
  const pattern: WheelSpot[] = [];
  const left = { ...WHEEL_COUNTS };
  const order: WheelSpot[] = ['one', 'two', 'one', 'five', 'one', 'two', 'one', 'ten', 'one', 'two', 'one', 'five', 'one', 'two', 'one', 'twenty', 'one', 'two', 'one', 'five', 'one', 'two', 'one', 'special', 'one', 'two', 'one', 'ten'];
  while (pattern.length < 54) {
    for (const s of order) {
      if (pattern.length >= 54) break;
      if (left[s] > 0) {
        pattern.push(s);
        left[s]--;
      }
    }
    if (Object.values(left).every((n) => n === 0)) break;
  }
  return pattern;
})();

export const wheelPayout = (spot: WheelSpot, amount: number, landed: WheelSpot): number => (spot === landed ? amount * (WHEEL_PAYS[spot] + 1) : 0);
