/** Server-side blackjack table: seats, betting window, turn timers, dealer pacing and settlement. */
import { randomInt } from 'node:crypto';
import { BlackjackRound, handValue, type BjAction } from '../../../shared/src/blackjack.js';
import { freshShoe, shuffle, type Card, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { BjTableView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import { luckAt, luckBonus } from '../../../shared/src/gear.js';
import { luckOf } from '../milestones.js';

const DECKS = 6;
const PENETRATION = 0.75;

export class BlackjackTable {
  seats: (string | null)[];
  phase: BjTableView['phase'] = 'betting';
  private roundId: string | null = null;
  private bets = new Map<string, { wagerId: string; amount: number }>();
  private ready = new Set<string>();
  private leaving = new Set<string>();
  private round: BlackjackRound | null = null;
  private shoe: Card[] = [];
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  private roundNo = 0;
  private message = 'Place your bets.';

  constructor(readonly def: TableDef, private club: ClubRuntime) {
    this.seats = Array(def.seats).fill(null);
    this.reshuffle();
  }

  private reshuffle(): void {
    this.shoe = shuffle(freshShoe(DECKS), randomInt);
  }

  private draw = (): Card => {
    const card = this.shoe.pop();
    if (!card) throw new Error('shoe empty');
    return card;
  };

  seatOf(pid: string): number {
    return this.seats.indexOf(pid);
  }

  private setTimer(ms: number, fn: () => void): void {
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

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  // ---- player commands ---------------------------------------------------------------------

  sit(pid: string): string | null {
    if (this.seatOf(pid) >= 0) return null;
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not sit.';
    const room = roomById(this.def.room);
    if (!meetsRoom(this.club.ledger.bankroll(pid), room)) return `${room.name} needs a ${fmt(room.minBankroll)}-chip bankroll.`;
    if (this.club.seatedAt(pid)) return 'Leave your other table first.';
    const seat = this.seats.indexOf(null);
    if (seat < 0) return 'Table is full. You can still watch.';
    this.seats[seat] = pid;
    this.club.onSeated(pid, this.def.id, seat);
    this.push();
    return null;
  }

  leave(pid: string): void {
    const seat = this.seatOf(pid);
    if (seat < 0) return;
    if (this.phase === 'betting') {
      const bet = this.bets.get(pid);
      if (bet) this.club.ledger.refundWager(bet.wagerId);
      this.bets.delete(pid);
      this.ready.delete(pid);
      this.seats[seat] = null;
      this.club.onUnseated(pid);
      this.club.refreshPlayer(pid);
      this.maybeDeal();
      this.push();
      return;
    }
    // Mid-round: hands keep playing (standing on each decision) and the seat frees afterwards.
    this.leaving.add(pid);
    if (this.round?.actingPlayer === pid) this.applyAction(pid, 'stand');
    this.push();
  }

  bet(pid: string, amount: number): string | null {
    if (this.seatOf(pid) < 0) return 'Take a seat first.';
    if (this.phase !== 'betting') return 'Wait for the next deal.';
    if (!Number.isSafeInteger(amount) || amount < 0) return 'Bets are whole chips.';
    if (amount !== 0 && (amount < this.def.minBet || amount > this.def.maxBet)) return `This table takes ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    const ledger = this.club.ledger;
    const prev = this.bets.get(pid);
    if (prev) {
      ledger.refundWager(prev.wagerId);
      this.bets.delete(pid);
    }
    this.ready.delete(pid);
    if (amount > 0) {
      if (!this.roundId) this.roundId = ledger.openRound(this.club.code, this.def.id, 'blackjack');
      const res = ledger.placeWager(pid, this.roundId, amount, { game: 'blackjack' }, roomById(this.def.room).minBankroll);
      if (!res.ok) {
        if (prev) {
          const back = ledger.placeWager(pid, this.roundId, prev.amount, { game: 'blackjack' });
          if (back.ok) this.bets.set(pid, { wagerId: back.wagerId, amount: prev.amount });
        }
        this.club.refreshPlayer(pid);
        this.push();
        return res.error;
      }
      this.bets.set(pid, { wagerId: res.wagerId, amount });
      if (!this.timer) this.setTimer(LEAGUE.timers.blackjackBetMs, () => this.deal());
      this.message = 'Bets are in. Press Deal when you’re ready.';
    } else if (this.bets.size === 0) {
      this.clearTimer();
      this.message = 'Place your bets.';
    }
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  readyUp(pid: string): string | null {
    if (this.phase !== 'betting') return null;
    if (!this.bets.has(pid)) return 'Place a bet first.';
    this.ready.add(pid);
    this.maybeDeal();
    this.push();
    return null;
  }

  act(pid: string, action: BjAction): string | null {
    if (!this.round || this.phase !== 'player') return 'No decision pending.';
    if (this.round.actingPlayer !== pid) return 'It isn’t your turn.';
    return this.applyAction(pid, action);
  }

  // ---- round flow --------------------------------------------------------------------------

  private maybeDeal(): void {
    if (this.phase !== 'betting' || this.bets.size === 0) return;
    const bettors = [...this.bets.keys()];
    if (bettors.every((p) => this.ready.has(p))) this.deal();
  }

  private deal(): void {
    if (this.phase !== 'betting') return;
    this.clearTimer();
    if (this.bets.size === 0 || !this.roundId) {
      this.message = 'Place your bets.';
      this.push();
      return;
    }
    if (this.shoe.length < DECKS * 52 * (1 - PENETRATION)) {
      this.reshuffle();
      this.club.toastTable(this.def.id, 'Cut card is out — fresh shoe shuffled.', 'info');
    }
    const entries = [...this.bets.entries()].map(([playerId, b]) => ({ playerId, seat: this.seatOf(playerId), bet: b.amount }));
    this.round = new BlackjackRound(entries, this.draw);
    this.roundNo++;
    this.round.start();
    this.message = '';
    this.continueRound();
  }

  private applyAction(pid: string, action: BjAction): string | null {
    const round = this.round!;
    if (!round.legalActions(pid).includes(action)) return 'That move isn’t available.';
    const extra = round.extraStake(pid, action);
    if (extra > 0) {
      const bet = this.bets.get(pid)!;
      if (!this.club.ledger.increaseWager(bet.wagerId, extra)) return `You need ${fmt(extra)} more chips in your wallet to ${action}.`;
      bet.amount += extra;
      this.club.refreshPlayer(pid);
    }
    round.act(pid, action);
    this.continueRound();
    return null;
  }

  private continueRound(): void {
    const round = this.round!;
    this.phase = round.phase;
    if (round.phase === 'player') {
      const actor = round.actingPlayer!;
      if (this.leaving.has(actor)) {
        this.applyAction(actor, 'stand');
        return;
      }
      this.setTimer(LEAGUE.timers.blackjackTurnMs, () => {
        if (this.round?.actingPlayer === actor) {
          this.club.toastPlayer(actor, 'Time’s up — you stand.', 'warn');
          this.applyAction(actor, 'stand');
        }
      });
      this.push();
    } else if (round.phase === 'dealer') {
      this.push();
      this.setTimer(LEAGUE.timers.blackjackDealerStepMs, () => {
        round.dealerStep();
        this.continueRound();
      });
    } else {
      this.settle();
    }
  }

  private settle(): void {
    const round = this.round!;
    const payouts = new Map<string, number>();
    const details = new Map<string, unknown>();
    const lines: string[] = [];
    const dealerTotal = handValue(round.dealer).total;
    for (const r of round.results()) {
      const bet = this.bets.get(r.playerId);
      // Luck: on a winning hand, a Luck% chance of a bonus of 10% of the stake (cut at Dominique's table).
      let lucky = 0;
      if (LEAGUE.luck.enabled && bet && r.payout > r.staked) {
        const pct = luckAt(luckOf(this.club.ledger, r.playerId), this.def.id);
        if (pct > 0 && randomInt(1000) < pct * 10) lucky = luckBonus(r.staked);
      }
      if (bet) {
        payouts.set(bet.wagerId, r.payout + lucky);
        details.set(bet.wagerId, {
          g: 'blackjack', split: r.hands.length > 1, dealer: dealerTotal, luckBonus: lucky,
          hands: r.hands.map((h) => ({ outcome: h.outcome, total: handValue(h.cards).total, doubled: h.doubled, blackjack: h.outcome === 'blackjack' })),
        });
      }
      if (lucky) this.club.toastPlayer(r.playerId, `🍀 Luck! A ${fmt(lucky)}-chip bonus on your win.`, 'win');
      const net = r.payout + lucky - r.staked;
      const name = this.club.nameOf(r.playerId);
      lines.push(net > 0 ? `${name} +${fmt(net)}` : net < 0 ? `${name} −${fmt(-net)}` : `${name} push`);
      this.club.toastPlayer(r.playerId, net > 0 ? `You won ${fmt(net)} chips.` : net < 0 ? `You lost ${fmt(-net)} chips.` : 'Push. Your bet comes back.', net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
    }
    const ev = this.club.ledger.settleRound(this.roundId!, payouts, { table: this.def.id, dealer: round.dealer, seats: round.seats }, details);
    this.phase = 'done';
    this.message = `Dealer ${handValue(round.dealer).total > 21 ? 'busts' : `has ${handValue(round.dealer).total}`}. ${lines.join(' · ')}`;
    this.club.afterSettlement(ev);
    this.push();
    this.setTimer(LEAGUE.timers.blackjackResultMs, () => this.resetForBetting());
  }

  private resetForBetting(): void {
    this.round = null;
    this.roundId = null;
    this.bets.clear();
    this.ready.clear();
    this.phase = 'betting';
    this.message = 'Place your bets.';
    const room = roomById(this.def.room);
    for (let s = 0; s < this.seats.length; s++) {
      const pid = this.seats[s];
      if (!pid) continue;
      const p = this.club.ledger.player(pid);
      const reason = this.leaving.has(pid)
        ? null
        : !p || p.status !== 'active'
          ? 'Your run is over — you’re now spectating.'
          : !meetsRoom(this.club.ledger.bankroll(pid), room)
            ? `Your bankroll fell below ${room.name}’s ${fmt(room.minBankroll)} threshold.`
            : undefined;
      if (reason !== undefined) {
        this.seats[s] = null;
        this.club.onUnseated(pid);
        if (reason) this.club.toastPlayer(pid, reason, 'warn');
        this.club.refreshPlayer(pid);
      }
    }
    this.leaving.clear();
    this.push();
  }

  /** Void and refund an in-flight round (server shutdown). */
  shutdown(): void {
    this.clearTimer();
    if (this.roundId) this.club.ledger.voidRound(this.roundId);
  }

  // ---- views -------------------------------------------------------------------------------

  view(forPid: string | null): BjTableView {
    const round = this.round;
    const dealerCards: CardView[] = round
      ? round.holeRevealed ? round.dealer : [round.dealer[0], { hidden: true }]
      : [];
    return {
      tableId: this.def.id,
      phase: this.phase,
      msLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      round: this.roundNo,
      seats: this.seats.map((pid, seat) => {
        const hands = round?.seats.find((s) => s.playerId === pid && pid)?.hands ?? [];
        return {
          seat,
          playerId: pid,
          name: pid ? this.club.nameOf(pid) : null,
          color: pid ? this.club.colorOf(pid) : null,
          bet: pid ? (this.bets.get(pid)?.amount ?? 0) : 0,
          ready: pid ? this.ready.has(pid) : false,
          hands: hands.map((h) => ({
            cards: h.cards,
            ...handValue(h.cards),
            bet: h.bet,
            doubled: h.doubled,
            outcome: h.outcome ?? null,
            payout: h.payout ?? null,
          })),
        };
      }),
      dealer: {
        cards: dealerCards,
        total: round ? (round.holeRevealed ? handValue(round.dealer).total : handValue([round.dealer[0]]).total) : null,
      },
      turn: round?.turn ? { playerId: round.actingPlayer!, hand: round.turn.hand } : null,
      legal: forPid && round ? round.legalActions(forPid) : [],
      message: this.message,
    };
  }

  summary(): TableSummary {
    const players = this.seats.filter(Boolean).length;
    return { id: this.def.id, players, phase: this.phase, active: this.phase !== 'betting' || this.bets.size > 0 };
  }

  private push(): void {
    this.club.pushTable(this.def.id);
  }
}
