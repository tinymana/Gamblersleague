/**
 * Who speaks when: the dealer at the table you're watching calls the game, the house announcer covers
 * the big moments on the floor, and your team's teammates react to being drafted, moved and how their
 * sessions go. Lines come from shared/src/voiceLines.ts; a line with no recording yet is skipped.
 */
import { store } from './store';
import { audio } from './audio';
import { DEALER_VOICE, MATE_VOICE } from '../../shared/src/voiceLines.js';
import { FAMILY_OF, teammateById } from '../../shared/src/teammates.js';
import { tableById } from '../../shared/src/config.js';
import { cutsceneHooks, type CutsceneId } from './cutscenes';
import type { RedDogView, BacView, BjTableView, CrapsView, HoldemView, KenoView, PgView, RlTableView, SicBoView, StudView, TeamBoard, WheelView, BingoView, WarView } from '../../shared/src/protocol.js';

const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
const say = (tableId: string, id: string, opts?: { maxWait?: number }) => {
  const slot = DEALER_VOICE[tableId];
  if (slot) audio.voice(slot, id, opts);
};
const announce = (id: string) => audio.voice('announcer', id, { priority: true, maxWait: 6000 });
const mate = (npcId: string, id: string) => {
  const slot = MATE_VOICE[npcId];
  if (slot) audio.voice(slot, id, { maxWait: 5000 });
};

