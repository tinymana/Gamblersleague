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
  return db;
}

/** Run fn inside one IMMEDIATE transaction; rolls back on throw. */
export function tx<T>(db: DB, fn: () => T): T {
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
