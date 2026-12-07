/**
 * What each live poker variant is: community or stud, how many hole cards, how many boards, how
 * the pot splits. The server starts hands from this and the poker screen reads it to show your hand.
 */
import type { Card } from './cards.js';
import type { PokerSetup, PokerVariant, TableDef } from './config.js';
import { fmt } from './chips.js';
import { bestOf, type HandValue } from './poker.js';
import { bestWild, highSpadeInHole, omahaHigh, omahaLow, omahaLow8 } from './handRank.js';
import { allCards, type Way } from './holdem.js';

export interface VariantInfo {
  game: 'community' | 'stud' | 'nopeek' | 'draw';
  /** Hole cards dealt (community games). */
  holeCards: number;
  /** Hole cards you keep (Crazy Pineapple throws one away after the flop). */
  keep: number;
  boards: 1 | 2;
  /** Exactly two hole cards and three from the board (Omaha family). */
  omaha: boolean;
  /** The pot splits: these are the halves, for the rules and the screen. */
  split: string[] | null;
}

const C = (holeCards: number, extra: Partial<VariantInfo> = {}): VariantInfo => ({ game: 'community', holeCards, keep: holeCards, boards: 1, omaha: false, split: null, ...extra });
const STUD: VariantInfo = { game: 'stud', holeCards: 0, keep: 0, boards: 1, omaha: false, split: null };

export const VARIANTS: Record<PokerVariant, VariantInfo> = {
  holdem: C(2),
  'crazy-pineapple': C(3, { keep: 2 }),
  'double-board': C(2, { boards: 2, split: ['Board A', 'Board B'] }),
  'omaha-high': C(4, { omaha: true }),
  'omaha-low': C(4, { omaha: true }),
  'omaha-hi-lo': C(4, { omaha: true, split: ['High', 'Low'] }),
  'big-o': C(5, { omaha: true, split: ['High', 'Low'] }),
  'seven-card-stud': STUD,
  'high-chicago': { ...STUD, split: ['High', 'High spade'] },
  'follow-the-queen': STUD,
  baseball: STUD,
  'midnight-baseball': { ...STUD, game: 'nopeek' },
  '444': C(4),
  'five-card-draw': { ...C(5), game: 'draw' },
};

export const VARIANT_LABEL: Record<PokerVariant, string> = {
  holdem: 'No-Limit Hold’em', 'crazy-pineapple': 'Crazy Pineapple', 'double-board': 'Double Board Hold’em', '444': '444',
  'omaha-high': 'Pot-Limit Omaha', 'omaha-low': 'Omaha Low', 'omaha-hi-lo': 'Omaha Hi-Lo', 'big-o': 'Big O',
  'five-card-draw': 'Five-Card Draw', 'seven-card-stud': 'Seven-Card Stud', 'high-chicago': 'High Chicago (Black Mariah)',
  'follow-the-queen': 'Follow the Queen', baseball: 'Baseball', 'midnight-baseball': 'Midnight Baseball',
};

/** One line for the game list at Dealer's Choice. */
export const VARIANT_BLURB: Record<PokerVariant, string> = {
  holdem: 'Two cards, five on the board.',
  'crazy-pineapple': 'Three cards; throw one away after the flop betting.',
  'double-board': 'Two boards; half the pot on each.',
  '444': 'Four cards, every four wild, use any of your cards.',
  'omaha-high': 'Four cards, play exactly two. Pot limit.',
  'omaha-low': 'Four cards, lowest hand wins it all.',
  'omaha-hi-lo': 'Four cards, split high and low (8 or better).',
  'big-o': 'Five cards, split high and low. Pot limit.',
  'five-card-draw': 'Five cards, one draw of up to three.',
  'seven-card-stud': 'Classic stud, no wild cards.',
  'high-chicago': 'Stud; half to the high spade face down.',
  'follow-the-queen': 'Stud; queens wild and the card after a queen.',
  baseball: 'Stud; threes and nines wild, fours earn a card.',
  'midnight-baseball': 'No peek: flip until you beat the leader.',
};

/** Each game's felt in the tabletop pack (Dealer's Choice re-dresses the table for the game picked). */
export const VARIANT_ART: Record<PokerVariant, string> = {
  holdem: 'holdem', 'crazy-pineapple': 'crazy-pineapple', 'double-board': 'double-board-holdem', '444': '444',
  'omaha-high': 'omaha-high', 'omaha-low': 'omaha-low', 'omaha-hi-lo': 'omaha-hi-lo', 'big-o': 'big-o',
  'five-card-draw': 'five-card-draw', 'seven-card-stud': 'seven-card-stud', 'high-chicago': 'high-chicago',
  'follow-the-queen': 'follow-the-queen', baseball: 'baseball', 'midnight-baseball': 'baseball',
};

