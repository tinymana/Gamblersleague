/**
 * The chip ledger. Every balance change goes through here, inside a transaction, with a ledger
 * row. Wagers move chips out of the wallet into an open wager; settlement moves them back once.
 *
 * Bankroll = wallet + open wagers. Nothing is counted twice: a chip is either in the wallet or in
 * exactly one open wager.
 */
import { SLOTS } from '../../shared/src/slots.js';
import { isAvatar, type AvatarId } from '../../shared/src/avatars.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { LEAGUE } from '../../shared/src/config.js';
import { seasonKey } from '../../shared/src/season.js';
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
  loan: number;
  loans_taken: number;
  streak?: number;
  best_streak?: number;
  skill_points?: number;
  luck_training?: number;
  loan_defaulted: number;
  team: Team | null;
  avatar: string | null;
}

export type Team = 'red' | 'blue';
export const TEAMS: Team[] = ['red', 'blue'];

export interface TeamTotals {
  red: number;
  blue: number;
}

export interface ClubRow {
  code: string;
  name: string;
  season: number;
  created_at: number;
  /** First player to the goal (a million) this season (a feat; the season still runs to month end). */
  winner_id: string | null;
  winner_at: number | null;
  /** Calendar month of the current season, e.g. "2026-12". */
  season_key: string | null;
  /** First team whose combined net worth reached the goal (a million) this season (it wins the month). */
  winner_team: Team | null;
  winner_team_at: number | null;
}

export interface Standing {
  id: string;
  name: string;
  net: number;
  loan: number;
  defaulted: boolean;
  status: PlayerStatus;
  /** Recorded from 0.11.0: the player's side, best hot streak and house loans that season. */
  team?: Team | null;
  bestStreak?: number;
  loansTaken?: number;
}

export interface SeasonRow {
  club_code: string;
  season: number;
  season_key: string;
  champion_id: string | null;
  champion_name: string | null;
  champion_net: number | null;
  billion_id: string | null;
  standings: string;
  ended_at: number;
  /** The month's winning team: first to the goal, otherwise the team that earned more (null on a tie). */
  team_winner?: Team | null;
  /** Season MVP: biggest bankroll (net worth) on the winning team. */
  mvp_id?: string | null;
  mvp_name?: string | null;
  mvp_net?: number | null;
  team_billion?: number;
  red_earned?: number | null;
  blue_earned?: number | null;
}

export interface SettleEvents {
  settled: boolean;
  players: string[];
  eliminated: string[];
  /** Players who busted and were fronted a loan instead of being eliminated. */
  loaned: string[];
  winner: string | null;
  /** Players whose winning streak just reached a milestone (5, 10, 15 …). */
  streaks?: { playerId: string; streak: number }[];
}

