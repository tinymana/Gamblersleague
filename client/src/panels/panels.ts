/** Overlay panels: table inspect, blackjack, roulette, leaderboard and the club menu. */
import { gearScreen } from './gear';
import { LUCK_BONUS_PCT, RIVAL, luckAt } from '../../../shared/src/gear.js';
import { teammateById } from '../../../shared/src/teammates.js';
import { videoPokerScreen, warScreen } from './house2';
import { VERSION, buildReport, sendReport } from '../report';
import { stakesLabel } from '../../../shared/src/pokerGames.js';
import { cardEl, chipButton, chipSrc, chipStackEl } from '../assets';
import { h, hex, store, toast } from '../store';
import type { Net } from '../net';
import { feltChoice, setFeltChoice, tableArt, zoneBox, zoneCenter, type FeltChoice } from '../tabletops';
import { loadToken, saveToken } from '../net';
import { FINISHES, finishUnlock, meetsRoom, LEAGUE, rankFor, roomById, tableById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import type { BjAction } from '../../../shared/src/blackjack.js';
import { BET_LABEL, INSIDE_SIZE, OUTSIDE_KINDS, colorOf, payoutMultiple, type InsideKind, type OutsideKind } from '../../../shared/src/roulette.js';
import { RouletteWheel } from './wheel';
import { timeLeft } from '../../../shared/src/season.js';
import { avatarPicker } from '../avatarPicker';
import { holdemScreen } from './poker';
import { slotScreen } from './slots';
import { crapsScreen, kenoScreen, rollButton, sicBoScreen, wheelScreen } from './rail';
import { closeSpinPopup, spinPopup } from './spinPopup';
import { bingoScreen } from './bingo';
import { leagueScreen } from './league';
import { redDogScreen } from './reddog';

/** Open-rail games: walk up and bet, no seat. */
const RAIL_GAMES = new Set<string>(['craps', 'sic-bo', 'big-six', 'keno', 'bingo', 'red-dog']);
import { audio } from '../audio';
import { closeHowTo, openHowTo } from '../howto';
import { CUTSCENE_LIST, playCutscene, type CutsceneId } from '../cutscenes';
import { CUTSCENES_OFF_KEY, cutscenesOff } from '../cutsceneTriggers';
import { BOTS } from '../../../shared/src/pokerBot.js';
import { baccaratScreen, houseUi, paiGowScreen, studScreen, type HouseCtx } from './house';

export type View =
  | { kind: 'inspect' | 'bj' | 'rl' | 'game'; tableId: string }
  | { kind: 'leaderboard'; tab: 'season' | 'teams' | 'league' | 'history' }
  | { kind: 'profile'; playerId: string; scope: 'season' | 'all' | number }
  | { kind: 'team' }
  | { kind: 'menu' }
  | { kind: 'gear' };

/** Which server updates each panel listens to. Anything else (floor walking, other tables) leaves it alone. */
const LISTENS: Record<View['kind'], string[]> = {
  inspect: ['tables', 'you', 'club', 'jackpot'],
  bj: ['bj', 'you', 'club'],
  rl: ['rl', 'you'],
  game: ['game', 'you', 'jackpot'],
  leaderboard: ['leaderboard', 'teams', 'you', 'club', 'players', 'history'],
  profile: ['profile', 'you'],
  team: ['you', 'club', 'teams'],
  menu: ['you', 'club', 'teams'],
  gear: ['gear', 'you'],
};

const SEATED_GAMES = new Set(['blackjack', 'caribbean', 'three-card', 'pai-gow', 'holdem', 'omaha-low', 'follow-the-queen', 'baseball', 'midnight-baseball', 'seven-card-stud', 'omaha-high', 'omaha-hi-lo', 'big-o', 'high-chicago', 'crazy-pineapple', 'double-board', '444', 'five-card-draw', 'dealers-choice', 'casino-war', 'three-card-draw']);

const OUTCOME_TEXT = { blackjack: 'Blackjack!', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' } as const;
const OUTSIDE_ZONE: Record<OutsideKind, string> = {
  red: 'red', black: 'black', odd: 'odd', even: 'even', low: 'low', high: 'high',
  'dozen-1': 'dozen_1', 'dozen-2': 'dozen_2', 'dozen-3': 'dozen_3', 'column-1': 'column_1', 'column-2': 'column_2', 'column-3': 'column_3',
};

/** Wide enough (and landscape) to put a table's controls beside the felt. */
export const PLAY_WIDE = '(min-width: 900px) and (min-aspect-ratio: 5/4)';

export class Panels implements HouseCtx {
  private scrim: HTMLDivElement | null = null;
  private view: View | null = null;
  /** The last table looked at, for Report a problem. */
  private lastTableId: string | null = null;
  private body: HTMLElement | null = null;
  // Local UI state that survives re-renders.
  private bjBet = 0;
  private bjChip = 5;
  private rlChip = 5;
  private rlKind: InsideKind | 'straight' = 'straight';
  private rlSel: number[] = [];
  private seenCards = new Map<string, number>();
  private timerTotals = new Map<string, number>();
  private wheel: RouletteWheel | null = null;
  private raf = 0;

  constructor(readonly net: Net) {
    for (const k of ['bj', 'rl', 'game', 'you', 'tables', 'leaderboard', 'players', 'club', 'teams', 'profile', 'jackpot', 'history', 'gear'] as const) store.on(k, () => {
      if (!this.view || !LISTENS[this.view.kind].includes(k)) return;
      // The League tab ignores floor movement and doesn't redraw while a table menu is open.
      if (this.view.kind === 'leaderboard' && this.view.tab === 'league' && (k === 'players' || document.activeElement?.matches('select.mate-table'))) return;
      this.render(false, true);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // Turning a tablet or resizing the window between one and two columns redraws the table.
    matchMedia(PLAY_WIDE).addEventListener('change', () => { if (this.view) this.render(false, false); });
  }

  isOpen(): boolean {
    return !!this.scrim;
  }

  // ---- open / close ------------------------------------------------------------------------

  openTable(id: string): void {
    document.dispatchEvent(new CustomEvent('gl-open-table', { detail: id }));
    const def = tableById(id);
    if (!def) return;
    if (def.playable && SEATED_GAMES.has(def.game) && store.you?.seatedAt === id) return this.show({ kind: def.game === 'blackjack' ? 'bj' : 'game', tableId: id });
    this.show({ kind: 'inspect', tableId: id });
  }

  openLeaderboard(tab: 'season' | 'teams' | 'league' | 'history' = 'season'): void {
    if (tab === 'history') this.net.send({ t: 'history' });
    this.show({ kind: 'leaderboard', tab });
  }

  openGear(): void {
    store.gear = null;
    this.net.send({ t: 'gear' });
    this.show({ kind: 'gear' });
  }

  openProfile(playerId: string, scope: 'season' | 'all' | number = 'season'): void {
    store.profile = null;
    this.net.send({ t: 'profile', playerId, scope });
    this.show({ kind: 'profile', playerId, scope });
  }

  openTeamPick(): void {
    this.show({ kind: 'team' });
  }

  openMenu(): void {
    this.show({ kind: 'menu' });
  }

  private show(view: View): void {
    closeSpinPopup();
    const prevTable = this.view && 'tableId' in this.view ? this.view.tableId : null;
    if ('tableId' in view) this.lastTableId = view.tableId;
    const nextTable = 'tableId' in view && (view.kind === 'bj' || view.kind === 'rl' || view.kind === 'game') ? view.tableId : null;
    if (prevTable !== nextTable) {
      this.seenCards.clear();
      this.rlSel = [];
      houseUi.ante = 0;
      houseUi.side = 0;
      houseUi.pgAnte = 0;
      houseUi.target = 'ante';
    }
    this.view = view;
    if (!this.scrim) {
      this.scrim = h('div.scrim', { onclick: (e: Event) => e.target === this.scrim && this.close() }) as HTMLDivElement;
      document.body.append(this.scrim);
    }
    if (nextTable) this.net.send({ t: 'watch', tableId: nextTable });
    this.onView?.(this.view);
    this.render(true);
    this.tick();
  }

  close(): void {
    closeHowTo();
    closeSpinPopup();
    if (!this.scrim) return;
    const v = this.view;
    if (v && 'tableId' in v && v.kind !== 'inspect' && store.you?.seatedAt !== v.tableId) this.net.send({ t: 'watch', tableId: null });
    this.scrim.remove();
    this.scrim = null;
    this.view = null;
    this.onView?.(null);
    this.wheel = null;
    cancelAnimationFrame(this.raf);
    (document.querySelector('#floor canvas') as HTMLElement | null)?.focus?.();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.scrim) return;
    if (e.key === 'Escape') return this.close();
    if (document.activeElement instanceof HTMLInputElement) return;
    if (this.view?.kind === 'bj') {
      const map: Record<string, BjAction> = { h: 'hit', s: 'stand', d: 'double', p: 'split' };
      const a = map[e.key.toLowerCase()];
      const st = store.bj.get(this.view.tableId);
      if (a && st?.legal.includes(a)) this.net.send({ t: 'bj.act', action: a });
    }
  }

  // ---- render ------------------------------------------------------------------------------

  private lastSig = '';
  /** Called when the open panel changes (the music follows it). */
  onView: ((view: View | null) => void) | null = null;

  /** `fromStore`: a server update. Local changes (picking a chip, a raise size) always redraw. */
  render(force = false, fromStore = false): void {
    if (!this.scrim || !this.view) return;
    const v = this.view;
    // Seat changes move between inspect and the live table.
    if (v.kind === 'inspect' && store.you?.seatedAt === v.tableId) {
      this.view = { kind: tableById(v.tableId)?.game === 'blackjack' ? 'bj' : 'game', tableId: v.tableId };
      this.net.send({ t: 'watch', tableId: v.tableId });
    }
    // Table screens redraw only when the table or you change. Floor movement, leaderboards and
    // timer ticks would otherwise rebuild the buttons under a player's finger and eat the tap.
    if (this.view.kind === 'game') {
      const st = store.games.get(this.view.tableId);
      const sig = JSON.stringify([this.view.tableId, st && { ...st, msLeft: null }, store.you, st?.kind === 'slots' ? store.jackpot : null]);
      if (fromStore && !force && sig === this.lastSig) return;
      this.lastSig = sig;
    } else this.lastSig = '';
    const scroll = this.body?.parentElement?.scrollTop ?? 0;
    const sideScroll = this.body?.querySelector('.play-side')?.scrollTop ?? 0;
    const sheet = this.renderView(this.view);
    if (!sheet) return;
    this.scrim.replaceChildren(sheet);
    if (!force) {
      sheet.scrollTop = scroll;
      const side = sheet.querySelector('.play-side');
      if (side) side.scrollTop = sideScroll;
    }
    if (force) (sheet.querySelector('[data-autofocus]') as HTMLElement | null ?? sheet.querySelector('button'))?.focus({ preventScroll: true });
  }

  private renderView(v: View): HTMLElement | null {
    switch (v.kind) {
      case 'inspect': return this.inspect(tableById(v.tableId)!);
      case 'bj': return this.blackjack(tableById(v.tableId)!);
      case 'rl': return this.roulette(tableById(v.tableId)!);
      case 'game': {
        const def = tableById(v.tableId)!;
        const st = store.games.get(v.tableId);
        if (!st) return this.sheet(def.name, 'Loading table…', [h('p', null, 'Taking a look…')]);
        if (st.kind === 'stud') return studScreen(this, def, st);
        if (st.kind === 'baccarat') return baccaratScreen(this, def, st);
        if (st.kind === 'holdem') return holdemScreen(this, def, st);
        if (st.kind === 'slots') return slotScreen(this, def, st);
        if (st.kind === 'craps') return crapsScreen(this, def, st);
        if (st.kind === 'sic-bo') return sicBoScreen(this, def, st);
        if (st.kind === 'big-six') return wheelScreen(this, def, st);
        if (st.kind === 'keno') return kenoScreen(this, def, st);
        if (st.kind === 'bingo') return bingoScreen(this, def, st);
        if (st.kind === 'red-dog') return redDogScreen(this, def, st);
        if (st.kind === 'war') return warScreen(this, def, st);
        if (st.kind === 'videopoker') return videoPokerScreen(this, def, st);
        return paiGowScreen(this, def, st);
      }
      case 'leaderboard': return v.tab === 'teams' ? this.teamsBoard() : v.tab === 'league' ? this.league() : v.tab === 'history' ? this.history() : this.leaderboard();
      case 'profile': return this.profile(v.playerId, v.scope);
      case 'team': return this.teamPick();
      case 'menu': return this.menu();
      case 'gear': return gearScreen(this.net, (t, m, c) => this.sheet(t, m, c, { narrow: true }));
    }
  }

  /** A countdown bar for a table phase (filled by the animation loop). */
  timer(tableId: string, key: string, msLeft: number | null): HTMLElement | null {
    if (msLeft == null) return null;
    if (!this.timerTotals.has(key)) this.timerTotals.set(key, Math.max(msLeft, 1));
    return h('div.timer', { 'data-key': key, 'data-table': tableId, 'aria-hidden': 'true' }, h('div'));
  }

  sheet(title: string | HTMLElement, meta: string, content: HTMLElement[], opts: { narrow?: boolean; extra?: HTMLElement[] } = {}): HTMLElement {
    const head = h('div.sheet-head', null,
      h('div', null, typeof title === 'string' ? h('h2.silver', { id: 'sheet-title' }, title) : title, h('div.meta', null, meta)),
      h('div.spacer'),
      this.chipsPill(),
      ...(opts.extra ?? []),
      this.howToButton(),
      this.dealerBadge(),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => this.close() }, '✕'),
    );
    // Table screens on a wide screen: the felt (and what belongs under it) on the left, everything you
    // press in a column on the right, so the whole game fits on one screen. Phones keep one column.
    const v = this.view;
    const table = !!v && 'tableId' in v && v.kind !== 'inspect';
    const split = table && !opts.narrow && matchMedia(PLAY_WIDE).matches;
    if (split) {
      const isMain = (el: HTMLElement, i: number) => el.classList.contains('stage') || el.classList.contains('slot-cab') || el.classList.contains('poker-dock')
        || el.classList.contains('felt-status') || el.classList.contains('slot-banner') || (i === 0 && !el.classList.contains('slot-marquee'));
      const main = content.filter((el, i) => isMain(el, i)), side = content.filter((el, i) => !isMain(el, i));
      this.body = h('div.sheet-body.play', null, h('div.play-main', null, ...main), h('div.play-side', null, ...side));
    } else this.body = h('div.sheet-body', null, ...content);
    return h('section.sheet', { class: [opts.narrow ? 'narrow' : '', split ? 'play' : ''].filter(Boolean).join(' '), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' }, head, this.body);
  }

  /** Your chips, always in view at a table: the wallet you can bet from, and what's out on tables. */
  private chipsPill(): HTMLElement | null {
    const v = this.view;
    const you = store.you;
    if (!you || !v || !('tableId' in v)) return null;
    const src = chipSrc(you.wallet >= 1_000_000 ? 1_000_000 : you.wallet >= 1000 ? 1000 : 100);
    return h('div.chips-pill', { role: 'status', 'aria-label': `Your chips: ${fmt(you.wallet)} in your wallet${you.inPlay ? `, ${fmt(you.inPlay)} in play` : ''}` },
      src ? h('img', { src, alt: '' }) : null,
      h('div', null, h('b', null, fmt(you.wallet)), you.inPlay ? h('small', null, `+${fmt(you.inPlay)} in play`) : h('small', null, 'your chips')));
  }

  /** ⓘ How to play, on every table screen. */
  private howToButton(): HTMLElement | null {
    const v = this.view;
    const def = v && 'tableId' in v ? tableById(v.tableId) : null;
    if (!def) return null;
    return h('button.icon-btn.howto-btn', { type: 'button', 'aria-label': `How to play ${def.name}`, title: 'How to play', onclick: () => openHowTo(def) }, 'i');
  }

  /** The dealer running the table on screen (game screens only). */
  private dealerBadge(): HTMLElement | null {
    const v = this.view;
    if (!v || !('tableId' in v) || v.kind === 'inspect') return null;
    const d = tableById(v.tableId)?.dealer;
    if (!d?.portrait) return null;
    return h('div.dealer-badge', { title: `${d.name} — ${d.personality}` }, h('img', { src: `assets/dealers/${d.portrait}.webp`, alt: '', width: 40, height: 40 }), h('span', null, h('small', null, 'Dealer'), d.name.replace(/ “.*” /, ' ')));
  }

  // ---- inspect -----------------------------------------------------------------------------

  private inspect(def: TableDef): HTMLElement {
    const you = store.you!;
    const summary = store.tables.get(def.id);
    const room = roomById(def.room);
    const locked = !meetsRoom(you.bankroll, room);
    const spectator = you.status === 'spectator';
    const art = tableArt(def);
    const facts = h('dl.facts');
    const fact = (k: string, v: string | HTMLElement) => facts.append(h('dt', null, k), h('dd', null, v));
    fact('Area', def.area);
    fact('Room', h('span', null, room.name, room.minBankroll ? h('span', { class: locked ? 'lock' : '' }, ` · needs ${fmt(room.minBankroll)} bankroll${locked ? ' 🔒' : ' ✓'}`) : ' · open to everyone'));
    if (def.playable) {
      fact('Stakes', def.poker ? stakesLabel(def) : def.game === 'roulette' ? `${fmt(def.minBet)}–${fmt(def.maxBet)} per bet · ${fmt(def.maxTotal ?? def.maxBet)} per spin` : def.game === 'baccarat' ? `${fmt(def.minBet)}–${fmt(def.maxBet)} per spot · ${fmt(def.maxTotal ?? def.maxBet)} per coup` : def.game === 'keno' ? `${fmt(def.minBet)}–${fmt(def.maxBet)} a ticket · up to 5 tickets a draw` : def.game === 'bingo' ? `${fmt(def.minBet)}–${fmt(def.maxBet)} a card · up to 4 cards a game` : RAIL_GAMES.has(def.game) ? `${fmt(def.minBet)}–${fmt(def.maxBet)} per bet · ${fmt(def.maxTotal ?? def.maxBet)} a round` : def.game === 'blackjack' ? `${fmt(def.minBet)}–${fmt(def.maxBet)} per hand` : `Ante ${fmt(def.minBet)}–${fmt(def.maxBet)}${def.maxSide ? ` · Pair Plus up to ${fmt(def.maxSide)}` : ''}`);
      fact('Buy-in', def.game === 'slots' ? 'None — each spin comes from your wallet · 2% of every spin grows the club jackpot' : def.buyIn ? `${fmt(def.buyIn.min)}–${fmt(def.buyIn.max)} from your wallet · players and BOT regulars, no rake` : 'None — bets come straight from your wallet');
      fact('Seats', def.game === 'roulette' || def.game === 'baccarat' || RAIL_GAMES.has(def.game) ? `Open rail · ${summary?.players ?? 0} at the table` : `${def.seats - (summary?.players ?? 0)} of ${def.seats} open`);
    }
    if (def.dealer) fact('Dealer', h('span.dealer-fact', null, def.dealer.portrait ? h('img.dealer-face', { src: `assets/dealers/${def.dealer.portrait}.webp`, alt: '', width: 56, height: 56 }) : null, h('span', null, h('b', null, def.dealer.name), ` · Level ${def.dealer.level}`, h('br'), def.dealer.personality)));
    fact('Luck', !LEAGUE.luck.enabled ? 'No Luck effect: outcomes use standard odds.'
      : def.game === 'blackjack' ? `Yours here: a ${luckAt(you.luck, def.id)}% chance of a +${LUCK_BONUS_PCT}% bonus on each winning hand${def.id === RIVAL.tableId ? ` (Dominique cuts your ${you.luck}% by 40%)` : ''}. Earn gear and train Luck in Milestones & gear.`
      : `Luck works at blackjack (yours is ${you.luck}%). Here, everyone plays the standard odds.`);
    if (def.id === RIVAL.tableId) fact('Rival', h('span.dealer-fact', null, h('img.dealer-face', { src: 'assets/cutscenes/rival-intro/rival-character.webp', alt: '', width: 56, height: 56 }), h('span', null, h('b', null, RIVAL.name), ' holds court here. She cuts everyone’s Luck at this table by 40%. Win 10 hands here in one season to beat her and take her Signet (+2 Luck).')));

    const actions = h('div.actions-row');
    if (!def.playable) {
      actions.append(h('span.tag.soon', null, 'Coming soon'));
    } else if (def.game === 'blackjack') {
      const seatedHere = you.seatedAt === def.id;
      const full = (summary?.players ?? 0) >= def.seats;
      if (!seatedHere) {
        actions.append(h('button.btn.primary', {
          type: 'button', 'data-autofocus': true, disabled: spectator || locked || full || !!you.seatedAt,
          onclick: () => this.net.send({ t: 'bj.sit', tableId: def.id }),
        }, 'Sit down'));
      }
      actions.append(h('button.btn', { type: 'button', onclick: () => this.show({ kind: 'bj', tableId: def.id }) }, 'Watch'));
      if (spectator) actions.append(h('span.meta', null, 'Spectators can watch but not sit.'));
      else if (locked) actions.append(h('span.lock', null, `Reach a ${fmt(room.minBankroll)} bankroll to sit here.`));
      else if (you.seatedAt && !seatedHere) actions.append(h('span.meta', null, 'Leave your other table first.'));
    } else if (def.game === 'roulette') {
      actions.append(h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => this.show({ kind: 'rl', tableId: def.id }) }, spectator || locked ? 'Watch the wheel' : 'Join table'));
    } else if (def.game === 'baccarat' || RAIL_GAMES.has(def.game)) {
      actions.append(h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => this.show({ kind: 'game', tableId: def.id }) }, spectator || locked ? 'Watch' : 'Join table'));
    } else if (def.game === 'slots' || def.game === 'jacks-or-better') {
      actions.append(h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => this.show({ kind: 'game', tableId: def.id }) }, spectator || locked ? 'Watch' : 'Play'));
    } else {
      const seatedHere = you.seatedAt === def.id;
      const full = (summary?.players ?? 0) >= def.seats;
      if (!seatedHere) {
        actions.append(h('button.btn.primary', {
          type: 'button', 'data-autofocus': true, disabled: spectator || locked || full || !!you.seatedAt,
          onclick: () => this.net.send({ t: 'sit', tableId: def.id }),
        }, 'Sit down'));
      }
      actions.append(h('button.btn', { type: 'button', onclick: () => this.show({ kind: 'game', tableId: def.id }) }, 'Watch'));
      if (spectator) actions.append(h('span.meta', null, 'Spectators can watch but not sit.'));
      else if (locked) actions.append(h('span.lock', null, `Reach a ${fmt(room.minBankroll)} net worth to sit here.`));
      else if (you.seatedAt && !seatedHere) actions.append(h('span.meta', null, 'Leave your other table first.'));
    }

    actions.classList.add('actions-top');
    return this.sheet(def.name, `${def.area}${summary?.active ? ' · live now' : ''}`, [
      actions,
      art ? h('div.stage.inspect-art', { style: { backgroundImage: `url(${art.url})` }, role: 'img', 'aria-label': `${def.name} table layout` }) : h('div'),
      h('div.cols', { style: { marginTop: '14px' } },
        h('div.box', null, h('h3', null, 'Table'), facts),
        h('div.box', null, h('h3', null, 'Rules'), h('ul', null, ...def.rules.map((r) => h('li', null, r))),
          def.payouts.length ? h('h3', { style: { marginTop: '12px' } }, 'Payouts') : null,
          def.payouts.length ? h('ul', null, ...def.payouts.map((r) => h('li', null, r))) : null),
      ),
    ], { extra: [h('span.tag', { class: def.playable ? (summary?.active ? 'live' : '') : 'soon' }, def.playable ? (summary?.active ? 'Live' : 'Open') : 'Soon')] });
  }

  // ---- blackjack ---------------------------------------------------------------------------

  private cardsFor(key: string, cards: Parameters<typeof cardEl>[0][], small = false): HTMLElement {
    const seen = this.seenCards.get(key) ?? 0;
    const wrap = h('div.cards', { role: 'group' });
    cards.forEach((c, i) => {
      const el = cardEl(c, { small, delay: i >= seen ? (i - seen) * 120 : 0 });
      if (i < seen) el.style.animation = 'none';
      wrap.append(el);
    });
    this.seenCards.set(key, cards.length);
    return wrap;
  }

  private blackjack(def: TableDef): HTMLElement {
    const st = store.bj.get(def.id);
    const you = store.you!;
    const seated = you.seatedAt === def.id;
    const art = tableArt(def);
    if (!st) return this.sheet(def.name, 'Loading table…', [h('p', null, 'Taking a look…')]);
    if (st.phase === 'betting' && st.round !== Number(this.seenCards.get('round') ?? -1)) {
      this.seenCards.clear();
      this.seenCards.set('round', st.round);
    }
    const mySeat = st.seats.find((s) => s.playerId === you.id);
    const myTurn = st.turn?.playerId === you.id;

    // Stage: the felt with overlays on its anchors.
    const stage = h('div.stage.bj-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
    if (!art) stage.classList.add('no-art');
    const dz = art?.zones.dealer_card_1;
    const dealerPos = dz ? zoneBox(dz) : { left: '44%', top: '24%', width: '5%', height: '11%' };
    stage.append(
      h('div.dealer-spot', { style: { left: dealerPos.left, top: dealerPos.top } },
        st.dealer.cards.length ? this.cardsFor('dealer', st.dealer.cards) : null,
        st.dealer.total != null ? h('span.total-pill', { 'aria-label': `Dealer shows ${st.dealer.total}` }, st.dealer.total) : null,
      ),
      h('div.dealer-tag', null, def.dealer ? `${def.dealer.name} · Lv ${def.dealer.level}` : 'Dealer'),
    );
    st.seats.forEach((s, i) => {
      const z = art?.zones[`seat_${i + 1}_bet`];
      const c = z ? zoneCenter(z) : { x: 18 + i * 16, y: 58 + (i === 2 ? 8 : i % 4 === 0 ? 0 : 4) };
      const isTurn = st.turn?.playerId === s.playerId && !!s.playerId;
      const stake = s.hands.length ? s.hands.reduce((a, hd) => a + hd.bet, 0) : s.bet;
      const spot = h('div.seat-spot', { style: { left: `${c.x}%`, top: `${c.y}%` }, class: `${s.playerId === you.id ? 'me' : ''} ${isTurn ? 'turn' : ''} ${s.playerId ? 'filled' : ''}` },
        h('div.bet-ring'),
        stake ? chipStackEl(stake, { max: 6 }) : null,
        h('div.seat-name', null, s.playerId ? h('i', { style: { background: hex(s.color ?? 0xffffff) } }) : null, s.name ?? 'Open seat', s.ready && st.phase === 'betting' ? ' ✓' : ''),
      );
      const handsWrap = h('div.seat-hands');
      s.hands.forEach((hd, hi) => {
        const active = isTurn && st.turn?.hand === hi;
        handsWrap.append(h('div.hand', { class: active ? 'active' : '', 'aria-label': `${s.name} hand ${hi + 1}: ${hd.total}` },
          this.cardsFor(`s${i}h${hi}`, hd.cards, true),
          h('span.total-pill', null, hd.soft && hd.total < 21 && !hd.outcome ? `${hd.total - 10}/${hd.total}` : hd.total),
          hd.outcome ? h('span.outcome', { class: hd.outcome }, OUTCOME_TEXT[hd.outcome]) : null,
        ));
      });
      spot.prepend(handsWrap);
      stage.append(spot);
    });
    const left = store.msLeft(def.id, st.msLeft);
    const timerKey = `${def.id}:${st.phase}:${st.round}:${st.turn?.playerId ?? ''}:${st.turn?.hand ?? ''}`;
    if (left != null && !this.timerTotals.has(timerKey)) this.timerTotals.set(timerKey, Math.max(left, 1));
    const statusText = st.phase === 'betting'
      ? st.message
      : st.phase === 'player'
        ? myTurn ? 'Your turn' : `${st.seats.find((s) => s.playerId === st.turn?.playerId)?.name ?? 'Player'} to act`
        : st.phase === 'dealer' ? 'Dealer plays' : st.message;
    const status = (cls: string) => h(`div.felt-status.${cls}` as 'div', { 'aria-live': cls === 'on-felt' ? 'polite' : 'off' },
      h('div.felt-msg', { class: myTurn ? 'my-turn' : '' }, statusText),
      left != null ? h('div.timer', { 'data-key': timerKey, 'data-table': def.id, 'aria-hidden': 'true' }, h('div')) : null,
    );
    stage.append(status('on-felt'));

    // Controls: your hand large + actions.
    const controls = h('div.controls');
    if (mySeat && mySeat.hands.length) {
      controls.append(h('div.my-hand', null, h('h3', null, 'Your hand'),
        h('div.my-hand-row', null, ...mySeat.hands.map((hd, hi) => h('div.hand', { class: myTurn && st.turn?.hand === hi ? 'active' : '' },
          this.cardsFor(`me${hi}`, hd.cards),
          h('div', null, h('span.total-pill.big', null, hd.soft && hd.total < 21 && !hd.outcome ? `Soft ${hd.total}` : `${hd.total}`), ' ',
            hd.outcome ? h('span.outcome', { class: hd.outcome }, OUTCOME_TEXT[hd.outcome]) : null,
            h('span.meta', null, ` · bet ${fmt(hd.bet)}${hd.doubled ? ' (doubled)' : ''}`)),
        ))),
      ));
    }
    if (seated && st.phase === 'player' && myTurn) {
      const btn = (a: BjAction, label: string, key: string, cls: string) =>
        h(`button.btn.${cls}` as 'button', { type: 'button', disabled: !st.legal.includes(a), onclick: () => this.net.send({ t: 'bj.act', action: a }), 'aria-keyshortcuts': key, 'data-autofocus': a === 'hit' }, label, h('kbd', null, key));
      controls.append(h('div.decision', null, btn('hit', 'Hit', 'H', 'red'), btn('stand', 'Stand', 'S', 'blue'), btn('double', 'Double', 'D', ''), btn('split', 'Split', 'P', '')));
    }
    if (seated && st.phase === 'betting') {
      if (this.bjBet === 0 && mySeat?.bet) this.bjBet = mySeat.bet;
      const chips = DENOMINATIONS.filter((d) => d <= def.maxBet && d >= Math.min(def.minBet, 5)).slice(-6);
      if (!chips.includes(this.bjChip as never)) this.bjChip = chips[0];
      const add = (n: number) => {
        this.bjBet = Math.min(def.maxBet, Math.min(you.wallet + (mySeat?.bet ?? 0), this.bjBet + n));
        this.render();
      };
      controls.append(
        h('div.bet-builder', null,
          h('div.chip-row', { role: 'group', 'aria-label': 'Add chips to your bet' }, ...chips.map((d) => chipButton(d, false, () => add(d)))),
          h('div', { 'aria-live': 'polite' }, h('div.meta', null, 'Your bet'), this.bjBet ? chipStackEl(this.bjBet) : h('span.meta', null, `Tap chips · ${fmt(def.minBet)} min`)),
        ),
        h('div.actions-row', { style: { marginTop: '0' } },
          h('button.btn', { type: 'button', onclick: () => { this.bjBet = 0; this.net.send({ t: 'bj.bet', amount: 0 }); this.render(); } }, 'Clear'),
          h('button.btn.blue', { type: 'button', disabled: this.bjBet < def.minBet || this.bjBet === mySeat?.bet, onclick: () => this.net.send({ t: 'bj.bet', amount: this.bjBet }) }, mySeat?.bet ? 'Update bet' : 'Place bet'),
          h('button.btn.primary', { type: 'button', disabled: !mySeat?.bet || mySeat.ready, 'data-autofocus': !!mySeat?.bet, onclick: () => this.net.send({ t: 'bj.deal' }) }, mySeat?.ready ? 'Ready ✓' : 'Deal'),
        ),
      );
    } else if (st.phase !== 'betting') {
      this.bjBet = 0;
    }
    if (!seated) {
      const room = roomById(def.room);
      const can = you.status === 'active' && meetsRoom(you.bankroll, room) && !you.seatedAt && st.seats.some((s) => !s.playerId);
      controls.append(h('div.actions-row', null,
        h('span.meta', null, 'You’re watching this table.'),
        can ? h('button.btn.primary', { type: 'button', onclick: () => this.net.send({ t: 'bj.sit', tableId: def.id }) }, 'Sit down') : null));
    }
    const head = seated ? [h('button.btn.small', { type: 'button', onclick: () => { this.net.send({ t: 'bj.leave' }); if (st.phase === 'betting') this.close(); else toast('You’ll leave the seat after this hand.', 'info'); } }, 'Leave seat')] : [];
    return this.sheet(def.name, `${fmt(def.minBet)}–${fmt(def.maxBet)} · 3:2 blackjack · dealer stands on 17 · ${roomById(def.room).name}`, [stage, status('strip'), controls], { extra: head });
  }

  // ---- roulette ----------------------------------------------------------------------------

  private placeRl(kind: string, numbers: number[]) {
    this.net.send({ t: 'rl.bet', kind, numbers, amount: this.rlChip });
  }

  private tapNumber(n: number) {
    if (this.rlKind === 'straight') return this.placeRl('straight', [n]);
    const need = INSIDE_SIZE[this.rlKind];
    this.rlSel = this.rlSel.includes(n) ? this.rlSel.filter((x) => x !== n) : [...this.rlSel, n];
    if (this.rlSel.length >= need) {
      this.placeRl(this.rlKind, this.rlSel);
      this.rlSel = [];
    }
    this.render();
  }

  private roulette(def: TableDef): HTMLElement {
    const st = store.rl.get(def.id);
    const you = store.you!;
    if (!st) return this.sheet(def.name, 'Loading table…', [h('p', null, 'Taking a look…')]);
    const art = tableArt(def);
    const canBet = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room));
    const open = st.phase === 'betting' || st.phase === 'idle';
    const left = store.msLeft(def.id, st.msLeft);
    const timerKey = `${def.id}:${st.phase}:${st.spin}`;
    if (left != null && !this.timerTotals.has(timerKey)) this.timerTotals.set(timerKey, Math.max(left, 1));

    // Wheel + status
    if (!this.wheel) this.wheel = new RouletteWheel();
    this.wheel.update(st);
    const status = st.phase === 'betting' ? 'Place your bets' : st.phase === 'spinning' ? 'No more bets' : st.phase === 'result' && st.result != null ? `${st.result} ${colorOf(st.result).toUpperCase()}` : 'Waiting for players';
    const net = st.myReturn != null ? st.myReturn - st.myTotal : null;
    // The wheel pops up over the table while it spins, then gets out of the way.
    spinPopup({
      key: `${def.id}:${st.spin}`, phase: st.phase === 'spinning' ? 'spinning' : st.phase === 'result' ? 'result' : 'other', canvas: this.wheel.canvas, title: def.name,
      result: st.result != null ? h('span.wheel-num', { class: colorOf(st.result) }, st.result) : null,
      caption: st.phase === 'result' && st.result != null ? `${st.result} ${colorOf(st.result).toUpperCase()}${net != null ? ` · ${net > 0 ? `you won ${fmt(net)}` : net < 0 ? `you lost ${fmt(-net)}` : 'even'}` : ''}` : undefined,
    });
    const top = h('div.rl-top', null,
      h('div', null,
        h('div.rl-status', { 'aria-live': 'polite' }, status),
        left != null ? h('div.timer', { 'data-key': timerKey, 'data-table': def.id, style: { margin: '8px 0' } }, h('div')) : null,
        net != null ? h('div', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, net > 0 ? `You won ${fmt(net)}` : net < 0 ? `You lost ${fmt(-net)}` : 'Even') : null,
        h('div.meta', { style: { marginTop: '6px' } }, 'Last spins'),
        h('div.history', { 'aria-label': `Last spins: ${st.history.join(', ') || 'none yet'}` }, ...st.history.map((n) => h('span.num-pill', { class: colorOf(n) }, n))),
        h('div.players-list', { style: { marginTop: '10px' } }, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : ''))),
      ),
    );

    // Stage with clickable zones on the felt art (wide screens).
    const covered = new Map<number, number>();
    for (const b of st.myBets) if (b.numbers.length <= 6) for (const n of b.numbers) covered.set(n, (covered.get(n) ?? 0) + b.amount);
    const stage = h('div.stage.rl-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
    if (art) {
      for (let n = 0; n <= 36; n++) {
        const z = art.zones[`number_${n}`];
        if (!z) continue;
        stage.append(h('button.hot', {
          type: 'button', style: zoneBox(z), 'aria-label': `${n} ${colorOf(n)}`, disabled: !canBet || !open,
          class: `${this.rlSel.includes(n) ? 'sel' : ''} ${st.phase === 'result' && st.result === n ? 'hit' : ''}`,
          onclick: () => this.tapNumber(n),
        }));
      }
      for (const k of OUTSIDE_KINDS) {
        const z = art.zones[OUTSIDE_ZONE[k]];
        if (!z) continue;
        stage.append(h('button.hot', { type: 'button', style: zoneBox(z), 'aria-label': `${BET_LABEL[k]}, pays ${payoutMultiple(k)} to 1`, disabled: !canBet || !open, onclick: () => this.placeRl(k, []) }));
      }
      // Chip markers for my bets.
      for (const b of st.myBets) {
        const zones = b.numbers.length <= 6 ? b.numbers.map((n) => art.zones[`number_${n}`]).filter(Boolean) : [art.zones[OUTSIDE_ZONE[b.kind as OutsideKind]]];
        if (!zones.length) continue;
        const cs = zones.map(zoneCenter);
        const x = cs.reduce((a, c) => a + c.x, 0) / cs.length, y = cs.reduce((a, c) => a + c.y, 0) / cs.length;
        const src = chipSrc(DENOMINATIONS.filter((d) => d <= b.amount).at(-1) ?? 1);
        stage.append(h('div.rl-marker', { style: { left: `${x}%`, top: `${y}%` }, class: b.payout ? 'won' : '', 'aria-hidden': 'true' }, src ? h('img', { src, alt: '' }) : null, h('span', null, fmt(b.amount))));
      }
    }

    // Compact board for phones (and when art is missing).
    const board = h('div.board', { role: 'group', 'aria-label': 'Roulette numbers' });
    board.append(h('button.cell.zero.green', { type: 'button', disabled: !canBet || !open, onclick: () => this.tapNumber(0), class: this.rlSel.includes(0) ? 'sel' : '' }, '0', covered.get(0) ? h('span.marker', null, fmt(covered.get(0)!)) : null));
    for (let n = 1; n <= 36; n++) {
      const cell = h('button.cell.num', {
        type: 'button', disabled: !canBet || !open, class: `${colorOf(n)} ${this.rlSel.includes(n) ? 'sel' : ''} ${st.phase === 'result' && st.result === n ? 'hit' : ''}`,
        style: { '--r': String(Math.floor((n - 1) / 3)), '--c': String((n - 1) % 3) } as unknown as Record<string, string>,
        onclick: () => this.tapNumber(n), 'aria-label': `${n} ${colorOf(n)}`,
      }, n, covered.get(n) ? h('span.marker', null, fmt(covered.get(n)!)) : null);
      cell.style.setProperty('--r', String(Math.floor((n - 1) / 3)));
      cell.style.setProperty('--c', String((n - 1) % 3));
      board.append(cell);
    }
    for (const c of [1, 2, 3]) {
      const k = `column-${c}` as OutsideKind;
      const el = h('button.cell.colbet', { type: 'button', disabled: !canBet || !open, onclick: () => this.placeRl(k, []), 'aria-label': `Column ${c}, pays 2 to 1` }, '2:1');
      el.style.setProperty('--c', String(c - 1));
      board.append(el);
    }
    const outside = h('div.outside', null, ...(['dozen-1', 'dozen-2', 'dozen-3', 'low', 'even', 'red', 'black', 'odd', 'high'] as OutsideKind[]).map((k) =>
      h('button.cell', { type: 'button', class: `${k.startsWith('dozen') ? 'wide' : ''} ${k === 'red' ? 'red' : k === 'black' ? 'black' : ''}`, disabled: !canBet || !open, onclick: () => this.placeRl(k, []) }, BET_LABEL[k])));
    const compact = h('div.rl-compact', null, board, outside);
    if (!art) compact.classList.add('always');

    const kinds: (InsideKind)[] = ['straight', 'split', 'street', 'trio', 'corner', 'first-four', 'six-line'];
    const chips = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 7);
    if (!chips.includes(this.rlChip as never)) this.rlChip = chips[1] ?? chips[0];
    const kindHelp = this.rlKind === 'straight' ? 'Tap a number to bet on it.' : `Tap ${INSIDE_SIZE[this.rlKind]} neighbouring numbers for a ${BET_LABEL[this.rlKind]} (${payoutMultiple(this.rlKind)}:1).${this.rlSel.length ? ` Picked: ${this.rlSel.join(', ')}` : ''}`;
    const picker = canBet ? h('div.rl-picker', null,
        h('div.chip-row', { role: 'group', 'aria-label': 'Chip value' }, ...chips.map((d) => chipButton(d, d === this.rlChip, () => { this.rlChip = d; this.render(); })), h('span.meta', null, `Chip: ${fmt(this.rlChip)}`)),
        h('div.bet-kinds', { role: 'group', 'aria-label': 'Inside bet type' }, ...kinds.map((k) => h('button', { type: 'button', 'aria-pressed': String(this.rlKind === k), onclick: () => { this.rlKind = k; this.rlSel = []; this.render(); } }, `${BET_LABEL[k]} ${payoutMultiple(k)}:1`))),
        h('div.meta', null, kindHelp),
      ) : h('p.meta', null, you.status === 'spectator' ? 'Spectating — you can watch every spin.' : 'Your bankroll is below this room’s threshold.');
    const controls = h('div.controls', null,
      h('div.box', null, h('h3', null, `Your bets · ${fmt(st.myTotal)} of ${fmt(def.maxTotal ?? def.maxBet)}`),
        st.myBets.length ? h('div.mybets', null, ...st.myBets.map((b) => h('div.row', null, h('span', null, b.label), h('span', null, chipStackEl(b.amount, { max: 4 }), b.payout != null ? h('b', { class: b.payout ? 'win-text' : 'loss-text' }, b.payout ? ` +${fmt(b.payout - b.amount)}` : ' lost') : null)))) : h('div.meta', null, open ? 'No bets yet this spin.' : 'No bets on this spin.'),
        st.myBets.length && open ? h('button.btn.small', { type: 'button', style: { marginTop: '8px' }, onclick: () => this.net.send({ t: 'rl.clear' }) }, 'Clear my bets') : null,
      ),
    );
    const spin = rollButton(this, def, { roll: st.roll, phase: st.phase, myBets: st.myBets }, 'Spin', '🎡', 'spin', () => this.net.send({ t: 'rl.spin' }));
    // The felt first: on a wide screen it takes the left column and the rest sits beside it.
    return this.sheet(def.name, `Single zero · ${fmt(def.minBet)}–${fmt(def.maxBet)} per bet · shared spin every ${LEAGUE.timers.rouletteBetMs / 1000}s`,
      [art ? stage : compact, top, picker, ...(art ? [compact] : []), ...(spin ? [spin] : []), controls]);
  }

  // ---- leaderboard & menu ------------------------------------------------------------------

  private leaderboard(): HTMLElement {
    const me = store.you?.id;
    const club = store.club!;
    const rows = store.leaderboard.map((r, i) => h('tr', { class: r.id === me ? 'me' : '' },
      h('td.pos', null, i + 1),
      h('td', null, h('button.name-link', { type: 'button', onclick: () => this.openProfile(r.id), 'aria-label': `${r.name}: open player card` }, r.team ? h('i.team-dot', { class: r.team }) : null, r.name), r.online ? ' ●' : '', r.status === 'spectator' ? h('span.meta', null, ' · out') : null,
        r.defaulted && r.loan ? h('span.debt', null, ` · defaulted on ${fmt(r.loan)}`) : r.loan ? h('span.debt', null, ` · owes ${fmt(r.loan)}`) : null),
      h('td', null, rankFor(r.bankroll).rank.name),
      h('td.num', null, fmt(r.bankroll)),
    ));
    return this.sheet('Leaderboard', `${club.name} · Season ${club.season} · ${club.seasonLabel} · ends in ${timeLeft(club.endsAt)}`, [
      this.lbTabs('season'),
      h('p.meta', { style: { margin: '0 0 10px' } }, `Each season is one calendar month. Whoever has the highest net worth when ${club.seasonLabel} ends is the champion, and the player with the biggest bankroll on the winning team is the MVP. Then everyone starts again at ${fmt(LEAGUE.startingBankroll)}.`),
      club.winner ? h('div.box', { style: { borderColor: 'var(--gold)', marginBottom: '12px' } }, `💰 ${club.winner.name} hit ${fmt(club.goal)} first this season (${new Date(club.winner.at).toLocaleString()}).`) : h('div'),
      h('table.lb', null, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Player'), h('th', null, 'Rank'), h('th', { style: { textAlign: 'right' } }, 'Net worth'))), h('tbody', null, ...rows)),
      h('p.meta', null, `Net worth = wallet + chips in play − any loan owed. Loans still owed at month end count as defaulted. ● = online now. Tap a name for their player card.`),
      club.champions.length ? h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Past champions'),
        h('ul', null, ...club.champions.map((c) => h('li', null, h('b', null, c.name), ` — Season ${c.season}, ${c.label} · ${fmt(c.net)}`,
          c.teamWinner ? h('span.meta', null, ` · Team ${c.teamWinner === 'red' ? 'Red' : 'Blue'} won${c.mvp ? `, MVP ${c.mvp.name} (${fmt(c.mvp.net)})` : ''}`) : null)))) : h('div'),
    ], { narrow: true });
  }

  /** Every finished season in the club: the team result, champion and MVP, final standings and teammates. */
  private history(): HTMLElement {
    const club = store.club!;
    const seasons = store.history;
    const signed = (n: number) => h('b', { class: n > 0 ? 'win-text' : n < 0 ? 'loss-text' : '' }, `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`);
    const teamName = (t: string | null) => (t === 'red' ? 'Red' : t === 'blue' ? 'Blue' : '—');
    const body = !seasons ? [h('p.meta', null, 'Pulling the record books…')]
      : !seasons.length ? [h('p.meta', null, `No finished seasons yet. ${club.seasonLabel} is Season ${club.season}; when it ends, it goes in the books here.`)]
      : seasons.map((s, k) => h('details.box.season-history', { open: k === 0 },
        h('summary', null,
          h('b', null, `Season ${s.season} · ${s.label}`),
          h('span.meta', null, ` — ${s.teamWinner ? `Team ${teamName(s.teamWinner)} won${s.teamBillion ? ' by reaching the goal' : ''}` : 'no team winner'}${s.champion ? ` · Champion ${s.champion.name}` : ''}${s.mvp ? ` · MVP ${s.mvp.name}` : ''}`)),
        h('dl.facts', null,
          h('dt', null, 'Team result'), h('dd', null, s.teamWinner ? `Team ${teamName(s.teamWinner)}${s.teamBillion ? ' reached the goal' : ` earned more: Red ${fmt(s.earned.red ?? 0)}, Blue ${fmt(s.earned.blue ?? 0)}`}` : 'Even'),
          h('dt', null, 'Champion'), h('dd', null, s.champion ? `${s.champion.name} · ${fmt(s.champion.net)}` : '—'),
          h('dt', null, 'MVP'), h('dd', null, s.mvp ? `${s.mvp.name} · ${fmt(s.mvp.net)}` : '—'),
          h('dt', null, 'Played'), h('dd', null, `${fmt(s.rounds)} rounds · ${fmt(s.wagered)} chips bet`)),
        h('table.lb', null,
          h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Player'), h('th', null, 'Best streak'), h('th', { style: { textAlign: 'right' } }, 'Final net worth'))),
          h('tbody', null, ...s.standings.map((p, i) => h('tr', { class: p.id === store.you?.id ? 'me' : '' },
            h('td', null, String(i + 1)),
            h('td', null, h('button.linkish', { type: 'button', onclick: () => this.openProfile(p.id, s.season) }, p.name),
              p.team ? h('span.team-chip', { class: p.team }, p.team.toUpperCase()) : null,
              s.champion?.id === p.id ? ' 🏆' : '', s.mvp?.id === p.id ? ' ⭐ MVP' : '', p.defaulted ? h('span.meta', null, ' · defaulted') : null),
            h('td', null, p.bestStreak ? `${p.bestStreak} in a row` : '—'),
            h('td.num', null, fmt(p.net)))))),
        s.teammates.length ? h('div', null, h('h4', null, 'Teammates'),
          h('ul.member-list', null, ...s.teammates.map((t) => h('li', null,
            h('span', null, teammateById(t.npc)?.name ?? t.npc, h('span.team-chip', { class: t.team }, t.team.toUpperCase()), h('span.meta', null, ` · ${t.sessions} sessions`)),
            signed(t.net))))) : h('div')));
    return this.sheet('Season history', `${club.name} · every finished season`, [this.lbTabs('history'), ...body], { narrow: true });
  }

  private lbTabs(active: 'season' | 'teams' | 'league' | 'history'): HTMLElement {
    return h('div.tabs', { role: 'tablist', 'aria-label': 'Leaderboards', style: { marginBottom: '12px' } },
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(active === 'season'), onclick: () => this.openLeaderboard('season') }, 'This season'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(active === 'teams'), onclick: () => this.openLeaderboard('teams') }, 'Red vs Blue'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(active === 'league'), onclick: () => this.openLeaderboard('league') }, 'The League'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(active === 'history'), onclick: () => this.openLeaderboard('history') }, 'History'));
  }

  private league(): HTMLElement {
    const r = leagueScreen({ net: this.net, render: () => this.render(true), tabs: this.lbTabs('league'), openProfile: (id) => this.openProfile(id, 'all') });
    return this.sheet(r.title, r.meta, r.content);
  }

  /** All-time Red vs Blue: net table results by team. */
  private teamsBoard(): HTMLElement {
    const b = store.teams;
    const club = store.club!;
    const split = (t: { red: number; blue: number }, title: string, sub: string) => {
      const lead = t.red === t.blue ? null : t.red > t.blue ? 'red' : 'blue';
      const mag = Math.abs(t.red) + Math.abs(t.blue) || 1;
      const redW = Math.max(6, Math.min(94, 50 + ((t.red - t.blue) / mag) * 50));
      return h('div.box.team-split', null,
        h('h3', null, title, h('span.meta', null, ` · ${sub}`)),
        h('div.tug', { role: 'img', 'aria-label': `Red ${fmt(t.red)}, Blue ${fmt(t.blue)}` }, h('div.red', { style: { width: `${redW}%` } }), h('div.blue', { style: { width: `${100 - redW}%` } })),
        h('div.team-nums', null,
          h('div.red', null, h('b', null, 'TEAM RED'), h('span', null, `${t.red >= 0 ? '+' : '−'}${fmt(Math.abs(t.red))}`)),
          h('div.lead', null, lead ? `${lead === 'red' ? 'Red' : 'Blue'} leads by ${fmt(Math.abs(t.red - t.blue))}` : 'Dead even'),
          h('div.blue', null, h('b', null, 'TEAM BLUE'), h('span', null, `${t.blue >= 0 ? '+' : '−'}${fmt(Math.abs(t.blue))}`))));
    };
    const member = (team: 'red' | 'blue') => {
      const list = (b?.members ?? []).filter((m) => m.team === team);
      return h('div.box', null, h('h3', null, h('i.team-dot', { class: team }), team === 'red' ? 'Team Red' : 'Team Blue', h('span.meta', null, ` · ${list.length} player${list.length === 1 ? '' : 's'}`)),
        list.length ? h('ul.member-list', null, ...list.map((m) => h('li', null, h('button.name-link', { type: 'button', onclick: () => this.openProfile(m.id, 'all') }, m.name), h('b', { class: m.net > 0 ? 'win-text' : m.net < 0 ? 'loss-text' : '' }, `${m.net >= 0 ? '+' : '−'}${fmt(Math.abs(m.net))}`)))) : h('p.meta', null, 'No one yet.'));
    };
    return this.sheet('Red vs Blue', `All-time team earnings · ${club.name}`, [
      this.lbTabs('teams'),
      b?.month ? h('button.btn.primary.league-cta', { type: 'button', onclick: () => this.openLeaderboard('league') }, `The League: ${b.month.winner ? `${b.month.winner === 'red' ? 'Red' : 'Blue'} won the race to a million` : `${b.month.earned.red === b.month.earned.blue ? 'dead even' : `${b.month.earned.red > b.month.earned.blue ? 'Red' : 'Blue'} leads this month`}`} · manage your 8 →`) : h('div'),
      h('p.meta', { style: { margin: '0 0 10px' } }, 'Every chip won or lost at the tables counts for your side, across every season. Monthly resets don’t count, but house loans left unpaid when a month ends come off the borrower’s team for good.'),
      b ? split(b.club, 'All-time', club.name) : h('p', null, 'Loading…'),
      b && (b.debts.red || b.debts.blue) ? h('p.meta', { style: { margin: '-4px 0 10px' } }, `Unpaid loans written off: Red −${fmt(b.debts.red)} · Blue −${fmt(b.debts.blue)}`) : h('div'),
      b ? split(b.season, `Season ${club.season}`, club.seasonLabel) : h('div'),
      b ? split(b.league, 'League-wide', 'every club, all-time') : h('div'),
      h('div.cols', { style: { marginTop: '12px' } }, member('red'), member('blue')),
    ], { narrow: true });
  }

  private teamPick(): HTMLElement {
    const pick = (t: 'red' | 'blue') => { this.net.send({ t: 'team', team: t }); this.close(); };
    return this.sheet('Pick your side', 'Red vs Blue · all-time', [
      h('p', { style: { marginTop: 0 } }, 'Every player is on Team Red or Team Blue. Every chip you win (or lose) at the tables counts for your side on the all-time Red vs Blue board, season after season. You can’t switch later.'),
      h('div.team-pick.big', null,
        h('button.team-btn.red', { type: 'button', 'data-autofocus': true, onclick: () => pick('red') }, 'Join Team Red'),
        h('button.team-btn.blue', { type: 'button', onclick: () => pick('blue') }, 'Join Team Blue')),
    ], { narrow: true });
  }

  /** Player card with per-game analytics. */
  private profile(playerId: string, scope: 'season' | 'all' | number): HTMLElement {
    const matches = (q: NonNullable<typeof store.profile>) => (typeof scope === 'number' ? q.scope === 'past' && q.season === scope : q.scope === scope);
    const p = store.profile && store.profile.id === playerId && matches(store.profile) ? store.profile : null;
    const name = p?.name ?? store.players.find((x) => x.id === playerId)?.name ?? 'Player';
    const pastSeasons = p?.seasons ?? [];
    const tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Stats range', style: { marginBottom: '12px' } },
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(scope === 'season'), onclick: () => this.openProfile(playerId, 'season') }, 'This season'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(scope === 'all'), onclick: () => this.openProfile(playerId, 'all') }, 'All-time'),
      pastSeasons.length || typeof scope === 'number' ? h('select.past-season', {
        'aria-label': 'A past season', onchange: (e: Event) => { const v = Number((e.target as HTMLSelectElement).value); if (v) this.openProfile(playerId, v); },
      }, h('option', { value: '' }, 'Past seasons…'), ...pastSeasons.map((x) => h('option', { value: String(x.season), selected: x.season === scope }, `Season ${x.season} · ${x.label}`))) : null);
    if (!p) return this.sheet(name, 'Player card', [tabs, h('p.meta', null, 'Pulling the numbers…')], { narrow: true });
    const signed = (n: number) => h('b', { class: n > 0 ? 'win-text' : n < 0 ? 'loss-text' : '' }, `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`);
    const tile = (label: string, value: string | HTMLElement) => h('div.stat-tile', null, h('span', null, label), typeof value === 'string' ? h('b', null, value) : value);
    const o = p.overall;
    const header = h('div.profile-head', null,
      h('i.avatar-dot', { style: { background: hex(p.color) } }),
      h('div', null,
        h('div.profile-name', null, p.name, p.team ? h('span.team-chip', { class: p.team }, `TEAM ${p.team.toUpperCase()}`) : null),
        h('div.meta', null, `${rankFor(p.netWorth).rank.name} · net worth ${fmt(p.netWorth)}${p.loan ? ` (owes ${fmt(p.loan)})` : ''} · ${p.championships ? `${p.championships}× champion · ` : ''}${p.seasonsPlayed} season${p.seasonsPlayed === 1 ? '' : 's'} played${p.status === 'spectator' ? ' · out this season' : ''}`)));
    const tiles = h('div.stat-grid', null,
      tile('Rounds', fmt(o.rounds)), tile('Wagered', fmt(o.wagered)), tile('Net', signed(o.net)), tile('Return', `${o.roi > 0 ? '+' : ''}${o.roi}%`),
      tile('Win rate', `${o.winRate}%`), tile('Biggest win', fmt(o.biggestWin)), tile('Biggest loss', o.biggestLoss ? `−${fmt(-o.biggestLoss)}` : '0'), tile('Favourite', o.favorite ?? '—'));
    const games = p.games.map((g) => {
      const total = g.wins + g.pushes + g.losses || 1;
      return h('section.box.game-stats', null,
        h('div.game-stats-head', null, h('h3', null, g.label), h('span', null, signed(g.net), h('span.meta', null, ` · ${fmt(g.rounds)} round${g.rounds === 1 ? '' : 's'}`))),
        h('div.wpl', { role: 'img', 'aria-label': `${g.wins} wins, ${g.pushes} pushes, ${g.losses} losses` },
          h('div.w', { style: { width: `${(g.wins / total) * 100}%` } }), h('div.p', { style: { width: `${(g.pushes / total) * 100}%` } }), h('div.l', { style: { width: `${(g.losses / total) * 100}%` } })),
        h('dl.facts.game-facts', null,
          ...[['Won / push / lost', `${g.wins} / ${g.pushes} / ${g.losses}`], ['Wagered', fmt(g.wagered)], ['Average bet', fmt(g.avgBet)], ['Return', `${g.roi > 0 ? '+' : ''}${g.roi}%`],
            ['Biggest win', fmt(g.biggestWin)], ['Biggest loss', g.biggestLoss ? `−${fmt(-g.biggestLoss)}` : '0'], ...g.extra.map((x) => [x.label, x.value])].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    });
    const recent = p.recent.length ? h('div.box', null, h('h3', null, 'Recent rounds'), h('ul.member-list', null, ...p.recent.map((r) => h('li', null, h('span', null, r.game), signed(r.net))))) : h('div');
    const pa = p.past;
    const ended = pa ? h('div.box.season-end', null, h('h3', null, `How ${pa.label} ended`),
      h('p', { style: { margin: 0 } },
        pa.rank ? `Finished ${pa.rank} of ${pa.players}` : 'Didn’t finish in the standings', pa.finalNet !== null ? ` with ${fmt(pa.finalNet)}` : '', '.',
        pa.champion ? ' 🏆 Champion.' : '', pa.mvp ? ' ⭐ MVP.' : '', pa.teamWon ? ' Their team won the month.' : '',
        pa.bestStreak ? ` Best streak: ${pa.bestStreak} in a row.` : '', pa.loansTaken ? ` House loans: ${pa.loansTaken}.` : '')) : null;
    return this.sheet(p.name, pa ? `Player card · Season ${p.season} · ${pa.label}` : scope === 'season' ? `Player card · Season ${p.season}` : 'Player card · all-time', [
      tabs, ended ?? h('div'), header, tiles,
      p.team ? h('p.meta', null, `All-time contribution to Team ${p.team === 'red' ? 'Red' : 'Blue'}: `, signed(p.teamContribution)) : h('div'),
      ...(games.length ? games : [h('p.meta', null, scope === 'season' ? 'No hands this season yet.' : typeof scope === 'number' ? 'No hands that season.' : 'No hands yet.')]),
      recent,
    ], { narrow: true });
  }

  private menu(): HTMLElement {
    const club = store.club!;
    const you = store.you!;
    const token = loadToken(this.net.url) ?? '';
    const invite = `${location.origin}${location.pathname}?club=${club.code}${new URLSearchParams(location.search).get('server') ? `&server=${encodeURIComponent(new URLSearchParams(location.search).get('server')!)}` : ''}`;
    const copy = async (text: string, what: string) => {
      try {
        await navigator.clipboard.writeText(text);
        toast(`${what} copied.`, 'info');
      } catch {
        prompt(`Copy ${what.toLowerCase()}:`, text);
      }
    };
    const keyBox = h('code', { style: { wordBreak: 'break-all', fontSize: '13px' } }, '••••••••••••');
    const pick = (f: FeltChoice, label: string) => {
      const need = f === 'auto' ? 0 : finishUnlock(f);
      const locked = you.bankroll < need;
      const chosen = feltChoice() === f;
      return h('button', {
        type: 'button', role: 'radio', 'aria-pressed': String(chosen && !locked), 'aria-checked': String(chosen && !locked), disabled: locked,
        title: locked ? `Unlocks at a ${fmt(need)} bankroll` : undefined,
        onclick: () => { setFeltChoice(f); location.reload(); },
      }, locked ? `🔒 ${label} · ${fmt(need)}` : label);
    };
    const felt = h('div', { role: 'radiogroup', 'aria-label': 'Table finish' },
      h('div.bet-kinds', null, pick('auto', 'Table default')),
      ...(['Championship', 'High Roller'] as const).map((col) => h('div', null, h('div.meta', null, col), h('div.bet-kinds', null, ...FINISHES.filter((f) => f.collection === col).map((f) => pick(f.id, f.name))))));
    return this.sheet(club.name, `Club code ${club.code} · ${store.players.length}/${LEAGUE.maxPlayersPerClub} players`, [
      h('div.box', null, h('h3', null, 'Invite friends'), h('p', { style: { margin: '0 0 10px' } }, 'Share the code ', h('b', { class: 'silver' }, club.code), ' or the link. Up to eight players per club.'),
        h('div.actions-row', { style: { marginTop: 0 } }, h('button.btn.small', { type: 'button', onclick: () => copy(club.code, 'Club code') }, 'Copy code'), h('button.btn.small', { type: 'button', onclick: () => copy(invite, 'Invite link') }, 'Copy invite link'))),
      h('div.box', { style: { marginTop: '12px' } }, h('h3', null, `You: ${you.name}`),
        h('p', { style: { margin: '0 0 8px', fontSize: '14px' } }, 'Your player key signs you in on another phone or computer, or if this browser ever forgets you. Save it somewhere safe (the sign-in link is easiest: open it on any device). Keep it private — anyone with it plays as you.'),
        keyBox,
        h('div.actions-row', { style: { marginTop: '8px' } },
          h('button.btn.small', { type: 'button', onclick: () => (keyBox.textContent = token) }, 'Show key'),
          h('button.btn.small', { type: 'button', onclick: () => copy(token, 'Player key') }, 'Copy key'),
          h('button.btn.small', { type: 'button', onclick: () => copy(`${location.origin}${location.pathname}${location.search}#key=${encodeURIComponent(token)}`, 'Sign-in link') }, 'Copy sign-in link'),
          h('button.btn.small.ghost', { type: 'button', onclick: () => { if (confirm('Sign out on this device? You’ll need your player key to come back as yourself.')) { saveToken(this.net.url, null); location.href = location.pathname; } } }, 'Sign out'))),
      h('div.actions-row', { style: { marginTop: '12px' } },
        h('button.btn.blue', { type: 'button', onclick: () => this.openProfile(you.id) }, 'My stats'),
        h('button.btn', { type: 'button', onclick: () => this.openGear() }, `Milestones & gear · Luck ${you.luck}%${you.skillPoints ? ` · ${you.skillPoints} pt` : ''}`),
        h('button.btn', { type: 'button', onclick: () => this.openLeaderboard('teams') }, 'Red vs Blue')),
      this.soundBox(),
      this.reportBox(),
      this.cutsceneBox(),
      h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Your player'),
        avatarPicker({ selected: you.avatar, team: () => you.team, onPick: (a) => { this.net.send({ t: 'avatar', avatar: a }); toast('Looking sharp. Everyone on the floor sees your new look.', 'info'); } }).el),
      this.loanBox(),
      h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Table finish'), felt, h('p.meta', null, `Table default uses each room’s own finish. High Roller finishes unlock at the room limits — Champagne Gold at ${fmt(finishUnlock('gold'))}, Black Marble at ${fmt(finishUnlock('marble'))} — and lock again if your bankroll drops below. Your choice applies to every table on this device.`)),
      h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'How the season works'), h('ul', null,
        h('li', null, `Seasons are calendar months — twelve a year. Everyone starts each month with ${fmt(LEAGUE.startingBankroll)} chips, and the highest net worth when the month ends is the champion. This one ends in ${timeLeft(club.endsAt)}.`),
        h('li', null, `Reaching ${fmt(LEAGUE.goal)} is the dream: the first to do it each season gets a club-wide shout-out.`),
        h('li', null, `Ranks and rooms unlock at bankroll thresholds (${LEAGUE.rooms.filter((r) => r.minBankroll).map((r) => `${r.name} ${fmt(r.minBankroll)}`).join(', ')}). Drop below and you lose access, not your gear.`),
        h('li', null, `The house lends ${fmt(LEAGUE.loan.amount)} chips at a time, as often as you like, and automatically if you go bust, so nobody is ever knocked out. Loans count against your net worth. Anything still owed when the month ends is a default: it counts against your final standing and comes off your team’s all-time Red vs Blue total.`),
        h('li', null, 'Chips are fictional and earned only by playing. No purchases, no cash value, no cash-outs.'),
      )),
    ], { narrow: true });
  }

  /** Report a problem: a note, then the share sheet (or the clipboard) with the details attached. */
  private reportBox(): HTMLElement {
    const note = h('textarea', { id: 'report-note', rows: 3, maxlength: 1000, placeholder: 'What happened? Which table, what you tapped, what you expected.', style: { width: '100%', boxSizing: 'border-box' } }) as HTMLTextAreaElement;
    const tableId = this.lastTableId;
    const send = async () => {
      const how = await sendReport(buildReport(note.value, tableId));
      if (how === 'copied') toast('Report copied — paste it in a text or email to whoever runs your club.', 'info');
      else if (how === 'shared') { toast('Thanks — report sent.', 'win'); note.value = ''; }
      else if (how === 'failed') toast('Couldn’t share or copy the report on this device.', 'warn');
    };
    return h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Report a problem'),
      h('p.meta', { style: { margin: '0 0 8px' } }, `Sends a short report with your note, your club${tableId ? `, ${tableById(tableId)?.name ?? 'the table you were at'}` : ''} and your device — by text, email or however you share. Version ${VERSION}.`),
      note,
      h('div.actions-row', { style: { marginTop: '8px' } }, h('button.btn.small.blue', { type: 'button', onclick: () => void send() }, 'Send report')));
  }

  private soundBox(): HTMLElement {
    const st = audio.settings;
    const slider = (label: string, key: 'music' | 'sfx' | 'voices') => h('label.vol-row', null, h('span', null, label),
      h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(st[key] * 100), 'aria-label': `${label} volume`, oninput: (e: Event) => audio.set({ [key]: Number((e.target as HTMLInputElement).value) / 100 }) }));
    return h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Sound'),
      h('label.check-row', null, h('input', { type: 'checkbox', checked: st.muted, onchange: (e: Event) => audio.set({ muted: (e.target as HTMLInputElement).checked }) }), h('span', null, 'Mute everything')),
      slider('Music', 'music'), slider('Stings and effects', 'sfx'), slider('Voices', 'voices'));
  }

  private cutsceneBox(): HTMLElement {
    const you = store.you!;
    const off = cutscenesOff();
    const rank = rankFor(you.bankroll).rank.name;
    const slug = ({ Regular: 'regular', 'High Roller': 'high-roller', Whale: 'whale', Shark: 'shark', Legend: 'legend', Millionaire: 'billionaire', Billionaire: 'billionaire' } as Record<string, string>)[rank] ?? 'regular';
    const sample = (id: CutsceneId) => {
      const team = you.team ?? 'red';
      const bot = BOTS[Math.floor(Math.random() * BOTS.length)];
      const label = CUTSCENE_LIST.find((c) => c.id === id)!.label;
      void playCutscene(id, {
        team, rank: slug, bot: bot.card,
        text: { seasonMonth: store.club?.seasonLabel.split(' ')[0] ?? 'January', rankName: rank === 'Rookie' ? 'Regular' : rank, botName: bot.name, remainingTime: '00:59:59' },
        caption: id === 'bot-intros' ? `${bot.name} · Team ${bot.team === 'red' ? 'Red' : 'Blue'} · ${bot.blurb}` : `${label} (replay)`,
      });
    };
    return h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'Cutscenes'),
      h('label.check-row', null,
        h('input', { type: 'checkbox', checked: !off, onchange: (e: Event) => { try { localStorage.setItem(CUTSCENES_OFF_KEY, (e.target as HTMLInputElement).checked ? '0' : '1'); } catch { /* ignore */ } } }),
        h('span', null, 'Play cutscenes for big moments (season end, rank ups, jackpots, bot intros…)')),
      h('details', null, h('summary', null, 'Replay a cutscene'),
        h('div.cut-list', null, ...CUTSCENE_LIST.map((c) => h('button.btn.small', { type: 'button', onclick: () => sample(c.id) }, c.label)))));
  }

  private loanBox(): HTMLElement {
    const you = store.you!;
    const team = you.team === 'blue' ? 'Blue' : you.team === 'red' ? 'Red' : 'your team';
    const box = h('div.box', { style: { marginTop: '12px' } }, h('h3', null, 'House loan'));
    const take = h('button.btn.small', { type: 'button', onclick: () => {
      if (confirm(`Borrow ${fmt(LEAGUE.loan.amount)} chips from the house? Whatever you still owe when the month ends comes off Team ${team}’s all-time legacy.`)) this.net.send({ t: 'loan.take' });
    } }, `Borrow ${fmt(LEAGUE.loan.amount)}`);
    if (you.loan > 0) {
      const max = Math.min(you.loan, you.wallet);
      const repay = (n: number) => this.net.send({ t: 'loan.repay', amount: n });
      box.append(
        h('p', { style: { margin: '0 0 8px' } }, 'You owe ', h('b', null, fmt(you.loan)), ` chips. Pay it back before the month ends (in ${store.club ? timeLeft(store.club.endsAt) : 'time'}). Until then it counts against your net worth, and anything still owed then comes off Team ${team}’s legacy for good.`),
        h('div.actions-row', { style: { marginTop: 0 } },
          ...[100, 500].filter((n) => n < you.loan && n <= max).map((n) => h('button.btn.small', { type: 'button', onclick: () => repay(n) }, `Repay ${fmt(n)}`)),
          h('button.btn.small.blue', { type: 'button', disabled: max <= 0, onclick: () => repay(max) }, max >= you.loan ? `Repay all ${fmt(you.loan)}` : `Repay ${fmt(max)} (all you have)`),
          take,
        ),
      );
    } else {
      box.append(
        h('p.meta', { style: { margin: '0 0 8px' } }, `The house will front you ${fmt(LEAGUE.loan.amount)} chips any time, and automatically if you go bust. Borrow as often as you like, but whatever you still owe when the month ends comes off Team ${team}’s all-time Red vs Blue total.`),
        h('div.actions-row', { style: { marginTop: 0 } }, take),
      );
    }
    return box;
  }

  // ---- animation loop (timers + wheel) -----------------------------------------------------

  private tick = (): void => {
    cancelAnimationFrame(this.raf);
    if (!this.scrim) return;
    for (const el of this.scrim.querySelectorAll<HTMLElement>('.timer')) {
      const key = el.dataset.key!;
      const tableId = el.dataset.table!;
      const st = store.bj.get(tableId) ?? store.rl.get(tableId);
      const left = st ? store.msLeft(tableId, st.msLeft) : null;
      const total = this.timerTotals.get(key) ?? 1;
      const bar = el.firstElementChild as HTMLElement;
      bar.style.transform = `scaleX(${left == null ? 0 : Math.max(0, Math.min(1, left / total))})`;
    }
    this.wheel?.frame();
    this.raf = requestAnimationFrame(this.tick);
  };
}
