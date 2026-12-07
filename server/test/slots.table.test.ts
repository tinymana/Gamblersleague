import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';
import { SlotTable } from '../src/tables/slotTable.js';
import { tableById } from '../../shared/src/config.js';
import { SLOTS } from '../../shared/src/slots.js';
import type { SlotView } from '../../shared/src/protocol.js';

function setup() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('Slots Night');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
  return { ledger, club, a };
}

describe('slot jackpot ledger', () => {
  it('a spin takes the bet, grows the jackpot by 2%, and pays line wins in one step', () => {
    const { ledger, club, a } = setup();
    expect(ledger.jackpot(club.code).amount).toBe(SLOTS.jackpotSeed);
    const r = ledger.spinSlot(club.code, a.id, 'slots-red', 100, { payout: 250, jackpot: false, share: 1, detail: {}, summary: {} });
    expect(r).toMatchObject({ ok: true, payout: 250, jackpotWon: 0, jackpot: SLOTS.jackpotSeed + 2 });
    expect(ledger.player(a.id)!.wallet).toBe(1150);
    expect(ledger.audit(a.id)).toEqual({ wallet: 1150, ledgerSum: 1150 });
  });

  it('five crowns pay the jackpot (a share below the full bet) and it reseeds', () => {
    const { ledger, club, a } = setup();
    ledger.jackpot(club.code);
    ledger.db.prepare('UPDATE jackpots SET cents = 5000000 WHERE club_code = ?').run(club.code);
    const small = ledger.spinSlot(club.code, a.id, 'slots-red', 10, { payout: 0, jackpot: true, share: 0.1, detail: {}, summary: {} });
    expect(small).toMatchObject({ ok: true, jackpotWon: 5000, jackpot: 45000 }); // 10% of 50,000 (the slice lands first)
    const full = ledger.spinSlot(club.code, a.id, 'slots-blue', 100, { payout: 0, jackpot: true, share: 1, detail: {}, summary: {} });
    expect(full).toMatchObject({ ok: true, jackpotWon: 45002, jackpot: SLOTS.jackpotSeed });
    const jp = ledger.jackpot(club.code);
    expect(jp).toMatchObject({ hits: 2, lastWinner: a.id, lastAmount: 45002 });
    const p = ledger.player(a.id)!;
    expect(ledger.audit(a.id)).toEqual({ wallet: p.wallet, ledgerSum: p.wallet });
  });

  it('a spin you can’t afford changes nothing — not even the jackpot', () => {
    const { ledger, club, a } = setup();
    const r = ledger.spinSlot(club.code, a.id, 'slots-red', 5000, { payout: 0, jackpot: false, share: 1, detail: {}, summary: {} });
    expect(r.ok).toBe(false);
    expect(ledger.jackpot(club.code).amount).toBe(SLOTS.jackpotSeed);
    expect(ledger.db.prepare("SELECT COUNT(*) n FROM rounds WHERE game = 'slots'").get()).toEqual({ n: 0 });
  });
});

describe('slot cabinet', () => {
  it('spins through the table, ignores a double tap, and only shows you your own spins', () => {
    vi.useFakeTimers();
    const { ledger, club, a } = setup();
    const b = ledger.createPlayer(club.code, 'Bee', 2, { x: 0, y: 0 }).player;
    const toasts: string[] = [];
    const runtime = {
      ledger, code: club.code, nameOf: (id: string) => ledger.player(id)!.name, broadcastToast: (t: string) => toasts.push(t),
      afterSettlement: () => {}, broadcastJackpot: () => {}, refreshPlayer: () => {}, pushTable: () => {},
    };
    const t = new SlotTable(tableById('slots-red')!, runtime as never);
    expect(t.handle(a.id, { t: 'game', tableId: 'slots-red', op: 'spin', amount: 15 } as never)).toMatch(/Pick a bet/);
    expect(t.handle(a.id, { t: 'game', tableId: 'slots-red', op: 'spin', amount: 20 } as never)).toBeNull();
    expect(t.handle(a.id, { t: 'game', tableId: 'slots-red', op: 'spin', amount: 20 } as never)).toBeNull(); // double tap
    expect(ledger.db.prepare("SELECT COUNT(*) n FROM rounds WHERE game = 'slots'").get()).toEqual({ n: 1 });
    vi.advanceTimersByTime(1000);
    for (let k = 0; k < 50; k++) { t.handle(a.id, { t: 'game', tableId: 'slots-red', op: 'spin', amount: 10 } as never); vi.advanceTimersByTime(1000); }
    const mine = t.view(a.id) as SlotView;
    expect(mine.last).not.toBeNull();
    expect(mine.last!.grid).toHaveLength(5);
    expect((t.view(b.id) as SlotView).last).toBeNull();
    expect(mine.jackpot.amount).toBeGreaterThan(SLOTS.jackpotSeed);
    expect(ledger.audit(a.id).wallet).toBe(ledger.audit(a.id).ledgerSum);
    vi.useRealTimers();
  });
});
