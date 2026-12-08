/** One club's live state: connections, floor positions, seating and tables. */
import { League, type Ask, type Repaid } from './league.js';
import { teammateById } from '../../shared/src/teammates.js';
import type { WebSocket } from 'ws';
import { FLOOR, inBounds, isBlocked, nearestFree, seatTile, standTile } from '../../shared/src/floor.js';
import { LEAGUE, TABLES, tableById } from '../../shared/src/config.js';
import { fmt } from '../../shared/src/chips.js';
import type { C2S, ClubInfo, FloorPlayer, PlayerSelf, S2C, TeamBoard } from '../../shared/src/protocol.js';
import type { Ledger, SeasonRow, SettleEvents } from './ledger.js';
import { seasonEndsAt, seasonLabel } from '../../shared/src/season.js';
import { moodFor, type Mood } from '../../shared/src/mood.js';
import { defaultAvatar, isAvatar, type AvatarId } from '../../shared/src/avatars.js';
import { buildHistory, buildProfile } from './stats.js';
import { checkMilestones, gearView, luckOf, trainLuck } from './milestones.js';
import { GEAR } from '../../shared/src/gear.js';
import { BlackjackTable } from './tables/blackjackTable.js';
import { RouletteTable } from './tables/rouletteTable.js';
import { BaccaratTable } from './tables/baccaratTable.js';
import { PaiGowTable } from './tables/paiGowTable.js';
import { StudTable } from './tables/studTable.js';
import { HoldemTable } from './tables/holdemTable.js';
import { CrapsTable, SicBoTable } from './tables/diceTables.js';
import { KenoTable, WheelTable } from './tables/drawTables.js';
import { BingoTable } from './tables/bingoTable.js';
import { RedDogTable } from './tables/redDogTable.js';
import { SlotTable } from './tables/slotTable.js';
import { WarTable } from './tables/warTable.js';
import { VideoPokerTable } from './tables/videoPokerTable.js';
import type { GameTable } from './tables/types.js';

export class ClubRuntime {
  private conns = new Map<string, WebSocket>();
  private pos = new Map<string, { x: number; y: number }>();
  /** Mood each player last had on the floor, so a change in fortunes re-broadcasts their walk. */
  private moods = new Map<string, Mood>();
  private seats = new Map<string, { tableId: string; seat: number }>();
  private watching = new Map<string, string | null>();
  private bj = new Map<string, BlackjackTable>();
  private games = new Map<string, GameTable>();
  private rl = new Map<string, RouletteTable>();
  private summaryTimer: NodeJS.Timeout | null = null;

  readonly league: League;

  constructor(readonly code: string, readonly ledger: Ledger) {
    this.league = new League(ledger);
    this.buildTables();
  }

  /** Red vs Blue: legacy totals, this month's race and both rosters. */
  teamBoard(): TeamBoard {
    const m = this.ledger.teamSeason(this.code);
    return { ...this.ledger.teamBoard(this.code), month: { ...m, winner: this.ledger.club(this.code)!.winner_team, goal: LEAGUE.goal }, roster: this.league.view(this.code), asks: this.league.asks(this.code) };
  }

  /** After teammates play or a settlement: the first team to the goal (a million combined) wins the month. */
  checkTeamBillion(): void {
    const team = this.ledger.checkTeamBillion(this.code);
    if (team) this.broadcast({ t: 'toast', text: `🏆 Team ${team === 'red' ? 'Red' : 'Blue'} is worth a million combined. They win the month!`, tone: 'win' });
  }

  /** A teammate's numbers changed outside the minute timer (stood up from a live poker seat). */
  teamsChanged(): void {
    this.broadcast({ t: 'teams', board: this.teamBoard() });
  }

  /** Teammates played sessions (from the server's minute timer). */
  teammatesPlayed(results: { npcId: string; sessions: number; net: number }[], money?: { asked: Ask[]; repaid: Repaid[] }): void {
    for (const r of money?.repaid ?? []) {
      const t = teammateById(r.npcId);
      this.toastPlayer(r.playerId, `${t?.name ?? 'Your teammate'} paid you back ${fmt(r.amount)} plus ${fmt(r.thanks)} for trusting them.`, 'win');
      this.refreshPlayer(r.playerId);
    }
    if (!results.length && !money?.asked.length && !money?.repaid.length) return;
    this.checkTeamBillion();
    this.broadcast({ t: 'teams', board: this.teamBoard() });
  }

