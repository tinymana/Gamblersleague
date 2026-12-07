/**
 * Rail games: one shared timed round for everyone at the table, like the roulette wheel.
 * Bets go down while the clock runs, then the round plays out (dice, the wheel, the keno draw)
 * and settles. Craps bets can stay up between rolls: those are carried into the next roll's
 * ledger round, so every wager settles exactly once, on the roll that decides it.
 */
import { randomUUID } from 'node:crypto';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { RailBetView, TableSummary } from '../../../shared/src/protocol.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

export interface RailBet {
  id: string;
  pid: string;
  spot: string;
  wagerId: string;
  amount: number;
  odds: number;
  point: number | null;
  payout: number | null;
  /** Put down in the current betting window (clearable). */
  fresh: boolean;
  numbers?: number[];
  hits?: number;
}

/** Chips returned for a bet, or 'stay' when it rides to the next round. */
export type Resolution = number | 'stay';

export interface RailTiming {
  betMs: number;
  /** How many reveal steps the round has (keno balls; 1 for dice and the wheel), and their spacing. */
  steps: number;
  stepMs: number;
  resultMs: number;
}

export abstract class RailTable implements GameTable {
  phase: 'idle' | 'betting' | 'live' | 'result' = 'idle';
  /** Craps and sic bo: a Roll button. Once everyone here with a bet down has pressed it, the round goes now. */
  protected readonly rollButton: boolean = false;
  private ready = new Set<string>();
  protected present = new Set<string>();
  protected bets: RailBet[] = [];
  /** Bets settled by the last round, shown with their payouts until the next window opens. */
  protected settled: RailBet[] = [];
  protected roundId: string | null = null;
  protected roundNo = 0;
  /** Reveal steps shown so far in the live phase. */
  protected shown = 0;
  /** Chips each player has put down in this betting window (the per-round table limit). */
  private window = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;

  /** Ledger game id and analytics key. */
  protected abstract readonly game: 'craps' | 'sic-bo' | 'big-six' | 'keno' | 'bingo' | 'red-dog';
  protected abstract timing(): RailTiming;
  /** Validate and place a bet (call `put`). Returns an error message, or null. */
  protected abstract bet(pid: string, op: GameOp): string | null;
  /** Decide the outcome when betting closes. */
  protected abstract play(): void;
  protected abstract resolve(b: RailBet): Resolution;
  protected abstract detail(b: RailBet, payout: number): WagerDetail;
  /** One line for the result toast, e.g. "Total 11, Big wins". */
  protected abstract headline(): string;
  protected abstract label(b: RailBet): string;
  /** After every bet is resolved (craps moves its point and shooter here). */
  protected afterResolve(): void {}
  /** How long to hold after reveal step `shown` (default: the timing's step length). Red Dog holds for decisions. */
  protected stepDelay(_shown: number): number {
    return this.timing().stepMs;
  }

  /** Whether the next window should open even with nobody watching (never, by default). */
  /** Called as each reveal step goes out (Red Dog deals its third card here). */
  protected afterStep(_shown: number): void {}

  protected keepRolling(): boolean {
    return false;
  }

  constructor(readonly def: TableDef, protected club: ClubRuntime) {}

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  protected setTimer(ms: number, fn: () => void): void {
    if (this.timer) clearTimeout(this.timer);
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

  join(pid: string): void {
    this.present.add(pid);
    if (this.phase === 'idle') this.openBetting();
    this.push();
  }

  part(pid: string): void {
    this.present.delete(pid);
    this.push();
  }

  protected openBetting(): void {
    this.phase = 'betting';
    this.settled = [];
    this.window.clear();
    this.ready.clear();
    for (const b of this.bets) b.fresh = false;
    this.setTimer(this.timing().betMs, () => this.close());
    this.push();
  }

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'clear') return this.clear(pid);
    if (op.op === 'roll') return this.rollNow(pid);
    if (op.op !== 'bet') return 'Unknown move.';
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not bet.';
    const room = roomById(this.def.room);
    if (!meetsRoom(this.club.ledger.bankroll(pid), room)) return `${room.name} needs a ${fmt(room.minBankroll)} net worth.`;
    if (this.phase === 'idle') this.openBetting();
    if (this.phase !== 'betting') return 'No more bets — wait for the next round.';
    const amount = Number(op.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) return 'Bets are whole chips.';
    const err = this.bet(pid, op);
    if (err) return err;
    this.present.add(pid);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  /** Room left under the per-round table limit for this player. */
  protected roomLeft(pid: string): number {
    return (this.def.maxTotal ?? Infinity) - (this.window.get(pid) ?? 0);
  }

