/** Shared plumbing for seated house tables: seats, room checks, one countdown timer. */
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { ClubRuntime } from '../club.js';

export abstract class SeatedBase {
  seats: (string | null)[];
  protected timer: NodeJS.Timeout | null = null;
  protected deadline: number | null = null;

  constructor(readonly def: TableDef, protected club: ClubRuntime) {
    this.seats = Array(def.seats).fill(null);
  }

  seatOf(pid: string): number {
    return this.seats.indexOf(pid);
  }

  protected setTimer(ms: number, fn: () => void): void {
    this.clearTimer();
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deadline = null;
      try {
        fn();
      } catch (e) {
        console.error(`[${this.def.id}] timer error`, e);
      }
    }, ms);
  }

  protected clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  protected msLeft(): number | null {
    return this.deadline ? Math.max(0, this.deadline - Date.now()) : null;
  }

  /** Can this player use the table's room right now? Returns a reason when not. */
  protected roomBlock(pid: string): string | null {
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not play.';
    const room = roomById(this.def.room);
    if (!meetsRoom(this.club.ledger.bankroll(pid), room)) return `${room.name} needs a ${fmt(room.minBankroll)} net worth.`;
    return null;
  }

  sit(pid: string): string | null {
    if (this.seatOf(pid) >= 0) return null;
    const block = this.roomBlock(pid);
    if (block) return block;
    if (this.club.seatedAt(pid)) return 'Leave your other table first.';
    const seat = this.seats.indexOf(null);
    if (seat < 0) return 'Table is full. You can still watch.';
    this.seats[seat] = pid;
    this.club.onSeated(pid, this.def.id, seat);
    this.push();
    return null;
  }

  protected freeSeat(pid: string, reason?: string): void {
    const s = this.seatOf(pid);
    if (s < 0) return;
    this.seats[s] = null;
    this.club.onUnseated(pid);
    if (reason) this.club.toastPlayer(pid, reason, 'warn');
    this.club.refreshPlayer(pid);
  }

  protected push(): void {
    this.club.pushTable(this.def.id);
  }
}
