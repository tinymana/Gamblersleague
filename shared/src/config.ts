/**
 * League configuration. Thresholds, rooms and table stakes are data so they can be tuned
 * without touching game code. Server and client both read this file.
 */

export interface RankDef {
  id: number;
  name: string;
  /** Minimum bankroll (wallet + chips in play) to hold this rank. */
  min: number;
}

export interface RoomDef {
  id: string;
  name: string;
  /** Bankroll needed to sit or bet at tables in this room. Falling below loses access; gear is kept. */
  minBankroll: number;
}

export type GameKind =
  | 'blackjack' | 'roulette'
  | 'holdem' | 'baccarat' | 'three-card' | 'caribbean' | 'pai-gow'
  | 'craps' | 'keno' | 'big-six';

export interface DealerDef {
  name: string;
  level: number;
  personality: string;
}

/** Tabletop finishes: the Championship felts and the High Roller collection. All share anchors. */
export type Felt = 'blue' | 'black' | 'red' | 'gold' | 'marble' | 'marble-charcoal';

/**
 * Personal finish choices. High Roller finishes unlock with the room limits (the room's
 * minBankroll) and lock again if the bankroll falls below it, like room access.
 * Every player still sees a table's own default finish.
 */
export const FINISHES: { id: Felt; name: string; collection: 'Championship' | 'High Roller'; room: string }[] = [
  { id: 'blue', name: 'Championship Blue', collection: 'Championship', room: 'floor' },
  { id: 'black', name: 'Championship Black', collection: 'Championship', room: 'floor' },
  { id: 'red', name: 'Championship Red', collection: 'Championship', room: 'floor' },
  { id: 'gold', name: 'Champagne Gold', collection: 'High Roller', room: 'high-limit' },
  { id: 'marble', name: 'Black Marble · Emerald', collection: 'High Roller', room: 'pit-100' },
  { id: 'marble-charcoal', name: 'Black Marble · Charcoal', collection: 'High Roller', room: 'pit-100' },
];

/** Bankroll needed to choose a finish. */
export const finishUnlock = (id: Felt): number => roomById(FINISHES.find((f) => f.id === id)?.room ?? 'floor').minBankroll;

export interface TableDef {
  id: string;
  /** Tabletop layout slug in the tabletop manifest (e.g. 'blackjack'). */
  art: string;
  /** Default felt for this table; players can override it in the menu. */
  felt: Felt;
  game: GameKind;
  name: string;
  area: string;
  room: string;
  /** Isometric tile the table is centred on. */
  tile: { x: number; y: number };
  playable: boolean;
  seats: number;
  minBet: number;
  maxBet: number;
  /** Roulette only: cap on one player's total stake per spin. */
  maxTotal?: number;
  dealer?: DealerDef;
  rules: string[];
  payouts: string[];
}

export const LEAGUE = {
  season: { id: 1, name: 'Race to a Billion' },
  startingBankroll: 1_000,
  goal: 1_000_000_000,
  maxPlayersPerClub: 8,
  /** Luck is announced but inactive until gear arrives (League Play milestone). */
  luck: { enabled: false, baseBonusPct: 0, capPct: 15 },
  ranks: [
    { id: 1, name: 'Rookie', min: 0 },
    { id: 2, name: 'Regular', min: 10_000 },
    { id: 3, name: 'High Roller', min: 100_000 },
    { id: 4, name: 'Whale', min: 1_000_000 },
    { id: 5, name: 'Shark', min: 10_000_000 },
    { id: 6, name: 'Legend', min: 100_000_000 },
    { id: 7, name: 'Billionaire', min: 1_000_000_000 },
  ] satisfies RankDef[],
  rooms: [
    { id: 'floor', name: 'Main Floor', minBankroll: 0 },
    { id: 'high-limit', name: 'High Limit Rail', minBankroll: 10_000 },
    { id: 'pit-100', name: 'Rank 100 Pit', minBankroll: 100_000 },
  ] satisfies RoomDef[],
  timers: {
    blackjackBetMs: 15_000,
    blackjackTurnMs: 20_000,
    blackjackDealerStepMs: 700,
    blackjackResultMs: 4_000,
    rouletteBetMs: 20_000,
    rouletteSpinMs: 6_500,
    rouletteResultMs: 5_000,
  },
};

