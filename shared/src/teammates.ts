/**
 * League teammates: Red vs Blue is 8 a side. Real players fill their team's spots first; the rest are
 * drafted from the team's 16 teammates. Each teammate has a rating for every family of games, a Luck
 * rating, and the games they like playing. Assigned to a table, a teammate plays a session there every
 * few minutes from their own season bankroll, and the result counts for the team.
 *
 * How stats change results (the creative director's call, Dec 7 2026): a teammate faces the table's
 * house odds, shifted a little by their rating for that game family. Rated 5 is exactly house odds; a
 * specialist does slightly better than the house at their games; a poor fit loses faster. Playing a game
 * they don't like makes them sloppier and they play fewer rounds. Luck adds a little edge and more swing.
 * Real players are never affected: they always get standard odds.
 *
 * Names are final (the creative director, Dec 7 2026: "make them up").
 */
import type { GameKind } from './config.js';
import type { AvatarId } from './avatars.js';
import { MATE_VOICE } from './voiceLines.js';

export type Family = 'poker' | 'blackjack' | 'cards' | 'dice' | 'wheel' | 'machines';
export const FAMILIES: Family[] = ['poker', 'blackjack', 'cards', 'dice', 'wheel', 'machines'];
export const FAMILY_LABEL: Record<Family, string> = { poker: 'Live poker', blackjack: 'Blackjack', cards: 'Table cards', dice: 'Dice', wheel: 'Wheels', machines: 'Slots & keno' };

export const FAMILY_OF: Partial<Record<GameKind, Family>> = {
  holdem: 'poker', 'omaha-low': 'poker', 'follow-the-queen': 'poker', baseball: 'poker', 'midnight-baseball': 'poker',
  'seven-card-stud': 'poker', 'omaha-high': 'poker', 'omaha-hi-lo': 'poker', 'big-o': 'poker', 'high-chicago': 'poker', 'crazy-pineapple': 'poker', 'double-board': 'poker', '444': 'poker', 'five-card-draw': 'poker', 'dealers-choice': 'poker',
  blackjack: 'blackjack',
  baccarat: 'cards', 'three-card': 'cards', caribbean: 'cards', 'pai-gow': 'cards', 'red-dog': 'cards', 'casino-war': 'cards', 'three-card-draw': 'cards',
  craps: 'dice', 'sic-bo': 'dice',
  roulette: 'wheel', 'big-six': 'wheel',
  slots: 'machines', keno: 'machines', bingo: 'machines', 'jacks-or-better': 'machines',
};

/**
 * Per game: house return for typical play (1 = even), swing per round in bets, and rounds per session.
 * Poker is against the table, not the house, so its base is even.
 */
export const GAME_PROFILE: Partial<Record<GameKind, { rtp: number; swing: number; rounds: number }>> = {
  holdem: { rtp: 1, swing: 3, rounds: 24 }, 'omaha-low': { rtp: 1, swing: 2.5, rounds: 24 }, 'follow-the-queen': { rtp: 1, swing: 3, rounds: 20 },
  baseball: { rtp: 1, swing: 3, rounds: 20 }, 'midnight-baseball': { rtp: 1, swing: 3.2, rounds: 18 },
  'seven-card-stud': { rtp: 1, swing: 2.6, rounds: 20 }, 'omaha-high': { rtp: 1, swing: 3.4, rounds: 22 }, 'omaha-hi-lo': { rtp: 1, swing: 2.4, rounds: 22 },
  'big-o': { rtp: 1, swing: 3, rounds: 20 }, 'high-chicago': { rtp: 1, swing: 2.4, rounds: 20 }, 'crazy-pineapple': { rtp: 1, swing: 3.2, rounds: 22 }, 'double-board': { rtp: 1, swing: 2.8, rounds: 24 }, '444': { rtp: 1, swing: 3.4, rounds: 22 }, 'five-card-draw': { rtp: 1, swing: 2.2, rounds: 24 }, 'dealers-choice': { rtp: 1, swing: 3, rounds: 22 },
  blackjack: { rtp: 0.995, swing: 1.15, rounds: 40 },
  baccarat: { rtp: 0.988, swing: 0.95, rounds: 40 }, 'three-card': { rtp: 0.966, swing: 1.6, rounds: 35 }, caribbean: { rtp: 0.947, swing: 1.9, rounds: 30 }, 'pai-gow': { rtp: 0.975, swing: 0.75, rounds: 25 }, 'red-dog': { rtp: 0.972, swing: 1.5, rounds: 30 },
  'casino-war': { rtp: 0.971, swing: 1.1, rounds: 40 }, 'three-card-draw': { rtp: 0.975, swing: 1.6, rounds: 35 }, 'jacks-or-better': { rtp: 0.985, swing: 3, rounds: 60 },
  craps: { rtp: 0.986, swing: 1, rounds: 30 }, 'sic-bo': { rtp: 0.972, swing: 1, rounds: 25 },
  roulette: { rtp: 0.973, swing: 1.4, rounds: 25 }, 'big-six': { rtp: 0.87, swing: 2.2, rounds: 25 },
  slots: { rtp: 0.953, swing: 4, rounds: 60 }, keno: { rtp: 0.89, swing: 3.5, rounds: 20 }, bingo: { rtp: 0.878, swing: 3, rounds: 12 },
};

