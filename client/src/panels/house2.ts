/**
 * Casino War and Jacks or Better screens. Cards sit in the felt's own slots; your controls sit
 * in a strip below so they work on a phone.
 */
import { cardEl, chipButton, chipStackEl } from '../assets';
import { h, hex, store } from '../store';
import { cardBox, tableArt, zoneCenter, type Zone } from '../tabletops';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import type { CardView } from '../../../shared/src/cards.js';
import type { VideoPokerView, WarView } from '../../../shared/src/protocol.js';
import { VP_ROYAL_MAX } from '../../../shared/src/videopoker.js';
import type { HouseCtx } from './house';

function slotCard(z: Zone | undefined, c: CardView | null, extra = ''): HTMLElement | null {
  if (!z || !c) return null;
  const el = cardEl(c);
  el.classList.add('slot-card');
  if (extra) el.classList.add(extra);
  Object.assign(el.style, cardBox(z));
  return el;
}
function at(z: Zone | undefined, child: HTMLElement | null, cls = 'spot'): HTMLElement | null {
  if (!z || !child) return null;
  const c = zoneCenter(z);
  return h(`div.${cls}` as 'div', { style: { left: `${c.x}%`, top: `${c.y}%` } }, child);
}

// ---- Casino War --------------------------------------------------------------------------------

const warUi = { bet: 0, tie: 0, target: 'bet' as 'bet' | 'tie' };
const WAR_OUTCOME: Record<string, string> = { win: 'Win', lose: 'Lose', surrender: 'Surrendered', 'war-win': 'Won the war', 'war-tie': 'War tie — bonus!', 'war-lose': 'Lost the war' };

