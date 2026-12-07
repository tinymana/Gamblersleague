# Architecture

## The server is the source of truth

The Node server (`server/src`) owns identities, seating, turn order, timers, shuffles, hidden cards, spins, legal wagers, outcomes and every chip balance. The browser renders state and sends intents (`bj.bet`, `bj.act`, `rl.bet`, `move` …). It never decides an outcome.

- **Privacy.** Each player receives public table state plus their own private data. The blackjack dealer's hole card is sent as `{ hidden: true }` until the dealer reveals it. The shoe is never sent. Roulette bet lists are per recipient (`myBets`). Other players only see totals.
- **Shuffles and spins** use `crypto.randomInt`. Rule engines take an injected RNG or card source, so tests are deterministic.
- **Rule engines are separate from rendering.** `shared/src/blackjack.ts` and `shared/src/roulette.ts` are pure. `server/src/tables/*` wrap them with seats, timers and the ledger. A new game adds an engine in `shared/` and a table runtime in `server/src/tables/` with the same shape: `view(playerId)`, `summary()`, `shutdown()`, and settlement through the ledger.

## Chip ledger (`server/src/ledger.ts`)

SQLite tables: `clubs`, `players` (`wallet` has `CHECK (wallet >= 0)`), `rounds`, `wagers` and an append-only `ledger`.

- **Bankroll = wallet + open wagers.** A chip is either in the wallet or in exactly one open wager, so nothing is counted twice. Blackjack has no separate table stack yet. Bets come straight from the wallet. Poker buy-ins will add a `stacks` concept on the same rule.
- **No double spend.** Debits are a conditional `UPDATE … SET wallet = wallet - ? WHERE wallet >= ?` inside `BEGIN IMMEDIATE`. The DB check constraint is a second guard.
- **Settle once.** `settleRound` first claims the round (`UPDATE rounds SET status='settled' WHERE status='open'`). A retry or duplicate timer finds nothing to claim. Each payout ledger row has a unique idempotency key (`payout:<wagerId>`).
- **Restart recovery.** On startup, any round still `open` is voided and its wagers refunded. A graceful shutdown (SIGTERM) does the same for rounds in flight.
- **Elimination** runs after settlement. A player is out (spectator) only when the wallet is 0 **and** nothing is in play.
- **The billion finish** is recorded with `UPDATE clubs SET winner_id = ? WHERE winner_id IS NULL`, inside the settlement transaction, so it is recorded once per club season.

## Reconnects

The player key (random 24 bytes, stored hashed) lives in `localStorage` per server URL. The socket reconnects with backoff and sends `resume`. The server re-sends the welcome and, if the player is seated, the live table view. A turn that times out while someone is away auto-stands. A newer connection replaces an older one for the same player.

## Rooms and ranks

`LEAGUE.ranks` and `LEAGUE.rooms` in `shared/src/config.ts` are data. Sitting or betting checks the room's `minBankroll`. A player who drops below it is unseated after the round. Gear will be kept: room access is the only thing lost.

## Client

- `client/src/main.ts`: title → join/resume → floor.
- `client/src/floor/FloorScene.ts`: Phaser isometric floor. Tabletop art is laid flat with a 45° rotation inside a container squashed to half height, which is exactly the tile projection.
- `client/src/panels/panels.ts`: DOM panels over the 1440×900 tabletop art, using the manifest anchors (`zoneBox`/`zoneCenter`). On phones the felt stays visible, and play moves to a large strip: your own hand at 64 px cards for blackjack, and a 3-column touch board for roulette.
- Controls are labelled buttons with text (Hit / Stand / Double / Split, keyboard H/S/D/P), so nothing depends on colour alone.
