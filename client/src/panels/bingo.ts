/** Bingo: your first card sits on the felt, every card also shows below; balls come out one at a time. */
import { chipButton } from '../assets';
import { h, hex, store } from '../store';
import { tableArt, zoneBox } from '../tabletops';
import { LEAGUE, meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import { BINGO_BALLS, BINGO_PAYS } from '../../../shared/src/draws.js';
import type { BingoView, RailBetView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';

const ui = { amount: 5 };
const LETTER = (n: number) => 'BINGO'[Math.floor((n - 1) / 15)];

function cardGrid(b: RailBetView, drawn: Set<number>): HTMLElement {
  const grid = h('div.bingo-card', { role: 'grid', 'aria-label': `${b.label}${b.hits ? `, ${b.hits} line${b.hits === 1 ? '' : 's'}` : ''}` });
  for (const L of 'BINGO') grid.append(h('span.bingo-head', null, L));
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const n = b.numbers![c * 5 + r];
    grid.append(h('span', { class: n === 0 ? 'free daub' : drawn.has(n) ? 'daub' : '' }, n === 0 ? '★' : String(n)));
  }
  return grid;
}

export function bingoScreen(ctx: HouseCtx, def: TableDef, st: BingoView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room));
  const open = st.phase === 'betting' || st.phase === 'idle';
  const drawn = new Set(st.phase === 'live' || st.phase === 'result' ? st.drawn : []);
  const cards = st.myBets.filter((b) => b.numbers);
  const stage = h('div.stage.house-stage.rail-stage.bingo-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  const first = cards[0];
  if (first) {
    for (let c = 0; c < 5; c++) for (let r = 0; r < 5; r++) {
      const zone = z[`card_${c + 1}_${r + 1}`];
      if (!zone) continue;
      const n = first.numbers![c * 5 + r];
      stage.append(h('div.bingo-cell', { style: zoneBox(zone), class: n === 0 || drawn.has(n) ? 'daub' : '' }, n === 0 ? '★' : String(n)));
    }
  }
  const last = st.drawn[st.drawn.length - 1];
  const amounts = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 5);
  if (!amounts.includes(ui.amount as never)) ui.amount = amounts[1] ?? amounts[0];
  const settled = cards.filter((b) => b.payout != null);
  const net = st.phase === 'result' && settled.length ? settled.reduce((a, b) => a + b.payout! - b.amount, 0) : null;
  const text = st.phase === 'live' ? `Ball ${st.drawn.length} of ${BINGO_BALLS}${last ? `: ${LETTER(last)}-${last}` : ''}` : st.phase === 'result' ? 'That’s the game' : st.phase === 'betting' ? 'Buy your cards' : 'Waiting for players';
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', null, text, net != null ? h('span', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, ` · ${net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'even'}`) : null),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, store.msLeft(def.id, st.msLeft)));
  const controls = h('div.controls', null,
    h('div.keno-balls.bingo-balls', { 'aria-label': `Drawn: ${st.drawn.join(', ') || 'none yet'}` }, ...[...drawn].map((b) => h('span', { class: cards.some((c) => c.numbers!.includes(b)) ? 'hit' : '' }, h('small', null, LETTER(b)), String(b)))),
    canBet ? h('div.box', null,
      h('h3', null, `Buy cards · ${cards.length} of 4 this game`),
      h('div.chip-row', { role: 'group', 'aria-label': 'Card price' }, ...amounts.map((d) => chipButton(d, d === ui.amount, () => { ui.amount = d; ctx.render(); })), h('span.meta', null, `Card: ${fmt(ui.amount)}`)),
      h('div.actions-row', null,
        h('button.btn.primary', { type: 'button', disabled: !open || cards.length >= 4, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: ui.amount } as never) }, `Buy a card · ${fmt(ui.amount)}`),
        cards.some((b) => b.fresh) && open ? h('button.btn', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'clear' }) }, 'Return my cards') : null)) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    cards.length ? h('div.bingo-cards', null, ...cards.map((b) => h('div.bingo-wrap', null,
      h('div.meta', null, `${b.label} · ${fmt(b.amount)}`, b.hits ? h('b', null, ` · ${b.hits} line${b.hits === 1 ? '' : 's'}`) : null,
        b.payout != null ? h('b', { class: b.payout > b.amount ? 'win-text' : b.payout === b.amount ? '' : 'loss-text' }, b.payout > b.amount ? ` +${fmt(b.payout - b.amount)}` : b.payout === b.amount ? ' even' : ' lost') : null),
      cardGrid(b, drawn)))) : h('p.meta', null, open ? 'No cards yet this game. Each card is dealt at random when you buy it.' : 'No cards this game.'),
    h('div.players-list', null, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : ''))));
  const pays = `1 line ${BINGO_PAYS.lines[1]}× · 2 lines ${BINGO_PAYS.lines[2]}× · 3+ lines ${BINGO_PAYS.lines[3]}× · four corners +${BINGO_PAYS.corners}×`;
  return ctx.sheet(def.name, `${BINGO_BALLS} balls from 75 every ${LEAGUE.timers.bingoBetMs / 1000}s · ${pays}`, [stage, status, controls]);
}
