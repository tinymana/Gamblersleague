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
  /** Side bet limit (Three Card Poker Pair Plus). */
  maxSide?: number;
  /** Live poker: blinds and the buy-in range (chips taken from your wallet to the table). */
  blinds?: { sb: number; bb: number };
  buyIn?: { min: number; max: number };
  rules: string[];
  payouts: string[];
}

export const LEAGUE = {
  /** Seasons are calendar months in this time zone; the highest net worth at month end wins. */
  season: { name: 'Race to a Billion', timeZone: 'America/Los_Angeles' },
  startingBankroll: 1_000,
  goal: 1_000_000_000,
  maxPlayersPerClub: 8,
  /**
   * House loans: take 1,000 chips any time, as often as you like, and busting (zero chips,
   * nothing in play) fronts one automatically, so nobody is ever knocked out. Owed chips count
   * against net worth (rank, rooms, leaderboard, the billion finish). Whatever is still owed when
   * the month ends is a default, and it comes off the player's team on the all-time Red vs Blue board.
   */
  loan: { amount: 1_000 },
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
    studBetMs: 15_000,
    studDecideMs: 25_000,
    studRevealMs: 1_500,
    studResultMs: 6_000,
    baccaratBetMs: 20_000,
    baccaratCardMs: 700,
    baccaratResultMs: 5_000,
    paiGowSetMs: 90_000,
    pokerActMs: 25_000,
    pokerBotMinMs: 600,
    pokerBotMaxMs: 1_500,
    pokerNextHandMs: 2_500,
    pokerShowdownMs: 5_000,
  },
  /** Live poker: bots fill seats until a table has this many players, and only while a person is seated. */
  poker: { fillTo: 4 },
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
  {
    id: 'cs-1', game: 'caribbean', art: 'caribbean-stud', felt: 'red', name: 'Caribbean Stud', area: 'House Card Pit', room: 'floor',
    tile: { x: 7, y: 3 }, playable: true, seats: 5, minBet: 5, maxBet: 500,
    dealer: { name: 'Celeste “Islands” Moreau', level: 2, personality: 'Unhurried. Turns her up-card like she already knows.' },
    rules: [
      'Single 52-card deck, shuffled every hand. Ante, then five cards each; one dealer card face up.',
      'Raise (2× your ante) or fold. Folding loses the ante. Each decision has a 25-second timer; time out and you fold.',
      'Dealer qualifies with Ace-King or better. If not: ante pays 1:1 and your raise comes back.',
      'If the dealer qualifies, the better poker hand wins. Ties push.',
    ],
    payouts: ['Ante pays 1:1.', 'Raise pays by your hand: high card / pair 1:1 · two pair 2:1 · trips 3:1 · straight 4:1 · flush 5:1 · full house 7:1 · quads 20:1 · straight flush 50:1 · royal flush 100:1.'],
  },
  {
    id: 'tcp-1', game: 'three-card', art: 'three-card-poker', felt: 'red', name: 'Three Card Poker', area: 'House Card Pit', room: 'floor',
    tile: { x: 2, y: 3 }, playable: true, seats: 5, minBet: 5, maxBet: 500, maxSide: 100,
    dealer: { name: 'Benny “Trips” Okafor', level: 1, personality: 'Fast, loud, loves a straight.' },
    rules: [
      'Single deck shuffled every hand. Ante (and optional Pair Plus), then three cards each.',
      'Play (bet equal to your ante) or fold. Pair Plus is settled on its own, even if you fold. 25-second decision timer; time out and you fold.',
      'Dealer qualifies with Queen high or better. If not: ante pays 1:1 and Play pushes.',
      'Hand ranks: straight flush, trips, straight, flush, pair, high card. A-2-3 is the lowest straight.',
    ],
    payouts: ['Ante and Play pay 1:1 against a qualifying dealer.', 'Ante bonus: straight 1:1 · trips 4:1 · straight flush 5:1.', 'Pair Plus: pair 1:1 · flush 4:1 · straight 6:1 · trips 30:1 · straight flush 40:1.'],
  },
  {
    id: 'bac-1', game: 'baccarat', art: 'baccarat', felt: 'red', name: 'Punto Banco', area: 'House Card Pit', room: 'floor',
    tile: { x: 10, y: 6 }, playable: true, seats: 8, minBet: 5, maxBet: 1_000, maxTotal: 3_000,
    dealer: { name: 'Henri “Le Sabot” Valcourt', level: 2, personality: 'Formal to a fault. Calls every natural like a coronation.' },
    rules: [
      'Eight-deck shoe. One shared coup for everyone at the table every 20 seconds.',
      'Bet on Player, Banker or Tie. Cards are drawn by the fixed third-card rules — nobody decides anything.',
      'Totals use the last digit: tens and faces count 0, aces 1. A natural 8 or 9 stops the coup.',
      'Player draws on 0–5. Banker follows the standard tableau based on the Player’s third card.',
    ],
    payouts: ['Player 1:1.', 'Banker 1:1 less 5% commission, rounded down to whole chips.', 'Tie 8:1. Player and Banker bets push on a tie.'],
  },
  {
    id: 'pg-1', game: 'pai-gow', art: 'pai-gow-poker', felt: 'red', name: 'Pai Gow Poker', area: 'House Card Pit', room: 'floor',
    tile: { x: 2, y: 8 }, playable: true, seats: 4, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Lily “House Way” Chen', level: 2, personality: 'Patient. Sets her hand the same way every time.' },
    rules: [
      '53-card deck with one joker. Each player plays their own hand against the house at their own pace.',
      'Set your seven cards into a five-card high hand and a two-card low hand. The high hand must beat the low hand.',
      'Joker: counts as an ace, or completes a straight, flush or straight flush.',
      'The dealer sets the house way (tap House way to use it yourself). 90 seconds to set; time out and the house way is used.',
      'Win both hands to win. Win one: push. Identical hands (copies) go to the dealer.',
    ],
    payouts: ['Win both: 1:1 less 5% commission, rounded down.', 'Win one: push.', 'Lose both: lose.'],
  },
  soon('big-six', 'money-wheel', 'blue', 'Big Six Money Wheel', 'Center Stage', { x: 12, y: 11 }, 'Scheduled communal lobby event. Opens with the full opening floor.'),
  {
    id: 'holdem-1', game: 'holdem', art: 'holdem', felt: 'black', name: 'No-Limit Hold’em', area: 'Live Poker Room', room: 'floor',
    tile: { x: 6, y: 17 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    blinds: { sb: 5, bb: 10 }, buyIn: { min: 200, max: 1_000 },
    rules: [
      'Live No-Limit Texas Hold’em for up to six. You play your friends, not the house; there’s no rake.',
      'Blinds 5/10. Sit down with 200–1,000 chips from your wallet. Your stack stays with you between hands; top it back up from your wallet any time between hands.',
      'Two cards each, then the flop, turn and river. Make the best five-card hand from your two cards and the five on the board.',
      'No-limit betting: bet or raise any amount up to your stack. A raise must be at least the size of the last bet or raise. An all-in for less than that doesn’t reopen the betting.',
      'Side pots when someone is all-in. Split pots are divided evenly; an odd chip goes to the first winner left of the button.',
      'Bots (tagged BOT, Team Red or Team Blue) fill seats until four are playing, and give their seat to a person at the end of a hand. They play with house chips, and chips you win from them count.',
      'You have 25 seconds to act. Time out and you check, or fold if there’s a bet.',
    ],
    payouts: ['Win the pot (or your share of a split pot).', 'Fold and you lose what you’ve put in.'],
  },
  soon('craps', 'craps', 'blue', 'Craps', 'Dice Pit', { x: 18, y: 16 }, 'Pass, Don’t Pass, Come, Don’t Come and odds. Arrives with the full opening floor.'),
  soon('keno', 'keno', 'blue', 'Keno Lounge', 'Keno Lounge', { x: 18, y: 3 }, 'Shared timed draws with individual tickets. Arrives with the full opening floor.'),
];

export function rankFor(bankroll: number): { rank: RankDef; next: RankDef | null } {
  const ranks = LEAGUE.ranks;
  let i = 0;
  while (i + 1 < ranks.length && bankroll >= ranks[i + 1].min) i++;
  return { rank: ranks[i], next: ranks[i + 1] ?? null };
}

/** Room access by net worth. A room with no threshold is always open, even while in debt. */
export const meetsRoom = (netWorth: number, room: RoomDef): boolean => room.minBankroll <= 0 || netWorth >= room.minBankroll;

export const roomById = (id: string): RoomDef => LEAGUE.rooms.find((r) => r.id === id) ?? LEAGUE.rooms[0];
export const tableById = (id: string): TableDef | undefined => TABLES.find((t) => t.id === id);
