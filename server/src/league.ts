/**
 * The league roster: Red vs Blue, 8 a side. Real players fill their team's spots first; any team member
 * drafts the rest from the team's 16 teammates and assigns them to tables. Each assigned teammate plays a
 * session at their table every few minutes from their own season bankroll; results go to the team.
 * The roster is locked for the month (a league, not a revolving door): the only way off it is a real
 * player joining the team, who takes over the most recent draft pick's spot.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { meetsRoom, roomById, tableById } from '../../shared/src/config.js';
import { fmt } from '../../shared/src/chips.js';
import {
  MAX_CATCH_UP, SEASON_BANKROLL, SESSION_MINUTES, TEAM_SIZE, expectedReturn, fit, playSession, teammateById,
} from '../../shared/src/teammates.js';
import type { Team, TeammateView } from '../../shared/src/protocol.js';
import { tx } from './db.js';
import type { Ledger } from './ledger.js';

interface Row {
  club_code: string;
  season: number;
  npc_id: string;
  team: Team;
  table_id: string | null;
  bankroll: number;
  loan: number;
  /** Owed back to players who lent them chips. */
  owed: number;
  sessions: number;
  status: 'active' | 'released';
  drafted_by: string | null;
  drafted_at: number;
  last_run: number;
}

const rand = () => randomInt(2 ** 30) / 2 ** 30;
const SESSION_MS = SESSION_MINUTES * 60_000;
/** A teammate who can't cover the table minimum borrows this from the house (owed at month end, like a player's loan). */
const TEAMMATE_LOAN = 1_000;
/** Below this (after their house loan), a teammate asks their team for a loan, at most once every few hours. */
export const ASK_BELOW = 300;
const ASK_EVERY_MS = 3 * 60 * 60_000;
/** An unanswered ask lapses after this long. */
export const ASK_OPEN_MS = 30 * 60_000;
/** What a teammate adds when paying a player back. */
export const THANKS_SHARE = 0.1;
export const LEND_AMOUNTS = [500, 1_000];

export interface Ask { id: string; npcId: string; team: Team; bankroll: number; tableId: string | null; at: number }
export interface Repaid { askId: string; npcId: string; playerId: string; amount: number; thanks: number }

/** Teammates sitting in a live poker seat right now (`club:npc`): their simulated sessions pause. */
export const LIVE_SEATS = new Set<string>();

export class League {
  constructor(private ledger: Ledger, private now: () => number = Date.now) {}

  private get db() {
    return this.ledger.db;
  }

  rows(code: string): Row[] {
    const season = this.ledger.club(code)!.season;
    return this.db.prepare('SELECT * FROM teammates WHERE club_code = ? AND season = ? ORDER BY drafted_at').all(code, season) as unknown as Row[];
  }

  /** Open spots on a team: 8 minus its real players and active teammates. */
  openSpots(code: string, team: Team): number {
    const people = this.ledger.players(code).filter((p) => p.team === team).length;
    const mates = this.rows(code).filter((r) => r.team === team && r.status === 'active').length;
    return Math.max(0, TEAM_SIZE - people - mates);
  }

  draft(code: string, playerId: string, npcId: string): string | null {
    const p = this.ledger.player(playerId);
    if (!p?.team) return 'Pick a side first.';
    const t = teammateById(npcId);
    if (!t || t.team !== p.team) return 'You can only draft from your own team.';
    return tx(this.db, () => {
      if (this.rows(code).some((r) => r.npc_id === npcId)) return `${t.name} is already on the roster this month.`;
      if (this.openSpots(code, p.team!) <= 0) return `Team ${p.team === 'red' ? 'Red' : 'Blue'} is full: 8 a side.`;
      const now = this.now();
      this.db.prepare('INSERT INTO teammates (club_code, season, npc_id, team, table_id, bankroll, drafted_by, drafted_at, last_run) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)')
        .run(code, this.ledger.club(code)!.season, npcId, p.team!, SEASON_BANKROLL, playerId, now, now);
      return null;
    });
  }