export function warScreen(ctx: HouseCtx, def: TableDef, st: WarView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const mySeat = st.seats.find((s) => s.playerId === you.id);
  const seated = you.seatedAt === def.id;
  const stage = h('div.stage.house-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  stage.append(slotCard(z.dealer_card_1, st.dealerWar ?? st.dealer) ?? '');
  stage.append(slotCard(z.player_card_1, mySeat?.warCard ?? mySeat?.card ?? null) ?? '');
  st.seats.forEach((s, i) => {
    const k = i + 1;
    if (s.bet) stage.append(at(z[`seat_${k}_bet`], chipStackEl(s.bet + s.tie, { max: 5 }), 'spot chip-spot') ?? '');
    if (s.war) stage.append(at(z[`seat_${k}_war`], chipStackEl(s.war, { max: 5 }), 'spot chip-spot') ?? '');
    const anchor = z[`seat_${k}_bet`];
    if (!anchor) return;
    const status = s.outcome ? `${WAR_OUTCOME[s.outcome] ?? s.outcome}${s.net ? ` ${s.net > 0 ? '+' : '−'}${fmt(Math.abs(s.net))}` : ''}`
      : s.card && 'r' in s.card ? `${s.card.r}${s.tied ? ' · tie!' : ''}` : s.ready ? 'Ready ✓' : '';
    const c = zoneCenter(anchor);
    stage.append(h('div.seat-label', { style: { left: `${c.x + 2.5}%`, top: `${c.y + 6.5}%` }, class: s.playerId === you.id ? 'me' : '' },
      s.playerId ? h('i', { style: { background: hex(s.color ?? 0xffffff) } }) : null, h('span', null, s.name ?? 'Open'), status ? h('b', null, status) : null));
  });
  const left = store.msLeft(def.id, st.msLeft);
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', { class: st.canChoose ? 'my-turn' : '' }, st.canChoose ? 'A tie! War or surrender?' : st.message),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, left));
  const controls = h('div.controls');
  if (mySeat?.card) {
    controls.append(h('div.my-hand', null, h('h3', null, 'Your card'),
      h('div.my-hand-row', null, h('div.cards.spread', null, cardEl(mySeat.card), mySeat.warCard ? cardEl(mySeat.warCard) : ''),
        h('div', null, st.dealer ? h('span.meta', null, `Dealer: ${'r' in st.dealer ? st.dealer.r : '?'}${st.dealerWar && 'r' in st.dealerWar ? ` · war card ${st.dealerWar.r}` : ''}`) : null,
          mySeat.lines.length ? h('div.meta', null, mySeat.lines.join(' · ')) : null))));
  }
  if (st.canChoose) {
    controls.append(h('div.decision.two', null,
      h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'war', play: true }) }, `Go to war (${fmt(st.warCost)} more)`),
      h('button.btn.red', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'war', play: false }) }, 'Surrender half')));
  }
  if (seated && st.phase === 'betting') {
    if (!warUi.bet && mySeat?.bet) { warUi.bet = mySeat.bet; warUi.tie = mySeat.tie; }
    const add = (d: number) => {
      if (warUi.target === 'tie') warUi.tie = Math.min(def.maxSide ?? def.maxBet, warUi.tie + d);
      else warUi.bet = Math.min(def.maxBet, warUi.bet + d);
      ctx.render();
    };
    const placed = !!mySeat?.bet && mySeat.bet === warUi.bet && mySeat.tie === warUi.tie;
    controls.append(
      h('div.bet-kinds', { role: 'group', 'aria-label': 'Chips go on' },
        ...(['bet', 'tie'] as const).map((t) => h('button', { type: 'button', 'aria-pressed': String(warUi.target === t), onclick: () => { warUi.target = t; ctx.render(); } }, t === 'bet' ? 'Bet' : 'Tie bet (10:1)'))),
      h('div.bet-builder', null,
        h('div.chip-row', { role: 'group', 'aria-label': 'Add chips' }, ...DENOMINATIONS.filter((d) => d <= def.maxBet && d >= Math.min(def.minBet, 5)).slice(-6).map((d) => chipButton(d, false, () => add(d)))),
        h('div', { 'aria-live': 'polite' },
          h('div.meta', null, 'Bet'), warUi.bet ? chipStackEl(warUi.bet) : h('span.meta', null, `${fmt(def.minBet)} min`),
          h('div.meta', { style: { marginTop: '4px' } }, 'Tie bet'), warUi.tie ? chipStackEl(warUi.tie) : h('span.meta', null, 'optional'))),
      h('div.actions-row', { style: { marginTop: 0 } },
        h('button.btn', { type: 'button', onclick: () => { warUi.bet = 0; warUi.tie = 0; ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: 0, side: 0 }); ctx.render(); } }, 'Clear'),
        h('button.btn.blue', { type: 'button', disabled: warUi.bet < def.minBet || placed, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: warUi.bet, side: warUi.tie }) }, mySeat?.bet ? 'Update bet' : 'Place bet'),
        h('button.btn.primary', { type: 'button', disabled: !mySeat?.bet || mySeat.ready, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'deal' }) }, mySeat?.ready ? 'Ready ✓' : 'Deal')),
      h('p.meta', { style: { margin: 0 } }, `Keep ${fmt(warUi.bet || def.minBet)} chips free in case you go to war.`));
  } else if (st.phase !== 'betting') { warUi.bet = 0; warUi.tie = 0; }
  if (!seated) {
    const open = st.seats.some((s) => !s.playerId);
    const can = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room)) && !you.seatedAt && open;
    controls.append(h('div.actions-row', null, h('span.meta', null, 'You’re watching this table.'),
      can ? h('button.btn.primary', { type: 'button', onclick: () => ctx.net.send({ t: 'sit', tableId: def.id }) }, 'Sit down') : null));
  }
  const head = seated ? [h('button.btn.small', { type: 'button', onclick: () => { ctx.net.send({ t: 'unsit' }); if (st.phase === 'betting') ctx.close(); } }, 'Leave seat')] : [];
  return ctx.sheet(def.name, `Bet ${fmt(def.minBet)}–${fmt(def.maxBet)} · tie bet 10:1 · six decks`, [stage, status, controls], { extra: head });
}

// ---- Jacks or Better ---------------------------------------------------------------------------

const vpUi = { coins: 5, coinSize: 5, held: [] as number[], key: '' };

