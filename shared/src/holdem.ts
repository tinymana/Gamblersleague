/**
 * Live poker hand engine for every League poker table. Pure and deterministic: the deck is passed
 * in already shuffled, and the server drives it with player and bot actions.
 *
 *  - community games (Hold'em, Omaha Low): blinds, preflop/flop/turn/river;
 *  - seven-card stud (Follow the Queen, Baseball): antes, bring-in, up and down cards, action by
 *    the best exposed hand, wild cards, the follower card and Baseball's bonus fours;
 *  - Midnight Baseball (No Peek): everything dealt face down, players flip until they beat the
 *    leader, and each new leader opens a betting round.
 *
 * Betting is no-limit or fixed-limit (with a raise cap). Shared rules: a raise must be at least a
 * full bet or raise to reopen the action; side pots and split pots; uncalled bets come back; odd
 * chips go clockwise from the button or deal marker. House rules: docs/POKER_VARIANTS_SPEC.md.
 */
import type { Card, Rank } from './cards.js';
import { bestOf, compareHands, type HandValue } from './poker.js';
import { bestWild, exposedNatural, partial, type IsWild } from './handRank.js';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'third' | 'fourth' | 'fifth' | 'sixth' | 'seventh' | 'reveal' | 'showdown' | 'done';
export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];
export const STUD_STREETS: Street[] = ['third', 'fourth', 'fifth', 'sixth', 'seventh'];

export type GameKind = 'community' | 'stud' | 'nopeek';
export type BetStructure = { kind: 'nl' } | { kind: 'fl'; small: number; big: number; cap: number };
export type StudWilds = 'none' | 'follow-the-queen' | 'baseball';

export interface SeatIn {
  id: string;
  stack: number;
}

export interface HandConfig {
  /** One entry per table seat; null for an empty seat. Seat order is clockwise. */
  seats: (SeatIn | null)[];
  /** Seat index of the dealer button (must be occupied). */
  button: number;
  sb: number;
  bb: number;
  /** Shuffled deck; cards are drawn from the end. */
  deck: Card[];
  holeCards?: number;
  /** Best hand for showdown; defaults to best five of hole + board (Hold'em). */
  evaluate?: (hole: Card[], board: Card[]) => HandValue;
  structure?: BetStructure;
}

export interface StudConfig {
  seats: (SeatIn | null)[];
  /** Deal marker seat (rotates like a button). */
  marker: number;
  ante: number;
  bringIn: number;
  small: number;
  big: number;
  cap: number;
  deck: Card[];
  wilds: StudWilds;
}

export interface NoPeekConfig {
  seats: (SeatIn | null)[];
  marker: number;
  ante: number;
  /** The single fixed-limit increment used in every betting round. */
  bet: number;
  cap: number;
  deck: Card[];
}

export interface PlayerState {
  seat: number;
  id: string;
  /** Chips behind (not yet committed). */
  stack: number;
  /** Committed in this betting round. */
  committed: number;
  /** Committed over the whole hand (antes included). */
  total: number;
  /** Face-down cards (hole cards; stud down cards). */
  hole: Card[];
  /** Face-up cards, in the order dealt or flipped. */
  up: Card[];
  /** Midnight Baseball: cards still face down, in deal order, unseen by everyone. */
  queue: Card[];
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  /** May still raise this round (false after acting until someone makes a full raise). */
  raiseRight: boolean;
  lastAction: string | null;
}

export interface PotResult {
  amount: number;
  eligible: string[];
  winners: string[];
  /** Hand that won it, when shown down. */
  handName: string | null;
}

export interface HandResult {
  /** Chips each player takes back from the pots (including uncalled bets returned). */
  payouts: Record<string, number>;
  pots: PotResult[];
  showdown: boolean;
  /** Players whose cards are shown (live at showdown). */
  shown: string[];
  handNames: Record<string, string>;
}