  /**
   * Put chips down: onto `onto` (adding to a bet already on the felt) or as a new bet. Checks the
   * per-round limit and the wallet; the ledger round opens on the first bet.
   */
  protected put(pid: string, spot: string, amount: number, onto: RailBet | null, extra: Partial<RailBet> = {}): string | null {
    if (amount > this.roomLeft(pid)) return `Table limit is ${fmt(this.def.maxTotal!)} chips a round.`;
    if (onto) {
      if (!this.club.ledger.increaseWager(onto.wagerId, amount)) return 'Not enough chips in your wallet.';
      if (extra.odds) onto.odds += amount;
      else onto.amount += amount;
    } else {
      if (!this.roundId) this.roundId = this.club.ledger.openRound(this.club.code, this.def.id, this.game);
      const res = this.club.ledger.placeWager(pid, this.roundId, amount, { game: this.game, spot, ...(extra.numbers ? { numbers: extra.numbers } : {}) }, roomById(this.def.room).minBankroll);
      if (!res.ok) return res.error;
      this.bets.push({ id: randomUUID().slice(0, 8), pid, spot, wagerId: res.wagerId, amount, odds: 0, point: null, payout: null, fresh: true, ...extra });
    }
    this.window.set(pid, (this.window.get(pid) ?? 0) + amount);
    return null;
  }

  /** Players here with chips on the felt this round (riding bets count). */
  private bettors(): string[] {
    return [...new Set(this.bets.map((b) => b.pid))].filter((pid) => this.present.has(pid));
  }

  /** Roll: you're ready. When everyone here with a bet is ready, the round starts without waiting for the clock. */
  private rollNow(pid: string): string | null {
    if (!this.rollButton) return 'Unknown move.';
    if (this.phase !== 'betting') return this.phase === 'idle' ? 'Place a bet first.' : (this.game === 'big-six' ? 'The wheel is already spinning.' : this.game === 'red-dog' ? 'The cards are already out.' : 'The dice are already rolling.');
    if (!this.bets.some((b) => b.pid === pid)) return 'Place a bet first.';
    this.ready.add(pid);
    if (this.bettors().every((p) => this.ready.has(p))) {
      this.clearTimer();
      this.close();
      return null;
    }
    this.push();
    return null;
  }

