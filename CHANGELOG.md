# Changelog

Newest first. The website's Dev Notes read the top entries of this file
(`## version — Date · Title`, then top-level bullets).

## 0.13.0 — December 8, 2026 · Race to a Million

- **The season is now the Race to a Million.** The finish line was a billion, which the table limits made impossible: the biggest bet in the club is 10,000. Now the first player to a million chips gets the club-wide celebration, and the first team to a million combined (players plus teammates) wins the month. The highest net worth at month's end still takes the season.
- **New table: The Pit Blackjack** in the Rank 100 Pit (opens at a 100,000 net worth). Bets run 1,000 to 100,000 a hand, ten times High Limit, so the top of the climb has a real shot at the million. Black-marble emerald felt and a new dealer, Victor “Ace” Marchetti, with chips up to 100K. In a simulated month, the boldest players reach a million about twice as often as without it, still only a few percent.
- **New ranks, all reachable in a month:** Rookie, Regular (5,000), High Roller (25,000), Whale (100,000), Shark (250,000), Legend (500,000), Millionaire (1,000,000).
- New "Race to a Million" and "Millionaire" cutscene stamps in the same gold style, and every mention of the billion in the game now says a million.
- New announcer lines ("Team Red is worth a million!", "we have a millionaire on the floor!") are in the voice recorder; until they're recorded the announcer stays quiet on those two moments.

## 0.12.6 — December 8, 2026 · Never stuck after a table

- **Fixed: your player getting stuck after leaving a table.** Several things could stop you walking, and all are fixed:
  - **Snap-backs:** the server's copy of your position could fall behind (it refused steps that clipped a table corner), and the next floor update, sent whenever anyone joins, sits or stands, pulled you back and cancelled your walk. Your own walking now belongs to your device; the server only moves you when you sit down or stand up, and it takes a corner-clipping step as the nearest open tile instead of refusing it.
  - **Seat mix-ups:** the floor follows the server's latest word on whether you're seated, and if standing up gets no answer, it asks again every few seconds instead of waiting forever.
  - **Freezes:** an error in one frame of the floor is noted and skipped instead of stopping the floor until you reload.
  - **Typing check:** only a visible text box you're typing in pauses the floor, never a leftover slider or checkbox.
- **Your chips are always in view at a table:** a gold counter in every table's header shows the chips in your wallet, big and live, with what you have out on tables ("+250 in play") underneath. On a phone it shows just the number.
- **Report a problem** now includes the floor's state (where you are, your seat, and anything stopping a tap from walking), so if you ever get stuck, one report shows exactly why.

## 0.12.5 — December 7, 2026 · Every table on one screen

- **Fixed: walking away from a poker table mid-hand left you stuck.** The game held your seat until the whole hand finished, which with the bots thinking could take a minute or more, so your player wouldn't move. Now leaving folds your hand and you're free to walk straight away, like an online poker room. Chips already in the pot stay there, the rest of your stack comes with you, and the hand settles your bets when it ends. Sit back down at the same table before the hand is over and you get your seat back.

- **Opponents' cards you can actually read:** at the poker tables, the bots' and other players' face-up cards (stud upcards and showdown hands) are now bold white tiles with a big rank and suit, like **J♣**. Wild cards light up gold. A row of face-down cards shows as one small back with a count (×6) instead of a long row of backs. Your own cards stay full art in your strip.