  private buildTables(): void {
    this.bj.clear();
    this.rl.clear();
    this.games.clear();
    for (const def of TABLES) {
      if (!def.playable) continue;
      if (def.game === 'blackjack') this.bj.set(def.id, new BlackjackTable(def, this));
      if (def.game === 'roulette') this.rl.set(def.id, new RouletteTable(def, this));
      if (def.game === 'caribbean' || def.game === 'three-card' || def.game === 'three-card-draw') this.games.set(def.id, new StudTable(def, this));
      if (def.game === 'casino-war') this.games.set(def.id, new WarTable(def, this));
      if (def.game === 'jacks-or-better') this.games.set(def.id, new VideoPokerTable(def, this));
      if (def.game === 'baccarat') this.games.set(def.id, new BaccaratTable(def, this));
      if (def.game === 'pai-gow') this.games.set(def.id, new PaiGowTable(def, this));
      if (def.poker) this.games.set(def.id, new HoldemTable(def, this));
      if (def.game === 'slots') this.games.set(def.id, new SlotTable(def, this));
      if (def.game === 'craps') this.games.set(def.id, new CrapsTable(def, this));
      if (def.game === 'sic-bo') this.games.set(def.id, new SicBoTable(def, this));
      if (def.game === 'big-six') this.games.set(def.id, new WheelTable(def, this));
      if (def.game === 'keno') this.games.set(def.id, new KenoTable(def, this));
      if (def.game === 'bingo') this.games.set(def.id, new BingoTable(def, this));
      if (def.game === 'red-dog') this.games.set(def.id, new RedDogTable(def, this));
    }
  }

  get online(): number {
    return this.conns.size;
  }

  // ---- connection lifecycle ----------------------------------------------------------------

  attach(pid: string, ws: WebSocket, token: string): void {
    const old = this.conns.get(pid);
    if (old && old !== ws) {
      this.sendTo(old, { t: 'error', text: 'Signed in on another tab or device.', fatal: true, code: 'replaced' });
      old.close();
    }
    this.conns.set(pid, ws);
    const p = this.ledger.player(pid)!;
    // A spot saved on a table or off the floor (older builds stood you up there) moves to open floor.
    if (!this.pos.has(pid)) this.pos.set(pid, this.seats.has(pid) || (inBounds(p.x, p.y) && !isBlocked(p.x, p.y)) ? { x: p.x, y: p.y } : nearestFree(p.x, p.y));
    this.sendTo(ws, {
      t: 'welcome',
      token,
      you: this.self(pid),
      club: this.clubInfo(),
      players: this.floorPlayers(),
      tables: this.summaries(),
      leaderboard: this.leaderboard(),
    });
    this.sendTo(ws, { t: 'teams', board: this.teamBoard() });
    this.sendTo(ws, { t: 'jackpot', jackpot: this.jackpotView() });
    // Reconnecting mid-hand: show the table straight away.
    const seat = this.seats.get(pid);
    if (seat) this.watch(pid, seat.tableId);
    this.broadcast({ t: 'players', players: this.floorPlayers() });
  }

  detach(pid: string, ws: WebSocket): void {
    if (this.conns.get(pid) !== ws) return;
    this.conns.delete(pid);
    const p = this.pos.get(pid);
    if (p && !this.seats.has(pid)) this.ledger.savePosition(pid, p.x, p.y);
    const w = this.watching.get(pid);
    if (w && this.rl.has(w)) this.rl.get(w)!.leave(pid);
    if (w) this.games.get(w)?.part?.(pid);
    this.watching.delete(pid);
    this.broadcast({ t: 'players', players: this.floorPlayers() });
  }

