/**
 * Table sounds from state changes: cards dealt and flipped, folds, chips going in, pots collected,
 * the roulette wheel. Reads the views the server already sends; no game logic here.
 */
import { store } from './store';
import { audio, type Sfx } from './audio';
import type { BjTableView, HoldemView } from '../../shared/src/protocol.js';

const CHIP_FOR: Record<string, Sfx> = {
  'small blind': 'chip-single', 'big blind': 'chip-single', 'bring-in': 'chip-single', call: 'chip-single',
  bet: 'chip-stack', raise: 'chip-stack', complete: 'chip-stack', 'all-in': 'chip-big-push',
};

/** Count face-up and face-down cards anywhere in a view. */
function cardCounts(v: unknown): { total: number; hidden: number } {
  let total = 0, hidden = 0;
  const walk = (x: unknown) => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    const o = x as Record<string, unknown>;
    if (o.hidden === true) { total++; hidden++; return; }
    if (typeof o.r === 'string' && typeof o.s === 'string') { total++; return; }
    for (const k in o) if (k !== 'log' && k !== 'recent') walk(o[k]);
  };
  walk(v);
  return { total, hidden };
}

export function startSfxTriggers(): () => void {
  const prev = new Map<string, unknown>();
  let lastInPlay = store.you?.inPlay ?? 0;
  let lastWallet = store.you?.wallet ?? 0;

  const deal = (n: number) => { for (let i = 0; i < Math.min(n, 10); i++) audio.sfx('card-deal', { delayMs: i * 85 }); };

  const onGame = (kind: 'game' | 'bj' | 'rl', tableId?: string) => {
    const map = kind === 'game' ? store.games : kind === 'bj' ? store.bj : store.rl;
    const ids = tableId ? [tableId] : [...map.keys()];
    for (const id of ids) {
      const st = (map as Map<string, unknown>).get(id) as Record<string, unknown> | undefined;
      if (!st) continue;
      const before = prev.get(id) as Record<string, unknown> | undefined;
      prev.set(id, structuredClone(st));
      if (!before) continue;
      if (kind === 'rl') {
        if (st.phase !== before.phase && st.phase === 'spinning') audio.sfx('roulette-spin');
        if (st.phase !== before.phase && st.phase === 'result') audio.sfx('roulette-drop');
        continue;
      }
      if (st.kind === 'slots') continue;
      if (st.kind === 'holdem') {
        const a = before as unknown as HoldemView, b = st as unknown as HoldemView;
        if (b.hand !== a.hand && b.hand > 0) { audio.sfx('card-shuffle'); deal(b.seats.filter((s) => s.inHand).length * 2); continue; }
        if (b.you && (!a.you || a.toAct !== b.toAct || a.street !== b.street || (b.you.canFlip && !a.you.canFlip))) audio.sfx('rise', { volume: 0.7 });
        if (b.board.length > a.board.length) for (let i = 0; i < b.board.length - a.board.length; i++) audio.sfx('card-flip', { delayMs: i * 130 });
        b.seats.forEach((s, i) => {
          const o = a.seats[i];
          if (!o || s.playerId !== o.playerId) return;
          if (s.up.length > o.up.length) audio.sfx(b.variant === 'midnight-baseball' ? 'card-flip' : 'card-deal');
          if (s.lastAction && (s.lastAction !== o.lastAction || s.bet > o.bet)) {
            if (s.lastAction === 'fold') audio.sfx('card-fold');
            else if (CHIP_FOR[s.lastAction] && s.bet > o.bet) audio.sfx(CHIP_FOR[s.lastAction]);
          }
          // Your all-in went in and someone else took the pot: the rail groans.
          if (s.playerId === store.you?.id && s.lastAction === 'all-in' && b.phase === 'showdown' && a.phase !== 'showdown' && s.won === 0 && b.seats.some((x) => x.won > 0)) audio.sfx('groan', { delayMs: 500, volume: 0.8 });
          if (s.won > 0 && o.won === 0) {
            audio.sfx('chip-collect', { delayMs: 250 });
            if (b.you?.seat === i || s.playerId === store.you?.id) audio.sfx('win-chime', { delayMs: 400 });
          }
        });
        continue;
      }
      if (kind === 'bj') {
        const a = before as unknown as BjTableView, b = st as unknown as BjTableView, me = store.you?.id;
        if (me && b.turn?.playerId === me && (a.turn?.playerId !== me || a.turn.hand !== b.turn.hand)) audio.sfx('rise', { volume: 0.7 });
      }
      // House games and blackjack: new cards are dealt, hidden cards turn over.
      const c0 = cardCounts(before), c1 = cardCounts(st);
      if (c1.total > c0.total) deal(c1.total - c0.total);
      else if (c1.total === c0.total && c1.hidden < c0.hidden) audio.sfx('card-flip');
    }
  };

  const onYou = () => {
    const you = store.you;
    if (!you) return;
    const seatedPoker = you.seatedAt && /holdem|omaha|ftq|baseball|midnight/.test(you.seatedAt);
    if (!seatedPoker) {
      if (you.inPlay > lastInPlay) audio.sfx('chip-single');
      else if (you.inPlay < lastInPlay && you.inPlay === 0) {
        // Settled: the stake came back with profit (win), exactly (push), or not at all (loss: silence).
        const back = you.wallet - lastWallet;
        if (back > lastInPlay) { audio.sfx('win-chime'); audio.sfx(back >= lastInPlay * 10 ? 'coin-pour' : 'coins', { delayMs: 200 }); }
        else if (back === lastInPlay) audio.sfx('chip-collect');
      }
    }
    lastInPlay = you.inPlay;
    lastWallet = you.wallet;
  };

  // A soft click on every tap of a button (the slot's spin button has its own sound).
  const tap = (e: Event) => {
    const b = (e.target as Element | null)?.closest?.('button');
    if (b && !(b as HTMLButtonElement).disabled && !b.matches('.slot-btn.spin')) audio.sfx('tap', { volume: 0.6 });
  };
  document.addEventListener('pointerdown', tap, { capture: true });

  // The poker clock: soft ticks for your last five seconds to act.
  const clock = setInterval(() => {
    for (const [id, st] of store.games) {
      const v = st as unknown as HoldemView;
      if (v.kind !== 'holdem' || !v.you || v.msLeft == null) continue;
      const left = store.msLeft(id, v.msLeft) ?? 0;
      if (left > 0 && left <= 5500) audio.sfx('tick', { volume: left < 2500 ? 0.9 : 0.6 });
    }
  }, 1000);
  let wasActive = store.you?.status === 'active';
  const onStatus = () => {
    const active = store.you?.status === 'active';
    if (wasActive && store.you && !active) { audio.sfx('womp'); audio.sfx('groan', { delayMs: 600 }); } // busted for the season
    wasActive = active;
  };

  const offs = [() => clearInterval(clock), store.on('you', onStatus), () => document.removeEventListener('pointerdown', tap, { capture: true }),
    store.on('game', (id) => onGame('game', id as string | undefined)), store.on('bj', (id) => onGame('bj', id as string | undefined)), store.on('rl', (id) => onGame('rl', id as string | undefined)),
    store.on('you', onYou),
    store.on('milestone', () => audio.sfx('badge')),
  ];
  return () => offs.forEach((f) => f());
}
