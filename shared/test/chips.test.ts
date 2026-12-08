import { describe, expect, it } from 'vitest';
import { chipLabel, composeStack, DENOMINATIONS } from '../src/chips.js';
import { rankFor } from '../src/config.js';

describe('chips', () => {
  it('composes exact stacks', () => {
    expect(composeStack(0)).toEqual([]);
    expect(composeStack(1234)).toEqual([{ value: 1000, count: 1 }, { value: 100, count: 2 }, { value: 10, count: 3 }, { value: 1, count: 4 }]);
    for (const n of [7, 999, 1_000_000_001, 987_654_321]) {
      expect(composeStack(n).reduce((a, p) => a + p.value * p.count, 0)).toBe(n);
    }
    expect(() => composeStack(1.5)).toThrow();
  });
  it('labels match the asset manifest', () => {
    expect(DENOMINATIONS.map(chipLabel)).toContain('$500M');
    expect(chipLabel(5000)).toBe('$5K');
  });
  it('ranks follow bankroll thresholds', () => {
    expect(rankFor(1000).rank.name).toBe('Rookie');
    expect(rankFor(1000).next?.min).toBe(5_000);
    expect(rankFor(5_000).rank.name).toBe('Regular');
    expect(rankFor(100_000).rank.name).toBe('Whale');
    expect(rankFor(1_000_000).rank.name).toBe('Millionaire');
    expect(rankFor(2_000_000).next).toBeNull();
  });
});