/** How each game is bet, at a Dealer's Choice table (one-game tables say it in their own setup). */
const STRUCTURE: Record<PokerVariant, 'nl' | 'pl' | 'fl'> = {
  holdem: 'nl', 'crazy-pineapple': 'nl', 'double-board': 'nl', '444': 'nl',
  'omaha-high': 'pl', 'big-o': 'pl',
  'omaha-low': 'fl', 'omaha-hi-lo': 'fl', 'five-card-draw': 'fl', 'seven-card-stud': 'fl', 'high-chicago': 'fl',
  'follow-the-queen': 'fl', baseball: 'fl', 'midnight-baseball': 'fl',
};

/**
 * The setup a hand of `v` plays with at this table: the table's own at a one-game table; at Dealer's
 * Choice, the game's usual structure at the table's stakes (Midnight Baseball antes 5, one bet size).
 */
export function setupFor(def: TableDef, v: PokerVariant = def.poker!.variant): PokerSetup {
  const poker = def.poker!;
  if (!poker.choice) return poker;
  const lim = poker.limit ?? { small: 10, big: 20, cap: 4 };
  const kind = STRUCTURE[v];
  if (v === 'midnight-baseball') return { variant: v, limit: { small: lim.small, big: lim.small, cap: lim.cap }, ante: 5 };
  return { variant: v, limit: kind === 'fl' ? lim : undefined, potLimit: kind === 'pl', ante: poker.ante, bringIn: poker.bringIn };
}

/** Betting structure and stakes, e.g. "Pot limit · blinds 5/10" or "Fixed limit 10/20 · ante 2, bring-in 5". */
export function stakesLabel(def: TableDef, v?: PokerVariant): string {
  if (def.poker?.choice && !v) return `Fourteen games, the button picks · blinds ${fmt(def.blinds!.sb)}/${fmt(def.blinds!.bb)}`;
  const poker = setupFor(def, v);
  const lim = poker.limit;
  if (poker.variant === 'midnight-baseball') return `Fixed limit ${fmt(lim!.small)} · ante ${fmt(poker.ante ?? 5)}`;
  if (VARIANTS[poker.variant].game === 'stud') return `Fixed limit ${fmt(lim!.small)}/${fmt(lim!.big)} · ante ${fmt(poker.ante ?? 2)}, bring-in ${fmt(poker.bringIn ?? 5)}`;
  const blinds = `blinds ${fmt(def.blinds!.sb)}/${fmt(def.blinds!.bb)}`;
  if (lim) return `Fixed limit ${fmt(lim.small)}/${fmt(lim.big)} · ${blinds}`;
  return `${poker.potLimit ? 'Pot limit' : 'No limit'} · ${blinds}`;
}

export const isCommunity = (v: PokerVariant) => VARIANTS[v].game === 'community';

const holdemHigh = (hole: Card[], board: Card[]) => bestOf([...hole, ...board]).value;
/** 444: every four is wild; best five of all nine cards, any number from your hand. */
const wild444 = (hole: Card[], board: Card[]) => bestWild([...hole, ...board], (c) => c.r === '4');

/** The showdown evaluator for one board (the high half, in split games). */
export function evaluatorFor(v: PokerVariant): (hole: Card[], board: Card[]) => HandValue {
  if (v === 'omaha-low') return omahaLow;
  if (v === '444') return wild444;
  if (VARIANTS[v].omaha) return omahaHigh;
  return holdemHigh;
}

/** How a split-pot variant divides each pot, or undefined for one winner per pot. */
export function waysFor(v: PokerVariant): Way[] | undefined {
  switch (v) {
    case 'omaha-hi-lo':
    case 'big-o':
      return [
        { label: 'High', evaluate: (p, s) => omahaHigh(p.hole, s.board) },
        { label: 'Low', evaluate: (p, s) => omahaLow8(p.hole, s.board) },
      ];
    case 'high-chicago':
      return [
        { label: 'High', evaluate: (p) => bestWild(allCards(p), () => false) },
        { label: 'High spade', evaluate: (p) => highSpadeInHole(p.hole) },
      ];
    case 'double-board':
      return [
        { label: 'Board A', evaluate: (p, s) => holdemHigh(p.hole, s.board) },
        { label: 'Board B', evaluate: (p, s) => holdemHigh(p.hole, s.board2 ?? []) },
      ];
    default:
      return undefined;
  }
}

/**
 * What your cards make right now, for the poker screen (community games): one line, with both
 * halves in split games. Null before there's enough to say.
 */
export function madeCommunity(v: PokerVariant, mine: Card[], board: Card[], board2: Card[] | null): string | null {
  const info = VARIANTS[v];
  if (board.length < 3 || mine.length < 2) return null;
  if (mine.length > info.keep) return null; // Crazy Pineapple before the discard
  if (v === 'double-board') return `A: ${holdemHigh(mine, board).name} · B: ${holdemHigh(mine, board2 ?? []).name}`;
  if (info.split) {
    const lo = omahaLow8(mine, board);
    return `${omahaHigh(mine, board).name}${lo ? ` · ${lo.name}` : ' · no low'}`;
  }
  return evaluatorFor(v)(mine, board).name;
}