  assign(code: string, playerId: string, npcId: string, tableId: string | null): string | null {
    const p = this.ledger.player(playerId);
    const row = this.rows(code).find((r) => r.npc_id === npcId);
    const t = teammateById(npcId);
    if (!row || !t || row.status !== 'active') return 'That teammate isn’t on your roster.';
    if (row.team !== p?.team) return 'You can only manage your own team.';
    if (tableId) {
      const def = tableById(tableId);
      if (!def?.playable || !fit(t, def.game)) return 'Teammates can’t play there.';
      const room = roomById(def.room);
      if (!meetsRoom(row.bankroll - row.loan, room)) return `${t.name} needs a ${fmt(room.minBankroll)} net worth for ${room.name}.`;
    }
    // Moving to a new table: play out any time owed at the old one first.
    this.run(code);
    this.db.prepare('UPDATE teammates SET table_id = ?, last_run = ? WHERE club_code = ? AND season = ? AND npc_id = ?').run(tableId, this.now(), code, row.season, npcId);
    return null;
  }

  /** A real player joined a full team: the most recent pick gives up their spot (their results stay on the books). */
  makeRoom(code: string, team: Team): string | null {
    const people = this.ledger.players(code).filter((p) => p.team === team).length;
    const active = this.rows(code).filter((r) => r.team === team && r.status === 'active');
    if (people + active.length <= TEAM_SIZE) return null;
    const last = active[active.length - 1];
    this.run(code);
    this.db.prepare("UPDATE teammates SET status = 'released', table_id = NULL WHERE club_code = ? AND season = ? AND npc_id = ?").run(code, last.season, last.npc_id);
    return last.npc_id;
  }

