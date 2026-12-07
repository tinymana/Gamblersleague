/**
 * Vegas Stakes–style: a teammate running low comes to you with a dialogue box (portrait, name, the
 * line typing out) and asks for a loan. Lend 500 or 1,000, or say no; anyone on the team can answer.
 */
import { h, store } from './store';
import { audio } from './audio';
import { fmt } from '../../shared/src/chips.js';
import { tableById } from '../../shared/src/config.js';
import { teammateById } from '../../shared/src/teammates.js';
import { MATE_VOICE } from '../../shared/src/voiceLines.js';
import type { Net } from './net';

const LEND = [500, 1_000];
const seen = new Set<string>();
let box: HTMLElement | null = null;
let showing: string | null = null;

function lineFor(name: string, bankroll: number, tableId: string | null, seed: number): string {
  const at = tableId ? tableById(tableId)?.name : null;
  const lines = [
    `Hey boss, it’s ${name.split(' ')[0]}. I’m down to ${fmt(bankroll)} chips${at ? ` at ${at}` : ''}. Can you spot me a little? I’ll pay you back with interest.`,
    `Rough night${at ? ` at ${at}` : ''}. ${fmt(bankroll)} chips left. Lend me some and I’ll make it worth your while.`,
    `I hate to ask… I’m down to ${fmt(bankroll)}. One good run and I’m back. You in?`,
  ];
  return lines[seed % lines.length];
}

function close(): void {
  box?.remove();
  box = null;
  showing = null;
}

export function startMateAsks(net: Net): void {
  const show = () => {
    const team = store.you?.team;
    const asks = (store.teams?.asks ?? []).filter((a) => a.team === team);
    if (showing && !asks.some((a) => a.id === showing)) close(); // someone else answered
    if (showing || store.you?.status !== 'active') return;
    const ask = asks.find((a) => !seen.has(a.id));
    if (!ask) return;
    const t = teammateById(ask.npcId);
    if (!t) return;
    seen.add(ask.id);
    showing = ask.id;
    const slot = MATE_VOICE[t.id];
    if (slot) audio.voice(slot, Math.random() < 0.5 ? 'ask-1' : 'ask-2', { priority: true, maxWait: 4000 });
    const text = lineFor(t.name, ask.bankroll, ask.tableId, ask.at);
    const say = h('p.ask-text', { 'aria-live': 'polite' });
    const answer = (amount: number) => {
      net.send({ t: 'team.lend', askId: ask.id, amount });
      if (slot) audio.voice(slot, amount ? 'thanks' : 'no-thanks', { priority: true });
      close();
    };
    const wallet = store.you?.wallet ?? 0;
    box = h('div.mate-ask', { class: t.team, role: 'dialog', 'aria-label': `${t.name} asks for a loan` },
      h('img.mate-ask-face', { src: `assets/teammates/${t.id}.webp`, alt: '' }),
      h('div.mate-ask-body', null,
        h('b', null, t.name), say,
        h('div.mate-ask-buttons', null,
          ...LEND.map((n) => h('button.btn.primary', { type: 'button', disabled: wallet < n, onclick: () => answer(n) }, `Lend ${fmt(n)}`)),
          h('button.btn', { type: 'button', onclick: () => answer(0) }, 'Not this time'),
          h('button.btn.small.ghost', { type: 'button', 'aria-label': 'Decide later', onclick: () => close() }, 'Later')),
        h('div.meta', null, 'Out of your wallet. They pay you back, plus 10%, once they’re winning again. Say no and they borrow from the house, which counts against the team at month end.')));
    document.body.append(box);
    // Type the line out, Vegas Stakes style (instant with reduced motion).
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) say.textContent = text;
    else {
      let i = 0;
      const tick = () => { if (!box || showing !== ask.id) return; say.textContent = text.slice(0, ++i); if (i < text.length) setTimeout(tick, 18); };
      tick();
    }
  };
  store.on('teams', show);
  store.on('you', show);
}