export function startVoiceTriggers(): () => void {
  const prev = new Map<string, unknown>();

  const onTable = (kind: 'game' | 'bj' | 'rl', tableId?: string) => {
    if (!tableId) return;
    const map = (kind === 'game' ? store.games : kind === 'bj' ? store.bj : store.rl) as Map<string, unknown>;
    const st = map.get(tableId) as Record<string, unknown> | undefined;
    if (!st) return;
    const before = prev.get(tableId) as Record<string, unknown> | undefined;
    prev.set(tableId, structuredClone(st));
    if (!before) {
      say(tableId, 'welcome');
      return;
    }
    const entered = (phase: string) => st.phase === phase && before.phase !== phase;

    if (kind === 'rl') {
      const v = st as unknown as RlTableView;
      if (entered('betting')) say(tableId, 'bets-open');
      if (entered('spinning')) say(tableId, 'no-more-bets');
      if (entered('result') && v.result != null) say(tableId, `rl-${v.result}`, { maxWait: 4000 });
      return;
    }
    if (kind === 'bj') {
      const v = st as unknown as BjTableView;
      if (entered('done')) {
        const me = v.seats.find((s) => s.playerId === store.you?.id);
        if (me?.hands.some((h) => h.outcome === 'blackjack')) say(tableId, 'blackjack');
        const t = v.dealer.total;
        if (t != null && t > 21) say(tableId, 'dealer-busts');
        else if (t != null && t >= 17) say(tableId, `dealer-${t}`);
      }
      if (entered('betting')) say(tableId, 'bets-open');
      return;
    }

    switch (st.kind) {
      case 'craps': {
        const v = st as unknown as CrapsView;
        if (!entered('result') || !v.dice) break;
        const [a, b] = v.dice;
        const t = a + b;
        const c = v.call;
        const id = /Seven out/.test(c) ? 'seven-out' : /point is made/.test(c) ? (a === b ? `hard-${t}` : 'point-made')
          : /come-out/.test(c) ? 'winner-7' : /Yo/.test(c) ? 'yo' : /Aces/.test(c) ? 'aces' : /Ace-deuce/.test(c) ? 'ace-deuce' : /Midnight/.test(c) ? 'midnight'
          : /Mark it/.test(c) ? `point-${t}` : a === b && [4, 6, 8, 10].includes(t) ? `hard-${t}` : `roll-${t}`;
        say(tableId, id);
        if (id === 'seven-out') say(tableId, 'new-shooter');
        break;
      }
      case 'sic-bo': {
        const v = st as unknown as SicBoView;
        if (entered('live')) say(tableId, 'shaking');
        if (entered('result') && v.dice) {
          const t = v.dice[0] + v.dice[1] + v.dice[2];
          const triple = v.dice[0] === v.dice[1] && v.dice[1] === v.dice[2];
          say(tableId, `total-${t}`);
          say(tableId, triple ? 'triple' : t <= 10 ? 'small' : 'big');
        }
        break;
      }
      case 'big-six': {
        const v = st as unknown as WheelView;
        if (entered('live')) say(tableId, 'round-she-goes');
        if (entered('result') && v.landed) say(tableId, `wheel-${v.landed}`, { maxWait: 4000 });
        break;
      }
      case 'keno': {
        const v = st as unknown as KenoView;
        const pb = before as unknown as KenoView;
        if (entered('live')) say(tableId, 'keno-start');
        // Only your numbers get called: twenty balls come out faster than anyone could read them.
        const mine = new Set(v.myBets.flatMap((b) => b.numbers ?? []));
        for (const n of v.drawn.slice(pb.drawn?.length ?? 0)) if (mine.has(n)) say(tableId, `keno-${n}`, { maxWait: 1500 });
        if (entered('result')) say(tableId, 'keno-done');
        break;
      }
      case 'bingo': {
        const v = st as unknown as BingoView;
        const pb = before as unknown as BingoView;
        if (entered('live')) say(tableId, 'bingo-start');
        for (const n of v.drawn.slice(pb.drawn?.length ?? 0)) say(tableId, `bingo-${n}`, { maxWait: 900 });
        if (entered('result')) say(tableId, v.myBets.some((b) => (b.hits ?? 0) > 0) ? 'bingo-line' : 'bingo-done');
        break;
      }
      case 'red-dog': {
        const v = st as unknown as RedDogView;
        const pv = before as unknown as RedDogView;
        if (entered('betting')) say(tableId, 'bets-open');
        if (v.opening && !pv.opening) {
          const o = v.opening;
          say(tableId, o.kind === 'consecutive' ? 'rd-consecutive' : o.kind === 'pair' ? 'rd-pair' : `rd-spread-${o.spread}`);
          if (v.deciding) say(tableId, 'rd-raise');
        }
        if (entered('result') && v.opening && v.opening.kind !== 'consecutive') {
          const won = v.history[0]?.win;
          say(tableId, v.opening.kind === 'pair' ? (won ? 'rd-trips' : 'push') : won ? 'rd-inside' : 'rd-outside');
        }
        break;
      }
      case 'baccarat': {
        const v = st as unknown as BacView;
        if (entered('dealing')) say(tableId, 'no-more-bets');
        if (entered('result') && v.winner) say(tableId, v.winner === 'tie' ? 'tie' : `${v.winner}-wins`);
        break;
      }
      case 'stud': {
        const v = st as unknown as StudView;
        if (entered('decide')) say(tableId, v.game === 'caribbean' ? 'raise-or-fold' : 'play-or-fold');
        if (entered('done') && v.dealer.qualifies != null) say(tableId, v.dealer.qualifies ? 'qualifies' : 'no-qualify');
        break;
      }
      case 'war': {
        const v = st as unknown as WarView;
        if (entered('decide')) say(tableId, 'war-tie');
        if (entered('war')) say(tableId, v.seats.some((s) => s.war) ? 'war-go' : 'war-surrender');
        if (entered('done') && v.seats.some((s) => s.outcome === 'war-win' || s.outcome === 'war-tie')) say(tableId, 'war-win');
        break;
      }
      case 'pai-gow': {
        const v = st as unknown as PgView;
        const pv = before as unknown as PgView;
        if (v.mine?.phase === 'done' && pv.mine?.phase !== 'done') {
          const o = (v.mine as unknown as { outcome?: string }).outcome;
          say(tableId, o === 'win' ? 'both-win' : o === 'push' ? 'one-each' : 'house-wins');
        }
        break;
      }
      case 'holdem': {
        const v = st as unknown as HoldemView;
        const pv = before as unknown as HoldemView;
        if (v.hand !== pv.hand && v.hand > 0) { say(tableId, 'blinds'); break; }
        if (v.variant === 'holdem' || v.variant === 'omaha-low') {
          if (v.board.length === 3 && pv.board.length < 3) say(tableId, 'flop');
          if (v.board.length === 4 && pv.board.length < 4) say(tableId, 'turn');
          if (v.board.length === 5 && pv.board.length < 5) say(tableId, 'river');
        }
        if (v.wildNote && v.wildNote !== pv.wildNote && /queen/i.test(v.wildNote)) say(tableId, 'queen-up');
        if (v.seats.some((s, i) => s.lastAction === 'all-in' && pv.seats[i]?.lastAction !== 'all-in')) say(tableId, 'all-in');
        if (entered('showdown')) say(tableId, 'showdown');
        break;
      }
    }
  };

  // ---- the announcer --------------------------------------------------------------------------
  const CUT_LINE: Partial<Record<CutsceneId, string>> = {
    'hot-streak': 'big-win-2', 'rank-up': 'rank-up', 'room-unlock-gold': 'high-limit', 'room-unlock-marble': 'pit-100', 'house-loan': 'loan', 'debt-hit': 'debt', billionaire: 'billionaire',
  };
  cutsceneHooks.start.push((id) => { const l = CUT_LINE[id]; if (l) announce(l); });

  const onToast = (e: Event) => {
    const { text, tone } = (e as CustomEvent<{ text: string; tone: string }>).detail;
    if (/jackpot/i.test(text) && tone === 'win') announce(pick(['jackpot-1', 'jackpot-2']));
    else if (/Team (Red|Blue) is worth a billion/.test(text)) announce(text.includes('Red') ? 'billion-red' : 'billion-blue');
    else if (/takes the month/.test(text)) { announce(text.includes('Team Red takes') ? 'month-red' : 'month-blue'); announce('new-month'); }
    else if (/starts now/.test(text)) announce('new-month');
    else if (/paid you back/.test(text)) {
      const who = [...Object.keys(MATE_VOICE)].map((id) => teammateById(id)).find((t) => t && text.startsWith(t.name));
      if (who) mate(who.id, 'repay');
    }
  };
  document.addEventListener('gl-toast', onToast);

  // ---- the League: the lead changing hands, and your teammates ---------------------------------
  let lastLead: 'red' | 'blue' | null = null;
  let lastLeadAt = 0;
  let roster = new Map<string, TeamBoard['roster'] extends (infer R)[] | undefined ? R : never>();
  const onTeams = () => {
    const b = store.teams;
    if (!b?.month || !b.roster) return;
    const e = b.month.earned;
    const lead = e.red === e.blue ? null : e.red > e.blue ? 'red' : 'blue';
    if (lead && lastLead && lead !== lastLead && performance.now() - lastLeadAt > 10 * 60_000) {
      announce(`lead-${lead}`);
      lastLeadAt = performance.now();
    }
    lastLead = lead ?? lastLead;
    const team = store.you?.team;
    const next = new Map(b.roster.map((r) => [r.id, r]));
    if (roster.size || next.size) {
      for (const r of b.roster) {
        if (r.team !== team || r.status !== 'active') continue;
        const old = roster.get(r.id);
        if (!old) { if (roster.size || next.size === 1) mate(r.id, pick(['drafted-1', 'drafted-2', 'drafted-3'])); continue; }
        if (r.tableId !== old.tableId) {
          const def = r.tableId ? tableById(r.tableId) : null;
          const t = teammateById(r.id);
          const fam = def ? FAMILY_OF[def.game] : null;
          mate(r.id, !def ? 'bench' : fam && t?.likes.includes(fam) ? pick(['love-1', 'love-2']) : pick(['hate-1', 'hate-2']));
        } else if (r.loan > old.loan) mate(r.id, 'broke');
        else if (r.last && r.last.at !== old.last?.at) {
          if (r.last.net >= 400) mate(r.id, pick(['hot-1', 'hot-2']));
          else if (r.last.net <= -400) mate(r.id, pick(['cold-1', 'cold-2']));
        }
      }
    }
    roster = next;
  };

  const offs = [
    store.on('game', (id) => onTable('game', id as string | undefined)),
    store.on('bj', (id) => onTable('bj', id as string | undefined)),
    store.on('rl', (id) => onTable('rl', id as string | undefined)),
    store.on('teams', onTeams),
    () => document.removeEventListener('gl-toast', onToast),
  ];
  // The house says hello once per visit.
  setTimeout(() => announce('welcome'), 1200);
  return () => offs.forEach((f) => f());
}
