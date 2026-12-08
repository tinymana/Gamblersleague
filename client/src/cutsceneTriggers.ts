/**
 * When cutscenes play. One-time scenes are remembered per club and player on this device
 * (localStorage), so reloading never replays them. Players can turn cutscenes off in the menu.
 */
import { store } from './store';
import { playCutscene } from './cutscenes';
import { fmt } from '../../shared/src/chips.js';
import { LEAGUE, rankFor } from '../../shared/src/config.js';
import { botById } from '../../shared/src/pokerBot.js';
import type { HoldemView, SlotView } from '../../shared/src/protocol.js';

export const CUTSCENES_OFF_KEY = 'gl:cutscenes:off';
export const cutscenesOff = () => { try { return localStorage.getItem(CUTSCENES_OFF_KEY) === '1'; } catch { return false; } };
/** Set by the join screen right before creating a club, so the club opening plays once. */
export const JUST_CREATED_KEY = 'gl:justCreated';

const key = (s: string) => `gl:cut:${store.club?.code}:${store.you?.id}:${s}`;
const get = (s: string) => { try { return localStorage.getItem(key(s)); } catch { return null; } };
const set = (s: string, v = '1') => { try { localStorage.setItem(key(s), v); } catch { /* private mode */ } };
const once = (s: string) => { if (get(s)) return false; set(s); return true; };

const RANK_SLUG: Record<string, string> = { Regular: 'regular', 'High Roller': 'high-roller', Whale: 'whale', Shark: 'shark', Legend: 'legend', Millionaire: 'billionaire', Billionaire: 'billionaire' };
const BIG_HANDS = /^(Royal flush|Five |Straight flush)/;

function play(...args: Parameters<typeof playCutscene>) {
  if (cutscenesOff()) return;
  void playCutscene(...args);
}

