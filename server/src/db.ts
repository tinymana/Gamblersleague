/** SQLite storage (Node's built-in node:sqlite). Single instance, single writer. */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS clubs (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      season INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      winner_id TEXT,
      winner_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      club_code TEXT NOT NULL REFERENCES clubs(code),
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      color INTEGER NOT NULL,
      wallet INTEGER NOT NULL CHECK (wallet >= 0),
      status TEXT NOT NULL DEFAULT 'active',
      x REAL NOT NULL,
      y REAL NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (club_code, name COLLATE NOCASE)
    );

    CREATE TABLE IF NOT EXISTS rounds (
      id TEXT PRIMARY KEY,
      club_code TEXT NOT NULL,
      table_id TEXT NOT NULL,
      game TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',   -- open | settled | void
      created_at INTEGER NOT NULL,
      settled_at INTEGER,
      summary TEXT
    );

    CREATE TABLE IF NOT EXISTS wagers (
      id TEXT PRIMARY KEY,
      round_id TEXT NOT NULL REFERENCES rounds(id),
      player_id TEXT NOT NULL REFERENCES players(id),
      amount INTEGER NOT NULL CHECK (amount > 0),
      spec TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',   -- open | settled | refunded
      payout INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS wagers_open ON wagers(player_id, status);
    CREATE INDEX IF NOT EXISTS wagers_round ON wagers(round_id);

    CREATE TABLE IF NOT EXISTS ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id TEXT NOT NULL REFERENCES players(id),
      delta INTEGER NOT NULL,
      kind TEXT NOT NULL,          -- grant | wager | payout | refund
      ref TEXT,
      balance_after INTEGER NOT NULL,
      idem TEXT UNIQUE,
      at INTEGER NOT NULL
    );
  `);
  migrate(db);
  return db;
}

/** Additive column migrations for databases created by earlier versions. */
function migrate(db: DB): void {
  const cols = new Set((db.prepare('PRAGMA table_info(players)').all() as { name: string }[]).map((c) => c.name));
  if (!cols.has('loan')) db.exec('ALTER TABLE players ADD COLUMN loan INTEGER NOT NULL DEFAULT 0 CHECK (loan >= 0)');
  if (!cols.has('loans_taken')) db.exec('ALTER TABLE players ADD COLUMN loans_taken INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('loan_defaulted')) db.exec('ALTER TABLE players ADD COLUMN loan_defaulted INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('team')) db.exec('ALTER TABLE players ADD COLUMN team TEXT');
  if (!cols.has('avatar')) db.exec('ALTER TABLE players ADD COLUMN avatar TEXT');
  // Hot streaks: rounds won in a row at the tables, and the best this season.
  if (!cols.has('streak')) db.exec('ALTER TABLE players ADD COLUMN streak INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('best_streak')) db.exec('ALTER TABLE players ADD COLUMN best_streak INTEGER NOT NULL DEFAULT 0');
  const wagerCols = new Set((db.prepare('PRAGMA table_info(wagers)').all() as { name: string }[]).map((c) => c.name));
  if (!wagerCols.has('team')) db.exec('ALTER TABLE wagers ADD COLUMN team TEXT');
  if (!wagerCols.has('detail')) db.exec('ALTER TABLE wagers ADD COLUMN detail TEXT');
  const roundCols = new Set((db.prepare('PRAGMA table_info(rounds)').all() as { name: string }[]).map((c) => c.name));
  if (!roundCols.has('season')) db.exec('ALTER TABLE rounds ADD COLUMN season INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS wagers_settled_team ON wagers(status, team)');
  const clubCols = new Set((db.prepare('PRAGMA table_info(clubs)').all() as { name: string }[]).map((c) => c.name));
  if (!clubCols.has('season_key')) db.exec('ALTER TABLE clubs ADD COLUMN season_key TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS seasons (
    club_code TEXT NOT NULL,
    season INTEGER NOT NULL,
    season_key TEXT NOT NULL,
    champion_id TEXT,
    champion_name TEXT,
    champion_net INTEGER,
    billion_id TEXT,
    standings TEXT NOT NULL,
    ended_at INTEGER NOT NULL,
    PRIMARY KEY (club_code, season)
  )`);
  // Loans still owed when a season ends: they count against the borrower's team for good.
  // The club's running slot jackpot, kept in hundredths of a chip so small bets still add to it.
  db.exec(`CREATE TABLE IF NOT EXISTS jackpots (
    club_code TEXT PRIMARY KEY,
    cents INTEGER NOT NULL CHECK (cents >= 0),
    hits INTEGER NOT NULL DEFAULT 0,
    last_winner TEXT,
    last_amount INTEGER,
    last_at INTEGER
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS team_debts (
    club_code TEXT NOT NULL,
    season INTEGER NOT NULL,
    player_id TEXT NOT NULL,
    team TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    at INTEGER NOT NULL,
    PRIMARY KEY (club_code, season, player_id)
  )`);
  // League teammates: each team's drafted roster for a season, their bankroll and table.
  db.exec(`CREATE TABLE IF NOT EXISTS teammates (
    club_code TEXT NOT NULL,
    season INTEGER NOT NULL,
    npc_id TEXT NOT NULL,
    team TEXT NOT NULL,
    table_id TEXT,
    bankroll INTEGER NOT NULL CHECK (bankroll >= 0),
    loan INTEGER NOT NULL DEFAULT 0,
    sessions INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    drafted_by TEXT,
    drafted_at INTEGER NOT NULL,
    last_run INTEGER NOT NULL,
    PRIMARY KEY (club_code, season, npc_id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS teammate_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    club_code TEXT NOT NULL,
    season INTEGER NOT NULL,
    npc_id TEXT NOT NULL,
    team TEXT NOT NULL,
    table_id TEXT NOT NULL,
    sessions INTEGER NOT NULL,
    rounds INTEGER NOT NULL,
    net INTEGER NOT NULL,
    at INTEGER NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS teammate_log_club ON teammate_log (club_code, season, at)');
  const mateCols = new Set((db.prepare('PRAGMA table_info(teammates)').all() as { name: string }[]).map((c) => c.name));
  if (!mateCols.has('owed')) db.exec('ALTER TABLE teammates ADD COLUMN owed INTEGER NOT NULL DEFAULT 0');
  // A teammate running low asks their team for a loan (Vegas Stakes style); players who lend are paid back with a bonus.
  db.exec(`CREATE TABLE IF NOT EXISTS teammate_asks (
    id TEXT PRIMARY KEY,
    club_code TEXT NOT NULL,
    season INTEGER NOT NULL,
    npc_id TEXT NOT NULL,
    team TEXT NOT NULL,
    bankroll INTEGER NOT NULL,
    table_id TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    lender_id TEXT,
    amount INTEGER,
    repaid INTEGER,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    repaid_at INTEGER
  )`);
  const clubCols2 = new Set((db.prepare('PRAGMA table_info(clubs)').all() as { name: string }[]).map((c) => c.name));
  if (!clubCols2.has('winner_team')) db.exec('ALTER TABLE clubs ADD COLUMN winner_team TEXT');
  if (!clubCols2.has('winner_team_at')) db.exec('ALTER TABLE clubs ADD COLUMN winner_team_at INTEGER');
  const seasonCols = new Set((db.prepare('PRAGMA table_info(seasons)').all() as { name: string }[]).map((c) => c.name));
  if (!seasonCols.has('team_winner')) db.exec('ALTER TABLE seasons ADD COLUMN team_winner TEXT');
  if (!seasonCols.has('team_billion')) db.exec('ALTER TABLE seasons ADD COLUMN team_billion INTEGER NOT NULL DEFAULT 0');
  if (!seasonCols.has('red_earned')) db.exec('ALTER TABLE seasons ADD COLUMN red_earned INTEGER');
  if (!seasonCols.has('blue_earned')) db.exec('ALTER TABLE seasons ADD COLUMN blue_earned INTEGER');
  // Season MVP: the player with the biggest bankroll on the winning team (creative director, Dec 7 2026).
  if (!seasonCols.has('mvp_id')) db.exec('ALTER TABLE seasons ADD COLUMN mvp_id TEXT');
  // League Play: gear and milestones are kept across seasons; skill points buy Luck training.
  db.exec(`CREATE TABLE IF NOT EXISTS player_gear (player_id TEXT NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, item))`);
  db.exec(`CREATE TABLE IF NOT EXISTS player_milestones (player_id TEXT NOT NULL, milestone TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, milestone))`);
  const pc = new Set((db.prepare('PRAGMA table_info(players)').all() as { name: string }[]).map((c) => c.name));
  if (!pc.has('skill_points')) db.exec('ALTER TABLE players ADD COLUMN skill_points INTEGER NOT NULL DEFAULT 0');
  if (!pc.has('luck_training')) db.exec('ALTER TABLE players ADD COLUMN luck_training INTEGER NOT NULL DEFAULT 0');
  if (!seasonCols.has('mvp_name')) db.exec('ALTER TABLE seasons ADD COLUMN mvp_name TEXT');
  if (!seasonCols.has('mvp_net')) db.exec('ALTER TABLE seasons ADD COLUMN mvp_net INTEGER');
}

/** Run fn inside one IMMEDIATE transaction; rolls back on throw. */
const depth = new WeakMap<DB, number>();

/** Run fn in one transaction. Nested calls join the outer transaction (an error rolls it all back). */
export function tx<T>(db: DB, fn: () => T): T {
  const d = depth.get(db) ?? 0;
  if (d > 0) {
    depth.set(db, d + 1);
    try {
      return fn();
    } finally {
      depth.set(db, d);
    }
  }
  depth.set(db, 1);
  try {
    return txOuter(db, fn);
  } finally {
    depth.set(db, 0);
  }
}

function txOuter<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
