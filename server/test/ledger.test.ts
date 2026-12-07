import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';

const setup = (path = ':memory:') => {
  const ledger = new Ledger(openDb(path));
  const club = ledger.createClub('Test Club');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 1, y: 1 }).player;
  const b = ledger.createPlayer(club.code, 'Bee', 2, { x: 1, y: 1 }).player;
  return { ledger, club, a, b };
};

describe('ledger', () => {
  it('starts every player at 1,000 chips with a ledger grant', () => {
    const { ledger, a } = setup();
    expect(ledger.player(a.id)!.wallet).toBe(1000);
    expect(ledger.audit(a.id)).toEqual({ wallet: 1000, ledgerSum: 1000 });
  });

  it('counts chips in play once in the bankroll', () => {
    const { ledger, club, a } = setup();
    const r = ledger.openRound(club.code, 'bj-1', 'blackjack');
    expect(ledger.placeWager(a.id, r, 300, {}).ok).toBe(true);
    expect(ledger.player(a.id)!.wallet).toBe(700);
    expect(ledger.inPlay(a.id)).toBe(300);
    expect(ledger.bankroll(a.id)).toBe(1000);
  });

  it('cannot spend the same chips twice', () => {
    const { ledger, club, a } = setup();
    const r1 = ledger.openRound(club.code, 'bj-1', 'blackjack');
    const r2 = ledger.openRound(club.code, 'rl-1', 'roulette');
    const results = [ledger.placeWager(a.id, r1, 800, {}), ledger.placeWager(a.id, r2, 800, {})];
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(ledger.player(a.id)!.wallet).toBe(200);
    expect(ledger.bankroll(a.id)).toBe(1000);
    expect(ledger.placeWager(a.id, r2, 0, {}).ok).toBe(false);
    expect(ledger.placeWager(a.id, r2, 1.5, {}).ok).toBe(false);
    expect(ledger.placeWager(a.id, r2, -5, {}).ok).toBe(false);
  });

  it('settles a round exactly once, even if settlement is retried', () => {
    const { ledger, club, a, b } = setup();
    const r = ledger.openRound(club.code, 'rl-1', 'roulette');
    const wa = ledger.placeWager(a.id, r, 100, {});
    const wb = ledger.placeWager(b.id, r, 100, {});
    if (!wa.ok || !wb.ok) throw new Error('wager failed');
    const pay = new Map([[wa.wagerId, 3600], [wb.wagerId, 0]]);
    expect(ledger.settleRound(r, pay).settled).toBe(true);
    expect(ledger.settleRound(r, pay).settled).toBe(false);
    expect(ledger.player(a.id)!.wallet).toBe(4500);
    expect(ledger.player(b.id)!.wallet).toBe(900);
    expect(ledger.audit(a.id).ledgerSum).toBe(4500);
    expect(ledger.placeWager(a.id, r, 10, {}).ok).toBe(false); // round closed
  });

  it('double/split adds to the wager only if the wallet covers it', () => {
    const { ledger, club, a } = setup();
    const r = ledger.openRound(club.code, 'bj-1', 'blackjack');
    const w = ledger.placeWager(a.id, r, 600, {});
    if (!w.ok) throw new Error();
    expect(ledger.increaseWager(w.wagerId, 600)).toBe(false);
    expect(ledger.increaseWager(w.wagerId, 400)).toBe(true);
    expect(ledger.inPlay(a.id)).toBe(1000);
    expect(ledger.player(a.id)!.wallet).toBe(0);
  });

  it('an empty wallet with chips in play is still an active run; zero bankroll after settlement is spectator', () => {
    const { ledger, club, a } = setup();
    const r1 = ledger.openRound(club.code, 'bj-1', 'blackjack');
    const r2 = ledger.openRound(club.code, 'rl-1', 'roulette');
    const w1 = ledger.placeWager(a.id, r1, 500, {});
    const w2 = ledger.placeWager(a.id, r2, 500, {});
    if (!w1.ok || !w2.ok) throw new Error();
    const ev1 = ledger.settleRound(r1, new Map([[w1.wagerId, 0]]));
    expect(ev1.eliminated).toEqual([]);
    expect(ledger.player(a.id)!.status).toBe('active');
    const ev2 = ledger.settleRound(r2, new Map([[w2.wagerId, 0]]));
    expect(ev2.eliminated).toEqual([a.id]);
    expect(ledger.player(a.id)!.status).toBe('spectator');
    const r3 = ledger.openRound(club.code, 'rl-1', 'roulette');
    expect(ledger.placeWager(a.id, r3, 1, {}).ok).toBe(false);
  });

  it('records the first billion once per club season', () => {
    const { ledger, club, a, b } = setup();
    ledger.grant(a.id, 999_999_000, 'test');
    ledger.grant(b.id, 999_999_000, 'test');
    const r = ledger.openRound(club.code, 'rl-1', 'roulette');
    const wa = ledger.placeWager(a.id, r, 1000, {});
    const wb = ledger.placeWager(b.id, r, 1000, {});
    if (!wa.ok || !wb.ok) throw new Error();
    const ev = ledger.settleRound(r, new Map([[wa.wagerId, 2000], [wb.wagerId, 2000]]));
    expect(ev.winner).toBe(a.id);
    expect(ledger.club(club.code)!.winner_id).toBe(a.id);
    const r2 = ledger.openRound(club.code, 'rl-1', 'roulette');
    const w = ledger.placeWager(b.id, r2, 1000, {});
    if (!w.ok) throw new Error();
    expect(ledger.settleRound(r2, new Map([[w.wagerId, 2000]])).winner).toBeNull();
    expect(ledger.club(club.code)!.winner_id).toBe(a.id);
  });

  it('refunds open rounds after a restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gl-'));
    const path = join(dir, 'league.db');
    const { ledger, club, a } = setup(path);
    const r = ledger.openRound(club.code, 'bj-1', 'blackjack');
    ledger.placeWager(a.id, r, 250, {});
    ledger.db.close();
    const reopened = new Ledger(openDb(path));
    expect(reopened.recover()).toBe(1);
    expect(reopened.player(a.id)!.wallet).toBe(1000);
    expect(reopened.roundStatus(r)).toBe('void');
    expect(reopened.recover()).toBe(0);
    expect(reopened.audit(a.id)).toEqual({ wallet: 1000, ledgerSum: 1000 });
  });

  it('identities survive reconnects by token and names are unique per club', () => {
    const { ledger, club } = setup();
    const { player, token } = ledger.createPlayer(club.code, 'Cee', 3, { x: 0, y: 0 });
    expect(ledger.playerByToken(token)!.id).toBe(player.id);
    expect(ledger.playerByToken('nope')).toBeUndefined();
    expect(ledger.nameTaken(club.code, 'cee')).toBe(true);
    expect(() => ledger.createPlayer(club.code, 'CEE', 3, { x: 0, y: 0 })).toThrow();
  });
});