/** Edge per rating point away from 5, by family: skill games move more than luck games. */
const EDGE_PER_POINT: Record<Family, number> = { poker: 0.012, blackjack: 0.006, cards: 0.005, dice: 0.006, wheel: 0.006, machines: 0.006 };
/** Playing a game they don't like: sloppier play and fewer rounds. */
export const DISLIKE_EDGE = -0.02;
export const DISLIKE_ROUNDS = 0.7;
/** Share of their bankroll a teammate puts on each round (within the table's limits). */
export const BET_SHARE = 0.02;
/** Minutes between sessions, and the most sessions caught up after the server has been asleep. */
export const SESSION_MINUTES = 15;
export const MAX_CATCH_UP = 48;
export const SEASON_BANKROLL = 1_000;
export const TEAM_SIZE = 8;

export interface Teammate {
  id: string;
  team: 'red' | 'blue';
  name: string;
  /** Short line shown on their card. */
  style: string;
  ratings: Record<Family, number>;
  luck: number;
  likes: Family[];
}

type Archetype = Omit<Teammate, 'id' | 'team' | 'name'>;
const R = (poker: number, blackjack: number, cards: number, dice: number, wheel: number, machines: number) => ({ poker, blackjack, cards, dice, wheel, machines });

/** Sixteen archetypes, mirrored on both teams so neither side starts stronger. */
const ARCHETYPES: Archetype[] = [
  { style: 'Card shark. Lives at the poker tables.', ratings: R(9, 6, 5, 3, 2, 3), luck: 5, likes: ['poker', 'cards'] },
  { style: 'Counts every shoe. Blackjack first, always.', ratings: R(5, 9, 7, 3, 3, 2), luck: 4, likes: ['blackjack', 'cards'] },
  { style: 'Hot hands on the dice.', ratings: R(3, 4, 4, 9, 6, 4), luck: 7, likes: ['dice'] },
  { style: 'Wheel watcher. Swears they can read a dealer’s spin.', ratings: R(2, 3, 3, 6, 9, 5), luck: 8, likes: ['wheel', 'machines'] },
  { style: 'Slot whisperer. Knows when a cabinet is due (it isn’t).', ratings: R(2, 3, 3, 4, 6, 9), luck: 9, likes: ['machines'] },
  { style: 'Pit regular. Baccarat, Pai Gow, the lot.', ratings: R(6, 7, 9, 3, 3, 3), luck: 4, likes: ['cards', 'blackjack'] },
  { style: 'Grinder. Poker or blackjack, nothing flashy.', ratings: R(8, 8, 6, 4, 3, 2), luck: 5, likes: ['poker', 'blackjack'] },
  { style: 'Craps by night, cards by day.', ratings: R(4, 6, 6, 8, 5, 4), luck: 6, likes: ['dice', 'cards'] },
  { style: 'Plays anything, never tilts.', ratings: R(6, 6, 6, 6, 6, 6), luck: 6, likes: ['poker', 'blackjack', 'cards', 'dice', 'wheel', 'machines'] },
  { style: 'Poker or nothing. Bored anywhere else.', ratings: R(10, 3, 3, 3, 3, 3), luck: 3, likes: ['poker'] },
  { style: 'The team’s lucky charm.', ratings: R(3, 4, 4, 6, 7, 7), luck: 10, likes: ['wheel', 'machines', 'dice'] },
  { style: 'Basic strategy, perfect every time.', ratings: R(4, 10, 5, 3, 3, 3), luck: 4, likes: ['blackjack'] },
  { style: 'Loves a crowd: dice and the wheel.', ratings: R(4, 5, 5, 7, 7, 6), luck: 7, likes: ['dice', 'wheel'] },
  { style: 'Table-games pro with a poker habit.', ratings: R(7, 6, 8, 4, 4, 3), luck: 5, likes: ['cards', 'poker'] },
  { style: 'Machines and dice, all night long.', ratings: R(3, 4, 4, 6, 6, 8), luck: 8, likes: ['machines', 'dice'] },
  { style: 'Reads people at poker and at craps.', ratings: R(7, 6, 6, 7, 4, 4), luck: 6, likes: ['poker', 'dice'] },
];

