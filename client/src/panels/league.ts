/**
 * The League: Red vs Blue, 8 a side. This month's race to a million, your team's 8 (real players first,
 * then drafted teammates), table assignments with how well each teammate fits each game, the draft
 * pool, and the other side's roster.
 */
import { h, store } from '../store';
import { TABLES, tableById } from '../../../shared/src/config.js';
import { fmt } from '../../../shared/src/chips.js';
import { FAMILIES, FAMILY_LABEL, FAMILY_OF, SESSION_MINUTES, TEAMMATES, TEAM_SIZE, expectedReturn, teammateById, type Teammate } from '../../../shared/src/teammates.js';
import type { Team, TeammateView } from '../../../shared/src/protocol.js';
import type { Net } from '../net';

export interface LeagueCtx {
  net: Net;
  render(): void;
  tabs: HTMLElement;
  openProfile(id: string): void;
}

const ui = { showPool: false };
const TEAM_NAME: Record<Team, string> = { red: 'Team Red', blue: 'Team Blue' };
const portrait = (id: string, cls = '') => h('img.mate-face', { src: `assets/teammates/${id}.webp`, alt: '', class: cls, loading: 'lazy', width: 64, height: 64 });
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${fmt(Math.abs(n))}`;
const pct = (r: number) => `${(r * 100).toFixed(1)}%`;

function statBars(t: Teammate): HTMLElement {
  return h('div.mate-stats', null,
    ...FAMILIES.map((f) => h('div.stat', { title: `${FAMILY_LABEL[f]} ${t.ratings[f]}/10${t.likes.includes(f) ? ' · likes it' : ''}` },
      h('span', { class: t.likes.includes(f) ? 'liked' : '' }, FAMILY_LABEL[f]),
      h('i', null, h('b', { style: { width: `${t.ratings[f] * 10}%` } })),
      h('em', null, String(t.ratings[f])))),
    h('div.stat.luck', { title: `Luck ${t.luck}/10` }, h('span', null, 'Luck'), h('i', null, h('b', { style: { width: `${t.luck * 10}%` } })), h('em', null, String(t.luck))));
}

/** Tables a teammate can be sent to, best expected return first. */
function tableOptions(t: Teammate, current: string | null, worth: number): HTMLElement {
  const opts = TABLES.filter((d) => d.playable && FAMILY_OF[d.game])
    .map((d) => ({ d, r: expectedReturn(t, d.game)! }))
    .sort((a, b) => b.r - a.r);
  const roomMin: Record<string, number> = { floor: 0, 'high-limit': 10_000, 'pit-100': 100_000 };
  return h('select.mate-table', { 'aria-label': `Table for ${t.name}`, 'data-mate': t.id },
    h('option', { value: '', selected: !current }, 'On the bench'),
    ...opts.map(({ d, r }) => h('option', { value: d.id, selected: current === d.id, disabled: worth < (roomMin[d.room] ?? 0) },
      `${d.name} · ${pct(r)}${t.likes.includes(FAMILY_OF[d.game]!) ? ' ♥' : ''}${worth < (roomMin[d.room] ?? 0) ? ' 🔒' : ''}`)));
}

function mateCard(ctx: LeagueCtx, v: TeammateView, mine: boolean): HTMLElement {
  const t = teammateById(v.id)!;
  const table = v.tableId ? tableById(v.tableId) : null;
  const nextMin = v.nextAt ? Math.max(0, Math.round((v.nextAt - Date.now()) / 60_000)) : null;
  const select = mine && v.status === 'active' ? tableOptions(t, v.tableId, v.bankroll - v.loan) : null;
  select?.addEventListener('change', (e) => ctx.net.send({ t: 'team.assign', npcId: v.id, tableId: (e.target as HTMLSelectElement).value || null }));
  return h('div.mate-card', { class: `${v.team}${v.status === 'released' ? ' released' : ''}` },
    h('div.mate-head', null, portrait(v.id),
      h('div', null,
        h('b', null, t.name), h('div.meta', null, t.style),
        h('div.mate-money', null,
          h('span', { class: v.net > 0 ? 'win-text' : v.net < 0 ? 'loss-text' : '' }, `${signed(v.net)} this month`),
          h('span.meta', null, ` · bankroll ${fmt(v.bankroll)}${v.loan ? ` · owes ${fmt(v.loan)}` : ''} · ${fmt(v.sessions)} sessions`)))),
    mine ? statBars(t) : null,
    v.status === 'released' ? h('p.meta', null, 'Gave up their spot to a real player. Their results still count.')
      : mine ? h('div.mate-assign', null, select,
        h('div.meta', null, table ? `Playing ${table.name}: expected ${pct(v.fit ?? 1)} back per chip${nextMin != null ? ` · next session in ~${nextMin} min` : ''}` : `On the bench. Pick a table: they play a session there every ${SESSION_MINUTES} minutes.`))
        : h('div.meta', null, table ? `At ${table.name}` : 'On the bench'),
    v.last ? h('div.meta', null, `Last: ${v.last.sessions} session${v.last.sessions === 1 ? '' : 's'} at ${tableById(v.last.tableId)?.name ?? 'a table'}, `, h('b', { class: v.last.net > 0 ? 'win-text' : v.last.net < 0 ? 'loss-text' : '' }, signed(v.last.net))) : null);
}

export function leagueScreen(ctx: LeagueCtx): { title: string; meta: string; content: HTMLElement[] } {
  const b = store.teams;
  const you = store.you!;
  const club = store.club!;
  const team = you.team;
  if (!b?.month || !b.roster) return { title: 'The League', meta: 'Loading…', content: [ctx.tabs, h('p', null, 'Loading…')] };
  const m = b.month;
  const race = (t: Team) => {
    const w = Math.max(0, m.worth[t]);
    const share = Math.min(1, Math.log10(Math.max(1, w)) / Math.log10(m.goal));
    return h('div.race-row', { class: t },
      h('div.race-label', null, h('b', null, TEAM_NAME[t]), h('span.meta', null, ` · ${m.players[t]} player${m.players[t] === 1 ? '' : 's'} + ${b.roster!.filter((r) => r.team === t && r.status === 'active').length} teammates`)),
      h('div.race-bar', { role: 'img', 'aria-label': `${TEAM_NAME[t]} worth ${fmt(w)} of ${fmt(m.goal)}` }, h('i', { style: { width: `${Math.max(2, share * 100)}%` } })),
      h('div.race-nums', null, `Worth ${fmt(w)} · earned `, h('b', { class: m.earned[t] > 0 ? 'win-text' : m.earned[t] < 0 ? 'loss-text' : '' }, signed(m.earned[t]))));
  };
  const lead = m.earned.red === m.earned.blue ? null : m.earned.red > m.earned.blue ? 'red' : 'blue';
  const raceBox = h('div.box.league-race', null,
    h('h3', null, `${club.seasonLabel}: race to a million`),
    m.winner ? h('p.league-winner', { class: m.winner }, `🏆 ${TEAM_NAME[m.winner]} hit a million combined and wins the month!`)
      : h('p.meta', null, `The first team worth ${fmt(m.goal)} combined (players plus teammates) wins the month. If nobody gets there, the team that earned more wins. Right now: ${lead ? `${TEAM_NAME[lead]} by ${fmt(Math.abs(m.earned.red - m.earned.blue))}` : 'dead even'}.`),
    race('red'), race('blue'));

  const content: HTMLElement[] = [ctx.tabs, raceBox];
  if (!team) {
    content.push(h('p', null, 'Pick a side first to draft teammates.'));
    return { title: 'The League', meta: 'Red vs Blue · 8 a side', content };
  }
  const other: Team = team === 'red' ? 'blue' : 'red';
  const people = (b.members ?? []).filter((p) => p.team === team);
  const mine = b.roster.filter((r) => r.team === team);
  const active = mine.filter((r) => r.status === 'active');
  const open = Math.max(0, TEAM_SIZE - people.length - active.length);
  const slots = h('div.mate-grid', null,
    ...people.map((p) => h('div.mate-card.person', { class: team }, h('div.mate-head', null, h('div.mate-face.person-face', null, p.name.slice(0, 1).toUpperCase()),
      h('div', null, h('button.name-link', { type: 'button', onclick: () => ctx.openProfile(p.id) }, h('b', null, p.name)), h('div.meta', null, p.id === you.id ? 'You · real player' : 'Real player'))))),
    ...mine.map((v) => mateCard(ctx, v, true)),
    ...Array.from({ length: open }, () => h('button.mate-card.open-slot', { type: 'button', onclick: () => { ui.showPool = true; ctx.render(); } }, h('b', null, 'Open spot'), h('span.meta', null, 'Draft a teammate'))));
  content.push(h('div.box', null,
    h('h3', null, h('i.team-dot', { class: team }), `Your team · ${people.length + active.length} of ${TEAM_SIZE}`),
    h('p.meta', null, 'Anyone on the team can draft and move teammates. The roster is set for the month; a real player joining takes over the latest pick’s spot. Each teammate faces house odds shifted by their rating for the game: ♥ marks games they love, and they play sloppier anywhere else.'),
    slots));

  if (open > 0 || ui.showPool) {
    const taken = new Set(b.roster.map((r) => r.id));
    content.push(h('div.box', null,
      h('h3', null, `Draft pool · ${TEAM_NAME[team]} · ${open} open spot${open === 1 ? '' : 's'}`),
      h('div.mate-grid.pool', null, ...TEAMMATES.filter((t) => t.team === team).map((t) => h('div.mate-card.pool-card', { class: `${team}${taken.has(t.id) ? ' taken' : ''}` },
        h('div.mate-head', null, portrait(t.id), h('div', null, h('b', null, t.name), h('div.meta', null, t.style))),
        statBars(t),
        h('button.btn.small', { type: 'button', disabled: taken.has(t.id) || open <= 0, onclick: () => ctx.net.send({ t: 'team.draft', npcId: t.id }) }, taken.has(t.id) ? 'On the roster' : `Draft ${t.name.split(' ')[0]}`))))));
  }

  const theirs = b.roster.filter((r) => r.team === other);
  const theirPeople = (b.members ?? []).filter((p) => p.team === other);
  content.push(h('div.box', null,
    h('h3', null, h('i.team-dot', { class: other }), `${TEAM_NAME[other]} · ${theirPeople.length + theirs.filter((r) => r.status === 'active').length} of ${TEAM_SIZE}`),
    theirPeople.length || theirs.length ? h('div.mate-grid.compact', null,
      ...theirPeople.map((p) => h('div.mate-card.person', { class: other }, h('div.mate-head', null, h('div.mate-face.person-face', null, p.name.slice(0, 1).toUpperCase()), h('div', null, h('b', null, p.name), h('div.meta', null, 'Real player'))))),
      ...theirs.map((v) => mateCard(ctx, v, false))) : h('p.meta', null, 'Nobody drafted yet.')));
  return { title: 'The League', meta: `Red vs Blue · 8 a side · ${club.seasonLabel}`, content };
}
