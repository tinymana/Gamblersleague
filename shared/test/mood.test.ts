import { describe, expect, it } from 'vitest';
import { moodFor } from '../src/mood.js';

describe('walk mood', () => {
  it('walks happier the more a player is up, sadder the further down', () => {
    expect(moodFor(200)).toBe('sad');
    expect(moodFor(1000)).toBe('walk');
    expect(moodFor(5000)).toBe('happy');
    expect(moodFor(250_000)).toBe('strut');
  });
  it('a loan does not cheer you up: net worth already counts it', () => {
    // 1,000 chips held while owing 1,000 is a net worth of 0.
    expect(moodFor(0)).toBe('sad');
  });
});
