/**
 * Caribbean Stud, Three Card Poker and Three Card Draw: seated players share one dealer hand.
 * Three Card Draw adds a swap (one card, optional) before play or fold, and the dealer's swap before the reveal.
 * betting (ante [+ Pair Plus]) → deal → decide (play/raise or fold, timed) → reveal → settle.
 */
import { randomInt } from 'node:crypto';
import { freshDeck, shuffle, type Card, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { StudSeatView, StudView, TableSummary } from '../../../shared/src/protocol.js';
import { CARIBBEAN, THREE_CARD, THREE_CARD_DRAW, dealerSwap, settleStud, type StudResult, type StudRules } from '../../../shared/src/stud.js';
import type { ClubRuntime } from '../club.js';
import { SeatedBase } from './seated.js';
import type { GameOp, GameTable } from './types.js';

interface Bet {
  wagerId: string;
  ante: number;
  side: number;
}

export class StudTable extends SeatedBase implements GameTable {
  private rules: StudRules;
  phase: StudView['phase'] = 'betting';
  private roundId: string | null = null;
  private roundNo = 0;
  private bets = new Map<string, Bet>();
  private ready = new Set<string>();
  private leaving = new Set<string>();
  private hands = new Map<string, Card[]>();
  private played = new Map<string, boolean>();
  private dealer: Card[] = [];
  private deck: Card[] = [];
  /** Three Card Draw: who has swapped (the position, or -1 for keeping all three). */
  private swapped = new Map<string, number>();
  /** Three Card Draw: which of the dealer's cards was swapped, for the reveal. */
  private dealerSwapped = -1;
  private results = new Map<string, StudResult>();
  private message = 'Place your ante.';

  constructor(def: TableDef, club: ClubRuntime) {
    super(def, club);
    this.rules = def.game === 'caribbean' ? CARIBBEAN : def.game === 'three-card-draw' ? THREE_CARD_DRAW : THREE_CARD;
  }

  handle(pid: string, op: GameOp): string | null {
    switch (op.op) {
      case 'bet':
        return this.bet(pid, Number(op.amount ?? 0), Number(op.side ?? 0));
      case 'deal':
        return this.readyUp(pid);
      case 'decide':
        return this.decide(pid, !!op.play);
      case 'swap':
        return this.swap(pid, Number(op.amount ?? -1));
      default:
        return 'Unknown move.';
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
    if (this.phase === 'decide' && this.hands.has(pid) && !this.played.has(pid)) this.decide(pid, false);
    this.push();
  }

  private bet(pid: string, ante: number, side: number): string | null {
    if (this.seatOf(pid) < 0) return 'Take a seat first.';
    if (this.phase !== 'betting') return 'Wait for the next hand.';
    if (![ante, side].every((n) => Number.isSafeInteger(n) && n >= 0)) return 'Bets are whole chips.';
    if (this.rules.game !== 'three-card') side = 0;
    if (ante === 0 && side > 0) return 'Pair Plus needs an ante too.';
    if (ante && (ante < this.def.minBet || ante > this.def.maxBet)) return `Ante is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    if (side && (side < this.def.minBet || side > (this.def.maxSide ?? this.def.maxBet))) return `Pair Plus is ${fmt(this.def.minBet)}–${fmt(this.def.maxSide ?? this.def.maxBet)} chips.`;
    const block = this.roomBlock(pid);
    if (block) return block;
    const ledger = this.club.ledger;
    const prev = this.bets.get(pid);
    if (prev) ledger.refundWager(prev.wagerId);
    this.bets.delete(pid);
    this.ready.delete(pid);
    if (ante > 0) {
      if (!this.roundId) this.roundId = ledger.openRound(this.club.code, this.def.id, this.rules.game);
      const res = ledger.placeWager(pid, this.roundId, ante + side, { game: this.rules.game, ante, side }, roomById(this.def.room).minBankroll);
      if (!res.ok) {
        if (prev) {
          const back = ledger.placeWager(pid, this.roundId, prev.ante + prev.side, { game: this.rules.game, ante: prev.ante, side: prev.side });
          if (back.ok) this.bets.set(pid, { ...prev, wagerId: back.wagerId });
        }
        this.club.refreshPlayer(pid);
        this.push();
        return res.error;
      }
      this.bets.set(pid, { wagerId: res.wagerId, ante, side });
      if (!this.timer) this.setTimer(LEAGUE.timers.studBetMs, () => this.deal());
      this.message = 'Antes are in. Press Deal when you’re ready.';
    } else if (this.bets.size === 0) {
      this.clearTimer();
      this.message = 'Place your ante.';
    }
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  private readyUp(pid: string): string | null {
    if (this.phase !== 'betting') return null;
    if (!this.bets.has(pid)) return 'Place an ante first.';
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
    if (!this.bets.size || !this.roundId) {
      this.message = 'Place your ante.';
      return this.push();
    }
    this.deck = shuffle(freshDeck(), randomInt);
    const draw = () => this.deck.pop()!;
    this.swapped.clear();
    this.dealerSwapped = -1;
    this.hands.clear();
    this.played.clear();
    this.results.clear();
    for (const pid of this.bets.keys()) this.hands.set(pid, Array.from({ length: this.rules.cards }, draw));
    this.dealer = Array.from({ length: this.rules.cards }, draw);
    this.roundNo++;
    this.phase = 'decide';
    this.message = this.rules.game === 'caribbean' ? 'Raise (2× ante) or fold.' : this.rules.draw ? 'Swap a card if you like, then play (1× ante) or fold.' : 'Play (1× ante) or fold.';
    this.setTimer(LEAGUE.timers.studDecideMs, () => {
      for (const pid of this.hands.keys()) {
        if (!this.played.has(pid)) {
          this.played.set(pid, false);
          this.club.toastPlayer(pid, 'Time’s up — you fold.', 'warn');
        }
      }
      this.reveal();
    });
    for (const pid of this.leaving) if (this.hands.has(pid)) this.played.set(pid, false);
    this.push();
    this.maybeReveal();
  }

  /** Three Card Draw: throw one card back for a new one (or -1 to keep all three). Once, before deciding. */
  private swap(pid: string, index: number): string | null {
    if (!this.rules.draw) return 'There’s no draw at this table.';
    if (this.phase !== 'decide' || !this.hands.has(pid) || this.played.has(pid)) return 'No decision pending.';
    if (this.swapped.has(pid)) return null; // a repeated tap swaps once
    const hand = this.hands.get(pid)!;
    if (index >= 0 && index < hand.length) hand[index] = this.deck.pop()!;
    this.swapped.set(pid, index >= 0 && index < hand.length ? index : -1);
    this.push();
    return null;
  }

  private decide(pid: string, play: boolean): string | null {
    if (this.phase !== 'decide' || !this.hands.has(pid)) return 'No decision pending.';
    if (this.played.has(pid)) return null;
    if (play) {
      const bet = this.bets.get(pid)!;
      const cost = bet.ante * this.rules.playMultiple;
      if (!this.club.ledger.increaseWager(bet.wagerId, cost)) return `You need ${fmt(cost)} chips in your wallet to ${this.rules.game === 'caribbean' ? 'raise' : 'play'}. You can fold.`;
      this.club.refreshPlayer(pid);
    }
    this.played.set(pid, play);
    this.push();
    this.maybeReveal();
    return null;
  }

  private maybeReveal(): void {
    if (this.phase === 'decide' && [...this.hands.keys()].every((p) => this.played.has(p))) this.reveal();
  }

  private reveal(): void {
    if (this.phase !== 'decide') return;
    if (this.rules.draw && [...this.played.values()].some(Boolean)) {
      // The dealer swaps by the house rule, in front of everyone.
      this.dealerSwapped = dealerSwap(this.dealer);
      if (this.dealerSwapped >= 0) this.dealer[this.dealerSwapped] = this.deck.pop()!;
    }
    this.phase = 'reveal';
    this.message = 'Dealer reveals…';
    this.push();
    this.setTimer(LEAGUE.timers.studRevealMs, () => this.settle());
  }

  private settle(): void {
    const payouts = new Map<string, number>();
    const details = new Map<string, unknown>();
    for (const [pid, hand] of this.hands) {
      const bet = this.bets.get(pid)!;
      const played = this.played.get(pid) ?? false;
      const r = settleStud(this.rules, { ante: bet.ante, side: bet.side }, played, hand, this.dealer);
      this.results.set(pid, r);
      payouts.set(bet.wagerId, r.payout);
      const hv = this.rules.evaluate(hand);
      details.set(bet.wagerId, { g: this.rules.game, outcome: r.outcome, hand: hv.name, cat: hv.cat, played, side: bet.side, sideWin: bet.side > 0 && r.lines.some((l) => l.startsWith('Pair Plus') && !l.includes('loses')) });
      const net = r.payout - r.staked;
      this.club.toastPlayer(pid, net > 0 ? `You won ${fmt(net)} chips.` : net < 0 ? `You lost ${fmt(-net)} chips.` : 'Push. Your bets come back.', net > 0 ? 'win' : net < 0 ? 'loss' : 'info');
    }
    const ev = this.club.ledger.settleRound(this.roundId!, payouts, { table: this.def.id, dealer: this.dealer }, details);
    const dv = this.rules.evaluate(this.dealer);
    this.phase = 'done';
    this.message = `Dealer has ${dv.name}${this.rules.dealerQualifies(dv) ? '' : ' — doesn’t qualify'}.`;
    this.club.afterSettlement(ev);
    this.push();
    this.setTimer(LEAGUE.timers.studResultMs, () => this.reset());
  }

  private reset(): void {
    this.phase = 'betting';
    this.roundId = null;
    this.bets.clear();
    this.ready.clear();
    this.hands.clear();
    this.played.clear();
    this.results.clear();
    this.swapped.clear();
    this.dealerSwapped = -1;
    this.dealer = [];
    this.message = 'Place your ante.';
    for (const pid of [...this.seats]) {
      if (!pid) continue;
      if (this.leaving.has(pid)) this.freeSeat(pid);
      else {
        const block = this.roomBlock(pid);
        if (block) this.freeSeat(pid, block);
      }
    }
    this.leaving.clear();
    this.push();
  }

  shutdown(): void {
    this.clearTimer();
    if (this.roundId) this.club.ledger.voidRound(this.roundId);
  }

  view(forPid: string | null): StudView {
    const reveal = this.phase === 'reveal' || this.phase === 'done';
    const dealerCards: CardView[] = this.dealer.map((c, i) => (reveal || i < this.rules.dealerUp ? c : { hidden: true }));
    const dv = reveal && this.dealer.length ? this.rules.evaluate(this.dealer) : null;
    const seats: StudSeatView[] = this.seats.map((pid, seat) => {
      const bet = pid ? this.bets.get(pid) : undefined;
      const hand = pid ? this.hands.get(pid) : undefined;
      const mine = pid === forPid;
      const played = pid ? this.played.get(pid) : undefined;
      const res = pid ? this.results.get(pid) : undefined;
      return {
        seat, playerId: pid, name: pid ? this.club.nameOf(pid) : null, color: pid ? this.club.colorOf(pid) : null,
        ante: bet?.ante ?? 0, side: bet?.side ?? 0, play: played && bet ? bet.ante * this.rules.playMultiple : 0,
        ready: !!pid && this.ready.has(pid), decided: played !== undefined, folded: played === false,
        cards: hand ? hand.map((c) => (mine || reveal ? c : { hidden: true })) : [],
        handName: hand && (mine || reveal) ? this.rules.evaluate(hand).name : null,
        outcome: res?.outcome ?? null, net: res ? res.payout - res.staked : null, lines: res?.lines ?? [],
      };
    });
    const mine = forPid ? this.bets.get(forPid) : undefined;
    return {
      kind: 'stud', game: this.rules.game, tableId: this.def.id, phase: this.phase, msLeft: this.msLeft(), round: this.roundNo,
      seats, dealer: { cards: dealerCards, handName: dv?.name ?? null, qualifies: dv ? this.rules.dealerQualifies(dv) : null },
      canDecide: !!forPid && this.phase === 'decide' && this.hands.has(forPid) && !this.played.has(forPid),
      canSwap: !!this.rules.draw && !!forPid && this.phase === 'decide' && this.hands.has(forPid) && !this.played.has(forPid) && !this.swapped.has(forPid),
      swapped: forPid ? this.swapped.get(forPid) ?? null : null,
      dealerSwapped: reveal ? this.dealerSwapped : -1,
      playCost: mine ? mine.ante * this.rules.playMultiple : 0,
      message: this.message,
    };
  }

  summary(): TableSummary {
    return { id: this.def.id, players: this.seats.filter(Boolean).length, phase: this.phase, active: this.phase !== 'betting' || this.bets.size > 0 };
  }
}
