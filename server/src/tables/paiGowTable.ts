/**
 * Pai Gow Poker: each seated player plays their own hand against the house, at their own pace.
 * ante → seven cards → set high/low (or house way; timed) → dealer sets house way → settle.
 */
import { randomInt } from 'node:crypto';
import { shuffle, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, roomById } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { evaluateHigh, evaluateLow, houseWay, isLegal, pgDeck, settingFrom, settlePaiGow, type PgOutcome } from '../../../shared/src/paigow.js';
import type { PgHandView, PgView, TableSummary } from '../../../shared/src/protocol.js';
import type { PokerCard } from '../../../shared/src/poker.js';
import { SeatedBase } from './seated.js';
import type { GameOp, GameTable } from './types.js';

interface Hand {
  roundId: string;
  wagerId: string;
  ante: number;
  cards: PokerCard[];
  dealer: PokerCard[];
  low: [number, number] | null;
  dealerLow: [number, number] | null;
  phase: 'set' | 'done';
  outcome: PgOutcome | null;
  high: number | null;
  lowRes: number | null;
  net: number | null;
  deadline: number;
  timer: NodeJS.Timeout | null;
}

const asView = (c: PokerCard): CardView => c as CardView;

export class PaiGowTable extends SeatedBase implements GameTable {
  private hands = new Map<string, Hand>();

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'bet') return this.deal(pid, Number(op.amount));
    if (op.op === 'set') return this.set(pid, op.low ?? null);
    if (op.op === 'houseway') return this.set(pid, null);
    return 'Unknown move.';
  }

  private deal(pid: string, ante: number): string | null {
    if (this.seatOf(pid) < 0) return 'Take a seat first.';
    const cur = this.hands.get(pid);
    if (cur?.phase === 'set') return 'Set your current hand first.';
    if (!Number.isSafeInteger(ante) || ante < this.def.minBet || ante > this.def.maxBet) return `Ante is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    const block = this.roomBlock(pid);
    if (block) return block;
    const roundId = this.club.ledger.openRound(this.club.code, this.def.id, 'pai-gow');
    const res = this.club.ledger.placeWager(pid, roundId, ante, { game: 'pai-gow' }, roomById(this.def.room).minBankroll);
    if (!res.ok) {
      this.club.ledger.voidRound(roundId);
      return res.error;
    }
    const deck = shuffle(pgDeck(), randomInt);
    const hand: Hand = {
      roundId, wagerId: res.wagerId, ante, cards: deck.slice(0, 7), dealer: deck.slice(7, 14), low: null, dealerLow: null,
      phase: 'set', outcome: null, high: null, lowRes: null, net: null, deadline: Date.now() + LEAGUE.timers.paiGowSetMs, timer: null,
    };
    hand.timer = setTimeout(() => {
      if (this.hands.get(pid) === hand && hand.phase === 'set') {
        this.club.toastPlayer(pid, 'Time’s up — your hand was set the house way.', 'warn');
        this.set(pid, null);
      }
    }, LEAGUE.timers.paiGowSetMs);
    this.hands.set(pid, hand);
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  private set(pid: string, low: number[] | null): string | null {
    const hand = this.hands.get(pid);
    if (!hand || hand.phase !== 'set') return 'Place an ante to get a hand.';
    let split: [number, number];
    if (low) {
      const idx = [...new Set(low.map(Number))].sort((a, b) => a - b);
      if (idx.length !== 2 || !idx.every((i) => Number.isInteger(i) && i >= 0 && i < 7)) return 'Pick exactly two cards for your low hand.';
      split = [idx[0], idx[1]];
      if (!isLegal(settingFrom(hand.cards, split))) return 'Foul: your five-card hand must beat your two-card hand.';
    } else {
      split = houseWay(hand.cards);
    }
    if (hand.timer) clearTimeout(hand.timer);
    hand.low = split;
    hand.dealerLow = houseWay(hand.dealer);
    const r = settlePaiGow(settingFrom(hand.cards, split), settingFrom(hand.dealer, hand.dealerLow), hand.ante);
    hand.outcome = r.outcome;
    hand.high = r.high;
    hand.lowRes = r.low;
    hand.net = r.payout - hand.ante;
    hand.phase = 'done';
    const pset = settingFrom(hand.cards, split);
    const hv = evaluateHigh(pset.high);
    const hw = houseWay(hand.cards);
    const detail = { g: 'pai-gow', outcome: r.outcome, high: hv.name, highCat: hv.cat, low: evaluateLow(pset.low).name, houseWay: hw[0] === split[0] && hw[1] === split[1] };
    const ev = this.club.ledger.settleRound(hand.roundId, new Map([[hand.wagerId, r.payout]]), { table: this.def.id, player: hand.cards, dealer: hand.dealer, low: split, dealerLow: hand.dealerLow }, new Map([[hand.wagerId, detail]]));
    this.club.toastPlayer(pid, r.outcome === 'win' ? `You won both hands: +${fmt(hand.net)}.` : r.outcome === 'push' ? 'One hand each — push.' : `Dealer wins: −${fmt(hand.ante)}.`, r.outcome === 'win' ? 'win' : r.outcome === 'lose' ? 'loss' : 'info');
    this.club.afterSettlement(ev);
    this.push();
    return null;
  }

  leave(pid: string): void {
    const hand = this.hands.get(pid);
    if (hand?.phase === 'set') this.set(pid, null);
    this.hands.delete(pid);
    this.freeSeat(pid);
    this.push();
  }

  shutdown(): void {
    for (const h of this.hands.values()) {
      if (h.timer) clearTimeout(h.timer);
      if (h.phase === 'set') this.club.ledger.voidRound(h.roundId);
    }
  }

  private handView(h: Hand): PgHandView {
    const done = h.phase === 'done';
    const pSet = h.low ? settingFrom(h.cards, h.low) : null;
    const dSet = h.dealerLow ? settingFrom(h.dealer, h.dealerLow) : null;
    return {
      phase: h.phase, ante: h.ante, cards: h.cards.map(asView), low: h.low, houseWay: houseWay(h.cards),
      dealer: done ? h.dealer.map(asView) : h.dealer.map(() => ({ hidden: true as const })), dealerLow: done ? h.dealerLow : null,
      highName: pSet ? evaluateHigh(pSet.high).name : null, lowName: pSet ? evaluateLow(pSet.low).name : null,
      dealerHighName: dSet && done ? evaluateHigh(dSet.high).name : null, dealerLowName: dSet && done ? evaluateLow(dSet.low).name : null,
      outcome: h.outcome, highResult: h.high, lowResult: h.lowRes, net: h.net,
    };
  }

  view(forPid: string | null): PgView {
    const mine = forPid ? this.hands.get(forPid) : undefined;
    return {
      kind: 'pai-gow', tableId: this.def.id,
      msLeft: mine?.phase === 'set' ? Math.max(0, mine.deadline - Date.now()) : null,
      seats: this.seats.map((pid, seat) => {
        const h = pid ? this.hands.get(pid) : undefined;
        return {
          seat, playerId: pid, name: pid ? this.club.nameOf(pid) : null, color: pid ? this.club.colorOf(pid) : null, ante: h?.ante ?? 0,
          status: !pid ? 'Open seat' : !h ? 'Waiting' : h.phase === 'set' ? 'Setting hand' : h.outcome === 'win' ? `Won ${fmt(h.net ?? 0)}` : h.outcome === 'push' ? 'Push' : 'Lost',
        };
      }),
      mine: mine ? this.handView(mine) : null,
    };
  }

  summary(): TableSummary {
    const active = [...this.hands.values()].some((h) => h.phase === 'set');
    return { id: this.def.id, players: this.seats.filter(Boolean).length, phase: active ? 'playing' : 'open', active };
  }
}
