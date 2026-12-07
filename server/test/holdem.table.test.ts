import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';
import { HoldemTable } from '../src/tables/holdemTable.js';
import { tableById } from '../../shared/src/config.js';
import type { HoldemView } from '../../shared/src/protocol.js';

/** Just enough of the club for a table: seats, names, toasts, settlement hooks. */
function fakeClub() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('Poker Night');
  const seats = new Map<string, string>();
  const toasts: string[] = [];
  const runtime = {
    ledger, code: club.code,
    seatedAt: (pid: string) => seats.get(pid) ?? null,
    onSeated: (pid: string, tableId: string) => void seats.set(pid, tableId),
    onUnseated: (pid: string) => void seats.delete(pid),
    nameOf: (pid: string) => ledger.player(pid)?.name ?? '?',
    avatarOf: () => 'man-1',
    toastPlayer: (_pid: string, text: string) => void toasts.push(text),
    refreshPlayer: () => {},
    pushTable: () => {},
    afterSettlement: () => {},
  };
  return { ledger, club, runtime, toasts, seats };
}

afterEach(() => vi.useRealTimers());

describe('hold’em table', () => {
  it('a person plays bots for many hands: every chip is accounted for in the ledger', () => {
    vi.useFakeTimers();
    const { ledger, club, runtime } = fakeClub();
    const alice = ledger.createPlayer(club.code, 'Alice', 1, { x: 0, y: 0 }).player;
    ledger.setTeam(alice.id, 'red');
    const t = new HoldemTable(tableById('holdem-1')!, runtime as never);
    expect(t.sit(alice.id)).toBeNull();
    const v0 = t.view(alice.id) as HoldemView;
    expect(v0.seats.filter((s) => s.bot)).toHaveLength(3); // bots fill to four
    const botTeams = v0.seats.filter((s) => s.bot).map((s) => s.team);
    expect(botTeams.filter((x) => x === 'blue').length).toBeGreaterThanOrEqual(2); // balanced against Team Red
    let hands = 0;
    for (let step = 0; step < 4000 && hands < 40; step++) {
      const v = t.view(alice.id) as HoldemView;
      if (v.you && v.toAct === v.you.seat) {
        // Alice plays simply: call small bets, check when free, sometimes raise.
        const op = v.you.canCheck ? (step % 5 === 0 && v.you.canRaise ? { action: 'raise', amount: v.you.minRaiseTo } : { action: 'check' })
          : v.you.call <= 40 ? { action: 'call' } : { action: 'fold' };
        expect(t.handle(alice.id, { t: 'game', tableId: 'holdem-1', op: 'act', ...op } as never)).toBeNull();
      } else {
        vi.advanceTimersByTime(1_000);
      }
      if (v.hand > hands) hands = v.hand;
      // The ledger always balances, and Alice's table stack never exceeds her wallet + chips in play.
      expect(ledger.audit(alice.id).wallet).toBe(ledger.audit(alice.id).ledgerSum);
    }
    expect(hands).toBeGreaterThanOrEqual(20);
    const rounds = ledger.db.prepare("SELECT status, COUNT(*) n FROM rounds WHERE game = 'holdem' GROUP BY status").all() as { status: string; n: number }[];
    expect(rounds.find((r) => r.status === 'settled')!.n).toBeGreaterThanOrEqual(10);
    // Wallet change equals settled net results.
    const net = (ledger.db.prepare("SELECT COALESCE(SUM(payout - amount), 0) s FROM wagers WHERE player_id = ? AND status = 'settled'").get(alice.id) as { s: number }).s;
    const open = ledger.inPlay(alice.id);
    expect(ledger.player(alice.id)!.wallet + open).toBe(1000 + net);
    t.shutdown();
    expect(ledger.inPlay(alice.id)).toBe(0); // a hand in progress is refunded on shutdown
  }, 60_000);

  it('only shows your own cards, and a person takes a bot’s seat at the end of the hand', () => {
    vi.useFakeTimers();
    const { ledger, club, runtime } = fakeClub();
    const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => ledger.createPlayer(club.code, n, 1, { x: 0, y: 0 }).player.id);
    const t = new HoldemTable(tableById('holdem-1')!, runtime as never);
    t.sit(ids[0]);
    vi.advanceTimersByTime(4_000); // first hand dealt
    const v = t.view(ids[1]) as HoldemView; // B is just watching
    expect(v.seats.flatMap((s) => s.cards).every((c) => 'hidden' in c)).toBe(true);
    const mine = t.view(ids[0]) as HoldemView;
    expect(mine.seats[mine.you!.seat].cards.every((c) => !('hidden' in c))).toBe(true);
    // Fill the table with five more people: bots give way.
    for (const id of ids.slice(1, 6)) t.sit(id);
    for (let k = 0; k < 120; k++) {
      const s = t.view(null) as HoldemView;
      const turn = s.toAct !== null ? s.seats[s.toAct] : null;
      if (turn && !turn.bot) t.handle(turn.playerId!, { t: 'game', tableId: 'holdem-1', op: 'act', action: 'fold' } as never);
      else vi.advanceTimersByTime(1_000);
    }
    const end = t.view(null) as HoldemView;
    expect(end.seats.filter((s) => s.playerId && !s.bot)).toHaveLength(6);
    expect(end.seats.some((s) => s.bot)).toBe(false);
    expect(t.sit(ids[6])).toMatch(/full/);
    t.shutdown();
  }, 60_000);
});

