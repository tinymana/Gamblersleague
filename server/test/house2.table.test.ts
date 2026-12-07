import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';
import { WarTable } from '../src/tables/warTable.js';
import { VideoPokerTable } from '../src/tables/videoPokerTable.js';
import { StudTable } from '../src/tables/studTable.js';
import { tableById } from '../../shared/src/config.js';
import type { StudView, VideoPokerView, WarView } from '../../shared/src/protocol.js';

function setup() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('Back Room Night');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
  const b = ledger.createPlayer(club.code, 'Bee', 2, { x: 0, y: 0 }).player;
  const toasts: string[] = [];
  const seats = new Map<string, string>();
  const runtime = {
    ledger, code: club.code, nameOf: (id: string) => ledger.player(id)!.name, colorOf: () => 0,
    toastPlayer: (_: string, t: string) => toasts.push(t), afterSettlement: () => {}, refreshPlayer: () => {}, pushTable: () => {}, broadcastToast: () => {},
    seatedAt: (pid: string) => seats.get(pid) ?? null, onSeated: (pid: string, t: string) => void seats.set(pid, t), onUnseated: (pid: string) => void seats.delete(pid),
  };
  const balanced = () => [a.id, b.id].every((id) => { const r = ledger.audit(id); return r.wallet === r.ledgerSum; });
  return { ledger, club, a, b, runtime: runtime as never, toasts, balanced };
}
const op = (tableId: string, o: Record<string, unknown>) => ({ t: 'game', tableId, ...o }) as never;
afterEach(() => vi.useRealTimers());

describe('Casino War table', () => {
  it('rounds settle in the ledger; ties go to war or surrender, and the timeout goes to war', () => {
    vi.useFakeTimers();
    const s = setup();
    const t = new WarTable(tableById('war-1')!, s.runtime);
    expect(t.sit(s.a.id)).toBeNull();
    expect(t.sit(s.b.id)).toBeNull();
    let rounds = 0, wars = 0, surrenders = 0;
    for (let k = 0; k < 4000 && (rounds < 60 || wars < 1 || surrenders < 1); k++) {
      const v = t.view(s.a.id) as WarView;
      if (v.phase === 'betting') {
        for (const id of [s.a.id, s.b.id]) {
          const mine = v.seats.find((x) => x.playerId === id)!;
          if (!mine.bet) expect(t.handle(id, op('war-1', { op: 'bet', amount: 10, side: 5 }))).toBeNull();
        }
        for (const id of [s.a.id, s.b.id]) t.handle(id, op('war-1', { op: 'deal' }));
      } else if (v.phase === 'decide') {
        // Ace goes to war; Bee surrenders (or times out into war half the time).
        const va = t.view(s.a.id) as WarView, vb = t.view(s.b.id) as WarView;
        if (va.canChoose) { expect(t.handle(s.a.id, op('war-1', { op: 'war', play: true }))).toBeNull(); wars++; }
        if (vb.canChoose) {
          if (rounds % 2) { t.handle(s.b.id, op('war-1', { op: 'war', play: false })); surrenders++; } else { vi.advanceTimersByTime(30_000); wars++; }
        }
        vi.advanceTimersByTime(100);
      } else {
        if (v.phase === 'done' && v.round > rounds) rounds = v.round;
        vi.advanceTimersByTime(1_000);
      }
      expect(s.balanced()).toBe(true);
    }
    expect(rounds).toBeGreaterThanOrEqual(60);
    expect(wars).toBeGreaterThan(0);
    for (const id of [s.a.id, s.b.id]) {
      const net = (s.ledger.db.prepare("SELECT COALESCE(SUM(payout - amount), 0) n FROM wagers WHERE player_id = ? AND status = 'settled'").get(id) as { n: number }).n;
      expect(s.ledger.player(id)!.wallet + s.ledger.inPlay(id)).toBe(1000 + net);
    }
    t.shutdown();
  }, 60_000);
});

