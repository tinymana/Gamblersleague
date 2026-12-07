# The Gambler’s League tabletops

Copy this folder into the public game assets and load `manifest.json` from that folder. Each layout has a stable slug, game family, transparent 1440 × 900 PNG, and named placement anchors. The view is directly overhead for the seated gameplay screen. Scale from the 1440 × 900 coordinate space and keep the same aspect ratio for both art and UI.

## Table art in the game

- Use `tables[tableSlug].image` relative to the manifest. Render cards, chips, dice, payouts, timers, dealer prompts, player labels, and animations above the PNG.
- Use the manifest rectangles and circle centers to align overlays. Coordinates begin at the top-left. These describe the artwork and placement positions. The game determines clickable actions, legal wagers, and dynamic player state. For narrow phones, use a separate compact control strip or zoomable table rather than shrinking tiny hit targets.
- Put the currently enabled version of each game in your table registry. The pack includes art for planned house variants and candidates as well as the opening floor.
- For poker, use seat anchors for avatars, chip counts, and public stud cards. The local-hand strip holds the player’s own cards. For multi-round house results, draw occupied dealer and player hands above their corresponding zones.
- Roulette uses 0–36 with a single zero. Its numbered rectangles are exact whole-number anchors. Derive chip positions for split, street, corner, and line wagers from the board geometry. Column IDs follow the lowest numbered member of each column.
- Craps follows the current league brief’s Pass, Don’t Pass, Come, Don’t Come, and odds scope. Point numbers are track positions. Show the odds action beside the active wager in the game UI.
- The Big Six art is a betting mat. Treat the Special spot as the reserved house-configured option. Render the spinning wheel separately. Load the actual paytables for Big Six, Red Dog, Keno, Sic Bo, and video poker from game configuration.
- Sic Bo art supplies Small, Big, totals, and single-face spots. Use the blank mats for additional fields as rules are set. Populate Bingo’s card dynamically and preserve the center free cell.
- Three blank GL felts are supplied for custom overlays. Slots are outside the current layout pack.

The single-zero roulette grid and outside-bet grouping were checked against Queensland’s Casino Gaming Rule, Schedule 7, diagrams 7.4 and 7.7. The remaining layouts are designed for the league’s browser interface and its game-specific UI.
