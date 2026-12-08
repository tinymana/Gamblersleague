import type { Mood } from './mood.js';
import type { AvatarId } from './avatars.js';
/** WebSocket message shapes shared by server and client. All chip amounts are integers. */
import type { BjAction, BjOutcome } from './blackjack.js';
import type { Card, CardView } from './cards.js';
import type { GearView } from './gear.js';
import type { PokerVariant } from './config.js';
import type { RouletteBetKind } from './roulette.js';
import type { BacSpot } from './baccarat.js';
import type { StudGame } from './stud.js';
import type { PlayerProfile } from './analytics.js';

export type Team = 'red' | 'blue';

export interface TeamBoard {
  /** Net table results per team, this club, all-time. */
  club: Record<Team, number>;
  /** This club, current season. */
  season: Record<Team, number>;
  /** Every club in the league, all-time (totals only). */
  league: Record<Team, number>;
  /** Loans left unpaid at season end, written off against each team (this club, all-time). */
  debts: Record<Team, number>;
  members: { id: string; name: string; team: Team; net: number }[];
  /** This month: the race to the goal (combined net worth) and what each team has earned. */
  month?: { worth: Record<Team, number>; earned: Record<Team, number>; players: Record<Team, number>; mates: Record<Team, number>; winner: Team | null; goal: number };
  /** Both teams' drafted teammates this month. */
  roster?: TeammateView[];
  /** Teammates running low, asking their team for a loan (open for a while, first answer wins). */
  asks?: { id: string; npcId: string; team: Team; bankroll: number; tableId: string | null; at: number }[];
}

/** A drafted league teammate (their profile and stats come from shared/src/teammates.ts). */
export interface TeammateView {
  id: string;
  team: Team;
  /** 'released' when a real player took over their spot; their results still count. */
  status: 'active' | 'released';
  tableId: string | null;
  bankroll: number;
  loan: number;
  /** Owed back to players who lent them chips. */
  owed: number;
  sessions: number;
  /** Season result so far (net worth minus their 1,000 start). */
  net: number;
  /** Expected return per chip at their current table (1 = break even). */
  fit: number | null;
  draftedBy: string | null;
  last: { tableId: string; sessions: number; net: number; at: number } | null;
  nextAt: number | null;
}

export type PlayerStatus = 'active' | 'spectator';

export interface PlayerSelf {
  id: string;
  name: string;
  color: number;
  wallet: number;
  /** Chips committed to unresolved wagers. */
  inPlay: number;
  /** Net worth: wallet + in play − loan. Ranks, rooms and the finish use this. */
  bankroll: number;
  /** Season loan still owed. */
  loan: number;
  /** Loans still available this season. */
  /** Loans taken this season (any number is allowed). */
  loansTaken: number;
  status: PlayerStatus;
  x: number;
  y: number;
  seatedAt: string | null;
  team: Team | null;
  avatar: AvatarId;
  /** League Play: your Luck (percentage points) and unspent skill points. */
  luck: number;
  skillPoints: number;
}

export interface FloorPlayer {
  id: string;
  name: string;
  color: number;
  x: number;
  y: number;
  online: boolean;
  status: PlayerStatus;
  seatedAt: string | null;
  team: Team | null;
  /** Walk style from how they're doing: sad, walk, happy, strut. */
  mood: Mood;
  /** Which person they walk the floor as. */
  avatar: AvatarId;
}

export interface ClubInfo {
  code: string;
  name: string;
  season: number;
  seasonName: string;
  /** "December 2026". */
  seasonLabel: string;
  /** When this season (calendar month) ends, epoch ms. */
  endsAt: number;
  goal: number;
  /** First player to the goal (a million) this season — a feat; the season still runs to month end. */
  winner: { id: string; name: string; at: number } | null;
  /** Past champions, newest first. */
  champions: { season: number; label: string; name: string; net: number; id: string | null; team: Team | null; teamWinner: Team | null; mvp: { name: string; net: number; id: string | null } | null }[];
}

