/**
 * Live poker hand engine: blinds, streets, no-limit betting with min-raise and short all-in
 * rules, side pots and split pots. Pure and deterministic: the deck is passed in already
 * shuffled, and the server drives it with player and bot actions.
 *
 * Built for community-card games. Hold'em uses 2 hole cards and the best five of seven; Omaha
 * variants plug in 4 hole cards and their own evaluator (see docs/POKER_VARIANTS_SPEC.md).
 */
import type { Card } from './cards.js';
import { bestOf, compareHands, type HandValue } from './poker.js';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'done';
export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];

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
}

export interface PlayerState {
  seat: number;
  id: string;
  /** Chips behind (not yet committed). */
  stack: number;
  /** Committed on this street. */
  committed: number;
  /** Committed over the whole hand. */
  total: number;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  /** May still raise this street (false after acting until someone makes a full raise). */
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
  players: PlayerState[];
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
  /** Size of the last full bet or raise this street (the minimum raise increment). */
  minRaise: number;
  result: HandResult | null;
  log: string[];
  evaluate: (hole: Card[], board: Card[]) => HandValue;
}

export type PokerAction = { type: 'fold' } | { type: 'check' } | { type: 'call' } | { type: 'raise'; to: number };

export interface Legal {
  canCheck: boolean;
  /** Chips needed to call (0 when checking is allowed). */
  call: number;
  canRaise: boolean;
  /** Raise-to bounds (total committed this street after the raise). */
  minRaiseTo: number;
  maxRaiseTo: number;
}

const holdemEval = (hole: Card[], board: Card[]) => bestOf([...hole, ...board]).value;

/** Next occupied index after i in a ring of n, using the predicate. */
function nextIdx(n: number, from: number, ok: (i: number) => boolean): number {
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (ok(i)) return i;
  }
  return -1;
}

export function startHand(cfg: HandConfig): HandState {
  const holeCards = cfg.holeCards ?? 2;
  const live = cfg.seats.map((s, seat) => (s && s.stack > 0 ? seat : -1)).filter((x) => x >= 0);
  if (live.length < 2) throw new Error('need two players with chips');
  if (!cfg.seats[cfg.button]) throw new Error('button seat is empty');
  const deck = [...cfg.deck];
  const players: PlayerState[] = live.map((seat) => ({
    seat, id: cfg.seats[seat]!.id, stack: cfg.seats[seat]!.stack, committed: 0, total: 0, hole: [],
    folded: false, allIn: false, acted: false, raiseRight: true, lastAction: null,
  }));
  const n = players.length;
  const pIdxOfSeat = (seat: number) => players.findIndex((p) => p.seat === seat);
  // Button may sit on a seat that has no chips this hand: use the next live seat clockwise.
  let btn = pIdxOfSeat(cfg.button);
  if (btn < 0) {
    const s = nextIdx(cfg.seats.length, cfg.button, (i) => pIdxOfSeat(i) >= 0);
    btn = pIdxOfSeat(s);
  }
  // Heads-up: the button posts the small blind and acts first before the flop.
  const sbI = n === 2 ? btn : (btn + 1) % n;
  const bbI = (sbI + 1) % n;
  const s: HandState = {
    players, button: players[btn].seat, sbSeat: players[sbI].seat, bbSeat: players[bbI].seat, sb: cfg.sb, bb: cfg.bb,
    board: [], deck, street: 'preflop', toAct: null, currentBet: 0, minRaise: cfg.bb, result: null, log: [],
    evaluate: cfg.evaluate ?? holdemEval,
  };
  // Deal one card at a time, starting left of the button.
  for (let r = 0; r < holeCards; r++) for (let k = 1; k <= n; k++) players[(btn + k) % n].hole.push(deck.pop()!);
  post(s, sbI, cfg.sb, 'small blind');
  post(s, bbI, cfg.bb, 'big blind');
  s.currentBet = Math.max(players[sbI].committed, players[bbI].committed, cfg.bb);
  s.minRaise = cfg.bb;
  // Blinds haven't acted: the big blind keeps its option.
  for (const p of players) p.acted = false;
  s.toAct = firstToAct(s, n === 2 ? sbI : (bbI + 1) % n);
  if (s.toAct === null) runOutOrEnd(s);
  return s;
}

function post(s: HandState, i: number, amount: number, what: string): void {
  const p = s.players[i];
  const pay = Math.min(amount, p.stack);
  p.stack -= pay;
  p.committed += pay;
  p.total += pay;
  if (p.stack === 0) p.allIn = true;
  p.lastAction = what;
  s.log.push(`${p.id} posts ${what} ${pay}`);
}

