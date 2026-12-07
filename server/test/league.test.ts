import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';
import { ASK_BELOW, ASK_OPEN_MS, League } from '../src/league.js';
import { LEAGUE } from '../../shared/src/config.js';
import { MAX_CATCH_UP, SESSION_MINUTES, TEAMMATES } from '../../shared/src/teammates.js';

function setup() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('League Night');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
  const b = ledger.createPlayer(club.code, 'Bee', 2, { x: 0, y: 0 }).player;
  ledger.setTeam(a.id, 'red');
  ledger.setTeam(b.id, 'blue');
  let clock = 1_000_000;
  const league = new League(ledger, () => clock);
  return { ledger, club, a, b, league, advance: (min: number) => (clock += min * 60_000) };
}
const red = TEAMMATES.filter((t) => t.team === 'red');
const blue = TEAMMATES.filter((t) => t.team === 'blue');

describe('league roster', () => {
  it('drafts from your own team only, 8 a side counting real players, once each', () => {
    const { league, club, a } = setup();
    expect(league.draft(club.code, a.id, blue[0].id)).toMatch(/your own team/);
    for (let i = 0; i < 7; i++) expect(league.draft(club.code, a.id, red[i].id)).toBeNull();
    expect(league.draft(club.code, a.id, red[0].id)).toMatch(/already on the roster/);
    expect(league.draft(club.code, a.id, red[8].id)).toMatch(/8 a side/);
    expect(league.openSpots(club.code, 'red')).toBe(0);
    expect(league.openSpots(club.code, 'blue')).toBe(7);
  });

  it('a real player joining a full team takes the latest pick’s spot', () => {
    const { ledger, league, club, a } = setup();
    for (let i = 0; i < 7; i++) league.draft(club.code, a.id, red[i].id);
    const c = ledger.createPlayer(club.code, 'Cee', 3, { x: 0, y: 0 }).player;
    ledger.setTeam(c.id, 'red');
    expect(league.makeRoom(club.code, 'red')).toBe(red[6].id);
    expect(league.view(club.code).find((v) => v.id === red[6].id)!.status).toBe('released');
    expect(league.makeRoom(club.code, 'red')).toBeNull();
  });

  it('assignment respects table rooms and games teammates can play', () => {
    const { league, club, a } = setup();
    league.draft(club.code, a.id, red[1].id);
    expect(league.assign(club.code, a.id, red[1].id, 'bj-2')).toMatch(/10,000 net worth/);
    expect(league.assign(club.code, a.id, red[1].id, 'nope')).toMatch(/can’t play there/);
    expect(league.assign(club.code, a.id, red[1].id, 'bj-1')).toBeNull();
    expect(league.view(club.code)[0]).toMatchObject({ tableId: 'bj-1', fit: expect.any(Number) });
  });

  it('plays a session every few minutes, catches up after a sleep (capped), and the team totals follow', () => {
    const { ledger, league, club, a, advance } = setup();
    league.draft(club.code, a.id, red[0].id);
    league.assign(club.code, a.id, red[0].id, 'holdem-1');
    advance(SESSION_MINUTES * 3 + 2);
    const r1 = league.run(club.code);
    expect(r1).toEqual([expect.objectContaining({ npcId: red[0].id, sessions: 3 })]);
    expect(league.run(club.code)).toEqual([]);
    advance(60 * 48);
    expect(league.run(club.code)[0].sessions).toBe(MAX_CATCH_UP);
    const v = league.view(club.code)[0];
    expect(v.sessions).toBe(3 + MAX_CATCH_UP);
    const logged = (ledger.db.prepare('SELECT SUM(net) s FROM teammate_log').get() as { s: number }).s;
    expect(v.net).toBe(logged);
    expect(ledger.teamBoard(club.code).season.red).toBe(logged);
    expect(ledger.teamSeason(club.code).worth.red).toBe(1000 + 1000 + logged); // a loan adds to the bankroll and is owed back: worth is unchanged
  });

  it('a broke teammate borrows from the house and keeps playing; the loan counts against the team', () => {
    const { ledger, league, club, a, advance } = setup();
    league.draft(club.code, a.id, red[4].id);
    league.assign(club.code, a.id, red[4].id, 'slots-red');
    ledger.db.prepare('UPDATE teammates SET bankroll = 0 WHERE npc_id = ?').run(red[4].id);
    advance(SESSION_MINUTES + 1);
    league.run(club.code);
    const v = league.view(club.code)[0];
    expect(v.loan).toBeGreaterThanOrEqual(1000);
    expect(v.sessions).toBe(1);
    expect(ledger.teamSeason(club.code).earned.red).toBe(ledger.teamBoard(club.code).season.red - v.loan);
  });

  it('a team worth a billion combined wins the month; otherwise the bigger earner does', () => {
    const { ledger, league, club, a } = setup();
    league.draft(club.code, a.id, red[0].id);
    ledger.db.prepare('UPDATE teammates SET bankroll = ? WHERE npc_id = ?').run(LEAGUE.goal, red[0].id);
    expect(ledger.checkTeamBillion(club.code)).toBe('red');
    expect(ledger.checkTeamBillion(club.code)).toBeNull();
    const row = ledger.rolloverSeason(club.code, '2099-01')!;
    expect(row).toMatchObject({ team_winner: 'red', team_billion: 1 });
    expect(league.view(club.code)).toEqual([]); // a fresh draft each month
    // No billion: Blue earned more (Red's teammate owes the house).
    const { ledger: l2, league: lg2, club: c2, a: a2 } = setup();
    lg2.draft(c2.code, a2.id, red[0].id);
    l2.db.prepare('UPDATE teammates SET loan = 500 WHERE npc_id = ?').run(red[0].id);
    const r2 = l2.rolloverSeason(c2.code, '2099-01')!;
    expect(r2).toMatchObject({ team_winner: 'blue', team_billion: 0, red_earned: -500, blue_earned: 0 });
    expect(l2.teamDebts(c2.code).red).toBe(500);
  });

  it('a teammate running low asks the team; a loan comes out of the wallet and comes back with thanks', () => {
    const { ledger, league, club, a, b } = setup();
    league.draft(club.code, a.id, red[0].id);
    ledger.db.prepare('UPDATE teammates SET bankroll = ? WHERE npc_id = ?').run(ASK_BELOW - 60, red[0].id);
    const { asked } = league.money(club.code);
    expect(asked).toEqual([expect.objectContaining({ npcId: red[0].id, team: 'red', bankroll: ASK_BELOW - 60 })]);
    expect(league.money(club.code).asked).toEqual([]); // one ask at a time
    const ask = league.asks(club.code)[0];
    expect(league.answer(club.code, b.id, ask.id, 500)).toMatch(/own team/);
    expect(league.answer(club.code, a.id, ask.id, 700)).toMatch(/500 or 1,000/);
    expect(league.answer(club.code, a.id, ask.id, 500)).toBeNull();
    expect(league.answer(club.code, a.id, ask.id, 500)).toMatch(/already been answered/);
    expect(ledger.player(a.id)!.wallet).toBe(500);
    let v = league.view(club.code)[0];
    expect(v).toMatchObject({ bankroll: ASK_BELOW - 60 + 500, owed: 500 });
    expect(v.net).toBe(ASK_BELOW - 60 - 1000); // a loan isn't a win
    expect(ledger.teamSeason(club.code).worth.red).toBe(500 + ASK_BELOW - 60 + 500); // lending moves chips within the team
    // Back on their feet: pays the loan plus 10%.
    ledger.db.prepare('UPDATE teammates SET bankroll = 3000 WHERE npc_id = ?').run(red[0].id);
    const { repaid } = league.money(club.code);
    expect(repaid).toEqual([expect.objectContaining({ playerId: a.id, amount: 500, thanks: 50 })]);
    expect(ledger.player(a.id)!.wallet).toBe(1050);
    v = league.view(club.code)[0];
    expect(v).toMatchObject({ bankroll: 2450, owed: 0 });
    expect(ledger.audit(a.id)).toEqual({ wallet: 1050, ledgerSum: 1050 });
  });

  it('saying no, a short wallet, and asks that lapse', () => {
    const { ledger, club, a } = setup();
    let clock = 5_000_000;
    const lg = new League(ledger, () => clock);
    lg.draft(club.code, a.id, red[1].id);
    ledger.db.prepare('UPDATE teammates SET bankroll = 10 WHERE npc_id = ?').run(red[1].id);
    lg.money(club.code);
    const ask = lg.asks(club.code)[0];
    ledger.db.prepare('UPDATE players SET wallet = 300 WHERE id = ?').run(a.id);
    expect(lg.answer(club.code, a.id, ask.id, 500)).toMatch(/Not enough chips/);
    expect(lg.asks(club.code)).toHaveLength(1); // still open: the failed loan rolled back
    expect(lg.answer(club.code, a.id, ask.id, 0)).toBeNull();
    expect(lg.asks(club.code)).toHaveLength(0);
    clock += 3 * 60 * 60_000 + 1;
    expect(lg.money(club.code).asked).toHaveLength(1);
    clock += ASK_OPEN_MS + 1;
    expect(lg.asks(club.code)).toHaveLength(0);
    expect(ledger.player(a.id)!.wallet).toBe(300);
  });
});

describe('hot streaks', () => {
  it('counts table rounds won in a row, resets on a loss, ignores pushes, and calls every fifth', () => {
    const ledger = new Ledger(openDb(':memory:'));
    const club = ledger.createClub('Streaks');
    const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
    const round = (payout: number) => {
      const r = ledger.openRound(club.code, 'bj-1', 'blackjack');
      const w = ledger.placeWager(a.id, r, 10, {});
      if (!w.ok) throw new Error(w.error);
      return ledger.settleRound(r, new Map([[w.wagerId, payout]]));
    };
    const calls: number[] = [];
    for (let i = 0; i < 4; i++) calls.push(...(round(20).streaks ?? []).map((s) => s.streak));
    round(10); // a push changes nothing
    calls.push(...(round(20).streaks ?? []).map((s) => s.streak));
    expect(calls).toEqual([5]);
    round(0);
    const p = ledger.db.prepare('SELECT streak, best_streak FROM players WHERE id = ?').get(a.id) as { streak: number; best_streak: number };
    expect(p).toEqual({ streak: 0, best_streak: 5 });
  });
});