describe('poker variant tables', () => {
  for (const tableId of ['omaha-low-1', 'ftq-1', 'baseball-1', 'midnight-1']) {
    it(`${tableId}: a person plays the bots for several hands with the ledger balanced`, () => {
      vi.useFakeTimers();
      const { ledger, club, runtime } = fakeClub();
      const alice = ledger.createPlayer(club.code, 'Alice', 1, { x: 0, y: 0 }).player;
      const t = new HoldemTable(tableById(tableId)!, runtime as never);
      expect(t.sit(alice.id)).toBeNull();
      let hands = 0, sawFlipTurn = false, sawWild = false;
      for (let step = 0; step < 3000 && hands < 6; step++) {
        const v = t.view(alice.id) as HoldemView;
        hands = Math.max(hands, v.hand);
        if (v.wildNote) sawWild = true;
        // Nobody — not even Alice — sees an unflipped Midnight Baseball card.
        if (tableId === 'midnight-1') expect(v.seats.every((s) => s.cards.length === 0)).toBe(true);
        // Other players' down cards stay hidden in stud until the showdown.
        if (v.phase === 'playing') for (const s of v.seats) if (s.playerId !== alice.id) expect(s.cards.every((c) => 'hidden' in c)).toBe(true);
        if (v.you?.canFlip) {
          sawFlipTurn = true;
          const seq = v.you.flipSeq;
          expect(t.handle(alice.id, { t: 'game', tableId, op: 'act', action: 'flip', amount: seq } as never)).toBeNull();
          // The same tap again (e.g. a reconnect replay) must not flip a second card.
          const after = t.view(alice.id) as HoldemView;
          const before = after.seats[after.you!.seat].up.length;
          t.handle(alice.id, { t: 'game', tableId, op: 'act', action: 'flip', amount: seq } as never);
          expect((t.view(alice.id) as HoldemView).seats[after.you!.seat].up.length).toBe(before);
        } else if (v.you && v.toAct === v.you.seat) {
          const op = v.you.canCheck ? { action: 'check' } : v.you.call <= 20 ? { action: 'call' } : { action: 'fold' };
          expect(t.handle(alice.id, { t: 'game', tableId, op: 'act', ...op } as never)).toBeNull();
        } else vi.advanceTimersByTime(1_000);
        expect(ledger.audit(alice.id).wallet).toBe(ledger.audit(alice.id).ledgerSum);
      }
      expect(hands).toBeGreaterThanOrEqual(3);
      if (tableId !== 'omaha-low-1') expect(sawWild).toBe(true);
      if (tableId === 'midnight-1') expect(sawFlipTurn).toBe(true);
      const net = (ledger.db.prepare("SELECT COALESCE(SUM(payout - amount), 0) s FROM wagers WHERE player_id = ? AND status = 'settled'").get(alice.id) as { s: number }).s;
      expect(ledger.player(alice.id)!.wallet + ledger.inPlay(alice.id)).toBe(1000 + net);
      t.shutdown();
      expect(ledger.inPlay(alice.id)).toBe(0);
    }, 120_000);
  }
});

describe('league teammates in the bot seats', () => {
  it('drafted teammates sit in first with their own bankroll, and their result goes to the team', async () => {
    vi.useFakeTimers();
    const { League, LIVE_SEATS } = await import('../src/league.js');
    const { ledger, club, runtime } = fakeClub();
    const league = new League(ledger);
    const alice = ledger.createPlayer(club.code, 'Alice', 1, { x: 0, y: 0 }).player;
    ledger.setTeam(alice.id, 'red');
    expect(league.draft(club.code, alice.id, 'red-10')).toBeNull(); // the poker shark
    league.assign(club.code, alice.id, 'red-10', 'holdem-1');
    let changed = 0;
    const t = new HoldemTable(tableById('holdem-1')!, { ...runtime, league, teamsChanged: () => changed++ } as never);
    expect(t.sit(alice.id)).toBeNull();
    const v = t.view(alice.id) as HoldemView;
    const mate = v.seats.find((s) => s.mate === 'red-10');
    expect(mate).toMatchObject({ bot: true, team: 'red', name: 'Mei Lin' });
    expect(LIVE_SEATS.has(`${club.code}:red-10`)).toBe(true);
    for (let i = 0; i < 400; i++) vi.advanceTimersByTime(1000);
    t.leave(alice.id);
    for (let i = 0; i < 60; i++) vi.advanceTimersByTime(1000);
    expect(LIVE_SEATS.has(`${club.code}:red-10`)).toBe(false);
    const row = league.view(club.code)[0];
    const logged = (ledger.db.prepare("SELECT COALESCE(SUM(net), 0) s FROM teammate_log WHERE npc_id = 'red-10'").get() as { s: number }).s;
    expect(row.bankroll).toBe(1000 + logged);
    expect(ledger.teamBoard(club.code).season.red).toBe(ledger.teamBoard(club.code).members.find((m) => m.id === alice.id)!.net + logged);
    expect(changed).toBeGreaterThan(0);
    const a = ledger.audit(alice.id);
    expect(a.wallet).toBe(a.ledgerSum);
  }, 60_000);
});
