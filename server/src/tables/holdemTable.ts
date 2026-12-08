/**
 * Live poker tables — Hold'em, Crazy Pineapple, Double Board, Omaha (Low, High, Hi-Lo, Big O),
 * Seven-Card Stud, High Chicago, Follow the Queen, Baseball and Midnight Baseball: people (and
 * house bots) play each other; there's no rake. Variants: shared/src/pokerGames.ts.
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
import { MAX_DRAW, act, allCards, legal, potTotal, startHand, startNoPeek, startStud, type HandState, type PokerAction } from '../../../shared/src/holdem.js';
import { partial } from '../../../shared/src/handRank.js';
import { VARIANTS, VARIANT_LABEL, evaluatorFor, setupFor, stakesLabel, waysFor } from '../../../shared/src/pokerGames.js';
import type { PokerVariant } from '../../../shared/src/config.js';
import { BOTS, botDecide, botDiscard, botDraw, botById, isBotId, mateBot, type BotProfile } from '../../../shared/src/pokerBot.js';
import { LIVE_SEATS } from '../league.js';
import type { HoldemSeatView, HoldemView, TableSummary } from '../../../shared/src/protocol.js';
import type { ClubRuntime } from '../club.js';
import type { GameOp, GameTable } from './types.js';

interface Sitter {
  id: string;
  bot: BotProfile | null;
  stack: number;
  /** Stand up once the current hand is over. */
  leaving: boolean;
  /** Walked away mid-hand: the person is already free on the floor; this seat folds when the action reaches it. */
  gone?: boolean;
  timeouts: number;
  /** A drafted teammate in a bot seat: what they sat down with, and hands played. */
  buyIn?: number;
  hands?: number;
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
  /** The game being played: the table's own, or at Dealer's Choice the one picked for this hand. */
  private current: PokerVariant;
  /** Dealer's Choice: the player on the button is picking the game. */
  private choosing: { seat: number; pid: string } | null = null;
  /** Table notices already said from the engine's event list. */
  private eventsSaid = 0;

  constructor(readonly def: TableDef, private club: ClubRuntime) {
    this.current = def.poker?.variant ?? 'holdem';
    this.sitters = Array(def.seats).fill(null);
    this.sb = def.blinds?.sb ?? 5;
    this.bb = def.blinds?.bb ?? 10;
    this.buyIn = def.buyIn ?? { min: 20 * this.bb, max: 100 * this.bb };
  }

  get variant(): PokerVariant {
    return this.current;
  }

  /** Dealer's Choice: the games on offer (empty at a one-game table). */
  private get choices(): PokerVariant[] {
    return this.def.poker?.choice ?? [];
  }

  // ---- seating -------------------------------------------------------------------------------

  private seatOf(id: string): number {
    return this.sitters.findIndex((s) => s?.id === id);
  }

  private humans(): Sitter[] {
    return this.sitters.filter((s): s is Sitter => !!s && !s.bot);
  }

  sit(pid: string): string | null {
    const back = this.seatOf(pid);
    if (back >= 0) {
      // Walked away mid-hand and came straight back: the seat is still yours.
      const s = this.sitters[back]!;
      if (s.gone) {
        if (this.club.seatedAt(pid)) return 'Leave your other table first.';
        s.gone = false;
        s.leaving = false;
        this.club.onSeated(pid, this.def.id, back);
        this.push();
      }
      return null;
    }
    if (this.queue.includes(pid)) return null;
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
    if (this.inHand(pid) || (this.hand && !this.hand.result && this.hand.players.some((p) => p.id === pid))) {
      // Mid-hand: you fold and you're free to walk right away (online-poker style). Chips already in the
      // pot stay there; the hand settles your bets when it ends. The seat folds when the action reaches it.
      s.leaving = true;
      s.gone = true;
      const yourTurn = !!this.hand && this.hand.toAct !== null && this.hand.players[this.hand.toAct].id === pid;
      this.club.onUnseated(pid);
      this.club.refreshPlayer(pid);
      if (yourTurn) this.apply(pid, { type: 'fold' });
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
    if (s.gone) { this.push(); return; } // already on the floor (maybe at another table by now)
    this.club.onUnseated(s.id);
    if (reason) this.club.toastPlayer(s.id, reason, 'warn');
    this.club.refreshPlayer(s.id);
    this.push();
  }

  private removeBot(seat: number): void {
    const s = this.sitters[seat];
    if (!s?.bot) return;
    if (s.bot.mate && s.buyIn != null) {
      const net = s.stack - s.buyIn;
      this.club.league?.settleLive(this.club.code, s.bot.mate, this.def.id, net, s.hands ?? 0);
      this.say(`${s.bot.name} stands up ${net >= 0 ? `${fmt(net)} up` : `${fmt(-net)} down`} for Team ${s.bot.team === 'red' ? 'Red' : 'Blue'}.`);
      this.club.teamsChanged?.();
    } else this.say(`${s.bot.name} (bot) gives up the seat.`);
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
      const want = teams.red <= teams.blue ? 'red' : 'blue';
      // The team's drafted teammates take the bot seats first, with their own bankroll.
      const league = this.club.league;
      const mate = league?.liveCandidates(this.club.code, want, this.def.id, this.buyIn.min)[0];
      const mateProfile = mate ? mateBot(mate.npcId) : undefined;
      if (mate && mateProfile) {
        const stack = Math.min(mate.bankroll, this.buyIn.max);
        LIVE_SEATS.add(`${this.club.code}:${mate.npcId}`);
        this.sitters[seat] = { id: mateProfile.id, bot: mateProfile, stack, leaving: false, timeouts: 0, buyIn: stack, hands: 0 };
        this.say(`${mateProfile.name} (Team ${want === 'red' ? 'Red' : 'Blue'} teammate) sits in with ${fmt(stack)}.`);
        count++;
        continue;
      }
      const pool = BOTS.filter((b) => !seated.has(b.id));
      if (!pool.length) break;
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
        // A teammate who's busted stands up (their loss goes on the books); house bots reload.
        if (s.bot.mate && s.stack < this.bb) this.removeBot(i);
        else if (s.stack < this.bb) s.stack = this.buyIn.max;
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
    if (live.filter(Boolean).length >= 2 && this.humans().length) for (const s of live) if (s?.bot?.mate) s.hands = (s.hands ?? 0) + 1;
    if (live.filter(Boolean).length < 2 || !this.humans().length) {
      this.hand = null;
      return this.maybeStart();
    }
    // Move the button to the next seat with chips.
    for (let k = 1; k <= this.sitters.length; k++) {
      const i = (this.button + k + this.sitters.length) % this.sitters.length;
      if (live[i]) { this.button = i; break; }
    }
    if (this.choices.length) return this.startChoosing();
    this.dealHand();
  }

  /** Dealer's Choice: the player on the button picks the game (a bot picks for itself; time out and last hand's game plays again). */
  private startChoosing(): void {
    const chooser = this.sitters[this.button]!;
    this.choosing = { seat: this.button, pid: chooser.id };
    this.phase = 'choosing';
    this.log = [];
    if (chooser.bot) {
      const bot = chooser.bot;
      this.message = `${bot.name} is picking the game…`;
      this.setTimer(LEAGUE.timers.pokerBotMinMs + randomInt(LEAGUE.timers.pokerBotMaxMs), () => this.choose(bot.id, this.choices[randomInt(this.choices.length)]));
    } else {
      this.message = `${this.nameOf(chooser.id)} is picking the game…`;
      this.setTimer(LEAGUE.timers.pokerChooseMs, () => {
        this.club.toastPlayer(chooser.id, `Time’s up — ${VARIANT_LABEL[this.current]} again.`, 'warn');
        this.choose(chooser.id, this.current);
      });
    }
    this.push();
  }

  private choose(pid: string, v: PokerVariant): string | null {
    if (!this.choosing || this.choosing.pid !== pid) return 'It’s not your pick.';
    if (!this.choices.includes(v)) return 'That game isn’t on offer here.';
    this.clearTimer();
    this.choosing = null;
    this.current = v;
    this.dealHand(`${this.nameOf(pid)} picks ${VARIANT_LABEL[v]}.`);
    return null;
  }

  private dealHand(intro?: string): void {
    const live = this.sitters.map((s) => (s && s.stack > 0 ? s : null));
    if (live.filter(Boolean).length < 2 || !this.humans().length) {
      this.hand = null;
      return this.maybeStart();
    }
    if (!live[this.button]) {
      for (let k = 1; k <= this.sitters.length; k++) {
        const i = (this.button + k) % this.sitters.length;
        if (live[i]) { this.button = i; break; }
      }
    }
    const seats = live.map((s) => (s ? { id: s.id, stack: s.stack } : null));
    const deck = shuffle(freshDeck(), randomInt);
    const v = this.variant;
    const info = VARIANTS[v];
    const poker = setupFor(this.def, v);
    const lim = poker.limit ?? { small: this.bb, big: this.bb * 2, cap: 4 };
    this.hand = info.game === 'community' || info.game === 'draw'
      ? startHand({
        seats, button: this.button, sb: this.sb, bb: this.bb, deck, holeCards: info.holeCards, evaluate: evaluatorFor(v), ways: waysFor(v),
        boards: info.boards, discardAfterFlop: info.keep < info.holeCards, draw: info.game === 'draw',
        structure: poker?.limit ? { kind: 'fl', ...lim } : poker?.potLimit ? { kind: 'pl' } : { kind: 'nl' },
      })
      : v === 'midnight-baseball' ? startNoPeek({ seats, marker: this.button, ante: poker?.ante ?? 5, bet: lim.small, cap: lim.cap, deck })
      : startStud({
        seats, marker: this.button, ante: poker?.ante ?? 2, bringIn: poker?.bringIn ?? 5, small: lim.small, big: lim.big, cap: lim.cap, deck,
        wilds: v === 'follow-the-queen' || v === 'baseball' ? v : 'none', ways: waysFor(v),
      });
    this.eventsSaid = 0;
    this.handNo++;
    this.phase = 'playing';
    this.wagers.clear();
    this.preflopRaisers.clear();
    this.foldedOn.clear();
    // Stats go under the game played (Dealer's Choice hands count for the game picked).
    this.roundId = this.club.ledger.openRound(this.club.code, this.def.id, v);
    this.log = intro ? [intro] : [];
    const h = this.hand;
    const seatName = (seat: number | null) => this.nameOf(h.players.find((p) => p.seat === seat)?.id ?? '');
    if (h.game === 'community') this.say(`Hand ${this.handNo}. ${seatName(h.sbSeat)} posts ${this.sb}, ${seatName(h.bbSeat)} posts ${this.bb}.`);
    else if (h.game === 'draw') this.say(`Hand ${this.handNo}. ${seatName(h.sbSeat)} posts ${this.sb}, ${seatName(h.bbSeat)} posts ${this.bb}. Five cards each.`);
    else if (h.game === 'stud') this.say(`Hand ${this.handNo}. Antes in; ${seatName(h.bringInSeat)} brings it in for ${poker.bringIn ?? 5}.`);
    else this.say(`Hand ${this.handNo}. Antes in, seven cards each, face down. ${this.nameOf(h.players[h.toAct!].id)} flips first.`);
    this.sayEvents();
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
        const res = ledger.placeWager(p.id, this.roundId, p.total, { game: this.variant, hand: this.handNo });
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
    if (op.op === 'choose') return this.choose(pid, op.variant as PokerVariant);
    if (op.op === 'act') {
      const a = op.action as string;
      const me = this.sitters[this.seatOf(pid)];
      if (me) me.timeouts = 0;
      if (a === 'flip') {
        // A repeated tap (or a reconnect replaying it) carries the card count it saw: flip once.
        const p = this.hand?.players.find((x) => x.id === pid);
        if (p && typeof op.amount === 'number' && op.amount !== p.up.length) return null;
        return this.apply(pid, { type: 'flip' });
      }
      if (a === 'draw') {
        // The cards to throw away come as a bitmask of positions; a repeated tap draws once.
        const p = this.hand?.players.find((x) => x.id === pid);
        if (p && p.drew !== null) return null;
        const mask = Number(op.amount) | 0;
        return this.apply(pid, { type: 'draw', indices: [0, 1, 2, 3, 4].filter((k) => mask & (1 << k)) });
      }
      if (a === 'discard') {
        // A repeated tap carries the hand size it saw: discard once.
        const p = this.hand?.players.find((x) => x.id === pid);
        if (p && p.hole.length <= 2) return null;
        return this.apply(pid, { type: 'discard', index: Number(op.amount) });
      }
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
    if (a.type === 'flip') {
      const err = act(h, pid, a);
      if (err) return err;
      const p = h.players.find((x) => x.id === pid)!;
      const card = p.up[p.up.length - 1];
      this.say(`${this.nameOf(pid)} flips ${cardLabel(card)} — ${partial(p.up, (c) => c.r === '3' || c.r === '9').name}.`);
      this.sayEvents();
      this.afterAction();
      return null;
    }
    if (a.type === 'draw') {
      const err = act(h, pid, a);
      if (err) return err;
      const n = a.indices.length;
      this.say(n ? `${this.nameOf(pid)} draws ${n}.` : `${this.nameOf(pid)} stands pat.`);
      this.sayEvents();
      this.afterAction();
      return null;
    }
    if (a.type === 'discard') {
      const err = act(h, pid, a);
      if (err) return err;
      this.say(`${this.nameOf(pid)} throws a card away.`);
      this.sayEvents();
      this.afterAction();
      return null;
    }
    const street = h.street;
    const L = legal(h);
    const actor = h.players[h.toAct];
    const totalBefore = actor.total;
    const committedBefore = actor.committed;
    const err = act(h, pid, a);
    if (err) return err;
    const p = h.players.find((x) => x.id === pid)!;
    if ((street === 'preflop' || street === 'third') && a.type === 'raise') this.preflopRaisers.add(pid);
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
    this.sayEvents();
    this.record();
    this.afterAction();
    return null;
  }

  /** Engine notices (bonus fours, follower changes, new leaders) with player names. */
  private sayEvents(): void {
    const h = this.hand;
    if (!h) return;
    while (this.eventsSaid < h.events.length) {
      let line = h.events[this.eventsSaid++];
      for (const p of h.players) line = line.split(p.id).join(this.nameOf(p.id));
      this.say(line);
    }
  }

  private afterAction(): void {
    const h = this.hand!;
    this.clearTimer();
    if (h.result) return this.settle();
    const p = h.players[h.toAct!];
    const sitter = this.sitters[p.seat];
    const flipping = !!legal(h)?.canFlip;
    const discarding = !!legal(h)?.canDiscard || !!legal(h)?.canDraw;
    const autoDiscard = (): PokerAction => legal(h)?.canDraw
      ? { type: 'draw', indices: botDraw(h.players[h.toAct!].hole) }
      : { type: 'discard', index: botDiscard(h, h.players[h.toAct!]) };
    if (sitter?.bot) {
      const bot = sitter.bot;
      const wait = LEAGUE.timers.pokerBotMinMs + randomInt(LEAGUE.timers.pokerBotMaxMs - LEAGUE.timers.pokerBotMinMs);
      this.message = flipping ? `${bot.name} flips…` : discarding ? `${bot.name} is picking a card to throw away…` : `${bot.name} is thinking…`;
      this.setTimer(wait, () => {
        if (this.hand !== h || h.toAct === null || h.players[h.toAct].id !== bot.id) return;
        const move = discarding ? autoDiscard() : botDecide(h, bot.style, randomInt);
        if (this.apply(bot.id, move)) this.apply(bot.id, legal(h)?.canCheck ? { type: 'check' } : { type: 'fold' });
      });
    } else if (!sitter || sitter.gone) {
      // Walked away: the seat folds (or, where folding isn't a move, takes the automatic one).
      if (this.apply(p.id, { type: 'fold' })) this.apply(p.id, discarding ? autoDiscard() : flipping ? { type: 'flip' } : legal(h)?.canCheck ? { type: 'check' } : { type: 'fold' });
      return;
    } else if (sitter.leaving) {
      return void this.apply(p.id, discarding ? autoDiscard() : legal(h)?.canCheck ? { type: 'check' } : { type: 'fold' });
    } else {
      this.message = flipping ? `${this.nameOf(p.id)} to flip.` : discarding ? `${this.nameOf(p.id)} is picking a card to throw away.` : `${this.nameOf(p.id)} to act.`;
      this.setTimer(LEAGUE.timers.pokerActMs, () => {
        if (this.hand !== h || h.toAct === null || h.players[h.toAct].id !== p.id) return;
        sitter.timeouts++;
        const L = legal(h);
        if (L?.canDraw) {
          this.club.toastPlayer(p.id, 'Time’s up — the dealer draws for you, keeping your best cards.', 'warn');
          this.apply(p.id, autoDiscard());
          return;
        }
        if (L?.canDiscard) {
          this.club.toastPlayer(p.id, 'Time’s up — the dealer throws away the card that helps you least.', 'warn');
          this.apply(p.id, autoDiscard());
          return;
        }
        if (L?.canFlip) {
          // Out of time to flip: the next card flips itself, through the same path as a tap.
          this.club.toastPlayer(p.id, 'Time’s up — your next card flips.', 'warn');
          this.apply(p.id, { type: 'flip' });
          return;
        }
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
      const v = r.showdown && r.shown.includes(pid) ? (h.game === 'community' ? h.evaluate(p.hole, h.board) : h.evaluate(allCards(p), [])) : null;
      details.set(w.wagerId, {
        g: 'holdem', won: won > p.total, showdown: r.showdown && r.shown.includes(pid), folded: this.foldedOn.get(pid) ?? null,
        hand: r.handNames[pid] ?? v?.name ?? null, cat: v?.cat ?? -1, pot: potTotal(h), vsBots: h.players.length - people, vsPeople: people - 1,
        preflopRaise: this.preflopRaisers.has(pid),
      });
      const net = won - p.total;
      if (net > 0) this.club.toastPlayer(pid, `You win ${fmt(won)}${r.handNames[pid] ? ` with ${r.handNames[pid]}` : ''} (+${fmt(net)}).`, 'win');
    }
    const ev = this.roundId ? this.club.ledger.settleRound(this.roundId, payouts, { table: this.def.id, hand: this.handNo, board: h.board, pots: r.pots }, details) : null;
    this.roundId = null;
    for (const pot of r.pots) {
      if (pot.split) {
        // Split-pot games: one line per half, or a scoop.
        const scoop = pot.winners.length === 1 && pot.split.every((x) => x.winners[0] === pot.winners[0]);
        if (scoop && pot.split.length > 1) { this.say(`${this.nameOf(pot.winners[0])} scoops ${fmt(pot.amount)}!`); continue; }
        if (pot.split.length === 1 && h.ways && h.ways.length > 1) {
          const only = pot.split[0];
          const missing = h.ways.find((w) => w.label !== only.label)!.label.toLowerCase();
          this.say(`No ${missing}: ${only.winners.map((w) => this.nameOf(w)).join(' and ')} ${only.winners.length > 1 ? 'split' : 'takes'} all ${fmt(pot.amount)} with ${only.handName}.`);
          continue;
        }
        for (const part of pot.split) {
          const who = part.winners.map((w) => this.nameOf(w)).join(' and ');
          this.say(`${part.label}: ${who} ${part.winners.length > 1 ? 'split' : 'takes'} ${fmt(part.amount)} with ${part.handName}.`);
        }
        continue;
      }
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
    // Teammates in bot seats take their stacks back to their bankroll.
    for (let i = 0; i < this.sitters.length; i++) if (this.sitters[i]?.bot?.mate) this.removeBot(i);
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
      const up = p ? p.up : [];
      return {
        seat, playerId: s?.id ?? null, name: s ? this.nameOf(s.id) : null, bot: !!s?.bot,
        team: s?.bot ? s.bot.team : player?.team ?? null,
        avatar: s?.bot ? s.bot.avatar : player ? this.club.avatarOf(player) : null,
        mate: s?.bot?.mate ?? null,
        stack: p ? p.stack : s?.stack ?? 0,
        bet: p && !r ? p.committed : 0,
        inHand: !!p, folded: !!p?.folded, allIn: !!p?.allIn,
        cards: p?.folded && p.id !== forPid ? [] : cards,
        up: p?.folded && h?.game === 'community' ? [] : up,
        hiddenCount: p && !p.folded ? p.queue.length : 0,
        lastAction: p?.lastAction ?? null,
        handName: p && r && showCards ? r.handNames[p.id] ?? null : null,
        won: p && r ? r.payouts[p.id] ?? 0 : 0,
        button: seat === this.button && !!s,
        sittingOut: !!s && !p,
      };
    });
    let you: HoldemView['you'] = null;
    const found = forPid ? this.seatOf(forPid) : -1;
    const mySeat = found >= 0 && this.sitters[found]?.gone ? -1 : found;
    if (forPid && mySeat >= 0) {
      const me = h?.players.find((x) => x.id === forPid);
      const myTurn = !!h && !r && h.toAct !== null && h.players[h.toAct].id === forPid;
      const L = myTurn ? legal(h!) : null;
      you = {
        seat: mySeat, stack: me ? me.stack : this.sitters[mySeat]!.stack,
        canCheck: !!L?.canCheck, call: L?.call ?? 0, canRaise: !!L?.canRaise, minRaiseTo: L?.minRaiseTo ?? 0, maxRaiseTo: L?.maxRaiseTo ?? 0,
        currentBet: h && !r ? h.currentBet : 0, committed: me && !r ? me.committed : 0,
        fixedLimit: h?.structure.kind === 'fl', potLimit: h?.structure.kind === 'pl', canFlip: !!L?.canFlip, flipSeq: me?.up.length ?? 0,
        canDiscard: !!L?.canDiscard, canDraw: !!L?.canDraw, maxDraw: MAX_DRAW,
      };
      if (!myTurn) { you.canCheck = false; you.canRaise = false; you.canFlip = false; you.canDiscard = false; you.canDraw = false; }
    }
    return {
      kind: 'holdem', tableId: this.def.id, variant: this.variant,
      choice: this.choices.length ? {
        options: this.choices.map((id) => ({ id, label: VARIANT_LABEL[id] })),
        chooserSeat: this.choosing?.seat ?? null, yours: !!forPid && this.choosing?.pid === forPid,
      } : null, structure: this.structureLabel(), wildNote: this.wildNote(), wildRanks: this.wildRanks(),
      leaderSeat: h?.game === 'nopeek' && h.leader !== null && !r ? h.players[h.leader].seat : null,
      toBeat: h?.game === 'nopeek' && h.leader !== null && !r ? partial(h.players[h.leader].up, (c) => c.r === '3' || c.r === '9').name : null,
      flipSeat: h && !r && h.toAct !== null && legal(h)?.canFlip ? h.players[h.toAct].seat : null,
      phase: this.phase, street: h?.street ?? null, hand: this.handNo,
      blinds: { sb: this.sb, bb: this.bb }, buyIn: this.buyIn,
      board: h?.board ?? [], board2: h?.board2 ?? (VARIANTS[this.variant].boards === 2 ? [] : null), pot: h ? (r ? r.pots.reduce((a, p) => a + p.amount, 0) : potTotal(h)) : 0,
      toAct: h && !r && h.toAct !== null ? h.players[h.toAct].seat : null,
      msLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      seats, you, message: this.message, log: this.log.slice(-8),
    };
  }

  private structureLabel(): string {
    return stakesLabel(this.def, this.variant);
  }

  private wildRanks(): string[] {
    if (this.variant === 'baseball' || this.variant === 'midnight-baseball') return ['3', '9'];
    if (this.variant === '444') return ['4'];
    if (this.variant !== 'follow-the-queen') return [];
    const f = this.hand?.follower;
    return f?.rank ? ['Q', f.rank] : ['Q'];
  }

  private wildNote(): string | null {
    if (this.variant === 'baseball') return 'Threes and nines are wild · a four face up earns a free card';
    if (this.variant === 'midnight-baseball') return 'Threes and nines are wild · flip a four for a free face-down card';
    if (this.variant === 'omaha-hi-lo' || this.variant === 'big-o') return 'Every pot splits high and low · a low needs five different cards, eight or lower';
    if (this.variant === '444') return 'Every four is wild, in your hand or on the board';
    if (this.variant === 'five-card-draw') return this.hand?.phase === 'draw' ? 'The draw: throw away up to three cards' : null;
    if (this.variant === 'high-chicago') return 'Half of every pot goes to the highest spade face down';
    if (this.variant === 'double-board') return 'Half of every pot on each board';
    if (this.variant === 'crazy-pineapple') return this.hand?.phase === 'discard' ? 'Everyone throws one card away' : 'Three cards each · throw one away after the flop betting';
    if (this.variant !== 'follow-the-queen') return null;
    const f = this.hand?.follower;
    if (f?.rank) return `Queens and ${RANK_PLURAL[f.rank] ?? f.rank + 's'} are wild`;
    if (f?.pending) return 'Queens are wild · the next upcard sets the follower';
    return 'Queens are wild · a queen face up makes the next upcard’s rank wild too';
  }

  summary(): TableSummary {
    const people = this.humans().length;
    return { id: this.def.id, players: people, phase: this.phase, active: !!this.hand && !this.hand.result };
  }
}


const SUIT_MARK: Record<string, string> = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };
const cardLabel = (c: { r: string; s: string }) => `${c.r}${SUIT_MARK[c.s] ?? ''}`;
const RANK_PLURAL: Record<string, string> = { A: 'aces', K: 'kings', J: 'jacks', '10': 'tens', '9': 'nines', '8': 'eights', '7': 'sevens', '6': 'sixes', '5': 'fives', '4': 'fours', '3': 'threes', '2': 'twos' };
