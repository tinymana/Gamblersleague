/**
 * Screens for the rail games: craps, sic bo, the Big Six Money Wheel and keno. Bets go on the
 * felt's own zones (tap a spot); phones get full-size bet buttons under the felt as well.
 */
import { chipButton, chipStackEl } from '../assets';
import { h, hex, store } from '../store';
import { tableArt, zoneBox, zoneCenter, type Zone } from '../tabletops';
import { LEAGUE, meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import { CRAPS_LABEL, MAX_ODDS, SICBO_LABEL, SICBO_TOTAL_PAYS, crapsBetOpen, crapsUnit, type CrapsBet } from '../../../shared/src/dice.js';
import { KENO_PAYS, WHEEL_LABEL, WHEEL_SEGMENTS, type WheelSpot } from '../../../shared/src/draws.js';
import type { CrapsView, KenoView, RailBetView, RailView, SicBoView, WheelView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';
import { spinPopup } from './spinPopup';

export const railUi = { chip: 10, keno: [] as number[], kenoAmt: 5, kenoTable: '' };

/** When each table's current live phase started on this device (animations resume mid-way after a redraw). */
const liveSince = new Map<string, { round: number; at: number }>();
function liveElapsed(st: RailView): number {
  const cur = liveSince.get(st.tableId);
  if (st.phase !== 'live') return Infinity;
  if (!cur || cur.round !== st.round) {
    liveSince.set(st.tableId, { round: st.round, at: performance.now() });
    return 0;
  }
  return performance.now() - cur.at;
}

const canBetAt = (def: TableDef) => {
  const you = store.you!;
  return you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room));
};
const send = (ctx: HouseCtx, def: TableDef, o: Record<string, unknown>) => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: railUi.chip, ...o } as never);

// ---- shared pieces -------------------------------------------------------------------------

function chipRow(ctx: HouseCtx, def: TableDef, unitNote = ''): HTMLElement {
  const chips = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 6);
  if (!chips.includes(railUi.chip as never)) railUi.chip = chips[1] ?? chips[0];
  return h('div.chip-row', { role: 'group', 'aria-label': 'Chip value' },
    ...chips.map((d) => chipButton(d, d === railUi.chip, () => { railUi.chip = d; ctx.render(); })),
    h('span.meta', null, `Chip: ${fmt(railUi.chip)}${unitNote}`));
}