export interface HandState {
  game: GameKind;
  players: PlayerState[];
  /** Button (community) or deal marker (stud and Midnight Baseball). */
  button: number;
  sbSeat: number;
  bbSeat: number;
  sb: number;
  bb: number;
  board: Card[];
  deck: Card[];
  street: Street;
  /** Index into players of who acts next, or null. */
  toAct: number | null;
  currentBet: number;
  /** No-limit: size of the last full bet or raise (the minimum raise increment). */
  minRaise: number;
  structure: BetStructure;
  /** Fixed-limit bet size this round. */
  betSize: number;
  /** Bets and full raises made this round (fixed-limit cap). */
  bets: number;
  result: HandResult | null;
  log: string[];
  /** Showdown evaluator. Stud and Midnight Baseball pass all of a player's cards as `hole`. */
  evaluate: (hole: Card[], board: Card[]) => HandValue;
  // Stud
  wilds: StudWilds;
  /** Follow the Queen: the current follower rank, and whether the next upcard sets it. */
  follower: { rank: Rank | null; pending: boolean };
  /** Notices for the table: bonus cards, follower changes, reveals. */
  events: string[];
  bringInSeat: number | null;
  // Midnight Baseball
  phase: 'bet' | 'flip';
  /** Player index of the current leader (best exposed hand), or null. */
  leader: number | null;
  /** Player index of the last player to flip. */
  lastFlipper: number | null;
}

export type PokerAction = { type: 'fold' } | { type: 'check' } | { type: 'call' } | { type: 'raise'; to: number } | { type: 'flip' };

export interface Legal {
  canCheck: boolean;
  /** Chips needed to call (0 when checking is allowed). */
  call: number;
  canRaise: boolean;
  /** Raise-to bounds (total committed this round after the raise). Equal in fixed limit. */
  minRaiseTo: number;
  maxRaiseTo: number;
  /** Midnight Baseball: it's this player's turn to flip a card. */
  canFlip: boolean;
}

const holdemEval = (hole: Card[], board: Card[]) => bestOf([...hole, ...board]).value;
const canAct = (p: PlayerState) => !p.folded && !p.allIn;

function blank(game: GameKind, deck: Card[], structure: BetStructure): HandState {
  return {
    game, players: [], button: 0, sbSeat: -1, bbSeat: -1, sb: 0, bb: 0, board: [], deck: [...deck], street: 'preflop', toAct: null,
    currentBet: 0, minRaise: 0, structure, betSize: 0, bets: 0, result: null, log: [], evaluate: holdemEval,
    wilds: 'none', follower: { rank: null, pending: false }, events: [], bringInSeat: null, phase: 'bet', leader: null, lastFlipper: null,
  };
}

function seatPlayers(seats: (SeatIn | null)[]): PlayerState[] {
  return seats.map((s, seat) => (s && s.stack > 0 ? seat : -1)).filter((x) => x >= 0).map((seat) => ({
    seat, id: seats[seat]!.id, stack: seats[seat]!.stack, committed: 0, total: 0, hole: [], up: [], queue: [],
    folded: false, allIn: false, acted: false, raiseRight: true, lastAction: null,
  }));
}

