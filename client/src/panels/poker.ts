/**
 * Live poker screen (every variant in shared/src/pokerGames.ts): six seats around the felt, the
 * board (or two) or each player's upcards, and your cards and betting controls in a large strip
 * below so they work on a phone. Crazy Pineapple's discard is a tap on the card to throw away.
 */
import { cardEl, chipStackEl } from '../assets';
import { h, store } from '../store';
import { cardBox, tableArt, zoneCenter, type Zone } from '../tabletops';
import { portraitUrl } from '../avatarPicker';
import { meetsRoom, roomById, type TableDef } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { cardName, type Card, type CardView } from '../../../shared/src/cards.js';
import { bestWild, highSpadeInHole, partial } from '../../../shared/src/handRank.js';
import { VARIANT_ART, VARIANT_BLURB, VARIANT_LABEL, isCommunity, madeCommunity } from '../../../shared/src/pokerGames.js';
import type { HoldemSeatView, HoldemView } from '../../../shared/src/protocol.js';
import type { HouseCtx } from './house';

/** Table seats 0–5 clockwise, on the felt's printed seat spots. */
const SEAT_ZONES = ['seat_1', 'seat_2', 'seat_4', 'seat_8', 'seat_7', 'seat_3'];

const ui = { raiseKey: '', raiseTo: 0, drawKey: '', drawPick: [] as number[] };

const ACTION_LABEL: Record<string, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', 'all-in': 'All in', 'small blind': 'Small blind', 'big blind': 'Big blind',
};

function slot(z: Zone | undefined, c: CardView): HTMLElement | null {
  if (!z) return null;
  const el = cardEl(c);
  el.classList.add('slot-card');
  Object.assign(el.style, cardBox(z));
  return el;
}

const SUIT_GLYPH: Record<string, string> = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };

/** An opponent's face-up card as a bold rank-and-suit tile: readable at any size, unlike the full card art. */
function tile(c: CardView, wild: string[]): HTMLElement {
  if ('hidden' in c) return h('span.mini-card.back', { 'aria-label': 'Face-down card' });
  if ('joker' in c) return h('span.mini-card.wild', { 'aria-label': 'Joker' }, h('b', null, 'JK'));
  const red = c.s === 'hearts' || c.s === 'diamonds';
  return h('span.mini-card', { class: [red ? 'red' : '', wild.includes(c.r) ? 'wild' : ''].filter(Boolean).join(' '), 'aria-label': cardName(c) },
    h('b', null, c.r), h('i', null, SUIT_GLYPH[c.s]));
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
    s.cards.length && s.playerId !== me ? h('div.ps-cards', { class: s.cards.every((card) => 'hidden' in card) ? 'backs' : '' }, ...s.cards.map((card) => tile(card, st.wildRanks))) : h('span'),
    s.button ? h('span.dealer-btn', { title: isCommunity(st.variant) ? 'Dealer button' : 'Deal marker' }, 'D') : h('span'),
    (s.up.length || s.hiddenCount) && s.playerId !== me ? h('div.ps-up', null, ...s.up.map((card) => tile(card, st.wildRanks)), ...(s.hiddenCount > 2 ? [h('span.mini-card.back.count', { 'aria-label': `${s.hiddenCount} face-down cards` }, `×${s.hiddenCount}`)] : Array.from({ length: s.hiddenCount }, () => tile({ hidden: true }, [])))) : h('span'),
    st.leaderSeat === s.seat ? h('span.leader-tag', null, 'LEADS') : h('span'),
  );
  return plate;
}