/** A hot streak is announced every this many rounds won in a row. */
export const STREAK_STEP = 5;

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
      this.db.prepare('INSERT INTO clubs (code, name, created_at, season_key) VALUES (?, ?, ?, ?)').run(code, name, now(), seasonKey(now(), LEAGUE.season.timeZone));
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

  /** Chips held: wallet + chips in play. */
  chips(id: string): number {
    const p = this.player(id);
    return p ? p.wallet + this.inPlay(id) : 0;
  }

  /** Net worth: chips held minus any loan owed. Ranks, rooms, leaderboard and the finish use this. */
  bankroll(id: string): number {
    const p = this.player(id);
    return p ? p.wallet + this.inPlay(id) - p.loan : 0;
  }

  /** Repay part or all of a loan from the wallet. Returns the amount repaid. */
  repayLoan(playerId: string, amount: number): { ok: true; repaid: number } | { ok: false; error: string } {
    if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, error: 'Repay a whole number of chips' };
    return tx(this.db, () => {
      const p = this.player(playerId);
      if (!p || p.loan === 0) return { ok: false as const, error: 'You don’t owe anything' };
      const pay = Math.min(amount, p.loan);
      if (p.wallet < pay) return { ok: false as const, error: 'Not enough chips in your wallet' };
      this.db.prepare('UPDATE players SET wallet = wallet - ?, loan = loan - ? WHERE id = ? AND wallet >= ? AND loan >= ?').run(pay, pay, playerId, pay, pay);
      const bal = this.player(playerId)!.wallet;
      this.db.prepare('INSERT INTO ledger (player_id, delta, kind, ref, balance_after, idem, at) VALUES (?, ?, ?, ?, ?, NULL, ?)').run(playerId, -pay, 'repay', 'loan', bal, now());
      return { ok: true as const, repaid: pay };
    });
  }

  /**
   * Startup sweep: anyone busted with nothing in play (or knocked out under the old one-loan
   * rule) is fronted a loan and back in the game.
   */
  grantMissedLoans(): string[] {
    return tx(this.db, () => {
      const rows = this.db.prepare("SELECT id FROM players WHERE wallet = 0 OR status = 'spectator'").all() as { id: string }[];
      const out: string[] = [];
      for (const { id } of rows) {
        const p = this.player(id)!;
        if (p.wallet === 0 && this.inPlay(id) === 0) {
          this.grantLoan(id);
          out.push(id);
        } else if (p.status === 'spectator') {
          this.db.prepare("UPDATE players SET status = 'active' WHERE id = ?").run(id);
          out.push(id);
        }
      }
      return out;
    });
  }

  /** Take a house loan on request: always available, any number of times. */
  takeLoan(playerId: string): boolean {
    return tx(this.db, () => {
      if (!this.player(playerId)) return false;
      this.grantLoan(playerId);
      return true;
    });
  }

  /** Call inside tx. Fronts a loan and makes sure the player is in the game. */
  private grantLoan(id: string): void {
    const p = this.player(id)!;
    const n = p.loans_taken + 1;
    this.db.prepare("UPDATE players SET loan = loan + ?, loans_taken = ?, status = 'active' WHERE id = ?").run(LEAGUE.loan.amount, n, id);
    this.credit(id, LEAGUE.loan.amount, 'loan', `loan-${n}`, `loan:${id}:${n}`);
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
    const season = this.club(code)?.season ?? 1;
    this.db.prepare('INSERT INTO rounds (id, club_code, table_id, game, created_at, season) VALUES (?, ?, ?, ?, ?, ?)').run(id, code, tableId, game, now(), season);
    return id;
  }

  /** Pick Red or Blue. Locked once chosen. */
  /** Who they walk the floor as; can be changed any time. */
  setAvatar(playerId: string, avatar: AvatarId): boolean {
    if (!isAvatar(avatar)) return false;
    return Number(this.db.prepare('UPDATE players SET avatar = ? WHERE id = ?').run(avatar, playerId).changes) === 1;
  }

  setTeam(playerId: string, team: Team): boolean {
    if (!TEAMS.includes(team)) return false;
    return Number(this.db.prepare('UPDATE players SET team = ? WHERE id = ? AND team IS NULL').run(team, playerId).changes) === 1;
  }

  /** Net table results per team, less loans its players left unpaid at season end. */
  private teamSum(where: string, debtWhere: string, ...args: (string | number)[]): TeamTotals {
    const rows = this.db.prepare(`SELECT w.team AS team, COALESCE(SUM(w.payout - w.amount), 0) AS net FROM wagers w
      JOIN rounds r ON r.id = w.round_id WHERE w.status = 'settled' AND w.team IS NOT NULL ${where} GROUP BY w.team`).all(...args) as { team: Team; net: number }[];
    // League teammates' sessions count for their team too.
    const mates = this.db.prepare(`SELECT team, COALESCE(SUM(net), 0) AS net FROM teammate_log t WHERE 1 = 1 ${debtWhere.replaceAll('d.', 't.')} GROUP BY team`).all(...args) as { team: Team; net: number }[];
    for (const m of mates) {
      const r = rows.find((x) => x.team === m.team);
      if (r) r.net += m.net;
      else rows.push({ ...m });
    }
    const debts = this.db.prepare(`SELECT team, COALESCE(SUM(amount), 0) AS owed FROM team_debts d WHERE 1 = 1 ${debtWhere} GROUP BY team`).all(...args) as { team: Team; owed: number }[];
    const out: TeamTotals = { red: 0, blue: 0 };
    for (const r of rows) out[r.team] = r.net;
    for (const d of debts) if (d.team in out) out[d.team] -= d.owed;
    return out;
  }

  /** Unpaid loans written off against each team (club, all-time). */
  teamDebts(code: string): TeamTotals {
    const out: TeamTotals = { red: 0, blue: 0 };
    for (const d of this.db.prepare('SELECT team, SUM(amount) AS owed FROM team_debts WHERE club_code = ? GROUP BY team').all(code) as { team: Team; owed: number }[]) if (d.team in out) out[d.team] = d.owed;
    return out;
  }

  /** What one player has cost their team in unpaid loans, all-time. */
  playerDebt(playerId: string): number {
    return (this.db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM team_debts WHERE player_id = ?').get(playerId) as { s: number }).s;
  }

  /**
   * This month, per team: combined net worth (players plus teammates) for the race to the goal, and what
   * each team has earned (table results, teammates' sessions, less loans still owed).
   */
  teamSeason(code: string): { worth: TeamTotals; earned: TeamTotals; players: TeamTotals; mates: TeamTotals } {
    const club = this.club(code)!;
    const worth: TeamTotals = { red: 0, blue: 0 }, earned: TeamTotals = { red: 0, blue: 0 }, players: TeamTotals = { red: 0, blue: 0 }, mates: TeamTotals = { red: 0, blue: 0 };
    for (const p of this.players(code)) {
      if (!p.team) continue;
      worth[p.team] += p.wallet + this.inPlay(p.id) - p.loan;
      earned[p.team] -= p.loan;
      players[p.team]++;
    }
    for (const m of this.db.prepare('SELECT team, bankroll, loan FROM teammates WHERE club_code = ? AND season = ?').all(code, club.season) as { team: Team; bankroll: number; loan: number }[]) {
      worth[m.team] += m.bankroll - m.loan;
      earned[m.team] -= m.loan;
      mates[m.team]++;
    }
    const table = this.teamSum('AND r.club_code = ? AND r.season = ?', 'AND d.club_code = ? AND d.season = ?', code, club.season);
    earned.red += table.red;
    earned.blue += table.blue;
    return { worth, earned, players, mates };
  }

  /** Records the first team to the goal this season. Returns the team when this call recorded it. */
  checkTeamBillion(code: string): Team | null {
    const club = this.club(code);
    if (!club || club.winner_team) return null;
    const { worth } = this.teamSeason(code);
    const team: Team | null = worth.red >= LEAGUE.goal ? 'red' : worth.blue >= LEAGUE.goal ? 'blue' : null;
    if (!team) return null;
    const res = this.db.prepare('UPDATE clubs SET winner_team = ?, winner_team_at = ? WHERE code = ? AND winner_team IS NULL').run(team, now(), code);
    return Number(res.changes) === 1 ? team : null;
  }

  /** Red vs Blue: net table results per team (club all-time, club this season, league-wide all-time). */
  teamBoard(code: string) {
    const club = this.club(code)!;
    const members = this.db.prepare(`SELECT p.id, p.name, p.team, COALESCE((SELECT SUM(w.payout - w.amount) FROM wagers w
        WHERE w.player_id = p.id AND w.status = 'settled' AND w.team = p.team), 0)
        - COALESCE((SELECT SUM(d.amount) FROM team_debts d WHERE d.player_id = p.id AND d.team = p.team), 0) AS net
      FROM players p WHERE p.club_code = ? AND p.team IS NOT NULL ORDER BY net DESC`).all(code) as { id: string; name: string; team: Team; net: number }[];
    return {
      club: this.teamSum('AND r.club_code = ?', 'AND d.club_code = ?', code),
      season: this.teamSum('AND r.club_code = ? AND r.season = ?', 'AND d.club_code = ? AND d.season = ?', code, club.season),
      league: this.teamSum('', ''),
      debts: this.teamDebts(code),
      members,
    };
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
        if (minBankroll > 0 && this.bankroll(playerId) < minBankroll) return { ok: false as const, error: 'Your bankroll is below this room’s threshold' };
        if (!this.debit(playerId, amount, `round:${roundId}`)) return { ok: false as const, error: 'Not enough chips in your wallet' };
        const wagerId = randomUUID();
        const team = this.player(playerId)!.team;
        this.db.prepare('INSERT INTO wagers (id, round_id, player_id, amount, spec, created_at, team) VALUES (?, ?, ?, ?, ?, ?, ?)').run(wagerId, roundId, playerId, amount, JSON.stringify(spec), now(), team);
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
  settleRound(roundId: string, payouts: Map<string, number>, summary?: unknown, details?: Map<string, unknown>): SettleEvents {
    return tx(this.db, () => {
      const claim = this.db.prepare("UPDATE rounds SET status = 'settled', settled_at = ?, summary = ? WHERE id = ? AND status = 'open'").run(now(), JSON.stringify(summary ?? null), roundId);
      if (Number(claim.changes) !== 1) return { settled: false, players: [], eliminated: [], loaned: [], winner: null };
      const wagers = this.db.prepare("SELECT id, player_id, amount FROM wagers WHERE round_id = ? AND status = 'open'").all(roundId) as { id: string; player_id: string; amount: number }[];
      const players = new Set<string>();
      const net = new Map<string, number>();
      for (const w of wagers) {
        const pay = payouts.get(w.id) ?? 0;
        if (!Number.isSafeInteger(pay) || pay < 0) throw new Error(`bad payout ${pay}`);
        this.db.prepare("UPDATE wagers SET status = 'settled', payout = ?, detail = ? WHERE id = ? AND status = 'open'").run(pay, details?.has(w.id) ? JSON.stringify(details.get(w.id)) : null, w.id);
        this.credit(w.player_id, pay, 'payout', w.id, `payout:${w.id}`);
        players.add(w.player_id);
        net.set(w.player_id, (net.get(w.player_id) ?? 0) + pay - w.amount);
      }
      // Hot streaks: a round won adds one, a round lost resets, a push leaves it be.
      const streaks: { playerId: string; streak: number }[] = [];
      for (const [pid, n] of net) {
        if (n === 0) continue;
        if (n < 0) { this.db.prepare('UPDATE players SET streak = 0 WHERE id = ?').run(pid); continue; }
        this.db.prepare('UPDATE players SET streak = streak + 1, best_streak = MAX(best_streak, streak + 1) WHERE id = ?').run(pid);
        const s = (this.db.prepare('SELECT streak FROM players WHERE id = ?').get(pid) as { streak: number }).streak;
        if (s % STREAK_STEP === 0) streaks.push({ playerId: pid, streak: s });
      }
      const ev = this.evaluate([...players]);
      return { settled: true, players: [...players], ...ev, streaks };
    });
  }

  /**
   * Craps: settle what this roll decided and carry the bets that are still riding (a line bet
   * waiting on its point, a place bet) into the next roll's round, all in one step. Each wager is
   * settled exactly once, on the roll that decides it; a restart voids and refunds whatever is open.
   */
  settleAndCarry(roundId: string, payouts: Map<string, number>, carry: string[], nextRoundId: string | null, summary?: unknown, details?: Map<string, unknown>): SettleEvents {
    return tx(this.db, () => {
      if (carry.length) {
        if (!nextRoundId || this.roundStatus(nextRoundId) !== 'open') throw new Error('carry needs an open round');
        const move = this.db.prepare("UPDATE wagers SET round_id = ? WHERE id = ? AND round_id = ? AND status = 'open'");
        for (const id of carry) if (Number(move.run(nextRoundId, id, roundId).changes) !== 1) throw new Error(`can't carry wager ${id}`);
      }
      return this.settleRound(roundId, payouts, summary, details);
    });
  }

  /** The club's running slot jackpot (seeded the first time it's asked for). */
  jackpot(code: string): { amount: number; cents: number; hits: number; lastWinner: string | null; lastAmount: number | null; lastAt: number | null } {
    this.db.prepare('INSERT OR IGNORE INTO jackpots (club_code, cents) VALUES (?, ?)').run(code, SLOTS.jackpotSeed * 100);
    const r = this.db.prepare('SELECT cents, hits, last_winner, last_amount, last_at FROM jackpots WHERE club_code = ?').get(code) as { cents: number; hits: number; last_winner: string | null; last_amount: number | null; last_at: number | null };
    return { amount: Math.floor(r.cents / 100), cents: r.cents, hits: r.hits, lastWinner: r.last_winner, lastAmount: r.last_amount, lastAt: r.last_at };
  }

  /**
   * One slot spin, all or nothing: take the bet, add the jackpot slice, pay line and scatter wins,
   * and pay (then reseed) the jackpot on five crowns.
   */
  spinSlot(code: string, playerId: string, tableId: string, bet: number, outcome: { payout: number; jackpot: boolean; share: number; detail: unknown; summary: unknown }):
    { ok: true; payout: number; jackpotWon: number; jackpot: number; events: SettleEvents } | { ok: false; error: string } {
    try {
      return this.spinInside(code, playerId, tableId, bet, outcome);
    } catch (e) {
      if (e instanceof SpinRefused) return { ok: false, error: e.message };
      throw e;
    }
  }

  private spinInside(code: string, playerId: string, tableId: string, bet: number, outcome: { payout: number; jackpot: boolean; share: number; detail: unknown; summary: unknown }) {
    return tx(this.db, () => {
      const roundId = this.openRound(code, tableId, 'slots');
      const w = this.placeWager(playerId, roundId, bet, { game: 'slots', bet });
      if (!w.ok) throw new SpinRefused(w.error);
      const jp = this.jackpot(code);
      let cents = jp.cents + Math.round(bet * SLOTS.jackpotRate * 100);
      let jackpotWon = 0;
      if (outcome.jackpot) {
        jackpotWon = Math.floor((cents * outcome.share) / 100);
        cents = Math.max(SLOTS.jackpotSeed * 100, cents - jackpotWon * 100);
        this.db.prepare('UPDATE jackpots SET hits = hits + 1, last_winner = ?, last_amount = ?, last_at = ? WHERE club_code = ?').run(playerId, jackpotWon, now(), code);
      }
      this.db.prepare('UPDATE jackpots SET cents = ? WHERE club_code = ?').run(cents, code);
      const amount = Math.floor(cents / 100);
      const detail = { ...(outcome.detail as object), jackpotWon };
      const events = this.settleRound(roundId, new Map([[w.wagerId, outcome.payout + jackpotWon]]), outcome.summary, new Map([[w.wagerId, detail]]));
      return { ok: true as const, payout: outcome.payout + jackpotWon, jackpotWon, jackpot: amount, events };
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
   * After settlement: a zero wallet with nothing left in play is a bust, and the house fronts
   * another loan. (`eliminated` stays for older clients; it's always empty now.)
   * The first verified goal-sized net worth in a club season is recorded once; anyone still owing
   * a loan at that moment is marked as defaulted.
   */
  private evaluate(playerIds: string[]): { eliminated: string[]; loaned: string[]; winner: string | null } {
    const eliminated: string[] = [];
    const loaned: string[] = [];
    let winner: string | null = null;
    for (const id of playerIds) {
      const p = this.player(id);
      if (!p || p.status !== 'active') continue;
      const inPlay = this.inPlay(id);
      if (p.wallet === 0 && inPlay === 0) {
        // Busting always fronts another loan: nobody is knocked out of the season.
        this.grantLoan(id);
        loaned.push(id);
        continue;
      }
      if (p.wallet + inPlay - p.loan >= LEAGUE.goal) {
        const res = this.db.prepare('UPDATE clubs SET winner_id = ?, winner_at = ? WHERE code = ? AND winner_id IS NULL').run(id, now(), p.club_code);
        if (Number(res.changes) === 1) winner = id;
      }
    }
    return { eliminated, loaned, winner };
  }

  // ---- monthly seasons ---------------------------------------------------------------------

  /** Clubs whose season month has passed. Clubs from before seasons existed adopt the current month. */
  clubsDueForRollover(currentKey: string): string[] {
    this.db.prepare('UPDATE clubs SET season_key = ? WHERE season_key IS NULL').run(currentKey);
    return (this.db.prepare('SELECT code FROM clubs WHERE season_key <> ?').all(currentKey) as { code: string }[]).map((r) => r.code);
  }

  /**
   * End a club's season: refund anything still in play, record final standings by net worth
   * (loans still owed count against it, are marked defaulted and come off the borrower's team on
   * the Red vs Blue board), crown the champion, then reset
   * everyone to the starting bankroll for the new month. Idempotent per season.
   */
  rolloverSeason(code: string, newKey: string): SeasonRow | null {
    const club = this.club(code);
    if (!club || club.season_key === newKey) return null;
    const open = this.db.prepare("SELECT id FROM rounds WHERE club_code = ? AND status = 'open'").all(code) as { id: string }[];
    for (const r of open) this.voidRound(r.id);
    return tx(this.db, () => {
      const players = this.players(code);
      const standings: Standing[] = players
        .map((p) => ({ id: p.id, name: p.name, net: p.wallet + this.inPlay(p.id) - p.loan, loan: p.loan, defaulted: p.loan > 0, status: p.status, team: p.team, bestStreak: p.best_streak ?? 0, loansTaken: p.loans_taken ?? 0 }))
        .sort((a, b) => b.net - a.net);
      const champ = standings[0] ?? null;
      // The month's team result: first to the goal, otherwise whoever earned more (unpaid loans count against).
      const earned = this.teamSeason(code).earned;
      const teamWinner: Team | null = club.winner_team ?? (earned.red > earned.blue ? 'red' : earned.blue > earned.red ? 'blue' : null);
      // MVP: the player on the winning team with the biggest bankroll (net worth, loans owed off).
      const mvp = teamWinner ? standings.find((s) => players.find((p) => p.id === s.id)?.team === teamWinner) ?? null : null;
      const row: SeasonRow = {
        club_code: code, season: club.season, season_key: club.season_key ?? newKey,
        champion_id: champ?.id ?? null, champion_name: champ?.name ?? null, champion_net: champ?.net ?? null,
        billion_id: club.winner_id, standings: JSON.stringify(standings), ended_at: now(),
        team_winner: teamWinner, team_billion: club.winner_team ? 1 : 0, red_earned: earned.red, blue_earned: earned.blue,
        mvp_id: mvp?.id ?? null, mvp_name: mvp?.name ?? null, mvp_net: mvp?.net ?? null,
      };
      const ins = this.db.prepare('INSERT OR IGNORE INTO seasons (club_code, season, season_key, champion_id, champion_name, champion_net, billion_id, standings, ended_at, team_winner, team_billion, red_earned, blue_earned, mvp_id, mvp_name, mvp_net) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(row.club_code, row.season, row.season_key, row.champion_id, row.champion_name, row.champion_net, row.billion_id, row.standings, row.ended_at, row.team_winner ?? null, row.team_billion ?? 0, row.red_earned ?? null, row.blue_earned ?? null, row.mvp_id ?? null, row.mvp_name ?? null, row.mvp_net ?? null);
      if (Number(ins.changes) !== 1) return null;
      // Teammates' unpaid house loans come off their team too.
      for (const m of this.db.prepare('SELECT npc_id, team, loan FROM teammates WHERE club_code = ? AND season = ? AND loan > 0').all(code, club.season) as { npc_id: string; team: Team; loan: number }[]) {
        this.db.prepare('INSERT OR IGNORE INTO team_debts (club_code, season, player_id, team, amount, at) VALUES (?, ?, ?, ?, ?, ?)').run(code, club.season, `npc:${m.npc_id}`, m.team, m.loan, now());
      }
      // Unpaid loans are written off against the borrower's team, for good.
      for (const p of players) {
        if (p.loan > 0 && p.team) {
          this.db.prepare('INSERT OR IGNORE INTO team_debts (club_code, season, player_id, team, amount, at) VALUES (?, ?, ?, ?, ?, ?)').run(code, club.season, p.id, p.team, p.loan, now());
        }
      }
      for (const p of players) {
        const delta = LEAGUE.startingBankroll - p.wallet;
        this.db.prepare("UPDATE players SET wallet = ?, loan = 0, loans_taken = 0, loan_defaulted = 0, status = 'active', streak = 0, best_streak = 0 WHERE id = ?").run(LEAGUE.startingBankroll, p.id);
        this.db.prepare('INSERT INTO ledger (player_id, delta, kind, ref, balance_after, idem, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(p.id, delta, 'season-reset', `season-${club.season + 1}`, LEAGUE.startingBankroll, `season:${code}:${club.season + 1}:${p.id}`, now());
      }
      this.db.prepare('UPDATE clubs SET season = season + 1, season_key = ?, winner_id = NULL, winner_at = NULL, winner_team = NULL, winner_team_at = NULL WHERE code = ?').run(newKey, code);
      return row;
    });
  }

  /** Past seasons, newest first. */
  seasons(code: string, limit = 12): SeasonRow[] {
    return this.db.prepare('SELECT * FROM seasons WHERE club_code = ? ORDER BY season DESC LIMIT ?').all(code, limit) as unknown as SeasonRow[];
  }

  /** Top ten by net worth (chips held minus loan). */
  leaderboard(code: string): { id: string; name: string; bankroll: number; loan: number; defaulted: boolean; status: PlayerStatus; team: Team | null }[] {
    const rows = this.db
      .prepare(`SELECT p.id, p.name, p.status, p.loan, p.loan_defaulted, p.team,
                  p.wallet + COALESCE((SELECT SUM(amount) FROM wagers w WHERE w.player_id = p.id AND w.status = 'open'), 0) - p.loan AS bankroll
                FROM players p WHERE p.club_code = ? ORDER BY bankroll DESC, p.created_at ASC LIMIT 10`)
      .all(code) as { id: string; name: string; status: PlayerStatus; loan: number; loan_defaulted: number; bankroll: number; team: Team | null }[];
    return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, bankroll: r.bankroll, loan: r.loan, defaulted: !!r.loan_defaulted, team: r.team }));
  }

  /** Sum of every ledger delta equals the wallet (audit helper used by tests). */
  audit(playerId: string): { wallet: number; ledgerSum: number } {
    const wallet = this.player(playerId)!.wallet;
    const ledgerSum = (this.db.prepare('SELECT COALESCE(SUM(delta), 0) s FROM ledger WHERE player_id = ?').get(playerId) as { s: number }).s;
    return { wallet, ledgerSum };
  }

  /** Test/admin helper: set a wallet directly via a ledger grant. */
  /** A player lends chips to a league teammate: out of the wallet, not a wager. */
  lendToTeammate(playerId: string, amount: number, ref: string): boolean {
    if (!Number.isSafeInteger(amount) || amount <= 0) return false;
    return tx(this.db, () => {
      if (this.db.prepare('SELECT 1 FROM ledger WHERE idem = ?').get(`mate-loan:${ref}`)) return false;
      const res = this.db.prepare("UPDATE players SET wallet = wallet - ? WHERE id = ? AND wallet >= ? AND status = 'active'").run(amount, playerId, amount);
      if (Number(res.changes) !== 1) return false;
      const bal = this.player(playerId)!.wallet;
      this.db.prepare('INSERT INTO ledger (player_id, delta, kind, ref, balance_after, idem, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(playerId, -amount, 'mate-loan', ref, bal, `mate-loan:${ref}`, now());
      return true;
    });
  }

  /** A teammate pays a player back (with their thank-you). */
  repayFromTeammate(playerId: string, amount: number, ref: string): boolean {
    return tx(this.db, () => this.credit(playerId, amount, 'mate-repay', ref, `mate-repay:${ref}`));
  }

  grant(playerId: string, amount: number, ref: string): void {
    tx(this.db, () => this.credit(playerId, amount, 'grant', ref, `grant:${playerId}:${ref}`));
  }
}

/** A refused spin (not enough chips, room locked): rolls the whole spin back. */
export class SpinRefused extends Error {}
