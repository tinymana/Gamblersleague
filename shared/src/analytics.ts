/** Player analytics: per-wager details recorded at settlement, and the profile the client shows. */

export type WagerDetail =
  | { g: 'blackjack'; hands: { outcome: string; total: number; doubled: boolean; blackjack: boolean }[]; split: boolean; dealer: number; luckBonus?: number }
  | { g: 'roulette'; kind: string; numbers: number[]; result: number; hit: boolean }
  | { g: 'casino-war'; outcome: string; tie: number; tieWin: boolean }
  | { g: 'jacks-or-better'; line: string | null; coins: number; coinSize: number; per: number }
  | { g: 'caribbean' | 'three-card' | 'three-card-draw'; outcome: string; hand: string; cat: number; played: boolean; side: number; sideWin: boolean }
  | { g: 'baccarat'; spot: string; winner: string; natural: boolean; p: number; b: number }
  | { g: 'pai-gow'; outcome: string; high: string; highCat: number; low: string; houseWay: boolean }
  | { g: 'slots'; bet: number; multiple: number; lines: number; scatter: number; jackpot: boolean; top: string | null; jackpotWon: number }
  | { g: 'craps' | 'sic-bo' | 'big-six' | 'keno' | 'bingo' | 'red-dog'; spot: string; result: string; hit: boolean; picks?: number; hits?: number }
  | { g: 'holdem'; won: boolean; showdown: boolean; folded: string | null; hand: string | null; cat: number; pot: number; vsBots: number; vsPeople: number; preflopRaise: boolean };

export interface StatLine {
  label: string;
  value: string;
}

export interface GameStats {
  game: string;
  label: string;
  rounds: number;
  wagered: number;
  net: number;
  wins: number;
  losses: number;
  pushes: number;
  biggestWin: number;
  biggestLoss: number;
  avgBet: number;
  /** Net as a percentage of chips wagered. */
  roi: number;
  extra: StatLine[];
}

export interface PlayerProfile {
  id: string;
  name: string;
  color: number;
  team: 'red' | 'blue' | null;
  status: string;
  netWorth: number;
  chips: number;
  loan: number;
  /** 'past': one finished season (`season` is its number, `past` how it ended). */
  scope: 'season' | 'all' | 'past';
  season: number;
  past: { label: string; finalNet: number | null; rank: number | null; players: number; champion: boolean; mvp: boolean; teamWon: boolean; bestStreak: number | null; loansTaken: number | null } | null;
  /** Finished seasons this player played in, newest first. */
  seasons: { season: number; label: string }[];
  seasonsPlayed: number;
  championships: number;
  teamContribution: number;
  overall: { rounds: number; wagered: number; net: number; roi: number; winRate: number; biggestWin: number; biggestLoss: number; favorite: string | null };
  games: GameStats[];
  recent: { game: string; net: number; at: number }[];
}

export const GAME_LABEL: Record<string, string> = {
  blackjack: 'Blackjack', roulette: 'Roulette', caribbean: 'Caribbean Stud', 'three-card': 'Three Card Poker', baccarat: 'Punto Banco', 'pai-gow': 'Pai Gow Poker', holdem: 'No-Limit Hold’em', 'omaha-low': 'Omaha Low', 'follow-the-queen': 'Follow the Queen', baseball: 'Baseball', 'midnight-baseball': 'Midnight Baseball', slots: 'League Slots', craps: 'Craps', 'sic-bo': 'Sic Bo', 'big-six': 'Big Six Money Wheel', keno: 'Keno', bingo: 'Bingo', 'red-dog': 'Red Dog',
  'seven-card-stud': 'Seven-Card Stud', 'omaha-high': 'Pot-Limit Omaha', 'omaha-hi-lo': 'Omaha Hi-Lo', 'big-o': 'Big O', 'high-chicago': 'High Chicago (Black Mariah)', 'crazy-pineapple': 'Crazy Pineapple', 'double-board': 'Double Board Hold’em', '444': '444', 'five-card-draw': 'Five-Card Draw', 'dealers-choice': 'Dealer’s Choice', 'casino-war': 'Casino War', 'three-card-draw': 'Three Card Draw', 'jacks-or-better': 'Jacks or Better',
};