/** A transparent button over a felt zone; polygons are clipped to their shape. */
export function hot(z: Zone, attrs: Record<string, unknown>): HTMLElement {
  const box = zoneBox(z);
  const style: Record<string, string> = { ...box };
  if (z.shape === 'polygon') {
    const xs = z.points.map((p) => p[0]), ys = z.points.map((p) => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, hgt = Math.max(...ys) - y0;
    style.clipPath = `polygon(${z.points.map(([x, y]) => `${(((x - x0) / w) * 100).toFixed(2)}% ${(((y - y0) / hgt) * 100).toFixed(2)}%`).join(', ')})`;
  }
  return h('button.hot.rail-hot', { type: 'button', ...attrs, style });
}

function at(z: Zone | undefined, child: HTMLElement, cls = 'spot'): HTMLElement | '' {
  if (!z) return '';
  const c = zoneCenter(z);
  return h(`div.${cls}` as 'div', { style: { left: `${c.x}%`, top: `${c.y}%` } }, child);
}

/** Your chips on each spot (riding bets and, after a round, the ones just settled). */
function myChips(stage: HTMLElement, z: Record<string, Zone>, st: RailView, zoneOf: (b: RailBetView) => string = (b) => b.spot, splitOdds = false): void {
  const sums = new Map<string, number>(), odds = new Map<string, number>();
  for (const b of st.myBets) {
    const k = zoneOf(b);
    sums.set(k, (sums.get(k) ?? 0) + b.amount + (splitOdds ? 0 : b.odds));
    if (splitOdds && b.odds) odds.set(k, (odds.get(k) ?? 0) + b.odds);
  }
  for (const [spot, amt] of sums) stage.append(at(z[spot], chipStackEl(amt, { max: 4 }), 'spot chip-spot rail-chips'));
  // Craps odds sit just behind (beside) the bet they back, as on a real layout.
  for (const [spot, amt] of odds) {
    const el = at(z[spot], h('div.odds-chips', null, chipStackEl(amt, { max: 4 }), h('small', null, 'odds')), 'spot chip-spot rail-chips odds-spot');
    if (el) stage.append(el);
  }
}

function status(ctx: HouseCtx, def: TableDef, st: RailView, text: string): HTMLElement {
  const settled = st.myBets.filter((b) => b.payout != null);
  const net = st.phase === 'result' && settled.length ? settled.reduce((a, b) => a + b.payout! - b.amount - b.odds, 0) : null;
  return h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', null, text, net != null ? h('span', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, ` · ${net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'even'}`) : null),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, store.msLeft(def.id, st.msLeft)));
}

function phaseText(st: RailView, live: string, idle = 'Waiting for players'): string {
  return st.phase === 'betting' ? 'Place your bets' : st.phase === 'live' ? live : st.phase === 'idle' ? idle : '';
}

function betsBox(ctx: HouseCtx, def: TableDef, st: RailView, unitWord: string, extra?: (b: RailBetView) => HTMLElement | null): HTMLElement {
  const open = st.phase === 'betting' || st.phase === 'idle';
  const fresh = st.myBets.some((b) => b.fresh);
  return h('div.box', null, h('h3', null, `Your bets${def.maxTotal ? ` · ${fmt(st.myTotal)} of ${fmt(def.maxTotal)} this ${unitWord}` : ''}`),
    st.myBets.length ? h('div.mybets', null, ...st.myBets.map((b) => h('div.row', null,
      h('span', null, b.label, b.numbers ? h('span.meta', null, ` · ${b.numbers.join(' ')}`) : null, b.hits != null ? h('b', null, ` · ${b.hits} hit${b.hits === 1 ? '' : 's'}`) : null),
      h('span', null, chipStackEl(b.amount + b.odds, { max: 4 }), b.odds ? h('span.meta', null, ` (${fmt(b.odds)} odds)`) : null,
        b.payout != null ? h('b', { class: b.payout > b.amount + b.odds ? 'win-text' : b.payout === b.amount + b.odds ? '' : 'loss-text' }, b.payout > b.amount + b.odds ? ` +${fmt(b.payout - b.amount - b.odds)}` : b.payout === b.amount + b.odds ? ' push' : ' lost') : null,
        extra?.(b) ?? null)))) : h('div.meta', null, open ? `No bets yet this ${unitWord}.` : `No bets on this ${unitWord}.`),
    fresh && open ? h('button.btn.small', { type: 'button', style: { marginTop: '8px' }, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'clear' }) }, 'Clear my new bets') : null);
}

/**
 * Roll (craps) / Shake (sic bo): go now instead of waiting out the clock. With other players
 * betting, the dice go once everyone with a bet has pressed it.
 */
/** The go-now button (Roll, Shake, Spin, Deal) on shared-round tables. */
export function rollButton(ctx: HouseCtx, def: TableDef, st: { roll: RailView['roll']; phase: string; myBets: unknown[] }, label: string, icon = '🎲', verb = 'roll', press?: () => void): HTMLElement | null {
  const r = st.roll;
  if (!r || !canBetAt(def)) return null;
  const others = r.waiting - (r.can ? 1 : 0);
  return h('div.roll-row', null,
    h('button.btn.primary.roll-btn', {
      type: 'button', disabled: !r.can, 'data-autofocus': r.can || undefined,
      onclick: press ?? (() => ctx.net.send({ t: 'game', tableId: def.id, op: 'roll' })),
    }, r.ready ? `Ready ✓` : `${icon} ${label}`),
    h('span.meta', null, r.ready ? (r.waiting ? `Waiting for ${r.waiting} more player${r.waiting > 1 ? 's' : ''} (or the clock)` : '')
      : st.phase === 'betting' && !st.myBets.length ? `Place a bet, then ${verb}.` : st.phase === 'betting' ? (others > 0 ? `Goes when all ${others + 1} players with bets press it, or when the clock runs out.` : `${verb[0].toUpperCase()}${verb.slice(1)} now, or wait for the clock.`) : ''));
}

