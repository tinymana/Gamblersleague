/**
 * Live poker screen (Hold'em, Omaha Low, Follow the Queen, Baseball, Midnight Baseball): six seats
 * around the felt, the board or each player's upcards, and your cards and betting controls in a
 * large strip below so they work on a phone.
 */
import { cardEl, chipStackEl } from '../assets';
import { h, store } from '../store';
import { tableArt, zoneCenter, zoneBox, type Zone } from '../tabletops';
import { portraitUrl } from '../avatarPicker';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import type { Card, CardView } from '../../../shared/src/cards.js';
import { bestOf } from '../../../shared/src/poker.js';
import { bestWild, omahaLow, partial } from '../../../shared/src/handRank.js';
import type { HoldemSeatView, HoldemView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';

/** Table seats 0–5 clockwise, on the felt's printed seat spots. */
const SEAT_ZONES = ['seat_1', 'seat_2', 'seat_4', 'seat_8', 'seat_7', 'seat_3'];

const ui = { raiseKey: '', raiseTo: 0 };

const ACTION_LABEL: Record<string, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', 'all-in': 'All in', 'small blind': 'Small blind', 'big blind': 'Big blind',
};

function slot(z: Zone | undefined, c: CardView): HTMLElement | null {
  if (!z) return null;
  const el = cardEl(c);
  el.classList.add('slot-card');
  Object.assign(el.style, zoneBox(z));
  return el;
}

function seatPlate(s: HoldemSeatView, st: HoldemView, z: Zone | undefined, me: string): HTMLElement | null {
  if (!z) return null;
  const c = zoneCenter(z);
  const turn = st.toAct === s.seat;
  const plate = h('div.poker-seat', {
    class: [s.playerId ? 'filled' : 'empty', s.team ?? '', turn ? 'to-act' : '', s.folded ? 'folded' : '', s.playerId === me ? 'me' : '', s.won ? 'won' : ''].filter(Boolean).join(' '),
    style: { left: `${c.x}%`, top: `${c.y}%` },
  });
  if (!s.playerId) {
    plate.append(h('span.ps-empty', null, 'Open'));
    return plate;
  }
  plate.append(
    s.mate ? h('img.ps-face.mate', { src: `assets/teammates/${s.mate}.webp`, alt: '' }) : s.avatar ? h('img.ps-face', { src: portraitUrl(s.avatar, s.team), alt: '' }) : h('span.ps-face'),
    h('div.ps-info', null,
      h('div.ps-name', null, s.name, s.bot ? h('span.bot-tag', null, 'BOT') : null),
      h('div.ps-stack', null, s.allIn && !s.won ? 'ALL IN' : fmt(s.stack)),
      s.won ? h('div.ps-act.win-text', null, `+${fmt(s.won)}`) : s.handName ? h('div.ps-act', null, s.handName) : s.lastAction ? h('div.ps-act', null, ACTION_LABEL[s.lastAction] ?? s.lastAction) : null),
    s.cards.length ? h('div.ps-cards', null, ...s.cards.map((card) => cardEl(card))) : h('span'),
    s.button ? h('span.dealer-btn', { title: st.variant === 'holdem' || st.variant === 'omaha-low' ? 'Dealer button' : 'Deal marker' }, 'D') : h('span'),
    s.up.length || s.hiddenCount ? h('div.ps-up', null, ...s.up.map((card) => cardEl(card)), ...Array.from({ length: s.hiddenCount }, () => cardEl({ hidden: true }))) : h('span'),
    st.leaderSeat === s.seat ? h('span.leader-tag', null, 'LEADS') : h('span'),
  );
  return plate;
}

/** What your cards make right now, by the table's rules. */
function madeHand(st: HoldemView, mine: Card[], up: Card[]): string | null {
  const wild = (c: Card) => st.wildRanks.includes(c.r);
  if (st.variant === 'holdem') return mine.length === 2 && st.board.length >= 3 ? bestOf([...mine, ...st.board]).value.name : null;
  if (st.variant === 'omaha-low') return mine.length === 4 && st.board.length >= 3 ? omahaLow(mine, st.board).name : null;
  if (st.variant === 'midnight-baseball') return up.length ? partial(up, wild).name : null;
  const all = [...mine, ...up];
  return all.length >= 5 ? bestWild(all, wild).name : all.length ? partial(all, wild).name : null;
}

/** Chips in front of a seat, pulled toward the middle of the felt. */
function betChips(s: HoldemSeatView, z: Zone | undefined): HTMLElement | null {
  if (!z || !s.bet) return null;
  const c = zoneCenter(z);
  const x = c.x + (50 - c.x) * 0.38, y = c.y + (48 - c.y) * 0.42;
  return h('div.poker-bet', { style: { left: `${x}%`, top: `${y}%` } }, chipStackEl(s.bet, { max: 4 }));
}