const BJ_RULES = [
  'Six-deck shoe, reshuffled when the cut card (about 75% in) comes out.',
  'Dealer stands on all 17s and peeks for blackjack under an ace or ten.',
  'Double down on any first two cards, including after a split.',
  'Split one pair once. Split aces get one card each; ace + ten after a split counts as 21, not blackjack.',
  'No insurance or surrender at this table.',
  'Each decision has a 20-second timer. When it runs out you stand.',
];
const BJ_PAYOUTS = ['Blackjack pays 3 to 2 (odd chips round down).', 'Other wins pay 1 to 1.', 'Ties push and return your bet.'];

const RL_RULES = [
  'Single-zero wheel (0–36). One shared spin for everyone at the table.',
  'Betting closes when the timer hits zero. Bets placed before then ride that spin.',
  'Outside bets lose on zero.',
  'Inside bets: pick the bet type, then tap the numbers it covers.',
];
const RL_PAYOUTS = [
  'Straight 35:1 · Split 17:1 · Street / Trio 11:1 · Corner / First Four 8:1 · Six Line 5:1',
  'Dozen and Column 2:1 · Red/Black, Odd/Even, 1–18/19–36 1:1',
];

const soon = (game: GameKind, art: string, felt: Felt, name: string, area: string, tile: { x: number; y: number }, note: string): TableDef => ({
  id: `${game}-1`, game, art, felt, name, area, room: 'floor', tile, playable: false, seats: 0, minBet: 0, maxBet: 0,
  rules: [note], payouts: [],
});

export const TABLES: TableDef[] = [
  {
    id: 'bj-1', game: 'blackjack', art: 'blackjack', felt: 'red', name: 'House Blackjack', area: 'House Card Pit', room: 'floor',
    tile: { x: 6, y: 8 }, playable: true, seats: 5, minBet: 5, maxBet: 500,
    dealer: { name: 'Danny “Deuce” Ortiz', level: 1, personality: 'Friendly, chatty, quick hands.' },
    rules: BJ_RULES, payouts: BJ_PAYOUTS,
  },
  {
    id: 'bj-2', game: 'blackjack', art: 'blackjack', felt: 'gold', name: 'High Limit Blackjack', area: 'High Limit Rail', room: 'high-limit',
    tile: { x: 6, y: 13 }, playable: true, seats: 5, minBet: 100, maxBet: 10_000,
    dealer: { name: 'Marisol “Silk” Reyes', level: 3, personality: 'Calm and precise. Never smiles at a bust.' },
    rules: BJ_RULES, payouts: BJ_PAYOUTS,
  },
  {
    id: 'rl-1', game: 'roulette', art: 'roulette', felt: 'blue', name: 'Neon Roulette', area: 'Wheel Floor', room: 'floor',
    tile: { x: 18, y: 8 }, playable: true, seats: 8, minBet: 1, maxBet: 1_000, maxTotal: 5_000,
    dealer: { name: 'Theo “Spin” Laurent', level: 1, personality: 'Showman. Calls every number like a title fight.' },
    rules: RL_RULES, payouts: RL_PAYOUTS,
  },
  soon('big-six', 'money-wheel', 'blue', 'Big Six Money Wheel', 'Center Stage', { x: 12, y: 11 }, 'Scheduled communal lobby event. Opens with the full opening floor.'),
  soon('holdem', 'holdem', 'black', 'No-Limit Hold’em', 'Live Poker Room', { x: 6, y: 17 }, 'Live player-vs-player poker. Arrives in League Play.'),
  soon('baccarat', 'baccarat', 'red', 'Punto Banco', 'House Card Pit', { x: 9, y: 4 }, 'House card game. Arrives with the full opening floor.'),
  soon('craps', 'craps', 'blue', 'Craps', 'Dice Pit', { x: 18, y: 16 }, 'Pass, Don’t Pass, Come, Don’t Come and odds. Arrives with the full opening floor.'),
  soon('keno', 'keno', 'blue', 'Keno Lounge', 'Keno Lounge', { x: 18, y: 3 }, 'Shared timed draws with individual tickets. Arrives with the full opening floor.'),
  soon('three-card', 'three-card-poker', 'red', 'Three Card Poker', 'House Card Pit', { x: 3, y: 5 }, 'House card game. Arrives with the full opening floor.'),
];

export function rankFor(bankroll: number): { rank: RankDef; next: RankDef | null } {
  const ranks = LEAGUE.ranks;
  let i = 0;
  while (i + 1 < ranks.length && bankroll >= ranks[i + 1].min) i++;
  return { rank: ranks[i], next: ranks[i + 1] ?? null };
}

export const roomById = (id: string): RoomDef => LEAGUE.rooms.find((r) => r.id === id) ?? LEAGUE.rooms[0];
export const tableById = (id: string): TableDef | undefined => TABLES.find((t) => t.id === id);
