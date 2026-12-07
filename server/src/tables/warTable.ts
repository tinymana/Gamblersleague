/**
 * Casino War: seated players each play one card against the dealer's (six-deck shoe).
 * betting (bet + optional tie bet) → deal → anyone tied picks war or surrender (timed) → war cards
 * → settle. Rules and pays: shared/src/war.ts.
 */
import { randomInt } from 'node:crypto';
import { shuffle, type Card, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { settleWar, warShoe, warValue, type WarResult } from '../../../shared/src/war.js';
import type { TableSummary, WarSeatView, WarView } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import { SeatedBase } from './seated.js';
import type { GameOp, GameTable } from './types.js';

interface Bet { wagerId: string; bet: number; tie: number }

export class WarTable extends SeatedBase implements GameTable {
  phase: WarView['phase'] = 'betting';
  private roundId: string | null = null;
  private roundNo = 0;
  private bets = new Map<string, Bet>();
  private ready = new Set<string>();
  private leaving = new Set<string>();
  private shoe: Card[] = [];
  private cards = new Map<string, Card>();
  private dealer: Card | null = null;
  /** Tied players' choices: true = war, false = surrender. */
  private choices = new Map<string, boolean>();
  private warCards = new Map<string, { player: Card; dealer: Card }>();
  private results = new Map<string, WarResult>();
  private message = 'Place your bet.';

  constructor(def: TableDef, club: ClubRuntime) {
    super(def, club);
  }

  handle(pid: string, op: GameOp): string | null {
    switch (op.op) {
      case 'bet': return this.bet(pid, Number(op.amount ?? 0), Number(op.side ?? 0));
      case 'deal': return this.readyUp(pid);
      case 'war': return this.choose(pid, !!op.play);
      default: return 'Unknown move.';
    }
  }

  leave(pid: string): void {
    if (this.seatOf(pid) < 0) return;
    if (this.phase === 'betting') {
      const b = this.bets.get(pid);
      if (b) this.club.ledger.refundWager(b.wagerId);
      this.bets.delete(pid);
      this.ready.delete(pid);
      this.freeSeat(pid);
      this.maybeDeal();
      this.push();
      return;
    }
    this.leaving.add(pid);
    if (this.phase === 'decide' && this.tied(pid) && !this.choices.has(pid)) this.choose(pid, false);
    this.push();
  }

  private tied(pid: string): boolean {
    const c = this.cards.get(pid);
    return !!c && !!this.dealer && warValue(c) === warValue(this.dealer);
  }

  private bet(pid: string, bet: number, tie: number): string | null {
    if (this.seatOf(pid) < 0) return 'Take a seat first.';
    if (this.phase !== 'betting') return 'Wait for the next round.';
    if (![bet, tie].every((n) => Number.isSafeInteger(n) && n >= 0)) return 'Bets are whole chips.';
    if (bet === 0 && tie > 0) return 'The tie bet needs a main bet too.';
    if (bet && (bet < this.def.minBet || bet > this.def.maxBet)) return `The bet is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    if (tie && (tie < this.def.minBet || tie > (this.def.maxSide ?? this.def.maxBet))) return `The tie bet is ${fmt(this.def.minBet)}–${fmt(this.def.maxSide ?? this.def.maxBet)} chips.`;
    const block = this.roomBlock(pid);
    if (block) return block;
    const ledger = this.club.ledger;
    const prev = this.bets.get(pid);
    if (prev) ledger.refundWager(prev.wagerId);
    this.bets.delete(pid);
    this.ready.delete(pid);
    if (bet > 0) {
      if (!this.roundId) this.roundId = ledger.openRound(this.club.code, this.def.id, 'casino-war');
      const res = ledger.placeWager(pid, this.roundId, bet + tie, { game: 'casino-war', bet, tie }, roomById(this.def.room).minBankroll);
      if (!res.ok) {
        if (prev) {
          const back = ledger.placeWager(pid, this.roundId, prev.bet + prev.tie, { game: 'casino-war', bet: prev.bet, tie: prev.tie });
          if (back.ok) this.bets.set(pid, { ...prev, wagerId: back.wagerId });
        }
        this.club.refreshPlayer(pid);
        this.push();
        return res.error;
      }
      this.bets.set(pid, { wagerId: res.wagerId, bet, tie });
      if (!this.timer) this.setTimer(LEAGUE.timers.studBetMs, () => this.deal());
      this.message = 'Bets are in. Press Deal when you’re ready.';
    } else if (this.bets.size === 0) {
      this.clearTimer();
      this.message = 'Place your bet.';
    }
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  private readyUp(pid: string): string | null {
    if (this.phase !== 'betting') return null;
    if (!this.bets.has(pid)) return 'Place a bet first.';
    this.ready.add(pid);
    this.maybeDeal();
    this.push();
    return null;
  }

  private maybeDeal(): void {
    if (this.phase === 'betting' && this.bets.size && [...this.bets.keys()].every((p) => this.ready.has(p))) this.deal();
  }

  private deal(): void {
    if (this.phase !== 'betting') return;
    this.clearTimer();
    if (!this.bets.size || !this.roundId) { this.message = 'Place your bet.'; return this.push(); }
    if (this.shoe.length < 60) this.shoe = shuffle(warShoe(), randomInt);
    this.cards.clear(); this.choices.clear(); this.warCards.clear(); this.results.clear();
    for (const pid of this.bets.keys()) this.cards.set(pid, this.shoe.pop()!);
    this.dealer = this.shoe.pop()!;
    this.roundNo++;
    const tied = [...this.cards.keys()].filter((p) => this.tied(p));
    if (!tied.length) return this.settle();
    this.phase = 'decide';
    this.message = `${tied.length > 1 ? 'Ties' : 'A tie'}! Go to war (raise as much again) or surrender half.`;
    for (const pid of tied) if (this.leaving.has(pid)) this.choices.set(pid, false);
    this.setTimer(LEAGUE.timers.studDecideMs, () => {
      for (const pid of tied) {
        if (this.choices.has(pid)) continue;
        // Out of time: to war if you can afford it (the better odds), else surrender.
        const ok = this.choose(pid, true) === null;
        if (!ok) this.choose(pid, false);
        this.club.toastPlayer(pid, ok ? 'Time’s up — you go to war.' : 'Time’s up — you surrender half.', 'warn');
      }
    });
    this.push();
    this.maybeWar();
  }

  private choose(pid: string, war: boolean): string | null {
    if (this.phase !== 'decide' || !this.tied(pid)) return 'No decision pending.';
    if (this.choices.has(pid)) return null;
    if (war) {
      const b = this.bets.get(pid)!;
      if (!this.club.ledger.increaseWager(b.wagerId, b.bet)) return `You need ${fmt(b.bet)} more chips to go to war. You can surrender.`;
      this.club.refreshPlayer(pid);
    }
    this.choices.set(pid, war);
    this.push();
    this.maybeWar();
    return null;
  }

  private maybeWar(): void {
    if (this.phase !== 'decide') return;
    const tied = [...this.cards.keys()].filter((p) => this.tied(p));
    if (!tied.every((p) => this.choices.has(p))) return;
    this.clearTimer();
    // Three burned, then one card each for every player at war and one for the dealer.
    this.shoe.pop(); this.shoe.pop(); this.shoe.pop();
    const dealerWar = this.shoe.pop()!;
    for (const pid of tied) if (this.choices.get(pid)) this.warCards.set(pid, { player: this.shoe.pop()!, dealer: dealerWar });
    this.phase = 'war';
    this.message = this.warCards.size ? 'War! Three burned, one more each…' : 'Surrendered.';
    this.push();
    this.setTimer(LEAGUE.timers.studRevealMs, () => this.settle());
  }

  private settle(): void {
    const payouts = new Map<string, number>();
    const details = new Map<string, unknown>();
    for (const [pid, card] of this.cards) {
      const b = this.bets.get(pid)!;
      const wc = this.warCards.get(pid);
      const war = this.tied(pid) ? (wc ? { go: true as const, ...wc } : { go: false as const }) : null;
      const r = settleWar({ bet: b.bet, tie: b.tie }, card, this.dealer!, war);
      this.results.set(pid, r);
      payouts.set(b.wagerId, r.payout);
      details.set(b.wagerId, { g: 'casino-war', outcome: r.outcome, tie: b.tie, tieWin: b.tie > 0 && this.tied(pid) });
      const net = r.payout - r.staked;
      this.club.toastPlayer(pid, net > 0 ? `You won ${fmt(net)} chips.` : net < 0 ? `You lost ${fmt(-net)} chips.` : 'Push. Your bet comes back.', net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
    }
    const ev = this.club.ledger.settleRound(this.roundId!, payouts, { table: this.def.id, dealer: this.dealer }, details);
    this.phase = 'done';
    this.message = `Dealer shows ${this.dealer!.r}.`;
    this.club.afterSettlement(ev);
    this.push();
    this.setTimer(LEAGUE.timers.studResultMs, () => this.reset());
  }

  private reset(): void {
    this.phase = 'betting';
    this.roundId = null;
    this.bets.clear(); this.ready.clear(); this.cards.clear(); this.choices.clear(); this.warCards.clear(); this.results.clear();
    this.dealer = null;
    this.message = 'Place your bet.';
    for (const pid of [...this.seats]) {
      if (!pid) continue;
      if (this.leaving.has(pid)) this.freeSeat(pid);
      else { const block = this.roomBlock(pid); if (block) this.freeSeat(pid, block); }
    }
    this.leaving.clear();
    this.push();
  }

  shutdown(): void {
    this.clearTimer();
    if (this.roundId) this.club.ledger.voidRound(this.roundId);
  }

  view(forPid: string | null): WarView {
    const dealerWar = [...this.warCards.values()][0]?.dealer ?? null;
    const seats: WarSeatView[] = this.seats.map((pid, seat) => {
      const b = pid ? this.bets.get(pid) : undefined;
      const card = pid ? this.cards.get(pid) : undefined;
      const res = pid ? this.results.get(pid) : undefined;
      const wc = pid ? this.warCards.get(pid) : undefined;
      return {
        seat, playerId: pid, name: pid ? this.club.nameOf(pid) : null, color: pid ? this.club.colorOf(pid) : null,
        bet: b?.bet ?? 0, tie: b?.tie ?? 0, war: pid && this.choices.get(pid) ? b?.bet ?? 0 : 0,
        ready: !!pid && this.ready.has(pid), card: (card ?? null) as CardView | null, warCard: (this.phase === 'war' || this.phase === 'done') && wc ? wc.player : null,
        tied: !!pid && this.tied(pid), surrendered: !!pid && this.choices.get(pid) === false,
        outcome: res?.outcome ?? null, net: res ? res.payout - res.staked : null, lines: res?.lines ?? [],
      };
    });
    return {
      kind: 'war', tableId: this.def.id, phase: this.phase, msLeft: this.msLeft(), round: this.roundNo, seats,
      dealer: this.dealer, dealerWar: this.phase === 'war' || this.phase === 'done' ? dealerWar : null,
      canChoose: !!forPid && this.phase === 'decide' && this.tied(forPid) && !this.choices.has(forPid),
      warCost: forPid ? this.bets.get(forPid)?.bet ?? 0 : 0,
      message: this.message,
    };
  }

  summary(): TableSummary {
    return { id: this.def.id, players: this.seats.filter(Boolean).length, phase: this.phase, active: this.phase !== 'betting' || this.bets.size > 0 };
  }
}
