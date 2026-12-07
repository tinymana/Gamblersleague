import { describe, expect, it } from 'vitest';
import { TABLES } from '../src/config.js';
import { VARIANTS } from '../src/pokerGames.js';
import { RANK_CHARTS, VARIANT_GUIDE, guideFor } from '../src/howToPlay.js';

describe('how to play', () => {
  it('every table has a guide with a goal, steps and tips', () => {
    for (const t of TABLES) {
      const g = t.poker?.choice ? guideFor(t, t.poker.choice[0]) : guideFor(t);
      expect(g, t.id).toBeTruthy();
      expect(g!.goal.length, t.id).toBeGreaterThan(20);
      expect(g!.steps.length, t.id).toBeGreaterThanOrEqual(3);
      expect(g!.tips.length, t.id).toBeGreaterThanOrEqual(1);
      if (g!.chart) expect(RANK_CHARTS[g!.chart].rows.length).toBeGreaterThan(2);
    }
  });
  it('every poker game, including all fourteen at Dealer’s Choice, has its own guide', () => {
    for (const v of Object.keys(VARIANTS)) expect(VARIANT_GUIDE[v as keyof typeof VARIANT_GUIDE], v).toBeTruthy();
    const dc = TABLES.find((t) => t.poker?.choice)!;
    for (const v of dc.poker!.choice!) expect(guideFor(dc, v)).toBe(VARIANT_GUIDE[v]);
  });
});
