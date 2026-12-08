/** Red Dog on the shared rail: two cards up, bet Inside or Outside, the third card settles it. */
import { randomInt } from 'node:crypto';
import { freshShoe, shuffle, type Card } from '../../../shared/src/cards.js';
import { LEAGUE } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { RD_SIDES, payLabel, rdOutcome, rdPayout, rdSpread, winningRanks, type RdOutcome, type RdSide } from '../../../shared/src/reddog.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { RedDogView } from '../../../shared/src/protocol.js';
import type { GameOp } from './types.js';
import { RailTable, type RailBet, type Resolution } from './railTable.js';

const DECKS = 6;

export class RedDogTable extends RailTable {
  protected readonly game = 'red-dog' as const;
  protected readonly rollButton = true;
  private shoe: Card[] = shuffle(freshShoe(DECKS), randomInt);
  /** The two opening cards (dealt as betting opens), then the third. */
  private cards: Card[] = [];
  private spread = 0;
  private history: { spread: number; won: RdOutcome }[] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.redDogBetMs, steps: 1, stepMs: Math.round(t.redDogCardMs * 1.5), resultMs: t.redDogResultMs };
  }

  private draw(): Card {
    if (this.shoe.length < 20) this.shoe = shuffle(freshShoe(DECKS), randomInt);
    return this.shoe.pop()!;
  }

  /** The two cards go up as the betting opens; pairs, back-to-back cards and deuce-ace are burned and dealt again. */
  protected openBetting(): void {
    if (this.shoe.length < 60) this.shoe = shuffle(freshShoe(DECKS), randomInt);
    let a = this.draw(), b = this.draw();
    while (rdSpread(a, b) == null) { a = this.draw(); b = this.draw(); }
    this.cards = [a, b];
    this.spread = rdSpread(a, b)!;
    super.openBetting();
  }

  protected bet(pid: string, op: GameOp): string | null {
    const side = op.spot as RdSide;
    if (!RD_SIDES.includes(side)) return 'Bet Inside or Outside.';
    const amount = Number(op.amount);
    const onto = this.bets.find((b) => b.pid === pid && b.spot === side && b.fresh) ?? null;
    const now = (onto?.amount ?? 0) + amount;
    if (now < this.def.minBet || now > this.def.maxBet) return `Each bet is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    return this.put(pid, side, amount, onto);
  }

  protected play(): void {}

  /** The third card goes out on the reveal. */
  protected afterStep(shown: number): void {
    if (shown === 1 && this.cards.length === 2) this.cards.push(this.draw());
  }

  protected resolve(b: RailBet): Resolution {
    return rdPayout(this.cards, b.spot as RdSide, b.amount);
  }

  protected afterResolve(): void {
    this.history = [{ spread: this.spread, won: rdOutcome(this.cards) }, ...this.history].slice(0, 20);
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    return { g: 'red-dog', spot: b.spot, result: `spread ${this.spread} · ${rdOutcome(this.cards)}`, hit: payout > b.amount };
  }

  protected headline(): string {
    const names = this.cards.map((c) => c.r).join(' ');
    const o = rdOutcome(this.cards);
    return `${names}: ${o === 'post' ? 'on the post, the house takes it' : o === 'inside' ? 'inside wins' : 'outside wins'}`;
  }

  protected label(b: RailBet): string {
    return b.spot === 'inside' ? 'Inside' : 'Outside';
  }

  view(forPid: string | null): RedDogView {
    const up = this.phase !== 'idle' && this.cards.length >= 2;
    const side = (s: RdSide) => ({ ranks: winningRanks(this.spread, s), pays: payLabel(winningRanks(this.spread, s)) });
    return {
      kind: 'red-dog', ...this.baseView(forPid),
      cards: up ? this.cards.slice(0, this.phase === 'betting' ? 2 : 3) : [],
      spread: up ? this.spread : null,
      sides: up ? { inside: side('inside'), outside: side('outside') } : null,
      outcome: this.phase === 'result' && this.cards.length === 3 ? rdOutcome(this.cards) : null,
      history: this.history,
    };
  }
}
