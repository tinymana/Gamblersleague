/** Craps and sic bo on the shared rail. */
import { randomInt } from 'node:crypto';
import {
  CRAPS_BETS, CRAPS_LABEL, MAX_ODDS, SICBO_LABEL, crapsBetOpen, crapsUnit, nextPoint, resolveCraps, sicBoPayout, validSicBo,
  type CrapsBet, type SicBoBet,
} from '../../../shared/src/dice.js';
import { LEAGUE } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { CrapsView, SicBoView } from '../../../shared/src/protocol.js';
import type { GameOp } from './types.js';
import { RailTable, type RailBet, type Resolution } from './railTable.js';

const die = () => 1 + randomInt(6);

// ---- sic bo --------------------------------------------------------------------------------

export class SicBoTable extends RailTable {
  protected readonly game = 'sic-bo' as const;
  protected readonly rollButton = true;
  private dice: number[] | null = null;
  private history: number[][] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.sicBoBetMs, steps: 1, stepMs: t.sicBoShakeMs, resultMs: t.sicBoResultMs };
  }

  protected bet(pid: string, op: GameOp): string | null {
    const spot = String(op.spot ?? '');
    if (!validSicBo(spot)) return 'Pick Small, Big, a total or a single number.';
    const amount = Number(op.amount);
    const onto = this.bets.find((b) => b.pid === pid && b.spot === spot && b.fresh) ?? null;
    const now = (onto?.amount ?? 0) + amount;
    if (now < this.def.minBet || now > this.def.maxBet) return `Each spot takes ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    return this.put(pid, spot, amount, onto);
  }

  protected play(): void {
    this.dice = [die(), die(), die()];
  }

  protected resolve(b: RailBet): Resolution {
    return sicBoPayout(b.spot as SicBoBet, b.amount, this.dice!);
  }

  protected afterResolve(): void {
    this.history = [this.dice!, ...this.history].slice(0, 16);
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    return { g: 'sic-bo', spot: b.spot, result: this.dice!.join('-'), hit: payout > 0 };
  }

  protected headline(): string {
    const d = this.dice!;
    const total = d[0] + d[1] + d[2];
    const triple = d[0] === d[1] && d[1] === d[2];
    return `${d.join(' · ')} — total ${total}${triple ? ', a triple' : total <= 10 ? ', Small' : ', Big'}`;
  }

  protected label(b: RailBet): string {
    return SICBO_LABEL(b.spot);
  }

  view(forPid: string | null): SicBoView {
    return { kind: 'sic-bo', ...this.baseView(forPid), dice: this.phase === 'betting' || this.phase === 'idle' ? null : this.dice, history: this.history };
  }
}

// ---- craps ---------------------------------------------------------------------------------

const CALLS: Record<number, string> = { 2: 'Aces! Craps two', 3: 'Ace-deuce, craps three', 11: 'Yo-leven!', 12: 'Midnight! Craps twelve' };

export class CrapsTable extends RailTable {
  protected readonly game = 'craps' as const;
  protected readonly rollButton = true;
  private point: number | null = null;
  /** The point before the current roll (bets resolve against it). */
  private pointBefore: number | null = null;
  private dice: [number, number] | null = null;
  private history: number[] = [];
  private shooter: string | null = null;
  private call = 'Coming out!';

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.crapsBetMs, steps: 1, stepMs: t.crapsRollMs, resultMs: t.crapsResultMs };
  }

  join(pid: string): void {
    if (!this.shooter || !this.present.has(this.shooter)) this.shooter = pid;
    super.join(pid);
  }

  protected bet(pid: string, op: GameOp): string | null {
    const spot = String(op.spot ?? '');
    const amount = Number(op.amount);
    if (spot.startsWith('odds:')) return this.odds(pid, spot.slice(5), amount);
    if (!CRAPS_BETS.includes(spot as CrapsBet)) return 'Pick a spot on the layout.';
    const bet = spot as CrapsBet;
    const closed = crapsBetOpen(bet, this.point);
    if (closed) return closed;
    const unit = crapsUnit(bet);
    if (amount % unit) return `${CRAPS_LABEL[bet]} goes down in multiples of ${unit}.`;
    const onto = this.bets.find((b) => b.pid === pid && b.spot === bet && b.fresh && b.point === null) ?? null;
    const now = (onto?.amount ?? 0) + amount;
    if (now < this.def.minBet || now > this.def.maxBet) return `Each bet is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    return this.put(pid, bet, amount, onto);
  }

  /** Odds behind your own line or come bet once it has a point. */
  private odds(pid: string, betId: string, amount: number): string | null {
    const b = this.bets.find((x) => x.id === betId && x.pid === pid);
    if (!b || !['pass', 'dont_pass', 'come', 'dont_come'].includes(b.spot)) return 'Odds go behind your Pass, Don’t Pass or Come bets.';
    const own = b.spot === 'pass' || b.spot === 'dont_pass' ? this.point : b.point;
    if (own === null || ((b.spot === 'pass' || b.spot === 'dont_pass') && b.fresh)) return 'Odds go on once your bet has a point.';
    if (b.odds + amount > b.amount * MAX_ODDS) return `Odds are capped at ${MAX_ODDS}× your bet (${fmt(b.amount * MAX_ODDS)}).`;
    return this.put(pid, b.spot, amount, b, { odds: amount });
  }

  protected play(): void {
    this.dice = [die(), die()];
    this.pointBefore = this.point;
  }

  protected resolve(b: RailBet): Resolution {
    const [d1, d2] = this.dice!;
    const r = resolveCraps({ bet: b.spot as CrapsBet, amount: b.amount, point: b.point, odds: b.odds }, d1, d2, this.pointBefore);
    if (r.kind === 'stay') {
      if (r.moveTo) b.point = r.moveTo;
      return 'stay';
    }
    return r.kind === 'win' ? r.payout : r.kind === 'push' ? b.amount + b.odds : 0;
  }

  protected afterResolve(): void {
    const [d1, d2] = this.dice!;
    const t = d1 + d2;
    const before = this.pointBefore;
    this.point = nextPoint(before, t);
    this.history = [t, ...this.history].slice(0, 20);
    if (before === null) this.call = t === 7 ? 'Seven, winner on the come-out!' : CALLS[t] ?? `The point is ${t}. Mark it!`;
    else if (t === before) this.call = `${t}, winner! The point is made${d1 === d2 ? ' the hard way' : ''}.`;
    else if (t === 7) {
      this.call = 'Seven out! Line away.';
      this.nextShooter();
    } else this.call = CALLS[t] ?? `${t}${d1 === d2 ? ' the hard way' : ''}. The point is ${before}.`;
  }

  private nextShooter(): void {
    const order = [...this.present];
    if (!order.length) return void (this.shooter = null);
    const i = this.shooter ? order.indexOf(this.shooter) : -1;
    this.shooter = order[(i + 1) % order.length];
  }

  protected keepRolling(): boolean {
    return this.present.size > 0;
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    return { g: 'craps', spot: b.spot, result: String(this.dice![0] + this.dice![1]), hit: payout > b.amount + b.odds };
  }

  protected headline(): string {
    const [d1, d2] = this.dice!;
    return `${d1 + d2} (${d1}-${d2}). ${this.call}`;
  }

  protected label(b: RailBet): string {
    const base = CRAPS_LABEL[b.spot as CrapsBet] ?? b.spot;
    return b.point && (b.spot === 'come' || b.spot === 'dont_come') ? `${base} on ${b.point}` : base;
  }

  view(forPid: string | null): CrapsView {
    return {
      kind: 'craps', ...this.baseView(forPid), point: this.point,
      dice: this.phase === 'betting' || this.phase === 'idle' ? (this.dice ?? null) : this.dice,
      history: this.history, shooter: this.shooter ? this.club.nameOf(this.shooter) : null, call: this.call,
    };
  }
}
