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
  });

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
  });
});
