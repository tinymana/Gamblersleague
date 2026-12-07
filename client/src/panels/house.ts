/**
 * Screens for the house card games: Caribbean Stud, Three Card Poker, Punto Banco and Pai Gow.
 * Cards sit in the felt's own slots (manifest zones); your own cards and controls also appear
 * large in a strip under the felt so they stay readable on phones.
 */
import { cardEl, chipButton, chipStackEl } from '../assets';
import { h, hex, store } from '../store';
import { cardBox, tableArt, zoneBox, zoneCenter, type Zone } from '../tabletops';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { DENOMINATIONS, fmt } from '../../../shared/src/chips.js';
import type { CardView } from '../../../shared/src/cards.js';
import type { BacSpot } from '../../../shared/src/baccarat.js';
import type { BacView, PgView, StudView } from '../../../shared/src/protocol.js';
import { evaluateHigh, evaluateLow, isLegal, settingFrom } from '../../../shared/src/paigow.js';
import type { PokerCard } from '../../../shared/src/poker.js';
import type { Net } from '../net';
import { rollButton } from './rail';

/** What the house screens need from the panel host. */
export interface HouseCtx {
  net: Net;
  render(): void;
  timer(tableId: string, key: string, msLeft: number | null): HTMLElement | null;
  sheet(title: string, meta: string, content: HTMLElement[], opts?: { extra?: HTMLElement[] }): HTMLElement;
  close(): void;
}

/** Local UI state kept between renders. */
export const houseUi = {
  ante: 0,
  side: 0,
  target: 'ante' as 'ante' | 'side',
  bacChip: 10,
  pgAnte: 0,
  pgLow: null as number[] | null,
  pgPicked: null as number | null,
  pgHandKey: '',
};

const OUTCOME: Record<string, string> = { fold: 'Folded', 'no-qualify': 'No qualify', win: 'Win', push: 'Push', lose: 'Lose' };

/** A card placed exactly over one of the felt's card slots. */
function slotCard(z: Zone | undefined, c: CardView | null, extra = ''): HTMLElement | null {
  if (!z || !c) return null;
  const box = cardBox(z);
  const el = cardEl(c);
  el.classList.add('slot-card');
  if (extra) el.classList.add(extra);
  Object.assign(el.style, { left: box.left, top: box.top, width: box.width, height: box.height });
  return el;
}

function at(z: Zone | undefined, child: HTMLElement | null, cls = 'spot'): HTMLElement | null {
  if (!z || !child) return null;
  const c = zoneCenter(z);
  return h(`div.${cls}` as 'div', { style: { left: `${c.x}%`, top: `${c.y}%` } }, child);
}

const chipsFor = (def: TableDef, max = def.maxBet) => DENOMINATIONS.filter((d) => d <= max && d >= Math.min(def.minBet, 5)).slice(-6);

function seatedControls(ctx: HouseCtx, def: TableDef, seated: boolean, canSit: boolean): HTMLElement | null {
  if (seated) return null;
  return h('div.actions-row', null, h('span.meta', null, 'You’re watching this table.'),
    canSit ? h('button.btn.primary', { type: 'button', onclick: () => ctx.net.send({ t: 'sit', tableId: def.id }) }, 'Sit down') : null);
}

function canSitHere(def: TableDef, openSeat: boolean): boolean {
  const you = store.you!;
  return you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room)) && !you.seatedAt && openSeat;
}

// ---- Caribbean Stud / Three Card Poker -----------------------------------------------------

