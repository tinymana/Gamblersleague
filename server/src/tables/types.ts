/** Shape every game table runtime shares, so the club can route to it without knowing the game. */
import type { TableDef } from '../../../shared/src/config.js';
import type { C2S, GameView, TableSummary } from '../../../shared/src/protocol.js';

export type GameOp = Extract<C2S, { t: 'game' }>;

export interface GameTable {
  readonly def: TableDef;
  view(pid: string | null): GameView;
  summary(): TableSummary;
  /** Void in-flight rounds and refund (server shutdown). */
  shutdown(): void;
  /** Seated games. */
  sit?(pid: string): string | null;
  leave?(pid: string): void;
  /** Rail games (anyone at the table can bet). */
  join?(pid: string): void;
  part?(pid: string): void;
  /** Game-specific moves. Returns an error message, or null. */
  handle(pid: string, op: GameOp): string | null;
}
