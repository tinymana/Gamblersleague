/** WebSocket message shapes shared by server and client. All chip amounts are integers. */
import type { BjAction, BjOutcome } from './blackjack.js';
import type { CardView } from './cards.js';
import type { RouletteBetKind } from './roulette.js';

export type PlayerStatus = 'active' | 'spectator';

export interface PlayerSelf {
  id: string;
  name: string;
  color: number;
  wallet: number;
  /** Chips committed to unresolved wagers. */
  inPlay: number;
  bankroll: number;
  status: PlayerStatus;
  x: number;
  y: number;
  seatedAt: string | null;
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
}

export interface ClubInfo {
  code: string;
  name: string;
  season: number;
  seasonName: string;
  goal: number;
  winner: { id: string; name: string; at: number } | null;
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
  bankroll: number;
  status: PlayerStatus;
  online: boolean;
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
  players: { id: string; name: string; color: number; total: number }[];
}

export type C2S =
  | { t: 'resume'; token: string }
  | { t: 'create'; club: string; name: string }
  | { t: 'join'; code: string; name: string }
  | { t: 'move'; x: number; y: number }
  | { t: 'watch'; tableId: string | null }
  | { t: 'bj.sit'; tableId: string }
  | { t: 'bj.leave' }
  | { t: 'bj.bet'; amount: number }
  | { t: 'bj.deal' }
  | { t: 'bj.act'; action: BjAction }
  | { t: 'rl.bet'; kind: string; numbers: number[]; amount: number }
  | { t: 'rl.clear' }
  | { t: 'ping' };

export type S2C =
  | { t: 'welcome'; token: string; you: PlayerSelf; club: ClubInfo; players: FloorPlayer[]; tables: TableSummary[]; leaderboard: LeaderRow[] }
  | { t: 'you'; you: PlayerSelf }
  | { t: 'players'; players: FloorPlayer[] }
  | { t: 'pos'; id: string; x: number; y: number }
  | { t: 'tables'; tables: TableSummary[] }
  | { t: 'leaderboard'; rows: LeaderRow[] }
  | { t: 'club'; club: ClubInfo }
  | { t: 'bj'; state: BjTableView }
  | { t: 'rl'; state: RlTableView }
  | { t: 'toast'; text: string; tone: 'info' | 'win' | 'loss' | 'warn' }
  | { t: 'error'; text: string; fatal?: boolean; code?: string }
  | { t: 'pong' };
