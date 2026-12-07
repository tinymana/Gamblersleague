/** Punto Banco: one shared timed coup for everyone on the rail (like the roulette wheel). */
import { randomInt } from 'node:crypto';
import { bacPayout, bacTotal, playCoup, type BacCoup, type BacSpot } from '../../../shared/src/baccarat.js';
import { freshShoe, shuffle, type Card, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { BacView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

const DECKS = 8;
const SPOTS: BacSpot[] = ['player', 'banker', 'tie'];

export class BaccaratTable implements GameTable {
  phase: BacView['phase'] = 'idle';
  private present = new Set<string>();
  private roundId: string | null = null;
  /** One wager per player per spot. */
  private bets = new Map<string, { wagerId: string; amount: number; payout: number | null }>();
  private shoe: Card[] = [];
  private coup: BacCoup | null = null;
  private coupNo = 0;
  /** Cards revealed so far in deal order (P1, B1, P2, B2, P3?, B3?). */
  private shown = 0;
  private order: { side: 'player' | 'banker'; card: Card }[] = [];
  private road: BacSpot[] = [];
  private timer: NodeJS.Timeout | null = null;
  /** Players who pressed Deal this coup: once everyone with a bet has, the cards go without waiting for the clock. */
  private ready = new Set<string>();
  private deadline: number | null = null;

  constructor(readonly def: TableDef, private club: ClubRuntime) {
    this.reshuffle();
  }

  private reshuffle() {
    this.shoe = shuffle(freshShoe(DECKS), randomInt);
  }

  private key = (pid: string, spot: BacSpot) => `${pid}:${spot}`;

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

  part(pid: string): void {
    this.present.delete(pid);
    this.push();
  }

  private openBetting(): void {
    this.phase = 'betting';
    this.coup = null;
    this.order = [];
    this.shown = 0;
    this.bets.clear();
    this.ready.clear();
    this.roundId = null;
    this.setTimer(LEAGUE.timers.baccaratBetMs, () => this.deal());
    this.push();
  }

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'clear') return this.clear(pid);
    if (op.op === 'roll') return this.dealNow(pid);
    if (op.op !== 'bet') return 'Unknown move.';
    const spot = op.spot as BacSpot;
    if (!SPOTS.includes(spot)) return 'Bet on Player, Banker or Tie.';
    const amount = Number(op.amount);
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not bet.';
    const room = roomById(this.def.room);
    if (!meetsRoom(this.club.ledger.bankroll(pid), room)) return `${room.name} needs a ${fmt(room.minBankroll)} net worth.`;
    if (this.phase === 'idle') this.openBetting();
    if (this.phase !== 'betting') return 'No more bets — wait for the next coup.';
    if (!Number.isSafeInteger(amount) || amount <= 0) return 'Bets are whole chips.';
    const k = this.key(pid, spot);
    const cur = this.bets.get(k);
    const newAmount = (cur?.amount ?? 0) + amount;
    if (newAmount < this.def.minBet || newAmount > this.def.maxBet) return `Each spot takes ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    const mine = SPOTS.reduce((a, s) => a + (this.bets.get(this.key(pid, s))?.amount ?? 0), 0);
    if (this.def.maxTotal && mine + amount > this.def.maxTotal) return `Table limit is ${fmt(this.def.maxTotal)} chips per coup.`;
    if (!this.roundId) this.roundId = this.club.ledger.openRound(this.club.code, this.def.id, 'baccarat');
    if (cur) {
      if (!this.club.ledger.increaseWager(cur.wagerId, amount)) return 'Not enough chips in your wallet.';
      cur.amount = newAmount;
    } else {
      const res = this.club.ledger.placeWager(pid, this.roundId, amount, { game: 'baccarat', spot }, room.minBankroll);
      if (!res.ok) return res.error;
      this.bets.set(k, { wagerId: res.wagerId, amount, payout: null });
    }
    this.present.add(pid);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  /** Bettors still here (someone who walked away doesn't hold up the coup). */
  private bettors(): string[] {
    return [...new Set([...this.bets.keys()].map((k) => k.split(':')[0]))].filter((pid) => this.present.has(pid));
  }

  private dealNow(pid: string): string | null {
    if (this.phase !== 'betting') return this.phase === 'idle' ? 'Place a bet first.' : 'The cards are already out.';
    if (!SPOTS.some((s) => this.bets.has(this.key(pid, s)))) return 'Place a bet first.';
    this.ready.add(pid);
    if (this.bettors().every((p) => this.ready.has(p))) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.deadline = null;
      this.deal();
    } else this.push();
    return null;
  }

  private clear(pid: string): string | null {
    if (this.phase !== 'betting') return 'Bets are locked for this coup.';
    for (const s of SPOTS) {
      const b = this.bets.get(this.key(pid, s));
      if (b) this.club.ledger.refundWager(b.wagerId);
      this.bets.delete(this.key(pid, s));
    }
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  private deal(): void {
    if (this.shoe.length < 60) {
      this.reshuffle();
      for (const pid of this.present) this.club.toastPlayer(pid, 'Cut card is out — fresh eight-deck shoe.', 'info');
    }
    const drawn: Card[] = [];
    const coup = playCoup(() => {
      const c = this.shoe.pop()!;
      drawn.push(c);
      return c;
    });
    this.coup = coup;
    this.coupNo++;
    // Reveal in true deal order.
    this.order = [
      { side: 'player', card: coup.player[0] }, { side: 'banker', card: coup.banker[0] },
      { side: 'player', card: coup.player[1] }, { side: 'banker', card: coup.banker[1] },
      ...(coup.player[2] ? [{ side: 'player' as const, card: coup.player[2] }] : []),
      ...(coup.banker[2] ? [{ side: 'banker' as const, card: coup.banker[2] }] : []),
    ];
    this.shown = 0;
    this.phase = 'dealing';
    this.step();
  }

  private step(): void {
    this.shown++;
    this.push();
    if (this.shown < this.order.length) this.setTimer(LEAGUE.timers.baccaratCardMs, () => this.step());
    else this.setTimer(LEAGUE.timers.baccaratCardMs, () => this.settle());
  }

  private settle(): void {
    const coup = this.coup!;
    this.road = [coup.winner, ...this.road].slice(0, 30);
    if (this.roundId) {
      const payouts = new Map<string, number>();
      const details = new Map<string, unknown>();
      const per = new Map<string, number>();
      for (const [k, b] of this.bets) {
        const [pid, spot] = k.split(':') as [string, BacSpot];
        b.payout = bacPayout(spot, b.amount, coup);
        payouts.set(b.wagerId, b.payout);
        details.set(b.wagerId, { g: 'baccarat', spot, winner: coup.winner, natural: coup.natural, p: coup.playerTotal, b: coup.bankerTotal });
        per.set(pid, (per.get(pid) ?? 0) + b.payout - b.amount);
      }
      const ev = this.club.ledger.settleRound(this.roundId, payouts, { table: this.def.id, coup }, details);
      const label = coup.winner === 'tie' ? 'Tie' : `${coup.winner === 'player' ? 'Player' : 'Banker'} wins`;
      for (const [pid, net] of per) {
        this.club.toastPlayer(pid, `${label} ${coup.playerTotal}–${coup.bankerTotal}. ${net > 0 ? `You won ${fmt(net)}` : net < 0 ? `You lost ${fmt(-net)}` : 'You broke even'}.`, net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
      }
      this.club.afterSettlement(ev);
    }
    this.phase = 'result';
    this.push();
    this.setTimer(LEAGUE.timers.baccaratResultMs, () => {
      if (this.present.size) this.openBetting();
      else {
        this.phase = 'idle';
        this.bets.clear();
        this.roundId = null;
        this.push();
      }
    });
  }

  shutdown(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.roundId && this.phase !== 'result') this.club.ledger.voidRound(this.roundId);
  }

  view(forPid: string | null): BacView {
    const shownCards = this.order.slice(0, this.shown);
    const player: CardView[] = shownCards.filter((o) => o.side === 'player').map((o) => o.card);
    const banker: CardView[] = shownCards.filter((o) => o.side === 'banker').map((o) => o.card);
    const done = this.phase === 'result';
    const totals: Record<BacSpot, number> = { player: 0, banker: 0, tie: 0 };
    const perPlayer = new Map<string, number>();
    for (const [k, b] of this.bets) {
      const [pid, spot] = k.split(':') as [string, BacSpot];
      totals[spot] += b.amount;
      perPlayer.set(pid, (perPlayer.get(pid) ?? 0) + b.amount);
    }
    for (const pid of this.present) if (!perPlayer.has(pid)) perPlayer.set(pid, 0);
    const mine = SPOTS.flatMap((spot) => {
      const b = forPid ? this.bets.get(this.key(forPid, spot)) : undefined;
      return b ? [{ spot, amount: b.amount, payout: done ? b.payout : null }] : [];
    });
    return {
      kind: 'baccarat', tableId: this.def.id, phase: this.phase,
      msLeft: this.deadline && (this.phase === 'betting' || this.phase === 'result') ? Math.max(0, this.deadline - Date.now()) : null,
      coup: this.coupNo, player, banker,
      playerTotal: player.length ? bacTotal(player as Card[]) : null,
      bankerTotal: banker.length ? bacTotal(banker as Card[]) : null,
      winner: done ? this.coup!.winner : null,
      roll: {
        can: !!forPid && this.phase === 'betting' && mine.length > 0 && !this.ready.has(forPid),
        ready: !!forPid && this.ready.has(forPid),
        waiting: this.phase === 'betting' ? this.bettors().filter((p) => !this.ready.has(p)).length : 0,
      },
      road: this.road, myBets: mine, myTotal: mine.reduce((a, b) => a + b.amount, 0), totals,
      players: [...perPlayer].map(([id, total]) => ({ id, name: this.club.nameOf(id), color: this.club.colorOf(id), total })),
    };
  }

  summary(): TableSummary {
    return { id: this.def.id, players: this.present.size, phase: this.phase, active: this.phase === 'dealing' || this.bets.size > 0 };
  }

  private push(): void {
    this.club.pushTable(this.def.id);
  }
}
