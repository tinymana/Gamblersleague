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
  | 'omaha-low' | 'follow-the-queen' | 'baseball' | 'midnight-baseball'
  | 'seven-card-stud' | 'omaha-high' | 'omaha-hi-lo' | 'big-o' | 'high-chicago' | 'crazy-pineapple' | 'double-board' | '444' | 'five-card-draw' | 'dealers-choice'
  | 'slots'
  | 'craps' | 'keno' | 'big-six' | 'sic-bo' | 'bingo' | 'red-dog'
  | 'three-card-draw' | 'casino-war' | 'jacks-or-better';

export interface DealerDef {
  /** Portrait id in assets/dealers (the CD's dealer pack; ivory floor, black poker room, gold high limit). */
  portrait?: string;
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

export type PokerVariant = 'holdem' | 'omaha-low' | 'follow-the-queen' | 'baseball' | 'midnight-baseball'
  | 'seven-card-stud' | 'omaha-high' | 'omaha-hi-lo' | 'big-o' | 'high-chicago' | 'crazy-pineapple' | 'double-board' | '444' | 'five-card-draw';
export interface PokerSetup {
  variant: PokerVariant;
  /** Fixed-limit small and big bets (Midnight Baseball uses one increment), and the raise cap. */
  limit?: { small: number; big: number; cap: number };
  /** Pot-limit betting (Pot-Limit Omaha, Big O). Without `limit` or this, it's no-limit. */
  potLimit?: boolean;
  /** Dealer's Choice: the games the button may pick from (each plays its own structure, shared/src/pokerGames.ts). */
  choice?: PokerVariant[];
  ante?: number;
  bringIn?: number;
}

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
  /** Live poker variant and fixed-limit stakes (docs/POKER_VARIANTS_SPEC.md). */
  poker?: PokerSetup;
  /** Slot cabinet colour (League Red / League Blue art). */
  cabinet?: 'red' | 'blue';
  rules: string[];
  payouts: string[];
}

