# Roadmap

Milestones from the build prompt. Each ships playable end to end before the next starts.

## 1. First playable slice — shipped (0.1.0)

Title screen, club join and reconnect, the shared floor, a persistent bankroll, a complete NPC blackjack round, shared roulette spins, and the supplied cards, chips and tabletops at the tables. Also pulled forward: the leaderboard, rank and room gates, and the zero-bankroll spectator flow, which fell out of the ledger work.

## 2. House card pit, seasons and the loan — shipped (0.2.0)

Caribbean Stud, Three Card Poker, Punto Banco and Pai Gow Poker; monthly seasons with recorded standings and resets; the house loan; person-like avatars.

## 3. Dice, keno and the wheel — next

Craps (Pass, Don't Pass, Come, Don't Come, odds; point, shooter and wagers persisted), keno (shared timed draws, individual tickets) and the Big Six Money Wheel as a scheduled lobby event.

## 4. League play

- Live No-Limit Hold'em: fictional-chip buy-ins (a table-stack concept on top of the wallet, counted once in the bankroll), standard streets, side pots and split pots, and showdown privacy.
- Poker bots: each bot is Team Red or Team Blue. At the start of a season each player picks bot teammates, who hold seats at the poker tables until real people replace them. Bots buy in with house chips and stay off the leaderboards. They play a solid, tight-aggressive style, so they aren't a chip farm. Each is tagged BOT, and a bot stands up at the end of a hand when a person wants its seat. Open: should winnings against bots count fully, or be capped per day?
- One earnable blackjack outfit (individual pieces + set bonus) with its visible Luck effect. Luck changes only the chance of a small bonus on a winning house hand. It is capped and disclosed, and the effective bonus shows before you sit (`LEAGUE.luck`).
- Vera "The Ledger" Vale: a higher-stakes blackjack rival who suppresses Luck (for example +10 → +6 percentage points).
- Milestones, NPC rival challenges and skill points.

## 5. Expand

Pot-Limit Omaha High, Omaha Hi-Lo 8, Seven-Card Stud, Five-Card Draw, High Chicago, Black Mariah, Crazy Pineapple and 444. Red Dog, Three Card Draw and Jacks or Better. Omaha Low, Follow the Queen, Baseball and Midnight Baseball are approved; their house rules are in [POKER_VARIANTS_SPEC.md](POKER_VARIANTS_SPEC.md) and they build on the live poker engine.

## Open questions for the creative director

- **Server hosting**: the league needs one always-on Node instance with a persistent disk (see the README's Deploy section).
- **Season reset**: what carries over between seasons (gear? titles?).