const canAct = (p: PlayerState) => !p.folded && !p.allIn;

/** From index i (inclusive), the first player who still needs to act this street. */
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

export function legal(s: HandState): Legal | null {
  if (s.toAct === null) return null;
  const p = s.players[s.toAct];
  const call = Math.min(s.currentBet - p.committed, p.stack);
  const maxRaiseTo = p.committed + p.stack;
  const minRaiseTo = Math.min(s.currentBet + s.minRaise, maxRaiseTo);
  // Can't raise without raise rights, or when everyone else is all-in (nobody left to call).
  const others = s.players.filter((o) => o !== p && canAct(o));
  const canRaise = p.raiseRight && maxRaiseTo > s.currentBet && others.length > 0;
  return { canCheck: p.committed >= s.currentBet, call: Math.max(0, call), canRaise, minRaiseTo, maxRaiseTo };
}

/** Apply an action for the player to act. Returns an error message, or null. */
export function act(s: HandState, playerId: string, a: PokerAction): string | null {
  if (s.toAct === null || s.result) return 'No action pending.';
  const i = s.toAct;
  const p = s.players[i];
  if (p.id !== playerId) return 'Not your turn.';
  const L = legal(s)!;
  switch (a.type) {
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
      if (!Number.isSafeInteger(to) || to > L.maxRaiseTo) return 'You don’t have that many chips.';
      const allIn = to === L.maxRaiseTo;
      if (to < L.minRaiseTo && !allIn) return `The minimum ${s.currentBet ? 'raise' : 'bet'} is to ${L.minRaiseTo}.`;
      if (to <= s.currentBet) return 'That isn’t a raise.';
      const increment = to - s.currentBet;
      const full = increment >= s.minRaise;
      const pay = to - p.committed;
      p.stack -= pay;
      p.committed = to;
      p.total += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = p.allIn ? 'all-in' : s.currentBet ? 'raise' : 'bet';
      s.currentBet = to;
      if (full) {
        s.minRaise = increment;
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
  endStreet(s);
}

function endStreet(s: HandState): void {
  for (const p of s.players) {
    p.committed = 0;
    p.acted = false;
    p.raiseRight = true;
  }
  s.currentBet = 0;
  s.minRaise = s.bb;
  const idx = STREETS.indexOf(s.street);
  if (s.street === 'river') return finish(s, true);
  s.street = STREETS[idx + 1];
  s.deck.pop(); // burn
  const count = s.street === 'flop' ? 3 : 1;
  for (let k = 0; k < count; k++) s.board.push(s.deck.pop()!);
  s.log.push(`${s.street}: ${s.board.map((c) => c.r + c.s[0]).join(' ')}`);
  for (const p of s.players) if (!p.folded) p.lastAction = p.allIn ? 'all-in' : null;
  // First to act after the flop: first live player left of the button.
  const btnI = s.players.findIndex((p) => p.seat === s.button);
  const start = (Math.max(0, btnI) + 1) % s.players.length;
  const actors = s.players.filter((p) => canAct(p));
  if (actors.length < 2) return runOutOrEnd(s);
  s.toAct = firstToAct(s, start);
  if (s.toAct === null) runOutOrEnd(s);
}

/** Nobody (or only one player) can still bet: deal the rest of the board and show down. */
function runOutOrEnd(s: HandState): void {
  s.toAct = null;
  const live = s.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(s, false);
  // A lone actor facing an all-in still has to decide: only when bets are matched do we run out.
  const actors = live.filter(canAct);
  if (actors.length === 1 && actors[0].committed < s.currentBet) {
    s.toAct = s.players.indexOf(actors[0]);
    return;
  }
  while (s.street !== 'river') {
    for (const p of s.players) { p.committed = 0; p.acted = false; }
    s.currentBet = 0;
    s.street = STREETS[STREETS.indexOf(s.street) + 1];
    s.deck.pop();
    const count = s.street === 'flop' ? 3 : 1;
    for (let k = 0; k < count; k++) s.board.push(s.deck.pop()!);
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
      const v = s.evaluate(p.hole, s.board);
      values.set(p.id, v);
      handNames[p.id] = v.name;
    }
  }
  // Clockwise from the left of the button, for odd chips.
  const btnI = s.players.findIndex((p) => p.seat === s.button);
  const order = s.players.map((_, k) => s.players[(btnI + 1 + k) % s.players.length].id);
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

/** Total in the middle (all streets). */
export const potTotal = (s: HandState) => s.players.reduce((a, p) => a + p.total, 0);
