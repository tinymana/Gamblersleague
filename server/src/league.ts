/**
 * The league roster: Red vs Blue, 8 a side. Real players fill their team's spots first; any team member
 * drafts the rest from the team's 16 teammates and assigns them to tables. Each assigned teammate plays a
 * session at their table every few minutes from their own season bankroll; results go to the team.
 * The roster is locked for the month (a league, not a revolving door): the only way off it is a real
 * player joining the team, who takes over the most recent draft pick's spot.
 */
import { randomInt } from 'node:crypto';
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

  /** The roster as the client sees it. */
  view(code: string): TeammateView[] {
    const season = this.ledger.club(code)!.season;
    const recent = this.db.prepare('SELECT npc_id, table_id, sessions, net, at FROM teammate_log WHERE club_code = ? AND season = ? ORDER BY id DESC LIMIT 200').all(code, season) as { npc_id: string; table_id: string; sessions: number; net: number; at: number }[];
    return this.rows(code).map((r) => {
      const t = teammateById(r.npc_id)!;
      const def = r.table_id ? tableById(r.table_id) : null;
      const last = recent.find((x) => x.npc_id === r.npc_id) ?? null;
      return {
        id: r.npc_id, team: r.team, status: r.status, tableId: r.table_id, bankroll: r.bankroll, loan: r.loan, sessions: r.sessions,
        net: r.bankroll - r.loan - SEASON_BANKROLL,
        fit: def ? expectedReturn(t, def.game) : null,
        draftedBy: r.drafted_by ? this.ledger.player(r.drafted_by)?.name ?? null : null,
        last: last ? { tableId: last.table_id, sessions: last.sessions, net: last.net, at: last.at } : null,
        nextAt: r.table_id && r.status === 'active' ? r.last_run + SESSION_MS : null,
      };
    });
  }
}