const playersRow = (st: RailView) => h('div.players-list', null, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : '')));

/** A die face with pips. */
function dieEl(n: number, extra = ''): HTMLElement {
  const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const el = h('div.die', { class: extra, role: 'img', 'aria-label': `${n}` });
  for (let i = 0; i < 9; i++) el.append(h('i', { class: PIPS[n]?.includes(i) ? 'on' : '' }));
  return el;
}

function diceRow(st: { phase: string; dice: number[] | null }, elapsed: number, rollMs: number): HTMLElement {
  const row = h('div.dice-row', { 'aria-live': 'polite' });
  if (!st.dice) return row;
  const rolling = st.phase === 'live' && elapsed < rollMs - 150;
  st.dice.forEach((d, i) => {
    const face = rolling ? 1 + ((Math.floor(elapsed / 90) + i * 2) % 6) : d;
    const el = dieEl(face, rolling ? 'rolling' : 'landed');
    if (rolling) el.style.animationDelay = `-${elapsed}ms`;
    row.append(el);
  });
  return row;
}

/** Keep redrawing while something animates (dice tumbling, the wheel turning). */
function tick(ctx: HouseCtx, ms = 90): void {
  setTimeout(() => ctx.render(), ms);
}

// ---- sic bo --------------------------------------------------------------------------------

const SICBO_SPOTS = ['small', 'big', ...Array.from({ length: 14 }, (_, i) => `total_${i + 4}`), ...[1, 2, 3, 4, 5, 6].map((n) => `single_${n}`)];

