/**
 * League slot cabinets: the Red or Blue cabinet art with live reels in its 15 windows, real
 * buttons over the printed ones, credits / bet / win readouts, win lines, and the club's running
 * jackpot marquee. The reels show the real reel strips scrolling to the server's stops.
 */
import { h, store } from '../store';
import { audio } from '../audio';
import { fmt } from '../../../shared/src/chips.js';
import { PAYLINES, PAYTABLE, SCATTER_PAYS, SLOTS, STRIPS, SYMBOL_LABEL, type SlotSymbol } from '../../../shared/src/slots.js';
import type { TableDef } from '../../../shared/src/config.js';
import type { SlotView } from '../../../shared/src/protocol.js';
import cabinets from '../slotCabinets.json';
import type { HouseCtx } from './house';

const sym = (s: string) => `assets/slots/symbols/${s}.webp`;
/** Cells scrolled past before a reel lands; reel i spins a little longer than reel i-1. */
const RUN = 15;
const SPIN_MS = 700, STAGGER_MS = 170;

const ui = { stung: 0, bet: 10 as number, paytable: false, animSpin: 0, animTable: '', animStart: 0, pending: false, pendingAt: 0 };

type Box = [number, number, number, number];

export function slotScreen(ctx: HouseCtx, def: TableDef, st: SlotView): HTMLElement {
  const you = store.you!;
  const cab = cabinets.cabinets[st.cabinet] as unknown as { xEdges: number[]; yEdges: number[]; readouts: Record<string, Box>; buttons: Record<string, Box>; width: number; height: number };
  const W = cab.width, H = cab.height;
  const pct = (b: Box) => ({ left: `${(b[0] / W) * 100}%`, top: `${(b[1] / H) * 100}%`, width: `${((b[2] - b[0]) / W) * 100}%`, height: `${((b[3] - b[1]) / H) * 100}%` });
  if (!(SLOTS.bets as readonly number[]).includes(ui.bet)) ui.bet = SLOTS.bets[0];
  const last = st.last;
  const now = Date.now();
  if (last && last.spin !== ui.animSpin) {
    // A spin that just happened here, not the one already on screen when you walked up.
    const fresh = ui.pending || (ui.animTable === def.id && ui.animSpin !== 0);
    ui.animSpin = last.spin;
    ui.animTable = def.id;
    ui.animStart = now;
    ui.pending = false;
    if (fresh) {
      for (let r = 0; r < SLOTS.reels; r++) audio.sfx('reel-stop', { delayMs: SPIN_MS + STAGGER_MS * r, volume: 0.75 });
      const done = SPIN_MS + STAGGER_MS * 4 + 150;
      if (last.jackpotWon) { audio.sfx('jackpot-alarm', { delayMs: done }); audio.sfx('crowd', { delayMs: done + 400 }); audio.sfx('coin-pour', { delayMs: done + 600 }); }
      else if (last.payout >= last.bet * 10) { audio.sfx('slot-win', { delayMs: done }); audio.sfx('coin-pour', { delayMs: done + 300 }); }
      else if (last.payout > 0) { audio.sfx('win-chime', { delayMs: done }); audio.sfx('coins', { delayMs: done + 150, volume: 0.7 }); }
    }
  }
  if (ui.pending && now - ui.pendingAt > 4000) ui.pending = false;
  const elapsed = now - ui.animStart;
  const landed = !last || elapsed > SPIN_MS + STAGGER_MS * 4 + 120;
  if (last && landed && !ui.pending && last.spin !== ui.stung && last.payout >= last.bet * 10 && !last.jackpotWon) { ui.stung = last.spin; audio.sting('big-win'); }

  const cabEl = h('div.slot-cab', { class: `cab-${st.cabinet}`, style: { backgroundImage: `url(assets/slots/cabinets/league-${st.cabinet}.webp)`, aspectRatio: `${W} / ${H}` } });

  // Reels: each column scrolls through the real strip and stops on the server's result.
  const ys = cab.yEdges;
  for (let r = 0; r < SLOTS.reels; r++) {
    const col = h('div.slot-reel', { style: pct([cab.xEdges[r], ys[0], cab.xEdges[r + 1], ys[3]]) });
    const strip = STRIPS[r];
    const stop = last?.stops[r] ?? r * 5;
    const cells: string[] = [];
    for (let k = -RUN; k < SLOTS.rows; k++) cells.push(strip[(((stop + k) % strip.length) + strip.length) % strip.length]);
    const inner = h('div.slot-strip', { style: { height: `${(cells.length / SLOTS.rows) * 100}%` } },
      ...cells.map((s) => h('div.slot-cell', null, h('img', { src: sym(s), alt: '', draggable: false }))));
    if (last && !landed) {
      // Continue the same animation across redraws by starting it partway through.
      inner.style.animation = `slot-spin ${SPIN_MS + STAGGER_MS * r}ms cubic-bezier(.2,.7,.2,1.06) ${-elapsed}ms both`;
    } else if (ui.pending) {
      inner.classList.add('blur');
    }
    inner.style.setProperty('--slot-end', `${(-RUN / cells.length) * 100}%`);
    if (!ui.pending && (landed || !last)) inner.style.transform = `translateY(${(-RUN / cells.length) * 100}%)`;
    col.append(inner);
    cabEl.append(col);
  }
  const grid = last?.grid ?? null;
  // Win lines and the winning cells, once the reels have landed.
  if (last && landed && !ui.pending && (last.lines.length || last.scatter.pays)) {
    const cx = (r: number) => ((cab.xEdges[r] + cab.xEdges[r + 1]) / 2 / W) * 100;
    const cy = (row: number) => ((ys[row] + ys[row + 1]) / 2 / H) * 100;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.classList.add('slot-lines');
    for (const w of last.lines) {
      const rows = PAYLINES[w.line];
      const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      pl.setAttribute('points', rows.slice(0, w.count).map((row, r) => `${cx(r)},${cy(row)}`).join(' '));
      svg.append(pl);
      rows.slice(0, w.count).forEach((row, r) => cabEl.append(h('div.slot-hit', { style: pct([cab.xEdges[r], ys[row], cab.xEdges[r + 1], ys[row + 1]]) })));
    }
    if (last.scatter.pays && grid) grid.forEach((col, r) => col.forEach((s, row) => { if (s === 'gl-chip') cabEl.append(h('div.slot-hit.scatter', { style: pct([cab.xEdges[r], ys[row], cab.xEdges[r + 1], ys[row + 1]]) })); }));
    cabEl.append(svg);
  }

  // Readouts.
  const win = last && landed && !ui.pending ? last.payout : 0;
  cabEl.append(
    h('div.slot-readout', { style: pct(cab.readouts.credits), 'aria-label': 'Credits' }, fmt(you.wallet)),
    h('div.slot-readout', { style: pct(cab.readouts.bet), 'aria-label': 'Bet' }, fmt(ui.bet)),
    h('div.slot-readout.win', { style: pct(cab.readouts.win), 'aria-label': 'Win' }, win ? fmt(win) : '—'),
  );
  // Real buttons over the printed ones.
  const step = (d: number) => {
    const i = SLOTS.bets.indexOf(ui.bet as (typeof SLOTS.bets)[number]);
    ui.bet = SLOTS.bets[Math.max(0, Math.min(SLOTS.bets.length - 1, i + d))];
    ctx.render();
  };
  const spinning = ui.pending || (!!last && !landed);
  const spin = () => {
    if (spinning || you.wallet < ui.bet) return;
    ui.pending = true;
    ui.pendingAt = Date.now();
    audio.sfx('slot-spin', { volume: 0.8 });
    ctx.net.send({ t: 'game', tableId: def.id, op: 'spin', amount: ui.bet });
    ctx.render();
    setTimeout(() => ctx.render(), SPIN_MS + STAGGER_MS * 4 + 200);
  };
  cabEl.append(
    h('button.slot-btn', { type: 'button', style: pct(cab.buttons.paytable), 'aria-label': 'Paytable', 'aria-pressed': String(ui.paytable), onclick: () => { ui.paytable = !ui.paytable; ctx.render(); } }),
    h('button.slot-btn', { type: 'button', style: pct(cab.buttons.betDown), 'aria-label': 'Bet down', disabled: spinning || ui.bet === SLOTS.bets[0], onclick: () => step(-1) }),
    h('button.slot-btn', { type: 'button', style: pct(cab.buttons.betUp), 'aria-label': 'Bet up', disabled: spinning || ui.bet === SLOTS.bets[SLOTS.bets.length - 1], onclick: () => step(1) }),
    h('button.slot-btn.spin', { type: 'button', style: pct(cab.buttons.spin), 'aria-label': `Spin for ${ui.bet}`, disabled: spinning || you.wallet < ui.bet, onclick: spin }),
  );
  if (last && !landed) setTimeout(() => ctx.render(), SPIN_MS + STAGGER_MS * 4 + 150 - elapsed);

  const jp = store.jackpot ?? st.jackpot;
  const marquee = h('div.slot-marquee', { class: `cab-${st.cabinet}` },
    h('span.label', null, 'League Jackpot'),
    h('b', { 'aria-live': 'polite' }, fmt(jp.amount)),
    h('span.meta', null, jp.lastWinner ? `Last hit: ${jp.lastWinner} · ${fmt(jp.lastAmount ?? 0)}` : `Five crowns on a line · full jackpot on a ${SLOTS.fullJackpotBet}+ bet`));

  const banner = last && landed && !ui.pending
    ? last.jackpotWon ? h('div.slot-banner.jackpot', null, `JACKPOT! +${fmt(last.jackpotWon)}`)
      : last.payout ? h('div.slot-banner', null, `${last.payout >= last.bet * 25 ? 'Big win! ' : ''}You win ${fmt(last.payout)}${last.lines.length ? ` on ${last.lines.length} line${last.lines.length > 1 ? 's' : ''}` : ''}${last.scatter.pays ? ` · ${last.scatter.count} GL Chips` : ''}`)
      : h('div.slot-banner.quiet', null, 'No win this spin.')
    : h('div.slot-banner.quiet', null, spinning ? 'Spinning…' : `Bet ${fmt(ui.bet)} a spin across ten lines.`);

  // Full-size controls under the cabinet (the printed buttons are too small to tap on a phone).
  const controls = h('div.slot-controls', null,
    h('button.btn', { type: 'button', 'aria-label': 'Bet down', disabled: spinning || ui.bet === SLOTS.bets[0], onclick: () => step(-1) }, 'Bet −'),
    h('div.slot-bet', null, h('span.meta', null, 'Bet'), h('b', null, fmt(ui.bet))),
    h('button.btn', { type: 'button', 'aria-label': 'Bet up', disabled: spinning || ui.bet === SLOTS.bets[SLOTS.bets.length - 1], onclick: () => step(1) }, 'Bet +'),
    h('button.btn.primary.spin', { type: 'button', 'data-autofocus': true, disabled: spinning || you.wallet < ui.bet, onclick: spin }, spinning ? 'Spinning…' : `Spin ${fmt(ui.bet)}`),
    h('button.btn.small', { type: 'button', 'aria-pressed': String(ui.paytable), onclick: () => { ui.paytable = !ui.paytable; ctx.render(); } }, 'Paytable'));

  const paytable = ui.paytable ? h('div.box.slot-paytable', null, h('h3', null, 'Paytable · × your line bet (a tenth of your bet)'),
    h('div.pay-grid', null, ...(Object.keys(PAYTABLE) as SlotSymbol[]).map((s) => h('div.pay-row', null, h('img', { src: sym(s), alt: '' }),
      h('div', null, h('b', null, SYMBOL_LABEL[s]), h('div.meta', null, Object.entries(PAYTABLE[s]!).map(([n, x]) => `${n} → ${x}`).join(' · ') + (s === 'jackpot-crown' ? ' · 5 → JACKPOT' : '') + (s === 'holo-wild' ? ' · stands in for all but crowns and chips' : ''))))),
      h('div.pay-row', null, h('img', { src: sym('gl-chip'), alt: '' }), h('div', null, h('b', null, 'GL Chip (scatter)'), h('div.meta', null, Object.entries(SCATTER_PAYS).map(([n, x]) => `${n} anywhere → ${x}× bet`).join(' · ')))))) : null;

  const recent = st.recent.length ? h('div.box', null, h('h3', null, 'Big wins here'), h('ul.plain', null, ...st.recent.map((r) => h('li', null, `${r.jackpot ? '🎰 ' : ''}${r.name} · ${fmt(r.payout)}`)))) : null;

  return ctx.sheet(def.name, `Five reels · ten lines · bet ${fmt(SLOTS.bets[0])}–${fmt(SLOTS.bets[SLOTS.bets.length - 1])}`, [marquee, cabEl, banner, controls, paytable ?? h('div'), recent ?? h('div')]);
}
