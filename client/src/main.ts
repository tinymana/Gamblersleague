/** App shell: title → join/resume → casino floor. */
import { audio } from './audio';
import { JUST_CREATED_KEY } from './cutsceneTriggers';
import { avatarPicker } from './avatarPicker';
import '@fontsource/russo-one/400.css';
import '@fontsource/saira/400.css';
import '@fontsource/saira/600.css';
import '@fontsource/saira/700.css';
import '@fontsource/saira/800.css';
import './styles.css';
import { loadManifest } from './assets';
import { loadTabletops } from './tabletops';
import { Net, loadToken, saveToken, serverUrl } from './net';
import { h, store, toast } from './store';
import { captureErrors } from './report';

captureErrors();
import { LEAGUE } from '../../shared/src/config.js';
import { fmt } from '../../shared/src/chips.js';

const app = document.getElementById('app')!;
let net: Net;
let floorStarted = false;

function clear() {
  app.innerHTML = '';
}

// ---- title -------------------------------------------------------------------------------

function showTitle() {
  clear();
  const art = './assets/title.png';
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    window.removeEventListener('keydown', onKey);
    audio.unlock();
    audio.setBase('title');
    audio.sfx('neon', { volume: 0.8 });
    startSession();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      start();
    }
  };
  window.addEventListener('keydown', onKey);
  const btn = h('button.press-start', { type: 'button', 'aria-label': 'Press Start', onclick: start }, 'Press Start');
  app.append(
    h('main.title-screen', { 'aria-label': 'The Gambler’s League title screen' },
      h('div.title-bg', { style: { backgroundImage: `url(${art})` } }),
      h('div.title-art', { role: 'img', 'aria-label': 'The Gambler’s League — neon championship casino arena', style: { backgroundImage: `url(${art})` } }, btn),
      h('div.title-hint', null, 'Monthly seasons · Race to a Billion'),
      h('div.title-foot', null, 'Fictional chips only · no cash value · no purchases · no cash-outs'),
    ),
  );
  btn.focus({ preventScroll: true });
}

// ---- session -----------------------------------------------------------------------------

function startSession() {
  const url = serverUrl();
  net = new Net(url);
  net.on((msg) => {
    store.apply(msg);
    if (msg.t === 'welcome') {
      saveToken(url, msg.token);
      // New player: once, a minute in, remind them to keep their key (browsers can clear site data).
      if (fresh) {
        let told = false;
        try { told = localStorage.getItem('gl.keyNudge') === '1'; localStorage.setItem('gl.keyNudge', '1'); } catch {}
        if (!told) setTimeout(() => toast('Tip: save your player key (Menu → You → Copy sign-in link) so you can sign back in on any phone or computer.', 'info'), 60_000);
      }
      net.hello = { t: 'resume', token: msg.token };
      if (!floorStarted) void enterFloor();
    } else if (msg.t === 'toast') {
      toast(msg.text, msg.tone);
      document.dispatchEvent(new CustomEvent('gl-toast', { detail: { text: msg.text, tone: msg.tone } }));
      if (msg.tone === 'win' && /jackpot/i.test(msg.text)) audio.sfx('crowd', { volume: 0.45 }); // someone hit the League Jackpot
    } else if (msg.t === 'error') {
      if (msg.code === 'bad-token') {
        saveToken(url, null);
        net.hello = null;
        if (!floorStarted) showJoin();
        else location.reload();
      } else if (msg.code === 'replaced') {
        toast(msg.text, 'warn');
      } else {
        document.dispatchEvent(new CustomEvent('gl-error', { detail: msg.text }));
        audio.sfx('buzz');
        if (floorStarted) toast(msg.text, 'warn');
      }
    }
  });
  net.onStatus((s) => {
    store.status = s;
    store.emit('status');
  });
  // A sign-in link from the menu (#key=…): sign in as that player on this device. The key lives in
  // the fragment, which never reaches a server, and is cleared from the address bar straight away.
  const linked = new URLSearchParams(location.hash.slice(1)).get('key');
  if (linked) {
    saveToken(url, linked);
    history.replaceState(null, '', location.pathname + location.search);
  }
  const token = loadToken(url);
  const fresh = !token;
  if (token) {
    net.hello = { t: 'resume', token };
    showConnecting();
    net.connect();
  } else {
    showJoin();
    net.connect();
  }
}

function showConnecting() {
  clear();
  app.append(h('div.join-screen', null, h('div.join-card', { 'aria-busy': 'true' }, h('div.emblem', null, h('span', null, 'GL')), h('h1.silver', null, 'Taking your seat…'), h('p.sub', null, 'Reconnecting to your club.'))));
  setTimeout(() => {
    if (!floorStarted && net.status !== 'open') showJoin('Can’t reach the league server right now. It may be waking up — this can take up to a minute.');
  }, 12000);
}

