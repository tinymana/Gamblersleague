import { describe, expect, it } from 'vitest';
import { moodFor } from '../src/mood.js';

describe('walk mood', () => {
  it('walks happier the more a player is up', () => {
    expect(moodFor(200, 0, 'active')).toBe('sad');
    expect(moodFor(1000, 0, 'active')).toBe('walk');
    expect(moodFor(5000, 0, 'active')).toBe('happy');
    expect(moodFor(250_000, 0, 'active')).toBe('strut');
  });
  it('owing the house loan or being out reads as down', () => {
    expect(moodFor(5000, 1000, 'active')).toBe('sad');
    expect(moodFor(5000, 0, 'spectator')).toBe('sad');
  });
});