export function sicBoScreen(ctx: HouseCtx, def: TableDef, st: SicBoView): HTMLElement {
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = canBetAt(def);
  const open = st.phase === 'betting' || st.phase === 'idle';
  const elapsed = liveElapsed(st);
  const stage = h('div.stage.house-stage.rail-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  const total = st.dice ? st.dice[0] + st.dice[1] + st.dice[2] : null;
  const triple = !!st.dice && st.dice[0] === st.dice[1] && st.dice[1] === st.dice[2];
  const landed = st.phase === 'result';
  const hits = (spot: string) => landed && total != null && (spot === 'small' ? !triple && total <= 10 : spot === 'big' ? !triple && total >= 11 : spot === `total_${total}` || (spot.startsWith('single_') && st.dice!.includes(Number(spot.slice(7)))));
  for (const spot of SICBO_SPOTS) {
    if (!z[spot]) continue;
    stage.append(hot(z[spot], { disabled: !canBet || !open, class: hits(spot) ? 'hit' : '', 'aria-label': `Bet ${railUi.chip} on ${SICBO_LABEL(spot)}`, onclick: () => send(ctx, def, { spot }) }));
  }
  myChips(stage, z, st);
  stage.append(h('div.rail-center', null, diceRow(st, elapsed, LEAGUE.timers.sicBoShakeMs)));
  if (st.phase === 'live' && elapsed < LEAGUE.timers.sicBoShakeMs) tick(ctx);
  const text = st.phase === 'result' && total != null ? `${st.dice!.join(' · ')} — total ${total}${triple ? ', triple!' : total <= 10 ? ', Small' : ', Big'}` : phaseText(st, 'Shaking the dome…');
  const btn = (spot: string, label: string) => h('button.btn', { type: 'button', disabled: !canBet || !open, class: hits(spot) ? 'hit' : '', onclick: () => send(ctx, def, { spot }) }, label);
  const controls = h('div.controls', null,
    rollButton(ctx, def, st, 'Shake', '🎲', 'shake'),
    canBet ? chipRow(ctx, def) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    canBet ? h('div.rail-buttons', null,
      h('div.rail-group', null, btn('small', 'Small 4–10 · 1:1'), btn('big', 'Big 11–17 · 1:1')),
      h('div.rail-group.grid7', null, ...Array.from({ length: 14 }, (_, i) => i + 4).map((n) => btn(`total_${n}`, `${n} · ${SICBO_TOTAL_PAYS[n]}:1`))),
      h('div.rail-group.grid6', null, ...[1, 2, 3, 4, 5, 6].map((n) => btn(`single_${n}`, `Single ${n}`)))) : null,
    betsBox(ctx, def, st, 'shake'),
    h('div', null, h('div.meta', null, 'Last shakes (newest first)'), h('div.road.dice-road', null, ...st.history.slice(0, 12).map((d) => h('span.bead.dice', null, d.join(''))))),
    playersRow(st));
  return ctx.sheet(def.name, `Small/Big 1:1 · totals up to 60:1 · singles 1–3:1 · ${fmt(def.minBet)}–${fmt(def.maxBet)} per spot`, [stage, status(ctx, def, st, text), controls]);
}

// ---- Big Six -------------------------------------------------------------------------------

const WHEEL_SPOTS: WheelSpot[] = ['one', 'two', 'five', 'ten', 'twenty', 'special'];
const WHEEL_COLOR: Record<WheelSpot, string> = { one: '#e8e2cf', two: '#3b82f6', five: '#22c55e', ten: '#a855f7', twenty: '#f97316', special: '#d4a017' };
const WHEEL_TEXT: Record<WheelSpot, string> = { one: '$1', two: '$2', five: '$5', ten: '$10', twenty: '$20', special: 'GL' };

/** The money wheel, drawn once per table and turned to the server's segment. */
class MoneyWheel {
  readonly canvas = document.createElement('canvas');
  private angle = 0;
  private spin: { round: number; from: number; to: number; start: number } | null = null;
  private raf = 0;
  constructor() {
    this.canvas.width = 420;
    this.canvas.height = 420;
    this.canvas.className = 'money-wheel';
    this.canvas.setAttribute('role', 'img');
    this.draw();
  }

  update(st: WheelView): void {
    const n = WHEEL_SEGMENTS.length;
    const seg = (Math.PI * 2) / n;
    if (st.segment != null && (st.phase === 'live' || st.phase === 'result')) {
      // Segment i is centred at angle i·seg from the pointer when the wheel is at 0: stop with it under the pointer.
      const target = -st.segment * seg;
      if (!this.spin || this.spin.round !== st.round) {
        const base = this.angle - (this.angle % (Math.PI * 2));
        const to = base - Math.PI * 2 * 5 + target;
        if (st.phase === 'result') {
          this.angle = target;
          this.spin = { round: st.round, from: target, to: target, start: 0 };
        } else this.spin = { round: st.round, from: this.angle, to, start: performance.now() };
        this.loop();
      }
    }
    this.canvas.setAttribute('aria-label', st.landed ? `Money wheel stopped on ${WHEEL_TEXT[st.landed as WheelSpot]}` : st.phase === 'live' ? 'Money wheel spinning' : 'Money wheel');
  }

  private loop(): void {
    cancelAnimationFrame(this.raf);
    const step = () => {
      if (!this.spin) return;
      const dur = LEAGUE.timers.wheelSpinMs - 200;
      const t = this.spin.start ? Math.min(1, (performance.now() - this.spin.start) / dur) : 1;
      const ease = 1 - Math.pow(1 - t, 3);
      this.angle = this.spin.from + (this.spin.to - this.spin.from) * ease;
      this.draw();
      if (t < 1) this.raf = requestAnimationFrame(step);
    };
    step();
  }

  private draw(): void {
    const c = this.canvas.getContext('2d')!;
    const W = this.canvas.width, R = W / 2 - 14, cx = W / 2, cy = W / 2;
    const n = WHEEL_SEGMENTS.length, seg = (Math.PI * 2) / n;
    c.clearRect(0, 0, W, W);
    c.save();
    c.translate(cx, cy);
    c.beginPath(); c.arc(0, 0, R + 10, 0, Math.PI * 2); c.fillStyle = '#1b2233'; c.fill();
    c.lineWidth = 4; c.strokeStyle = '#d4a017'; c.stroke();
    for (let i = 0; i < n; i++) {
      // Pointer at the top (-π/2); segment i centred there when angle = -i·seg.
      const a0 = -Math.PI / 2 + this.angle + i * seg - seg / 2;
      const spot = WHEEL_SEGMENTS[i];
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R, a0, a0 + seg); c.closePath();
      c.fillStyle = WHEEL_COLOR[spot]; c.fill();
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1; c.stroke();
      c.save();
      c.rotate(a0 + seg / 2);
      c.translate(R - 24, 0);
      c.rotate(Math.PI / 2);
      c.fillStyle = spot === 'one' ? '#1b2233' : '#fff';
      c.font = `800 ${spot === 'special' || spot === 'twenty' || spot === 'ten' ? 11 : 12}px Saira, sans-serif`;
      c.textAlign = 'center';
      c.fillText(WHEEL_TEXT[spot], 0, 4);
      c.restore();
    }
    c.beginPath(); c.arc(0, 0, R * 0.42, 0, Math.PI * 2); c.fillStyle = '#0d1424'; c.fill();
    c.lineWidth = 3; c.strokeStyle = '#d4a017'; c.stroke();
    c.fillStyle = '#ffc94d'; c.font = '900 34px Saira, sans-serif'; c.textAlign = 'center'; c.fillText('GL', 0, 12);
    c.restore();
    // The leather flapper.
    c.beginPath(); c.moveTo(cx - 11, 4); c.lineTo(cx + 11, 4); c.lineTo(cx, 30); c.closePath();
    c.fillStyle = '#ffc94d'; c.fill(); c.strokeStyle = '#000'; c.lineWidth = 1.5; c.stroke();
  }
}
const wheels = new Map<string, MoneyWheel>();

