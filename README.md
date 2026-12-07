# The Gambler’s League

A web-first multiplayer casino RPG for a private group of up to eight friends. **Season 1: Race to a Billion.** Everyone starts with 1,000 chips. Walk a shared isometric casino floor, sit at real tables, climb bankroll ranks, and be the first to hold 1,000,000,000 chips. Hit zero and your run is over.

All chips are fictional and earned only by playing. There are no purchases, no cash value, no cash-outs and no real-money wagering. Dollar signs on chip art are display labels.

A Tiny Mana Studios game.

## Status (0.2.0)

| Area | State |
| --- | --- |
| Title screen | Approved Neon Championship art. Press Start works with Enter, Space, click or tap. |
| Clubs and identity | Create a club or join one by its six-letter code (max 8 players). The player key is stored on the device; reconnects and other devices resume the same player. |
| Casino floor | Shared isometric floor (Phaser): walk with WASD, arrows, click or tap. Friends walk and sit at seats. Live tables glow and show a LIVE badge. Tabletop art is projected onto each table. |
| Blackjack | Playable. 5 seats share an NPC dealer. Six decks, S17, 3:2, double, one split, 20 s timers. Two tables: House Blackjack (5–500) and High Limit (100–10,000, needs a 10,000 bankroll). |
| Roulette | Playable. Single zero, shared timed spins, every inside and outside bet, played on the felt art. Phones get a large touch board. |
| House card pit | Playable: Caribbean Stud, Three Card Poker, Punto Banco (shared timed coups) and Pai Gow Poker (your own hand vs the house, joker, house way). |
| Seasons | One calendar month each (America/Los_Angeles). The highest net worth at month end is champion; standings are recorded and everyone resets to 1,000. The first to a billion is a club-wide feat. |
| Red vs Blue | Players pick a locked side at join. Settled wagers are tagged with the team, and net results feed an all-time board (club, season, league-wide). |
| Player cards | Per-game analytics from per-wager details recorded at settlement (`server/src/stats.ts`), this season or all-time. |
| House loan | First bust of a season fronts 1,000 chips; repay from the menu; still owed at month end = defaulted. A second bust = spectator until next month. Net worth (chips − loan) drives rank, rooms and the leaderboard. |
| Tables | Blackjack, roulette, the House Card Pit, craps, sic bo, keno, bingo, Big Six, Red Dog, slots, live poker (five one-game tables and Dealer’s Choice with 14 games) and the Back Room (Casino War, Three Card Draw, Jacks or Better). |
| League Play | The League (8 a side with drafted teammates), Luck and the Lucky Blackjack Outfit, milestones and skill points, Dominique’s table, season history and the season MVP. |

**Not built yet:** blackjack insurance and surrender, and more gear sets. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Run it locally

Requires Node 22.13 or newer (the server uses the built-in `node:sqlite`).

```bash
npm install
npm run dev          # server on :8787 + client on http://localhost:5173 (hot reload)
```

Open two browser windows (or a normal and a private window) to play as two friends.

Single-process mode, as on a host:

```bash
npm run build && npm start      # serves the built client and the WebSocket on http://localhost:8787
```

| Command | What it does |
| --- | --- |
| `npm test` | Rule and ledger tests (blackjack totals, pushes, payouts; roulette bets and payouts; double-spend, once-only settlement, restart refunds, elimination, billion finish) |
| `npm run typecheck` | TypeScript check for shared, server and client |
| `npm run e2e` | Two desktop browser sessions + an iPhone viewport against a fresh server, with screenshots (needs `npm run build` and Chrome; `CHROME_PATH` to override) |
| `npm run site` | Builds the website into `_site/` with the game under `play/` |
| `npm run site:serve` | Serves `_site/` on http://localhost:4180 |

## Configuration

Server environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | HTTP + WebSocket port (WebSocket path `/ws`) |
| `GL_DB` | `data/league.db` | SQLite file. Needs persistent storage. |
| `GL_STATIC` | `client/dist` | Built client to serve, if present |
| `GL_ALLOWED_ORIGINS` | *(all)* | Comma-separated origins allowed to open a WebSocket |

Client: the server address resolves as `?server=` in the URL (remembered), then `VITE_SERVER_URL` at build time, then the same origin. Game tuning lives in [`shared/src/config.ts`](shared/src/config.ts): starting bankroll, goal, ranks, room thresholds, tables, stakes, dealers, felts and timers.

## Deploy

- **Website and game**: GitHub Pages via `.github/workflows/pages.yml` (Settings → Pages → Source: GitHub Actions). Live at https://tinymana.github.io/Gamblersleague/ with the game at `/play/`. The game connects to `LEAGUE_SERVER` in `client/src/net.ts` (https://gamblers-league.onrender.com). A `GL_SERVER_URL` repository variable overrides it at build time. Optional `GL_CNAME` sets a custom domain.
- **Multiplayer server**: live on Render at https://gamblers-league.onrender.com (`/health` reports status), deployed from `render.yaml` (plan `0.5c-512mb` + 1 GB disk at `/var/data`). Render redeploys on every push to `main`; rounds in flight during a deploy are refunded. Opening the Render URL directly also serves the game.

## Project layout

```
shared/src   Rules and data shared by server and client: cards, chips, blackjack, roulette,
             floor layout, league config, WebSocket protocol
server/src   Authoritative server: clubs, identity, ledger (SQLite), blackjack + roulette tables
client/src   Title, join, Phaser floor, HUD, table panels (DOM over the tabletop art)
client/public/assets/pack        Cards + chips asset pack (manifest-driven)
client/public/assets/tabletops   Tabletops: Championship blue/black/red + High Roller gold/marble finishes (WebP, manifest-driven)
site/        Public landing page and dev notes (built from CHANGELOG.md)
tools/       Dev runner, e2e test, site builder, tabletop converter
docs/        Architecture, rules, roadmap, asset notes
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how state, privacy and the ledger work, and [docs/ASSETS.md](docs/ASSETS.md) for where art goes.