export function studScreen(ctx: HouseCtx, def: TableDef, st: StudView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const mySeat = st.seats.find((s) => s.playerId === you.id);
  const seated = you.seatedAt === def.id;
  const tcp = st.game === 'three-card' || st.game === 'three-card-draw';
  /** Three Card Draw: swap a card before deciding; no Pair Plus. */
  const tcd = st.game === 'three-card-draw';
  const n = tcp ? 3 : 5;
  const stage = h('div.stage.house-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  // Dealer and your cards in the printed slots.
  st.dealer.cards.forEach((c, i) => stage.append(slotCard(z[`dealer_card_${i + 1}`], c) ?? ''));
  if (mySeat) mySeat.cards.forEach((c, i) => stage.append(slotCard(z[`player_card_${i + 1}`], c) ?? ''));
  if (st.dealer.handName) stage.append(at(z[`dealer_card_${Math.ceil(n / 2)}`], h('span.hand-tag', null, `Dealer: ${st.dealer.handName}${st.dealer.qualifies === false ? ' · no qualify' : ''}`), 'tag-below') ?? '');
  // Seat circles: ante / play / pair plus stacks, name and result.
  st.seats.forEach((s, i) => {
    const k = i + 1;
    if (s.ante) stage.append(at(z[`seat_${k}_ante`], chipStackEl(s.ante, { max: 5 }), 'spot chip-spot') ?? '');
    if (s.play) stage.append(at(z[`seat_${k}_play`], chipStackEl(s.play, { max: 5 }), 'spot chip-spot') ?? '');
    if (s.side) stage.append(at(z[`seat_${k}_pair_+`], chipStackEl(s.side, { max: 5 }), 'spot chip-spot') ?? '');
    const anchor = z[`seat_${k}_ante`];
    if (!anchor) return;
    const status = s.outcome ? `${OUTCOME[s.outcome]}${s.net ? ` ${s.net > 0 ? '+' : '−'}${fmt(Math.abs(s.net))}` : ''}`
      : st.phase === 'decide' && s.ante ? (s.decided ? (s.folded ? 'Folded' : tcp ? 'Played' : 'Raised') : 'Thinking…')
      : s.ready ? 'Ready ✓' : '';
    const c = zoneCenter(anchor);
    stage.append(h('div.seat-label', { style: { left: `${c.x + 2.5}%`, top: `${c.y + 6.5}%` }, class: `${s.playerId === you.id ? 'me' : ''} ${s.outcome ?? ''}` },
      s.playerId ? h('i', { style: { background: hex(s.color ?? 0xffffff) } }) : null,
      h('span', null, s.name ?? 'Open'),
      status ? h('b', null, status) : null));
  });

  const left = store.msLeft(def.id, st.msLeft);
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', { class: st.canDecide ? 'my-turn' : '' }, st.canDecide ? (tcp ? 'Play or fold?' : 'Raise or fold?') : st.message),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.round}`, left));

  const controls = h('div.controls');
  if (mySeat && mySeat.cards.length) {
    controls.append(h('div.my-hand', null, h('h3', null, 'Your hand'),
      h('div.my-hand-row', null, h('div.hand', null, st.canSwap ? swapRow(ctx, def, mySeat.cards) : cardRow(mySeat.cards),
        h('div', null, mySeat.handName ? h('span.total-pill.big', null, mySeat.handName) : null, ' ',
          mySeat.outcome ? h('span.outcome', { class: mySeat.outcome === 'no-qualify' ? 'win' : mySeat.outcome === 'fold' ? 'lose' : mySeat.outcome }, OUTCOME[mySeat.outcome]) : null),
        mySeat.lines.length ? h('div.meta', null, mySeat.lines.join(' · ')) : null))));
  }
  if (st.canSwap) {
    controls.append(h('div.actions-row', { style: { marginTop: 0 } },
      h('span.meta.swap-hint', null, 'Tap a card to swap it for a new one (once), or keep all three. Then play or fold.'),
      h('button.btn.small', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'swap', amount: -1 }) }, 'Keep all three')));
  } else if (tcd && st.canDecide && st.swapped !== null) {
    controls.append(h('p.meta', { style: { margin: 0 } }, st.swapped >= 0 ? 'Card swapped. Play or fold?' : 'Kept all three. Play or fold?'));
  }
  if (st.canDecide) {
    controls.append(h('div.decision.two', null,
      h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'decide', play: true }) }, `${tcp ? 'Play' : 'Raise'} ${fmt(st.playCost)}`),
      h('button.btn.red', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'decide', play: false }) }, 'Fold')));
  }
  if (seated && st.phase === 'betting') {
    if (!houseUi.ante && mySeat?.ante) {
      houseUi.ante = mySeat.ante;
      houseUi.side = mySeat.side;
    }
    const add = (d: number) => {
      if (tcp && houseUi.target === 'side') houseUi.side = Math.min(def.maxSide ?? def.maxBet, houseUi.side + d);
      else houseUi.ante = Math.min(def.maxBet, houseUi.ante + d);
      ctx.render();
    };
    const placed = !!mySeat?.ante && mySeat.ante === houseUi.ante && mySeat.side === houseUi.side;
    controls.append(
      tcp && !tcd ? h('div.bet-kinds', { role: 'group', 'aria-label': 'Chips go on' },
        ...(['ante', 'side'] as const).map((t) => h('button', { type: 'button', 'aria-pressed': String(houseUi.target === t), onclick: () => { houseUi.target = t; ctx.render(); } }, t === 'ante' ? 'Ante' : 'Pair Plus'))) : '',
      h('div.bet-builder', null,
        h('div.chip-row', { role: 'group', 'aria-label': 'Add chips' }, ...chipsFor(def).map((d) => chipButton(d, false, () => add(d)))),
        h('div', { 'aria-live': 'polite' },
          h('div.meta', null, 'Ante'), houseUi.ante ? chipStackEl(houseUi.ante) : h('span.meta', null, `${fmt(def.minBet)} min`),
          tcp && !tcd ? h('div.meta', { style: { marginTop: '4px' } }, 'Pair Plus') : null, tcp && !tcd ? (houseUi.side ? chipStackEl(houseUi.side) : h('span.meta', null, 'optional')) : null)),
      h('div.actions-row', { style: { marginTop: 0 } },
        h('button.btn', { type: 'button', onclick: () => { houseUi.ante = 0; houseUi.side = 0; ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: 0, side: 0 }); ctx.render(); } }, 'Clear'),
        h('button.btn.blue', { type: 'button', disabled: houseUi.ante < def.minBet || placed, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: houseUi.ante, side: houseUi.side }) }, mySeat?.ante ? 'Update bet' : 'Place bet'),
        h('button.btn.primary', { type: 'button', disabled: !mySeat?.ante || mySeat.ready, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'deal' }) }, mySeat?.ready ? 'Ready ✓' : 'Deal')),
      h('p.meta', { style: { margin: 0 } }, `Keep ${fmt((houseUi.ante || def.minBet) * (tcp ? 1 : 2))} chips free to ${tcp ? 'play' : 'raise'} after the deal.`),
    );
  } else if (st.phase !== 'betting') {
    houseUi.ante = 0;
    houseUi.side = 0;
  }
  controls.append(seatedControls(ctx, def, seated, canSitHere(def, st.seats.some((s) => !s.playerId))) ?? '');
  const head = seated ? [h('button.btn.small', { type: 'button', onclick: () => { ctx.net.send({ t: 'unsit' }); if (st.phase === 'betting') ctx.close(); } }, 'Leave seat')] : [];
  const meta = tcd ? `Ante ${fmt(def.minBet)}–${fmt(def.maxBet)} · swap one card · dealer swaps one, qualifies Queen high` : tcp ? `Ante ${fmt(def.minBet)}–${fmt(def.maxBet)} · Pair Plus up to ${fmt(def.maxSide ?? def.maxBet)} · dealer qualifies Queen high` : `Ante ${fmt(def.minBet)}–${fmt(def.maxBet)} · raise 2× · dealer qualifies Ace-King`;
  return ctx.sheet(def.name, meta, [stage, status, controls], { extra: head });
}

