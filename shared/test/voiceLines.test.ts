import { describe, expect, it } from 'vitest';
import { DEALER_VOICE, MATE_VOICE, TABLE_GAME, VOICE_SLOTS, voiceLines, words } from '../src/voiceLines.js';
import { TABLES } from '../src/config.js';
import { TEAMMATES } from '../src/teammates.js';

describe('voice line bank', () => {
  const lines = voiceLines();
  const has = (slot: string, id: string) => lines.some((l) => l.slot === slot && l.id === id);

  it('every dealer and teammate has a voice, and every slot has lines', () => {
    for (const t of TABLES.filter((t) => t.dealer)) expect(DEALER_VOICE[t.id], t.id).toBeTruthy();
    for (const t of TEAMMATES) expect(MATE_VOICE[t.id], t.id).toMatch(new RegExp(`^${t.team}-`));
    for (const s of VOICE_SLOTS) expect(lines.some((l) => l.slot === s), s).toBe(true);
  });

  it('each table’s dealer voice has that game’s calls', () => {
    for (const [table, slot] of Object.entries(DEALER_VOICE)) {
      const game = TABLE_GAME[table];
      const probe = { roulette: 'rl-17', craps: 'seven-out', 'sic-bo': 'total-11', keno: 'keno-80', bingo: 'bingo-75', 'big-six': 'wheel-special', baccarat: 'banker-wins', blackjack: 'dealer-busts', stud: 'qualifies', 'pai-gow': 'house-way', poker: 'river', 'red-dog': 'rd-spread-1', war: 'war-tie' }[game];
      expect(has(slot, probe!), `${table} → ${slot} says ${probe}`).toBe(true);
    }
    expect(has('announcer', 'billion-red') && has('red-man-young', 'drafted-1')).toBe(true);
  });

  it('ids are unique per slot and the whole bank fits the credits on hand', () => {
    const keys = lines.map((l) => `${l.slot}/${l.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(lines.reduce((a, l) => a + l.text.length, 0)).toBeLessThan(27_375 / 2);
    expect(words(42)).toBe('forty-two');
    expect(words(70)).toBe('seventy');
  });
});