  private clear(pid: string): string | null {
    if (this.phase !== 'betting') return 'Bets are locked for this round.';
    const mine = this.bets.filter((b) => b.pid === pid && b.fresh);
    if (!mine.length) return 'You have no new bets to take back.';
    for (const b of mine) this.club.ledger.refundWager(b.wagerId);
    this.bets = this.bets.filter((b) => !(b.pid === pid && b.fresh));
    this.window.delete(pid);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  private close(): void {
    this.play();
    this.roundNo++;
    this.phase = 'live';
    this.shown = 0;
    this.step();
  }

  private step(): void {
    this.shown++;
    this.afterStep(this.shown);
    this.push();
    this.setTimer(this.stepDelay(this.shown), () => (this.shown < this.timing().steps ? this.step() : this.settle()));
  }

  private settle(): void {
    const payouts = new Map<string, number>();
    const details = new Map<string, unknown>();
    const stay: RailBet[] = [];
    const done: RailBet[] = [];
    for (const b of this.bets) {
      const r = this.resolve(b);
      if (r === 'stay') {
        stay.push(b);
        continue;
      }
      b.payout = r;
      payouts.set(b.wagerId, r);
      details.set(b.wagerId, this.detail(b, r));
      done.push(b);
    }
    this.afterResolve();
    if (this.roundId) {
      const next = stay.length ? this.club.ledger.openRound(this.club.code, this.def.id, this.game) : null;
      const ev = this.club.ledger.settleAndCarry(this.roundId, payouts, stay.map((b) => b.wagerId), next, { table: this.def.id, round: this.roundNo, result: this.headline() }, details);
      this.roundId = next;
      const per = new Map<string, number>();
      for (const b of done) per.set(b.pid, (per.get(b.pid) ?? 0) + b.payout! - b.amount - b.odds);
      const head = this.headline();
      for (const [pid, net] of per) {
        this.club.toastPlayer(pid, `${head}${/[.!?]$/.test(head) ? '' : '.'} ${net > 0 ? `You won ${fmt(net)}` : net < 0 ? `You lost ${fmt(-net)}` : 'You broke even'}.`, net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
      }
      this.club.afterSettlement(ev);
    }
    this.bets = stay;
    this.settled = done;
    this.phase = 'result';
    this.push();
    this.setTimer(this.timing().resultMs, () => {
      if (this.present.size || this.keepRolling()) this.openBetting();
      else {
        this.phase = 'idle';
        this.push();
      }
    });
  }

  shutdown(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.roundId) this.club.ledger.voidRound(this.roundId);
  }

  protected msLeft(): number | null {
    return this.deadline && (this.phase === 'betting' || this.phase === 'result') ? Math.max(0, this.deadline - Date.now()) : null;
  }

  protected betView(b: RailBet): RailBetView {
    return {
      id: b.id, spot: b.spot, label: this.label(b), amount: b.amount, odds: b.odds, point: b.point, payout: b.payout, fresh: b.fresh,
      ...(b.numbers ? { numbers: b.numbers, hits: b.hits } : {}),
    };
  }

  /** The parts of the view every rail game shares. */
  protected baseView(forPid: string | null) {
    const totals: Record<string, number> = {};
    const per = new Map<string, number>();
    const all = [...this.bets, ...this.settled];
    for (const b of all) {
      totals[b.spot] = (totals[b.spot] ?? 0) + b.amount + b.odds;
      per.set(b.pid, (per.get(b.pid) ?? 0) + b.amount + b.odds);
    }
    for (const pid of this.present) if (!per.has(pid)) per.set(pid, 0);
    const mine = forPid ? all.filter((b) => b.pid === forPid) : [];
    return {
      tableId: this.def.id, phase: this.phase, msLeft: this.msLeft(), round: this.roundNo,
      roll: this.rollButton ? {
        can: !!forPid && this.phase === 'betting' && this.bets.some((b) => b.pid === forPid) && !this.ready.has(forPid),
        ready: !!forPid && this.ready.has(forPid),
        waiting: this.phase === 'betting' ? this.bettors().filter((p) => !this.ready.has(p)).length : 0,
      } : null,
      myBets: mine.map((b) => this.betView(b)),
      myTotal: forPid ? (this.window.get(forPid) ?? 0) : 0,
      totals,
      players: [...per].map(([id, total]) => ({ id, name: this.club.nameOf(id), color: this.club.colorOf(id), total })),
    };
  }

  summary(): TableSummary {
    return { id: this.def.id, players: this.present.size, phase: this.phase, active: this.phase === 'live' || this.bets.length > 0 };
  }

  protected push(): void {
    this.club.pushTable(this.def.id);
  }

  abstract view(forPid: string | null): ReturnType<GameTable['view']>;
}