/** Index of the player at or after the given seat, clockwise. */
function idxFromSeat(s: HandState, seat: number): number {
  const n = s.players.length;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const d = (s.players[i].seat - seat + 64) % 64;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Players in dealing order: clockwise starting after the button / deal marker. */
function passOrder(s: HandState): PlayerState[] {
  const start = idxFromSeat(s, s.button + 1);
  return s.players.map((_, k) => s.players[(start + k) % s.players.length]);
}

// ---- community games ---------------------------------------------------------------------------

export function startHand(cfg: HandConfig): HandState {
  const holeCards = cfg.holeCards ?? 2;
  const structure = cfg.structure ?? { kind: 'nl' };
  const s = blank('community', cfg.deck, structure);
  s.players = seatPlayers(cfg.seats);
  const n = s.players.length;
  if (n < 2) throw new Error('need two players with chips');
  if (!cfg.seats[cfg.button]) throw new Error('button seat is empty');
  const btn = idxFromSeat(s, cfg.button);
  s.button = s.players[btn].seat;
  // Heads-up: the button posts the small blind and acts first before the flop.
  const sbI = n === 2 ? btn : (btn + 1) % n;
  const bbI = (sbI + 1) % n;
  Object.assign(s, { sbSeat: s.players[sbI].seat, bbSeat: s.players[bbI].seat, sb: cfg.sb, bb: cfg.bb, evaluate: cfg.evaluate ?? holdemEval });
  for (let r = 0; r < holeCards; r++) for (let k = 1; k <= n; k++) s.players[(btn + k) % n].hole.push(s.deck.pop()!);
  post(s, sbI, cfg.sb, 'small blind', true);
  post(s, bbI, cfg.bb, 'big blind', true);
  s.currentBet = Math.max(s.players[sbI].committed, s.players[bbI].committed, cfg.bb);
  s.minRaise = cfg.bb;
  s.betSize = structure.kind === 'fl' ? structure.small : cfg.bb;
  s.bets = 1; // the big blind is the first bet
  for (const p of s.players) p.acted = false; // the big blind keeps its option
  s.toAct = firstToAct(s, n === 2 ? sbI : (bbI + 1) % n);
  if (s.toAct === null) runOut(s);
  return s;
}

/** Post a forced bet. Live (blinds, bring-in) counts toward the round; antes are dead money. */
function post(s: HandState, i: number, amount: number, what: string, live: boolean): void {
  const p = s.players[i];
  const pay = Math.min(amount, p.stack);
  p.stack -= pay;
  p.total += pay;
  if (live) p.committed += pay;
  if (p.stack === 0) p.allIn = true;
  if (live) p.lastAction = what;
  s.log.push(`${p.id} posts ${what} ${pay}`);
}

// ---- seven-card stud ---------------------------------------------------------------------------

function isWildNow(s: HandState, c: Card): boolean {
  if (s.wilds === 'baseball') return c.r === '3' || c.r === '9';
  if (s.wilds === 'follow-the-queen') return c.r === 'Q' || (!!s.follower.rank && c.r === s.follower.rank);
  return false;
}
export const wildTest = (s: HandState): IsWild => (c) => isWildNow(s, c);

/** Deal a face-up card. Triggers Follow the Queen's follower and Baseball's bonus fours. */
function dealUp(s: HandState, p: PlayerState): void {
  const card = s.deck.pop();
  if (!card) return;
  p.up.push(card);
  if (s.wilds === 'follow-the-queen') {
    if (card.r === 'Q') {
      if (s.follower.rank) s.events.push(`Queen up: ${s.follower.rank}s are no longer wild. The next upcard sets the new follower.`);
      else if (!s.follower.pending) s.events.push('Queen up: the next upcard sets the follower.');
      s.follower = { rank: null, pending: true };
    } else if (s.follower.pending) {
      s.follower = { rank: card.r, pending: false };
      s.events.push(`${card.r}s are wild (followed the queen).`);
    }
  }
  if (s.wilds === 'baseball' && card.r === '4') {
    s.events.push(`${p.id} gets a free card for the four.`);
    dealUp(s, p);
  }
}

export function startStud(cfg: StudConfig): HandState {
  const s = blank('stud', cfg.deck, { kind: 'fl', small: cfg.small, big: cfg.big, cap: cfg.cap });
  s.players = seatPlayers(cfg.seats);
  if (s.players.length < 2) throw new Error('need two players with chips');
  s.button = cfg.marker;
  s.wilds = cfg.wilds;
  s.street = 'third';
  s.betSize = cfg.small;
  s.bb = cfg.small;
  s.evaluate = (cards) => bestWild(cards, wildTest(s));
  for (let i = 0; i < s.players.length; i++) post(s, i, cfg.ante, 'ante', false);
  // Third street: two down, one up, a card at a time, starting left of the marker.
  s.deck.pop();
  for (let pass = 0; pass < 2; pass++) for (const p of passOrder(s)) p.hole.push(s.deck.pop()!);
  const opening = new Map<PlayerState, Card>();
  for (const p of passOrder(s)) {
    const before = p.up.length;
    dealUp(s, p);
    opening.set(p, p.up[before]);
  }
  // Lowest printed opening upcard posts the bring-in (ace high; ties clockwise from the marker).
  let low: PlayerState | null = null;
  const v = (c: Card) => ({ A: 14, K: 13, Q: 12, J: 11 } as Record<string, number>)[c.r] ?? Number(c.r);
  for (const p of passOrder(s)) if (!low || v(opening.get(p)!) < v(opening.get(low)!)) low = p;
  const li = s.players.indexOf(low!);
  post(s, li, cfg.bringIn, 'bring-in', true);
  s.bringInSeat = low!.seat;
  s.currentBet = Math.max(cfg.bringIn, low!.committed);
  s.bets = 0; // completing to the small bet is the first bet
  low!.acted = true; // the bring-in has no option if everyone calls
  s.toAct = firstToAct(s, (li + 1) % s.players.length);
  if (s.toAct === null) runOut(s);
  return s;
}

/** Best exposed hand opens on fourth street and later (printed ranks, no wilds; ties clockwise from the marker). */
function studOpener(s: HandState): number {
  let best: PlayerState | null = null;
  let bestV: HandValue | null = null;
  for (const p of passOrder(s)) {
    if (p.folded) continue;
    const v = exposedNatural(p.up);
    if (!bestV || compareHands(v, bestV) > 0) { best = p; bestV = v; }
  }
  return s.players.indexOf(best!);
}

function dealStudStreet(s: HandState): void {
  s.deck.pop(); // burn
  for (const p of passOrder(s)) {
    if (p.folded) continue;
    if (s.street === 'seventh') { const c = s.deck.pop(); if (c) p.hole.push(c); } else dealUp(s, p);
  }
}

// ---- Midnight Baseball -------------------------------------------------------------------------

const BASEBALL: IsWild = (c) => c.r === '3' || c.r === '9';
const exposed = (p: PlayerState) => partial(p.up, BASEBALL);

export function startNoPeek(cfg: NoPeekConfig): HandState {
  const s = blank('nopeek', cfg.deck, { kind: 'fl', small: cfg.bet, big: cfg.bet, cap: cfg.cap });
  s.players = seatPlayers(cfg.seats);
  if (s.players.length < 2) throw new Error('need two players with chips');
  s.button = cfg.marker;
  s.wilds = 'baseball';
  s.street = 'reveal';
  s.betSize = cfg.bet;
  s.bb = cfg.bet;
  s.evaluate = (cards) => bestWild(cards, BASEBALL);
  for (let i = 0; i < s.players.length; i++) post(s, i, cfg.ante, 'ante', false);
  for (let pass = 0; pass < 7; pass++) for (const p of passOrder(s)) p.queue.push(s.deck.pop()!);
  // The first live seat clockwise from the marker flips first and opens the first round.
  s.phase = 'flip';
  s.toAct = s.players.indexOf(passOrder(s)[0]);
  return s;
}

function flip(s: HandState, i: number): void {
  const p = s.players[i];
  const card = p.queue.shift()!;
  p.up.push(card);
  s.lastFlipper = i;
  p.lastAction = 'flip';
  if (card.r === '4') {
    const bonus = s.deck.pop();
    if (bonus) { p.queue.push(bonus); s.events.push(`${p.id} flips a four: a free card goes face down at the end of their row.`); }
  }
  if (s.leader === null || s.players[s.leader].folded) {
    // No target yet: this reveal sets it and opens betting.
    s.leader = i;
    return openRound(s, i);
  }
  if (compareHands(exposed(p), exposed(s.players[s.leader])) > 0) {
    s.leader = i;
    s.events.push(`${p.id} takes the lead with ${exposed(p).name}.`);
    return openRound(s, i);
  }
  if (!p.queue.length) {
    // Out of cards without taking the lead: out of the hand, unless all in (still in for their pots).
    if (!p.allIn) { p.folded = true; p.lastAction = 'out'; s.events.push(`${p.id} runs out of cards and is out.`); }
    return nextChallenger(s);
  }
  s.toAct = i; // keep flipping
}

/** Fresh betting round opened by the given player (or the next eligible seat). */
function openRound(s: HandState, opener: number): void {
  for (const p of s.players) { p.committed = 0; p.acted = false; p.raiseRight = true; }
  s.currentBet = 0;
  s.bets = 0;
  s.phase = 'bet';
  if (s.players.filter((p) => !p.folded).length < 2) return finish(s, false);
  const next = firstToAct(s, opener);
  if (next === null) return nextChallenger(s); // fewer than two can bet: keep revealing
  s.toAct = next;
}

function nextChallenger(s: HandState): void {
  s.phase = 'flip';
  const live = s.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(s, false);
  if (s.leader !== null && s.players[s.leader].folded) s.leader = bestExposedLeader(s);
  const n = s.players.length;
  const from = s.lastFlipper ?? s.players.indexOf(passOrder(s)[0]) - 1;
  for (let k = 1; k <= n; k++) {
    const j = ((from + k) % n + n) % n;
    const p = s.players[j];
    if (p.folded || j === s.leader || !p.queue.length) continue;
    s.toAct = j;
    return;
  }
  // Nobody can challenge. Live all-in hands finish their reveals in deal order, then show down.
  s.toAct = null;
  for (const p of passOrder(s)) {
    if (p.folded) continue;
    while (p.queue.length) {
      const c = p.queue.shift()!;
      p.up.push(c);
      if (c.r === '4') { const b = s.deck.pop(); if (b) p.queue.push(b); }
    }
  }
  finish(s, true);
}

function bestExposedLeader(s: HandState): number | null {
  let best: number | null = null;
  for (const p of passOrder(s)) {
    if (p.folded || !p.up.length) continue;
    const i = s.players.indexOf(p);
    if (best === null || compareHands(exposed(p), exposed(s.players[best])) > 0) best = i;
  }
  return best;
}

// ---- betting (all games) -----------------------------------------------------------------------

/** From index i (inclusive), the first player who still needs to act this round. */
function firstToAct(s: HandState, i: number): number | null {
  const n = s.players.length;
  const live = s.players.filter((p) => !p.folded);
  if (live.length <= 1) return null;
  const actors = live.filter(canAct);
  // Nobody can act, or a lone actor has nothing to call: betting is over.
  if (actors.length === 0) return null;
  if (actors.length === 1 && actors[0].committed >= s.currentBet) return null;
  for (let k = 0; k < n; k++) {
    const j = (i + k) % n;
    const p = s.players[j];
    if (canAct(p) && (!p.acted || p.committed < s.currentBet)) return j;
  }
  return null;
}

/** Fixed limit: what a bet or raise goes to (completing a bring-in is a bet). */
function flTarget(s: HandState): number {
  return s.currentBet < s.betSize ? s.betSize : s.currentBet + s.betSize;
}

export function legal(s: HandState): Legal | null {
  if (s.toAct === null) return null;
  const p = s.players[s.toAct];
  if (s.game === 'nopeek' && s.phase === 'flip') return { canCheck: false, call: 0, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0, canFlip: true };
  const call = Math.min(s.currentBet - p.committed, p.stack);
  const allInTo = p.committed + p.stack;
  const others = s.players.filter((o) => o !== p && canAct(o));
  let canRaise = p.raiseRight && allInTo > s.currentBet && others.length > 0;
  let minRaiseTo: number, maxRaiseTo: number;
  if (s.structure.kind === 'fl') {
    canRaise &&= s.bets < s.structure.cap;
    minRaiseTo = maxRaiseTo = Math.min(flTarget(s), allInTo);
  } else {
    maxRaiseTo = allInTo;
    minRaiseTo = Math.min(s.currentBet + s.minRaise, allInTo);
  }
  return { canCheck: p.committed >= s.currentBet, call: Math.max(0, call), canRaise, minRaiseTo, maxRaiseTo, canFlip: false };
}

/** Apply an action for the player to act. Returns an error message, or null. */
export function act(s: HandState, playerId: string, a: PokerAction): string | null {
  if (s.toAct === null || s.result) return 'No action pending.';
  const i = s.toAct;
  const p = s.players[i];
  if (p.id !== playerId) return 'Not your turn.';
  const L = legal(s)!;
  if (L.canFlip) {
    // Folding is still allowed while it's your turn to flip.
    if (a.type === 'fold') {
      p.folded = true;
      p.lastAction = 'fold';
      s.log.push(`${p.id} folds`);
      nextChallenger(s);
      return null;
    }
    if (a.type !== 'flip') return 'Flip your next card.';
    flip(s, i);
    s.log.push(`${p.id} flips ${p.up[p.up.length - 1].r}`);
    return null;
  }
  switch (a.type) {
    case 'flip':
      return 'It’s not time to flip.';
    case 'fold':
      p.folded = true;
      p.lastAction = 'fold';
      break;
    case 'check':
      if (!L.canCheck) return 'You can’t check: there’s a bet to you.';
      p.lastAction = 'check';
      break;
    case 'call': {
      if (L.canCheck) { p.lastAction = 'check'; break; }
      const pay = L.call;
      p.stack -= pay;
      p.committed += pay;
      p.total += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = p.allIn ? 'all-in' : 'call';
      break;
    }
    case 'raise': {
      const to = Math.floor(a.to);
      if (!L.canRaise) return L.call > 0 ? 'You can only call or fold.' : 'You can only check.';
      if (!Number.isSafeInteger(to) || to > L.maxRaiseTo) return s.structure.kind === 'fl' ? `In fixed limit the ${s.currentBet ? 'raise' : 'bet'} is to ${L.minRaiseTo}.` : 'You don’t have that many chips.';
      const allIn = to === p.committed + p.stack;
      if (to < L.minRaiseTo && !allIn) return `The minimum ${s.currentBet ? 'raise' : 'bet'} is to ${L.minRaiseTo}.`;
      if (to <= s.currentBet) return 'That isn’t a raise.';
      const increment = to - s.currentBet;
      const full = s.structure.kind === 'fl' ? to >= flTarget(s) : increment >= s.minRaise;
      const pay = to - p.committed;
      p.stack -= pay;
      p.committed = to;
      p.total += pay;
      if (p.stack === 0) p.allIn = true;
      const completing = s.game === 'stud' && s.bets === 0 && s.currentBet > 0 && s.currentBet < s.betSize;
      p.lastAction = p.allIn ? 'all-in' : s.currentBet === 0 ? 'bet' : completing ? 'complete' : 'raise';
      s.currentBet = to;
      if (full) {
        s.bets++;
        if (s.structure.kind === 'nl') s.minRaise = increment;
        // A full raise reopens the betting for everyone.
        for (const o of s.players) if (o !== p && canAct(o)) { o.acted = false; o.raiseRight = true; }
      } else {
        // A short all-in: others must respond, but those who already acted can't re-raise.
        for (const o of s.players) if (o !== p && canAct(o)) o.acted = false;
      }
      break;
    }
  }
  p.acted = true;
  p.raiseRight = false;
  s.log.push(`${p.id} ${p.lastAction}${a.type === 'raise' ? ` to ${s.currentBet}` : ''}`);
  advance(s, i);
  return null;
}

function advance(s: HandState, from: number): void {
  const live = s.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(s, false);
  const next = firstToAct(s, (from + 1) % s.players.length);
  if (next !== null) {
    s.toAct = next;
    return;
  }
  endRound(s);
}

function resetRound(s: HandState): void {
  for (const p of s.players) {
    p.committed = 0;
    p.acted = false;
    p.raiseRight = true;
    if (!p.folded) p.lastAction = p.allIn ? 'all-in' : null;
  }
  s.currentBet = 0;
  s.minRaise = s.bb;
  s.bets = 0;
}

function endRound(s: HandState): void {
  if (s.game === 'nopeek') {
    resetRound(s);
    return nextChallenger(s);
  }
  if (s.street === 'river' || s.street === 'seventh') return finish(s, true);
  resetRound(s);
  if (s.game === 'stud') {
    s.street = STUD_STREETS[STUD_STREETS.indexOf(s.street) + 1];
    s.betSize = s.street === 'fourth' ? (s.structure as { small: number }).small : (s.structure as { big: number }).big;
    dealStudStreet(s);
    if (s.players.filter(canAct).length < 2) return runOut(s);
    s.toAct = firstToAct(s, studOpener(s));
    if (s.toAct === null) runOut(s);
    return;
  }
  s.street = STREETS[STREETS.indexOf(s.street) + 1];
  if (s.structure.kind === 'fl') s.betSize = s.street === 'flop' ? s.structure.small : s.structure.big;
  dealCommunity(s);
  // First to act after the flop: first live player left of the button.
  const start = (idxFromSeat(s, s.button) + 1) % s.players.length;
  if (s.players.filter(canAct).length < 2) return runOut(s);
  s.toAct = firstToAct(s, start);
  if (s.toAct === null) runOut(s);
}

function dealCommunity(s: HandState): void {
  s.deck.pop(); // burn
  const count = s.street === 'flop' ? 3 : 1;
  for (let k = 0; k < count; k++) s.board.push(s.deck.pop()!);
  s.log.push(`${s.street}: ${s.board.map((c) => c.r + c.s[0]).join(' ')}`);
}

/** Nobody (or only one player) can still bet: deal the rest and show down. */
function runOut(s: HandState): void {
  s.toAct = null;
  const live = s.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(s, false);
  // A lone actor facing an all-in still has to decide: only when bets are matched do we run out.
  const actors = live.filter(canAct);
  if (actors.length === 1 && actors[0].committed < s.currentBet) {
    s.toAct = s.players.indexOf(actors[0]);
    return;
  }
  if (s.game === 'stud') {
    while (s.street !== 'seventh') {
      resetRound(s);
      s.street = STUD_STREETS[STUD_STREETS.indexOf(s.street) + 1];
      dealStudStreet(s);
    }
  } else {
    while (s.street !== 'river') {
      resetRound(s);
      s.street = STREETS[STREETS.indexOf(s.street) + 1];
      dealCommunity(s);
    }
  }
  finish(s, true);
}

/** Main pot and side pots from what everyone put in. Folded chips stay in, but folded players can't win. */
export function buildPots(players: Pick<PlayerState, 'id' | 'total' | 'folded'>[]): { amount: number; eligible: string[]; contributors: string[] }[] {
  const levels = [...new Set(players.map((p) => p.total).filter((t) => t > 0))].sort((a, b) => a - b);
  const pots: { amount: number; eligible: string[]; contributors: string[] }[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    const contributors: string[] = [];
    for (const p of players) {
      const part = Math.min(p.total, level) - Math.min(p.total, prev);
      if (part > 0) { amount += part; contributors.push(p.id); }
    }
    const eligible = players.filter((p) => !p.folded && p.total >= level).map((p) => p.id);
    if (amount > 0) {
      const last = pots[pots.length - 1];
      // Same eligible players as the pot below: it's the same pot.
      if (last && last.eligible.join() === eligible.join()) {
        last.amount += amount;
        for (const c of contributors) if (!last.contributors.includes(c)) last.contributors.push(c);
      } else if (eligible.length === 0 && last) {
        last.amount += amount;
      } else {
        pots.push({ amount, eligible, contributors });
      }
    }
    prev = level;
  }
  return pots;
}

/** All of a player's cards for showdown (stud and Midnight Baseball use every card they hold). */
export const allCards = (p: PlayerState): Card[] => [...p.hole, ...p.up, ...p.queue];

function finish(s: HandState, showdown: boolean): void {
  s.toAct = null;
  s.street = showdown ? 'showdown' : 'done';
  const payouts: Record<string, number> = {};
  for (const p of s.players) payouts[p.id] = 0;
  const live = s.players.filter((p) => !p.folded);
  const handNames: Record<string, string> = {};
  const values = new Map<string, HandValue>();
  if (showdown) {
    for (const p of live) {
      const v = s.game === 'community' ? s.evaluate(p.hole, s.board) : s.evaluate(allCards(p), []);
      values.set(p.id, v);
      handNames[p.id] = v.name;
    }
  }
  // Clockwise from the left of the button / deal marker, for odd chips.
  const order = passOrder(s).map((p) => p.id);
  const pots: PotResult[] = [];
  for (const pot of buildPots(s.players)) {
    let winners: string[];
    if (pot.eligible.length === 1) winners = pot.eligible;
    else if (!showdown) winners = live.map((p) => p.id).filter((id) => pot.eligible.includes(id));
    else {
      let best: HandValue | null = null;
      winners = [];
      for (const id of pot.eligible) {
        const v = values.get(id)!;
        const c = best ? compareHands(v, best) : 1;
        if (c > 0) { best = v; winners = [id]; } else if (c === 0) winners.push(id);
      }
    }
    if (!winners.length) winners = live.map((p) => p.id);
    const share = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - share * winners.length;
    for (const w of winners) payouts[w] += share;
    for (const id of order) {
      if (!odd) break;
      if (winners.includes(id)) { payouts[id] += 1; odd--; }
    }
    pots.push({ amount: pot.amount, eligible: pot.eligible, winners, handName: showdown && pot.eligible.length > 1 ? values.get(winners[0])!.name : null });
  }
  for (const p of s.players) p.stack += payouts[p.id];
  s.result = { payouts, pots, showdown, shown: showdown ? live.map((p) => p.id) : [], handNames };
  s.log.push(`pots: ${pots.map((p) => `${p.amount}→${p.winners.join('/')}`).join(', ')}`);
}

/** Total in the middle (all rounds, antes included). */
export const potTotal = (s: HandState) => s.players.reduce((a, p) => a + p.total, 0);