export function wheelScreen(ctx: HouseCtx, def: TableDef, st: WheelView): HTMLElement {
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = canBetAt(def);
  const open = st.phase === 'betting' || st.phase === 'idle';
  let wheel = wheels.get(def.id);
  if (!wheel) wheels.set(def.id, (wheel = new MoneyWheel()));
  wheel.update(st);
  const stage = h('div.stage.house-stage.rail-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  for (const spot of WHEEL_SPOTS) {
    if (!z[spot]) continue;
    stage.append(hot(z[spot], { disabled: !canBet || !open, class: st.landed === spot ? 'hit' : '', 'aria-label': `Bet ${railUi.chip} on ${WHEEL_LABEL[spot]}`, onclick: () => send(ctx, def, { spot }) }));
  }
  myChips(stage, z, st);
  const text = st.phase === 'result' && st.landed ? `${WHEEL_TEXT[st.landed as WheelSpot]} — ${WHEEL_LABEL[st.landed as WheelSpot].split('· ')[1]}` : phaseText(st, 'Round she goes…');
  const controls = h('div.controls', null,
    rollButton(ctx, def, st, 'Spin', '🎡', 'spin'),
    canBet ? chipRow(ctx, def) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    canBet ? h('div.rail-buttons', null, h('div.rail-group.grid3', null, ...WHEEL_SPOTS.map((s) => h('button.btn', { type: 'button', disabled: !open, class: `wheel-${s}${st.landed === s ? ' hit' : ''}`, onclick: () => send(ctx, def, { spot: s }) }, WHEEL_LABEL[s])))) : null,
    betsBox(ctx, def, st, 'spin'),
    h('div', null, h('div.meta', null, 'Last spins (newest first)'), h('div.road', null, ...st.history.slice(0, 16).map((s) => h('span.bead.wheel-bead', { style: { background: WHEEL_COLOR[s as WheelSpot], color: s === 'one' ? '#1b2233' : '#fff' } }, WHEEL_TEXT[s as WheelSpot])))),
    playersRow(st));
  const settled = st.myBets.filter((b) => b.payout != null);
  const net = settled.length ? settled.reduce((a, b) => a + b.payout! - b.amount, 0) : null;
  spinPopup({
    key: `${def.id}:${st.round}`, phase: st.phase === 'live' ? 'spinning' : st.phase === 'result' ? 'result' : 'other', canvas: wheel.canvas, title: def.name,
    result: st.landed ? h('span.wheel-num.money', { style: { background: WHEEL_COLOR[st.landed as WheelSpot], color: st.landed === 'one' ? '#1b2233' : '#fff' } }, WHEEL_TEXT[st.landed as WheelSpot]) : null,
    caption: st.phase === 'result' && st.landed ? `${text}${net != null ? ` · ${net > 0 ? `you won ${fmt(net)}` : net < 0 ? `you lost ${fmt(-net)}` : 'even'}` : ''}` : undefined,
  });
  return ctx.sheet(def.name, `$1 1:1 · $2 2:1 · $5 5:1 · $10 10:1 · $20 20:1 · GL 24:1 · ${fmt(def.minBet)}–${fmt(def.maxBet)} per spot`,
    [stage, status(ctx, def, st, text), controls]);
}

