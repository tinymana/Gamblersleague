/** Bingo on the shared rail: buy up to four cards, then 30 balls come out one at a time. */
import { randomInt } from 'node:crypto';
import { BINGO_BALLS, bingoCard, drawBingo, scoreBingo } from '../../../shared/src/draws.js';
import { LEAGUE } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { WagerDetail } from '../../../shared/src/analytics.js';
import type { BingoView } from '../../../shared/src/protocol.js';
import type { GameOp } from './types.js';
import { RailTable, type RailBet, type Resolution } from './railTable.js';

const MAX_CARDS = 4;

/** Cards travel flat, column by column (B1..B5, I1..I5, …); the centre (index 12) is the free space, 0. */
const toGrid = (flat: number[]): number[][] => [0, 1, 2, 3, 4].map((c) => flat.slice(c * 5, c * 5 + 5));

export class BingoTable extends RailTable {
  protected readonly game = 'bingo' as const;
  private draw: number[] = [];
  private last: number[] = [];

  protected timing() {
    const t = LEAGUE.timers;
    return { betMs: t.bingoBetMs, steps: BINGO_BALLS, stepMs: t.bingoBallMs, resultMs: t.bingoResultMs };
  }

  protected bet(pid: string, op: GameOp): string | null {
    const amount = Number(op.amount);
    if (amount < this.def.minBet || amount > this.def.maxBet) return `Each card is ${fmt(this.def.minBet)}–${fmt(this.def.maxBet)} chips.`;
    if (this.bets.filter((b) => b.pid === pid).length >= MAX_CARDS) return `Up to ${MAX_CARDS} cards a game.`;
    return this.put(pid, 'card', amount, null, { numbers: bingoCard(randomInt).flat() });
  }

  protected play(): void {
    this.draw = drawBingo(randomInt);
  }

  private score(b: RailBet, drawn: number[]) {
    return scoreBingo(toGrid(b.numbers!), drawn);
  }

  protected resolve(b: RailBet): Resolution {
    const s = this.score(b, this.draw);
    b.hits = s.lines;
    return b.amount * s.mult;
  }

  protected afterResolve(): void {
    this.last = this.draw;
  }

  protected detail(b: RailBet, payout: number): WagerDetail {
    const s = this.score(b, this.draw);
    return { g: 'bingo', spot: 'card', result: `${s.lines} line${s.lines === 1 ? '' : 's'}${s.corners ? ' + corners' : ''}`, hit: payout > 0, hits: s.lines };
  }

  protected headline(): string {
    return `Bingo game ${this.roundNo} is in`;
  }

  protected label(b: RailBet): string {
    return `Card ${this.bets.concat(this.settled).filter((x) => x.pid === b.pid).indexOf(b) + 1}`;
  }

  view(forPid: string | null): BingoView {
    const live = this.phase === 'live' || this.phase === 'result';
    const base = this.baseView(forPid);
    if (live) {
      const drawn = this.draw.slice(0, this.shown);
      for (const b of base.myBets) if (b.numbers && b.payout == null) b.hits = scoreBingo(toGrid(b.numbers), drawn).lines;
    }
    return { kind: 'bingo', ...base, drawn: live ? this.draw.slice(0, this.shown) : [], last: this.last };
  }
}
