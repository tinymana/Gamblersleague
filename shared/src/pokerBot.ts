/**
 * Poker bots: house-funded regulars who hold seats until friends arrive. Each is on Team Red or
 * Team Blue and wears one of the player models.
 *
 * Decisions: estimate equity by dealing out the rest of the hand at random against the live
 * opponents, then weigh it against pot odds and the bot's style. Solid, not exploitable by
 * simply betting, and not a chip ATM.
 */
import { freshDeck, type Card, type Rng } from './cards.js';
import { bestOf, compareHands } from './poker.js';
import { legal, potTotal, type HandState, type PlayerState, type PokerAction } from './holdem.js';
import type { AvatarId } from './avatars.js';
import type { Team } from './protocol.js';
import { mateAvatar, teammateById } from './teammates.js';

export type BotStyle = 'rock' | 'shark' | 'maniac' | 'station';

export interface BotProfile {
  id: string;
  name: string;
  team: Team;
  avatar: AvatarId;
  style: BotStyle;
  blurb: string;
  /** Set when the bot is a drafted league teammate (their stack is their own bankroll). */
  mate?: string;
  /** Their intro card in the cutscene pack (house bots only). */
  card?: 'red-careful' | 'red-knowing' | 'red-wild' | 'blue-relaxed' | 'blue-sharp' | 'blue-patient';
}

export const BOTS: BotProfile[] = [
  { id: 'bot:rocco', name: 'Rocco', team: 'red', avatar: 'man-2', style: 'rock', blurb: 'Only plays the good ones.', card: 'red-careful' },
  { id: 'bot:dee', name: 'Dee', team: 'blue', avatar: 'woman-2', style: 'shark', blurb: 'Patient, then ruthless.', card: 'blue-sharp' },
  { id: 'bot:jojo', name: 'Jojo', team: 'red', avatar: 'man-4', style: 'maniac', blurb: 'Raises first, thinks later.', card: 'red-wild' },
  { id: 'bot:lou', name: 'Lou', team: 'blue', avatar: 'man-3', style: 'station', blurb: 'Hates to fold.', card: 'blue-relaxed' },
  { id: 'bot:mira', name: 'Mira', team: 'red', avatar: 'woman-1', style: 'shark', blurb: 'Reads the table.', card: 'red-knowing' },
  { id: 'bot:sal', name: 'Sal', team: 'blue', avatar: 'man-1', style: 'rock', blurb: 'Waits for aces.', card: 'blue-patient' },
];
export const MATE_BOT = 'bot:mate:';

/** A drafted teammate in a bot seat: plays to their stats (rating and Luck). */
export function mateBot(npcId: string): BotProfile | undefined {
  const t = teammateById(npcId);
  if (!t) return undefined;
  const r = t.ratings.poker;
  const style: BotStyle = r >= 8 ? 'shark' : t.luck >= 8 ? 'maniac' : r <= 4 ? 'station' : 'rock';
  return { id: `${MATE_BOT}${npcId}`, name: t.name, team: t.team, avatar: mateAvatar(npcId), style, blurb: t.style, mate: npcId };
}

export const botById = (id: string): BotProfile | undefined => BOTS.find((b) => b.id === id) ?? (id.startsWith(MATE_BOT) ? mateBot(id.slice(MATE_BOT.length)) : undefined);
export const isBotId = (id: string) => id.startsWith('bot:');

interface Style {
  /** Equity edge over pot odds needed to continue. */
  callMargin: number;
  /** Equity needed to bet or raise for value. */
  valueAt: number;
  /** Chance to bluff when checked to / to bluff-raise. */
  bluff: number;
  /** Bet size as a fraction of the pot. */
  size: number;
}
const STYLES: Record<BotStyle, Style> = {
  rock: { callMargin: 0.08, valueAt: 0.68, bluff: 0.03, size: 0.6 },
  shark: { callMargin: 0.03, valueAt: 0.6, bluff: 0.1, size: 0.7 },
  maniac: { callMargin: -0.02, valueAt: 0.52, bluff: 0.25, size: 0.95 },
  station: { callMargin: -0.06, valueAt: 0.72, bluff: 0.04, size: 0.5 },
};

