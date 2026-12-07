/** Red Dog on the shared rail: ante, two cards, ten seconds to raise, the third card. */
import { randomInt } from 'node:crypto';
import { freshShoe, shuffle, type Card } from '../../../shared/src/cards.js';
import { LEAGUE } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { canRaise, needsThird, opening, rdPay, rdPayout, rdValue, type RdOpening } from '../../../shared/src/reddog.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { RedDogView } from '../../../shared/src/protocol.js';
import type { GameOp } from './types.js';
import { RailTable, type RailBet, type Resolution } from './railTable.js';

const DECKS = 6;

export class RedDogTable extends RailTable {
  protected readonly game = 'red-dog' as const;
  protected readonly rollButton = true;
  private shoe: Card[] = shuffle(freshShoe(DECKS), randomInt);
  private cards: Card[] = [];
  private open: RdOpening | null = null;
  private history: { spread: number | null; win: boolean | null }[] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.redDogBetMs, steps: this.open && needsThird(this.open) ? 2 : 1, stepMs: t.redDogCardMs, resultMs: t.redDogResultMs };
  }

  /** After the opening cards: a decision window on a spread; a beat before the result otherwise. */
  protected stepDelay(shown: number): number {
    const t = LEAGUE.timers;
    if (shown === 1 && this.open && canRaise(this.open)) return t.redDogDecideMs;
    return Math.round(t.redDogCardMs * 1.5);
  }

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'raise') return this.raise(pid);
    return super.handle(pid, op);
  }

  protected bet(pid: string, op: GameOp): string | null {
    const amount = Number(op.amount);
    const onto = this.bets.find((b) => b.pid === pid && b.fresh) ?? null;
    const now = (onto?.amount ?? 0) + amount;
    if (now < this.def.minBet || now > this.def.maxBet) return `The ante is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    return this.put(pid, 'ante', amount, onto);
  }

  /** Raise (match the ante) while the spread is up. */
  private raise(pid: string): string | null {
    if (this.phase !== 'live' || this.shown !== 1 || !this.open || !canRaise(this.open)) return 'You can only raise while the spread is up.';
    const b = this.bets.find((x) => x.pid === pid);
    if (!b) return 'You have no ante on this hand.';
    if (b.odds) return 'You’ve already raised.';
    const err = this.put(pid, 'ante', b.amount, b, { odds: b.amount });
    if (err) return err;
    this.club.refreshPlayer(pid);
    this.push();
    return null;
  }

  protected play(): void {
    if (this.shoe.length < 60) this.shoe = shuffle(freshShoe(DECKS), randomInt);
    this.cards = [this.shoe.pop()!, this.shoe.pop()!];
    this.open = opening(this.cards[0], this.cards[1]);
  }

  /** The third card goes out at the second reveal step. */
  protected afterStep(shown: number): void {
    if (shown === 2 && this.cards.length === 2) this.cards.push(this.shoe.pop()!);
  }

  protected resolve(b: RailBet): Resolution {
    return rdPayout(this.cards, b.amount, b.odds);
  }

  protected afterResolve(): void {
    const o = this.open!;
    const win = o.kind === 'spread' ? rdPayout(this.cards, 1, 0) > 0 : o.kind === 'pair' ? rdValue(this.cards[2]) === rdValue(this.cards[0]) : null;
    this.history = [{ spread: o.kind === 'spread' ? o.spread : null, win }, ...this.history].slice(0, 20);
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    const o = this.open!;
    return { g: 'red-dog', spot: b.odds ? 'raised' : 'ante', result: o.kind === 'spread' ? `spread ${o.spread}` : o.kind, hit: payout > b.amount + b.odds };
  }

  protected headline(): string {
    const o = this.open!;
    const names = this.cards.map((c) => c.r).join(' ');
    if (o.kind === 'consecutive') return `${names}: consecutive, a push`;
    if (o.kind === 'pair') return this.cards[2] && rdValue(this.cards[2]) === rdValue(this.cards[0]) ? `${names}: three of a kind! 11 to 1` : `${names}: a pair, a push`;
    return `${names}: ${rdPayout(this.cards, 1, 0) > 0 ? 'inside, a winner' : 'outside'} (spread ${o.spread})`;
  }

  protected label(b: RailBet): string {
    return b.odds ? 'Ante + raise' : 'Ante';
  }

  view(forPid: string | null): RedDogView {
    const live = this.phase === 'live' || this.phase === 'result';
    const o = live ? this.open : null;
    return {
      kind: 'red-dog', ...this.baseView(forPid),
      cards: live ? this.cards.slice(0, this.shown >= 2 || this.phase === 'result' ? 3 : 2) : [],
      opening: o ? { kind: o.kind, spread: o.kind === 'spread' ? o.spread : null } : null,
      pays: o ? (o.kind === 'spread' ? rdPay(o.spread) : o.kind === 'pair' ? 11 : 0) : null,
      deciding: this.phase === 'live' && this.shown === 1 && !!o && canRaise(o),
      history: this.history,
    };
  }
}
