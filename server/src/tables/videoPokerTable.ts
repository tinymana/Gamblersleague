/**
 * Jacks or Better video poker machines: each player plays their own hands. Deal takes the bet
 * (coins × coin size) as one round; the draw settles it with the 9/6 pay table
 * (shared/src/videopoker.ts). A hand left mid-draw settles as dealt when the server shuts down.
 */
import { randomInt } from 'node:crypto';
import { freshDeck, shuffle, type Card } from '../../../shared/src/cards.js';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { VP_COINS, VP_COIN_SIZES, VP_PAYS, vpPayout } from '../../../shared/src/videopoker.js';
import type { TableSummary, VideoPokerView } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

interface Hand { roundId: string; wagerId: string; coins: number; coinSize: number; cards: Card[]; deck: Card[]; at: number }
interface Last { cards: Card[]; held: number[]; line: string | null; payout: number; bet: number; at: number }

export class VideoPokerTable implements GameTable {
  private hands = new Map<string, Hand>();
  private last = new Map<string, Last>();
  private lastAt = new Map<string, number>();

  constructor(readonly def: TableDef, private club: ClubRuntime) {}

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'deal') return this.deal(pid, Number(op.amount), Number(op.side));
    if (op.op === 'draw') return this.draw(pid, Number(op.amount) | 0);
    return 'Unknown move.';
  }

  private deal(pid: string, coins: number, coinSize: number): string | null {
    if (this.hands.has(pid)) return null; // a double tap
    if (!Number.isInteger(coins) || coins < 1 || coins > VP_COINS) return `Play 1 to ${VP_COINS} coins.`;
    if (!VP_COIN_SIZES.includes(coinSize)) return `Coins are ${VP_COIN_SIZES.join(', ')} chips.`;
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not play.';
    const room = roomById(this.def.room);
    if (!meetsRoom(this.club.ledger.bankroll(pid), room)) return 'Your bankroll is below this room’s threshold.';
    const bet = coins * coinSize;
    const roundId = this.club.ledger.openRound(this.club.code, this.def.id, 'jacks-or-better');
    const res = this.club.ledger.placeWager(pid, roundId, bet, { game: 'jacks-or-better', coins, coinSize }, room.minBankroll);
    if (!res.ok) { this.club.ledger.voidRound(roundId); return res.error; }
    const deck = shuffle(freshDeck(), randomInt);
    this.hands.set(pid, { roundId, wagerId: res.wagerId, coins, coinSize, cards: [deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!, deck.pop()!], deck, at: Date.now() });
    this.last.delete(pid);
    this.lastAt.set(pid, Date.now());
    this.club.refreshPlayer(pid);
    this.club.pushTable(this.def.id);
    return null;
  }

  /** Draw: `holdMask` bit k set = keep card k. */
  private draw(pid: string, holdMask: number): string | null {
    const h = this.hands.get(pid);
    if (!h) return null; // already drawn (a double tap)
    const held = [0, 1, 2, 3, 4].filter((k) => holdMask & (1 << k));
    for (let k = 0; k < 5; k++) if (!held.includes(k)) h.cards[k] = h.deck.pop()!;
    this.settle(pid, h, held);
    return null;
  }

  private settle(pid: string, h: Hand, held: number[]): void {
    this.hands.delete(pid);
    const { line, payout, per } = vpPayout(h.cards, h.coins, h.coinSize);
    const bet = h.coins * h.coinSize;
    const ev = this.club.ledger.settleRound(h.roundId, new Map([[h.wagerId, payout]]), { table: this.def.id, cards: h.cards }, new Map([[h.wagerId, { g: 'jacks-or-better', line, coins: h.coins, coinSize: h.coinSize, per }]]));
    this.last.set(pid, { cards: h.cards, held, line, payout, bet, at: Date.now() });
    this.lastAt.set(pid, Date.now());
    if (line === 'royal' || line === 'straight-flush' || line === 'quads') {
      const label = VP_PAYS.find((p) => p.key === line)!.label;
      this.club.broadcastToast(`${this.club.nameOf(pid)} hits a ${label.toLowerCase()} on ${this.def.name} for ${fmt(payout)}!`, 'win');
    }
    this.club.afterSettlement(ev);
    this.club.refreshPlayer(pid);
    this.club.pushTable(this.def.id);
  }

  view(forPid: string | null): VideoPokerView {
    const h = forPid ? this.hands.get(forPid) : undefined;
    const l = forPid ? this.last.get(forPid) : undefined;
    return {
      kind: 'videopoker', tableId: this.def.id, coins: VP_COINS, coinSizes: VP_COIN_SIZES, pays: VP_PAYS,
      hand: h ? { cards: h.cards, coins: h.coins, coinSize: h.coinSize } : null,
      last: l ? { cards: l.cards, held: l.held, line: l.line, payout: l.payout, bet: l.bet } : null,
    };
  }

  summary(): TableSummary {
    const active = [...this.lastAt.values()].filter((t) => Date.now() - t < 120_000).length;
    return { id: this.def.id, players: active, phase: 'open', active: active > 0 };
  }

  shutdown(): void {
    // Anyone mid-hand: settle it as dealt.
    for (const [pid, h] of [...this.hands]) this.settle(pid, h, [0, 1, 2, 3, 4]);
  }
}