export function startCutsceneTriggers(): () => void {
  let started = false;
  let lastLoanCut = 0;

  const team = () => store.you?.team ?? 'red';

  const onArrive = () => {
    const club = store.club, you = store.you;
    if (!club || !you || started) return;
    started = true;
    let justCreated = false;
    try { justCreated = sessionStorage.getItem(JUST_CREATED_KEY) === club.name; sessionStorage.removeItem(JUST_CREATED_KEY); } catch { /* ignore */ }
    if (justCreated && once('opening')) play('club-opening', { caption: `Welcome to ${club.name}. The race to a million starts now.` });
    if (you.team && once('side')) play(you.team === 'blue' ? 'pick-side-blue' : 'pick-side-red', { team: you.team, caption: `You’re Team ${you.team === 'blue' ? 'Blue' : 'Red'}. Every chip you win counts for your side.` });
    if (!get('season')) set('season', String(club.season));
    if (!get(`rank:${club.season}`)) set(`rank:${club.season}`, String(rankFor(you.bankroll).rank.id));
    if (get('loan') === null) set('loan', String(you.loan));
    onClub();
  };

  const onClub = () => {
    const club = store.club, you = store.you;
    if (!club || !you || !started) return;
    const last = Number(get('season') ?? club.season);
    if (club.season > last) {
      set('season', String(club.season));
      const champ = club.champions[0];
      if (champ) play('champion', { team: champ.team ?? 'red', caption: `${champ.name} wins ${champ.label} with ${fmt(champ.net)} chips!` });
      const board = store.teams?.club;
      play('red-vs-blue', { caption: board ? `All-time Red vs Blue · Team Red ${fmt(board.red)} · Team Blue ${fmt(board.blue)}` : 'Another month in the books for Red vs Blue.' });
      if (Number(get('loan') ?? 0) > 0) play('debt-hit', { team: team(), caption: `Your unpaid loan came off Team ${team() === 'blue' ? 'Blue' : 'Red'}’s legacy.` });
      play('season-opener', { text: { seasonMonth: club.seasonLabel.split(' ')[0] }, caption: `${club.seasonLabel} starts now — everyone is back to ${fmt(LEAGUE.startingBankroll)} chips.` });
      set(`rank:${club.season}`, String(rankFor(you.bankroll).rank.id));
    }
    if (club.winner?.id === you.id && once(`billion:${club.season}`)) play('billionaire', { caption: `You’re the first to a million this season!` });
  };

  const onYou = () => {
    const you = store.you, club = store.club;
    if (!you || !club || !started) return;
    const r = rankFor(you.bankroll).rank;
    const prev = Number(get(`rank:${club.season}`) ?? r.id);
    if (r.id > prev) {
      set(`rank:${club.season}`, String(r.id));
      if (RANK_SLUG[r.name]) play('rank-up', { rank: RANK_SLUG[r.name], text: { rankName: r.name }, caption: `Rank up: you’re a ${r.name} now.` });
      if (prev < 2 && r.id >= 2 && once(`room-hl:${club.season}`)) play('room-unlock-gold', { caption: 'High Limit is open to you: the Champagne Gold felt and the 10K rail.' });
      if (prev < 3 && r.id >= 3 && once(`room-pit:${club.season}`)) play('room-unlock-marble', { caption: 'Welcome to the Rank 100 Pit: marble felt, high stakes.' });
    }
    const lastLoan = Number(get('loan') ?? 0);
    if (you.loan > lastLoan && Date.now() - lastLoanCut > 60_000) {
      lastLoanCut = Date.now();
      play('house-loan', { caption: `The house fronts you ${fmt(you.loan - lastLoan)}. You owe ${fmt(you.loan)} — pay it back before the month ends.` });
    }
    set('loan', String(you.loan));
  };

  const onGame = () => {
    const you = store.you;
    if (!you || !started) return;
    for (const st of store.games.values()) {
      if (st.kind === 'slots') {
        const last = (st as SlotView).last;
        if (last && last.jackpotWon > 0 && once(`jackpot:${st.tableId}:${last.spin}`)) play('jackpot', { caption: `JACKPOT! You win ${fmt(last.jackpotWon)} chips.` });
      } else if (st.kind === 'holdem') {
        const h = st as HoldemView;
        if (!h.you) continue;
        const me = h.seats[h.you.seat];
        if (me?.won && h.phase === 'showdown') {
          if (me.handName && BIG_HANDS.test(me.handName) && once(`big:${h.tableId}:${h.hand}`)) play('big-hand', { caption: `${me.handName}!` });
          else if (me.won >= 1_000 && once(`pot:${h.tableId}:${h.hand}`)) play('monster-pot', { caption: `Monster pot: +${fmt(me.won)}` });
        }
        // Bot regulars introduce themselves the first time they sit with you (never during your turn).
        if (h.toAct !== h.you.seat) {
          for (const s of h.seats) {
            const bot = s.bot && s.playerId ? botById(s.playerId) : null;
            if (bot?.card && once(`bot:${bot.id}`)) {
              play('bot-intros', { bot: bot.card, text: { botName: bot.name }, caption: `${bot.name} · Team ${bot.team === 'red' ? 'Red' : 'Blue'} · ${bot.blurb}` });
              break;
            }
          }
        }
      }
    }
  };

  const finalHour = setInterval(() => {
    const club = store.club;
    if (!club || !started) return;
    const left = club.endsAt - Date.now();
    if (left > 0 && left < 3_600_000 && once(`final:${club.season}`)) {
      play('final-hour', {
        text: { remainingTime: () => { const s = Math.max(0, Math.floor((club.endsAt - Date.now()) / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':'); } },
        caption: 'Final hour of the season. Whoever holds the most chips at midnight wins.',
      });
    }
  }, 20_000);

  // Hot streak: five table rounds won in a row (and every five after that).
  const onStreak = (arg?: unknown) => {
    const s = arg as { playerId: string; team: 'red' | 'blue' | null; streak: number } | undefined;
    if (!s || s.playerId !== store.you?.id) return;
    play('hot-streak', { team: s.team ?? team(), caption: `You’re on fire: ${s.streak} wins in a row!` });
  };
  // Dominique introduces herself the first time each season you look at her table.
  const onRival = (e: Event) => {
    const club = store.club;
    if ((e as CustomEvent).detail !== 'bj-2' || !club || !once(`rival:${club.season}`)) return;
    play('rival-intro', { caption: 'Dominique “The Ledger” Kessler holds court at High Limit Blackjack. Her table cuts your Luck by 40%. Beat her: win 10 hands there this season.' });
  };
  document.addEventListener('gl-open-table', onRival);
  const offs = [store.on('club', () => (started ? onClub() : onArrive())), store.on('you', () => (started ? onYou() : onArrive())), store.on('game', onGame), store.on('streak', onStreak),
    () => document.removeEventListener('gl-open-table', onRival)];
  onArrive();
  return () => { clearInterval(finalHour); offs.forEach((f) => f()); };
}
