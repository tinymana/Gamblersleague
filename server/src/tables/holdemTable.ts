/**
 * Live No-Limit Hold'em: people (and house bots) play each other; there's no rake.
 *
 * Chips: a seated player's stack is an allotment of their wallet (clamped to the wallet at the
 * start of every hand). Within a hand, everything they put in the pot is their wager on that
 * hand's round, grown with increaseWager as they bet; settlement pays back what they win. Bots play
 * with house chips that never touch the ledger, so chips won from bots are real and chips lost to
 * bots go to the house. A server restart voids the hand in progress and refunds what was put in.
 */
import { randomInt } from 'node:crypto';
import { freshDeck, shuffle, type CardView } from '../../../shared/src/cards.js';
import { LEAGUE, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { act, legal, potTotal, startHand, type HandState, type PokerAction } from '../../../shared/src/holdem.js';
import { BOTS, botDecide, botById, isBotId, type BotProfile } from '../../../shared/src/pokerBot.js';
import type { HoldemSeatView, HoldemView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

interface Sitter {
  id: string;
  bot: BotProfile | null;
  stack: number;
  /** Stand up once the current hand is over. */
  leaving: boolean;
  timeouts: number;
}

export class HoldemTable implements GameTable {
  private sitters: (Sitter | null)[];
  private hand: HandState | null = null;
  private handNo = 0;
  private button = -1;
  private roundId: string | null = null;
  private wagers = new Map<string, { wagerId: string; recorded: number }>();
  private preflopRaisers = new Set<string>();
  private foldedOn = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  private phase: HoldemView['phase'] = 'waiting';
  private message = 'Take a seat to start a game. Bots fill in until your friends arrive.';
  private log: string[] = [];
  /** People waiting for a bot to give up its seat. */
  private queue: string[] = [];
  private readonly sb: number;
  private readonly bb: number;
  private readonly buyIn: { min: number; max: number };

  constructor(readonly def: TableDef, private club: ClubRuntime) {
    this.sitters = Array(def.seats).fill(null);
    this.sb = def.blinds?.sb ?? 5;
    this.bb = def.blinds?.bb ?? 10;
    this.buyIn = def.buyIn ?? { min: 20 * this.bb, max: 100 * this.bb };
  }

  // ---- seating -------------------------------------------------------------------------------

  private seatOf(id: string): number {
    return this.sitters.findIndex((s) => s?.id === id);
  }

  private humans(): Sitter[] {
    return this.sitters.filter((s): s is Sitter => !!s && !s.bot);
  }

  sit(pid: string): string | null {
    if (this.seatOf(pid) >= 0 || this.queue.includes(pid)) return null;
    const p = this.club.ledger.player(pid);
    if (!p || p.status !== 'active') return 'Spectators can watch but not play.';
    if (this.club.seatedAt(pid)) return 'Leave your other table first.';
    const wallet = p.wallet;
    if (wallet < this.buyIn.min) return `You need at least ${fmt(this.buyIn.min)} chips in your wallet to sit (the house will lend you more from the menu).`;
    const seat = this.sitters.indexOf(null);
    if (seat < 0) {
      // A bot gives up its seat: now if it isn't in a hand, otherwise when the hand ends.
      const botSeat = this.sitters.findIndex((s) => s?.bot && !this.inHand(s.id));
      if (botSeat >= 0) {
        this.removeBot(botSeat);
        return this.sit(pid);
      }
      if (this.sitters.some((s) => s?.bot)) {
        for (const s of this.sitters) if (s?.bot && !s.leaving) { s.leaving = true; break; }
        this.queue.push(pid);
        this.club.toastPlayer(pid, 'A bot will give you its seat when this hand ends.', 'info');
        this.push();
        return null;
      }
      return 'Table is full. You can still watch.';
    }
    this.seatHuman(pid, seat);
    return null;
  }

  private seatHuman(pid: string, seat: number): void {
    const wallet = this.club.ledger.player(pid)?.wallet ?? 0;
    this.sitters[seat] = { id: pid, bot: null, stack: Math.min(wallet, this.buyIn.max), leaving: false, timeouts: 0 };
    this.club.onSeated(pid, this.def.id, seat);
    this.say(`${this.club.nameOf(pid)} sits down with ${fmt(this.sitters[seat]!.stack)}.`);
    this.push();
    this.maybeStart();
  }

  leave(pid: string): void {
    this.queue = this.queue.filter((q) => q !== pid);
    const seat = this.seatOf(pid);
    if (seat < 0) return;
    const s = this.sitters[seat]!;
    if (this.inHand(pid)) {
      s.leaving = true;
      // Fold now if it's their turn; otherwise they fold when the action reaches them.
      if (this.hand && this.hand.toAct !== null && this.hand.players[this.hand.toAct].id === pid) this.apply(pid, { type: 'fold' });
      else this.push();
      return;
    }
    this.standUp(seat);
    this.maybeStart();
  }

  private standUp(seat: number, reason?: string): void {
    const s = this.sitters[seat];
    if (!s) return;
    this.sitters[seat] = null;
    if (s.bot) return;
    this.club.onUnseated(s.id);
    if (reason) this.club.toastPlayer(s.id, reason, 'warn');
    this.club.refreshPlayer(s.id);
    this.push();
  }

  private removeBot(seat: number): void {
    const s = this.sitters[seat];
    if (!s?.bot) return;
    this.say(`${s.bot.name} (bot) gives up the seat.`);
    this.sitters[seat] = null;
  }

  private inHand(id: string): boolean {
    return !!this.hand && !this.hand.result && this.hand.players.some((p) => p.id === id && !p.folded);
  }

  /** Bots fill seats while a person is playing, keeping Team Red and Team Blue balanced. */
  private fillBots(): void {
    const humans = this.humans();
    if (!humans.length) {
      for (let i = 0; i < this.sitters.length; i++) if (this.sitters[i]?.bot) this.removeBot(i);
      return;
    }
    const want = Math.max(2, LEAGUE.poker.fillTo);
    let count = this.sitters.filter(Boolean).length;
    while (count < want) {
      const seat = this.sitters.indexOf(null);
      if (seat < 0) break;
      const teams = { red: 0, blue: 0 };
      for (const s of this.sitters) {
        const t = s?.bot ? s.bot.team : s ? this.club.ledger.player(s.id)?.team : null;
        if (t) teams[t]++;
      }
      const seated = new Set(this.sitters.map((s) => s?.id));
      const pool = BOTS.filter((b) => !seated.has(b.id));
      if (!pool.length) break;
      const want = teams.red <= teams.blue ? 'red' : 'blue';
      const pick = pool.filter((b) => b.team === want)[0] ?? pool[0];
      this.sitters[seat] = { id: pick.id, bot: pick, stack: this.buyIn.max, leaving: false, timeouts: 0 };
      this.say(`${pick.name} (bot, Team ${pick.team === 'red' ? 'Red' : 'Blue'}) sits in.`);
      count++;
    }
  }

  // ---- the hand ------------------------------------------------------------------------------

  private maybeStart(): void {
    if (this.hand && !this.hand.result) return;
    if (this.timer) return;
    this.fillBots();
    const ready = this.sitters.filter((s) => s && s.stack > 0);
    if (!this.humans().length || ready.length < 2) {
      this.phase = 'waiting';
      this.message = this.humans().length ? 'Waiting for another player…' : 'Take a seat to start a game. Bots fill in until your friends arrive.';
      this.push();
      return;
    }
    this.phase = 'waiting';
    this.message = 'Next hand starting…';
    this.setTimer(LEAGUE.timers.pokerNextHandMs, () => this.deal());
    this.push();
  }

  private deal(): void {
    // Stacks: people can't play chips their wallet no longer has; busted stacks top up from the wallet.
    for (let i = 0; i < this.sitters.length; i++) {
      const s = this.sitters[i];
      if (!s) continue;
      if (s.bot) {
        if (s.stack < this.bb) s.stack = this.buyIn.max;
        continue;
      }
      const wallet = this.club.ledger.player(s.id)?.wallet ?? 0;
      if (s.stack < this.bb && wallet >= this.bb) {
        s.stack = Math.min(wallet, this.buyIn.max);
        this.club.toastPlayer(s.id, `Topped up to ${fmt(s.stack)} from your wallet.`, 'info');
      }
      s.stack = Math.min(s.stack, wallet);
      if (s.stack < this.bb) this.standUp(i, 'You’re out of chips for this table. Borrow from the house in the menu, then sit back down.');
    }
    this.fillBots();
    const live = this.sitters.map((s) => (s && s.stack > 0 ? s : null));
    if (live.filter(Boolean).length < 2 || !this.humans().length) {
      this.hand = null;
      return this.maybeStart();
    }
    // Move the button to the next seat with chips.
    for (let k = 1; k <= this.sitters.length; k++) {
      const i = (this.button + k + this.sitters.length) % this.sitters.length;
      if (live[i]) { this.button = i; break; }
    }
    this.hand = startHand({
      seats: live.map((s) => (s ? { id: s.id, stack: s.stack } : null)), button: this.button,
      sb: this.sb, bb: this.bb, deck: shuffle(freshDeck(), randomInt),
    });
    this.handNo++;
    this.phase = 'playing';
    this.wagers.clear();
    this.preflopRaisers.clear();
    this.foldedOn.clear();
    this.roundId = this.club.ledger.openRound(this.club.code, this.def.id, 'holdem');
    this.log = [];
    this.say(`Hand ${this.handNo}. ${this.nameOf(this.hand.players.find((p) => p.seat === this.hand!.sbSeat)!.id)} posts ${this.sb}, ${this.nameOf(this.hand.players.find((p) => p.seat === this.hand!.bbSeat)!.id)} posts ${this.bb}.`);
    this.record();
    this.afterAction();
  }

  /** Put every person's chips in the pot onto their wager for this hand. */
  private record(): void {
    if (!this.hand || !this.roundId) return;
    for (const p of this.hand.players) {
      if (isBotId(p.id) || p.total === 0) continue;
      const w = this.wagers.get(p.id);
      const ledger = this.club.ledger;
      if (!w) {
        const res = ledger.placeWager(p.id, this.roundId, p.total, { game: 'holdem', hand: this.handNo });
        if (res.ok) this.wagers.set(p.id, { wagerId: res.wagerId, recorded: p.total });
        else console.error(`[${this.def.id}] wager failed for ${p.id}: ${res.error}`);
      } else if (p.total > w.recorded) {
        if (ledger.increaseWager(w.wagerId, p.total - w.recorded)) w.recorded = p.total;
        else console.error(`[${this.def.id}] increase failed for ${p.id}`);
      }
      this.club.refreshPlayer(p.id);
    }
  }

  handle(pid: string, op: GameOp): string | null {
    if (op.op === 'act') {
      const a = op.action;
      const me = this.sitters[this.seatOf(pid)];
      if (me) me.timeouts = 0;
      if (a === 'fold' || a === 'check' || a === 'call') return this.apply(pid, { type: a });
      if (a === 'raise') return this.apply(pid, { type: 'raise', to: Number(op.amount) });
      return 'Unknown move.';
    }
    if (op.op === 'rebuy') {
      const seat = this.seatOf(pid);
      if (seat < 0) return 'Take a seat first.';
      if (this.inHand(pid)) return 'Top up between hands.';
      const wallet = this.club.ledger.player(pid)?.wallet ?? 0;
      const s = this.sitters[seat]!;
      const to = Math.min(wallet, this.buyIn.max);
      if (to <= s.stack) return `Your stack is already at the ${fmt(this.buyIn.max)} maximum (or all your wallet).`;
      s.stack = to;
      this.say(`${this.club.nameOf(pid)} tops up to ${fmt(to)}.`);
      this.push();
      return null;
    }
    return 'Unknown move.';
  }

  private apply(pid: string, a: PokerAction): string | null {
    const h = this.hand;
    if (!h || h.result || h.toAct === null) return 'Wait for your turn.';
    const street = h.street;
    const L = legal(h);
    const actor = h.players[h.toAct];
    const totalBefore = actor.total;
    const committedBefore = actor.committed;
    const err = act(h, pid, a);
    if (err) return err;
    const p = h.players.find((x) => x.id === pid)!;
    if (street === 'preflop' && a.type === 'raise') this.preflopRaisers.add(pid);
    if (a.type === 'fold') this.foldedOn.set(pid, street);
    // Describe the move from what was paid: the street may already have closed and reset.
    const name = this.nameOf(pid);
    const paid = p.total - totalBefore;
    const allIn = p.stack === 0 && paid > 0;
    const line = a.type === 'fold' ? `${name} folds.`
      : paid === 0 ? `${name} checks.`
      : a.type === 'call' || (L && !L.canRaise) || committedBefore + paid <= (L ? L.call + committedBefore : 0)
        ? `${name} calls ${fmt(paid)}${allIn ? ' and is all in' : ''}.`
        : `${name} ${L?.canCheck ? 'bets' : 'raises to'} ${fmt(committedBefore + paid)}${allIn ? ' (all in)' : ''}.`;
    this.say(line);
    this.record();
    this.afterAction();
    return null;
  }

  private afterAction(): void {
    const h = this.hand!;
    this.clearTimer();
    if (h.result) return this.settle();
    const p = h.players[h.toAct!];
    const sitter = this.sitters[p.seat];
    if (sitter?.bot) {
      const bot = sitter.bot;
      const wait = LEAGUE.timers.pokerBotMinMs + randomInt(LEAGUE.timers.pokerBotMaxMs - LEAGUE.timers.pokerBotMinMs);
      this.message = `${bot.name} is thinking…`;
      this.setTimer(wait, () => {
        if (this.hand !== h || h.toAct === null || h.players[h.toAct].id !== bot.id) return;
        const move = botDecide(h, bot.style, randomInt);
        if (this.apply(bot.id, move)) this.apply(bot.id, legal(h)?.canCheck ? { type: 'check' } : { type: 'fold' });
      });
    } else if (!sitter || sitter.leaving) {
      return void this.apply(p.id, legal(h)?.canCheck ? { type: 'check' } : { type: 'fold' });
    } else {
      this.message = `${this.nameOf(p.id)} to act.`;
      this.setTimer(LEAGUE.timers.pokerActMs, () => {
        if (this.hand !== h || h.toAct === null || h.players[h.toAct].id !== p.id) return;
        sitter.timeouts++;
        const L = legal(h);
        this.club.toastPlayer(p.id, L?.canCheck ? 'Time’s up — you check.' : 'Time’s up — you fold.', 'warn');
        if (sitter.timeouts >= 3) sitter.leaving = true;
        this.apply(p.id, L?.canCheck ? { type: 'check' } : { type: 'fold' });
      });
    }
    this.push();
  }

  private settle(): void {
    const h = this.hand!;
    const r = h.result!;
    // Stacks after the hand.
    for (const p of h.players) {
      const s = this.sitters[p.seat];
      if (s && s.id === p.id) s.stack = p.stack;
    }
    const payouts = new Map<string, number>();
    const details = new Map<string, unknown>();
    const people = h.players.filter((p) => !isBotId(p.id)).length;
    for (const [pid, w] of this.wagers) {
      const p = h.players.find((x) => x.id === pid)!;
      const won = r.payouts[pid] ?? 0;
      payouts.set(w.wagerId, won);
      const v = r.showdown && r.shown.includes(pid) ? h.evaluate(p.hole, h.board) : null;
      details.set(w.wagerId, {
        g: 'holdem', won: won > p.total, showdown: r.showdown && r.shown.includes(pid), folded: this.foldedOn.get(pid) ?? null,
        hand: v?.name ?? null, cat: v?.cat ?? -1, pot: potTotal(h), vsBots: h.players.length - people, vsPeople: people - 1,
        preflopRaise: this.preflopRaisers.has(pid),
      });
      const net = won - p.total;
      if (net > 0) this.club.toastPlayer(pid, `You win ${fmt(won)}${v ? ` with ${v.name}` : ''} (+${fmt(net)}).`, 'win');
    }
    const ev = this.roundId ? this.club.ledger.settleRound(this.roundId, payouts, { table: this.def.id, hand: this.handNo, board: h.board, pots: r.pots }, details) : null;
    this.roundId = null;
    for (const pot of r.pots) {
      const names = pot.winners.map((w) => this.nameOf(w)).join(' and ');
      this.say(`${names} ${pot.winners.length > 1 ? 'split' : 'wins'} ${fmt(pot.amount)}${pot.handName ? ` with ${pot.handName}` : ''}.`);
    }
    this.phase = r.showdown ? 'showdown' : 'waiting';
    this.message = this.log[this.log.length - 1] ?? '';
    if (ev) this.club.afterSettlement(ev);
    this.push();
    this.setTimer(r.showdown ? LEAGUE.timers.pokerShowdownMs : 2_000, () => this.cleanup());
  }

  private cleanup(): void {
    // Leaving players and bots stand up; people waiting take the freed seats.
    for (let i = 0; i < this.sitters.length; i++) {
      const s = this.sitters[i];
      if (!s) continue;
      if (s.leaving) {
        if (s.bot) this.removeBot(i);
        else this.standUp(i, s.timeouts >= 3 ? 'You timed out three times in a row, so you’ve been stood up.' : undefined);
      }
    }
    while (this.queue.length) {
      const pid = this.queue.shift()!;
      let seat = this.sitters.indexOf(null);
      if (seat < 0) {
        seat = this.sitters.findIndex((s) => s?.bot);
        if (seat < 0) { this.queue.unshift(pid); break; }
        this.removeBot(seat);
      }
      if (!this.club.seatedAt(pid)) this.seatHuman(pid, seat);
    }
    this.hand = null;
    this.maybeStart();
  }

  // ---- plumbing ------------------------------------------------------------------------------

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

  private nameOf(id: string): string {
    return botById(id)?.name ?? this.club.nameOf(id);
  }

  private say(line: string): void {
    this.log.push(line);
    if (this.log.length > 12) this.log.shift();
  }

  private push(): void {
    this.club.pushTable(this.def.id);
  }

  shutdown(): void {
    this.clearTimer();
    if (this.roundId) this.club.ledger.voidRound(this.roundId);
    this.roundId = null;
  }

  view(forPid: string | null): HoldemView {
    const h = this.hand;
    const r = h?.result ?? null;
    const seats: HoldemSeatView[] = this.sitters.map((s, seat) => {
      const p = h?.players.find((x) => x.seat === seat && x.id === s?.id);
      const player = s && !s.bot ? this.club.ledger.player(s.id) : null;
      const showCards = !!p && (p.id === forPid || (!!r && r.shown.includes(p.id)));
      const cards: CardView[] = p ? p.hole.map((c) => (showCards ? c : { hidden: true })) : [];
      return {
        seat, playerId: s?.id ?? null, name: s ? this.nameOf(s.id) : null, bot: !!s?.bot,
        team: s?.bot ? s.bot.team : player?.team ?? null,
        avatar: s?.bot ? s.bot.avatar : player ? this.club.avatarOf(player) : null,
        stack: p ? p.stack : s?.stack ?? 0,
        bet: p && !r ? p.committed : 0,
        inHand: !!p, folded: !!p?.folded, allIn: !!p?.allIn,
        cards: p?.folded && p.id !== forPid ? [] : cards,
        lastAction: p?.lastAction ?? null,
        handName: p && r && showCards ? r.handNames[p.id] ?? null : null,
        won: p && r ? r.payouts[p.id] ?? 0 : 0,
        button: seat === this.button && !!s,
        sittingOut: !!s && !p,
      };
    });
    let you: HoldemView['you'] = null;
    const mySeat = forPid ? this.seatOf(forPid) : -1;
    if (forPid && mySeat >= 0) {
      const me = h?.players.find((x) => x.id === forPid);
      const myTurn = !!h && !r && h.toAct !== null && h.players[h.toAct].id === forPid;
      const L = myTurn ? legal(h!) : null;
      you = {
        seat: mySeat, stack: me ? me.stack : this.sitters[mySeat]!.stack,
        canCheck: !!L?.canCheck, call: L?.call ?? 0, canRaise: !!L?.canRaise, minRaiseTo: L?.minRaiseTo ?? 0, maxRaiseTo: L?.maxRaiseTo ?? 0,
        currentBet: h && !r ? h.currentBet : 0, committed: me && !r ? me.committed : 0,
      };
      if (!myTurn) { you.canCheck = false; you.canRaise = false; }
    }
    return {
      kind: 'holdem', tableId: this.def.id, phase: this.phase, street: h?.street ?? null, hand: this.handNo,
      blinds: { sb: this.sb, bb: this.bb }, buyIn: this.buyIn,
      board: h?.board ?? [], pot: h ? (r ? r.pots.reduce((a, p) => a + p.amount, 0) : potTotal(h)) : 0,
      toAct: h && !r && h.toAct !== null ? h.players[h.toAct].seat : null,
      msLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      seats, you, message: this.message, log: this.log.slice(-8),
    };
  }

  summary(): TableSummary {
    const people = this.humans().length;
    return { id: this.def.id, players: people, phase: this.phase, active: !!this.hand && !this.hand.result };
  }
}

