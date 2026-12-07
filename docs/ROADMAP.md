# Roadmap

Milestones from the build prompt. Each ships playable end to end before the next starts.

## 1. First playable slice — shipped (0.1.0)

Title screen, club join and reconnect, the shared floor, a persistent bankroll, a complete NPC blackjack round, shared roulette spins, and the supplied cards, chips and tabletops at the tables. Also pulled forward: the leaderboard, rank and room gates, and the zero-bankroll spectator flow, which fell out of the ledger work.

## 2. House card pit, seasons and the loan — shipped (0.2.0)

Caribbean Stud, Three Card Poker, Punto Banco and Pai Gow Poker; monthly seasons with recorded standings and resets; the house loan; person-like avatars.

## 3. Dice, keno and the wheel — shipped in 0.8.0

Craps (Pass, Don't Pass, Come, Don't Come, 3× odds, place bets, Field, hardways and the centre bets; point, puck and shooter; riding bets are carried roll to roll in the ledger and settle once), Sic Bo, keno (shared timed draws, up to five tickets) and the Big Six Money Wheel. Big Six runs as a regular shared table every 18 seconds rather than a scheduled lobby event, so it's always there to play (the CD can still make it an event). Bingo shipped in 0.9.0, Red Dog in 0.10.0. Next on the house side: Casino War, Three Card Draw and Jacks or Better, which also have felts in the pack.

## 4. League play

- The League — **shipped in 0.9.0**: Red vs Blue, 8 a side. Real players plus teammates drafted from each team's 16 (CD portraits; names made up and final, per the CD, Dec 7 2026). Teammates have a rating per game family, Luck and favourite games; assigned to a table, they play a session every 15 minutes from a 1,000-chip season bankroll, at the table's house odds shifted by their rating (CD decisions, Dec 7 2026: assigned-table play; stats shift luck-game results a little; any team member drafts and assigns; the first team worth a billion combined wins the month, otherwise the bigger earner). Dealer portraits shipped in 0.9.1; teammates on the floor, teammates in the poker bot seats, loans to teammates and hot streaks in 0.10.0. Dealer's Choice shipped in 0.11.0 (CD, Dec 7: one table where the button picks, rather than a table per game): Pot-Limit Omaha, Omaha Hi-Lo 8, Big O, Five-Card Draw, Crazy Pineapple, Double Board Hold'em, 444 and Seven-Card Stud, plus High Chicago, which is the CD's Black Mariah (house rules, Dec 7). Season MVP shipped in 0.11.0: the biggest bankroll on the winning team (CD, Dec 7).

- Live No-Limit Hold'em — **shipped in 0.5.0**: buy-ins from the wallet, standard streets, no-limit betting with the minimum-raise and short all-in rules, side pots and split pots, showdown privacy, a 25-second action timer, and house bots on Team Red and Team Blue. Chips won from bots count (creative director, Dec 6 2026).
- Poker bots — shipped in 0.5.0: six regulars (Rocco, Dee, Jojo, Lou, Mira and Sal; final, per the CD, Dec 7 2026) split between Red and Blue. They fill tables to four while a person is seated, keep the teams balanced, and give their seat up at the end of a hand. Bots play with house chips and stay off the leaderboards. Next: each player picks bot teammates at the start of a season, who hold seats until real people replace them.
- One earnable blackjack outfit (individual pieces + set bonus) with its visible Luck effect. Luck changes only the chance of a small bonus on a winning house hand. It is capped and disclosed, and the effective bonus shows before you sit (`LEAGUE.luck`).
- Dominique “The Ledger” Kessler: a higher-stakes blackjack rival who suppresses Luck (for example +10 → +6 percentage points).
- Milestones, NPC rival challenges and skill points.

## 5. Expand

Casino War, Three Card Draw (the League's house variant, simulated to about 1.6% with good play) and Jacks or Better (9/6) shipped in 0.11.0 in the new Back Room. Season history (every season's results, standings and teammates; player cards per past season) shipped in 0.11.0 (CD, Dec 7). Luck and gear (the Lucky Blackjack Outfit), milestones with skill points (Luck training), and Dominique at High Limit Blackjack shipped in 0.12.0: everything the CD listed for the player beta (Dec 7). The poker room is complete with Dealer's Choice (0.11.0); Red Dog shipped in 0.10.0. Omaha Low, Follow the Queen, Baseball and Midnight Baseball shipped in 0.6.0, to the house rules in [POKER_VARIANTS_SPEC.md](POKER_VARIANTS_SPEC.md). Omaha Hi-Lo 8-or-better has its own table since 0.11.0, and its no-low case is covered in shared/test/pokerGames.test.ts. League slots (Red and Blue cabinets, a running club jackpot) also shipped in 0.6.0. Cutscenes shipped in 0.7.0. Tabled by the creative director (Dec 7): Team Timeout (benching a cold teammate). Next: sound (Suno music in a future bass style, ElevenLabs effects), a win-streak tracker for the hot-streak scene, then the remaining house games (craps, sic bo, keno and Big Six shipped in 0.8.0; Red Dog and bingo are next).

## Player beta

The CD wants everything on the list in the beta (Dec 7): Luck and gear, Dominique, milestones, Casino War, Three Card Draw and Jacks or Better. In 0.11.0 for the beta: a sign-in link in the menu (accounts can move between devices), a reminder to save it, and Report a problem (a report by text or email, nothing stored on a server).

## Open questions for the creative director

- **Server hosting**: the league needs one always-on Node instance with a persistent disk (see the README's Deploy section).
- **Season reset**: what carries over between seasons (gear? titles?).