- **Laptops and desktops:** every table now puts the felt on the left and everything you press in a column beside it: chips, bet buttons, Deal/Roll/Spin, Hit/Stand, the odds bar, your bets. The whole game fits on one screen without scrolling, even in a short laptop window (checked at 1190×665 and 1440×900 on all 17 tables). The side column scrolls on its own if it ever needs to, and keeps its place as the table updates.
- **Phones:** the go button (Spin, Roll, Shake, Deal, Draw, Play ticket) stays pinned to the bottom of the screen while you scroll the bets and boards. Roulette on a phone opens on the big number board instead of the tiny felt. In craps the bet buttons come first, with Roll pinned under them.
- **Roulette has a Spin button**, like the other shared tables: the ball goes as soon as everyone with a bet presses it, or when the clock runs out.
- **Fixed on iPad and other tablets:** the top of a table screen (its title and close button) could slide up under the browser's address bar. Sizes now use the visible screen height instead of the full screen behind the toolbars, and a sheet taller than the screen starts at the top instead of being centred off it.
- Blackjack's Hit/Stand/Double/Split sit two by two in the side column. Slots keep the cabinet big on the left, with the jackpot and Spin beside it.

## 0.12.4 — December 7, 2026 · Red Dog: Inside or Outside

- **Cleaner poker table, everything you need on one screen:**
  - Your cards now show in one place only: a strip right under the felt, with what your hand makes, whose turn it is, the wild cards, the hand to beat and the clock. They're gone from your seat plate and the felt. Tap cards there to draw, throw one away or flip.
  - The action buttons sit directly under that strip, and the felt is sized so it all fits without scrolling on desktop and phone. On desktop the raise controls take one row.
  - Opponents' face-up cards (stud upcards and showdown hands) are about 40% bigger. Their face-down cards stay small.
  - Hand history folds away under a tap. Table headers stay on one line, and the Leave button just says "Leave".

- **Craps odds are easy to find now.** Once your Pass, Don't Pass, Come or Don't Come bet has a point, a gold odds bar appears right above the Roll button. It shows what the odds pay at that point (true odds, no house edge), with **+chip** and **Max** (3×) buttons. Don't bets lay odds. Your odds chips sit on the felt beside the bet they back.

- **Red Dog plays the League house way now.** Two cards go up first. Then everyone bets **Inside** (the third card lands between them), **Outside** (it lands below or above them), or both, with big Inside and Outside buttons or the felt's own boxes. Press **Draw** when you're done (or wait for the clock), and the third card settles it.
  - A third card that matches either of the first two is on the post: every bet loses.
  - Pairs, back-to-back cards and a deuce with an ace are burned and redealt, so both bets are always possible.
  - Each button shows how many of the 13 ranks win it and what it pays this hand, from 11:1 (one rank) down to 1:4 (ten ranks). House edge about 2.5–7%.
  - The old ante, raise and three-of-a-kind rules are gone.
- New Red Dog dealer calls ("Spread of five. Inside or outside?", "Outside! Winner!", "On the post!") are in the voice recorder; until they're recorded the dealer stays quiet on those.

## 0.12.3 — December 7, 2026 · How to play, Deal and Spin, Don't Come

