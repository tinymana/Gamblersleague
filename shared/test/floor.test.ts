import { describe, expect, it } from 'vitest';

describe('standing up from a table', () => {
  it('lands every table on open floor in front of it, never on another table or off the edge', async () => {
    const { standTile, approachTile, inBounds, isBlocked } = await import('../src/floor.js');
    const { TABLES } = await import('../src/config.js');
    for (const t of TABLES) {
      const s = standTile(t);
      expect(inBounds(s.x, s.y) && !isBlocked(s.x, s.y), t.id).toBe(true);
      const a = approachTile(t);
      expect(Math.hypot(s.x - a.x, s.y - a.y), t.id).toBeLessThanOrEqual(1.5);
    }
  });
});