export interface TableSummary {
  id: string;
  players: number;
  phase: string;
  active: boolean;
}

export interface LeaderRow {
  id: string;
  name: string;
  /** Net worth. */
  bankroll: number;
  loan: number;
  defaulted: boolean;
  status: PlayerStatus;
  online: boolean;
  team: Team | null;
}

export interface BjHandView {
  cards: CardView[];
  total: number;
  soft: boolean;
  bet: number;
  doubled: boolean;
  outcome: BjOutcome | null;
  payout: number | null;
}

export interface BjSeatView {
  seat: number;
  playerId: string | null;
  name: string | null;
  color: number | null;
  /** Bet committed for the next deal (betting phase). */
  bet: number;
  ready: boolean;
  hands: BjHandView[];
}

export interface BjTableView {
  tableId: string;
  phase: 'betting' | 'player' | 'dealer' | 'done';
  msLeft: number | null;
  round: number;
  seats: BjSeatView[];
  dealer: { cards: CardView[]; total: number | null };
  turn: { playerId: string; hand: number } | null;
  /** Actions open to the recipient right now. */
  legal: BjAction[];
  message: string;
}

export interface RlBetView {
  id: string;
  kind: RouletteBetKind;
  numbers: number[];
  amount: number;
  label: string;
  payout: number | null;
}

export interface RlTableView {
  tableId: string;
  phase: 'idle' | 'betting' | 'spinning' | 'result';
  msLeft: number | null;
  spin: number;
  result: number | null;
  history: number[];
  myBets: RlBetView[];
  myTotal: number;
  myReturn: number | null;
  /** Spin button: press when you're done betting; the ball goes once everyone with a bet has. */
  roll: { can: boolean; ready: boolean; waiting: number };
  players: { id: string; name: string; color: number; total: number }[];
}

// ---- house card games (Caribbean Stud, Three Card Poker, Punto Banco, Pai Gow) -------------

export interface StudSeatView {
  seat: number;
  playerId: string | null;
  name: string | null;
  color: number | null;
  ante: number;
  side: number;
  /** Raise / Play committed. */
  play: number;
  ready: boolean;
  /** Decided this hand (played or folded). */
  decided: boolean;
  folded: boolean;
  /** Face-down placeholders for other players until the reveal. */
  cards: CardView[];
  handName: string | null;
  outcome: 'fold' | 'no-qualify' | 'win' | 'push' | 'lose' | null;
  net: number | null;
  lines: string[];
}

export interface StudView {
  kind: 'stud';
  game: StudGame;
  tableId: string;
  phase: 'betting' | 'decide' | 'reveal' | 'done';
  msLeft: number | null;
  round: number;
  seats: StudSeatView[];
  dealer: { cards: CardView[]; handName: string | null; qualifies: boolean | null };
  /** Recipient: can play/fold now, and what playing costs. */
  canDecide: boolean;
  playCost: number;
  /** Three Card Draw: you can still swap a card; which one you swapped (-1: kept all three); the dealer's swapped card. */
  canSwap: boolean;
  swapped: number | null;
  dealerSwapped: number;
  message: string;
}

export interface WarSeatView {
  seat: number;
  playerId: string | null;
  name: string | null;
  color: number | null;
  bet: number;
  tie: number;
  /** Raised to go to war. */
  war: number;
  ready: boolean;
  card: CardView | null;
  warCard: CardView | null;
  tied: boolean;
  surrendered: boolean;
  outcome: string | null;
  net: number | null;
  lines: string[];
}

export interface WarView {
  kind: 'war';
  tableId: string;
  phase: 'betting' | 'decide' | 'war' | 'done';
  msLeft: number | null;
  round: number;
  seats: WarSeatView[];
  dealer: CardView | null;
  dealerWar: CardView | null;
  /** You tied: war or surrender. */
  canChoose: boolean;
  warCost: number;
  message: string;
}