- **How to play on every table:** tap the gold ⓘ in a table's header, even mid-hand. You get a plain-language guide (what you're trying to do, how a round goes, a couple of tips), a hand-ranking chart for the card games, then the table's full rules and payouts. At Dealer's Choice it opens on the game being played, and you can tap any of the 14 games to learn it.
- **Go faster:** **Deal** at Baccarat and Red Dog, and **Spin** at the Big Six wheel, work like the craps Roll button. Bet, press it, and the round starts once everyone with a bet has pressed it. The clock still runs for anyone who doesn't.
- **Fixed:** the Sic Bo dice had no dots.
- **Fixed:** the slot reels stopped off the grid, with symbols cut off at the top and bottom of the windows. Each symbol now sits squarely in its window.
- **Fixed:** getting up from a table could drop you on top of another table or off the edge of the floor (Omaha Low, Hold'em, Follow the Queen and the Back Room tables). Now you stand on the open floor right in front of the table you left. Anyone saved on a bad spot gets moved onto open floor when they next load in.
- **Craps:** Don't Come checked against the rules round by round (2 or 3 wins, 12 pushes, 7 or 11 loses, then it travels to its number; a 7 wins with lay odds, and on the come-out its odds are off). On the felt, Don't Come chips now sit in the top strip of their number's box and Come chips at the bottom, so they don't cover each other or the ON puck.

## 0.12.2 — December 7, 2026 · Roll the dice, bigger cards

- **Roll button at craps** (and **Shake** at sic bo): bet, then press Roll and the dice go right away. With other players betting, they roll once everyone with a bet has pressed it. If nobody presses, the clock still rolls them as before. A player who walks away doesn't hold up the table.
- **Bigger cards at every table**:
  - Cards on the felt are about a third bigger than their printed spots. Each row spreads out from its middle so neighbouring cards keep a small gap instead of overlapping.
  - Your hand under the felt is bigger on desktop and phone: poker hands, the stud games, Pai Gow, Jacks or Better and blackjack.
  - Other players' cards on the poker seat plates are bigger too.

## 0.12.1 — December 7, 2026 · Walking away from a table

- **Fixed:** after leaving a table (or closing it while still seated), tapping the floor did nothing. Now tapping the floor or another table while you're seated stands you up and walks you there. In the middle of a hand, a message says you'll stand up when the hand ends, and you walk off as soon as it does. The walking keys stand you up too, and tapping your own table takes you back to it.

## 0.12.0 — December 7, 2026 · Luck, gear, milestones and Dominique

- **Luck is live.** At blackjack, every winning hand has a chance, equal to your Luck %, of a bonus worth 10% of your stake, paid by the house. Luck never changes the cards. It's capped at 15% and shown on every table's info card before you sit.
- **The Lucky Blackjack Outfit**, kept from season to season:
  - Lucky Cufflinks (play 50 blackjack hands), Silk Vest (win 25), Midnight Fedora (get 5 blackjacks) and the Ledger's Signet (beat Dominique);
  - +2 Luck each, and +4 more for the full set.
- **Milestones**: twelve goals, each worked out from what you've already played (your first round, 10 poker pots, 5 games at Dealer's Choice, a 5-win streak, a 25× hit, lending a teammate chips, a 10,000 bankroll, a season as champion or MVP, and the four outfit pieces). Each pays skill points.
- **Skill points** buy Luck training: +1 Luck for 1 point, then 2, then 3, up to +3.
- **Dominique "The Ledger" Kessler** holds court at High Limit Blackjack. Her table cuts everyone's Luck by 40% (+10 becomes +6). Win 10 hands there in one season to beat her and take her Signet. She introduces herself (her cutscene) the first time each season you look at her table.
- **Milestones & gear** in the menu: your outfit, your Luck and what it does, training, and every milestone with a progress bar. A milestone reached gets a toast and a badge sound, and the floor hears when someone earns a piece of the outfit.

## 0.11.0 — December 7, 2026 · Dealer’s Choice, the Back Room, season history and MVP

- **Dealer’s Choice** in the Live Poker Room, as you suggested: one table, fourteen games, and before every hand the player on the button picks one. Bots pick when they have the button; if your 15 seconds run out, last hand’s game plays again. The table switches to the felt of the game picked. Dealer: Carmela “Your Call” Russo.
- **Nine new games**, all at Dealer’s Choice:
  - **Pot-Limit Omaha** and **Big O** (five-card Omaha Hi-Lo), pot limit;
  - **Omaha Hi-Lo**, eight or better: every pot splits between the best high and the best low;
  - **Five-Card Draw**: one draw, where you tap up to three cards to throw away;
  - **Crazy Pineapple**: three cards; after the flop betting you tap the one to throw away;
  - **Double Board Hold’em**: two boards, half the pot on each;
  - **444**: four cards, every four wild, play any number of your own cards (your house rules);
  - **Seven-Card Stud**, classic, no wild cards;
  - **High Chicago (Black Mariah)**: stud where half the pot goes to the highest spade face down (your house rules).
  - Hold’em, Omaha Low, Follow the Queen, Baseball and Midnight Baseball are on the list too, and keep their own tables.