export const LEAGUE = {
  /** Seasons are calendar months in this time zone; the highest net worth at month end wins. */
  season: { name: 'Race to a Million', timeZone: 'America/Los_Angeles' },
  startingBankroll: 1_000,
  /** The finish line: the first player (and the first team, combined) to a million. Sized to the table limits. */
  goal: 1_000_000,
  maxPlayersPerClub: 8,
  /**
   * House loans: take 1,000 chips any time, as often as you like, and busting (zero chips,
   * nothing in play) fronts one automatically, so nobody is ever knocked out. Owed chips count
   * against net worth (rank, rooms, leaderboard, the million finish). Whatever is still owed when
   * the month ends is a default, and it comes off the player's team on the all-time Red vs Blue board.
   */
  loan: { amount: 1_000 },
  /** Luck: a chance of a small bonus on a winning blackjack hand, from gear and training (shared/src/gear.ts). */
  luck: { enabled: true, baseBonusPct: 0, capPct: 15 },
  ranks: [
    { id: 1, name: 'Rookie', min: 0 },
    { id: 2, name: 'Regular', min: 5_000 },
    { id: 3, name: 'High Roller', min: 25_000 },
    { id: 4, name: 'Whale', min: 100_000 },
    { id: 5, name: 'Shark', min: 250_000 },
    { id: 6, name: 'Legend', min: 500_000 },
    { id: 7, name: 'Millionaire', min: 1_000_000 },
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
    /** Dealer's Choice: time the button has to pick the game. */
    pokerChooseMs: 15_000,
    crapsBetMs: 12_000,
    crapsRollMs: 2_200,
    crapsResultMs: 3_000,
    sicBoBetMs: 18_000,
    sicBoShakeMs: 3_000,
    sicBoResultMs: 5_000,
    wheelBetMs: 18_000,
    wheelSpinMs: 7_000,
    wheelResultMs: 5_000,
    kenoBetMs: 25_000,
    kenoBallMs: 350,
    kenoResultMs: 7_000,
    bingoBetMs: 25_000,
    bingoBallMs: 450,
    bingoResultMs: 7_000,
    redDogBetMs: 15_000,
    redDogCardMs: 1_200,
    redDogDecideMs: 10_000,
    redDogResultMs: 5_000,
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


export const TABLES: TableDef[] = [
  {
    id: 'bj-1', game: 'blackjack', art: 'blackjack', felt: 'red', name: 'House Blackjack', area: 'House Card Pit', room: 'floor',
    tile: { x: 6, y: 8 }, playable: true, seats: 5, minBet: 5, maxBet: 500,
    dealer: { name: 'Danny “Deuce” Ortiz', portrait: 'dealer-04', level: 1, personality: 'Friendly, chatty, quick hands.' },
    rules: BJ_RULES, payouts: BJ_PAYOUTS,
  },
  {
    id: 'bj-2', game: 'blackjack', art: 'blackjack', felt: 'gold', name: 'High Limit Blackjack', area: 'High Limit Rail', room: 'high-limit',
    tile: { x: 6, y: 13 }, playable: true, seats: 5, minBet: 100, maxBet: 10_000,
    dealer: { name: 'Marisol “Silk” Reyes', portrait: 'dealer-21', level: 3, personality: 'Calm and precise. Never smiles at a bust.' },
    rules: BJ_RULES, payouts: BJ_PAYOUTS,
  },
  {
    // The top of the climb: six-figure hands for anyone worth 100,000, so a million is a real (rare) possibility.
    id: 'bj-3', game: 'blackjack', art: 'blackjack', felt: 'marble', name: 'The Pit Blackjack', area: 'Rank 100 Pit', room: 'pit-100',
    tile: { x: 13, y: 3 }, playable: true, seats: 5, minBet: 1_000, maxBet: 100_000,
    dealer: { name: 'Victor “Ace” Marchetti', portrait: 'dealer-30', level: 3, personality: 'Old school. Bow tie, slow shuffle, never blinks at six figures.' },
    rules: BJ_RULES, payouts: BJ_PAYOUTS,
  },
  {
    id: 'rl-1', game: 'roulette', art: 'roulette', felt: 'blue', name: 'Neon Roulette', area: 'Wheel Floor', room: 'floor',
    tile: { x: 18, y: 8 }, playable: true, seats: 8, minBet: 1, maxBet: 1_000, maxTotal: 5_000,
    dealer: { name: 'Theo “Spin” Laurent', portrait: 'dealer-06', level: 1, personality: 'Showman. Calls every number like a title fight.' },
    rules: RL_RULES, payouts: RL_PAYOUTS,
  },
  {
    id: 'cs-1', game: 'caribbean', art: 'caribbean-stud', felt: 'red', name: 'Caribbean Stud', area: 'House Card Pit', room: 'floor',
    tile: { x: 7, y: 3 }, playable: true, seats: 5, minBet: 5, maxBet: 500,
    dealer: { name: 'Celeste “Islands” Moreau', portrait: 'dealer-07', level: 2, personality: 'Unhurried. Turns her up-card like she already knows.' },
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
    dealer: { name: 'Benny “Trips” Okafor', portrait: 'dealer-13', level: 1, personality: 'Fast, loud, loves a straight.' },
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
    dealer: { name: 'Henri “Le Sabot” Valcourt', portrait: 'dealer-20', level: 2, personality: 'Formal to a fault. Calls every natural like a coronation.' },
    rules: [
      'Eight-deck shoe. One shared coup for everyone at the table every 20 seconds.',
      'Bet on Player, Banker or Tie. Cards are drawn by the fixed third-card rules — nobody decides anything.',
      'Totals use the last digit: tens and faces count 0, aces 1. A natural 8 or 9 stops the coup.',
      'Player draws on 0–5. Banker follows the standard tableau based on the Player’s third card.',
    ],
    payouts: ['Player 1:1.', 'Banker 1:1 less 5% commission, rounded down to whole chips.', 'Tie 8:1. Player and Banker bets push on a tie.'],
  },
  {
    id: 'rd-1', game: 'red-dog', art: 'red-dog', felt: 'red', name: 'Red Dog', area: 'House Card Pit', room: 'floor',
    tile: { x: 10, y: 2 }, playable: true, seats: 8, minBet: 5, maxBet: 500, maxTotal: 1_000,
    dealer: { name: 'Nadia “Spread” Okonkwo', portrait: 'dealer-03', level: 1, personality: 'Calls the spread before you can count it.' },
    rules: [
      'One shared hand for everyone on the rail. Six-deck shoe; aces are high.',
      'Two cards are dealt face up first. A pair, back-to-back cards or a deuce and an ace are burned and dealt again.',
      'Bet Inside (the third card lands strictly between the two), Outside (strictly below the low card or above the high one), or both. 15 seconds to bet, or press Draw once you’re done.',
      'A third card that matches either of the first two is on the post: every bet loses.',
      'Each side pays by how many of the 13 ranks win it: Inside wins on the spread (ranks between), Outside on the rest.',
    ],
    payouts: ['By ranks that win: 1 → 11:1 · 2 → 5:1 · 3 → 3:1 · 4 → 2:1 · 5 → 3:2 · 6 → 1:1 · 7 → 4:5 · 8 → 1:2 · 9 → 2:5 · 10 → 1:4 (odd chips round down).', 'Example: 5 and 9 (spread 3). Inside wins on 6, 7, 8 and pays 3:1. Outside wins on 2–4 and 10–A and pays 1:2.', 'House edge about 2.5–7% depending on the bet.'],
  },
  {
    id: 'pg-1', game: 'pai-gow', art: 'pai-gow-poker', felt: 'red', name: 'Pai Gow Poker', area: 'House Card Pit', room: 'floor',
    tile: { x: 2, y: 8 }, playable: true, seats: 4, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Lily “House Way” Chen', portrait: 'dealer-14', level: 2, personality: 'Patient. Sets her hand the same way every time.' },
    rules: [
      '53-card deck with one joker. Each player plays their own hand against the house at their own pace.',
      'Set your seven cards into a five-card high hand and a two-card low hand. The high hand must beat the low hand.',
      'Joker: counts as an ace, or completes a straight, flush or straight flush.',
      'The dealer sets the house way (tap House way to use it yourself). 90 seconds to set; time out and the house way is used.',
      'Win both hands to win. Win one: push. Identical hands (copies) go to the dealer.',
    ],
    payouts: ['Win both: 1:1 less 5% commission, rounded down.', 'Win one: push.', 'Lose both: lose.'],
  },
  {
    id: 'big-six-1', game: 'big-six', art: 'money-wheel', felt: 'blue', name: 'Big Six Money Wheel', area: 'Center Stage', room: 'floor',
    tile: { x: 12, y: 11 }, playable: true, seats: 8, minBet: 1, maxBet: 500, maxTotal: 2_000,
    dealer: { name: 'Vinnie “Big Wheel” Russo', portrait: 'dealer-12', level: 1, personality: 'Gives the wheel a heave and counts the clicks out loud.' },
    rules: [
      'A 54-segment money wheel. One shared spin for everyone at the table every 18 seconds.',
      'Bet on the symbol you think the leather flapper stops on: $1, $2, $5, $10, $20 or the GL special.',
      'Segments: 24 × $1, 15 × $2, 7 × $5, 4 × $10, 2 × $20, 2 × GL.',
      'Like every real Big Six wheel, the house edge is steep: from about 7% on GL to 22% on $5 and $20.',
    ],
    payouts: ['$1 pays 1:1 · $2 2:1 · $5 5:1 · $10 10:1 · $20 20:1 · GL 24:1.'],
  },
  {
    id: 'holdem-1', game: 'holdem', art: 'holdem', felt: 'black', name: 'No-Limit Hold’em', area: 'Live Poker Room', room: 'floor',
    tile: { x: 6, y: 17 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Rosa “River” Quintero', portrait: 'dealer-16', level: 2, personality: 'Reads the board out loud and never rushes a shove.' },
    blinds: { sb: 5, bb: 10 }, buyIn: { min: 200, max: 1_000 }, poker: { variant: 'holdem' },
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
  ...(['red', 'blue'] as const).map((cabinet): TableDef => ({
    id: `slots-${cabinet}`, game: 'slots', art: `slots-${cabinet}`, felt: cabinet === 'red' ? 'red' : 'blue', cabinet,
    name: cabinet === 'red' ? 'League Red Slots' : 'League Blue Slots', area: 'Slot Row', room: 'floor',
    tile: { x: cabinet === 'red' ? 17 : 21, y: 21 }, playable: true, seats: 8, minBet: 10, maxBet: 200,
    rules: [
      'Five reels, three rows, ten paylines. Bet 10, 20, 50, 100 or 200 a spin; each line plays a tenth of your bet.',
      'Line wins pay left to right from the first reel. Holo Wild stands in for every symbol except the Jackpot Crown and the GL Chip.',
      'GL Chip is a scatter: three or more anywhere on the screen pay 2×, 10× or 50× your bet.',
      'Five Jackpot Crowns on a line win the running jackpot — all of it on a 100+ bet, or your bet’s share of 100 below that.',
      'Every spin on either cabinet adds 2% of the bet to the club’s jackpot (the house pays for it). After a hit, it starts again from 10,000.',
    ],
    payouts: ['Ruby Seven 50/200/800 · Sapphire Diamond 30/130/400 · Platinum Bell 25/80/240 (×line bet for 3/4/5).', 'Spade Shield 16/50/160 · Chrome Horseshoe 10/32/100 · Cherries 2/6/20/64 (from two).', 'Holo Wild 80/400/1,600 · Jackpot Crown 60/320, five = JACKPOT.', 'Returns about 93% plus the 2% that grows the jackpot.'],
  })),
  {
    id: 'omaha-low-1', game: 'omaha-low', art: 'omaha-low', felt: 'black', name: 'Omaha Low', area: 'Live Poker Room', room: 'floor',
    tile: { x: 10, y: 17 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Samira “Low Ball” Aziz', portrait: 'dealer-17', level: 2, personality: 'Splits a pot to the chip, every time.' },
    blinds: { sb: 5, bb: 10 }, buyIn: { min: 200, max: 1_000 }, poker: { variant: 'omaha-low', limit: { small: 10, big: 20, cap: 4 } },
    rules: [
      'Live Omaha Low for up to six: four cards each, blinds 5/10, then the flop, turn and river.',
      'Fixed limit 10/20: bets and raises are 10 on the early rounds and 20 on the later ones, with at most a bet and three raises a round. Small bets before the flop and on the flop, big bets on the turn and river.',
      'You must use exactly two of your four cards with exactly three from the board.',
      'The lowest hand wins the whole pot: ace to five, aces count low, straights and flushes don’t count. A-2-3-4-5 is the best hand, suited or not. There’s no qualifier: someone always wins, even with a pair.',
      'Unpaired hands beat pairs (king-high beats a pair of aces). Compare from the top card down: 8-5 beats 8-6.',
      'Bots on Team Red and Team Blue fill seats until four are playing. No rake.',
    ],
    payouts: ['Lowest hand wins the pot (ties split).'],
  },
  {
    id: 'ftq-1', game: 'follow-the-queen', art: 'follow-the-queen', felt: 'black', name: 'Follow the Queen', area: 'Live Poker Room', room: 'floor',
    tile: { x: 2, y: 17 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Ren “Follow” Ishida', portrait: 'dealer-18', level: 1, personality: 'Taps the table twice whenever a queen turns up.' },
    buyIn: { min: 200, max: 1_000 }, poker: { variant: 'follow-the-queen', limit: { small: 10, big: 20, cap: 4 }, ante: 2, bringIn: 5 },
    rules: [
      'Seven-card stud, high hand wins, two to six players. Ante 2; the lowest upcard brings it in for 5.',
      'Two down and one up, then three more up and a last card down. Five betting rounds; the best hand showing opens from fourth street on (printed cards, aces high).',
      'Fixed limit 10/20: bets and raises are 10 on the early rounds and 20 on the later ones, with at most a bet and three raises a round.',
      'Queens are wild. When a queen is dealt face up, the next upcard’s rank becomes wild too — every card of that rank, even ones already dealt and face down.',
      'Another queen face up cancels the old follower and the next upcard sets a new one. If the last upcard of the hand is a queen, only queens are wild.',
      'Five of a kind is the top hand. No fees for wild cards.',
    ],
    payouts: ['Best five-card hand wins the pot (ties split).'],
  },
  {
    id: 'baseball-1', game: 'baseball', art: 'baseball', felt: 'black', name: 'Baseball', area: 'Live Poker Room', room: 'floor',
    tile: { x: 2, y: 21 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Tasha “Nine Innings” Moore', portrait: 'dealer-19', level: 1, personality: 'Calls threes and nines like a ballpark announcer.' },
    buyIn: { min: 200, max: 1_000 }, poker: { variant: 'baseball', limit: { small: 10, big: 20, cap: 4 }, ante: 2, bringIn: 5 },
    rules: [
      'Seven-card stud, high hand wins, two to six players. Ante 2; the lowest upcard brings it in for 5.',
      'Fixed limit 10/20: bets and raises are 10 on the early rounds and 20 on the later ones, with at most a bet and three raises a round.',
      'Threes and nines are wild, face up or down. No fees.',
      'A four dealt face up earns you a free card face up, right away — and a four on that card earns another. Fours dealt face down earn nothing.',
      'Five of a kind is the top hand.',
    ],
    payouts: ['Best five-card hand wins the pot (ties split).'],
  },
  {
    id: 'midnight-1', game: 'midnight-baseball', art: 'baseball', felt: 'red', name: 'Midnight Baseball', area: 'Live Poker Room', room: 'floor',
    tile: { x: 6, y: 21 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Hector “Midnight” Alvarado', portrait: 'dealer-15', level: 2, personality: 'Flips every card slow. Loves a late-night comeback.' },
    buyIn: { min: 200, max: 1_000 }, poker: { variant: 'midnight-baseball', limit: { small: 10, big: 10, cap: 4 }, ante: 5 },
    rules: [
      'No Peek Baseball for two to six. Ante 5, then everyone gets seven cards face down — and nobody looks, not even at their own.',
      'The first player flips a card and opens the betting. After each betting round, the next player flips one card at a time until their best showing hand beats the leader’s, then they lead and open a new round.',
      'Run out of cards without taking the lead and you’re out (if you’re all in, you stay in for the pots you’re in).',
      'Threes and nines are wild. Flip a four and you get a free card face down at the end of your row.',
      'Fixed limit: every bet and raise is 10, at most a bet and three raises a round.',
      'Tap your next card to flip it. Five of a kind is the top hand.',
    ],
    payouts: ['The last hand standing, or the best five at the end, wins the pot.'],
  },
  {
    id: 'dc-1', game: 'dealers-choice', art: 'dealers-choice', felt: 'black', name: 'Dealer’s Choice', area: 'Live Poker Room', room: 'floor',
    tile: { x: 10, y: 21 }, playable: true, seats: 6, minBet: 10, maxBet: 1_000,
    dealer: { name: 'Carmela “Your Call” Russo', portrait: 'dealer-27', level: 3, personality: 'Has dealt every game in the book. Asks “what’ll it be?” with a smile.' },
    blinds: { sb: 5, bb: 10 }, buyIn: { min: 200, max: 1_000 },
    poker: {
      variant: 'holdem', limit: { small: 10, big: 20, cap: 4 }, ante: 2, bringIn: 5,
      choice: ['holdem', 'omaha-high', 'omaha-hi-lo', 'omaha-low', 'big-o', 'crazy-pineapple', 'double-board', '444', 'five-card-draw', 'seven-card-stud', 'high-chicago', 'follow-the-queen', 'baseball', 'midnight-baseball'],
    },
    rules: [
      'Dealer’s Choice for up to six: before every hand, the player on the button picks the game. Fourteen to choose from.',
      'Hold’em, Crazy Pineapple, Double Board Hold’em and 444 play no limit; Pot-Limit Omaha and Big O play pot limit; Omaha Hi-Lo, Omaha Low, Five-Card Draw and the stud games play fixed limit 10/20. Blinds 5/10; stud antes 2 with a 5 bring-in.',
      'Omaha Hi-Lo and Big O split every pot high and low (eight or better). High Chicago (Black Mariah) splits it with the highest spade face down. Double Board splits it between the boards.',
      'Crazy Pineapple: three cards, throw one away after the flop betting. 444: four cards, every four wild, use any number of your cards. Five-Card Draw: one draw of up to three cards.',
      'Pick within 15 seconds or the last hand’s game plays again. A bot on the button picks for itself. Each game’s full rules are on its own table or in the game list.',
    ],
    payouts: ['Best hand wins the pot, or each half in the split games (ties split).'],
  },
  {
    id: 'war-1', game: 'casino-war', art: 'casino-war', felt: 'blue', name: 'Casino War', area: 'Back Room', room: 'floor',
    tile: { x: 13, y: 26 }, playable: true, seats: 5, minBet: 5, maxBet: 500, maxSide: 100,
    dealer: { name: 'Amina “Showdown” Diallo', portrait: 'dealer-05', level: 1, personality: 'Flips both cards at once and lives for a tie.' },
    rules: [
      'One card each against the dealer’s, aces high, from a six-deck shoe. Higher card wins even money.',
      'A tie: go to war (raise as much as your bet again) or surrender half your bet. At war, three cards are burned and one more is dealt to each of you.',
      'Win the war and the raise pays 1:1 and your bet pushes. Tie the war and both pay 1:1. Lose and you lose both.',
      'Tie bet (optional, up to 100): pays 10:1 if your first card ties the dealer’s.',
      'Out of time on a tie: you go to war if you have the chips, else you surrender.',
    ],
    payouts: ['Win 1:1 · war win: raise 1:1, bet pushes · war tie: both 1:1 · surrender: half back · tie bet 10:1.', 'House edge about 2.9% going to war.'],
  },
  {
    id: 'tcd-1', game: 'three-card-draw', art: 'three-card-draw', felt: 'red', name: 'Three Card Draw', area: 'Back Room', room: 'floor',
    tile: { x: 17, y: 26 }, playable: true, seats: 5, minBet: 5, maxBet: 500,
    dealer: { name: 'Kenta “Swap” Mori', portrait: 'dealer-02', level: 1, personality: 'Quiet, quick, and always swaps his lowest card.' },
    rules: [
      'The League’s house game: Three Card Poker with a draw. Ante, then three cards each.',
      'Swap one of your cards for a new one if you like (or keep all three), then play (a bet equal to your ante) or fold.',
      'The dealer then swaps one card by the house rule (keeps a pair or better, otherwise throws the lowest card) and needs Queen high or better to qualify.',
      'Dealer doesn’t qualify: your ante and play push. Dealer qualifies: the better hand wins both 1:1; a tie pushes.',
      'Ante bonus on any hand you play: straight 1:1, three of a kind 4:1, straight flush 5:1. Three-card rankings: straight beats flush.',
    ],
    payouts: ['Ante and play 1:1 · ante bonus straight 1, trips 4, straight flush 5.', 'House edge about 1.6% playing King-9 or better, more with looser play.'],
  },
  {
    id: 'jacks-1', game: 'jacks-or-better', art: 'jacks-or-better', felt: 'blue', name: 'Jacks or Better', area: 'Back Room', room: 'floor',
    tile: { x: 21, y: 26 }, playable: true, seats: 8, minBet: 1, maxBet: 500,
    rules: [
      'Video poker, Jacks or Better, the full-pay 9/6 table. Pick a coin size (1, 5, 25 or 100 chips) and one to five coins.',
      'Five cards: tap the ones to hold, then draw once. Pays go by your final hand, per coin played; a pair of jacks or better gives your bet back.',
      'Play five coins for the big royal: 4,000 coins instead of 1,250.',
      'Your own machine: play at your own pace, no dealer and no seat to take.',
    ],
    payouts: ['Per coin: royal 250 (800 at five coins) · straight flush 50 · four of a kind 25 · full house 9 · flush 6 · straight 4 · three of a kind 3 · two pair 2 · jacks or better 1.', 'About 99.5% back with perfect play.'],
  },
  {
    id: 'craps-1', game: 'craps', art: 'craps', felt: 'blue', name: 'Craps', area: 'Dice Pit', room: 'floor',
    tile: { x: 17, y: 16 }, playable: true, seats: 8, minBet: 5, maxBet: 500, maxTotal: 2_000,
    dealer: { name: 'Augie “Stickman” Bell', portrait: 'dealer-22', level: 2, personality: 'Calls every roll in rhyme. Never says “seven” at a hot table.' },
    rules: [
      'One shared game: the dice roll every 12 seconds while anyone is at the table. Everyone bets on the same rolls.',
      'Come-out roll: 7 or 11 wins the Pass Line, 2, 3 or 12 loses it. Any other number becomes the point.',
      'Then the point has to roll again before a 7. Point made: Pass wins. Seven out: Pass loses and the dice pass to the next shooter.',
      'Don’t Pass is the opposite (12 on the come-out pushes). Come and Don’t Come work the same way, starting on any roll after the point is set.',
      'Odds: once your line or come bet has a point, back it with up to 3× odds, paid at true odds with no house edge.',
      'Place bets and hardways stay up until they win or lose, and are off on the come-out roll. Field and the centre bets are one roll.',
      'Line and come bets can’t be taken down once they have a point. “Clear” takes back the bets you put down this roll.',
      'Horn bets go down in multiples of 4 (one unit on each of 2, 3, 11 and 12).',
    ],
    payouts: [
      'Pass, Don’t Pass, Come, Don’t Come, Field (3–11), Big 6/8: 1:1 · Field 2 or 12: 2:1.',
      'Odds: 4/10 2:1 · 5/9 3:2 · 6/8 6:5 (laid the other way on Don’t). Place: 4/10 9:5 · 5/9 7:5 · 6/8 7:6.',
      'Hard 4/10 7:1 · Hard 6/8 9:1 · Any Seven 4:1 · Any Craps 7:1 · 2 or 12 30:1 · 3 or 11 15:1 · C & E 3:1 craps, 7:1 eleven.',
    ],
  },
  {
    id: 'sic-bo-1', game: 'sic-bo', art: 'sic-bo', felt: 'blue', name: 'Sic Bo', area: 'Dice Pit', room: 'floor',
    tile: { x: 21, y: 16 }, playable: true, seats: 8, minBet: 1, maxBet: 500, maxTotal: 2_000,
    dealer: { name: 'Mei “Three Dice” Tan', portrait: 'dealer-10', level: 1, personality: 'Lifts the dome slowly. Enjoys it a little too much.' },
    rules: [
      'Three dice shaken under a dome. One shared shake for everyone at the table every 18 seconds.',
      'Small: total 4–10. Big: total 11–17. Both lose on any triple.',
      'Totals pay by how hard they are to roll. Singles pay for each die that shows your number.',
    ],
    payouts: [
      'Small / Big 1:1.',
      'Total 4 or 17 60:1 · 5 or 16 30:1 · 6 or 15 17:1 · 7 or 14 12:1 · 8 or 13 8:1 · 9–12 6:1.',
      'Single: one die 1:1 · two dice 2:1 · three dice 3:1.',
    ],
  },
  {
    id: 'bingo-1', game: 'bingo', art: 'bingo', felt: 'blue', name: 'Bingo Hall', area: 'Keno Lounge', room: 'floor',
    tile: { x: 21, y: 3 }, playable: true, seats: 8, minBet: 1, maxBet: 100, maxTotal: 400,
    dealer: { name: 'Gloria “Eyes Down” Pike', portrait: 'dealer-01', level: 1, personality: 'Calls every ball with a nickname. Legs eleven.' },
    rules: [
      'A game every 25 seconds: 30 balls out of 75, called one at a time.',
      'Buy up to four cards a game; each card is dealt at random when you buy it. The centre is a free space.',
      'Lines count across, down and both diagonals. Four corners pays a bonus on top.',
    ],
    payouts: ['One line 3× · two lines 18× · three or more 120× (the total paid back for your card).', 'Four corners: +8× on top of any lines.'],
  },
  {
    id: 'keno-1', game: 'keno', art: 'keno', felt: 'blue', name: 'Keno Lounge', area: 'Keno Lounge', room: 'floor',
    tile: { x: 18, y: 3 }, playable: true, seats: 8, minBet: 1, maxBet: 100, maxTotal: 500,
    dealer: { name: 'Dot “Lucky Balls” Harper', portrait: 'dealer-11', level: 1, personality: 'Reads every number like it’s the last one.' },
    rules: [
      'A shared draw every 25 seconds: 20 balls out of 80.',
      'Mark 1 to 10 numbers on a ticket and bet. You can play up to five tickets a draw.',
      'You win by how many of your numbers come up. Pick 10 also pays if none of yours come up.',
    ],
    payouts: [
      'Pick 1: 1 hit 3.4× · Pick 2: 2 hits 14× · Pick 3: 2 = 2×, 3 = 45× · Pick 4: 2 = 1×, 3 = 6×, 4 = 140× · Pick 5: 3 = 3×, 4 = 25×, 5 = 600×.',
      'Pick 6: 3 = 1×, 4 = 7×, 5 = 100×, 6 = 1,600× · Pick 7: 3 = 1×, 4 = 3×, 5 = 20×, 6 = 350×, 7 = 5,000×.',
      'Pick 8: 4 = 2×, 5 = 12×, 6 = 90×, 7 = 1,500×, 8 = 10,000× · Pick 9: 4 = 1×, 5 = 6×, 6 = 45×, 7 = 350×, 8 = 4,500×, 9 = 25,000×.',
      'Pick 10: 0 = 3×, 5 = 2×, 6 = 22×, 7 = 140×, 8 = 1,200×, 9 = 6,000×, 10 = 60,000×. (Multiples are the total paid back for your bet.)',
    ],
  },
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
