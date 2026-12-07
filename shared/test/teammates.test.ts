import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEAMMATES, expectedReturn, fit, playSession, teammateById } from '../src/teammates.js';

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

describe('teammates', () => {
  it('16 per team, each with a portrait, and both teams get the same sixteen archetypes', () => {
    for (const team of ['red', 'blue'] as const) {
      const t = TEAMMATES.filter((x) => x.team === team);
      expect(t).toHaveLength(16);
      for (const x of t) expect(existsSync(`client/public/assets/teammates/${x.id}.webp`), x.id).toBe(true);
    }
    const sig = (team: string) => TEAMMATES.filter((x) => x.team === team).map((x) => x.style).sort();
    expect(sig('red')).toEqual(sig('blue'));
  });

  it('a 5 rating at a liked game is exactly house odds; specialists beat mismatches', () => {
    const allRound = TEAMMATES.find((t) => t.style.startsWith('Plays anything'))!;
    expect(fit({ ...allRound, ratings: { ...allRound.ratings, wheel: 5 }, luck: 5 }, 'roulette')!.edge).toBeCloseTo(0, 10);
    const shark = TEAMMATES.find((t) => t.style.startsWith('Poker or nothing'))!;
    const wheel = TEAMMATES.find((t) => t.style.startsWith('Wheel watcher'))!;
    expect(expectedReturn(shark, 'holdem')!).toBeGreaterThan(1.05);
    expect(expectedReturn(shark, 'roulette')!).toBeLessThan(expectedReturn(wheel, 'roulette')!);
    expect(fit(shark, 'roulette')!.liked).toBe(false);
    expect(fit(shark, 'roulette')!.rounds).toBeLessThan(fit(wheel, 'roulette')!.rounds);
    // A luck-game specialist only edges past the house a little.
    expect(expectedReturn(wheel, 'roulette')!).toBeGreaterThan(0.995);
    expect(expectedReturn(wheel, 'roulette')!).toBeLessThan(1.03);
  });

  it('over many sessions the poker shark makes money at poker and loses at roulette', () => {
    const shark = teammateById('red-10')!;
    const avg = (game: 'holdem' | 'roulette') => {
      let total = 0;
      for (let i = 0; i < 4000; i++) total += playSession(shark, game, 5000, { minBet: 10, maxBet: 1000 }, rand)!.net;
      return total / 4000;
    };
    expect(avg('holdem')).toBeGreaterThan(50);
    expect(avg('roulette')).toBeLessThan(-5);
  });

  it('never loses more than the bankroll, and a broke teammate sits out', () => {
    const t = TEAMMATES[0];
    for (let i = 0; i < 500; i++) expect(playSession(t, 'slots', 120, { minBet: 10, maxBet: 200 }, rand)!.net).toBeGreaterThanOrEqual(-120);
    expect(playSession(t, 'roulette', 0, { minBet: 1, maxBet: 1000 }, rand)).toEqual({ rounds: 0, bet: 0, net: 0 });
  });
});
