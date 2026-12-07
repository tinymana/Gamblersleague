/**
 * The Gambler's League server: HTTP (health + optional static client) and WebSocket at /ws.
 * Authoritative for identity, seating, turns, timers, shuffles, spins, wagers and balances.
 *
 * Env: PORT (8787), GL_DB (data/league.db), GL_STATIC (client/dist if present),
 *      GL_ALLOWED_ORIGINS (comma list; empty = allow all).
 */
import { League } from './league.js';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { LEAGUE } from '../../shared/src/config.js';
import type { C2S } from '../../shared/src/protocol.js';
import { ClubRuntime, SPAWN } from './club.js';
import { openDb } from './db.js';
import { Ledger } from './ledger.js';
import { seasonKey } from '../../shared/src/season.js';

const PORT = Number(process.env.PORT ?? 8787);
const DB_PATH = process.env.GL_DB ?? 'data/league.db';
const STATIC = resolve(process.env.GL_STATIC ?? 'client/dist');
const ORIGINS = (process.env.GL_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const ledger = new Ledger(openDb(DB_PATH));
const recovered = ledger.recover();
if (recovered) console.log(`recovered ${recovered} unfinished round(s): wagers refunded`);
const missed = ledger.grantMissedLoans();
if (missed.length) console.log(`fronted the season loan to ${missed.length} busted player(s)`);

const clubs = new Map<string, ClubRuntime>();

/** Month end: record standings, crown champions, reset bankrolls (checked every 30 s). */
function checkSeasons(): void {
  const key = seasonKey(Date.now(), LEAGUE.season.timeZone);
  for (const code of ledger.clubsDueForRollover(key)) {
    try {
      // Teammates play out the time they're owed before the books close.
      league.run(code);
      const row = ledger.rolloverSeason(code, key);
      if (!row) continue;
      console.log(`club ${code}: season ${row.season} (${row.season_key}) ended — champion ${row.champion_name ?? 'none'}`);
      clubs.get(code)?.resetSeason(row);
    } catch (e) {
      console.error(`season rollover failed for ${code}`, e);
    }
  }
}
const league = new League(ledger);
checkSeasons();
setInterval(checkSeasons, 30_000);

/** League teammates play their sessions whether or not anyone from the club is online. */
function runTeammates(): void {
  const season = new Map<string, number>();
  for (const r of ledger.db.prepare("SELECT DISTINCT t.club_code AS code FROM teammates t JOIN clubs c ON c.code = t.club_code AND c.season = t.season WHERE t.status = 'active' AND t.table_id IS NOT NULL").all() as { code: string }[]) season.set(r.code, 1);
  for (const code of season.keys()) {
    try {
      const played = league.run(code);
      const money = league.money(code);
      if (!played.length && !money.asked.length && !money.repaid.length) continue;
      const c = clubs.get(code);
      if (c) c.teammatesPlayed(played, money);
      else ledger.checkTeamBillion(code);
    } catch (e) {
      console.error(`teammates failed for ${code}`, e);
    }
  }
}
setInterval(runTeammates, 60_000);
setTimeout(runTeammates, 5_000);
const runtime = (code: string) => {
  let c = clubs.get(code);
  if (!c) clubs.set(code, (c = new ClubRuntime(code, ledger)));
  return c;
};

const SPAWN_OFFSETS = [[0, 0], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1], [2, 0], [-2, 0]];
const spawnFor = (n: number) => ({ x: SPAWN.x + SPAWN_OFFSETS[n % 8][0], y: SPAWN.y + SPAWN_OFFSETS[n % 8][1] });
const PALETTE = [0xff3b4e, 0x2f8cff, 0xf5f7fa, 0xffb020, 0x1fd1a0, 0xb36bff, 0xff6fb5, 0x7ee0ff];
const cleanName = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