export function holdemScreen(ctx: HouseCtx, def: TableDef, st: HoldemView): HTMLElement {
  const you = store.you!;
  const art = tableArt(def);
  const z = art?.zones ?? {};
  const mySeat = st.you ? st.seats[st.you.seat] : null;
  const seated = !!st.you;
  const stage = h('div.stage.house-stage.poker-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  st.board.forEach((card, i) => stage.append(slot(z[`community_${i + 1}`], card) ?? ''));
  if (st.pot) stage.append(h('div.poker-pot', { style: (() => { const c = zoneCenter(z.pot!); return { left: `${c.x}%`, top: `${c.y}%` }; })() }, chipStackEl(st.pot, { max: 5 })));
  // Your own cards also sit in the felt's printed "Your cards" slots.
  const feltMine = [...(mySeat?.cards ?? []), ...(st.variant === 'holdem' || st.variant === 'omaha-low' ? [] : mySeat?.up ?? [])];
  feltMine.forEach((card, i) => stage.append(slot(z[`local_hand_${i + 1}`], card) ?? ''));
  st.seats.forEach((s, i) => {
    stage.append(seatPlate(s, st, z[SEAT_ZONES[i]], you.id) ?? '');
    stage.append(betChips(s, z[SEAT_ZONES[i]]) ?? '');
  });

  const myTurn = !!st.you && st.toAct === st.you.seat;
  const left = store.msLeft(def.id, st.msLeft);
  const status = h('div.felt-status.strip-always', { 'aria-live': 'polite' },
    h('div.felt-msg', { class: myTurn ? 'my-turn' : '' }, myTurn ? (st.you!.canFlip ? 'Your flip' : 'Your turn') : st.message),
    st.toAct !== null ? ctx.timer(def.id, `${def.id}:${st.hand}:${st.street}:${st.toAct}:${st.seats[st.toAct]?.up.length ?? 0}`, left) : null);
  const notes = st.wildNote || st.toBeat ? h('div.poker-notes', null,
    st.wildNote ? h('span.wild-note', null, st.wildNote) : null,
    st.toBeat && st.leaderSeat !== null ? h('span.to-beat', null, `To beat: ${st.toBeat} (${st.seats[st.leaderSeat].name})`) : null) : null;

  // Your hand, large, with what it makes.
  const mine = mySeat?.cards.filter((c): c is Card => 'r' in c) ?? [];
  const myUp = st.variant === 'holdem' || st.variant === 'omaha-low' ? [] : mySeat?.up ?? [];
  const made = madeHand(st, mine, myUp);
  const flip = () => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: 'flip' as 'fold', amount: st.you!.flipSeq });
  const hiddenRow = mySeat && mySeat.hiddenCount ? Array.from({ length: mySeat.hiddenCount }, (_, i) => {
    const back = cardEl({ hidden: true });
    if (i === 0 && st.you?.canFlip) { back.classList.add('flip-next'); back.setAttribute('role', 'button'); back.setAttribute('aria-label', 'Flip your next card'); back.addEventListener('click', flip); }
    return back;
  }) : [];
  const handStrip = mine.length || myUp.length || hiddenRow.length ? h('div.poker-hand', null,
    h('div.poker-hand-cards', null, ...mine.map((c) => cardEl(c)), ...myUp.map((c) => { const el = cardEl(c); el.classList.add('upcard'); return el; }), ...hiddenRow),
    h('div', null, h('b', null, made ?? (st.variant === 'midnight-baseball' ? 'Your row (nobody has seen it)' : 'Your hand')), h('div.meta', null, `Stack ${fmt(st.you!.stack)}`))) : null;

  const controls = h('div.controls.poker-controls');
  if (myTurn && st.you?.canFlip) {
    controls.append(h('div.poker-actions', null,
      h('button.btn', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: 'fold' }) }, 'Fold'),
      h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: flip }, 'Flip next card')));
  } else if (myTurn && st.you?.fixedLimit) {
    const y = st.you;
    const send = (action: string, amount?: number) => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: action as 'fold', amount });
    const label = y.minRaiseTo >= y.maxRaiseTo && y.minRaiseTo === y.stack + y.committed ? `All in ${fmt(y.minRaiseTo)}` : y.currentBet === 0 ? `Bet ${fmt(y.minRaiseTo)}` : y.currentBet < y.minRaiseTo && st.street === 'third' && y.minRaiseTo === (def.poker?.limit?.small ?? 0) ? `Complete to ${fmt(y.minRaiseTo)}` : `Raise to ${fmt(y.minRaiseTo)}`;
    controls.append(h('div.poker-actions.three', null,
      h('button.btn', { type: 'button', onclick: () => send('fold') }, 'Fold'),
      y.canCheck ? h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('check') }, 'Check')
        : h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('call') }, y.call >= y.stack ? `Call all in ${fmt(y.call)}` : `Call ${fmt(y.call)}`),
      y.canRaise ? h('button.btn.primary', { type: 'button', onclick: () => send('raise', y.minRaiseTo) }, label) : h('button.btn', { type: 'button', disabled: true }, 'Raise capped')));
  } else if (myTurn && st.you) {
    const y = st.you;
    const key = `${st.hand}:${st.street}:${y.minRaiseTo}`;
    if (ui.raiseKey !== key) { ui.raiseKey = key; ui.raiseTo = y.minRaiseTo; }
    const send = (action: string, amount?: number) => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: action as 'fold', amount });
    const potAfterCall = st.pot + y.call;
    const preset = (label: string, to: number) => h('button.btn.small', { type: 'button', onclick: () => { ui.raiseTo = Math.max(y.minRaiseTo, Math.min(y.maxRaiseTo, Math.round(to))); ctx.render(); } }, label);
    const slider = h('input', {
      type: 'range', min: y.minRaiseTo, max: y.maxRaiseTo, step: st.blinds.bb > 1 ? Math.min(st.blinds.bb, Math.max(1, y.maxRaiseTo - y.minRaiseTo)) : 1, value: ui.raiseTo,
      'aria-label': 'Raise to', oninput: (e: Event) => { ui.raiseTo = Number((e.target as HTMLInputElement).value); raiseBtn.textContent = raiseLabel(); },
    }) as HTMLInputElement;
    const raiseLabel = () => (ui.raiseTo >= y.maxRaiseTo ? `All in ${fmt(y.maxRaiseTo)}` : `${y.currentBet ? 'Raise to' : 'Bet'} ${fmt(ui.raiseTo)}`);
    const raiseBtn = h('button.btn.primary', { type: 'button', onclick: () => send('raise', ui.raiseTo) }, raiseLabel());
    controls.append(
      h('div.poker-actions', null,
        h('button.btn', { type: 'button', onclick: () => send('fold') }, 'Fold'),
        y.canCheck ? h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('check') }, 'Check')
          : h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('call') }, y.call >= y.stack ? `Call all in ${fmt(y.call)}` : `Call ${fmt(y.call)}`)),
      y.canRaise ? h('div.poker-raise', null,
        h('div.actions-row', { style: { marginTop: 0 } },
          preset('Min', y.minRaiseTo), preset('½ pot', y.currentBet + potAfterCall / 2), preset('Pot', y.currentBet + potAfterCall), preset('All in', y.maxRaiseTo)),
        slider, raiseBtn) : h('p.meta', null, 'You can call or fold, not raise.'),
    );
  } else if (seated) {
    const between = !mySeat?.inHand || st.phase !== 'playing';
    controls.append(h('div.actions-row', { style: { marginTop: 0 } },
      h('span.meta', null, mySeat?.folded ? 'You folded. Next hand soon.' : mySeat?.inHand ? 'Waiting for the action…' : 'You’re in from the next hand.'),
      between && st.you!.stack < st.buyIn.max ? h('button.btn.small', { type: 'button', onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'rebuy' }) }, `Top up to ${fmt(Math.min(st.buyIn.max, you.wallet))}`) : null));
  } else {
    const open = st.seats.some((s) => !s.playerId || s.bot);
    const can = you.status === 'active' && meetsRoom(you.bankroll, roomById(def.room)) && !you.seatedAt && open;
    controls.append(h('div.actions-row', { style: { marginTop: 0 } },
      h('span.meta', null, `You’re watching. ${st.structure} · buy in ${fmt(st.buyIn.min)}–${fmt(st.buyIn.max)} from your wallet.`),
      can ? h('button.btn.primary', { type: 'button', 'data-autofocus': true, disabled: you.wallet < st.buyIn.min, onclick: () => ctx.net.send({ t: 'sit', tableId: def.id }) }, you.wallet < st.buyIn.min ? `Need ${fmt(st.buyIn.min)} to sit` : `Sit down with ${fmt(Math.min(you.wallet, st.buyIn.max))}`) : null));
  }

  const log = h('div.box.poker-log', null, h('h3', null, st.hand ? `Hand ${st.hand}` : 'Table'), h('ul', null, ...st.log.slice().reverse().map((line) => h('li', null, line))));
  const head = seated ? [h('button.btn.small', { type: 'button', onclick: () => ctx.net.send({ t: 'unsit' }) }, mySeat?.inHand && st.phase === 'playing' ? 'Leave after this hand' : 'Leave seat')] : [];
  return ctx.sheet(def.name, `${st.structure} · up to ${def.seats} players`, [stage, status, notes ?? h('div'), handStrip ?? h('div'), controls, log], { extra: head });
}