export interface VideoPokerView {
  kind: 'videopoker';
  tableId: string;
  coins: number;
  coinSizes: number[];
  pays: { key: string; label: string; pays: number }[];
  /** Your hand waiting for the draw. */
  hand: { cards: Card[]; coins: number; coinSize: number } | null;
  /** Your last finished hand. */
  last: { cards: Card[]; held: number[]; line: string | null; payout: number; bet: number } | null;
}

export interface BacView {
  kind: 'baccarat';
  tableId: string;
  phase: 'idle' | 'betting' | 'dealing' | 'result';
  msLeft: number | null;
  coup: number;
  player: CardView[];
  banker: CardView[];
  playerTotal: number | null;
  bankerTotal: number | null;
  winner: BacSpot | null;
  /** Bead road: recent winners, newest first. */
  road: BacSpot[];
  /** Deal button: press when you're done betting; the coup goes once everyone with a bet has. */
  roll: { can: boolean; ready: boolean; waiting: number };
  myBets: { spot: BacSpot; amount: number; payout: number | null }[];
  myTotal: number;
  totals: Record<BacSpot, number>;
  players: { id: string; name: string; color: number; total: number }[];
}

export interface PgHandView {
  phase: 'set' | 'done';
  ante: number;
  cards: CardView[];
  /** Indices of the two low cards (the player's current or final setting). */
  low: number[] | null;
  houseWay: number[];
  dealer: CardView[];
  dealerLow: number[] | null;
  highName: string | null;
  lowName: string | null;
  dealerHighName: string | null;
  dealerLowName: string | null;
  outcome: 'win' | 'push' | 'lose' | null;
  highResult: number | null;
  lowResult: number | null;
  net: number | null;
}

export interface PgView {
  kind: 'pai-gow';
  tableId: string;
  msLeft: number | null;
  seats: { seat: number; playerId: string | null; name: string | null; color: number | null; ante: number; status: string }[];
  mine: PgHandView | null;
}

