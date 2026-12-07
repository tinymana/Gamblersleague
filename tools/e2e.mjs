/**
 * End-to-end check: two independent desktop browser sessions + an iPhone-sized session against a
 * fresh server. Usage: npm run build && node tools/e2e.mjs [outDir]
 * Needs Chrome/Chromium (CHROME_PATH, default /usr/bin/google-chrome).
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

const out = process.argv[2] ?? '/tmp/gl-e2e';
mkdirSync(out, { recursive: true });
rmSync('/tmp/gl-e2e-db', { recursive: true, force: true });
const PORT = 8790 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], { env: { ...process.env, PORT: String(PORT), GL_DB: '/tmp/gl-e2e-db/league.db' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
await new Promise((r) => setTimeout(r, 2500));
const URL = `http://localhost:${PORT}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${who} console: ${m.text()}`));
};
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) process.exitCode = 1; };

async function join(page, name, { create, code, team = 'red', avatar = 0 }) {
  await page.goto(URL);
  await page.waitForSelector('.press-start');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.join-card form');
  await page.fill('#name', name);
  if (create) {
    await page.click('text=Start a club');
    await page.fill('#clubname', create);
  } else {
    await page.fill('#code', code);
  }
  await page.click(`.team-btn.${team}`);
  await page.click(`.avatar-choice >> nth=${avatar}`);
  await page.click('form button[type=submit]');
  await page.waitForSelector('#floor canvas', { timeout: 15000 });
  await wait(1200);
}
const you = (page) => page.evaluate(() => window.__gl.store.you);

// ---- session A: create club -----------------------------------------------------------------
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctxA.addInitScript(() => localStorage.setItem('gl:cutscenes:off', '1'));
const A = await ctxA.newPage(); watch(A, 'A');
await A.goto(URL); await A.waitForSelector('.press-start'); await wait(600); await shot(A, '01-title');
await join(A, 'Alice', { create: 'Friday Night High Rollers' });
const code = await A.evaluate(() => window.__gl.store.club.code);
check(/^[A-Z0-9]{6}$/.test(code), `club created with code ${code}`);
check((await you(A)).bankroll === 1000, 'Alice starts with 1,000 chips');
const hudSeason = await A.locator('.hud-club .code').innerText();
check(/S1 ends in \d+[dhm]/.test(hudSeason), `HUD shows the monthly season countdown (${hudSeason})`);

// ---- session B: join --------------------------------------------------------------------------
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctxB.addInitScript(() => localStorage.setItem('gl:cutscenes:off', '1'));
const B = await ctxB.newPage(); watch(B, 'B');
await join(B, 'Bob', { code, team: 'blue', avatar: 4 });
await wait(800);
const seenByA = await A.evaluate(() => window.__gl.store.players.filter((p) => p.online).map((p) => p.name));
check(seenByA.includes('Bob'), `Alice sees Bob on the floor (${seenByA})`);
// Bob walks: press D for a moment and check Alice receives the new position
const before = await A.evaluate(() => window.__gl.store.players.find((p) => p.name === 'Bob'));
await B.keyboard.down('KeyW'); await wait(3000); await B.keyboard.up('KeyW'); await wait(500);
const after = await A.evaluate(() => window.__gl.store.players.find((p) => p.name === 'Bob'));
check(Math.hypot(after.x - before.x, after.y - before.y) > 0.3, `Bob's walk shows up for Alice (${before.x},${before.y} → ${after.x.toFixed(2)},${after.y.toFixed(2)})`);
await shot(A, '02-floor-alice');

// ---- blackjack: Alice plays a full round, Bob spectates ----------------------------------------
await A.evaluate(() => window.__gl.panels.openTable('bj-1'));
await A.waitForSelector('.sheet .inspect-art'); await wait(400); await shot(A, '03-inspect-blackjack');
await A.click('.sheet button:has-text("Sit down")');
await A.waitForSelector('.bj-stage'); await wait(300);
check((await you(A)).seatedAt === 'bj-1', 'Alice is seated at House Blackjack');
await B.evaluate(() => window.__gl.panels.openTable('bj-1'));
await B.click('.sheet button:has-text("Watch")');
await A.click('.chip-btn[aria-label="50 chip"]');
await A.click('button:has-text("Place bet")'); await wait(300);
check((await you(A)).inPlay === 50 && (await you(A)).wallet === 950, 'bet of 50 moves from wallet to in-play');
await A.click('button:has-text("Deal")'); await wait(900);
await shot(A, '04-blackjack-dealt');
const hidden = await B.evaluate(() => window.__gl.store.bj.get('bj-1').dealer.cards.some((c) => c.hidden));
const phase0 = await A.evaluate(() => window.__gl.store.bj.get('bj-1').phase);
check(phase0 !== 'player' || hidden, `dealer hole card is hidden from spectators during play (phase ${phase0})`);
for (let i = 0; i < 8; i++) {
  const st = await A.evaluate(() => window.__gl.store.bj.get('bj-1'));
  if (st.phase !== 'player') break;
  await A.click('button:has-text("Stand")'); await wait(400);
}
await A.waitForFunction(() => window.__gl.store.bj.get('bj-1').phase === 'done', null, { timeout: 15000 });
await wait(500);
await shot(A, '05-blackjack-settled'); await shot(B, '05b-blackjack-spectator');
const resA = await you(A);
check(resA.inPlay === 0 && [950, 1000, 1050, 1075].includes(resA.wallet), `round settled once: wallet ${resA.wallet}, nothing in play`);
const msg = await A.evaluate(() => window.__gl.store.bj.get('bj-1').message);
console.log('   result:', msg);

// ---- roulette: shared spin ------------------------------------------------------------------
await A.click('button:has-text("Leave seat")').catch(() => {});
await wait(4500);
await A.keyboard.press('Escape');
await A.evaluate(() => window.__gl.panels.openTable('rl-1'));
await A.click('.sheet button:has-text("Join table")');
await B.keyboard.press('Escape');
await B.evaluate(() => window.__gl.panels.openTable('rl-1'));
await B.click('.sheet button:has-text("Join table")');
await A.waitForSelector('.rl-stage'); await B.waitForSelector('.rl-stage');
// Bets are only taken while the wheel isn't spinning, and seven taps can take a long time in the
// software-rendered test browser. Place them in a fresh window; if the wheel spun partway through
// (the spin number moved on), try again in the next window.
for (let attempt = 0; attempt < 3; attempt++) {
  await A.waitForFunction(() => { const r = window.__gl.store.rl.get('rl-1'); return r?.phase === 'betting' && (window.__gl.store.msLeft('rl-1', r.msLeft) ?? 0) > 16_000; }, null, { timeout: 90_000, polling: 100 });
  const spin0 = await A.evaluate(() => window.__gl.store.rl.get('rl-1').spin);
  // Both players bet at once (each click takes a couple of seconds in this software-rendered browser).
  await Promise.all([
    (async () => {
      await A.click('.rl-stage .hot[aria-label^="Red"]');
      await A.click('.rl-stage .hot[aria-label="17 black"]');
    })(),
    (async () => {
      await B.click('.chip-btn[aria-label="10 chip"]');
      await B.click('.rl-stage .hot[aria-label^="1st 12"]');
      await B.click('.bet-kinds button:has-text("Split")');
      await B.click('.rl-stage .hot[aria-label="8 black"]');
      await B.click('.rl-stage .hot[aria-label="11 black"]');
    })(),
  ]);
  await wait(400);
  await A.waitForFunction(() => window.__gl.store.rl.get('rl-1').myBets.length === 2, null, { timeout: 8000 }).catch(() => {});
  const spun = await A.evaluate((s0) => window.__gl.store.rl.get('rl-1').spin !== s0, spin0);
  if (!spun) break;
  console.log('   (the wheel spun mid-placement on this slow machine; placing again in the next window)');
  await B.click('.bet-kinds button:has-text("Straight")').catch(() => {});
}
const betsA = await A.evaluate(() => window.__gl.store.rl.get('rl-1').myBets.map((b) => b.label));
const betsB = await B.evaluate(() => window.__gl.store.rl.get('rl-1').myBets.map((b) => b.label));
check(betsA.length === 2 && betsB.length === 2, `bets placed — Alice: ${betsA.join(', ')} · Bob: ${betsB.join(', ')}`);
await shot(A, '06-roulette-bets');
await A.waitForFunction(() => window.__gl.store.rl.get('rl-1').phase === 'spinning', null, { timeout: 30000 });
await wait(2500); await shot(B, '07-roulette-spinning');
check(await B.evaluate(() => !!document.querySelector('.spin-pop canvas')), 'the roulette wheel pops up over the table while it spins');
await A.waitForFunction(() => window.__gl.store.rl.get('rl-1').phase === 'result', null, { timeout: 15000 });
await B.waitForFunction(() => window.__gl.store.rl.get('rl-1').phase === 'result', null, { timeout: 15000 });
await wait(400);
const rA = await A.evaluate(() => window.__gl.store.rl.get('rl-1').result);
const rB = await B.evaluate(() => window.__gl.store.rl.get('rl-1').result);
check(rA === rB, `both players saw the same spin: ${rA}`);
await shot(A, '08-roulette-result-alice'); await shot(B, '08b-roulette-result-bob');
const yA = await you(A), yB = await you(B);
check(yA.inPlay === 0 && yB.inPlay === 0, `roulette settled: Alice ${yA.bankroll}, Bob ${yB.bankroll}`);

// ---- leaderboard -----------------------------------------------------------------------------
await A.keyboard.press('Escape');
await A.click('button[aria-label="Leaderboard"]'); await wait(300); await shot(A, '09-leaderboard');
const lb = await A.evaluate(() => window.__gl.store.leaderboard.map((r) => `${r.name}:${r.bankroll}`));
check(lb.length === 2, `leaderboard: ${lb.join(' ')}`);
await A.keyboard.press('Escape');

// ---- High Limit table (Champagne Gold) is visible but gated below 10,000 --------------------
await A.evaluate(() => window.__gl.panels.openTable('bj-2'));
await A.waitForSelector('.sheet .inspect-art'); await wait(500);
check(await A.locator('.sheet button:has-text("Sit down")').isDisabled(), 'High Limit seat is locked below a 10,000 bankroll');
await A.click('.sheet button:has-text("Watch")'); await A.waitForSelector('.bj-stage'); await wait(600);
check((await A.evaluate(() => getComputedStyle(document.querySelector('.bj-stage')).backgroundImage)).includes('/gold/'), 'High Limit Blackjack renders on Champagne Gold');
await shot(A, '09b-high-limit-gold');
await A.keyboard.press('Escape');
await A.click('button[aria-label="Club and player menu"]'); await wait(300);
const finishes = await A.evaluate(() => [...document.querySelectorAll('[aria-label="Table finish"] button')].map((b) => [b.textContent, b.disabled]));
check(finishes.filter(([t, d]) => d && t.includes('🔒')).length === 3 && finishes.filter(([, d]) => !d).length === 4, `High Roller finishes locked at 1,000 bankroll (${finishes.map(([t, d]) => (d ? '×' : '✓') + t.replace('🔒 ', '')).join(' | ')})`);
await shot(A, '09c-menu-finishes');
check(await A.locator('.sheet h3:has-text("House loan")').count() === 1, 'menu explains the house loan');
await A.keyboard.press('Escape');

// ---- reconnect: Bob reloads and resumes as himself --------------------------------------------
const bobId = (await you(B)).id;
await B.reload();
await B.waitForSelector('.press-start'); await B.keyboard.press('Enter');
await B.waitForSelector('#floor canvas', { timeout: 15000 }); await wait(800);
check((await you(B)).id === bobId && (await you(B)).bankroll === yB.bankroll, 'Bob reloads and resumes with the same identity and bankroll');

// ---- house card pit: Three Card Poker, Caribbean Stud, Punto Banco, Pai Gow ------------------
const gameState = (page, id) => page.evaluate((t) => window.__gl.store.games.get(t), id);
async function studRound(page, id, label, sideBet) {
  await page.evaluate((t) => { window.__gl.panels.close(); window.__gl.panels.openTable(t); }, id);
  await page.waitForSelector('.sheet .actions-top button:has-text("Sit down")');
  await page.click('.sheet .actions-top button:has-text("Sit down")');
  await page.waitForSelector('.house-stage'); await wait(300);
  await page.click('.chip-btn[aria-label="10 chip"]');
  if (sideBet) { await page.click('.bet-kinds button:has-text("Pair Plus")'); await page.click('.chip-btn[aria-label="5 chip"]'); }
  await page.click('button:has-text("Place bet")'); await wait(250);
  await page.click('button:has-text("Deal")'); await wait(700);
  const st = await gameState(page, id);
  const me = st.seats.find((s) => s.playerId);
  check(st.phase === 'decide' && me.cards.every((c) => c.r) && st.dealer.cards.filter((c) => c.hidden).length === (id === 'cs-1' ? 4 : 3), `${label}: dealt, my cards visible, dealer hole cards hidden`);
  await shot(page, `20-${id}-decide`);
  await page.click(`.decision button:has-text("${id === 'cs-1' ? 'Raise' : 'Play'}")`);
  await page.waitForFunction((t) => window.__gl.store.games.get(t)?.phase === 'done', id, { timeout: 10000 });
  await wait(400);
  const done = await gameState(page, id);
  const res = done.seats.find((s) => s.playerId);
  check(res.outcome && done.dealer.cards.every((c) => c.r), `${label}: settled ${res.outcome} (${res.net >= 0 ? '+' : ''}${res.net}) vs dealer ${done.dealer.handName}`);
  await shot(page, `21-${id}-result`);
  check((await you(page)).inPlay === 0, `${label}: nothing left in play after settlement`);
  await page.click('button:has-text("Leave seat")').catch(() => {});
  await page.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 12000 });
}
await studRound(A, 'tcp-1', 'Three Card Poker', true);
await studRound(A, 'cs-1', 'Caribbean Stud', false);

await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('bac-1'); });
await A.click('.sheet .actions-top button:has-text("Join table")');
await A.waitForSelector('.house-stage .bac-hot');
await A.click('.chip-btn[aria-label="10 chip"]');
await A.click('.bac-hot[aria-label*="Banker"]'); await A.click('.bac-hot[aria-label*="Player"]'); await wait(300);
const bacBets = (await gameState(A, 'bac-1')).myBets.map((b) => `${b.spot} ${b.amount}`);
check(bacBets.length === 2, `Punto Banco bets placed on the felt: ${bacBets.join(', ')}`);
await A.waitForFunction(() => window.__gl.store.games.get('bac-1')?.phase === 'result', null, { timeout: 40000 });
await wait(300);
const coup = await gameState(A, 'bac-1');
check(!!coup.winner && coup.myBets.every((b) => b.payout != null), `Punto Banco coup: ${coup.winner} ${coup.playerTotal}–${coup.bankerTotal}, payouts ${coup.myBets.map((b) => b.payout).join('/')}`);
await shot(A, '22-baccarat-result');

await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('pg-1'); });
await A.click('.sheet .actions-top button:has-text("Sit down")');
await A.waitForSelector('.house-stage');
await A.click('.chip-btn[aria-label="10 chip"]'); await A.click('.chip-btn[aria-label="10 chip"]');
await A.click('.controls button:has-text("Deal")'); await A.waitForSelector('.pg-card'); await wait(300);
const pg = await gameState(A, 'pg-1');
check(pg.mine.cards.length === 7 && pg.mine.dealer.every((c) => c.hidden), 'Pai Gow: seven cards dealt, dealer hidden');
await shot(A, '23-paigow-set');
await A.click('button:has-text("Set hand")');
await A.waitForFunction(() => window.__gl.store.games.get('pg-1')?.mine?.phase === 'done', null, { timeout: 8000 });
await wait(300);
const pgDone = (await gameState(A, 'pg-1')).mine;
check(!!pgDone.outcome && pgDone.dealerHighName, `Pai Gow: ${pgDone.outcome} — me ${pgDone.highName} / ${pgDone.lowName} vs dealer ${pgDone.dealerHighName} / ${pgDone.dealerLowName}`);
await shot(A, '24-paigow-result');
await A.click('button:has-text("Leave seat")');
await A.evaluate(() => window.__gl.panels.close());
const audit = await you(A);
check(audit.inPlay === 0 && audit.wallet + audit.inPlay - audit.loan === audit.bankroll, `Alice's books balance after the card pit: wallet ${audit.wallet}, net worth ${audit.bankroll}`);

// ---- dice pit, keno and the wheel: craps, sic bo, keno, Big Six -----------------------------
async function railRound(page, id, label, place, done) {
  await page.evaluate((t) => { window.__gl.panels.close(); window.__gl.panels.openTable(t); }, id);
  await page.click('.sheet .actions-top button:has-text("Join table")');
  await page.waitForSelector('.rail-stage');
  // Bets go down in a betting window with time to spare (the software-rendered browser is slow).
  await page.waitForFunction((t) => { const g = window.__gl.store.games.get(t); return g && (g.phase === 'idle' || (g.phase === 'betting' && (window.__gl.store.msLeft(t, g.msLeft) ?? 0) > 6000)); }, id, { timeout: 60000, polling: 100 });
  await place(page);
  await wait(400);
  const st = await gameState(page, id);
  const mine = st.myBets.map((b) => `${b.label} ${b.amount}`);
  check(mine.length > 0, `${label}: bets on the felt (${mine.join(', ')})`);
  await page.waitForFunction((t) => window.__gl.store.games.get(t)?.phase === 'result', id, { timeout: 60000 });
  await wait(300);
  const res = await gameState(page, id);
  check(res.myBets.length > 0 && res.myBets.every((b) => b.payout != null), `${label}: ${done(res)} · payouts ${res.myBets.map((b) => b.payout).join('/')}`);
  await shot(page, `24-${id}-result`);
}
await railRound(A, 'craps-1', 'Craps', async (p) => {
  await p.click('.chip-btn[aria-label="10 chip"]');
  await p.click('.rail-hot[aria-label*="on Field"]');
  await p.click('.rail-hot[aria-label*="on Any Seven"]');
}, (r) => `rolled ${r.dice.join('+')} — ${r.call}`);
await railRound(A, 'sic-bo-1', 'Sic Bo', async (p) => {
  await p.click('.chip-btn[aria-label="10 chip"]');
  await p.click('.rail-hot[aria-label*="on Big"]');
  await p.click('.rail-hot[aria-label*="on Single 6"]');
}, (r) => `dice ${r.dice.join(' ')}`);
await railRound(A, 'big-six-1', 'Big Six', async (p) => {
  await p.click('.chip-btn[aria-label="5 chip"]');
  await p.click('.rail-hot[aria-label*="$1 · 1:1"]');
  await p.click('.rail-hot[aria-label*="GL · 24:1"]');
}, (r) => `the wheel stopped on ${r.landed}`);
check(await A.evaluate(() => (window.__spinPops ?? []).some((k) => k.startsWith('big-six-1:')) && !document.querySelector('.sheet canvas')), 'the money wheel pops up for the spin instead of taking space on the screen');
await railRound(A, 'keno-1', 'Keno', async (p) => {
  for (const n of [7, 17, 27, 42]) await p.click(`.keno-stage .rail-hot[aria-label^="Number ${n}"]`);
  await p.click('.controls button:has-text("Play ticket")');
}, (r) => `20 balls drawn, your Pick 4 caught ${r.myBets[0].hits}`);
await railRound(A, 'bingo-1', 'Bingo', async (p) => {
  await p.click('.controls button:has-text("Buy a card")'); await wait(300);
  await p.click('.controls button:has-text("Buy a card")');
}, (r) => `30 balls called, lines ${r.myBets.map((b) => b.hits).join('/')}`);
await railRound(A, 'rd-1', 'Red Dog', async (p) => {
  await p.click('.chip-btn[aria-label="10 chip"]');
  await p.click('.controls button:has-text("Ante")');
}, (r) => `${r.cards.map((c) => c.r).join(' ')} (${r.opening?.kind}${r.opening?.spread != null ? ` ${r.opening.spread}` : ''})`);
check((await you(A)).inPlay === 0, 'nothing left riding after the rail games');
await A.evaluate(() => window.__gl.panels.close()); await wait(300);

// ---- Red vs Blue and the player card ---------------------------------------------------------
check((await you(A)).team === 'red' && (await you(B)).team === 'blue', 'Alice joined Team Red, Bob Team Blue');
await A.click('button[aria-label="Leaderboard"]'); await A.waitForSelector('.lb');
await A.click('.tabs button:has-text("Red vs Blue")'); await A.waitForSelector('.tug'); await wait(300);
const board = await A.evaluate(() => window.__gl.store.teams);
const aliceNet = board.members.find((m) => m.name === 'Alice')?.net;
check(board.club.red === aliceNet && board.club.blue === board.members.filter((m) => m.team === 'blue').reduce((x, m) => x + m.net, 0), `Red vs Blue all-time: Red ${board.club.red}, Blue ${board.club.blue}`);
await shot(A, '28-red-vs-blue');

// ---- the League: 8 a side, draft and assign teammates ---------------------------------------
{
  await A.evaluate(() => window.__gl.panels.openLeaderboard('league')); await A.waitForSelector('.league-race');
  const open0 = await A.evaluate(() => document.querySelectorAll('.open-slot').length);
  check(open0 === 7, `League: Team Red has Alice plus 7 open spots (${open0})`);
  await A.click('.pool-card button:not([disabled]) >> nth=0'); await wait(500);
  await A.click('.pool-card button:not([disabled]) >> nth=0'); await wait(500);
  await A.selectOption('select.mate-table >> nth=0', 'holdem-1'); await wait(600);
  const roster = await A.evaluate(() => window.__gl.store.teams.roster.filter((r) => r.team === 'red').map((r) => ({ id: r.id, table: r.tableId, fit: r.fit })));
  check(roster.length === 2 && roster[0].table === 'holdem-1' && roster[0].fit > 1, `League: drafted ${roster.map((r) => r.id).join(', ')}; ${roster[0].id} sent to Hold’em (expects ${(roster[0].fit * 100).toFixed(1)}% back)`);
  const seenByBob = await B.evaluate(() => window.__gl.store.teams.roster.length);
  check(seenByBob === 2, 'League: Bob sees Red’s roster too');
  await A.waitForFunction(() => window.__gl.game.scene.scenes.some((s) => s.avatars?.has('npc:red-01')), null, { timeout: 8000 }).catch(() => {});
  check(await B.evaluate(() => window.__gl.game.scene.scenes.some((s) => s.avatars?.has('npc:red-01'))), 'League: the teammate sent to Hold’em stands at the table on everyone’s floor');
  const month = await A.evaluate(() => window.__gl.store.teams.month);
  check(month && month.goal === 1e9 && month.mates.red === 2 && month.worth.red > 0, `League: the billion race counts players and teammates (Red worth ${month?.worth.red})`);
  await shot(A, '28c-league');
  await A.evaluate(() => window.__gl.panels.close()); await wait(300);
}

// ---- people, team shirts and house loans ------------------------------------------------------
{
  const fp = await A.evaluate(() => window.__gl.store.players.map((p) => ({ name: p.name, avatar: p.avatar, team: p.team, mood: p.mood })));
  const alice = fp.find((p) => p.name === 'Alice'), bob = fp.find((p) => p.name === 'Bob');
  check(alice?.avatar === 'woman-1' && bob?.avatar === 'man-3', `players walk as who they picked: Alice ${alice?.avatar}, Bob ${bob?.avatar}`);
  const sheets = await A.evaluate(() => window.__gl.game.textures.getTextureKeys().filter((k) => k.startsWith('av-')));
  check(sheets.some((k) => k.startsWith('av-woman-1-red-')) && sheets.some((k) => k.startsWith('av-man-3-blue-')), `team-shirt sheets loaded on demand: ${sheets.join(', ')}`);
  const before = await you(A);
  await A.evaluate(() => window.__gl.net.send({ t: 'loan.take' }));
  await wait(600);
  const after = await you(A);
  check(after.loan === before.loan + 1000 && after.wallet === before.wallet + 1000 && after.bankroll === before.bankroll, `borrowing 1,000 any time: wallet ${before.wallet}→${after.wallet}, owed ${after.loan}, net worth unchanged at ${after.bankroll}`);
  await A.evaluate(() => window.__gl.net.send({ t: 'avatar', avatar: 'man-1' }));
  await wait(600);
  check((await A.evaluate(() => window.__gl.store.players.find((p) => p.name === 'Alice').avatar)) === 'man-1', 'changing look from the menu updates the floor');
  await A.evaluate(() => window.__gl.panels.close());
  await A.evaluate(() => window.__gl.panels.openMenu());
  await wait(500); await shot(A, '28b-menu-player-and-loan');
  await A.evaluate(() => window.__gl.panels.openLeaderboard('teams')); await wait(300);
}
await A.click('.tabs button:has-text("This season")'); await A.waitForSelector('.lb');
await A.click('.lb .name-link:has-text("Alice")');
await A.waitForSelector('.stat-grid'); await wait(300);
const prof = await A.evaluate(() => window.__gl.store.profile);
const gamesPlayed = prof.games.map((g) => g.label);
check(['Blackjack', 'Roulette', 'Three Card Poker', 'Caribbean Stud', 'Punto Banco', 'Pai Gow Poker', 'Craps', 'Sic Bo', 'Big Six Money Wheel', 'Keno', 'Bingo', 'Red Dog'].every((g) => gamesPlayed.includes(g)), `player card covers every game played (${gamesPlayed.join(', ')})`);
check(prof.overall.net === prof.games.reduce((x, g) => x + g.net, 0) && prof.overall.net === (await you(A)).bankroll - 1000, `player card net (${prof.overall.net}) matches the bankroll change`);
await shot(A, '29-player-card');
await A.evaluate(() => document.querySelectorAll('.game-stats')[0]?.scrollIntoView()); await wait(200); await shot(A, '30-player-card-games');
await A.keyboard.press('Escape');

// ---- mobile ----------------------------------------------------------------------------------
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
await ctxM.addInitScript(() => localStorage.setItem('gl:cutscenes:off', '1'));
const M = await ctxM.newPage(); watch(M, 'M');
await M.goto(URL); await M.waitForSelector('.press-start'); await wait(500); await shot(M, '10-mobile-title');
await M.tap('.press-start'); await M.waitForSelector('.join-card form'); await shot(M, '11-mobile-join');
await M.fill('#name', 'Cara'); await M.fill('#code', code); await M.tap('.team-btn.red'); await M.tap('.avatar-choice >> nth=1'); await shot(M, '11b-mobile-join-picked'); await M.tap('form button[type=submit]');
await M.waitForSelector('#floor canvas', { timeout: 15000 }); await wait(1500); await shot(M, '12-mobile-floor');
await M.evaluate(() => window.__gl.panels.openTable('bj-1'));
await M.tap('.sheet button:has-text("Sit down")'); await M.waitForSelector('.bj-stage');
await M.tap('.chip-btn[aria-label="10 chip"]'); await M.tap('.chip-btn[aria-label="5 chip"]');
const sizes = await M.evaluate(() => [...document.querySelectorAll('.chip-btn, .actions-row .btn')].map((b) => Math.round(b.getBoundingClientRect().height)));
check(sizes.length > 3 && sizes.every((s) => s >= 44), `mobile bet controls are at least 44px tall (${[...new Set(sizes)].join(',')}px)`);
await M.tap('button:has-text("Place bet")'); await wait(300);
await M.tap('button:has-text("Deal")'); await wait(1200); await shot(M, '13-mobile-blackjack');
const dsz = await M.evaluate(() => [...document.querySelectorAll('.decision .btn')].map((b) => Math.round(b.getBoundingClientRect().height)));
if (dsz.length) check(dsz.every((s) => s >= 44), `mobile Hit/Stand/Double/Split are at least 44px tall (${dsz[0]}px)`);
for (let i = 0; i < 8; i++) {
  const st = await M.evaluate(() => window.__gl.store.bj.get('bj-1'));
  if (st.phase !== 'player') break;
  if (st.turn?.playerId === (await you(M)).id) await M.tap('button:has-text("Stand")');
  await wait(500);
}
await M.waitForFunction(() => window.__gl.store.bj.get('bj-1').phase === 'done', null, { timeout: 15000 });
await wait(400); await shot(M, '14-mobile-blackjack-done');
await M.tap('button:has-text("Leave seat")'); await wait(4500);
await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('rl-1'); });
await M.tap('.sheet button:has-text("Join table")'); await M.waitForSelector('.rl-compact .board'); await wait(500);
await M.tap('.rl-compact .cell.num[aria-label="23 red"]'); await wait(300);
await shot(M, '15-mobile-roulette');
await M.evaluate(() => document.querySelector('.rl-compact').scrollIntoView()); await wait(200); await shot(M, '16-mobile-roulette-board');
check((await M.evaluate(() => window.__gl.store.rl.get('rl-1').myBets.length)) === 1, 'mobile straight bet placed from the compact board');
await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('tcp-1'); });
await M.tap('.sheet .actions-top button:has-text("Sit down")'); await M.waitForSelector('.house-stage');
await M.tap('.chip-btn[aria-label="10 chip"]'); await M.tap('button:has-text("Place bet")'); await wait(300); await M.tap('button:has-text("Deal")'); await wait(900);
await shot(M, '25-mobile-threecard');
const tcpBtns = await M.evaluate(() => [...document.querySelectorAll('.decision .btn')].map((b) => Math.round(b.getBoundingClientRect().height)));
check(tcpBtns.length === 2 && tcpBtns.every((x) => x >= 44), `mobile Play / Fold buttons ${tcpBtns.join('/')}px tall`);
await M.tap('.decision button:has-text("Fold")');
await M.waitForFunction(() => window.__gl.store.games.get('tcp-1')?.phase === 'done', null, { timeout: 10000 });
await M.tap('button:has-text("Leave seat")').catch(() => {});
await M.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 12000 });
await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('pg-1'); });
await M.tap('.sheet .actions-top button:has-text("Sit down")'); await M.waitForSelector('.house-stage');
await M.tap('.chip-btn[aria-label="10 chip"]'); await M.tap('.controls button:has-text("Deal")'); await M.waitForSelector('.pg-card'); await wait(400);
await shot(M, '26-mobile-paigow');
await M.evaluate(() => document.querySelector('.pg-rows').scrollIntoView()); await wait(200); await shot(M, '27-mobile-paigow-hand');
await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openProfile(window.__gl.store.you.id); });
await M.waitForSelector('.stat-grid'); await wait(400); await shot(M, '31-mobile-player-card');
await M.evaluate(() => window.__gl.panels.close());
// Pai Gow may still have Cara seated: stand up so she can sit at poker.
await M.evaluate(() => window.__gl.net.send({ t: 'unsit' })); await wait(800);

// ---- live poker: people against the bots ------------------------------------------------------
{
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.net.send({ t: 'unsit' }); });
  await wait(500);
  await A.evaluate(() => window.__gl.panels.openTable('holdem-1'));
  await A.click('.sheet .actions-top button:has-text("Sit down")');
  await A.waitForSelector('.poker-stage');
  const startNet = (await you(A)).bankroll;
  const seen = new Set();
  let acted = 0, shotTaken = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 70_000 && (seen.size < 4 || acted < 3)) {
    const st = await A.evaluate(() => window.__gl.store.games.get('holdem-1'));
    if (st?.hand) seen.add(st.hand);
    if (await A.locator('.poker-actions button').count()) {
      if (!shotTaken) { await shot(A, '32-poker-your-turn'); shotTaken = true; }
      // Mostly check or call, sometimes fold. The screen re-renders as bots act, so retry on a miss.
      const ok = await A.locator('.poker-actions button').nth(acted % 4 === 3 ? 0 : 1).click({ timeout: 6000 }).then(() => true, () => false);
      if (ok) acted++;
      await wait(300);
    } else await wait(400);
  }
  const st = await A.evaluate(() => window.__gl.store.games.get('holdem-1'));
  const bots = st.seats.filter((x) => x.bot);
  check(bots.length >= 2 && bots.every((b) => b.team === 'red' || b.team === 'blue'), `bots fill the poker table on teams: ${bots.map((b) => `${b.name} (${b.team})`).join(', ')}`);
  check(seen.size >= 2 && acted >= 3, `played ${seen.size} hands of Hold’em against the bots (${acted} actions)`);
  const hidden = st.seats.filter((x) => x.playerId !== st.you?.seat && x.bot && x.cards.length && st.phase === 'playing').every((x) => x.cards.every((c) => c.hidden));
  check(hidden, 'bots’ hole cards are hidden during play');
  await shot(A, '33-poker-table');
  // Cara (iPhone) sits too: a bot gives up its seat.
  await M.evaluate(() => window.__gl.panels.openTable('holdem-1'));
  await M.tap('.sheet .actions-top button:has-text("Sit down")');
  await M.waitForSelector('.poker-stage');
  await M.waitForFunction(() => window.__gl.store.you.seatedAt === 'holdem-1', null, { timeout: 40_000 });
  await wait(1500); await shot(M, '34-mobile-poker');
  // Both leave; books balance.
  for (const P of [A, M]) await P.evaluate(() => window.__gl.net.send({ t: 'unsit' }));
  await A.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 60_000 });
  const endNet = (await you(A)).bankroll;
  const card = await A.evaluate(async () => { window.__gl.net.send({ t: 'profile', playerId: window.__gl.store.you.id, scope: 'season' }); await new Promise((r) => setTimeout(r, 800)); return window.__gl.store.profile; });
  const hg = card.games.find((g) => g.game === 'holdem');
  check(!!hg && hg.rounds >= 1, `player card has a Hold’em section (${hg?.rounds} hands, net ${hg?.net}); net worth ${startNet} → ${endNet}`);
}

// ---- poker variants: Omaha Low, Follow the Queen, Baseball, Midnight Baseball ----------------
const P_PICKS = [];
const PICK_ORDER = ['Five-Card Draw', 'Crazy Pineapple', 'Big O', 'Double Board Hold’em', 'High Chicago (Black Mariah)', '444'];
async function playVariant(P, tableId, name, tag, want = 3) {
  await P.evaluate((id) => { window.__gl.panels.close(); window.__gl.panels.openTable(id); }, tableId);
  await P.locator('.sheet .actions-top button:has-text("Sit down")').click();
  await P.waitForSelector('.poker-stage');
  let acted = 0, flipped = 0, shotTaken = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 150_000 && acted + flipped < want) {
    // Dealer's Choice: your pick.
    const games = P.locator('.dc-game');
    if (await games.count()) {
      const label = PICK_ORDER[P_PICKS.length % PICK_ORDER.length];
      if (!P_PICKS.length) await shot(P, `${tag}-pick`);
      if (await P.locator('.dc-game', { hasText: label }).first().click({ timeout: 6000 }).then(() => true, () => false)) P_PICKS.push(label);
      await wait(350);
      continue;
    }
    // Five-Card Draw: mark one card, then draw.
    const drawBtn = P.locator('.poker-actions button:has-text("Draw"), .poker-actions button:has-text("Stand pat")');
    if (await P.locator('.poker-hand-cards .card.draw-pick').count()) {
      await shot(P, `${tag}-draw`);
      await P.locator('.poker-hand-cards .card.draw-pick').first().click({ timeout: 6000 }).catch(() => {});
      if (await drawBtn.first().click({ timeout: 6000 }).then(() => true, () => false)) { acted++; P.drew = (P.drew ?? 0) + 1; }
      await wait(350);
      continue;
    }
    const flipBtn = P.locator('.poker-actions button:has-text("Flip next card")');
    const pick = P.locator('.poker-hand-cards .card.discard-pick');
    if (await pick.count()) {
      // Crazy Pineapple: tap a card to throw it away.
      if (!shotTaken) { await shot(P, `${tag}-discard`); shotTaken = true; }
      if (await pick.nth(0).click({ timeout: 6000 }).then(() => true, () => false)) { acted++; P.discarded = (P.discarded ?? 0) + 1; }
    } else if (await flipBtn.count()) {
      if (!shotTaken) { await shot(P, `${tag}-your-flip`); shotTaken = true; }
      if (await flipBtn.click({ timeout: 6000 }).then(() => true, () => false)) flipped++;
    } else if (await P.locator('.poker-actions button').count()) {
      if (!shotTaken) { await shot(P, `${tag}-your-turn`); shotTaken = true; }
      if (await P.locator('.poker-actions button').nth(1).click({ timeout: 6000 }).then(() => true, () => false)) acted++;
    }
    await wait(350);
  }
  const st = await P.evaluate((id) => window.__gl.store.games.get(id), tableId);
  await shot(P, `${tag}-table`);
  check(acted + flipped >= 2 && st.hand >= 1, `${name}: played through the screen (${acted} bets, ${flipped} flips, hand ${st.hand}) — ${st.structure}${st.wildNote ? ` · ${st.wildNote}` : ''}`);
  await P.evaluate(() => window.__gl.net.send({ t: 'unsit' }));
  await P.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 60_000 });
  return st;
}
const ol = await playVariant(A, 'omaha-low-1', 'Omaha Low', '35-omaha-low');
check(ol.seats.some((x) => x.playerId && x.cards.length === 4 || x.cards.length === 0), 'Omaha Low deals four cards');
await playVariant(A, 'ftq-1', 'Follow the Queen', '36-follow-the-queen');
await playVariant(A, 'baseball-1', 'Baseball', '37-baseball');
const mb = await playVariant(A, 'midnight-1', 'Midnight Baseball', '38-midnight');
check(mb.seats.every((x) => x.cards.length === 0), 'Midnight Baseball: no face-down card is ever sent to anyone');
await playVariant(M, 'midnight-1', 'Midnight Baseball on iPhone', '39-mobile-midnight');
// Dealer's Choice (0.11.0): the button picks the game; the loop picks a different one each time.
P_PICKS.length = 0;
const dc = await playVariant(A, 'dc-1', 'Dealer’s Choice', '39a-dealers-choice', 6);
check(dc.choice?.options.length === 14, `Dealer’s Choice offers fourteen games (${dc.choice?.options.length})`);
check(P_PICKS.length > 0 || dc.hand >= 2, `Dealer’s Choice: picked ${P_PICKS.join(', ') || '(bots picked)'}; played ${dc.variant}`);
await playVariant(M, 'dc-1', 'Dealer’s Choice on iPhone', '39b-mobile-dealers-choice', 6);


// ---- League slots and the running jackpot ---------------------------------------------------
{
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('slots-red'); });
  await A.click('.sheet .actions-top button:has-text("Play")');
  await A.waitForSelector('.slot-cab');
  const jp0 = await A.evaluate(() => window.__gl.store.jackpot?.amount);
  const w0 = (await you(A)).wallet;
  await shot(A, '40-slots-red');
  await A.click('.slot-btn[aria-label="Bet up"]'); // 20 a spin
  for (let k = 0; k < 6; k++) {
    await A.click(k % 2 ? '.slot-btn.spin' : '.slot-controls .spin', { timeout: 10_000 }); // printed button and the big one
    await A.waitForFunction(() => !document.querySelector('.slot-controls .spin')?.disabled, null, { timeout: 10_000 });
  }
  await wait(400);
  await shot(A, '41-slots-after-spins');
  const st = await A.evaluate(() => window.__gl.store.games.get('slots-red'));
  const jp1 = await A.evaluate(() => window.__gl.store.jackpot?.amount);
  const w1 = (await you(A)).wallet;
  check(!!st.last && st.last.grid.length === 5, `slots: spun the League Red cabinet (last win ${st.last?.payout ?? 0})`);
  check(jp1 > jp0, `running jackpot grows with every spin: ${jp0} → ${jp1}`);
  const card = await A.evaluate(async () => { window.__gl.net.send({ t: 'profile', playerId: window.__gl.store.you.id, scope: 'season' }); await new Promise((r) => setTimeout(r, 800)); return window.__gl.store.profile; });
  const sl = card.games.find((g) => g.game === 'slots');
  check(sl?.rounds === 6 && w1 - w0 === sl.net, `six spins on the books: wallet ${w0} → ${w1}, card net ${sl?.net}`);
  await A.click('.slot-btn[aria-label="Paytable"]'); await wait(200);
  await A.evaluate(() => document.querySelector('.slot-paytable')?.scrollIntoView()); await shot(A, '42-slots-paytable');
  await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('slots-blue'); });
  await M.tap('.sheet .actions-top button:has-text("Play")');
  await M.waitForSelector('.slot-cab');
  await M.tap('.slot-controls .spin');
  await M.waitForFunction(() => !document.querySelector('.slot-controls .spin')?.disabled, null, { timeout: 10_000 });
  await wait(300); await shot(M, '43-mobile-slots-blue');
  const spinBox = await M.evaluate(() => { const r = document.querySelector('.slot-controls .spin').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  check(spinBox[1] >= 44, `mobile spin button ${spinBox.join('×')}px`);
  await A.evaluate(() => window.__gl.panels.close());
  await shot(A, '44-floor-slot-row');
}

// ---- music ------------------------------------------------------------------------------------
{
  const track = () => A.evaluate(() => window.__gl.audio.playing);
  await A.evaluate(() => window.__gl.panels.close()); await wait(200);
  const onFloor = await track();
  await A.evaluate(() => window.__gl.panels.openTable('holdem-1')); await wait(200);
  const atPoker = await A.evaluate(() => { window.__gl.panels.show({ kind: 'game', tableId: 'holdem-1' }); return window.__gl.audio.playing; });
  await A.evaluate(() => window.__gl.panels.show({ kind: 'game', tableId: 'slots-blue' })); const atSlots = await track();
  await A.evaluate(() => window.__gl.panels.show({ kind: 'bj', tableId: 'bj-2' })); const atHigh = await track();
  await A.evaluate(() => window.__gl.panels.close()); const back = await track();
  check(onFloor === 'floor' && atPoker === 'poker' && atSlots === 'slots' && atHigh === 'high-limit' && back === 'floor', `music follows the room: ${onFloor} → ${atPoker} → ${atSlots} → ${atHigh} → ${back}`);
  await A.click('.hud-actions button[title="Sound"]');
  const muted = await A.evaluate(() => window.__gl.audio.settings.muted);
  await A.click('.hud-actions button[title="Sound"]');
  check(muted === true && (await A.evaluate(() => window.__gl.audio.settings.muted)) === false, 'the HUD sound button mutes and unmutes');
  const bad = await A.evaluate(async () => { const out = []; for (const f of ['title', 'floor', 'poker', 'slots', 'high-limit', 'red-vs-blue', 'champion', 'sting-jackpot', 'sting-big-win', 'sting-aww']) { const r = await fetch(`assets/audio/music/${f}.mp3`, { method: 'HEAD' }); if (!r.ok) out.push(f); } return out; });
  check(bad.length === 0, `all ten music files are served${bad.length ? ` (missing ${bad.join(', ')})` : ''}`);
  const sfxBad = await A.evaluate(async () => { const out = []; for (const f of ['card-deal-1', 'card-deal-2', 'card-deal-3', 'card-deal-4', 'card-flip-1', 'card-flip-2', 'card-fold-1', 'card-shuffle-1', 'chip-single-1', 'chip-stack-1', 'chip-big-push-1', 'chip-collect-1', 'roulette-spin-1', 'roulette-drop-1', 'coins-1', 'coins-2', 'coins-3', 'coins-4', 'coin-pour-1', 'slot-spin-1', 'reel-stop-1', 'slot-win-1', 'slot-win-2', 'slot-win-3', 'win-chime-1', 'win-chime-2', 'win-chime-3', 'jackpot-alarm-1', 'crowd-1', 'crowd-2', 'crowd-3', 'crowd-4', 'badge-1', 'neon-1', 'neon-2', 'neon-3', 'neon-4', 'rise-1', 'rise-2', 'rise-3', 'buzz-1', 'buzz-2', 'tap-1', 'ambience-floor', 'tick-1', 'groan-1', 'groan-2', 'groan-3', 'groan-4', 'womp-1', 'rope-1', 'steps-1', 'steps-2', 'steps-3', 'steps-4', 'ambience-poker']) { const r = await fetch(`assets/audio/sfx/${f}.mp3`, { method: 'HEAD' }); if (!r.ok) out.push(f); } return out; });
  check(sfxBad.length === 0, `all 56 sound files are served${sfxBad.length ? ` (missing ${sfxBad.join(', ')})` : ''}`);
  const played = await A.evaluate(async () => { const a = window.__gl.audio; const n = a.sfxPlayed; a.sfx('chip-stack'); a.sfx('card-flip'); for (let i = 0; i < 40 && a.sfxPlayed < n + 2; i++) await new Promise((r) => setTimeout(r, 100)); return a.sfxPlayed - n; });
  check(played >= 2, `sound effects decode and play (${played} of 2)`);
  const vox = await A.evaluate(async () => { const out = []; for (const f of ['announcer/welcome', 'dealer-man-mid/rl-17', 'dealer-woman-older/bingo-11', 'dealer-man-older/seven-out', 'red-woman-young/drafted-1', 'blue-man-older/hot-1']) { const r = await fetch(`assets/audio/voices/${f}.mp3`, { method: 'HEAD' }); if (!r.ok) out.push(f); } return out; });
  check(vox.length === 0, `voice lines are served${vox.length ? ` (missing ${vox.join(', ')})` : ''}`);
  check((await A.evaluate(() => window.__gl.audio.voicesQueued)) > 0, 'the dealers and the announcer have been speaking');
}

// ---- cutscenes -------------------------------------------------------------------------------
{
  const play = (P, id, state) => P.evaluate(([i, st]) => { window.__cutDone = false; window.__gl.playCutscene(i, st).then(() => { window.__cutDone = true; }); }, [id, state]);
  await A.evaluate(() => window.__gl.panels.close());
  await play(A, 'champion', { team: 'blue', caption: 'Alice wins Dec 2026 with 1,234,567 chips!' });
  // Measure as soon as the layers are in: the scene is only a few seconds long and this browser is slow.
  await A.waitForSelector('.cutscene .cut-stage .cut-img');
  const fit = await A.evaluate(() => { const r = document.querySelector('.cut-stage').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), imgs: document.querySelectorAll('.cutscene .cut-img').length, layers: [...document.querySelectorAll('.cutscene .cut-img')].map((i) => i.src.split('/').pop()) }; });
  await wait(600); await shot(A, '45-cutscene-champion');
  check(fit.w === 1440 && fit.h === 810 && !fit.layers.includes('confetti-red.webp') && fit.layers.includes('confetti-blue.webp'), `champion cutscene fills a 16:9 stage (${fit.w}×${fit.h}) with Team Blue confetti only (${fit.imgs} layers)`);
  await A.mouse.click(700, 450).catch(() => {});
  await A.waitForFunction(() => window.__cutDone, null, { timeout: 8000 });
  check(!(await A.$('.cutscene')), 'a tap skips the cutscene');
  await play(A, 'bot-intros', { bot: 'red-careful', text: { botName: 'Rocco' }, caption: 'Rocco · Team Red · Only plays the good ones.' });
  await A.waitForSelector('.cutscene .cut-print', { timeout: 8000 }).catch(() => {});
  const printed = await A.evaluate(() => document.querySelector('.cut-print')?.textContent);
  await shot(A, '46-cutscene-bot-rocco');
  check(printed === 'Rocco', `bot intro prints the bot’s name on the card (${printed})`);
  await A.keyboard.press('Escape'); await A.waitForFunction(() => window.__cutDone, null, { timeout: 8000 });
  await play(A, 'rank-up', { rank: 'high-roller', text: { rankName: 'High Roller' }, caption: 'Rank up: you’re a High Roller now.' });
  await wait(1200); await shot(A, '47-cutscene-rank-up');
  await A.keyboard.press('Escape'); await A.waitForFunction(() => window.__cutDone, null, { timeout: 8000 });
  // A real trigger: with cutscenes on, borrowing from the house plays the loan scene.
  await A.evaluate(() => localStorage.setItem('gl:cutscenes:off', '0'));
  await A.evaluate(() => window.__gl.net.send({ t: 'loan.take' }));
  await A.waitForSelector('.cutscene .cut-img', { timeout: 20_000 }).catch(() => {});
  await wait(1500); await shot(A, '48-cutscene-house-loan');
  const loanScene = await A.evaluate(() => [...document.querySelectorAll('.cutscene .cut-img')].map((i) => i.src.split('/').slice(-2).join('/')));
  check(loanScene.some((x) => x.startsWith('house-loan/')), `taking a loan plays the house-loan cutscene (${loanScene.join(', ')})`);
  await A.keyboard.press('Escape');
  await A.evaluate(() => localStorage.setItem('gl:cutscenes:off', '1'));
  // iPhone, portrait: letterboxed stage with a readable caption and a big Skip button.
  await M.evaluate(() => window.__gl.panels.close());
  await play(M, 'jackpot', { caption: 'JACKPOT! You win 54,321 chips.' });
  await M.waitForSelector('.cutscene .cut-stage .cut-img');
  const mob = await M.evaluate(() => { const st = document.querySelector('.cut-stage').getBoundingClientRect(); const sk = document.querySelector('.cut-skip').getBoundingClientRect(); const cap = getComputedStyle(document.querySelector('.cut-caption')).fontSize; return { st: [Math.round(st.width), Math.round(st.height)], skip: [Math.round(sk.width), Math.round(sk.height)], cap }; });
  await shot(M, '49-mobile-cutscene-jackpot');
  check(mob.st[0] >= 390 && mob.skip[1] >= 44 && parseFloat(mob.cap) >= 15, `mobile cutscene: stage ${mob.st.join('×')}, skip ${mob.skip.join('×')}, caption ${mob.cap}`);
  await M.tap('.cut-skip', { timeout: 3000 }).catch(() => {}); // (a slow test machine may finish the scene first)
  await M.waitForFunction(() => window.__cutDone, null, { timeout: 10_000 });
  check(!(await M.$('.cutscene')), 'Skip closes the cutscene on iPhone');
}

// ---- Back Room (0.11.0): Jacks or Better, Casino War, Three Card Draw; season History ----------
{
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('jacks-1'); });
  await A.click('.sheet .actions-top button:has-text("Play")');
  await A.waitForSelector('.vp-stage');
  const w0 = (await you(A)).wallet;
  await A.click('button:has-text("Deal ·")');
  await A.waitForSelector('.vp-hold .card', { timeout: 10_000 });
  await A.locator('.vp-hold .card').nth(0).click();
  await shot(A, '49a-jacks-or-better');
  await A.click('.actions-row button:has-text("Draw")');
  await A.waitForFunction(() => window.__gl.store.games.get('jacks-1')?.last, null, { timeout: 10_000 });
  const vp = await A.evaluate(() => window.__gl.store.games.get('jacks-1'));
  const w1 = (await you(A)).wallet;
  check(vp.last.cards.length === 5 && w1 === w0 - vp.last.bet + vp.last.payout, `Jacks or Better: dealt, held, drew; ${vp.last.line ?? 'no win'} (${w0} → ${w1})`);
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('tcd-1'); });
  await A.click('.sheet .actions-top button:has-text("Sit down")');
  await A.waitForFunction(() => window.__gl.store.you.seatedAt === 'tcd-1', null, { timeout: 10_000 });
  await A.locator('.chip-row button').first().click();
  await A.click('button:has-text("Place bet")');
  await A.click('button:has-text("Deal")');
  await A.waitForSelector('.my-hand .card.discard-pick', { timeout: 15_000 });
  const before = await A.evaluate(() => JSON.stringify(window.__gl.store.games.get('tcd-1').seats.find((s) => s.playerId === window.__gl.store.you.id).cards));
  await A.locator('.my-hand .card.discard-pick').first().click();
  await A.waitForFunction(() => window.__gl.store.games.get('tcd-1').swapped !== null, null, { timeout: 10_000 });
  const after = await A.evaluate(() => JSON.stringify(window.__gl.store.games.get('tcd-1').seats.find((s) => s.playerId === window.__gl.store.you.id).cards));
  check(before !== after, 'Three Card Draw: tapping a card swaps it');
  await A.locator('.decision button').first().click();
  await A.waitForFunction(() => window.__gl.store.games.get('tcd-1').phase === 'done', null, { timeout: 20_000 });
  await shot(A, '49b-three-card-draw');
  await A.evaluate(() => window.__gl.net.send({ t: 'unsit' }));
  await A.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 30_000 });
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('war-1'); });
  await A.click('.sheet .actions-top button:has-text("Sit down")');
  await A.waitForFunction(() => window.__gl.store.you.seatedAt === 'war-1', null, { timeout: 10_000 });
  await A.locator('.chip-row button').first().click();
  await A.click('button:has-text("Place bet")');
  await A.click('button:has-text("Deal")');
  for (let k = 0; k < 40; k++) {
    const st = await A.evaluate(() => window.__gl.store.games.get('war-1'));
    if (st.phase === 'done') break;
    if (st.canChoose) await A.click('button:has-text("Go to war")').catch(() => {});
    await wait(500);
  }
  const war = await A.evaluate(() => window.__gl.store.games.get('war-1'));
  const me = war.seats.find((x) => x.playerId);
  check(war.phase === 'done' && !!me.outcome, `Casino War: a round played to the end (${me.outcome})`);
  await shot(A, '49c-casino-war');
  await A.evaluate(() => window.__gl.net.send({ t: 'unsit' }));
  await A.waitForFunction(() => !window.__gl.store.you.seatedAt, null, { timeout: 30_000 });
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openLeaderboard('history'); });
  await A.waitForFunction(() => Array.isArray(window.__gl.store.history), null, { timeout: 10_000 });
  check(await A.locator('.sheet h2, .sheet h1').first().innerText().then((t) => /history/i.test(t)).catch(() => false), 'the History tab opens (no finished seasons yet)');
}

// ---- League Play (0.12.0): Milestones & gear, Luck before you sit ----------------------------
{
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openGear(); });
  await A.waitForSelector('.gear-row .gear-piece', { timeout: 10_000 });
  const gear = await A.evaluate(() => window.__gl.store.gear);
  check(gear.milestones.length === 12 && gear.milestones.find((m) => m.id === 'first-round').done, `Milestones & gear: 12 milestones, first round done (${gear.points} skill points, Luck ${gear.luck}%)`);
  await shot(A, '49d-milestones-gear');
  await A.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openTable('bj-1'); });
  const luckFact = await A.locator('dl.facts dd', { hasText: 'bonus on each winning hand' }).count();
  check(luckFact === 1, 'blackjack info card shows your Luck before you sit');
}

// ---- Beta: sign-in link and Report a problem ------------------------------------------------
{
  await M.evaluate(() => { window.__gl.panels.close(); window.__gl.panels.openMenu(); });
  await M.waitForSelector('#report-note');
  await M.fill('#report-note', 'Test report from the e2e.');
  await M.evaluate(() => { navigator.share = undefined; window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await M.click('button:has-text("Send report")');
  await M.waitForFunction(() => window.__copied, null, { timeout: 5000 });
  const report = await M.evaluate(() => window.__copied);
  check(/Test report from the e2e/.test(report) && /Version: \d/.test(report) && /Club: .*\([A-Z0-9]{6}\)/.test(report), 'Report a problem builds a report with your note, the version and the club');
  await M.click('button:has-text("Copy sign-in link")');
  const link = await M.evaluate(() => window.__copied);
  check(/#key=/.test(link), 'the menu copies a sign-in link');
  await shot(M, '50-mobile-menu-report');
  // Open the link in a fresh browser: signed straight in as the same player.
  const ctxL = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctxL.addInitScript(() => localStorage.setItem('gl:cutscenes:off', '1'));
  const L = await ctxL.newPage(); watch(L, 'L');
  const mobId = (await you(M)).id;
  await L.goto(URL + link.slice(link.indexOf('#')));
  await L.waitForSelector('.press-start');
  await L.keyboard.press('Enter');
  await L.waitForSelector('#floor canvas', { timeout: 30_000 });
  await wait(1500);
  check((await you(L)).id === mobId && !(await L.evaluate(() => location.hash)), 'the sign-in link signs you in on another device and clears the key from the address bar');
  await ctxL.close();
}

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
server.kill('SIGTERM');
process.exit(process.exitCode ?? 0);
