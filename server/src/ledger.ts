/**
 * The chip ledger. Every balance change goes through here, inside a transaction, with a ledger
 * row. Wagers move chips out of the wallet into an open wager; settlement moves them back once.
 *
 * Bankroll = wallet + open wagers. Nothing is counted twice: a chip is either in the wallet or in
 * exactly one open wager.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { LEAGUE } from '../../shared/src/config.js';
import type { PlayerStatus } from '../../shared/src/protocol.js';
import { tx, type DB } from './db.js';

export interface PlayerRow {
  id: string;
  club_code: string;
  name: string;
  color: number;
  wallet: number;
  status: PlayerStatus;
  x: number;
  y: number;
  created_at: number;
}

export interface ClubRow {
  code: string;
  name: string;
  season: number;
  created_at: number;
  winner_id: string | null;
  winner_at: number | null;
}

export interface SettleEvents {
  settled: boolean;
  players: string[];
  eliminated: string[];
  winner: string | null;
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const now = () => Date.now();

export class Ledger {
  constructor(readonly db: DB) {}

  // ---- clubs & players -------------------------------------------------------------------

  createClub(name: string): ClubRow {
    for (let attempt = 0; attempt < 20; attempt++) {
      const bytes = randomBytes(6);
      const code = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
      const exists = this.db.prepare('SELECT 1 FROM clubs WHERE code = ?').get(code);
      if (exists) continue;
      this.db.prepare('INSERT INTO clubs (code, name, created_at) VALUES (?, ?, ?)').run(code, name, now());
      return this.club(code)!;
    }
    throw new Error('could not allocate a club code');
  }

  club(code: string): ClubRow | undefined {
    return this.db.prepare('SELECT * FROM clubs WHERE code = ?').get(code.toUpperCase()) as ClubRow | undefined;
  }

  playerCount(code: string): number {
    return (this.db.prepare('SELECT COUNT(*) n FROM players WHERE club_code = ?').get(code) as { n: number }).n;
  }

  /** New player with the season's starting bankroll. Returns the secret token once. */
  createPlayer(code: string, name: string, color: number, spawn: { x: number; y: number }): { player: PlayerRow; token: string } {
    const token = randomBytes(24).toString('base64url');
    const id = randomUUID();
    tx(this.db, () => {
      this.db
        .prepare('INSERT INTO players (id, club_code, name, token_hash, color, wallet, x, y, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
        .run(id, code, name, hashToken(token), color, spawn.x, spawn.y, now());
      this.credit(id, LEAGUE.startingBankroll, 'grant', 'season-start', `grant:${id}:season-start`);
    });
    return { player: this.player(id)!, token };
  }

  playerByToken(token: string): PlayerRow | undefined {
    return this.db.prepare('SELECT * FROM players WHERE token_hash = ?').get(hashToken(token)) as PlayerRow | undefined;
  }

  player(id: string): PlayerRow | undefined {
    return this.db.prepare('SELECT * FROM players WHERE id = ?').get(id) as PlayerRow | undefined;
  }

  players(code: string): PlayerRow[] {
    return this.db.prepare('SELECT * FROM players WHERE club_code = ? ORDER BY created_at').all(code) as unknown as PlayerRow[];
  }

  nameTaken(code: string, name: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM players WHERE club_code = ? AND name = ? COLLATE NOCASE').get(code, name);
  }

  savePosition(id: string, x: number, y: number): void {
    this.db.prepare('UPDATE players SET x = ?, y = ? WHERE id = ?').run(x, y, id);
  }

  inPlay(id: string): number {
    return (this.db.prepare("SELECT COALESCE(SUM(amount), 0) s FROM wagers WHERE player_id = ? AND status = 'open'").get(id) as { s: number }).s;
  }

  bankroll(id: string): number {
    const p = this.player(id);
    return p ? p.wallet + this.inPlay(id) : 0;
  }

  // ---- low-level balance moves (call inside tx) -------------------------------------------

  private credit(playerId: string, amount: number, kind: string, ref: string, idem: string): boolean {
    if (amount === 0) return true;
    const dup = this.db.prepare('SELECT 1 FROM ledger WHERE idem = ?').get(idem);
    if (dup) return false;
    this.db.prepare('UPDATE players SET wallet = wallet + ? WHERE id = ?').run(amount, playerId);
    const bal = this.player(playerId)!.wallet;
    this.db.prepare('INSERT INTO ledger (player_id, delta, kind, ref, balance_after, idem, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(playerId, amount, kind, ref, bal, idem, now());
    return true;
  }

  /** Debit only if the wallet covers it. The conditional UPDATE is what stops a double spend. */
  private debit(playerId: string, amount: number, ref: string): boolean {
    const res = this.db.prepare("UPDATE players SET wallet = wallet - ? WHERE id = ? AND wallet >= ? AND status = 'active'").run(amount, playerId, amount);
    if (Number(res.changes) !== 1) return false;
    const bal = this.player(playerId)!.wallet;
    this.db.prepare('INSERT INTO ledger (player_id, delta, kind, ref, balance_after, idem, at) VALUES (?, ?, ?, ?, ?, NULL, ?)').run(playerId, -amount, 'wager', ref, bal, now());
    return true;
  }

  // ---- rounds & wagers --------------------------------------------------------------------

  openRound(code: string, tableId: string, game: string): string {
    const id = randomUUID();
    this.db.prepare('INSERT INTO rounds (id, club_code, table_id, game, created_at) VALUES (?, ?, ?, ?, ?)').run(id, code, tableId, game, now());
    return id;
  }

  roundStatus(id: string): string | undefined {
    return (this.db.prepare('SELECT status FROM rounds WHERE id = ?').get(id) as { status: string } | undefined)?.status;
  }

  /**
   * Commit chips to a wager. Fails without side effects if the wallet is short, the round isn't
   * open, or the player's bankroll is below the room threshold.
   */
  placeWager(playerId: string, roundId: string, amount: number, spec: unknown, minBankroll = 0): { ok: true; wagerId: string } | { ok: false; error: string } {
    if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, error: 'Bets are whole chips' };
    try {
      return tx(this.db, () => {
        if (this.roundStatus(roundId) !== 'open') return { ok: false as const, error: 'Betting is closed' };
        if (this.bankroll(playerId) < minBankroll) return { ok: false as const, error: 'Your bankroll is below this room’s threshold' };
        if (!this.debit(playerId, amount, `round:${roundId}`)) return { ok: false as const, error: 'Not enough chips in your wallet' };
        const wagerId = randomUUID();
        this.db.prepare('INSERT INTO wagers (id, round_id, player_id, amount, spec, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(wagerId, roundId, playerId, amount, JSON.stringify(spec), now());
        return { ok: true as const, wagerId };
      });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  /** Add chips to an open wager (blackjack double / split). */
  increaseWager(wagerId: string, amount: number): boolean {
    return tx(this.db, () => {
      const w = this.db.prepare("SELECT player_id, round_id FROM wagers WHERE id = ? AND status = 'open'").get(wagerId) as { player_id: string; round_id: string } | undefined;
      if (!w || !this.debit(w.player_id, amount, `round:${w.round_id}`)) return false;
      this.db.prepare('UPDATE wagers SET amount = amount + ? WHERE id = ?').run(amount, wagerId);
      return true;
    });
  }

  /** Return an open wager's chips (bet withdrawn before the deal / spin). */
  refundWager(wagerId: string): boolean {
    return tx(this.db, () => this.refundInside(wagerId));
  }

  private refundInside(wagerId: string): boolean {
    const w = this.db.prepare("SELECT player_id, amount FROM wagers WHERE id = ? AND status = 'open'").get(wagerId) as { player_id: string; amount: number } | undefined;
    if (!w) return false;
    this.db.prepare("UPDATE wagers SET status = 'refunded', payout = amount WHERE id = ? AND status = 'open'").run(wagerId);
    this.credit(w.player_id, w.amount, 'refund', wagerId, `refund:${wagerId}`);
    return true;
  }

  /**
   * Settle a round exactly once. `payouts` maps wager id → chips returned (0 for a loss).
   * A second call (retry, reconnect, duplicate timer) is a no-op.
   */
  settleRound(roundId: string, payouts: Map<string, number>, summary?: unknown): SettleEvents {
    return tx(this.db, () => {
      const claim = this.db.prepare("UPDATE rounds SET status = 'settled', settled_at = ?, summary = ? WHERE id = ? AND status = 'open'").run(now(), JSON.stringify(summary ?? null), roundId);
      if (Number(claim.changes) !== 1) return { settled: false, players: [], eliminated: [], winner: null };
      const wagers = this.db.prepare("SELECT id, player_id FROM wagers WHERE round_id = ? AND status = 'open'").all(roundId) as { id: string; player_id: string }[];
      const players = new Set<string>();
      for (const w of wagers) {
        const pay = payouts.get(w.id) ?? 0;
        if (!Number.isSafeInteger(pay) || pay < 0) throw new Error(`bad payout ${pay}`);
        this.db.prepare("UPDATE wagers SET status = 'settled', payout = ? WHERE id = ? AND status = 'open'").run(pay, w.id);
        this.credit(w.player_id, pay, 'payout', w.id, `payout:${w.id}`);
        players.add(w.player_id);
      }
      const ev = this.evaluate([...players]);
      return { settled: true, players: [...players], ...ev };
    });
  }

  /** Void a round and refund every open wager (crash recovery, table shutdown). */
  voidRound(roundId: string): string[] {
    return tx(this.db, () => {
      const claim = this.db.prepare("UPDATE rounds SET status = 'void', settled_at = ? WHERE id = ? AND status = 'open'").run(now(), roundId);
      if (Number(claim.changes) !== 1) return [];
      const wagers = this.db.prepare("SELECT id, player_id FROM wagers WHERE round_id = ? AND status = 'open'").all(roundId) as { id: string; player_id: string }[];
      for (const w of wagers) this.refundInside(w.id);
      return [...new Set(wagers.map((w) => w.player_id))];
    });
  }

  /** On startup: any round left open by a crash or restart is voided and refunded. */
  recover(): number {
    const open = this.db.prepare("SELECT id FROM rounds WHERE status = 'open'").all() as { id: string }[];
    for (const r of open) this.voidRound(r.id);
    return open.length;
  }

  /**
   * After settlement: a zero wallet with nothing left in play ends the run (spectator).
   * The first verified billion bankroll in a club season is recorded once.
   */
  private evaluate(playerIds: string[]): { eliminated: string[]; winner: string | null } {
    const eliminated: string[] = [];
    let winner: string | null = null;
    for (const id of playerIds) {
      const p = this.player(id);
      if (!p || p.status !== 'active') continue;
      const inPlay = this.inPlay(id);
      if (p.wallet === 0 && inPlay === 0) {
        this.db.prepare("UPDATE players SET status = 'spectator' WHERE id = ? AND status = 'active'").run(id);
        eliminated.push(id);
        continue;
      }
      if (p.wallet + inPlay >= LEAGUE.goal) {
        const res = this.db.prepare('UPDATE clubs SET winner_id = ?, winner_at = ? WHERE code = ? AND winner_id IS NULL').run(id, now(), p.club_code);
        if (Number(res.changes) === 1) winner = id;
      }
    }
    return { eliminated, winner };
  }

  /** Top ten by bankroll. */
  leaderboard(code: string): { id: string; name: string; bankroll: number; status: PlayerStatus }[] {
    return (this.db
      .prepare(`SELECT p.id, p.name, p.status, p.wallet + COALESCE((SELECT SUM(amount) FROM wagers w WHERE w.player_id = p.id AND w.status = 'open'), 0) AS bankroll
                FROM players p WHERE p.club_code = ? ORDER BY bankroll DESC, p.created_at ASC LIMIT 10`)
      .all(code) as unknown) as { id: string; name: string; bankroll: number; status: PlayerStatus }[];
  }

  /** Sum of every ledger delta equals the wallet (audit helper used by tests). */
  audit(playerId: string): { wallet: number; ledgerSum: number } {
    const wallet = this.player(playerId)!.wallet;
    const ledgerSum = (this.db.prepare('SELECT COALESCE(SUM(delta), 0) s FROM ledger WHERE player_id = ?').get(playerId) as { s: number }).s;
    return { wallet, ledgerSum };
  }

  /** Test/admin helper: set a wallet directly via a ledger grant. */
  grant(playerId: string, amount: number, ref: string): void {
    tx(this.db, () => this.credit(playerId, amount, 'grant', ref, `grant:${playerId}:${ref}`));
  }
}