/** Three Card Draw: your cards, each a button that swaps it. */
function swapRow(ctx: HouseCtx, def: TableDef, cards: CardView[]): HTMLElement {
  const row = h('div.cards.spread', { role: 'group', 'aria-label': 'Tap a card to swap it' });
  cards.forEach((c, i) => {
    const el = cardEl(c);
    el.classList.add('discard-pick');
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.setAttribute('aria-label', 'r' in c ? `Swap the ${c.r} of ${c.s}` : 'Swap this card');
    const go = () => ctx.net.send({ t: 'game', tableId: def.id, op: 'swap', amount: i });
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    row.append(el);
  });
  return row;
}

function cardRow(cards: CardView[]): HTMLElement {
  const row = h('div.cards.spread', { role: 'group' });
  for (const c of cards) row.append(cardEl(c));
  return row;
}

// ---- Punto Banco ---------------------------------------------------------------------------

const SPOT_LABEL: Record<BacSpot, string> = { player: 'Player 1:1', tie: 'Tie 8:1', banker: 'Banker 0.95:1' };

export function baccaratScreen(ctx: HouseCtx, def: TableDef, st: BacView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const canBet = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room));
  const open = st.phase === 'betting' || st.phase === 'idle';
  const stage = h('div.stage.house-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  st.player.forEach((c, i) => stage.append(slotCard(z[`player_card_${i + 1}`], c, i === 2 ? 'sideways' : '') ?? ''));
  st.banker.forEach((c, i) => stage.append(slotCard(z[`banker_card_${i + 1}`], c, i === 2 ? 'sideways' : '') ?? ''));
  if (st.playerTotal != null) stage.append(at(z.player_card_2, h('span.hand-tag.big', null, String(st.playerTotal)), 'tag-below') ?? '');
  if (st.bankerTotal != null) stage.append(at(z.banker_card_2, h('span.hand-tag.big', null, String(st.bankerTotal)), 'tag-below') ?? '');
  const bet = (spot: BacSpot) => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', spot, amount: houseUi.bacChip });
  for (const spot of ['player', 'tie', 'banker'] as BacSpot[]) {
    const zone = z[spot];
    if (!zone) continue;
    const mine = st.myBets.find((b) => b.spot === spot);
    stage.append(h('button.hot.bac-hot', {
      type: 'button', style: zoneBox(zone), disabled: !canBet || !open, 'aria-label': `Bet ${houseUi.bacChip} on ${SPOT_LABEL[spot]}`,
      class: st.winner === spot ? 'hit' : '', onclick: () => bet(spot),
    }));
    if (mine) stage.append(at(zone, chipStackEl(mine.amount, { max: 5 }), 'spot chip-spot bac-chips') ?? '');
    if (st.totals[spot]) stage.append(at(zone, h('span.table-total', null, `Table ${fmt(st.totals[spot])}`), 'tag-below-zone') ?? '');
  }
  const left = store.msLeft(def.id, st.msLeft);
  const statusText = st.phase === 'betting' ? 'Place your bets' : st.phase === 'dealing' ? 'Cards out…' : st.phase === 'result' && st.winner ? (st.winner === 'tie' ? `Tie ${st.playerTotal}–${st.bankerTotal}` : `${st.winner === 'player' ? 'Player' : 'Banker'} wins ${Math.max(st.playerTotal ?? 0, st.bankerTotal ?? 0)}–${Math.min(st.playerTotal ?? 0, st.bankerTotal ?? 0)}`) : 'Waiting for players';
  const net = st.phase === 'result' && st.myBets.length ? st.myBets.reduce((a, b) => a + (b.payout ?? 0) - b.amount, 0) : null;
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' }, h('div.felt-msg', null, statusText, net != null ? h('span', { class: net > 0 ? 'win-text' : net < 0 ? 'loss-text' : '' }, ` · ${net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'even'}`) : null),
    ctx.timer(def.id, `${def.id}:${st.phase}:${st.coup}`, left));
  const road = h('div.road', { 'aria-label': `Recent coups: ${st.road.join(', ') || 'none yet'}` }, ...st.road.slice(0, 24).map((w) => h('span', { class: `bead ${w}` }, w === 'player' ? 'P' : w === 'banker' ? 'B' : 'T')));
  const chips = DENOMINATIONS.filter((d) => d >= def.minBet && d <= def.maxBet).slice(0, 6);
  if (!chips.includes(houseUi.bacChip as never)) houseUi.bacChip = chips[1] ?? chips[0];
  const controls = h('div.controls',
    null,
    rollButton(ctx, def, st, 'Deal', '🃏', 'deal'),
    canBet ? h('div.chip-row', { role: 'group', 'aria-label': 'Chip value' }, ...chips.map((d) => chipButton(d, d === houseUi.bacChip, () => { houseUi.bacChip = d; ctx.render(); })), h('span.meta', null, `Chip: ${fmt(houseUi.bacChip)}`)) : h('p.meta', null, 'Watching — your net worth or status doesn’t allow bets here.'),
    canBet ? h('div.bac-buttons', null, ...(['player', 'tie', 'banker'] as BacSpot[]).map((s) => h('button.btn', { type: 'button', class: s, disabled: !open, onclick: () => bet(s) }, SPOT_LABEL[s]))) : null,
    h('div.box', null, h('h3', null, `Your bets · ${fmt(st.myTotal)} of ${fmt(def.maxTotal ?? def.maxBet)}`),
      st.myBets.length ? h('div.mybets', null, ...st.myBets.map((b) => h('div.row', null, h('span', null, SPOT_LABEL[b.spot]), h('span', null, chipStackEl(b.amount, { max: 4 }), b.payout != null ? h('b', { class: b.payout > b.amount ? 'win-text' : b.payout === b.amount ? '' : 'loss-text' }, b.payout > b.amount ? ` +${fmt(b.payout - b.amount)}` : b.payout === b.amount ? ' push' : ' lost') : null)))) : h('div.meta', null, open ? 'No bets yet this coup.' : 'No bets on this coup.'),
      st.myBets.length && open ? h('button.btn.small', { type: 'button', style: { marginTop: '8px' }, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'clear' }) }, 'Clear my bets') : null),
    h('div', null, h('div.meta', null, 'Bead road (newest first)'), road),
    h('div.players-list', null, ...st.players.map((p) => h('span.chip-person', null, h('i', { style: { background: hex(p.color) } }), p.name, p.total ? ` · ${fmt(p.total)}` : ''))),
  );
  return ctx.sheet(def.name, `Player 1:1 · Banker 1:1 less 5% · Tie 8:1 · ${fmt(def.minBet)}–${fmt(def.maxBet)} per spot`, [stage, status, controls]);
}

