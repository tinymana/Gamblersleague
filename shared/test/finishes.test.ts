import { describe, expect, it } from 'vitest';
import { FINISHES, finishUnlock, roomById } from '../src/config.js';

describe('table finishes', () => {
  it('Championship finishes are open; High Roller finishes follow the room limits', () => {
    for (const f of FINISHES.filter((x) => x.collection === 'Championship')) expect(finishUnlock(f.id)).toBe(0);
    expect(finishUnlock('gold')).toBe(roomById('high-limit').minBankroll);
    expect(finishUnlock('marble')).toBe(roomById('pit-100').minBankroll);
    expect(finishUnlock('marble-charcoal')).toBe(roomById('pit-100').minBankroll);
  });
});
