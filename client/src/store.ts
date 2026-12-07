/** Client-side mirror of server state, plus tiny DOM helpers. The server is the source of truth. */
import type { BjTableView, ClubInfo, FloorPlayer, GameView, LeaderRow, PlayerSelf, RlTableView, S2C, TableSummary, TeamBoard, Jackpot, SeasonHistory } from '../../shared/src/protocol.js';
import type { GearView } from '../../shared/src/gear.js';
import type { PlayerProfile } from '../../shared/src/analytics.js';

type Key = 'you' | 'club' | 'players' | 'pos' | 'tables' | 'leaderboard' | 'bj' | 'rl' | 'game' | 'teams' | 'profile' | 'status' | 'jackpot' | 'streak' | 'history' | 'gear' | 'milestone';

export const store = {
  you: null as PlayerSelf | null,
  club: null as ClubInfo | null,
  players: [] as FloorPlayer[],
  tables: new Map<string, TableSummary>(),
  leaderboard: [] as LeaderRow[],
  bj: new Map<string, BjTableView>(),
  rl: new Map<string, RlTableView>(),
  games: new Map<string, GameView>(),
  teams: null as TeamBoard | null,
  jackpot: null as Jackpot | null,
  profile: null as PlayerProfile | null,
  /** The club's finished seasons (asked for when the History tab opens). */
  history: null as SeasonHistory[] | null,
  /** Milestones & gear (asked for when that screen opens). */
  gear: null as GearView | null,
  /** Local receive time for server countdowns (msLeft is relative). */
  received: new Map<string, number>(),
  status: 'closed' as 'connecting' | 'open' | 'closed',
  listeners: new Map<Key, Set<(arg?: unknown) => void>>(),

  on(key: Key, fn: (arg?: unknown) => void): () => void {
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key)!.add(fn);
    return () => this.listeners.get(key)!.delete(fn);
  },

  emit(key: Key, arg?: unknown): void {
    for (const fn of this.listeners.get(key) ?? []) fn(arg);
  },

  apply(msg: S2C): void {
    switch (msg.t) {
      case 'welcome':
        this.you = msg.you;
        this.club = msg.club;
        this.players = msg.players;
        this.tables = new Map(msg.tables.map((t) => [t.id, t]));
        this.leaderboard = msg.leaderboard;
        (['you', 'club', 'players', 'tables', 'leaderboard'] as Key[]).forEach((k) => this.emit(k));
        break;
      case 'you':
        this.you = msg.you;
        this.emit('you');
        break;
      case 'club':
        this.club = msg.club;
        this.emit('club');
        break;
      case 'players':
        this.players = msg.players;
        this.emit('players');
        break;
      case 'pos': {
        const p = this.players.find((x) => x.id === msg.id);
        if (p) {
          p.x = msg.x;
          p.y = msg.y;
        }
        this.emit('pos', msg);
        break;
      }
      case 'tables':
        this.tables = new Map(msg.tables.map((t) => [t.id, t]));
        this.emit('tables');
        break;
      case 'leaderboard':
        this.leaderboard = msg.rows;
        this.emit('leaderboard');
        break;
      case 'bj':
        this.bj.set(msg.state.tableId, msg.state);
        this.received.set(msg.state.tableId, performance.now());
        this.emit('bj', msg.state.tableId);
        break;
      case 'teams':
        this.teams = msg.board;
        this.emit('teams');
        break;
      case 'jackpot':
        this.jackpot = msg.jackpot;
        this.emit('jackpot');
        break;
      case 'streak':
        this.emit('streak', msg);
        break;
      case 'profile':
        this.profile = msg.profile;
        this.emit('profile');
        break;
      case 'history':
        this.history = msg.seasons;
        this.emit('history');
        break;
      case 'gear':
        this.gear = msg.view;
        this.emit('gear');
        break;
      case 'milestone':
        this.emit('milestone', msg);
        break;
      case 'table':
        this.games.set(msg.state.tableId, msg.state);
        this.received.set(msg.state.tableId, performance.now());
        this.emit('game', msg.state.tableId);
        break;
      case 'rl':
        this.rl.set(msg.state.tableId, msg.state);
        this.received.set(msg.state.tableId, performance.now());
        this.emit('rl', msg.state.tableId);
        break;
    }
  },

  /** Milliseconds left on a table's countdown, adjusted for time since it arrived. */
  msLeft(tableId: string, msLeft: number | null): number | null {
    if (msLeft == null) return null;
    const at = this.received.get(tableId) ?? performance.now();
    return Math.max(0, msLeft - (performance.now() - at));
  },
};

type Child = Node | string | number | null | undefined | false;

/** Minimal element builder: h('button.primary', { onclick }, 'Go'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}` | `${K}#${string}`,
  attrs: Record<string, unknown> | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split('.');
  const [tag, id] = tagAndId.split('#');
  const el = document.createElement(tag as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') (el as unknown as Record<string, unknown>)[k] = v;
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export function toast(text: string, tone: 'info' | 'win' | 'loss' | 'warn' = 'info'): void {
  const box = document.getElementById('toasts')!;
  const t = h('div.toast', { class: `toast-${tone}`, role: tone === 'warn' || tone === 'loss' ? 'alert' : 'status' }, text);
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
  while (box.children.length > 4) box.firstElementChild?.remove();
}

export const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