  /**
   * Play every session that's due. Returns the sessions played, by teammate. After the server has been
   * asleep, up to MAX_CATCH_UP sessions are caught up per teammate; the rest of the gap is skipped.
   */
  run(code: string): { npcId: string; team: Team; sessions: number; net: number }[] {
    const out: { npcId: string; team: Team; sessions: number; net: number }[] = [];
    const now = this.now();
    tx(this.db, () => {
      for (const r of this.rows(code)) {
        if (r.status !== 'active' || !r.table_id) continue;
        if (LIVE_SEATS.has(`${code}:${r.npc_id}`)) continue;
        const due = Math.floor((now - r.last_run) / SESSION_MS);
        if (due <= 0) continue;
        const t = teammateById(r.npc_id);
        const def = tableById(r.table_id);
        if (!t || !def) continue;
        let bankroll = r.bankroll, loan = r.loan, net = 0, rounds = 0;
        const n = Math.min(due, MAX_CATCH_UP);
        for (let i = 0; i < n; i++) {
          if (bankroll < Math.max(1, def.minBet)) {
            bankroll += TEAMMATE_LOAN;
            loan += TEAMMATE_LOAN;
          }
          const s = playSession(t, def.game, bankroll, { minBet: def.minBet, maxBet: def.maxBet }, rand);
          if (!s) break;
          bankroll += s.net;
          net += s.net;
          rounds += s.rounds;
        }
        this.db.prepare('UPDATE teammates SET bankroll = ?, loan = ?, sessions = sessions + ?, last_run = ? WHERE club_code = ? AND season = ? AND npc_id = ?')
          .run(bankroll, loan, n, r.last_run + due * SESSION_MS, code, r.season, r.npc_id);
        this.db.prepare('INSERT INTO teammate_log (club_code, season, npc_id, team, table_id, sessions, rounds, net, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(code, r.season, r.npc_id, r.team, r.table_id, n, rounds, net, now);
        out.push({ npcId: r.npc_id, team: r.team, sessions: n, net });
      }
    });
    return out;
  }

  // ---- live poker seats -------------------------------------------------------------------------

  /**
   * Teammates who can take a bot seat at a poker table: on the right team, with a buy-in's worth of
   * chips, not already in a live seat. Those sent to this table come first, then anyone on the bench.
   */
  liveCandidates(code: string, team: Team, tableId: string, minBuyIn: number): { npcId: string; bankroll: number }[] {
    return this.rows(code)
      .filter((r) => r.status === 'active' && r.team === team && (r.table_id === tableId || r.table_id === null) && r.bankroll - r.loan >= minBuyIn && !LIVE_SEATS.has(`${code}:${r.npc_id}`))
      .sort((a, b) => Number(b.table_id === tableId) - Number(a.table_id === tableId))
      .map((r) => ({ npcId: r.npc_id, bankroll: r.bankroll - r.loan }));
  }

  /** A teammate stood up from a live poker seat: their result goes on their bankroll and the team's books. */
  settleLive(code: string, npcId: string, tableId: string, net: number, hands: number): void {
    LIVE_SEATS.delete(`${code}:${npcId}`);
    const r = this.rows(code).find((x) => x.npc_id === npcId);
    if (!r) return;
    tx(this.db, () => {
      this.db.prepare('UPDATE teammates SET bankroll = MAX(0, bankroll + ?) WHERE club_code = ? AND season = ? AND npc_id = ?').run(net, code, r.season, npcId);
      this.db.prepare('INSERT INTO teammate_log (club_code, season, npc_id, team, table_id, sessions, rounds, net, at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
        .run(code, r.season, npcId, r.team, tableId, hands, net, this.now());
    });
  }

  // ---- money between players and teammates -----------------------------------------------------

  /** Open asks this month (lapsed ones are closed on the way). */
  asks(code: string): Ask[] {
    const season = this.ledger.club(code)!.season;
    this.db.prepare("UPDATE teammate_asks SET status = 'lapsed', resolved_at = ? WHERE club_code = ? AND status = 'open' AND created_at < ?").run(this.now(), code, this.now() - ASK_OPEN_MS);
    return (this.db.prepare("SELECT id, npc_id, team, bankroll, table_id, created_at FROM teammate_asks WHERE club_code = ? AND season = ? AND status = 'open' ORDER BY created_at").all(code, season) as { id: string; npc_id: string; team: Team; bankroll: number; table_id: string | null; created_at: number }[])
      .map((r) => ({ id: r.id, npcId: r.npc_id, team: r.team, bankroll: r.bankroll, tableId: r.table_id, at: r.created_at }));
  }

  /**
   * After sessions: teammates who are back on their feet pay their lenders (plus a thank-you), and
   * teammates running low ask their team for a loan. Returns what happened, for toasts and voices.
   */
  money(code: string): { asked: Ask[]; repaid: Repaid[] } {
    const asked: Ask[] = [];
    const repaid: Repaid[] = [];
    const club = this.ledger.club(code)!;
    tx(this.db, () => {
      const open = this.asks(code);
      for (const r of this.rows(code)) {
        if (r.status !== 'active') continue;
        // Pay back the oldest loan first, once they can do it and still have their starting bankroll.
        for (const iou of this.db.prepare("SELECT id, lender_id, amount FROM teammate_asks WHERE club_code = ? AND season = ? AND npc_id = ? AND status = 'lent' ORDER BY resolved_at").all(code, club.season, r.npc_id) as { id: string; lender_id: string; amount: number }[]) {
          const thanks = Math.max(1, Math.round(iou.amount * THANKS_SHARE));
          const cur = this.rows(code).find((x) => x.npc_id === r.npc_id)!;
          if (cur.bankroll - cur.loan - cur.owed - thanks < SEASON_BANKROLL) break;
          if (!this.ledger.repayFromTeammate(iou.lender_id, iou.amount + thanks, `ask:${iou.id}`)) continue;
          this.db.prepare('UPDATE teammates SET bankroll = bankroll - ?, owed = owed - ? WHERE club_code = ? AND season = ? AND npc_id = ?').run(iou.amount + thanks, iou.amount, code, club.season, r.npc_id);
          this.db.prepare("UPDATE teammate_asks SET status = 'repaid', repaid = ?, repaid_at = ? WHERE id = ?").run(iou.amount + thanks, this.now(), iou.id);
          repaid.push({ askId: iou.id, npcId: r.npc_id, playerId: iou.lender_id, amount: iou.amount, thanks });
        }
        // Running low: ask the team (only if there's a real player on it to ask).
        const cur = this.rows(code).find((x) => x.npc_id === r.npc_id)!;
        if (cur.bankroll >= ASK_BELOW || open.some((a) => a.npcId === r.npc_id)) continue;
        if (!this.ledger.players(code).some((p) => p.team === r.team && p.status === 'active')) continue;
        const last = this.db.prepare('SELECT MAX(created_at) AS t FROM teammate_asks WHERE club_code = ? AND season = ? AND npc_id = ?').get(code, club.season, r.npc_id) as { t: number | null };
        if (last.t && this.now() - last.t < ASK_EVERY_MS) continue;
        const ask: Ask = { id: randomUUID(), npcId: r.npc_id, team: r.team, bankroll: cur.bankroll, tableId: cur.table_id, at: this.now() };
        this.db.prepare('INSERT INTO teammate_asks (id, club_code, season, npc_id, team, bankroll, table_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(ask.id, code, club.season, ask.npcId, ask.team, ask.bankroll, ask.tableId, ask.at);
        asked.push(ask);
      }
    });
    return { asked, repaid };
  }

  /** A player answers an ask: lend one of the offered amounts, or 0 to say no. */
  answer(code: string, playerId: string, askId: string, amount: number): string | null {
    const p = this.ledger.player(playerId);
    const ask = this.asks(code).find((a) => a.id === askId);
    if (!ask) return 'That ask has already been answered.';
    if (p?.team !== ask.team) return 'Only their own team can answer.';
    try {
      return this.answerInside(code, playerId, askId, amount, ask);
    } catch (e) {
      if (e instanceof LendRefused) return e.message;
      throw e;
    }
  }

  private answerInside(code: string, playerId: string, askId: string, amount: number, ask: Ask): string | null {
    return tx(this.db, () => {
      if (!amount) {
        this.db.prepare("UPDATE teammate_asks SET status = 'declined', lender_id = ?, resolved_at = ? WHERE id = ? AND status = 'open'").run(playerId, this.now(), askId);
        return null;
      }
      if (!LEND_AMOUNTS.includes(amount)) return 'Lend 500 or 1,000.';
      const claim = this.db.prepare("UPDATE teammate_asks SET status = 'lent', lender_id = ?, amount = ?, resolved_at = ? WHERE id = ? AND status = 'open'").run(playerId, amount, this.now(), askId);
      if (Number(claim.changes) !== 1) return 'That ask has already been answered.';
      if (!this.ledger.lendToTeammate(playerId, amount, `ask:${askId}`)) throw new LendRefused('Not enough chips in your wallet.');
      this.db.prepare('UPDATE teammates SET bankroll = bankroll + ?, owed = owed + ? WHERE club_code = ? AND season = ? AND npc_id = ?').run(amount, amount, code, this.ledger.club(code)!.season, ask.npcId);
      return null;
    });
  }

  /** The roster as the client sees it. */
  view(code: string): TeammateView[] {
    const season = this.ledger.club(code)!.season;
    const recent = this.db.prepare('SELECT npc_id, table_id, sessions, net, at FROM teammate_log WHERE club_code = ? AND season = ? ORDER BY id DESC LIMIT 200').all(code, season) as { npc_id: string; table_id: string; sessions: number; net: number; at: number }[];
    return this.rows(code).map((r) => {
      const t = teammateById(r.npc_id)!;
      const def = r.table_id ? tableById(r.table_id) : null;
      const last = recent.find((x) => x.npc_id === r.npc_id) ?? null;
      return {
        id: r.npc_id, team: r.team, status: r.status, tableId: r.table_id, bankroll: r.bankroll, loan: r.loan, owed: r.owed, sessions: r.sessions,
        net: r.bankroll - r.loan - r.owed - SEASON_BANKROLL,
        fit: def ? expectedReturn(t, def.game) : null,
        draftedBy: r.drafted_by ? this.ledger.player(r.drafted_by)?.name ?? null : null,
        last: last ? { tableId: last.table_id, sessions: last.sessions, net: last.net, at: last.at } : null,
        nextAt: r.table_id && r.status === 'active' ? r.last_run + SESSION_MS : null,
      };
    });
  }
}

/** Thrown inside a transaction to roll a loan back (the wallet was short). */
export class LendRefused extends Error {}