- **The Back Room**, a new corner of the floor below the poker room:
  - **Casino War** (Amina “Showdown” Diallo): one card against the dealer's. On a tie, go to war or surrender half. Optional 10:1 tie bet.
  - **Three Card Draw** (Kenta “Swap” Mori), our house game: Three Card Poker where you swap one card, then play or fold. The dealer swaps one too and needs Queen high. I simulated it to about a 1.6% house edge for a sharp player.
  - **Jacks or Better** video poker, full-pay 9/6: your own machine, one to five coins of 1–100 chips, tap to hold, one draw.
- **Season history**: a **History** tab on the leaderboard keeps every finished season. Each one shows the team result, champion and MVP, the final standings (with best streaks) and how each drafted teammate did. Every player card can switch to any past season to show their stats for that month and how it ended.
- **Split pots** show both halves at the table (who took the high and who took the low, the spade or each board) and call a scoop when one player wins both. Your hand shows both halves as the board comes.
- **Pot-limit betting**: the most you can bet is the pot, and the Pot button bets it.
- **Season MVP**: when a season ends, the player with the biggest bankroll on the winning team is the MVP. The month-end announcement names them and Past champions lists them.
- **For the beta:**
  - **Copy sign-in link** in the menu: open it on any phone or computer and you're signed in as yourself.
  - New players get a reminder to save their link, since browsers can clear saved logins.
  - **Report a problem** in the menu: write what happened and it sends a short report (your note, the version, your club and table, your device, recent errors) by text or email, or copies it.
- The new dealers use the poker voices you've already recorded, so there's nothing new to record.

## 0.10.0 — December 7, 2026 · Red Dog, teammates at the tables, dealers on the floor, hot streaks, voices

- **Red Dog** in the House Card Pit. One shared hand: ante, two cards, the dealer calls the spread, 10 seconds to raise, then the third card. Spread 1 pays 5:1, 2 pays 4:1, 3 pays 2:1, wider pays even; three of a kind 11:1. Dealer Nadia “Spread” Okonkwo.
- **Your teammates are on the floor:** every drafted teammate stands at the table you sent them to, in their team's shirt, walking happier or sadder with their bankroll.
- **Your teammates take the bot seats at live poker.** When a table needs bots, your team's drafted teammates sit in first, with their own bankroll and playing to their stats: a strong poker rating plays sharp, a lucky one plays wild. When they stand up, the result goes on their bankroll and the team's books. Teammates show their portrait at the table. The house regulars fill in if nobody's free.
- **Hot streaks:** win five table rounds in a row (and every five after) for the hot-streak cutscene in your team's colours; the floor hears about it too.
- **Teammates ask for loans** (Vegas Stakes style): a teammate running low comes to their team with a dialogue box (portrait, the line typing out, their voice). Lend 500 or 1,000 from your wallet and they pay it back with 10% on top once they're winning again; say no and they go to the house.
- **Dealers stand behind their tables** on the floor, using the same bodies as the players, in their portrait's uniform (ivory, black or gold), as a man or a woman to match their voice. The Meshy golfer dealer models didn't hold up, so they're out.
- **Voices are in:** all 622 lines in your 15 ElevenLabs voices, including Nadia's 17 Red Dog calls. Dealers call their games, the announcer covers the big moments, and teammates talk back.
- **Names are final**, as you asked: the 32 teammates, the dealers and the house poker regulars. The High Limit rival is now Dominique “The Ledger” Kessler; her name prints live on the intro.
- The Big Six on the floor is a flat table like the others (the wheel only appears, as a pop-up, when it spins).

## 0.9.1 — December 7, 2026 · Dealers

- **Your dealer portraits are in.** Every table's dealer has a face: on the table's info card, and as a badge in the corner of the game screen while you play.
  - Ivory jackets on the main floor, black in the poker room, gold for High Limit and the showier tables.
  - The five poker tables now have dealers too: Rosa “River” Quintero, Samira “Low Ball” Aziz, Ren “Follow” Ishida, Tasha “Nine Innings” Moore and Hector “Midnight” Alvarado.

