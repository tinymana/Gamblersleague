/** Keno and the Big Six Money Wheel on the shared rail. */
import { randomInt } from 'node:crypto';
import { WHEEL_LABEL, WHEEL_PAYS, WHEEL_SEGMENTS, drawKeno, kenoPayout, validKenoTicket, wheelPayout, type WheelSpot } from '../../../shared/src/draws.js';
import { LEAGUE } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { KenoView, WheelView } from '../../../shared/src/protocol.js';
import type { GameOp } from './types.js';
import { RailTable, type RailBet, type Resolution } from './railTable.js';

// ---- Big Six -------------------------------------------------------------------------------

const SPOTS = Object.keys(WHEEL_PAYS) as WheelSpot[];

export class WheelTable extends RailTable {
  protected readonly game = 'big-six' as const;
  protected readonly rollButton = true;
  private segment: number | null = null;
  private history: WheelSpot[] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.wheelBetMs, steps: 1, stepMs: t.wheelSpinMs, resultMs: t.wheelResultMs };
  }

  private get landed(): WheelSpot | null {
    return this.segment == null ? null : WHEEL_SEGMENTS[this.segment];
  }

  protected bet(pid: string, op: GameOp): string | null {
    const spot = String(op.spot ?? '') as WheelSpot;
    if (!SPOTS.includes(spot)) return 'Pick $1, $2, $5, $10, $20 or GL.';
    const amount = Number(op.amount);
    const onto = this.bets.find((b) => b.pid === pid && b.spot === spot && b.fresh) ?? null;
    const now = (onto?.amount ?? 0) + amount;
    if (now < this.def.minBet || now > this.def.maxBet) return `Each spot takes ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    return this.put(pid, spot, amount, onto);
  }

  protected play(): void {
    this.segment = randomInt(WHEEL_SEGMENTS.length);
  }

  protected resolve(b: RailBet): Resolution {
    return wheelPayout(b.spot as WheelSpot, b.amount, this.landed!);
  }

  protected afterResolve(): void {
    this.history = [this.landed!, ...this.history].slice(0, 20);
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    return { g: 'big-six', spot: b.spot, result: this.landed!, hit: payout > 0 };
  }

  protected headline(): string {
    const l = this.landed!;
    return `The wheel stops on ${l === 'special' ? 'the GL special' : WHEEL_LABEL[l].split(' ·')[0]}`;
  }

  protected label(b: RailBet): string {
    return WHEEL_LABEL[b.spot as WheelSpot];
  }

  view(forPid: string | null): WheelView {
    const shown = this.phase === 'live' || this.phase === 'result';
    return { kind: 'big-six', ...this.baseView(forPid), segment: shown ? this.segment : null, landed: this.phase === 'result' ? this.landed : null, history: this.history };
  }
}

// ---- keno ----------------------------------------------------------------------------------

const MAX_TICKETS = 5;

export class KenoTable extends RailTable {
  protected readonly game = 'keno' as const;
  private draw: number[] = [];
  private last: number[] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.kenoBetMs, steps: 20, stepMs: t.kenoBallMs, resultMs: t.kenoResultMs };
  }

  protected bet(pid: string, op: GameOp): string | null {
    const numbers = op.numbers;
    if (!validKenoTicket(numbers)) return 'Mark 1 to 10 different numbers from 1 to 80.';
    const amount = Number(op.amount);
    if (amount < this.def.minBet || amount > this.def.maxBet) return `Each ticket is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    if (this.bets.filter((b) => b.pid === pid).length >= MAX_TICKETS) return `Up to ${MAX_TICKETS} tickets a draw.`;
    return this.put(pid, `pick-${numbers.length}`, amount, null, { numbers: [...numbers].sort((a, b) => a - b) });
  }

  protected play(): void {
    this.draw = drawKeno(randomInt);
  }

  protected resolve(b: RailBet): Resolution {
    const r = kenoPayout(b.numbers!, this.draw, b.amount);
    b.hits = r.hits;
    return r.payout;
  }

  protected afterResolve(): void {
    this.last = this.draw;
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    return { g: 'keno', spot: b.spot, result: `${b.hits}/${b.numbers!.length}`, hit: payout > 0, picks: b.numbers!.length, hits: b.hits };
  }

  protected headline(): string {
    return `Keno draw ${this.roundNo} is in`;
  }

  protected label(b: RailBet): string {
    return `Pick ${b.numbers!.length}`;
  }

  view(forPid: string | null): KenoView {
    const live = this.phase === 'live' || this.phase === 'result';
    const base = this.baseView(forPid);
    // While the balls come out, show your hits so far on each ticket.
    if (live) {
      const seen = new Set(this.draw.slice(0, this.shown));
      for (const b of base.myBets) if (b.numbers && b.payout == null) b.hits = b.numbers.filter((n) => seen.has(n)).length;
    }
    return { kind: 'keno', ...base, drawn: live ? this.draw.slice(0, this.shown) : [], last: this.last };
  }
}
