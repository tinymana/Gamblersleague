/**
 * Milestones & gear: the Lucky Blackjack Outfit, your Luck and what it does, Luck training with
 * skill points, and every milestone with its progress.
 */
import { h, store } from '../store';
import { GEAR, LUCK_BONUS_PCT, LUCK_TRAINING_MAX, OUTFIT_NAME, RIVAL, RIVAL_LUCK_FACTOR, SET_BONUS, luckAt, trainingCost, type GearId } from '../../../shared/src/gear.js';
import { fmt } from '../../../shared/src/chips.js';
import type { Net } from '../net';

/** Small drawn icons for the outfit (no art pack for gear yet). */
const ICON: Record<GearId, string> = {
  cufflinks: '<svg viewBox="0 0 48 48"><rect x="6" y="14" width="14" height="14" rx="3" fill="currentColor"/><rect x="28" y="20" width="14" height="14" rx="3" fill="currentColor"/><path d="M13 28v6M35 20v-6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="13" cy="21" r="3" fill="#0b0c10"/><circle cx="35" cy="27" r="3" fill="#0b0c10"/></svg>',
  vest: '<svg viewBox="0 0 48 48"><path d="M16 6l8 10 8-10 8 6v30H30l-6-10-6 10H8V12z" fill="currentColor"/><circle cx="24" cy="24" r="2" fill="#0b0c10"/><circle cx="24" cy="31" r="2" fill="#0b0c10"/></svg>',
  fedora: '<svg viewBox="0 0 48 48"><ellipse cx="24" cy="32" rx="20" ry="6" fill="currentColor"/><path d="M12 31c0-10 4-19 12-19s12 9 12 19z" fill="currentColor"/><path d="M12 26h24" stroke="#0b0c10" stroke-width="3"/></svg>',
  ring: '<svg viewBox="0 0 48 48"><circle cx="24" cy="30" r="12" fill="none" stroke="currentColor" stroke-width="5"/><path d="M17 14h14l-3 7h-8z" fill="currentColor"/></svg>',
};

export function gearScreen(net: Net, sheet: (title: string, meta: string, content: HTMLElement[]) => HTMLElement): HTMLElement {
  const v = store.gear;
  if (!v) return sheet('Milestones & gear', 'League Play', [h('p.meta', null, 'Checking your trophy case…')]);
  const icon = (id: GearId) => { const s = h('span.gear-icon'); s.innerHTML = ICON[id]; return s; };
  const outfit = h('div.gear-row', null, ...GEAR.map((g) => {
    const owned = v.gear.includes(g.id);
    return h('div.gear-piece', { class: owned ? 'owned' : 'locked' }, icon(g.id),
      h('b', null, g.name), h('span', null, owned ? `+${g.luck} Luck` : g.from));
  }));
  const full = v.gear.length === GEAR.length;
  const level = v.training;
  const cost = trainingCost(level);
  const train = level >= LUCK_TRAINING_MAX ? h('span.meta', null, `Luck training maxed (+${LUCK_TRAINING_MAX}).`)
    : h('button.btn.blue', { type: 'button', disabled: v.points < cost, onclick: () => net.send({ t: 'gear.train' }) }, `Train Luck +1 · ${cost} point${cost > 1 ? 's' : ''}`);
  const luckBox = h('div.box.luck-box', null,
    h('h3', null, `Your Luck: ${v.luck}%`),
    h('p', { style: { margin: '0 0 8px' } }, `At blackjack, every winning hand has a ${v.luck}% chance of a bonus worth ${LUCK_BONUS_PCT}% of your stake, paid by the house. At ${RIVAL.name.split(' “')[0]}’s table (High Limit Blackjack) it’s cut to ${luckAt(v.luck, RIVAL.tableId)}%.`),
    h('dl.facts', null,
      h('dt', null, 'Outfit'), h('dd', null, `${v.gear.length} of ${GEAR.length} pieces · +${GEAR.filter((g) => v.gear.includes(g.id)).reduce((a, g) => a + g.luck, 0)}${full ? ` and the full-set bonus +${SET_BONUS}` : ` (the full set adds +${SET_BONUS})`}`),
      h('dt', null, 'Training'), h('dd', null, `+${level} of ${LUCK_TRAINING_MAX}`),
      h('dt', null, 'Skill points'), h('dd', null, fmt(v.points))),
    h('div.actions-row', { style: { marginTop: '8px' } }, train),
    h('p.meta', { style: { margin: '8px 0 0' } }, `Luck is capped at 15% and never changes the cards: it only adds the bonus. Gear and training stay with you every season. Dominique keeps ${Math.round(RIVAL_LUCK_FACTOR * 100)}% of anyone’s Luck at her table.`));
  const done = v.milestones.filter((m) => m.done).length;
  const list = h('ul.milestones', null, ...v.milestones.map((m) => h('li', { class: m.done ? 'done' : '' },
    h('div.ms-head', null, h('b', null, `${m.done ? '✓ ' : ''}${m.label}`), h('span.meta', null, `+${m.points} point${m.points > 1 ? 's' : ''}${m.gear ? ` · ${GEAR.find((g) => g.id === m.gear)!.name}` : ''}`)),
    h('div.meta', null, m.desc),
    m.target > 1 && !m.done ? h('div.ms-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(m.target), 'aria-valuenow': String(m.progress) },
      h('i', { style: { width: `${Math.round((m.progress / m.target) * 100)}%` } }), h('span', null, `${fmt(m.progress)} / ${fmt(m.target)}`)) : null)));
  return sheet('Milestones & gear', `${OUTFIT_NAME} · ${done} of ${v.milestones.length} milestones`, [
    h('div.box', null, h('h3', null, OUTFIT_NAME), outfit), luckBox,
    h('div.box', null, h('h3', null, 'Milestones'), list),
  ]);
}