/** One name per portrait in assets/teammates. */
const NAMES = {
  red: ['Imani Okoro', 'Kenji Watanabe', 'Fiona Doyle', 'Rami Haddad', 'Marcus Bell', 'Priya Nair', 'Alex Reyes', 'Sofia Morales', 'Desmond Achebe', 'Mei Lin', 'Nico Romano', 'Layla Hassan', 'Tavita Faleolo', 'Selam Tesfaye', 'Helen Marsh', 'Daniel Park'],
  blue: ['Nyandeng Deng', 'Ernesto Vargas', 'Yuna Sato', 'Luca Ferraro', 'Malcolm Price', 'Yasmin Darwish', 'Akiko Mori', 'Arjun Mehta', 'Camila Rocha', 'Farid Karimi', 'Ingrid Sorensen', 'Siti Rahman', 'Ruth Okafor', 'Kai Nakoa', 'Theo Brooks', 'Elena Cruz'],
};

/** Archetype order per team, so the same archetype isn't on the same portrait number on both sides. */
const ORDER = { red: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], blue: [3, 9, 5, 0, 13, 2, 11, 7, 4, 15, 10, 1, 6, 12, 8, 14] };

export const TEAMMATES: Teammate[] = (['red', 'blue'] as const).flatMap((team) =>
  NAMES[team].map((name, i) => ({ id: `${team}-${String(i + 1).padStart(2, '0')}`, team, name, ...ARCHETYPES[ORDER[team][i]] })));

export const teammateById = (id: string): Teammate | undefined => TEAMMATES.find((t) => t.id === id);

/** A teammate's body on the floor and at the poker table: a woman or man model to match their portrait. */
export function mateAvatar(npcId: string): AvatarId {
  const woman = MATE_VOICE[npcId]?.includes('woman');
  const pool: AvatarId[] = woman ? ['woman-1', 'woman-2'] : ['man-1', 'man-2', 'man-3', 'man-4'];
  return pool[Number(npcId.slice(-2)) % pool.length];
}

/** How a teammate fares at a game: their edge over the house return, and how many rounds they play. */
export function fit(t: Teammate, game: GameKind): { family: Family; edge: number; rounds: number; liked: boolean } | null {
  const family = FAMILY_OF[game];
  const prof = GAME_PROFILE[game];
  if (!family || !prof) return null;
  const liked = t.likes.includes(family);
  const edge = (t.ratings[family] - 5) * EDGE_PER_POINT[family] + (t.luck - 5) * 0.001 + (liked ? 0 : DISLIKE_EDGE);
  return { family, edge, rounds: Math.round(prof.rounds * (liked ? 1 : DISLIKE_ROUNDS)), liked };
}

/** Expected return per chip bet at a game (house return plus their edge), for the assignment screen. */
export function expectedReturn(t: Teammate, game: GameKind): number | null {
  const f = fit(t, game);
  const prof = GAME_PROFILE[game];
  return f && prof ? prof.rtp + f.edge : null;
}

/** A standard normal draw from two uniforms (Box–Muller). */
function normal(rand: () => number): number {
  const u = Math.max(rand(), 1e-12), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface SessionResult {
  rounds: number;
  bet: number;
  /** Chips won (negative for a loss), never more than the bankroll can lose. */
  net: number;
}

/**
 * One session at a table: `rounds` bets of a share of the bankroll (inside the table limits), the
 * total drawn around the expected result with the game's swing. Luck widens the swing a little.
 */
export function playSession(t: Teammate, game: GameKind, bankroll: number, limits: { minBet: number; maxBet: number }, rand: () => number): SessionResult | null {
  const f = fit(t, game);
  const prof = GAME_PROFILE[game];
  if (!f || !prof) return null;
  const bet = Math.min(limits.maxBet, Math.max(limits.minBet, Math.floor(bankroll * BET_SHARE)));
  if (bankroll < bet || bet <= 0) return { rounds: 0, bet: 0, net: 0 };
  const mean = f.rounds * bet * (prof.rtp + f.edge - 1);
  const sd = Math.sqrt(f.rounds) * bet * prof.swing * (1 + (t.luck - 5) * 0.04);
  const net = Math.max(-bankroll, Math.round(mean + sd * normal(rand)));
  return { rounds: f.rounds, bet, net };
}
