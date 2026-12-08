/** Server-side roulette: one shared timed spin per cycle for everyone at the table. */
import { randomInt } from 'node:crypto';
import { LEAGUE, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { betPayout, describeBet, validateBet, type RouletteBet } from '../../../shared/src/roulette.js';
import type { RlTableView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';

interface PlacedBet {
  wagerId: string;
  pid: string;
  bet: RouletteBet;
  amount: number;
  payout: number | null;
}

export class RouletteTable {
  phase: RlTableView['phase'] = 'idle';
  /** Players with the table open (watching or betting). */
  present = new Set<string>();
  private roundId: string | null = null;
  private bets: PlacedBet[] = [];
  private history: number[] = [];
  private result: number | null = null;
  private spinNo = 0;
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  /** Players who pressed Spin this round: once everyone with a bet has, the ball goes without waiting for the clock. */
  private ready = new Set<string>();

  constructor(readonly def: TableDef, private club: ClubRuntime) {}

  private setTimer(ms: number, fn: () => void): void {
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

  leave(pid: string): void {
    this.present.delete(pid);
    this.push();
  }

  private openBetting(): void {
    this.phase = 'betting';
    this.result = null;
    for (const b of this.bets) b.payout = null;
    this.bets = [];
    this.ready.clear();
    this.roundId = null;
    this.setTimer(LEAGUE.timers.rouletteBetMs, () => this.spin());
    this.push();
  }

  bet(pid: string, kind: string, numbers: number[], amount: number): string | null {
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not bet.';
    if (this.phase === 'idle') this.openBetting();
    if (this.phase !== 'betting') return 'No more bets — wait for the next spin.';
    if (!Number.isSafeInteger(amount) || amount < this.def.minBet || amount > this.def.maxBet) {
      return `Each bet is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    }
    const v = validateBet(kind, numbers);
    if (!v.ok) return v.error;
    const mine = this.bets.filter((b) => b.pid === pid).reduce((a, b) => a + b.amount, 0);
    if (this.def.maxTotal && mine + amount > this.def.maxTotal) return `Table limit is ${fmt(this.def.maxTotal)} chips per spin.`;
    if (!this.roundId) this.roundId = this.club.ledger.openRound(this.club.code, this.def.id, 'roulette');
    const res = this.club.ledger.placeWager(pid, this.roundId, amount, v.bet, roomById(this.def.room).minBankroll);
    if (!res.ok) return res.error;
    this.bets.push({ wagerId: res.wagerId, pid, bet: v.bet, amount, payout: null });
    this.present.add(pid);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  clear(pid: string): string | null {
    if (this.phase !== 'betting') return 'Bets are locked for this spin.';
    const mine = this.bets.filter((b) => b.pid === pid);
    for (const b of mine) this.club.ledger.refundWager(b.wagerId);
    this.bets = this.bets.filter((b) => b.pid !== pid);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  /** Bettors still at the table. */
  private bettors(): string[] {
    return [...new Set(this.bets.map((b) => b.pid))].filter((pid) => this.present.has(pid));
  }

  /** Spin button: the ball goes once everyone here with a bet has pressed it. */
  spinNow(pid: string): string | null {
    if (this.phase !== 'betting') return 'The wheel is already spinning.';
    if (!this.bets.some((b) => b.pid === pid)) return 'Place a bet first.';
    this.ready.add(pid);
    if (this.bettors().every((p) => this.ready.has(p))) this.spin();
    else this.push();
    return null;
  }

  private spin(): void {
    this.phase = 'spinning';
    this.spinNo++;
    this.result = randomInt(37);
    this.push();
    this.setTimer(LEAGUE.timers.rouletteSpinMs, () => this.settle());
  }

  private settle(): void {
    const n = this.result!;
    this.history = [n, ...this.history].slice(0, 14);
    if (this.roundId) {
      const payouts = new Map<string, number>();
      const details = new Map<string, unknown>();
      const perPlayer = new Map<string, { staked: number; back: number }>();
      for (const b of this.bets) {
        b.payout = betPayout(b.bet, b.amount, n);
        payouts.set(b.wagerId, b.payout);
        details.set(b.wagerId, { g: 'roulette', kind: b.bet.kind, numbers: b.bet.numbers, result: n, hit: b.payout > 0 });
        const t = perPlayer.get(b.pid) ?? { staked: 0, back: 0 };
        t.staked += b.amount;
        t.back += b.payout;
        perPlayer.set(b.pid, t);
      }
      const ev = this.club.ledger.settleRound(this.roundId, payouts, { table: this.def.id, result: n }, details);
      for (const [pid, t] of perPlayer) {
        const net = t.back - t.staked;
        this.club.toastPlayer(pid, net > 0 ? `${n} — you won ${fmt(net)} chips.` : net < 0 ? `${n} — you lost ${fmt(-net)} chips.` : `${n} — you broke even.`, net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
      }
      this.club.afterSettlement(ev);
    }
    this.phase = 'result';
    this.push();
    this.setTimer(LEAGUE.timers.rouletteResultMs, () => {
      if (this.present.size > 0) this.openBetting();
      else {
        this.phase = 'idle';
        this.bets = [];
        this.roundId = null;
        this.push();
      }
    });
  }

  shutdown(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.roundId && this.phase !== 'result') this.club.ledger.voidRound(this.roundId);
  }

  view(forPid: string | null): RlTableView {
    const mine = this.bets.filter((b) => b.pid === forPid);
    const totals = new Map<string, number>();
    for (const b of this.bets) totals.set(b.pid, (totals.get(b.pid) ?? 0) + b.amount);
    for (const pid of this.present) if (!totals.has(pid)) totals.set(pid, 0);
    const settled = this.phase === 'result';
    return {
      tableId: this.def.id,
      phase: this.phase,
      msLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      spin: this.spinNo,
      result: this.phase === 'spinning' || settled ? this.result : null,
      history: this.history,
      myBets: mine.map((b) => ({ id: b.wagerId, kind: b.bet.kind, numbers: b.bet.numbers, amount: b.amount, label: describeBet(b.bet), payout: settled ? b.payout : null })),
      myTotal: mine.reduce((a, b) => a + b.amount, 0),
      roll: {
        can: !!forPid && this.phase === 'betting' && mine.length > 0 && !this.ready.has(forPid),
        ready: !!forPid && this.ready.has(forPid),
        waiting: this.phase === 'betting' ? this.bettors().filter((p) => !this.ready.has(p)).length : 0,
      },
      myReturn: settled && mine.length ? mine.reduce((a, b) => a + (b.payout ?? 0), 0) : null,
      players: [...totals].map(([id, total]) => ({ id, name: this.club.nameOf(id), color: this.club.colorOf(id), total })),
    };
  }

  summary(): TableSummary {
    return { id: this.def.id, players: this.present.size, phase: this.phase, active: this.phase === 'spinning' || this.bets.length > 0 };
  }

  private push(): void {
    this.club.pushTable(this.def.id);
  }
}
