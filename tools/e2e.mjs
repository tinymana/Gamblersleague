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
const PORT = 8790;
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

async function join(page, name, { create, code }) {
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
  await page.click('form button[type=submit]');
  await page.waitForSelector('#floor canvas', { timeout: 15000 });
  await wait(1200);
}
const you = (page) => page.evaluate(() => window.__gl.store.you);

// ---- session A: create club -----------------------------------------------------------------
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const A = await ctxA.newPage(); watch(A, 'A');
await A.goto(URL); await A.waitForSelector('.press-start'); await wait(600); await shot(A, '01-title');
await join(A, 'Alice', { create: 'Friday Night High Rollers' });
const code = await A.evaluate(() => window.__gl.store.club.code);
check(/^[A-Z0-9]{6}$/.test(code), `club created with code ${code}`);
check((await you(A)).bankroll === 1000, 'Alice starts with 1,000 chips');

// ---- session B: join --------------------------------------------------------------------------
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const B = await ctxB.newPage(); watch(B, 'B');
await join(B, 'Bob', { code });
await wait(800);
const seenByA = await A.evaluate(() => window.__gl.store.players.filter((p) => p.online).map((p) => p.name));
check(seenByA.includes('Bob'), `Alice sees Bob on the floor (${seenByA})`);
// Bob walks: press D for a moment and check Alice receives the new position
const before = await A.evaluate(() => window.__gl.store.players.find((p) => p.name === 'Bob'));
await B.keyboard.down('KeyW'); await wait(1500); await B.keyboard.up('KeyW'); await wait(500);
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
await A.click('.rl-stage .hot[aria-label^="Red"]'); await wait(200);
await A.click('.rl-stage .hot[aria-label="17 black"]'); await wait(200);
await B.click('.chip-btn[aria-label="10 chip"]');
await B.click('.rl-stage .hot[aria-label^="1st 12"]'); await wait(200);
await B.click('.bet-kinds button:has-text("Split")');
await B.click('.rl-stage .hot[aria-label="8 black"]');
await B.click('.rl-stage .hot[aria-label="11 black"]'); await wait(400);
const betsA = await A.evaluate(() => window.__gl.store.rl.get('rl-1').myBets.map((b) => b.label));
const betsB = await B.evaluate(() => window.__gl.store.rl.get('rl-1').myBets.map((b) => b.label));
check(betsA.length === 2 && betsB.length === 2, `bets placed — Alice: ${betsA.join(', ')} · Bob: ${betsB.join(', ')}`);
await shot(A, '06-roulette-bets');
await A.waitForFunction(() => window.__gl.store.rl.get('rl-1').phase === 'spinning', null, { timeout: 30000 });
await wait(2500); await shot(B, '07-roulette-spinning');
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
const finishes = await A.evaluate(() => [...document.querySelectorAll('[role=radiogroup] button')].map((b) => [b.textContent, b.disabled]));
check(finishes.filter(([t, d]) => d && t.includes('🔒')).length === 3 && finishes.filter(([, d]) => !d).length === 4, `High Roller finishes locked at 1,000 bankroll (${finishes.map(([t, d]) => (d ? '×' : '✓') + t.replace('🔒 ', '')).join(' | ')})`);
await shot(A, '09c-menu-finishes');
await A.keyboard.press('Escape');

// ---- reconnect: Bob reloads and resumes as himself --------------------------------------------
const bobId = (await you(B)).id;
await B.reload();
await B.waitForSelector('.press-start'); await B.keyboard.press('Enter');
await B.waitForSelector('#floor canvas', { timeout: 15000 }); await wait(800);
check((await you(B)).id === bobId && (await you(B)).bankroll === yB.bankroll, 'Bob reloads and resumes with the same identity and bankroll');

// ---- mobile ----------------------------------------------------------------------------------
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
const M = await ctxM.newPage(); watch(M, 'M');
await M.goto(URL); await M.waitForSelector('.press-start'); await wait(500); await shot(M, '10-mobile-title');
await M.tap('.press-start'); await M.waitForSelector('.join-card form'); await shot(M, '11-mobile-join');
await M.fill('#name', 'Cara'); await M.fill('#code', code); await M.tap('form button[type=submit]');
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

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
server.kill('SIGTERM');
process.exit(process.exitCode ?? 0);
