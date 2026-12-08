/** Red Dog: two cards up, bet Inside or Outside on the felt or the buttons, the third card settles it. */
import { cardEl, chipButton, chipStackEl } from '../assets';
import { h, hex, store } from '../store';
import { cardBox, tableArt, zoneCenter, type Zone } from '../tabletops';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import type { CardView } from '../../../shared/src/cards.js';
import type { RedDogView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';
import { hot, rollButton } from './rail';
import { RD_SIDES, type RdSide } from '../../../shared/src/reddog.js';

const ui = { chip: 10 };

function cardAt(z: Zone | undefined, c: CardView | undefined): HTMLElement | '' {
  if (!z || !c) return '';
  const el = cardEl(c);
  el.classList.add('slot-card');
  Object.assign(el.style, cardBox(z));
  return el;
}

export function redDogScreen(ctx: HouseCtx, def: TableDef, st: RedDogView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room));
  const open = st.phase === 'betting' || st.phase === 'idle';
  const bet = (side: RdSide) => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', spot: side, amount: ui.chip } as never);
  const stage = h('div.stage.house-stage.rail-stage.reddog-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} },
    cardAt(z.opening_card_1, st.cards[0]), cardAt(z.opening_card_2, st.cards[1]), cardAt(z.reveal_card_1, st.cards[2]));
  // The felt's Inside and Outside boxes are the bet spots; your chips sit on them.
  for (const side of RD_SIDES) {
    const zone = z[side];
    if (!zone) continue;
    const mine = st.myBets.filter((b) => b.spot === side).reduce((a, b) => a + b.amount, 0);
    const won = st.outcome === side;
    stage.append(hot(zone, {
      disabled: !canBet || !open || !st.sides, class: won ? 'hit' : '',
      'aria-label': `Bet ${fmt(ui.chip)} on ${side}${st.sides ? `, pays ${st.sides[side].pays}` : ''}`, onclick: () => bet(side),
    }));
    if (mine) {
      const c = zoneCenter(zone);
      stage.append(h('div.spot.chip-spot.rail-chips', { style: { left: `${c.x}%`, top: `${c.y}%` } }, chipStackEl(mine, { max: 5 })));
    }
  }
  const settled = st.myBets.filter((b) => b.payout != null);
  const net = st.phase === 'result' && settled.length ? settled.reduce((a, b) => a + b.payout! - b.amount, 0) : null;
  const sp = st.spread;
  const text = st.phase === 'betting' && sp != null ? `Spread of ${sp}. Inside or outside?`
    : st.phase === 'live' ? 'Third card…'
    : st.phase === 'result' && st.outcome ? (st.outcome === 'post' ? 'On the post! The house takes it.' : st.outcome === 'inside' ? 'Inside wins!' : 'Outside wins!')
    : 'Waiting for players';
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', null, text, net != null ? h('span', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, ` · ${net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'even'}`) : null),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, store.msLeft(def.id, st.msLeft)));
  const chips = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 6);
  if (!chips.includes(ui.chip as never)) ui.chip = chips[1] ?? chips[0];
  const sideBtn = (side: RdSide) => h('button.btn.rd-side', { type: 'button', class: side, disabled: !canBet || !open || !st.sides, onclick: () => bet(side) },
    h('b', null, side === 'inside' ? 'Inside' : 'Outside'),
    h('small', null, st.sides ? `${st.sides[side].ranks} of 13 ranks · pays ${st.sides[side].pays}` : side === 'inside' ? 'Between the two cards' : 'Below or above them'));
  const fresh = st.myBets.some((b) => b.fresh);
  const controls = h('div.controls', null,
    canBet ? h('div.rd-sides', null, sideBtn('inside'), sideBtn('outside')) : null,
    rollButton(ctx, def, st, 'Draw', '🃏', 'draw'),
    canBet ? h('div.chip-row', { role: 'group', 'aria-label': 'Chip value' }, ...chips.map((d) => chipButton(d, d === ui.chip, () => { ui.chip = d; ctx.render(); })), h('span.meta', null, `Chip: ${fmt(ui.chip)}`)) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    h('div.box', null, h('h3', null, 'Your bets'),
      st.myBets.length ? h('div.mybets', null, ...st.myBets.map((b) => h('div.row', null, h('span', null, b.label), h('span', null, chipStackEl(b.amount, { max: 4 }),
        b.payout != null ? h('b', { class: b.payout > b.amount ? 'win-text' : 'loss-text' }, b.payout > b.amount ? ` +${fmt(b.payout - b.amount)}` : ' lost') : null)))) : h('div.meta', null, open ? 'No bets yet this hand.' : 'Sitting this hand out.'),
      fresh && open ? h('button.btn.small', { type: 'button', style: { marginTop: '8px' }, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'clear' }) }, 'Take it back') : null),
    h('div', null, h('div.meta', null, 'Recent hands: spread, and which side won (newest first)'),
      h('div.road', null, ...st.history.slice(0, 16).map((x) => h('span.bead', { class: x.won === 'inside' ? 'player' : x.won === 'outside' ? 'banker' : '', title: x.won }, `${x.spread}${x.won === 'inside' ? 'I' : x.won === 'outside' ? 'O' : '·'}`)))),
    h('div.players-list', null, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : ''))));
  return ctx.sheet(def.name, `Two cards up · bet Inside or Outside · ${fmt(def.minBet)}–${fmt(def.maxBet)} per bet`, [stage, status, controls]);
}