// ---- craps ---------------------------------------------------------------------------------

const CRAPS_GROUPS: { title: string; bets: CrapsBet[] }[] = [
  { title: 'Line', bets: ['pass', 'dont_pass', 'come', 'dont_come'] },
  { title: 'Place (off on the come-out)', bets: ['point_4', 'point_5', 'point_6', 'point_8', 'point_9', 'point_10'] },
  { title: 'Field and Big 6/8', bets: ['field', 'big_6', 'big_8'] },
  { title: 'Hardways', bets: ['hard_4', 'hard_6', 'hard_8', 'hard_10'] },
  { title: 'One roll', bets: ['any_seven', 'any_craps', 'horn_2', 'horn_3', 'horn_11', 'horn_12', 'horn', 'c_and_e'] },
];

export function crapsScreen(ctx: HouseCtx, def: TableDef, st: CrapsView): HTMLElement {
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = canBetAt(def);
  const open = st.phase === 'betting' || st.phase === 'idle';
  const elapsed = liveElapsed(st);
  const stage = h('div.stage.house-stage.rail-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  const amountFor = (bet: CrapsBet) => {
    const u = crapsUnit(bet);
    return Math.max(u, Math.ceil(railUi.chip / u) * u);
  };
  const place = (bet: CrapsBet) => send(ctx, def, { spot: bet, amount: amountFor(bet) });
  const closed = (bet: CrapsBet) => !!crapsBetOpen(bet, st.point);
  for (const bet of Object.keys(CRAPS_LABEL) as CrapsBet[]) {
    if (!z[bet]) continue;
    stage.append(hot(z[bet], { disabled: !canBet || !open || closed(bet), 'aria-label': `Bet ${amountFor(bet)} on ${CRAPS_LABEL[bet]}`, onclick: () => place(bet) }));
  }
  // Come bets that moved to a point sit low in that number's box; Don't Come bets sit in the strip
  // across its top (behind the number, as on a real layout), so the two never stack on each other or the puck.
  const boxes: Record<string, Zone> = { ...z };
  for (const n of [4, 5, 6, 8, 9, 10]) {
    const pz = z[`point_${n}`];
    if (pz?.shape !== 'rect') continue;
    const [x0, y0, x1, y1] = pz.bounds;
    boxes[`dc_${n}`] = { ...pz, bounds: [x0, y0, x1, y0 + (y1 - y0) * 0.36] };
    boxes[`come_${n}`] = { ...pz, bounds: [x0, y1 - (y1 - y0) * 0.36, x1, y1] };
  }
  myChips(stage, boxes, st, (b) => (b.point && b.spot === 'come' ? `come_${b.point}` : b.point && b.spot === 'dont_come' ? `dc_${b.point}` : b.spot), true);
  // The puck: ON over the point, OFF in the Don't Come box on the come-out.
  stage.append(at(st.point ? z[`point_${st.point}`] : z.dont_come, h('span.puck', { class: st.point ? 'on' : 'off' }, st.point ? 'ON' : 'OFF'), 'spot puck-spot'));
  stage.append(h('div.rail-center.craps-dice', null, diceRow(st, elapsed, LEAGUE.timers.crapsRollMs)));
  if (st.phase === 'live' && elapsed < LEAGUE.timers.crapsRollMs) tick(ctx);
  const text = st.phase === 'live' ? `${st.shooter ?? 'The house'} is rolling…` : st.phase === 'result' || (st.phase === 'betting' && st.dice) ? st.call : phaseText(st, '');
  // Odds, front and centre: every line or come bet with a point gets a row to take (or lay) odds behind it.
  const TRUE_ODDS: Record<number, [string, string]> = { 4: ['2:1', '1:2'], 10: ['2:1', '1:2'], 5: ['3:2', '2:3'], 9: ['3:2', '2:3'], 6: ['6:5', '5:6'], 8: ['6:5', '5:6'] };
  const oddsRows = open && canBet ? st.myBets.flatMap((b) => {
    if (!['pass', 'dont_pass', 'come', 'dont_come'].includes(b.spot) || b.payout != null) return [];
    const pt = b.spot === 'pass' || b.spot === 'dont_pass' ? (b.fresh ? null : st.point) : b.point;
    if (pt == null) return [];
    const lay = b.spot.startsWith('dont');
    const max = b.amount * MAX_ODDS, room = max - b.odds;
    const add = (amount: number) => send(ctx, def, { spot: `odds:${b.id}`, amount });
    return [h('div.odds-row', null,
      h('div', null, h('b', null, `${lay ? 'Lay' : 'Take'} odds · ${b.label}${b.point ? '' : ` (point ${pt})`}`),
        h('small', null, `${b.odds ? `${fmt(b.odds)} of ${fmt(max)} on` : `Up to ${fmt(max)} (${MAX_ODDS}×)`} · pays ${TRUE_ODDS[pt][lay ? 1 : 0]}, no house edge`)),
      room > 0 ? h('div.odds-btns', null,
        h('button.btn.small', { type: 'button', onclick: () => add(Math.min(room, railUi.chip)) }, `+${fmt(Math.min(room, railUi.chip))}`),
        room > railUi.chip ? h('button.btn.small.primary', { type: 'button', onclick: () => add(room) }, `Max ${fmt(room)}`) : null)
        : h('span.meta', null, 'Full odds'))];
  }) : [];
  const controls = h('div.controls', null,
    h('p.craps-call', null, st.point ? h('b', null, `Point: ${st.point}`) : h('b', null, 'Come-out roll'), st.shooter ? ` · ${st.shooter} has the dice` : ''),
    oddsRows.length ? h('div.odds-box', null, ...oddsRows) : null,
    canBet ? chipRow(ctx, def, ' · Horn rounds up to a multiple of 4') : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    canBet ? h('div.rail-buttons.craps-buttons', null, ...CRAPS_GROUPS.map((g) => h('div', null, h('div.meta', null, g.title),
      h('div.rail-group', { class: g.bets.length > 4 ? 'grid4' : '' }, ...g.bets.map((bet) => h('button.btn', { type: 'button', disabled: !open || closed(bet), onclick: () => place(bet) }, CRAPS_LABEL[bet])))))) : null,
    // After the bets in the page, but pinned to the bottom of a phone screen, so it's always in reach.
    rollButton(ctx, def, st, 'Roll'),
    betsBox(ctx, def, st, 'roll'),
    h('div', null, h('div.meta', null, 'Last rolls (newest first)'), h('div.road', null, ...st.history.slice(0, 18).map((t) => h('span.bead', { class: t === 7 ? 'banker' : st.point === t ? 'player' : '' }, String(t))))),
    playersRow(st));
  return ctx.sheet(def.name, `Pass/Come 1:1 · odds up to ${MAX_ODDS}× at true odds · ${fmt(def.minBet)}–${fmt(def.maxBet)} per bet`, [stage, status(ctx, def, st, text), controls]);
}

