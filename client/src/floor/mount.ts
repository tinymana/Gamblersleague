/** Mounts the Phaser floor, the HUD and the table panels. */
import { tableById } from '../../../shared/src/config.js';
import { startCutsceneTriggers } from '../cutsceneTriggers';
import { startSfxTriggers } from '../sfxTriggers';
import { startVoiceTriggers } from '../voiceTriggers';
import { startMateAsks } from '../mateAsk';
import { cutsceneHooks, playCutscene, type CutsceneId } from '../cutscenes';
import { audio, type Sfx, type Sting, type Track } from '../audio';
import type { View } from '../panels/panels';
import Phaser from 'phaser';
import { FloorScene } from './FloorScene';
import { setFloorState } from '../report';
import { Panels } from '../panels/panels';
import { h, store } from '../store';
import { chipSrc } from '../assets';
import { LEAGUE, rankFor } from '../../../shared/src/config.js';
import { fmt, fmtShort } from '../../../shared/src/chips.js';
import { timeLeft } from '../../../shared/src/season.js';
import type { Net } from '../net';

export function mountFloor(root: HTMLElement, net: Net) {
  const floorEl = h('div#floor', { 'aria-label': 'Casino floor. Use arrow keys or WASD to walk, tap a spot to walk there, tap a table or press E to open it.', role: 'application' });
  root.append(floorEl);
  const panels = new Panels(net);
  startCutsceneTriggers();
  startSfxTriggers();
  startVoiceTriggers();
  startMateAsks(net);
  // Music follows where you are: the floor, or the kind of table you have open.
  const trackFor = (view: View | null): Track => {
    if (!view || !('tableId' in view)) return 'floor';
    const def = tableById(view.tableId);
    if (!def) return 'floor';
    if (def.game === 'slots') return 'slots';
    if (def.poker) return 'poker';
    return def.room !== 'floor' ? 'high-limit' : 'floor';
  };
  panels.onView = (view) => { const t = trackFor(view); audio.setBase(t); audio.setAmbience(t === 'poker' ? 'poker' : 'floor'); };
  audio.setBase('floor');
  audio.setAmbience('floor');
  const CUT_MUSIC: Partial<Record<CutsceneId, Track>> = { champion: 'champion', 'red-vs-blue': 'red-vs-blue', 'club-opening': 'title', 'season-opener': 'title', 'pick-side-red': 'red-vs-blue', 'pick-side-blue': 'red-vs-blue' };
  const CUT_STING: Partial<Record<CutsceneId, Sting>> = { jackpot: 'jackpot', 'house-loan': 'aww', 'debt-hit': 'aww', 'rank-up': 'big-win', 'big-hand': 'big-win', 'monster-pot': 'big-win', billionaire: 'jackpot', 'room-unlock-gold': 'big-win', 'room-unlock-marble': 'big-win' };
  const CUT_SFX: Partial<Record<CutsceneId, Sfx[]>> = { 'hot-streak': ['crowd', 'win-chime'], 'rank-up': ['badge'], 'room-unlock-gold': ['rope', 'badge'], 'room-unlock-marble': ['rope', 'badge'], champion: ['badge', 'crowd'], billionaire: ['crowd', 'coin-pour'], jackpot: ['jackpot-alarm', 'crowd'], 'monster-pot': ['coin-pour'], 'big-hand': ['crowd'], 'house-loan': ['coins'], 'debt-hit': ['womp', 'groan'], 'club-opening': ['neon'], 'season-opener': ['neon'] };
  cutsceneHooks.start.push((id) => {
    if (CUT_MUSIC[id]) audio.setOverride(CUT_MUSIC[id]!);
    if (CUT_STING[id]) audio.sting(CUT_STING[id]!);
    (CUT_SFX[id] ?? []).forEach((s, i) => audio.sfx(s, { delayMs: 150 + i * 350, volume: s === 'crowd' ? 0.7 : 1 }));
  });
  cutsceneHooks.end.push(() => audio.setOverride(null));
  // Test/debug handle used by tools/e2e.mjs (no game authority lives in the client).
  const debug: Record<string, unknown> = { panels, store, net, playCutscene, audio };
  (window as unknown as { __gl: unknown }).__gl = debug;

  const hooks = {
    openTable: (id: string) => panels.openTable(id),
    sendMove: (x: number, y: number) => net.send({ t: 'move', x, y }),
    // Only a visible text box you're typing in blocks the floor (never a slider, a checkbox, or a field
    // left focused on a screen that's gone).
    inputBlocked: () => {
      if (panels.isOpen()) return true;
      const ae = document.activeElement;
      return ae instanceof HTMLInputElement && ae.isConnected && ae.offsetParent !== null && !['range', 'checkbox', 'radio', 'button'].includes(ae.type);
    },
    leaveSeat: () => net.send({ t: 'unsit' }),
  };

  void document.fonts.load('17px "Russo One"').finally(() => {
    debug.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: floorEl,
      backgroundColor: '#040507',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      render: { antialias: true },
      input: { keyboard: { target: window } },
      scene: [],
      callbacks: {
        postBoot: (game) => {
          game.scene.add('floor', FloorScene, true, { hooks });
          setFloorState(() => (game.scene.getScene('floor') as FloorScene | null)?.describe() ?? 'not ready');
        },
      },
    });
  });

  // ---- HUD ---------------------------------------------------------------------------------
  const clubName = h('div.name');
  const clubCode = h('div.code');
  const teamChip = h('button.team-chip', { type: 'button', onclick: () => (store.you?.team ? panels.openLeaderboard('teams') : panels.openTeamPick()) });
  const amount = h('div.amount', { 'aria-live': 'polite' });
  const detail = h('div.detail');
  const loanLine = h('div.loan-line', { role: 'status' });
  const bar = h('div');
  const rankLine = h('div.rank-line');
  const lbBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Leaderboard', title: 'Leaderboard', onclick: () => panels.openLeaderboard() }, '🏆');
  const soundBtn = h('button.icon-btn', { type: 'button', title: 'Sound', onclick: () => audio.set({ muted: !audio.settings.muted }) });
  const paintSound = () => { soundBtn.textContent = audio.settings.muted ? '🔇' : '🔊'; soundBtn.setAttribute('aria-label', audio.settings.muted ? 'Turn sound on' : 'Mute sound'); soundBtn.setAttribute('aria-pressed', String(audio.settings.muted)); };
  paintSound();
  audio.on(paintSound);
  const menuBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Club and player menu', title: 'Menu', onclick: () => panels.openMenu() }, '☰');
  root.append(
    h('header.hud-top', null,
      h('div.hud-club', null, h('div.mini-emblem', { 'aria-hidden': 'true' }, 'GL'), h('div', null, clubName, clubCode, teamChip)),
      h('section.hud-bank', { 'aria-label': 'Your bankroll' }, amount, h('div.progress', { 'aria-hidden': 'true' }, bar), rankLine, loanLine, detail),
      h('div.hud-actions', null, soundBtn, lbBtn, menuBtn),
    ),
  );
  const hint = h('div.hint', null, 'Walk with WASD / arrows · click a spot to walk · click a table or press E to open it');
  root.append(h('div.hud-bottom', null, hint));
  const banner = h('div.banner', { role: 'status' });
  banner.hidden = true;
  root.append(banner);

  const renderHud = () => {
    const you = store.you;
    const club = store.club;
    if (!you || !club) return;
    clubName.textContent = club.name;
    teamChip.className = `team-chip ${you.team ?? 'none'}`;
    teamChip.textContent = you.team ? `TEAM ${you.team.toUpperCase()}` : 'PICK A SIDE';
    if (!you.team && !panels.isOpen()) panels.openTeamPick();
    clubCode.textContent = `CLUB ${club.code} · S${club.season} ends in ${timeLeft(club.endsAt)}`;
    amount.innerHTML = '';
    const held = you.wallet + you.inPlay;
    const src = chipSrc(held >= 1_000_000 ? 1_000_000 : held >= 1000 ? 1000 : 100);
    if (src) amount.append(h('img', { src, alt: '' }));
    amount.append(`${fmt(held)}`, h('span.sr-only', null, ' chips'));
    detail.textContent = `Wallet ${fmt(you.wallet)}${you.inPlay ? ` · ${fmt(you.inPlay)} in play` : ''} · goal ${fmt(LEAGUE.goal)}`;
    loanLine.hidden = you.loan === 0;
    if (you.loan) {
      loanLine.replaceChildren(
        h('span', null, `Owes ${fmt(you.loan)} · net worth ${fmt(you.bankroll)}`),
        h('button.loan-repay', { type: 'button', onclick: () => panels.openMenu() }, 'Repay'),
      );
    }
    const { rank, next } = rankFor(you.bankroll);
    rankLine.innerHTML = '';
    rankLine.append(h('span', null, h('span.wide-only', null, 'Rank '), h('b', null, rank.name)), h('span', null, next ? h('span', null, h('span.wide-only', null, `Next: ${next.name} at `), h('span.narrow-only', null, 'next '), fmtShort(next.min)) : 'Top rank'));
    const lo = rank.min, hi = next?.min ?? LEAGUE.goal;
    bar.style.width = `${Math.min(100, Math.max(2, ((Math.max(0, you.bankroll) - lo) / Math.max(1, hi - lo)) * 100))}%`;
    // Banners: winner > spectator > offline.
    banner.hidden = true;
    banner.className = 'banner';
    if (club.winner) {
      banner.hidden = false;
      banner.classList.add('winner');
      banner.textContent = `💰 ${club.winner.name} hit ${fmt(club.goal)} first this season — most money at month end still wins`;
    } else if (you.status === 'spectator') {
      banner.hidden = false;
      banner.classList.add('spectator');
      banner.textContent = 'You busted with no loan left — this season’s run is over. You’re spectating.';
    }
    if (store.status !== 'open') {
      banner.hidden = false;
      banner.className = 'banner offline';
      banner.textContent = 'Connection lost — reconnecting…';
    }
  };
  for (const k of ['you', 'club', 'status'] as const) store.on(k, renderHud);
  renderHud();

  // Keep-alive ping so idle hosts don't drop the socket.
  setInterval(() => net.send({ t: 'ping' }), 20_000);
  setInterval(renderHud, 60_000); // season countdown

  // Reconnect mid-hand: the server re-sends the table view; open it.
  if (store.you?.seatedAt) panels.openTable(store.you.seatedAt);
}