export interface HoldemSeatView {
  seat: number;
  playerId: string | null;
  name: string | null;
  bot: boolean;
  team: Team | null;
  avatar: AvatarId | null;
  /** A drafted league teammate in a bot seat: their portrait id (assets/teammates). */
  mate?: string | null;
  /** Chips behind. */
  stack: number;
  /** Chips in front of them this street. */
  bet: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Hole / down cards (hidden unless they're yours or shown down). */
  cards: CardView[];
  /** Face-up cards (stud upcards, Midnight Baseball flips). */
  up: Card[];
  /** Midnight Baseball: cards still face down in their row (nobody has seen them). */
  hiddenCount: number;
  lastAction: string | null;
  handName: string | null;
  /** Chips won this hand (after showdown or when everyone folds). */
  won: number;
  button: boolean;
  sittingOut: boolean;
}

export interface HoldemView {
  kind: 'holdem';
  tableId: string;
  variant: PokerVariant;
  /** Betting structure and stakes for the header, e.g. "Fixed limit 10/20 · ante 2". */
  structure: string;
  /** Which cards are wild right now (stud variants), or null. */
  wildNote: string | null;
  /** Ranks that are wild right now, for showing your best hand. */
  wildRanks: string[];
  /** Midnight Baseball: who leads, and the hand to beat. */
  leaderSeat: number | null;
  toBeat: string | null;
  /** Midnight Baseball: whose turn it is to flip (or null when betting). */
  flipSeat: number | null;
  phase: 'waiting' | 'choosing' | 'playing' | 'showdown';
  /** Dealer's Choice: the games on offer, who's picking (seat), and whether it's you. */
  choice: { options: { id: PokerVariant; label: string }[]; chooserSeat: number | null; yours: boolean } | null;
  street: string | null;
  hand: number;
  blinds: { sb: number; bb: number };
  buyIn: { min: number; max: number };
  board: Card[];
  /** Double Board Hold'em: the second board (null at one-board tables). */
  board2: Card[] | null;
  pot: number;
  /** Seat whose turn it is. */
  toAct: number | null;
  msLeft: number | null;
  seats: HoldemSeatView[];
  /** Your options when it's your turn. */
  you: { seat: number; stack: number; canCheck: boolean; call: number; canRaise: boolean; minRaiseTo: number; maxRaiseTo: number; currentBet: number; committed: number; fixedLimit: boolean; potLimit: boolean; canFlip: boolean; flipSeq: number; canDiscard: boolean; canDraw: boolean; maxDraw: number } | null;
  message: string;
  log: string[];
}

export interface SlotSpinView {
  spin: number;
  bet: number;
  stops: number[];
  /** grid[reel][row], symbol ids. */
  grid: string[][];
  lines: { line: number; symbol: string; count: number; pays: number }[];
  scatter: { count: number; pays: number };
  payout: number;
  jackpotWon: number;
}

export interface SlotView {
  kind: 'slots';
  tableId: string;
  cabinet: 'red' | 'blue';
  bets: number[];
  jackpot: Jackpot;
  /** Your last spin on this cabinet. */
  last: SlotSpinView | null;
  /** Recent big wins on this cabinet (everyone's). */
  recent: { name: string; payout: number; jackpot: boolean; at: number }[];
}

export interface Jackpot {
  amount: number;
  hits: number;
  lastWinner: string | null;
  lastAmount: number | null;
}

/** One bet on a rail game (sic bo, Big Six, craps, keno). */
export interface RailBetView {
  id: string;
  spot: string;
  label: string;
  amount: number;
  /** Craps: odds behind a line or come bet. */
  odds: number;
  /** Craps: the come point this bet moved to. */
  point: number | null;
  /** Chips returned once settled (null while it's still riding). */
  payout: number | null;
  /** Placed in this betting window (can still be cleared). */
  fresh: boolean;
  /** Keno: the ticket's numbers, and how many were drawn. */
  numbers?: number[];
  hits?: number;
}

interface RailBase {
  tableId: string;
  phase: 'idle' | 'betting' | 'live' | 'result';
  msLeft: number | null;
  round: number;
  /** Craps and sic bo: the Roll button (you can press it; you pressed it; players with bets still to press). */
  roll: { can: boolean; ready: boolean; waiting: number } | null;
  myBets: RailBetView[];
  /** Chips you've put down in this betting window. */
  myTotal: number;
  totals: Record<string, number>;
  players: { id: string; name: string; color: number; total: number }[];
}

export interface SicBoView extends RailBase { kind: 'sic-bo'; dice: number[] | null; history: number[][] }
export interface WheelView extends RailBase { kind: 'big-six'; landed: string | null; segment: number | null; history: string[] }
export interface CrapsView extends RailBase {
  kind: 'craps';
  /** The table point (null on the come-out). */
  point: number | null;
  dice: number[] | null;
  /** Recent roll totals, newest first. */
  history: number[];
  shooter: string | null;
  /** The stickman's call for the last roll. */
  call: string;
}
export interface KenoView extends RailBase { kind: 'keno'; drawn: number[]; last: number[] }
export interface BingoView extends RailBase { kind: 'bingo'; drawn: number[]; last: number[] }
export interface RedDogView extends RailBase {
  kind: 'red-dog';
  /** The two opening cards (up while bets go down), then the third. */
  cards: CardView[];
  /** Ranks strictly between the two opening cards (1–10). */
  spread: number | null;
  /** What each side wins on (ranks out of 13) and pays, for this hand. */
  sides: Record<'inside' | 'outside', { ranks: number; pays: string }> | null;
  /** Which way the third card went, once it's out. */
  outcome: 'inside' | 'outside' | 'post' | null;
  history: { spread: number; won: 'inside' | 'outside' | 'post' }[];
}
export type RailView = SicBoView | WheelView | CrapsView | KenoView | BingoView | RedDogView;

/** One finished season in a club's history. */
export interface SeasonHistory {
  season: number;
  label: string;
  endedAt: number;
  teamWinner: Team | null;
  teamBillion: boolean;
  earned: { red: number | null; blue: number | null };
  champion: { id: string | null; name: string; net: number } | null;
  mvp: { id: string | null; name: string; net: number } | null;
  /** Final standings by net worth. */
  standings: { id: string; name: string; net: number; team: Team | null; defaulted: boolean; bestStreak: number | null }[];
  /** Drafted teammates: sessions played and their net for the month. */
  teammates: { npc: string; team: Team; sessions: number; net: number }[];
  /** Rounds played and chips bet across the club that month. */
  rounds: number;
  wagered: number;
}

export type GameView = StudView | BacView | PgView | HoldemView | SlotView | RailView | WarView | VideoPokerView;

export type C2S =
  | { t: 'resume'; token: string }
  | { t: 'create'; club: string; name: string; team?: Team; avatar?: AvatarId }
  | { t: 'join'; code: string; name: string; team?: Team; avatar?: AvatarId }
  | { t: 'team'; team: Team }
  | { t: 'team.draft'; npcId: string }
  | { t: 'team.assign'; npcId: string; tableId: string | null }
  | { t: 'team.lend'; askId: string; amount: number }
  | { t: 'avatar'; avatar: AvatarId }
  | { t: 'profile'; playerId: string; scope: 'season' | 'all' | number }
  | { t: 'history' }
  | { t: 'gear' }
  | { t: 'gear.train' }
  | { t: 'move'; x: number; y: number }
  | { t: 'watch'; tableId: string | null }
  | { t: 'bj.sit'; tableId: string }
  | { t: 'bj.leave' }
  | { t: 'bj.bet'; amount: number }
  | { t: 'bj.deal' }
  | { t: 'bj.act'; action: BjAction }
  | { t: 'rl.bet'; kind: string; numbers: number[]; amount: number }
  | { t: 'rl.clear' }
  | { t: 'rl.spin' }
  | { t: 'loan.take' }
  | { t: 'loan.repay'; amount: number }
  | { t: 'sit'; tableId: string }
  | { t: 'unsit' }
  | { t: 'game'; tableId: string; op: string; amount?: number; variant?: string; side?: number; spot?: string; numbers?: number[]; play?: boolean; low?: number[]; action?: 'fold' | 'check' | 'call' | 'raise' }
  | { t: 'ping' };

export type S2C =
  | { t: 'jackpot'; jackpot: Jackpot }
  | { t: 'streak'; playerId: string; name: string; team: Team | null; streak: number }
  | { t: 'welcome'; token: string; you: PlayerSelf; club: ClubInfo; players: FloorPlayer[]; tables: TableSummary[]; leaderboard: LeaderRow[] }
  | { t: 'you'; you: PlayerSelf }
  | { t: 'players'; players: FloorPlayer[] }
  | { t: 'pos'; id: string; x: number; y: number }
  | { t: 'tables'; tables: TableSummary[] }
  | { t: 'leaderboard'; rows: LeaderRow[] }
  | { t: 'club'; club: ClubInfo }
  | { t: 'bj'; state: BjTableView }
  | { t: 'rl'; state: RlTableView }
  | { t: 'table'; state: GameView }
  | { t: 'teams'; board: TeamBoard }
  | { t: 'profile'; profile: PlayerProfile }
  | { t: 'history'; seasons: SeasonHistory[] }
  | { t: 'gear'; view: GearView }
  | { t: 'milestone'; label: string; points: number; gear: string | null }
  | { t: 'toast'; text: string; tone: 'info' | 'win' | 'loss' | 'warn' }
  | { t: 'error'; text: string; fatal?: boolean; code?: string }
  | { t: 'pong' };
