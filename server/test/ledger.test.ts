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

  it('an empty wallet with chips in play is still an active run; a bust is judged only after settlement', () => {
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
    // First bust of the season: the house loan, not elimination (see 'bust loan' below).
    expect(ev2.loaned).toEqual([a.id]);
    expect(ledger.player(a.id)!.status).toBe('active');
  });

  it('records the first player to the goal once per club season', () => {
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

describe('bust loan', () => {
  const bust = (ledger: Ledger, code: string, id: string) => {
    const r = ledger.openRound(code, 'rl-1', 'roulette');
    const all = ledger.player(id)!.wallet;
    const w = ledger.placeWager(id, r, all, {});
    if (!w.ok) throw new Error(w.error);
    return ledger.settleRound(r, new Map([[w.wagerId, 0]]));
  };

  it('first bust fronts a 1,000-chip loan instead of eliminating', () => {
    const { ledger, club, a } = setup();
    const ev = bust(ledger, club.code, a.id);
    expect(ev.loaned).toEqual([a.id]);
    expect(ev.eliminated).toEqual([]);
    const p = ledger.player(a.id)!;
    expect(p).toMatchObject({ wallet: 1000, loan: 1000, loans_taken: 1, status: 'active' });
    expect(ledger.chips(a.id)).toBe(1000);
    expect(ledger.bankroll(a.id)).toBe(0); // net worth
    expect(ledger.audit(a.id)).toEqual({ wallet: 1000, ledgerSum: 1000 });
  });

  it('every bust fronts another loan: nobody is knocked out', () => {
    const { ledger, club, a } = setup();
    bust(ledger, club.code, a.id);
    const ev = bust(ledger, club.code, a.id);
    expect(ev.loaned).toEqual([a.id]);
    expect(ev.eliminated).toEqual([]);
    expect(ledger.player(a.id)).toMatchObject({ wallet: 1000, loan: 2000, loans_taken: 2, status: 'active' });
    expect(ledger.bankroll(a.id)).toBe(-1000);
    expect(ledger.audit(a.id)).toEqual({ wallet: 1000, ledgerSum: 1000 });
  });

  it('lends 1,000 any time, as often as asked, without changing net worth', () => {
    const { ledger, a } = setup();
    expect(ledger.takeLoan(a.id)).toBe(true);
    expect(ledger.takeLoan(a.id)).toBe(true);
    expect(ledger.player(a.id)).toMatchObject({ wallet: 3000, loan: 2000, loans_taken: 2 });
    expect(ledger.bankroll(a.id)).toBe(1000);
    expect(ledger.audit(a.id)).toEqual({ wallet: 3000, ledgerSum: 3000 });
    expect(ledger.takeLoan('nobody')).toBe(false);
  });

  it('loans still owed at month end come off the borrower’s team, for good', () => {
    const { ledger, club, a, b } = setup();
    ledger.db.prepare("UPDATE clubs SET season_key = '2026-12' WHERE code = ?").run(club.code);
    ledger.setTeam(a.id, 'red');
    ledger.setTeam(b.id, 'blue');
    ledger.takeLoan(a.id);
    ledger.takeLoan(a.id);
    ledger.repayLoan(a.id, 500); // Ace still owes 1,500
    ledger.takeLoan(b.id);
    ledger.repayLoan(b.id, 1000); // Bee paid back in full
    ledger.rolloverSeason(club.code, '2027-01');
    const board = ledger.teamBoard(club.code);
    expect(board.debts).toEqual({ red: 1500, blue: 0 });
    expect(board.club).toEqual({ red: -1500, blue: 0 });
    expect(board.league.red).toBe(-1500);
    expect(board.members.find((m) => m.id === a.id)!.net).toBe(-1500);
    expect(ledger.playerDebt(a.id)).toBe(1500);
    expect(ledger.player(a.id)).toMatchObject({ loan: 0, wallet: 1000 }); // the new month starts clean
  });

  it('repays from the wallet, partially or in full, never more than owed', () => {
    const { ledger, club, a } = setup();
    bust(ledger, club.code, a.id);
    ledger.grant(a.id, 4000, 'win');
    expect(ledger.repayLoan(a.id, 300)).toEqual({ ok: true, repaid: 300 });
    expect(ledger.player(a.id)!.loan).toBe(700);
    expect(ledger.repayLoan(a.id, 5000)).toEqual({ ok: true, repaid: 700 });
    expect(ledger.player(a.id)).toMatchObject({ loan: 0, wallet: 4000 });
    expect(ledger.repayLoan(a.id, 1).ok).toBe(false);
    expect(ledger.audit(a.id).ledgerSum).toBe(4000);
  });

  it('net worth gates rooms, but open rooms stay open while in debt', () => {
    const { ledger, club, a } = setup();
    bust(ledger, club.code, a.id);
    const r = ledger.openRound(club.code, 'bj-2', 'blackjack');
    expect(ledger.placeWager(a.id, r, 100, {}, 10_000).ok).toBe(false);
    expect(ledger.placeWager(a.id, r, 100, {}, 0).ok).toBe(true); // net worth 0, main floor
  });

  it('reaching the goal is judged on net worth (defaults are marked at season end)', () => {
    const { ledger, club, a, b } = setup();
    bust(ledger, club.code, b.id); // b owes 1,000
    ledger.grant(a.id, 999_999_000, 'test');
    const r = ledger.openRound(club.code, 'rl-1', 'roulette');
    const w = ledger.placeWager(a.id, r, 1000, {});
    if (!w.ok) throw new Error();
    expect(ledger.settleRound(r, new Map([[w.wagerId, 2000]])).winner).toBe(a.id);
    expect(ledger.player(b.id)!.loan_defaulted).toBe(0);
    expect(ledger.leaderboard(club.code).find((x) => x.id === b.id)).toMatchObject({ bankroll: 0, loan: 1000 });
  });

  it('players knocked out under the old rules get a loan and are back in on startup', () => {
    const { ledger, a } = setup();
    ledger.db.prepare("UPDATE players SET wallet = 0, status = 'spectator' WHERE id = ?").run(a.id);
    expect(ledger.grantMissedLoans()).toEqual([a.id]);
    expect(ledger.player(a.id)).toMatchObject({ wallet: 1000, loan: 1000, status: 'active' });
    expect(ledger.grantMissedLoans()).toEqual([]);
  });

  it('migrates an older database that has no loan columns', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gl-m-'));
    const path = join(dir, 'old.db');
    const db = openDb(path);
    db.exec('ALTER TABLE players DROP COLUMN loan_defaulted; ALTER TABLE players DROP COLUMN loans_taken; ALTER TABLE players DROP COLUMN loan;');
    db.close();
    const l = new Ledger(openDb(path));
    const c = l.createClub('Old');
    expect(l.createPlayer(c.code, 'Pat', 1, { x: 0, y: 0 }).player).toMatchObject({ loan: 0, loans_taken: 0 });
  });
});

describe('monthly seasons', () => {
  it('crowns the highest net worth, records defaults, and resets everyone', () => {
    const { ledger, club, a, b } = setup();
    ledger.db.prepare("UPDATE clubs SET season_key = '2026-12' WHERE code = ?").run(club.code);
    ledger.grant(a.id, 5000, 'win'); // Ace 6,000
    // Bee busts into the loan and still owes it
    const r = ledger.openRound(club.code, 'rl-1', 'roulette');
    const w = ledger.placeWager(b.id, r, 1000, {});
    if (!w.ok) throw new Error();
    ledger.settleRound(r, new Map([[w.wagerId, 0]]));
    // a hand still in play at month end is refunded
    const open = ledger.openRound(club.code, 'bj-1', 'blackjack');
    ledger.placeWager(a.id, open, 500, {});
    const row = ledger.rolloverSeason(club.code, '2027-01')!;
    expect(row).toMatchObject({ season: 1, season_key: '2026-12', champion_id: a.id, champion_net: 6000 });
    const standings = JSON.parse(row.standings);
    expect(standings.find((s: { id: string }) => s.id === b.id)).toMatchObject({ net: 0, loan: 1000, defaulted: true });
    expect(ledger.roundStatus(open)).toBe('void');
    for (const p of [a, b]) {
      expect(ledger.player(p.id)).toMatchObject({ wallet: 1000, loan: 0, loans_taken: 0, status: 'active' });
      expect(ledger.audit(p.id)).toEqual({ wallet: 1000, ledgerSum: 1000 });
    }
    expect(ledger.club(club.code)).toMatchObject({ season: 2, season_key: '2027-01', winner_id: null });
    expect(ledger.rolloverSeason(club.code, '2027-01')).toBeNull(); // idempotent
    expect(ledger.seasons(club.code)).toHaveLength(1);
  });

  it('finds clubs due for rollover; pre-season clubs adopt the current month', () => {
    const { ledger, club } = setup();
    ledger.db.prepare('UPDATE clubs SET season_key = NULL WHERE code = ?').run(club.code);
    expect(ledger.clubsDueForRollover('2026-12')).toEqual([]);
    expect(ledger.club(club.code)!.season_key).toBe('2026-12');
    expect(ledger.clubsDueForRollover('2027-01')).toEqual([club.code]);
  });
});

describe('Red vs Blue and player stats', () => {
  it('locks a team and credits net table results to it, club and league-wide', async () => {
    const { ledger, club, a, b } = setup();
    expect(ledger.setTeam(a.id, 'red')).toBe(true);
    expect(ledger.setTeam(a.id, 'blue')).toBe(false); // locked
    ledger.setTeam(b.id, 'blue');
    const r = ledger.openRound(club.code, 'rl-1', 'roulette');
    const wa = ledger.placeWager(a.id, r, 100, {});
    const wb = ledger.placeWager(b.id, r, 100, {});
    if (!wa.ok || !wb.ok) throw new Error();
    ledger.settleRound(r, new Map([[wa.wagerId, 3600], [wb.wagerId, 0]]), null, new Map([[wa.wagerId, { g: 'roulette', kind: 'straight', numbers: [17], result: 17, hit: true }]]));
    const board = ledger.teamBoard(club.code);
    expect(board.club).toEqual({ red: 3500, blue: -100 });
    expect(board.season).toEqual({ red: 3500, blue: -100 });
    expect(board.league.red).toBeGreaterThanOrEqual(3500);
    expect(board.members.map((m) => [m.name, m.net])).toEqual([['Ace', 3500], ['Bee', -100]]);
    // loans and season resets never count for a team
    ledger.rolloverSeason(club.code, '2099-01');
    expect(ledger.teamBoard(club.code).club).toEqual({ red: 3500, blue: -100 });
    expect(ledger.teamBoard(club.code).season).toEqual({ red: 0, blue: 0 });
  });

  it('builds a per-game profile from settled wagers', async () => {
    const { buildProfile } = await import('../src/stats.js');
    const { ledger, club, a } = setup();
    const r = ledger.openRound(club.code, 'bj-1', 'blackjack');
    const w = ledger.placeWager(a.id, r, 20, {});
    if (!w.ok) throw new Error();
    ledger.settleRound(r, new Map([[w.wagerId, 50]]), null, new Map([[w.wagerId, { g: 'blackjack', split: false, dealer: 19, hands: [{ outcome: 'blackjack', total: 21, doubled: false, blackjack: true }] }]]));
    const p = buildProfile(ledger, a.id, 'season')!;
    expect(p.overall).toMatchObject({ rounds: 1, wagered: 20, net: 30, winRate: 100, biggestWin: 30, favorite: 'Blackjack' });
    const bj = p.games.find((g) => g.game === 'blackjack')!;
    expect(bj).toMatchObject({ rounds: 1, wins: 1, roi: 150 });
    expect(bj.extra.find((x) => x.label === 'Blackjacks')!.value).toBe('1');
  });
});