describe('Three Card Draw table', () => {
  it('you swap one card once, then decide; the hand settles with the ledger balanced', () => {
    vi.useFakeTimers();
    const s = setup();
    const t = new StudTable(tableById('tcd-1')!, s.runtime);
    t.sit(s.a.id);
    let swaps = 0, hands = 0;
    for (let k = 0; k < 3000 && hands < 25; k++) {
      const v = t.view(s.a.id) as StudView;
      const me = v.seats.find((x) => x.playerId === s.a.id)!;
      if (v.phase === 'betting') {
        if (!me.ante) expect(t.handle(s.a.id, op('tcd-1', { op: 'bet', amount: 10, side: 50 }))).toBeNull();
        t.handle(s.a.id, op('tcd-1', { op: 'deal' }));
      } else if (v.canSwap) {
        const before = me.cards.map((c) => JSON.stringify(c));
        expect(t.handle(s.a.id, op('tcd-1', { op: 'swap', amount: 0 }))).toBeNull();
        const after = (t.view(s.a.id) as StudView).seats.find((x) => x.playerId === s.a.id)!.cards.map((c) => JSON.stringify(c));
        expect(after.slice(1)).toEqual(before.slice(1));
        expect(after[0]).not.toEqual(before[0]);
        t.handle(s.a.id, op('tcd-1', { op: 'swap', amount: 1 })); // once only
        expect((t.view(s.a.id) as StudView).seats.find((x) => x.playerId === s.a.id)!.cards.map((c) => JSON.stringify(c))).toEqual(after);
        expect((t.view(s.a.id) as StudView).canSwap).toBe(false);
        swaps++;
      } else if (v.canDecide) {
        expect(t.handle(s.a.id, op('tcd-1', { op: 'decide', play: true }))).toBeNull();
      } else {
        if (v.phase === 'done' && v.round > hands) {
          hands = v.round;
          expect(me.side).toBe(0); // no Pair Plus at Three Card Draw
        }
        vi.advanceTimersByTime(1_000);
      }
      expect(s.balanced()).toBe(true);
    }
    expect(hands).toBeGreaterThanOrEqual(25);
    expect(swaps).toBeGreaterThanOrEqual(25);
    t.shutdown();
  }, 60_000);
});

describe('Jacks or Better machine', () => {
  it('deal takes the bet, the draw settles it with the pay table; a double tap does nothing', () => {
    const s = setup();
    const t = new VideoPokerTable(tableById('jacks-1')!, s.runtime);
    expect(t.handle(s.a.id, op('jacks-1', { op: 'deal', amount: 6, side: 5 }))).toMatch(/1 to 5 coins/);
    expect(t.handle(s.a.id, op('jacks-1', { op: 'deal', amount: 5, side: 3 }))).toMatch(/Coins are/);
    let hands = 0, paid = 0;
    for (let k = 0; k < 200; k++) {
      expect(t.handle(s.a.id, op('jacks-1', { op: 'deal', amount: 5, side: 1 }))).toBeNull();
      expect(t.handle(s.a.id, op('jacks-1', { op: 'deal', amount: 5, side: 1 }))).toBeNull(); // double tap
      expect(s.ledger.inPlay(s.a.id)).toBe(5);
      const v = t.view(s.a.id) as VideoPokerView;
      expect(v.hand!.cards).toHaveLength(5);
      t.handle(s.a.id, op('jacks-1', { op: 'draw', amount: 0b00011 })); // hold the first two
      const after = t.view(s.a.id) as VideoPokerView;
      expect(after.hand).toBeNull();
      expect(after.last!.cards.slice(0, 2)).toEqual(v.hand!.cards.slice(0, 2));
      if (after.last!.payout) paid++;
      hands++;
      expect(s.balanced()).toBe(true);
      expect(s.ledger.inPlay(s.a.id)).toBe(0);
    }
    expect(paid).toBeGreaterThan(20);
    const rounds = (s.ledger.db.prepare("SELECT COUNT(*) n FROM rounds WHERE game = 'jacks-or-better' AND status = 'settled'").get() as { n: number }).n;
    expect(rounds).toBe(hands);
  });
});