// ---- Pai Gow -------------------------------------------------------------------------------

export function paiGowScreen(ctx: HouseCtx, def: TableDef, st: PgView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const seated = you.seatedAt === def.id;
  const hand = st.mine;
  const stage = h('div.stage.house-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  const handKey = hand ? hand.cards.map((c) => ('joker' in c ? 'JK' : 'r' in c ? c.r + c.s : '')).join() : '';
  if (handKey !== houseUi.pgHandKey) {
    houseUi.pgHandKey = handKey;
    houseUi.pgLow = hand ? [...(hand.low ?? hand.houseWay)] : null;
    houseUi.pgPicked = null;
  }
  const lowIdx = hand ? (hand.phase === 'done' ? hand.low! : houseUi.pgLow ?? hand.houseWay) : [];
  const highIdx = hand ? [0, 1, 2, 3, 4, 5, 6].filter((i) => !lowIdx.includes(i)) : [];
  if (hand) {
    highIdx.forEach((ci, k) => stage.append(slotCard(z[`player_high_${k + 1}`], hand.cards[ci]) ?? ''));
    lowIdx.forEach((ci, k) => stage.append(slotCard(z[`player_low_${k + 1}`], hand.cards[ci]) ?? ''));
    if (hand.phase === 'done' && hand.dealerLow) {
      const dLow = hand.dealerLow;
      const dHigh = [0, 1, 2, 3, 4, 5, 6].filter((i) => !dLow.includes(i));
      dHigh.forEach((ci, k) => stage.append(slotCard(z[`dealer_high_${k + 1}`], hand.dealer[ci]) ?? ''));
      dLow.forEach((ci, k) => stage.append(slotCard(z[`dealer_low_${k + 1}`], hand.dealer[ci]) ?? ''));
      if (hand.dealerHighName) stage.append(at(z.dealer_high_3, h('span.hand-tag', null, hand.dealerHighName), 'tag-below') ?? '');
      if (hand.dealerLowName) stage.append(at(z.dealer_low_1, h('span.hand-tag', null, hand.dealerLowName), 'tag-below-right') ?? '');
    } else {
      hand.dealer.slice(0, 5).forEach((c, k) => stage.append(slotCard(z[`dealer_high_${k + 1}`], c) ?? ''));
      hand.dealer.slice(5).forEach((c, k) => stage.append(slotCard(z[`dealer_low_${k + 1}`], c) ?? ''));
    }
    stage.append(at(z.ante, chipStackEl(hand.ante, { max: 6 }), 'spot chip-spot') ?? '');
  }

  // Live evaluation of the current setting (shared rules, so it matches the server).
  const cards = (hand?.cards ?? []) as PokerCard[];
  const setting = hand ? settingFrom(cards, [lowIdx[0], lowIdx[1]]) : null;
  const legal = setting ? isLegal(setting) : true;
  const highName = setting ? evaluateHigh(setting.high).name : '';
  const lowName = setting ? evaluateLow(setting.low).name : '';

  const controls = h('div.controls');
  if (hand) {
    const done = hand.phase === 'done';
    const tap = (i: number) => {
      if (done) return;
      const p = houseUi.pgPicked;
      if (p == null) houseUi.pgPicked = i;
      else if (p === i) houseUi.pgPicked = null;
      else {
        const low = [...(houseUi.pgLow ?? hand.houseWay)];
        const pIn = low.includes(p), iIn = low.includes(i);
        if (pIn !== iIn) {
          // Swap one high card with one low card.
          const out = pIn ? p : i, inn = pIn ? i : p;
          low[low.indexOf(out)] = inn;
          houseUi.pgLow = low;
        }
        houseUi.pgPicked = null;
      }
      ctx.render();
    };
    const cardBtn = (i: number) => {
      const b = h('button.pg-card', { type: 'button', disabled: done, 'aria-pressed': String(houseUi.pgPicked === i), onclick: () => tap(i) }, cardEl(hand.cards[i]));
      b.setAttribute('aria-label', `${(b.firstChild as HTMLElement).getAttribute('alt') ?? 'card'}${houseUi.pgPicked === i ? ', selected' : ''}`);
      return b;
    };
    const resultTag = (r: number | null) => (r == null ? null : h('span.outcome', { class: r > 0 ? 'win' : 'lose' }, r > 0 ? 'Win' : r === 0 ? 'Copy → dealer' : 'Lose'));
    controls.append(
      h('div.pg-rows', null,
        h('div', null, h('h3', null, 'High hand · 5 cards ', h('span.meta', null, done ? hand.highName : highName), ' ', resultTag(hand.highResult)), h('div.pg-row', null, ...highIdx.map(cardBtn))),
        h('div', null, h('h3', null, 'Low hand · 2 cards ', h('span.meta', null, done ? hand.lowName : lowName), ' ', resultTag(hand.lowResult)), h('div.pg-row', null, ...lowIdx.map(cardBtn))),
      ),
      done
        ? h('div.felt-msg.strip-msg', null, hand.outcome === 'win' ? `You won both: +${fmt(hand.net ?? 0)}` : hand.outcome === 'push' ? 'One each — push' : `Dealer wins: −${fmt(hand.ante)}`, ` · Dealer: ${hand.dealerHighName} / ${hand.dealerLowName}`)
        : h('div', null,
          h('p.meta', { style: { margin: '0 0 8px' } }, houseUi.pgPicked != null ? 'Now tap a card in the other hand to swap them.' : 'Tap a high card, then a low card, to swap them.', legal ? '' : h('b.loss-text', null, ' Foul — the high hand must beat the low hand.')),
          ctx.timer(def.id, `${def.id}:pg:${handKey}`, store.msLeft(def.id, st.msLeft)),
          h('div.actions-row', null,
            h('button.btn.primary', { type: 'button', disabled: !legal, 'data-autofocus': true, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'set', low: lowIdx }) }, 'Set hand'),
            h('button.btn', { type: 'button', onclick: () => { houseUi.pgLow = [...hand.houseWay]; houseUi.pgPicked = null; ctx.render(); } }, 'Show house way'),
            h('button.btn.ghost', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'houseway' }) }, 'Play house way'))),
    );
  }
  if (seated && (!hand || hand.phase === 'done')) {
    const add = (d: number) => { houseUi.pgAnte = Math.min(def.maxBet, houseUi.pgAnte + d); ctx.render(); };
    controls.append(
      h('div.bet-builder', null,
        h('div.chip-row', { role: 'group', 'aria-label': 'Add chips to your ante' }, ...chipsFor(def).map((d) => chipButton(d, false, () => add(d)))),
        h('div', null, h('div.meta', null, 'Ante'), houseUi.pgAnte ? chipStackEl(houseUi.pgAnte) : h('span.meta', null, `${fmt(def.minBet)} min`))),
      h('div.actions-row', { style: { marginTop: 0 } },
        h('button.btn', { type: 'button', onclick: () => { houseUi.pgAnte = 0; ctx.render(); } }, 'Clear'),
        h('button.btn.primary', { type: 'button', disabled: houseUi.pgAnte < def.minBet, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'bet', amount: houseUi.pgAnte }) }, hand ? 'Deal again' : 'Deal')),
    );
  }
  controls.append(
    h('div.players-list', null, ...st.seats.filter((s) => s.playerId).map((s) => h('span.chip-person', null, h('i', { style: { background: hex(s.color ?? 0xffffff) } }), s.name, ` · ${s.status}`))),
    seatedControls(ctx, def, seated, canSitHere(def, st.seats.some((s) => !s.playerId))) ?? '',
  );
  const head = seated ? [h('button.btn.small', { type: 'button', onclick: () => { ctx.net.send({ t: 'unsit' }); ctx.close(); } }, 'Leave seat')] : [];
  return ctx.sheet(def.name, `Ante ${fmt(def.minBet)}–${fmt(def.maxBet)} · win both pays 1:1 less 5% · your own hand vs the house`, [stage, controls], { extra: head });
}