// ---- keno ----------------------------------------------------------------------------------

export function kenoScreen(ctx: HouseCtx, def: TableDef, st: KenoView): HTMLElement {
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = canBetAt(def);
  const open = st.phase === 'betting' || st.phase === 'idle';
  if (railUi.kenoTable !== def.id) { railUi.kenoTable = def.id; railUi.keno = []; }
  const marked = new Set(railUi.keno);
  const drawn = new Set(st.phase === 'betting' || st.phase === 'idle' ? st.last : st.drawn);
  const mine = new Set(st.myBets.flatMap((b) => b.numbers ?? []));
  const toggle = (n: number) => {
    if (!open || !canBet) return;
    if (marked.has(n)) railUi.keno = railUi.keno.filter((x) => x !== n);
    else if (railUi.keno.length < 10) railUi.keno = [...railUi.keno, n];
    ctx.render();
  };
  const cls = (n: number) => [marked.has(n) ? 'sel' : '', drawn.has(n) ? (mine.has(n) || marked.has(n) ? 'hit' : 'drawn') : '', mine.has(n) ? 'mine' : ''].filter(Boolean).join(' ');
  const stage = h('div.stage.house-stage.rail-stage.keno-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  for (let n = 1; n <= 80; n++) {
    const zone = z[`number_${n}`];
    if (zone) stage.append(hot(zone, { class: cls(n), disabled: !canBet || !open, 'aria-pressed': String(marked.has(n)), 'aria-label': `Number ${n}${drawn.has(n) ? ', drawn' : ''}`, onclick: () => toggle(n) }));
  }
  const last = st.drawn[st.drawn.length - 1];
  const amounts = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 5);
  if (!amounts.includes(railUi.kenoAmt as never)) railUi.kenoAmt = amounts[1] ?? amounts[0];
  const n = railUi.keno.length;
  const pays = n ? Object.entries(KENO_PAYS[n]).map(([hits, m]) => `${hits} = ${m}×`).join(' · ') : '';
  const quick = () => {
    const want = n || 5;
    const pool = Array.from({ length: 80 }, (_, i) => i + 1);
    const pick: number[] = [];
    while (pick.length < want) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    railUi.keno = pick.sort((a, b) => a - b);
    ctx.render();
  };
  const grid = h('div.keno-grid', { role: 'group', 'aria-label': 'Keno numbers' },
    ...Array.from({ length: 80 }, (_, i) => i + 1).map((k) => h('button', { type: 'button', class: cls(k), disabled: !canBet || !open, 'aria-pressed': String(marked.has(k)), onclick: () => toggle(k) }, String(k))));
  const text = st.phase === 'live' ? `Ball ${st.drawn.length} of 20${last ? `: ${last}` : ''}` : st.phase === 'result' ? 'The draw is in' : phaseText(st, '');
  const controls = h('div.controls', null,
    h('div.keno-balls', { 'aria-label': `Drawn: ${st.drawn.join(', ') || 'none yet'}` }, ...(st.phase === 'live' || st.phase === 'result' ? st.drawn : []).map((b) => h('span', { class: mine.has(b) ? 'hit' : '' }, String(b)))),
    canBet ? h('div.box', null,
      h('h3', null, n ? `Your ticket · Pick ${n}` : 'Mark 1 to 10 numbers'),
      n ? h('p.meta', null, railUi.keno.join(' · '), h('br'), `Pays (total back per chip): ${pays}`) : h('p.meta', null, 'Tap numbers on the board, or Quick pick.'),
      grid,
      h('div.chip-row', { role: 'group', 'aria-label': 'Ticket price' }, ...amounts.map((d) => chipButton(d, d === railUi.kenoAmt, () => { railUi.kenoAmt = d; ctx.render(); })), h('span.meta', null, `Ticket: ${fmt(railUi.kenoAmt)}`)),
      h('div.actions-row.go-row', null,
        h('button.btn.primary', { type: 'button', disabled: !open || !n, onclick: () => { ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', numbers: railUi.keno, amount: railUi.kenoAmt } as never); } }, n ? `Play ticket · ${fmt(railUi.kenoAmt)}` : 'Play ticket'),
        h('button.btn', { type: 'button', disabled: !open, onclick: quick }, 'Quick pick'),
        h('button.btn', { type: 'button', disabled: !n, onclick: () => { railUi.keno = []; ctx.render(); } }, 'Clear marks'))) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    betsBox(ctx, def, st, 'draw'),
    playersRow(st));
  return ctx.sheet(def.name, `20 balls from 80 every ${LEAGUE.timers.kenoBetMs / 1000}s · up to 5 tickets · ${fmt(def.minBet)}–${fmt(def.maxBet)} a ticket`, [stage, status(ctx, def, st, text), controls]);
}