  handle(pid: string, msg: C2S): void {
    const err = (text: string | null) => {
      if (text) this.send(pid, { t: 'error', text });
    };
    switch (msg.t) {
      case 'move': {
        if (this.seats.has(pid)) return;
        const x = Number(msg.x), y = Number(msg.y);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !inBounds(x, y)) return;
        // Walking clips table corners between tiles: keep the nearest open tile rather than dropping the
        // step, so the server's copy of your position never falls behind where you really are.
        const at = isBlocked(x, y) ? nearestFree(x, y) : { x, y };
        this.pos.set(pid, at);
        this.broadcast({ t: 'pos', id: pid, x: at.x, y: at.y }, pid);
        return;
      }
      case 'watch':
        return this.watch(pid, msg.tableId);
      case 'bj.sit': {
        const t = this.bj.get(msg.tableId);
        if (!t) return err('That table isn’t open yet.');
        return err(t.sit(pid));
      }
      case 'bj.leave': {
        const s = this.seats.get(pid);
        if (s) this.bj.get(s.tableId)?.leave(pid);
        return;
      }
      case 'bj.bet':
      case 'bj.deal':
      case 'bj.act': {
        const t = this.myBj(pid);
        if (!t) return err('Take a seat first.');
        if (msg.t === 'bj.bet') return err(t.bet(pid, Number(msg.amount)));
        if (msg.t === 'bj.deal') return err(t.readyUp(pid));
        if (!['hit', 'stand', 'double', 'split'].includes(msg.action)) return;
        return err(t.act(pid, msg.action));
      }
      case 'rl.bet': {
        const tableId = this.watching.get(pid);
        const t = tableId ? this.rl.get(tableId) : undefined;
        if (!t) return err('Open the roulette table first.');
        return err(t.bet(pid, String(msg.kind), Array.isArray(msg.numbers) ? msg.numbers : [], Number(msg.amount)));
      }
      case 'rl.clear': {
        const tableId = this.watching.get(pid);
        const t = tableId ? this.rl.get(tableId) : undefined;
        return err(t ? t.clear(pid) : null);
      }
      case 'rl.spin': {
        const tableId = this.watching.get(pid);
        const t = tableId ? this.rl.get(tableId) : undefined;
        return err(t ? t.spinNow(pid) : 'Open the roulette table first.');
      }
      case 'sit': {
        const g = this.games.get(msg.tableId);
        if (g?.sit) return err(g.sit(pid));
        const b = this.bj.get(msg.tableId);
        if (b) return err(b.sit(pid));
        return err('That table isn’t open yet.');
      }
      case 'unsit': {
        const s = this.seats.get(pid);
        if (!s) {
          for (const g of this.games.values()) g.leave?.(pid); // e.g. waiting for a bot's poker seat
          return;
        }
        if (this.bj.has(s.tableId)) this.bj.get(s.tableId)!.leave(pid);
        else this.games.get(s.tableId)?.leave?.(pid);
        return;
      }
      case 'game': {
        const g = this.games.get(String(msg.tableId));
        if (!g) return err('That table isn’t open yet.');
        const seatedHere = this.seats.get(pid)?.tableId === g.def.id;
        if (g.sit && !seatedHere) return err('Take a seat first.');
        if (g.join && this.watching.get(pid) !== g.def.id) return err('Open the table first.');
        return err(g.handle(pid, msg));
      }
      case 'avatar': {
        if (!isAvatar(msg.avatar) || !this.ledger.setAvatar(pid, msg.avatar)) return err('Pick one of the players shown.');
        this.send(pid, { t: 'you', you: this.self(pid) });
        this.broadcast({ t: 'players', players: this.floorPlayers() });
        return;
      }
      case 'team.draft': {
        const e = this.league.draft(this.code, pid, String(msg.npcId));
        if (e) return err(e);
        const t = teammateById(String(msg.npcId))!;
        this.broadcast({ t: 'toast', text: `${this.nameOf(pid)} drafted ${t.name} for Team ${t.team === 'red' ? 'Red' : 'Blue'}.`, tone: 'info' });
        this.broadcast({ t: 'teams', board: this.teamBoard() });
        return;
      }
      case 'team.lend': {
        const e = this.league.answer(this.code, pid, String(msg.askId), Number(msg.amount) || 0);
        if (e) return err(e);
        this.refreshPlayer(pid);
        this.broadcast({ t: 'teams', board: this.teamBoard() });
        return;
      }
      case 'team.assign': {
        const e = this.league.assign(this.code, pid, String(msg.npcId), msg.tableId ? String(msg.tableId) : null);
        if (e) return err(e);
        this.broadcast({ t: 'teams', board: this.teamBoard() });
        return;
      }
      case 'team': {
        if (msg.team !== 'red' && msg.team !== 'blue') return err('Pick Red or Blue.');
        if (!this.ledger.setTeam(pid, msg.team)) return err('Your side is already chosen for good.');
        const bumped = this.league.makeRoom(this.code, msg.team);
        if (bumped) this.broadcast({ t: 'toast', text: `${this.nameOf(pid)} joins Team ${msg.team === 'red' ? 'Red' : 'Blue'} and takes ${teammateById(bumped)?.name ?? 'a teammate'}’s spot. Their results still count.`, tone: 'info' });
        this.toastPlayer(pid, `Welcome to Team ${msg.team === 'red' ? 'Red' : 'Blue'}. Every chip you win counts for your side.`, 'win');
        this.refreshPlayer(pid);
        this.broadcast({ t: 'players', players: this.floorPlayers() });
        this.broadcast({ t: 'leaderboard', rows: this.leaderboard() });
        this.broadcast({ t: 'teams', board: this.teamBoard() });
        return;
      }
      case 'profile': {
        const target = this.ledger.player(String(msg.playerId));
        if (!target || target.club_code !== this.code) return err('That player isn’t in your club.');
        const scope = msg.scope === 'all' ? 'all' : typeof msg.scope === 'number' && Number.isInteger(msg.scope) ? msg.scope : 'season';
        const profile = buildProfile(this.ledger, target.id, scope);
        if (profile) this.send(pid, { t: 'profile', profile });
        return;
      }
      case 'gear': {
        this.milestones(pid, true);
        this.send(pid, { t: 'gear', view: gearView(this.ledger, pid) });
        return;
      }
      case 'gear.train': {
        const e = trainLuck(this.ledger, pid);
        if (e) return err(e);
        this.send(pid, { t: 'gear', view: gearView(this.ledger, pid) });
        this.refreshPlayer(pid);
        return;
      }
      case 'history': {
        this.send(pid, { t: 'history', seasons: buildHistory(this.ledger, this.code) });
        return;
      }
      case 'loan.take': {
        if (!this.ledger.takeLoan(pid)) return err('The house can’t front you right now.');
        const owed = this.ledger.player(pid)!.loan;
        this.toastPlayer(pid, `The house fronts you ${fmt(LEAGUE.loan.amount)} chips. You owe ${fmt(owed)}. Whatever’s unpaid at month’s end comes off Team ${this.ledger.player(pid)!.team === 'blue' ? 'Blue' : 'Red'}’s legacy.`, 'warn');
        this.refreshPlayer(pid);
        this.broadcast({ t: 'leaderboard', rows: this.leaderboard() });
        this.broadcastMoodChanges();
        return;
      }
      case 'loan.repay': {
        const res = this.ledger.repayLoan(pid, Number(msg.amount));
        if (!res.ok) return err(res.error);
        const left = this.ledger.player(pid)!.loan;
        this.toastPlayer(pid, left ? `Repaid ${fmt(res.repaid)}. You still owe ${fmt(left)}.` : `Loan repaid in full (${fmt(res.repaid)}). You’re debt-free.`, 'win');
        this.refreshPlayer(pid);
        this.broadcast({ t: 'leaderboard', rows: this.leaderboard() });
        this.broadcastMoodChanges();
        return;
      }
      case 'ping':
        return this.send(pid, { t: 'pong' });
    }
  }

  private myBj(pid: string): BlackjackTable | undefined {
    const s = this.seats.get(pid);
    return s ? this.bj.get(s.tableId) : undefined;
  }

  private watch(pid: string, tableId: string | null): void {
    const prev = this.watching.get(pid);
    if (prev && prev !== tableId && this.rl.has(prev)) this.rl.get(prev)!.leave(pid);
    if (prev && prev !== tableId) this.games.get(prev)?.part?.(pid);
    this.watching.set(pid, tableId);
    if (!tableId) return;
    const g = this.games.get(tableId);
    if (this.rl.has(tableId)) this.rl.get(tableId)!.join(pid);
    else if (g?.join) g.join(pid);
    else this.sendTableView(pid, tableId);
  }

  // ---- seating hooks (called by tables) ----------------------------------------------------

  seatedAt(pid: string): string | null {
    return this.seats.get(pid)?.tableId ?? null;
  }

  onSeated(pid: string, tableId: string, seat: number): void {
    this.seats.set(pid, { tableId, seat });
    this.watching.set(pid, tableId);
    const def = tableById(tableId)!;
    const tile = seatTile(def, seat);
    this.pos.set(pid, tile);
    this.ledger.savePosition(pid, tile.x, tile.y);
    this.broadcast({ t: 'players', players: this.floorPlayers() });
    this.refreshPlayer(pid);
  }

  onUnseated(pid: string): void {
    const s = this.seats.get(pid);
    this.seats.delete(pid);
    if (s) {
      const def = tableById(s.tableId)!;
      const stand = standTile(def);
      this.pos.set(pid, stand);
      this.ledger.savePosition(pid, stand.x, stand.y);
    }
    this.broadcast({ t: 'players', players: this.floorPlayers() });
  }

  // ---- outbound ----------------------------------------------------------------------------

  private sendTo(ws: WebSocket, msg: S2C): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  send(pid: string, msg: S2C): void {
    const ws = this.conns.get(pid);
    if (ws) this.sendTo(ws, msg);
  }

  broadcastToast(text: string, tone: 'info' | 'win' | 'loss' | 'warn'): void {
    this.broadcast({ t: 'toast', text, tone });
  }

  jackpotView() {
    const jp = this.ledger.jackpot(this.code);
    return { amount: jp.amount, hits: jp.hits, lastWinner: jp.lastWinner ? this.nameOf(jp.lastWinner) : null, lastAmount: jp.lastAmount };
  }

  broadcastJackpot(): void {
    this.broadcast({ t: 'jackpot', jackpot: this.jackpotView() });
  }

  broadcast(msg: S2C, except?: string): void {
    const data = JSON.stringify(msg);
    for (const [pid, ws] of this.conns) if (pid !== except && ws.readyState === ws.OPEN) ws.send(data);
  }

  private sendTableView(pid: string, tableId: string): void {
    const b = this.bj.get(tableId);
    if (b) return this.send(pid, { t: 'bj', state: b.view(pid) });
    const g = this.games.get(tableId);
    if (g) return this.send(pid, { t: 'table', state: g.view(pid) });
    const r = this.rl.get(tableId);
    if (r) return this.send(pid, { t: 'rl', state: r.view(pid) });
  }

  /** Send a table's state to everyone looking at it, and refresh floor summaries soon. */
  pushTable(tableId: string): void {
    for (const pid of this.conns.keys()) {
      if (this.watching.get(pid) === tableId || this.seats.get(pid)?.tableId === tableId) this.sendTableView(pid, tableId);
    }
    if (!this.summaryTimer) {
      this.summaryTimer = setTimeout(() => {
        this.summaryTimer = null;
        this.broadcast({ t: 'tables', tables: this.summaries() });
      }, 200);
    }
  }

  toastPlayer(pid: string, text: string, tone: 'info' | 'win' | 'loss' | 'warn'): void {
    this.send(pid, { t: 'toast', text, tone });
  }

  toastTable(tableId: string, text: string, tone: 'info' | 'win' | 'loss' | 'warn'): void {
    for (const pid of this.conns.keys()) if (this.watching.get(pid) === tableId) this.toastPlayer(pid, text, tone);
  }

  private milestoneAt = new Map<string, number>();
  /** New milestones (at most a check every 15 seconds a player): skill points, gear, and the news. */
  milestones(pid: string, force = false): void {
    if (pid.startsWith('bot:')) return;
    const at = this.milestoneAt.get(pid) ?? 0;
    if (!force && Date.now() - at < 15_000) return;
    this.milestoneAt.set(pid, Date.now());
    for (const m of checkMilestones(this.ledger, pid)) {
      const gear = m.gear ? GEAR.find((g) => g.id === m.gear)! : null;
      this.send(pid, { t: 'milestone', label: m.label, points: m.points, gear: gear?.name ?? null });
      this.toastPlayer(pid, `🏅 Milestone: ${m.label} — +${m.points} skill point${m.points > 1 ? 's' : ''}${gear ? ` and the ${gear.name} (+${gear.luck} Luck)` : ''}.`, 'win');
      if (gear) this.broadcast({ t: 'toast', text: `${this.nameOf(pid)} earned the ${gear.name}.`, tone: 'info' }, pid);
    }
  }

  refreshPlayer(pid: string): void {
    this.send(pid, { t: 'you', you: this.self(pid) });
  }

  /** After any settlement: balances, leaderboard, eliminations, and the million finish. */
  afterSettlement(ev: SettleEvents): void {
    if (!ev.settled) return;
    for (const pid of ev.players) this.milestones(pid);
    for (const pid of ev.players) this.refreshPlayer(pid);
    this.broadcast({ t: 'leaderboard', rows: this.leaderboard() });
    this.checkTeamBillion();
    this.broadcast({ t: 'teams', board: this.teamBoard() });
    for (const s of ev.streaks ?? []) {
      const p = this.ledger.player(s.playerId);
      this.broadcast({ t: 'streak', playerId: s.playerId, name: p?.name ?? '?', team: p?.team ?? null, streak: s.streak });
      this.broadcast({ t: 'toast', text: `🔥 ${this.nameOf(s.playerId)} is on fire: ${s.streak} wins in a row!`, tone: 'info' }, s.playerId);
    }
    for (const pid of ev.loaned) {
      this.broadcast({ t: 'toast', text: `${this.nameOf(pid)} went bust and took the house loan.`, tone: 'warn' }, pid);
      this.toastPlayer(pid, `You’re out of chips — the house fronts you a ${fmt(LEAGUE.loan.amount)}-chip loan. Repay it from the menu before the month ends, or it comes off your team’s legacy.`, 'warn');
    }
    for (const pid of ev.eliminated) {
      this.broadcast({ t: 'toast', text: `${this.nameOf(pid)} busted again. Their run is over — they’re spectating now.`, tone: 'warn' }, pid);
      this.toastPlayer(pid, 'You busted with no loan left. This season’s run is over — you can still walk the floor and watch.', 'loss');
    }
    if (ev.winner) {
      this.broadcast({ t: 'club', club: this.clubInfo() });
      this.broadcast({ t: 'toast', text: `💰 ${this.nameOf(ev.winner)} is the first to ${fmt(LEAGUE.goal)} chips this season! The season still runs to month end — most money wins.`, tone: 'win' });
    }
    if (ev.winner) for (const p of this.ledger.players(this.code)) if (p.loan > 0) this.refreshPlayer(p.id);
    if (ev.eliminated.length || ev.loaned.length) this.broadcast({ t: 'players', players: this.floorPlayers() });
    else this.broadcastMoodChanges();
  }

  /** Re-send the floor if anyone's fortunes changed how they walk. */
  broadcastMoodChanges(): void {
    const changed = this.ledger.players(this.code).some((p) => this.moods.get(p.id) !== moodFor(this.ledger.bankroll(p.id), p.status));
    if (changed) this.broadcast({ t: 'players', players: this.floorPlayers() });
  }

  // ---- views -------------------------------------------------------------------------------

  nameOf(pid: string): string {
    return this.ledger.player(pid)?.name ?? 'Someone';
  }

  avatarOf(p: { id: string; avatar: string | null }): AvatarId {
    return isAvatar(p.avatar) ? p.avatar : defaultAvatar(p.id);
  }

  colorOf(pid: string): number {
    return this.ledger.player(pid)?.color ?? 0xffffff;
  }

  self(pid: string): PlayerSelf {
    const p = this.ledger.player(pid)!;
    const inPlay = this.ledger.inPlay(pid);
    const pos = this.pos.get(pid) ?? { x: p.x, y: p.y };
    return {
      id: p.id, name: p.name, color: p.color, wallet: p.wallet, inPlay, bankroll: p.wallet + inPlay - p.loan,
      loan: p.loan, loansTaken: p.loans_taken, luck: luckOf(this.ledger, pid), skillPoints: p.skill_points ?? 0,
      status: p.status, x: pos.x, y: pos.y, seatedAt: this.seatedAt(pid), team: p.team, avatar: this.avatarOf(p),
    };
  }

  floorPlayers(): FloorPlayer[] {
    return this.ledger.players(this.code).map((p) => {
      const pos = this.pos.get(p.id) ?? { x: p.x, y: p.y };
      const mood = moodFor(this.ledger.bankroll(p.id), p.status);
      this.moods.set(p.id, mood);
      return { id: p.id, name: p.name, color: p.color, x: pos.x, y: pos.y, online: this.conns.has(p.id), status: p.status, seatedAt: this.seatedAt(p.id), team: p.team, mood, avatar: this.avatarOf(p) };
    });
  }

  clubInfo(): ClubInfo {
    const c = this.ledger.club(this.code)!;
    return {
      code: c.code, name: c.name, season: c.season, seasonName: LEAGUE.season.name, goal: LEAGUE.goal,
      seasonLabel: seasonLabel(c.season_key ?? '2026-12'), endsAt: seasonEndsAt(Date.now(), LEAGUE.season.timeZone),
      winner: c.winner_id ? { id: c.winner_id, name: this.nameOf(c.winner_id), at: c.winner_at! } : null,
      champions: this.ledger.seasons(this.code, 6).filter((s) => s.champion_name).map((s) => ({
        season: s.season, label: seasonLabel(s.season_key), name: s.champion_name!, net: s.champion_net ?? 0, id: s.champion_id ?? null, team: s.champion_id ? this.ledger.player(s.champion_id)?.team ?? null : null,
        teamWinner: s.team_winner ?? null, mvp: s.mvp_name ? { name: s.mvp_name, net: s.mvp_net ?? 0, id: s.mvp_id ?? null } : null,
      })),
    };
  }

  leaderboard() {
    return this.ledger.leaderboard(this.code).map((r) => ({ ...r, online: this.conns.has(r.id) }));
  }

  summaries() {
    return [...this.bj.values(), ...this.rl.values(), ...this.games.values()].map((t) => t.summary());
  }

  /** A new month began: tables restart empty, everyone hears who won, balances are already reset. */
  resetSeason(row: SeasonRow): void {
    for (const t of this.bj.values()) t.shutdown();
    for (const t of this.rl.values()) t.shutdown();
    for (const t of this.games.values()) t.shutdown();
    for (const pid of [...this.seats.keys()]) this.onUnseated(pid);
    this.watching.clear();
    this.buildTables();
    const info = this.clubInfo();
    this.broadcast({ t: 'club', club: info });
    this.broadcast({ t: 'tables', tables: this.summaries() });
    this.broadcast({ t: 'players', players: this.floorPlayers() });
    this.broadcast({ t: 'leaderboard', rows: this.leaderboard() });
    for (const pid of this.conns.keys()) this.refreshPlayer(pid);
    const champ = row.champion_name ? `${row.champion_name} wins ${seasonLabel(row.season_key)} with ${fmt(row.champion_net ?? 0)} chips! ` : '';
    const tw = row.team_winner ? `Team ${row.team_winner === 'red' ? 'Red' : 'Blue'} takes the month${row.team_billion ? ' with a million' : ` (${fmt(row.team_winner === 'red' ? row.red_earned ?? 0 : row.blue_earned ?? 0)} earned to ${fmt(row.team_winner === 'red' ? row.blue_earned ?? 0 : row.red_earned ?? 0)})`}. ` : '';
    this.broadcast({ t: 'teams', board: this.teamBoard() });
    const mvp = row.mvp_name ? `MVP: ${row.mvp_name} (${fmt(row.mvp_net ?? 0)}). ` : '';
    this.broadcast({ t: 'toast', text: `🏆 ${tw}${mvp}${champ}Season ${info.season} (${info.seasonLabel}) starts now — everyone is back to ${fmt(LEAGUE.startingBankroll)} chips.`, tone: 'win' });
    // The champion and MVP earn their milestone now.
    for (const id of [row.champion_id, row.mvp_id]) if (id) this.milestones(id, true);
  }

  shutdown(): void {
    for (const t of this.bj.values()) t.shutdown();
    for (const t of this.rl.values()) t.shutdown();
    for (const t of this.games.values()) t.shutdown();
    for (const [pid, p] of this.pos) if (!this.seats.has(pid)) this.ledger.savePosition(pid, p.x, p.y);
  }
}

export const SPAWN = FLOOR.spawn;