## 0.9.0 — December 7, 2026 · The League and the Bingo Hall

- **The League: Red vs Blue, 8 a side.** Real players fill their team's spots; anyone on the team drafts the rest from the team's 16 teammates (the CD's portraits). The roster is set for the month. A real player joining a full team takes over the latest pick's spot, and that pick's results still count.
- **Teammates have stats:** a rating for live poker, blackjack, table cards, dice, wheels and slots & keno, a Luck rating, and the games they love (♥).
  - Send a teammate to a table and they play a session there every 15 minutes, from their own 1,000-chip season bankroll, whether or not anyone is online.
  - They face that table's house odds, shifted by their rating: a specialist edges past the house at their games, and a poker shark sent to roulette loses faster and plays fewer rounds. Luck adds a little edge and more swing. Real players always get standard odds.
  - The table menu shows each teammate's expected return at every table, so building the right team for the right tables matters.
  - A broke teammate borrows 1,000 from the house; anything still owed at month end comes off their team, like a player's loan.
- **Winning the month:** the first team whose combined net worth (players plus teammates) reaches a billion wins. If neither team gets there, the team that earned more that month wins. The month-end announcement names the winning team, and the League tab tracks the race live.
- **Voices, ready for your recordings:** a line bank of 565 lines (the house announcer, six dealer voices and eight teammate voices, cast from your 15 ElevenLabs voices) and a Mac recording script. Dealers call the game at the table you're watching (roulette numbers, the stickman, keno hits, bingo balls, the wheel), the announcer covers jackpots, the billion race and month end, and your teammates react to being drafted, moved and how their sessions go. There's a Voices slider in the menu; lines that aren't recorded yet are skipped.
- **Bingo Hall** in the Keno Lounge: 30 balls from 75 every 25 seconds, up to four cards a game, lines across, down and diagonal plus a four-corners bonus. Your first card is daubed on the felt.

## 0.8.0 — December 7, 2026 · The Dice Pit, Keno Lounge and Big Six

- **Craps** in the Dice Pit. One shared game: the dice roll every 12 seconds while anyone's at the table.
  - Pass, Don't Pass, Come and Don't Come, with up to 3× odds at true odds.
  - Place bets on 4–10, the Field, Big 6/8, hardways, and the centre bets (Any Seven, Any Craps, Yo, Aces, Midnight, Horn, C & E).
  - The point and its puck, a shooter who passes the dice on a seven-out, and a stickman's call for every roll.
  - Line and come bets ride from roll to roll until they win or lose; each one settles exactly once, on the roll that decides it.
- **Sic Bo** next door: three dice under the dome every 18 seconds. Small, Big, totals 4–17 (up to 60:1) and singles.
- **Keno Lounge**: 20 balls out of 80 every 25 seconds. Mark 1–10 numbers on the board or Quick pick; play up to five tickets a draw. The balls come out one at a time, and your hits light up as they land.
- **Big Six Money Wheel** at centre stage: a 54-segment wheel with a leather flapper, $1 to $20 and the GL special at 24:1, spinning every 18 seconds.
- **The wheels pop up for the spin.** Roulette and the Big Six no longer keep a wheel on the betting screen: it pops up over the table when betting closes, lands on the result with your win or loss, then closes itself after a few seconds (or tap to close). The felt and your chips get the whole screen while you bet.
- All four use the CD's felts from the tabletop pack. On phones each gets full-size bet buttons under the felt, and keno gets a big number grid.
- Player cards cover the new games: bets placed and won, favourite bet, most common roll or stop, best keno catch.

## 0.7.1 — December 7, 2026 · Music and sound

- **Your future bass soundtrack is in**, loudness-matched and streamed one track at a time:
  - Neon Jackpot on the title screen;
  - Detuned Dreams on the casino floor;
  - Tense Filtered Chords at the poker tables;
  - Bouncy Arcade Plucks on Slot Row;
  - High Limit Room at the High Limit and Rank 100 Pit tables.
- Tracks crossfade as you move between areas.
- **Cutscene music**: Championship Confetti for the champion; Red vs Blue for the rivalry scene and picking your side. Stings: Jackpot Fanfare, Massive Supersaw Drop (rank-ups, big hands, big slot wins) and Aww (house loan, debt hit), with the music dipping underneath.
- **Sound effects** from your ElevenLabs set (44 files, about 2 MB, loaded the first time each is needed, with alternate takes picked at random and slight pitch variation so repeats don't sound canned):
  - **Cards and chips**: shuffle and deal at each new hand; flips for the flop, turn, river, stud upcards and Midnight Baseball reveals; card toss on a fold; chips for calls, bets and raises, a big push for all-ins, and the pot sweep to the winner.
  - **House games**: chips when you bet; on a win, the chime and coins, or the token pour for 10× and up; the chip sweep on a push; silence on a loss. Blackjack deals and the dealer's flip; the roulette wheel spin and the ball dropping in.
  - **Slots**: the machine spins up, each reel thunks to a stop, then the chime and coins, the jackpot-win bells and the token pour for 10×+, or the alarm, crowd and token pour for the League Jackpot.
  - **Around the floor**:
    - a distant casino crowd loops under the music;
    - the crowd erupts when anyone hits big;
    - the badge is forged on rank-ups, room unlocks and the championship;
    - neon flickers on at Press Start and at season openers;
    - a soft rising tone tells you it's your turn at poker or blackjack;
    - a low buzz plays when an action is refused;
    - a soft click plays on every button.
    - footsteps on the carpet while you walk;
    - the floor murmur gives way to a quiet card room at the poker tables;
    - a clock ticks for your last five seconds to act at poker;
    - the rail groans when your all-in loses, and a sad womp plays when you bust out or a debt hits your team;
    - the velvet rope unhooks when High Limit or the Rank 100 Pit opens to you.
- **Sound controls**: a sound button in the top bar, plus music and effects sliders and Mute in the menu. Music pauses when you switch away from the app, and starts on your first tap, as browsers require.

## 0.7.0 — December 7, 2026 · Cutscenes

- **Cutscenes** from the creative director's art pack, built from its layers with fades, slides, drops, scale-ins, parallax drift, falling chips and live text. Tap, press any key or hit Skip to close.
  - **Season**:
    - the club opening when you start a club, and your team's banner when you join;
    - the Final Hour with a live countdown;
    - at month end: the champion (confetti in their team's colour), Red vs Blue, a debt hit if you still owed the house, and the new month's opener.
  - **Your moments**: rank-ups with your new badge, unlocking High Limit and the Rank 100 Pit, the house loan, a slot jackpot, a royal flush or five of a kind, a monster pot, and the first billion.
  - **Bots**: each poker regular introduces themselves on their card the first time they sit with you (never during your turn).
- Phone ready: in portrait the scene scales up over a blurred fill, with a readable caption and a big Skip button.
- Menu → Cutscenes turns them off, and replays any of them.
- Champions now carry their team, for the confetti colour.

## 0.6.0 — December 7, 2026 · Poker variants and League Slots

- **Four new poker tables** in a bigger Live Poker Room, built to the League's approved house rules:
  - **Omaha Low** (fixed limit 10/20): four cards, exactly two with three from the board. The lowest ace-to-five hand takes the whole pot, with no qualifier.
  - **Follow the Queen** (seven-card stud, fixed limit): queens are wild, and so is the rank of the next card dealt face up after a queen, until another queen changes it. The table shows what's wild right now.
  - **Baseball**: threes and nines are wild, and a four dealt face up earns a free card on the spot.
  - **Midnight Baseball**: all seven cards face down and nobody peeks. Flip until you beat the leader, then bet. Tap your next card or the Flip button.
  - Five of a kind beats a straight flush. Bots play every variant.
- **League Slots**: League Red and League Blue cabinets on a new Slot Row. Five reels, ten lines, Holo Wilds and GL Chip scatters, bets 10–200.
- **Running jackpot**: one club-wide jackpot grows by 2% of every spin and shows above both cabinets. Five Jackpot Crowns on a line win it — all of it on a 100+ bet. After a hit it restarts at 10,000, and everyone hears about it.
- Table screens no longer redraw when someone walks across the floor, so taps on Check, Call or Spin can't be lost mid-tap.
- Player cards get Slots stats, and third-street stats for the stud games.

## 0.5.0 — December 6, 2026 · Live No-Limit Hold'em

- **No-Limit Hold'em is open** in the Live Poker Room. Up to six players, blinds 5/10, and you sit down with 200–1,000 chips from your wallet. Two cards each, then the flop, turn and river. No-limit betting follows the real minimum-raise and short all-in rules, with side pots, split pots and the odd chip left of the button. No rake.
- **Poker bots on Team Red and Team Blue**: BOT regulars fill the table to four while you're playing and keep the teams balanced. A bot gives up its seat at the end of a hand when a friend sits down. Bots play a solid game with house chips, and anything you win from them counts.
- Your cards show big under the felt with the hand you've made. Raise presets (min, ½ pot, pot, all in) and a slider sit beside the hand history. You get 25 seconds to act: time out and you check, or fold to a bet.
- Hold'em gets its own section on player cards.
- The approved house rules for Omaha Low, Follow the Queen, Baseball and Midnight Baseball are saved, ready to build on the same engine.

## 0.4.0 — December 6, 2026 · Pick your player, wear your team, borrow freely

- **Pick your player**: choose from six people when you join, and change any time from the menu. Everyone sees who you picked walking the floor.
- **Team shirts**: your shirt is your side's colour, red or blue, on the floor and in the picker.
- **House loans, any time**: borrow 1,000 chips whenever you like, as often as you like, and busting fronts one automatically, so nobody is knocked out anymore. Loans count against your net worth. Anything still owed when the month ends comes off your team's all-time Red vs Blue total for good. The board shows what each side has written off.
- Player sprites load only when someone on the floor needs them, which keeps phones quick.

## 0.3.1 — December 6, 2026 · Your golfer walks the floor

- **Real player model**: every player on the floor is now the studio's Meshy golfer, animated with the Mixamo walk from ARENA 50 and turning in eight directions.
- **Walk with your fortunes**: the more you're up, the happier you walk. Under 500 chips, owing the house loan or out for the season is a sad, head-down shuffle. Around even is a normal walk, 2,000 and up is a happy bounce, and High Rollers (100K+) strut. Everyone sees your walk change as your chips do.
- Floor walking speed is a little calmer so the steps read naturally.

## 0.3.0 — December 6, 2026 · Red vs Blue and player cards

- **Red vs Blue**: every player picks Team Red or Team Blue when they join (current players are asked on their next visit), and the choice is locked. Net table results count for your side on an all-time board: your club, this season, and league-wide totals. Team colours show on the floor rings and name tags.
- **Player cards**: tap any name on the leaderboard (or My stats in the menu) for in-depth stats, this season or all-time. Overall rounds, wagered, net, return, win rate and biggest swings, then a section per game. Blackjack: blackjacks, busts, doubles and splits. Roulette: hit rate, straight-up hits and lucky number. Caribbean and Three Card: raise rate, folds, dealer no-qualifies, best hand and Pair Plus wins. Baccarat: spot mix, called-it-right rate and naturals. Pai Gow: win/push/lose split, house-way use and best high hand.

## 0.2.0 — December 6, 2026 · The house card pit, monthly seasons and the house loan

- **Caribbean Stud**: ante, then raise (2×) or fold against the dealer's up-card. Ace-King qualifies, and the raise pays up to 100:1 for a royal flush.
- **Three Card Poker**: Ante and Play, an ante bonus, and the Pair Plus side bet (up to 40:1), which is settled even if you fold.
- **Punto Banco (baccarat)**: one shared coup every 20 seconds, the standard third-card rules, banker commission, Tie 8:1 and a bead road.
- **Pai Gow Poker**: seven cards with a joker, set into a high hand and a low hand at your own pace. Tap to swap cards, see a live foul check, or use the house way.
- **Monthly seasons**: each season is one calendar month, twelve a year. The highest net worth at month end is champion. Standings and past champions are kept, and everyone restarts at 1,000 chips. Reaching a billion is a club-wide feat.
- **House loan**: your first bust of a season fronts you 1,000 chips instead of ending your run. Repay it from the menu before the month ends; a loan still owed then is marked defaulted. Rank, rooms and the leaderboard use net worth, so you can't borrow your way up.
- **Avatars**: real little people with walking legs and arms, faces, hairstyles, suits or dresses (your colour on the tie), and a range of skin tones.
- **Table info**: Sit down, Join table and Watch now sit at the top.

## 0.1.2 — December 6, 2026 · Floor and button polish

- **Big Six Money Wheel**: rebuilt at about half the size. It stands behind its betting mat in league colours, with two gold jackpot segments.
- **Buttons**: main buttons on the website and in the game are now electric blue with a red border.
- **Join screen**: fixed the Club name box showing on the Join a club tab.

## 0.1.1 — December 6, 2026 · Championship felts and the High Roller collection

- **Championship felts**: every table now uses the new Championship Blue, Black and Red tabletops, with neon red and blue rails and the GL mark in the felt.
- **High Roller collection**: three premium finishes, Champagne Gold, Black Marble on emerald felt and Black Marble on charcoal felt. High Limit Blackjack now plays on Champagne Gold.
- **New craps layout**: the half-table casino tub with Place numbers, the Field, Big 6 and 8, and separate hardways, horn and proposition bets, in every finish.
- **Finish picker**: Championship finishes are open to everyone. The High Roller finishes unlock at the room limits: Champagne Gold at a 10,000 bankroll and Black Marble at 100,000. Like room access, a finish locks again if your bankroll drops below its limit.

## 0.1.0 — December 6, 2026 · First playable slice

- **Title screen**: the approved Neon Championship art, with a real Press Start control that works with Enter, Space, a click or a tap.
- **Private clubs**: start a club, share its six-letter code, and up to eight friends join. Your player key keeps your identity across reconnects and devices.
- **The casino floor**: a shared isometric floor with the House Card Pit, High Limit Rail, Live Poker Room, Wheel Floor, Dice Pit, Keno Lounge, Big Six Money Wheel and the locked Rank 100 Pit. Walk with WASD, the arrow keys or a tap, and see friends walking and seated.
- **Blackjack**: a full NPC-dealt round on your tabletop art. Six-deck shoe, 3:2 blackjack, dealer stands on 17, double and split, and 20-second decision timers. Up to five friends share a dealer.
- **Roulette**: a single-zero wheel with shared timed spins for everyone at the table. Every inside and outside bet is played on the felt layout, with a large touch board on phones.
- **Race to a Billion**: everyone starts at 1,000 chips. Bankroll ranks, a 10,000-chip High Limit room gate, a top-ten leaderboard, spectator mode at zero, and a once-only billion-chip finish.
- **Chip ledger**: every wager, payout and refund is atomic and settles exactly once. Rounds left open by a server restart are refunded.
- **Mobile**: readable cards, ranks and wagers on iPhone and iPad, with 44-pixel-plus touch targets.
- **Tabletops**: all 33 tabletop layouts in blue, black and red felt. Players can switch felts in the menu.
