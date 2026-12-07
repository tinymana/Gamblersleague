/**
 * How to Play: the card behind the ⓘ on every table. A plain-language guide (shared/src/howToPlay.ts),
 * the hand chart for card games, then the table's own rules and payouts as the fine print.
 * It lives on <body> rather than in the panel, so the table screen redrawing underneath doesn't close it.
 */
import { h, store } from './store';
import { RANK_CHARTS, guideFor, type Guide } from '../../shared/src/howToPlay.js';
import { VARIANT_LABEL } from '../../shared/src/pokerGames.js';
import type { PokerVariant, TableDef } from '../../shared/src/config.js';

let open: { el: HTMLElement; back: Element | null } | null = null;

export function closeHowTo(): void {
  if (!open) return;
  open.el.remove();
  (open.back as HTMLElement | null)?.focus?.();
  open = null;
}

function guideBlock(g: Guide): HTMLElement[] {
  const chart = g.chart ? RANK_CHARTS[g.chart] : null;
  return [
    h('p.howto-goal', null, g.goal),
    h('h3', null, 'How a round goes'),
    h('ol.howto-steps', null, ...g.steps.map((s) => h('li', null, s))),
    h('h3', null, 'Tips'),
    h('ul', null, ...g.tips.map((s) => h('li', null, s))),
    ...(chart ? [
      h('h3', null, chart.title),
      h('table.howto-chart', null, h('tbody', null, ...chart.rows.map(([a, b], i) => h('tr', null, h('td.n', null, String(i + 1)), h('th', null, a), h('td', null, b))))),
      ...(chart.note ? [h('p.meta', null, chart.note)] : []),
    ] : []),
  ];
}

/** Open the guide for a table. At Dealer's Choice it starts on the game being played, with the others a tap away. */
export function openHowTo(def: TableDef, pick?: PokerVariant | null): void {
  const back = open?.back ?? document.activeElement;
  closeHowTo();
  const live = store.games.get(def.id) as { kind?: string; variant?: PokerVariant } | undefined;
  const current = pick ?? (live?.kind === 'holdem' ? live.variant : null) ?? null;
  const choice = def.poker?.choice ?? null;
  const guide = guideFor(def, choice ? current : null);
  const title = choice && current ? VARIANT_LABEL[current] : def.name;

  const body: (HTMLElement | null)[] = [];
  if (choice) {
    body.push(h('p.howto-goal', null, 'Before every hand, the player on the button picks one of these games. Tap one to learn it.'));
    body.push(h('div.howto-games', null, ...choice.map((v) => h('button.btn.small', {
      type: 'button', class: v === current ? 'primary' : '', 'aria-pressed': v === current ? 'true' : 'false', onclick: () => openHowTo(def, v),
    }, VARIANT_LABEL[v]))));
  }
  if (guide) body.push(...(choice ? [h('h2.howto-sub', null, title)] : []), ...guideBlock(guide));
  body.push(h('h3', null, choice ? 'Table rules' : 'Full rules'), h('ul.howto-fine', null, ...def.rules.map((r) => h('li', null, r))));
  if (def.payouts.length) body.push(h('h3', null, 'Payouts'), h('ul.howto-fine', null, ...def.payouts.map((r) => h('li', null, r))));

  const card = h('section.howto-card', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'howto-title' },
    h('div.howto-head', null,
      h('div', null, h('small', null, 'How to play'), h('h2.silver', { id: 'howto-title' }, choice ? def.name : title)),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close how to play', onclick: () => closeHowTo() }, '✕')),
    h('div.howto-body', null, ...body));
  const el = h('div.howto-scrim', {
    onclick: (e: Event) => { if (e.target === el) closeHowTo(); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeHowTo(); } },
  }, card);
  document.body.append(el);
  open = { el, back };
  (card.querySelector('.icon-btn') as HTMLElement).focus();
}

export const howToOpen = (): boolean => !!open;
