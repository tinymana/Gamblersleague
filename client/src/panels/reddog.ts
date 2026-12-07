/** Red Dog: the two opening cards and the third sit on the felt; raise while the spread is up. */
import { cardEl, chipButton, chipStackEl } from '../assets';
import { h, hex, store } from '../store';
import { cardBox, tableArt, zoneCenter, type Zone } from '../tabletops';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import type { CardView } from '../../../shared/src/cards.js';
import type { RedDogView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';
import { rollButton } from './rail';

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
  const mine = st.myBets[0];
  const stage = h('div.stage.house-stage.rail-stage.reddog-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} },
    cardAt(z.opening_card_1, st.cards[0]), cardAt(z.opening_card_2, st.cards[1]), cardAt(z.reveal_card_1, st.cards[2]));
  if (mine && z.inside) {
    const c = zoneCenter(z.inside);
    stage.append(h('div.spot.chip-spot.rail-chips', { style: { left: `${c.x}%`, top: `${c.y}%` } }, chipStackEl(mine.amount + mine.odds, { max: 5 })));
  }
  const o = st.opening;
  const call = !o ? '' : o.kind === 'consecutive' ? 'Consecutive: a push' : o.kind === 'pair' ? 'A pair! Three of a kind pays 11 to 1' : `Spread of ${o.spread}: pays ${st.pays} to 1`;
  const settled = st.myBets.filter((b) => b.payout != null);
  const net = st.phase === 'result' && settled.length ? settled.reduce((a, b) => a + b.payout! - b.amount - b.odds, 0) : null;
  const text = st.phase === 'betting' ? 'Antes, please' : st.phase === 'live' ? (st.deciding ? `${call}. Raise or stand?` : call || 'Cards coming…') : st.phase === 'result' ? call : 'Waiting for players';
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', null, text, net != null ? h('span', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, ` · ${net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'push'}`) : null),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, store.msLeft(def.id, st.msLeft)));
  const chips = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 6);
  if (!chips.includes(ui.chip as never)) ui.chip = chips[1] ?? chips[0];
  const decide = st.deciding && mine && !mine.odds
    ? h('div.decision', null,
      h('button.btn.primary', { type: 'button', disabled: you.wallet < mine.amount, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'raise' } as never) }, `Raise ${fmt(mine.amount)}`),
      h('span.meta', null, `Pays ${st.pays} to 1 on your ante and raise if the third card lands inside.`))
    : null;
  const controls = h('div.controls', null,
    decide,
    rollButton(ctx, def, st, 'Deal', '🃏', 'deal'),
    canBet ? h('div.chip-row', { role: 'group', 'aria-label': 'Chip value' }, ...chips.map((d) => chipButton(d, d === ui.chip, () => { ui.chip = d; ctx.render(); })), h('span.meta', null, `Chip: ${fmt(ui.chip)}`)) : h('p.meta', null, 'Watching — your status doesn’t allow bets here.'),
    canBet ? h('div.actions-row', null,
      h('button.btn.primary', { type: 'button', disabled: !open, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', spot: 'ante', amount: ui.chip } as never) }, `Ante ${fmt(ui.chip)}`),
      mine?.fresh && open ? h('button.btn', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'clear' }) }, 'Take it back') : null) : null,
    h('div.box', null, h('h3', null, 'Your hand'),
      mine ? h('div.mybets', null, h('div.row', null, h('span', null, mine.label), h('span', null, chipStackEl(mine.amount + mine.odds, { max: 4 }),
        mine.payout != null ? h('b', { class: mine.payout > mine.amount + mine.odds ? 'win-text' : mine.payout === mine.amount + mine.odds ? '' : 'loss-text' }, mine.payout > mine.amount + mine.odds ? ` +${fmt(mine.payout - mine.amount - mine.odds)}` : mine.payout === mine.amount + mine.odds ? ' push' : ' lost') : null)))
        : h('div.meta', null, open ? 'No ante yet this hand.' : 'Sitting this hand out.')),
    h('div', null, h('div.meta', null, 'Recent hands (newest first)'), h('div.road', null, ...st.history.slice(0, 16).map((x) => h('span.bead', { class: x.win ? 'player' : x.win === false ? 'banker' : '' }, x.spread == null ? '·' : String(x.spread))))),
    h('div.players-list', null, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : ''))));
  return ctx.sheet(def.name, `Spread 1: 5:1 · 2: 4:1 · 3: 2:1 · 4+: 1:1 · trips 11:1 · ante ${fmt(def.minBet)}–${fmt(def.maxBet)}`, [stage, status, controls]);
}
