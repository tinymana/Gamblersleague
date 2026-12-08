import { describe, expect, it } from 'vitest';
import { LEAGUE, TABLES, meetsRoom, roomById } from '../src/config.js';
import { ZONES, footprint, isBlocked, standTile } from '../src/floor.js';

describe('The Pit Blackjack', () => {
  const t = TABLES.find((x) => x.id === 'bj-3')!;
  it('is six-figure blackjack in the Rank 100 Pit', () => {
    expect(t).toMatchObject({ game: 'blackjack', room: 'pit-100', minBet: 1_000, maxBet: 100_000, felt: 'marble' });
    const room = roomById('pit-100');
    expect(room.minBankroll).toBe(100_000);
    expect(meetsRoom(99_999, room)).toBe(false);
    expect(meetsRoom(100_000, room)).toBe(true);
    expect(t.maxBet).toBeGreaterThan(TABLES.find((x) => x.id === 'bj-2')!.maxBet);
    expect(LEAGUE.goal / t.maxBet).toBe(10); // a million is ten max hands away from nothing, not a hundred
  });
  it('sits inside the Pit, clear of every other table, with open floor in front', () => {
    const pit = ZONES.find((z) => z.id === 'pit-100')!;
    for (const c of footprint(t)) expect(c.x >= pit.x0 && c.x <= pit.x1 && c.y >= pit.y0 && c.y <= pit.y1).toBe(true);
    const others = TABLES.filter((x) => x.id !== t.id).flatMap(footprint).map((c) => `${c.x},${c.y}`);
    for (const c of footprint(t)) expect(others).not.toContain(`${c.x},${c.y}`);
    const s = standTile(t);
    expect(isBlocked(s.x, s.y)).toBe(false);
  });
});