function showJoin(initialError = '') {
  clear();
  let mode: 'join' | 'create' = new URLSearchParams(location.search).get('club') ? 'join' : 'join';
  const errorEl = h('div.join-error', { role: 'alert' }, initialError);
  const name = h('input', { id: 'name', autocomplete: 'nickname', maxlength: 18, placeholder: 'What friends call you', required: true }) as HTMLInputElement;
  const code = h('input.code', { id: 'code', autocomplete: 'off', maxlength: 8, placeholder: 'ABC123', inputmode: 'text', autocapitalize: 'characters' }) as HTMLInputElement;
  code.value = new URLSearchParams(location.search).get('club') ?? '';
  const clubName = h('input', { id: 'clubname', maxlength: 32, placeholder: 'Friday Night High Rollers' }) as HTMLInputElement;
  const key = h('input', { id: 'key', autocomplete: 'off', placeholder: 'Paste your player key' }) as HTMLInputElement;
  const codeField = h('div.field', null, h('label', { for: 'code' }, 'Club code'), code);
  const clubField = h('div.field', null, h('label', { for: 'clubname' }, 'Club name'), clubName);
  const submit = h('button.btn.primary', { type: 'submit' }, 'Join club');
  const tabJoin = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Join a club');
  const tabCreate = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'Start a club');
  const status = h('span', null, h('i.dot'), 'Connecting…');
  let team: 'red' | 'blue' | null = null;
  const picker = avatarPicker({ selected: null, team: () => team, onPick: () => (errorEl.textContent = '') });
  const teamBtns = (['red', 'blue'] as const).map((t) => h('button.team-btn', { type: 'button', class: t, 'aria-pressed': 'false', onclick: () => { team = t; teamBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.classList.contains(team!)))); picker.refresh(); } }, t === 'red' ? 'Team Red' : 'Team Blue'));
  const teamField = h('div.field', null, h('label', null, 'Pick your side'), h('div.team-pick', { role: 'group', 'aria-label': 'Pick your side' }, ...teamBtns), h('span.meta-small', null, 'Every chip you win counts for your side on the all-time Red vs Blue board, and you wear its colour. You can’t switch later.'));
  const avatarField = h('div.field', null, h('label', null, 'Pick your player'), picker.el, h('span.meta-small', null, 'This is who walks the casino floor as you. You can change it later from the menu.'));
  const render = () => {
    tabJoin.setAttribute('aria-selected', String(mode === 'join'));
    tabCreate.setAttribute('aria-selected', String(mode === 'create'));
    codeField.hidden = mode !== 'join';
    clubField.hidden = mode !== 'create';
    submit.textContent = mode === 'join' ? 'Join club' : 'Start club';
  };
  tabJoin.onclick = () => ((mode = 'join'), render());
  tabCreate.onclick = () => ((mode = 'create'), render());
  const setStatus = () => {
    status.innerHTML = '';
    status.append(h('i.dot', { class: store.status }), store.status === 'open' ? 'League server online' : store.status === 'connecting' ? 'Connecting…' : 'Server offline — retrying');
  };
  store.on('status', setStatus);
  const onError = (e: Event) => {
    errorEl.textContent = (e as CustomEvent).detail;
    submit.disabled = false;
  };
  document.addEventListener('gl-error', onError);

  const form = h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault();
      errorEl.textContent = '';
      if (key.value.trim()) {
        net.hello = { t: 'resume', token: key.value.trim() };
      } else if (!team) {
        return void (errorEl.textContent = 'Pick Team Red or Team Blue.');
      } else if (!picker.value) {
        return void (errorEl.textContent = 'Pick your player.');
      } else if (mode === 'join') {
        if (!code.value.trim()) return void (errorEl.textContent = 'Enter the club code your friend shared.');
        net.hello = { t: 'join', code: code.value.trim(), name: name.value, team, avatar: picker.value };
      } else {
        try { sessionStorage.setItem(JUST_CREATED_KEY, clubName.value.trim()); } catch { /* private mode */ }
        net.hello = { t: 'create', club: clubName.value, name: name.value, team, avatar: picker.value };
      }
      if (!key.value.trim() && name.value.trim().length < 2) return void (errorEl.textContent = 'Pick a name with at least 2 characters.');
      submit.disabled = true;
      if (net.status === 'open') net.send(net.hello);
      else net.connect();
      setTimeout(() => (submit.disabled = false), 4000);
    },
  },
    h('div.tabs', { role: 'tablist', 'aria-label': 'Join or start a club' }, tabJoin, tabCreate),
    h('div.field', null, h('label', { for: 'name' }, 'Your name'), name),
    codeField, clubField, teamField, avatarField,
    errorEl,
    submit,
    h('details', null, h('summary', null, 'Playing on a new device? Use your player key'),
      h('div.field', { style: { marginTop: '10px' } }, h('label', { for: 'key' }, 'Player key'), key)),
  );
  app.append(
    h('div.join-screen', null,
      h('div.join-card', null,
        h('div.emblem', null, h('span', null, 'GL')),
        h('h1.silver', null, 'The Gambler’s League'),
        h('p.sub', null, `Monthly seasons. Everyone starts with ${fmt(LEAGUE.startingBankroll)} chips; the most money at month’s end wins. Can you reach ${fmt(LEAGUE.goal)}?`),
        form,
        h('div.join-meta', null, status, h('span', null, `Up to ${LEAGUE.maxPlayersPerClub} friends per club`)),
      ),
    ),
  );
  render();
  setStatus();
  name.focus();
}

async function enterFloor() {
  floorStarted = true;
  clear();
  const { mountFloor } = await import('./floor/mount');
  mountFloor(app, net);
}

// ---- boot --------------------------------------------------------------------------------

await Promise.all([loadManifest(), loadTabletops()]);
showTitle();
