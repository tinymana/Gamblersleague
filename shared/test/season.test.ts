import { describe, expect, it } from 'vitest';
import { monthStart, seasonEndsAt, seasonKey, seasonLabel, timeLeft } from '../src/season.js';

const LA = 'America/Los_Angeles';

describe('monthly seasons', () => {
  it('keys seasons by local calendar month', () => {
    // 2026-12-01 07:30 UTC is still Nov 30 in Los Angeles
    expect(seasonKey(Date.UTC(2026, 11, 1, 7, 30), LA)).toBe('2026-11');
    expect(seasonKey(Date.UTC(2026, 11, 1, 8, 30), LA)).toBe('2026-12');
  });
  it('ends at local midnight on the 1st, across DST and year end', () => {
    expect(new Date(monthStart(2027, 1, LA)).toISOString()).toBe('2027-01-01T08:00:00.000Z'); // PST
    expect(new Date(monthStart(2027, 4, LA)).toISOString()).toBe('2027-04-01T07:00:00.000Z'); // PDT
    expect(new Date(seasonEndsAt(Date.UTC(2026, 11, 7, 4), LA)).toISOString()).toBe('2027-01-01T08:00:00.000Z');
  });
  it('labels and counts down', () => {
    expect(seasonLabel('2026-12')).toBe('December 2026');
    expect(timeLeft(Date.UTC(2026, 11, 10), Date.UTC(2026, 11, 7, 20))).toBe('2d 4h');
    expect(timeLeft(Date.UTC(2026, 11, 7, 23, 30), Date.UTC(2026, 11, 7, 20))).toBe('3h 30m');
  });
});