/** What your cards make right now, by the table's rules. */
function madeHand(st: HoldemView, mine: Card[], up: Card[]): string | null {
  const wild = (c: Card) => st.wildRanks.includes(c.r);
  if (isCommunity(st.variant)) return madeCommunity(st.variant, mine, st.board, st.board2);
  if (st.variant === 'midnight-baseball') return up.length ? partial(up, wild).name : null;
  const all = [...mine, ...up];
  const high = all.length >= 5 ? bestWild(all, wild).name : all.length ? partial(all, wild).name : null;
  if (st.variant === 'high-chicago' && high) return `${high} · ${highSpadeInHole(mine)?.name ?? 'no spade in the hole'}`;
  return high;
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
  // Dealer's Choice: the table wears the felt of the game being played, and its own while the button picks.
  const dealing = st.phase === 'playing' || st.phase === 'showdown';
  const art = tableArt(st.choice ? { ...def, art: dealing ? VARIANT_ART[st.variant] : def.art } : def);
  const z = art?.zones ?? {};
  const mySeat = st.you ? st.seats[st.you.seat] : null;
  const seated = !!st.you;
  const stage = h('div.stage.house-stage.poker-stage', { style: art ? { backgroundImage: `url(${art.url})` } : {} });
  st.board.forEach((card, i) => stage.append(slot(z[`community_${i + 1}`] ?? z[`board_a_${i + 1}`], card) ?? ''));
  st.board2?.forEach((card, i) => stage.append(slot(z[`board_b_${i + 1}`], card) ?? ''));
  if (st.pot) stage.append(h('div.poker-pot', { style: (() => { const c = zoneCenter(z.pot!); return { left: `${c.x}%`, top: `${c.y}%` }; })() }, chipStackEl(st.pot, { max: 5 })));
  // Your own cards live in one place only: the dock under the felt, big enough to read and tap.
  const community = isCommunity(st.variant);
  st.seats.forEach((s, i) => {
    stage.append(seatPlate(s, st, z[SEAT_ZONES[i]], you.id) ?? '');
    stage.append(betChips(s, z[SEAT_ZONES[i]]) ?? '');
  });

  const myTurn = !!st.you && st.toAct === st.you.seat;
  const left = store.msLeft(def.id, st.msLeft);
  const msg = h('div.dock-msg', { class: myTurn || st.choice?.yours ? 'my-turn' : '', 'aria-live': 'polite' },
    st.choice?.yours ? 'Pick the game' : myTurn ? (st.you!.canFlip ? 'Your flip' : st.you!.canDiscard ? 'Throw one card away' : st.you!.canDraw ? 'The draw' : 'Your turn') : st.message);
  const timer = st.toAct !== null ? ctx.timer(def.id, `${def.id}:${st.hand}:${st.street}:${st.toAct}:${st.seats[st.toAct]?.up.length ?? 0}`, left) : null;
  const notes = [
    st.wildNote ? h('span.wild-note', null, st.wildNote) : null,
    st.toBeat && st.leaderSeat !== null ? h('span.to-beat', null, `To beat: ${st.toBeat} (${st.seats[st.leaderSeat].name})`) : null,
  ].filter((x): x is HTMLSpanElement => !!x);

  // Your hand, large, with what it makes.
  const mine = mySeat?.cards.filter((c): c is Card => 'r' in c) ?? [];
  const myUp = community ? [] : mySeat?.up ?? [];
  const made = madeHand(st, mine, myUp);
  const flip = () => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: 'flip' as 'fold', amount: st.you!.flipSeq });
  const hiddenRow = mySeat && mySeat.hiddenCount ? Array.from({ length: mySeat.hiddenCount }, (_, i) => {
    const back = cardEl({ hidden: true });
    if (i === 0 && st.you?.canFlip) { back.classList.add('flip-next'); back.setAttribute('role', 'button'); back.setAttribute('aria-label', 'Flip your next card'); back.addEventListener('click', flip); }
    return back;
  }) : [];
  const discarding = myTurn && !!st.you?.canDiscard;
  const drawing = myTurn && !!st.you?.canDraw;
  const drawKey = `${def.id}:${st.hand}`;
  if (ui.drawKey !== drawKey) { ui.drawKey = drawKey; ui.drawPick = []; }
  const discard = (i: number) => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: 'discard' as 'fold', amount: i });
  const myCard = (c: Card, i: number) => {
    const el = cardEl(c);
    if (drawing) {
      // Five-Card Draw: tap to mark the cards to throw away (up to the limit), tap again to keep.
      el.classList.add('draw-pick');
      if (ui.drawPick.includes(i)) el.classList.add('marked');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-pressed', String(ui.drawPick.includes(i)));
      el.setAttribute('aria-label', `${ui.drawPick.includes(i) ? 'Keep' : 'Throw away'} the ${c.r} of ${c.s}`);
      el.tabIndex = 0;
      const toggle = () => {
        if (ui.drawPick.includes(i)) ui.drawPick = ui.drawPick.filter((k) => k !== i);
        else if (ui.drawPick.length < (st.you?.maxDraw ?? 3)) ui.drawPick = [...ui.drawPick, i];
        ctx.render();
      };
      el.addEventListener('click', toggle);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    } else if (discarding) {
      el.classList.add('discard-pick');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `Throw away the ${c.r} of ${c.s}`);
      el.tabIndex = 0;
      el.addEventListener('click', () => discard(i));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); discard(i); } });
    }
    return el;
  };
  // The dock: your cards, what they make, whose turn it is, the wild cards and the clock, in one strip.
  const dockCards = [...mine.map(myCard), ...myUp.map((c) => { const el = cardEl(c); el.classList.add('upcard'); return el; }), ...hiddenRow];
  const n = dockCards.length;
  const dock = h('div.poker-dock', { class: n >= 6 ? 'many' : n >= 4 ? 'some' : '' },
    n ? h('div.dock-cards', null, ...dockCards) : null,
    h('div.dock-info', null,
      msg,
      n ? h('div.dock-made', null, made ?? (st.variant === 'midnight-baseball' ? 'Your row — nobody has seen it' : '')) : null,
      notes.length ? h('div.dock-notes', null, ...notes) : null,
      timer));

  const controls = h('div.controls.poker-controls');
  if (drawing) {
    const n = ui.drawPick.length;
    const mask = ui.drawPick.reduce((m, k) => m | (1 << k), 0);
    controls.append(h('div.poker-actions', null,
      h('p.meta.discard-hint', null, `Tap up to ${st.you!.maxDraw} cards to throw away, then draw.`),
      h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'act', action: 'draw' as 'fold', amount: mask }) },
        n ? `Draw ${n}` : 'Stand pat')));
  } else if (st.choice && st.phase === 'choosing' && st.choice.yours) {
    // Your pick: every game on offer, with a line on what it is.
    controls.append(h('div.dc-pick', { role: 'group', 'aria-label': 'Pick the game' },
      h('p.dc-title', null, 'Dealer’s choice — you pick the game'),
      h('div.dc-grid', null, ...st.choice.options.map((o) => h('button.btn.dc-game', {
        type: 'button', class: o.id === st.variant ? 'last' : '',
        onclick: () => ctx.net.send({ t: 'game', tableId: def.id, op: 'choose', variant: o.id }),
      }, h('b', null, o.label), h('span', null, VARIANT_BLURB[o.id]))))));
  } else if (discarding) {
    controls.append(h('div.poker-actions', null,
      h('p.meta.discard-hint', null, 'Tap the card you want to throw away. You keep the other two for the turn and river.')));
  } else if (myTurn && st.you?.canFlip) {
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
    const allInTo = y.stack + y.committed;
    const raiseLabel = () => (ui.raiseTo >= allInTo ? `All in ${fmt(allInTo)}` : `${y.currentBet ? 'Raise to' : 'Bet'} ${fmt(ui.raiseTo)}${y.potLimit && ui.raiseTo >= y.maxRaiseTo ? ' (pot)' : ''}`);
    const raiseBtn = h('button.btn.primary', { type: 'button', onclick: () => send('raise', ui.raiseTo) }, raiseLabel());
    controls.append(
      h('div.poker-actions', null,
        h('button.btn', { type: 'button', onclick: () => send('fold') }, 'Fold'),
        y.canCheck ? h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('check') }, 'Check')
          : h('button.btn.blue', { type: 'button', 'data-autofocus': true, onclick: () => send('call') }, y.call >= y.stack ? `Call all in ${fmt(y.call)}` : `Call ${fmt(y.call)}`)),
      y.canRaise ? h('div.poker-raise', null,
        h('div.actions-row', { style: { marginTop: 0 } },
          preset('Min', y.minRaiseTo), preset('½ pot', y.currentBet + potAfterCall / 2), preset('Pot', y.currentBet + potAfterCall),
          y.maxRaiseTo >= allInTo ? preset('All in', y.maxRaiseTo) : null),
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

  const log = h('details.poker-log', null, h('summary', null, st.hand ? `Hand ${st.hand} history` : 'Table history'), h('ul', null, ...st.log.slice().reverse().map((line) => h('li', null, line))));
  const leaving = mySeat?.inHand && st.phase === 'playing';
  const head = seated ? [h('button.btn.small.leave-btn', { type: 'button', title: leaving ? 'Leave after this hand' : 'Leave your seat', 'aria-label': leaving ? 'Leave after this hand' : 'Leave your seat', onclick: () => ctx.net.send({ t: 'unsit' }) }, 'Leave')] : [];
  const sub = st.choice ? (dealing ? `${VARIANT_LABEL[st.variant]} · ${st.structure}` : `Dealer’s choice · the button picks · up to ${def.seats} players`) : `${st.structure} · up to ${def.seats} players`;
  return ctx.sheet(def.name, sub, [stage, dock, controls, log], { extra: head });
}
