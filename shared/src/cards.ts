/** Cards, shoes and shuffling. Keys match the asset manifest, e.g. `Q_hearts`. */

export const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];

export interface Card {
  r: Rank;
  s: Suit;
}

/** A card slot as sent to a browser: either a visible card or a face-down placeholder. */
export type CardView = Card | { hidden: true } | { joker: true };

export const cardKey = (c: Card): string => `${c.r}_${c.s}`;

const RANK_NAMES: Record<Rank, string> = {
  A: 'Ace', '2': 'Two', '3': 'Three', '4': 'Four', '5': 'Five', '6': 'Six', '7': 'Seven',
  '8': 'Eight', '9': 'Nine', '10': 'Ten', J: 'Jack', Q: 'Queen', K: 'King',
};

/** Screen-reader name, e.g. "Queen of hearts". */
export const cardName = (c: CardView): string =>
  'hidden' in c ? 'Face-down card' : 'joker' in c ? 'Joker' : `${RANK_NAMES[c.r]} of ${c.s}`;

export function freshDeck(): Card[] {
  const out: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) out.push({ r, s });
  return out;
}

export function freshShoe(decks: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < decks; i++) out.push(...freshDeck());
  return out;
}

/** Random integer in [0, n). The server passes crypto.randomInt; tests pass a seeded generator. */
export type Rng = (n: number) => number;

/** Fisher–Yates shuffle, in place. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** Small deterministic generator for tests and replays (mulberry32). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const f = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(f * n);
  };
}

/** Parse "Q_hearts" / "10s" style shorthand used in tests: e.g. c('Qh'), c('10s'), c('As'). */
export function c(short: string): Card {
  const suitCh = short.slice(-1);
  const r = short.slice(0, -1) as Rank;
  const s = ({ s: 'spades', h: 'hearts', c: 'clubs', d: 'diamonds' } as const)[suitCh as 's' | 'h' | 'c' | 'd'];
  if (!s || !RANKS.includes(r)) throw new Error(`bad card ${short}`);
  return { r, s };
}