export function videoPokerScreen(ctx: HouseCtx, def: TableDef, st: VideoPokerView): HTMLElement {
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const hand = st.hand;
  const key = hand ? hand.cards.map((c) => c.r + c.s).join() : '';
  if (vpUi.key !== key) { vpUi.key = key; vpUi.held = []; }
  const shown: CardView[] = hand ? hand.cards : st.last ? st.last.cards : [];
  const toggle = (i: number) => { vpUi.held = vpUi.held.includes(i) ? vpUi.held.filter((k) => k !== i) : [...vpUi.held, i]; ctx.render(); };
  const stage = h('div.stage.house-stage.vp-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  shown.forEach((c, i) => {
    const el = slotCard(z[`draw_card_${i + 1}`], c);
    if (!el) return;
    if (hand) { el.classList.add('vp-card'); el.addEventListener('click', () => toggle(i)); }
    if (hand && vpUi.held.includes(i)) el.classList.add('held');
    stage.append(el);
    if (hand && vpUi.held.includes(i)) stage.append(at(z[`hold_${i + 1}`], h('span.vp-held', null, 'HELD'), 'spot') ?? '');
  });
  const line = st.last && !hand ? st.pays.find((p) => p.key === st.last!.line) : null;
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', { class: hand ? 'my-turn' : line ? 'win-text' : '' },
      hand ? 'Tap the cards to hold, then draw.' : st.last ? (line ? `${line.label}! You win ${fmt(st.last.payout)}.` : 'No win. Deal again?') : 'Pick your coins and deal.'));
  const pays = h('table.vp-pays', null, h('tbody', null, ...st.pays.map((p) => h('tr', { class: (line?.key === p.key ? 'hit ' : '') + (hand ? '' : '') },
    h('td', null, p.label), ...[1, 2, 3, 4, 5].map((n) => h('td', { class: n === (hand?.coins ?? vpUi.coins) ? 'col' : '' }, fmt(p.key === 'royal' && n === 5 ? VP_ROYAL_MAX * 5 : p.pays * n)))))));
  const controls = h('div.controls');
  const holdRow = hand ? h('div.vp-hold-row', null, ...hand.cards.map((c, i) => {
    const el = cardEl(c);
    el.classList.add('vp-card');
    if (vpUi.held.includes(i)) el.classList.add('held');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-pressed', String(vpUi.held.includes(i)));
    el.setAttribute('aria-label', `${vpUi.held.includes(i) ? 'Release' : 'Hold'} the ${c.r} of ${c.s}`);
    el.tabIndex = 0;
    el.addEventListener('click', () => toggle(i));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(i); } });
    return h('div.vp-hold', null, el, h('span', null, vpUi.held.includes(i) ? 'HELD' : 'tap to hold'));
  })) : null;
  if (hand) {
    const mask = vpUi.held.reduce((m, k) => m | (1 << k), 0);
    controls.append(holdRow!, h('div.actions-row', null,
      h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'draw', amount: mask }) }, vpUi.held.length === 5 ? 'Stand' : 'Draw')));
  } else {
    const bet = vpUi.coins * vpUi.coinSize;
    controls.append(
      h('div.bet-kinds', { role: 'group', 'aria-label': 'Coin size' }, ...st.coinSizes.map((c) => h('button', { type: 'button', 'aria-pressed': String(vpUi.coinSize === c), onclick: () => { vpUi.coinSize = c; ctx.render(); } }, `${fmt(c)} a coin`))),
      h('div.bet-kinds', { role: 'group', 'aria-label': 'Coins' }, ...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', 'aria-pressed': String(vpUi.coins === n), onclick: () => { vpUi.coins = n; ctx.render(); } }, `${n} coin${n > 1 ? 's' : ''}`))),
      h('div.actions-row', null,
        h('button.btn.primary', { type: 'button', 'data-autofocus': true, disabled: store.you!.wallet < bet, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'deal', amount: vpUi.coins, side: vpUi.coinSize }) }, `Deal · ${fmt(bet)}`),
        h('span.meta', null, vpUi.coins < 5 ? `Play 5 coins for the ${fmt(VP_ROYAL_MAX * 5)}-coin royal.` : 'Max coins: the royal pays 4,000 coins.')));
  }
  return ctx.sheet(def.name, 'Jacks or Better · 9/6 full pay · about 99.5% back with perfect play', [stage, status, controls, h('div.box', null, h('h3', null, 'Pays (per coins played)'), pays)]);
}