/** Monte Carlo equity of `hole` on `board` against `opponents` random hands. */
export function equity(hole: Card[], board: Card[], opponents: number, rng: Rng, iterations = 160, evaluate?: HandState['evaluate']): number {
  const used = new Set([...hole, ...board].map((x) => x.r + x.s));
  const rest = freshDeck().filter((x) => !used.has(x.r + x.s));
  const ev = evaluate ?? ((h: Card[], b: Card[]) => bestOfFast(h, b));
  let score = 0;
  for (let it = 0; it < iterations; it++) {
    // Partial shuffle: draw what we need.
    const deck = rest.slice();
    const need = opponents * hole.length + (5 - board.length);
    for (let k = 0; k < need; k++) {
      const j = k + rng(deck.length - k);
      [deck[k], deck[j]] = [deck[j], deck[k]];
    }
    let d = 0;
    const fullBoard = board.concat(deck.slice(d, d + 5 - board.length));
    d += 5 - board.length;
    const mine = ev(hole, fullBoard);
    let beaten = false, ties = 0;
    for (let o = 0; o < opponents; o++) {
      const theirs = ev(deck.slice(d, d + hole.length), fullBoard);
      d += hole.length;
      const cmp = compareHands(mine, theirs);
      if (cmp < 0) { beaten = true; break; }
      if (cmp === 0) ties++;
    }
    if (!beaten) score += 1 / (1 + ties);
  }
  return score / iterations;
}

const bestOfFast = (h: Card[], b: Card[]) => bestOf([...h, ...b]).value;

/**
 * Stud and Midnight Baseball equity: complete every live hand to seven cards at random, knowing
 * only what this bot may see — its own cards (in stud) and everyone's face-up cards.
 */
export function studEquity(s: HandState, me: PlayerState, rng: Rng, iterations = 90): number {
  const mine = s.game === 'nopeek' ? me.up : [...me.hole, ...me.up];
  const others = s.players.filter((p) => p !== me && !p.folded);
  const seen = new Set([...mine, ...s.players.flatMap((p) => p.up)].map((x) => x.r + x.s));
  const pool = freshDeck().filter((x) => !seen.has(x.r + x.s));
  let score = 0;
  for (let it = 0; it < iterations; it++) {
    const deck = pool.slice();
    let d = 0;
    const draw = (k: number) => {
      const out = [];
      for (let i = 0; i < k && d < deck.length; i++) {
        const j = d + rng(deck.length - d);
        [deck[d], deck[j]] = [deck[j], deck[d]];
        out.push(deck[d++]);
      }
      return out;
    };
    const myHand = [...mine, ...draw(Math.max(0, 7 - mine.length))];
    const v = s.evaluate(myHand, []);
    let beaten = false, ties = 0;
    for (const o of others) {
      const theirs = s.evaluate([...o.up, ...draw(Math.max(0, 7 - o.up.length))], []);
      const cmp = compareHands(v, theirs);
      if (cmp < 0) { beaten = true; break; }
      if (cmp === 0) ties++;
    }
    if (!beaten) score += 1 / (1 + ties);
  }
  return score / iterations;
}

/** The bot's move. `rng(n)` returns 0..n-1. */
export function botDecide(s: HandState, style: BotStyle, rng: Rng): PokerAction {
  const L = legal(s);
  if (!L || s.toAct === null) return { type: 'check' };
  if (L.canFlip) return { type: 'flip' };
  const me = s.players[s.toAct];
  const st = STYLES[style];
  const opponents = s.players.filter((p) => p !== me && !p.folded).length;
  const eq = s.game === 'community'
    ? equity(me.hole, s.board, Math.max(1, opponents), rng, s.board.length ? 160 : 120, s.evaluate)
    : studEquity(s, me, rng);
  const pot = potTotal(s);
  const roll = rng(1000) / 1000;
  const raiseTo = (frac: number) => {
    const target = s.currentBet + Math.max(L.minRaiseTo - s.currentBet, Math.round((pot + L.call) * frac));
    return Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, target));
  };
  // A little noise so bots aren't perfectly readable.
  const e = eq + (rng(100) - 50) / 1000;
  if (L.canCheck) {
    if (L.canRaise && (e >= st.valueAt || roll < st.bluff)) return { type: 'raise', to: raiseTo(st.size) };
    return { type: 'check' };
  }
  const odds = L.call / (pot + L.call);
  if (L.canRaise && (e >= st.valueAt + 0.08 || (roll < st.bluff / 2 && e > odds))) return { type: 'raise', to: raiseTo(st.size + 0.2) };
  // Short-stacked and calling for most of the stack: need a real hand.
  if (e >= odds + st.callMargin) return { type: 'call' };
  return { type: 'fold' };
}