// ---- HTTP ----------------------------------------------------------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.webp': 'image/webp',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ ok: true, game: 'The Gambler’s League', clubsOnline: clubs.size }));
    return;
  }
  if (!existsSync(STATIC)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('The Gambler’s League server is running. WebSocket endpoint: /ws');
    return;
  }
  let file = normalize(join(STATIC, decodeURIComponent(url.pathname)));
  if (!file.startsWith(STATIC)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(STATIC, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});

// ---- WebSocket -----------------------------------------------------------------------------

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });

wss.on('connection', (ws: WebSocket, req) => {
  const origin = req.headers.origin ?? '';
  // Pages served by this server (same host) are always allowed; other sites must be listed.
  const sameHost = (() => {
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  })();
  if (ORIGINS.length && !sameHost && !ORIGINS.includes(origin)) {
    ws.close(1008, 'origin not allowed');
    return;
  }
  let club: ClubRuntime | null = null;
  let pid: string | null = null;
  let budget = 40; // simple flood guard: messages per second
  const refill = setInterval(() => (budget = 40), 1000);

  const fail = (text: string, code?: string) => ws.send(JSON.stringify({ t: 'error', text, code }));

  ws.on('message', (raw) => {
    if (--budget < 0) return;
    let msg: C2S;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;
    try {
      if (club && pid) return club.handle(pid, msg);
      switch (msg.t) {
        case 'resume': {
          const p = ledger.playerByToken(String(msg.token));
          if (!p) return fail('That player key isn’t recognised on this server.', 'bad-token');
          club = runtime(p.club_code);
          pid = p.id;
          club.attach(pid, ws, String(msg.token));
          return;
        }
        case 'create': {
          const name = cleanName(msg.name, 18);
          const clubName = cleanName(msg.club, 32) || `${name}’s Club`;
          if (name.length < 2) return fail('Pick a name with at least 2 characters.');
          const c = ledger.createClub(clubName);
          const { player, token } = ledger.createPlayer(c.code, name, PALETTE[0], spawnFor(0));
          if (msg.team === 'red' || msg.team === 'blue') ledger.setTeam(player.id, msg.team);
          if (msg.avatar) ledger.setAvatar(player.id, msg.avatar);
          club = runtime(c.code);
          pid = player.id;
          club.attach(pid, ws, token);
          return;
        }
        case 'join': {
          const name = cleanName(msg.name, 18);
          const code = cleanName(msg.code, 8).toUpperCase();
          const c = ledger.club(code);
          if (!c) return fail('No club with that code. Check it with the friend who made it.', 'no-club');
          if (name.length < 2) return fail('Pick a name with at least 2 characters.');
          if (ledger.nameTaken(c.code, name)) return fail('Someone in this club already uses that name. If it’s you, use your player key.', 'name-taken');
          const count = ledger.playerCount(c.code);
          if (count >= LEAGUE.maxPlayersPerClub) return fail(`This club is full (${LEAGUE.maxPlayersPerClub} players).`, 'full');
          const { player, token } = ledger.createPlayer(c.code, name, PALETTE[count % PALETTE.length], spawnFor(count));
          if (msg.team === 'red' || msg.team === 'blue') ledger.setTeam(player.id, msg.team);
          if (msg.avatar) ledger.setAvatar(player.id, msg.avatar);
          club = runtime(c.code);
          pid = player.id;
          club.attach(pid, ws, token);
          return;
        }
        case 'ping':
          ws.send(JSON.stringify({ t: 'pong' }));
          return;
      }
    } catch (e) {
      console.error('message error', e);
      fail('Something went wrong on the server. Try again.');
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    if (club && pid) club.detach(pid, ws);
  });
});

// Keep connections alive through proxies (Render, etc.).
setInterval(() => {
  for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.ping();
}, 25_000);

server.listen(PORT, () => {
  console.log(`The Gambler’s League server on :${PORT} (db ${DB_PATH}${existsSync(STATIC) ? `, serving ${STATIC}` : ''})`);
});

const shutdown = () => {
  console.log('shutting down: voiding in-flight rounds');
  for (const c of clubs.values()) c.shutdown();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
