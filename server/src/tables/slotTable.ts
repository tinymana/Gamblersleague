/**
 * League slot cabinets (Red and Blue). Anyone can spin; each spin is one atomic ledger step that
 * takes the bet, grows the club's running jackpot, pays line and scatter wins, and pays the
 * jackpot on five crowns (Ledger.spinSlot). Reel stops come from crypto randomness.
 */
import { randomInt } from 'node:crypto';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { SLOTS, evaluateSpin, jackpotShare, spinPayout, spinStops } from '../../../shared/src/slots.js';
import type { SlotSpinView, SlotView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

/** Fastest a player may spin (the reels take about this long to stop on screen). */
const MIN_SPIN_MS = 900;

export class SlotTable implements GameTable {
  private last = new Map<string, SlotSpinView>();
  private lastAt = new Map<string, number>();
  private recent: SlotView['recent'] = [];
  private spins = 0;

  constructor(readonly def: TableDef, private club: ClubRuntime) {}

  handle(pid: string, op: GameOp): string | null {
    if (op.op !== 'spin') return 'Unknown move.';
    const bet = Number(op.amount);
    if (!(SLOTS.bets as readonly number[]).includes(bet)) return `Pick a bet: ${SLOTS.bets.join(', ')}.`;
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not play.';
    if (!meetsRoom(this.club.ledger.bankroll(pid), roomById(this.def.room))) return 'Your bankroll is below this room’s threshold.';
    const now = Date.now();
    if (now - (this.lastAt.get(pid) ?? 0) < MIN_SPIN_MS) return null; // a double tap: ignore
    this.lastAt.set(pid, now);
    const outcome = evaluateSpin(spinStops(randomInt));
    const payout = spinPayout(outcome, bet);
    const res = this.club.ledger.spinSlot(this.club.code, pid, this.def.id, bet, {
      payout, jackpot: outcome.jackpot, share: jackpotShare(bet),
      detail: { g: 'slots', bet, multiple: outcome.multiple, lines: outcome.lines.length, scatter: outcome.scatter.count, jackpot: outcome.jackpot, top: outcome.lines.slice().sort((a, b) => b.pays - a.pays)[0]?.symbol ?? null },
      summary: { table: this.def.id, stops: outcome.stops },
    });
    if (!res.ok) return res.error;
    const view: SlotSpinView = {
      spin: ++this.spins, bet, stops: outcome.stops, grid: outcome.grid, lines: outcome.lines, scatter: outcome.scatter,
      payout: res.payout, jackpotWon: res.jackpotWon,
    };
    this.last.set(pid, view);
    const name = this.club.nameOf(pid);
    if (res.jackpotWon > 0) {
      this.club.broadcastToast(`🎰 ${name} hit the League Jackpot for ${fmt(res.jackpotWon)} on ${this.def.name}!`, 'win');
    } else if (res.payout >= bet * 25) {
      this.club.broadcastToast(`${name} wins ${fmt(res.payout)} on ${this.def.name}.`, 'info');
    }
    if (res.jackpotWon > 0 || res.payout >= bet * 10) {
      this.recent.unshift({ name, payout: res.payout, jackpot: res.jackpotWon > 0, at: now });
      this.recent = this.recent.slice(0, 6);
    }
    this.club.afterSettlement(res.events);
    this.club.broadcastJackpot();
    this.club.refreshPlayer(pid);
    this.club.pushTable(this.def.id);
    return null;
  }

  view(forPid: string | null): SlotView {
    const jp = this.club.ledger.jackpot(this.club.code);
    return {
      kind: 'slots', tableId: this.def.id, cabinet: this.def.cabinet ?? 'red', bets: [...SLOTS.bets],
      jackpot: { amount: jp.amount, hits: jp.hits, lastWinner: jp.lastWinner ? this.club.nameOf(jp.lastWinner) : null, lastAmount: jp.lastAmount },
      last: forPid ? this.last.get(forPid) ?? null : null,
      recent: this.recent,
    };
  }

  summary(): TableSummary {
    const active = [...this.lastAt.values()].filter((t) => Date.now() - t < 120_000).length;
    return { id: this.def.id, players: active, phase: 'open', active: active > 0 };
  }

  shutdown(): void {}
}
