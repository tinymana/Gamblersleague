# Assets

| Asset | Location | Source |
| --- | --- | --- |
| Title art (Neon Championship) | `client/public/assets/title.png` | Approved master reference, 1672×941 |
| Cards (52 + GL back, 320×448) and chips (18, 256×256, $1–$500M) | `client/public/assets/pack/` with `manifest.json` | Custom card and chip asset pack. The integration guide is in `docs/asset-pack/` |
| Tabletops (33 layouts × 6 finishes, 1440×900) | `client/public/assets/tabletops/<finish>/` with `manifest.json` | Championship Blue/Black/Red and High Roller Gold, Marble (emerald) and Marble (charcoal) packs, converted to WebP by `tools/convert_tabletops.py`. The guide and a collection sheet are in `docs/asset-pack/` |
| Studio wordmark | `site/img/tinymana-wordmark.png` | Official Tiny Mana Studios logo |

## Rules the code follows

- Cards are looked up by manifest key (`Q_hearts`). Hidden cards use `cardBack` and are announced as "Face-down card". Visible cards are announced by rank and suit.
- Chips are looked up by integer value (`chips["500000000"]`). Arbitrary amounts are composed greedily from the 1–5–10 ladder (`composeStack`), and the exact total always shows next to the stack.
- Tabletop overlays use the manifest anchors in the 1440×900 space. All six finishes share coordinates, so the finish can change without moving anything. Each table's default felt is `TableDef.felt` in `shared/src/config.ts`, and players can override it in the menu.
- Aspect ratios are preserved everywhere (`aspect-ratio` in CSS, uniform scaling in Phaser).
- If the asset pack is missing, cards fall back to same-ratio placeholders, and tables are drawn with Phaser graphics.

## Updating tabletops

```bash
python3 -I tools/convert_tabletops.py blue=<Championship Blue> black=<Championship Black> red=<Championship Red> \
  gold=<High Roller Gold> marble=<High Roller Marble> marble-charcoal=<High Roller Marble 2> client/public/assets/tabletops
```

The Championship packs (Dec 6) still contain the old craps layout. Before converting, the corrected half-table craps PNGs (supplied separately as `Gamblers_League_Craps_<Color>.png`) replace each Championship `tables/craps.png`, and that manifest's `craps.zones` are copied from a High Roller manifest. The canvas and coordinates are identical (checked by overlaying the zones on the art). Craps zones include polygons (`pass`, `big_6`, `big_8`) with an `anchor` for chip placement, and `zoneCenter`/`zoneBox` in `client/src/tabletops.ts` handle them.

Jokers for Pai Gow are not in the card pack yet. They'll be separate assets when Pai Gow is built.

## Player avatars

Floor avatars are baked sprite sheets, not live 3D. There are six people, `woman-1`, `woman-2` and `man-1` to `man-4`. They come from the studio's Meshy exports, optimised to about 1.2 MB each in `art/models/` with gltf-transform (1024 px WebP textures).

`tools/avatars/bake.mjs` fits a Mixamo skeleton from the walk clip to the T-pose mesh and skins it automatically. For every walk mood it renders 8 directions (S SE E NE N NW W SW) × 12 walk frames plus an idle frame, at the floor's 30° isometric angle. Each mood comes in a red and a blue team shirt, recoloured in the shader between waist and collar so socks and shoes stay white, plus a white walk for players with no team yet. It also renders a portrait for the picker.

```
node tools/avatars/bake.mjs man-1 art/models/man-1.glb mx_Idle \
  walk=Walking happy=Happy_Walk sad=Sad_Walk strut=Strut_Walking
node tools/avatars/bake.mjs man-1 art/models/man-1.glb mx_Idle walk=Walking --check
```

- Clips live in `art/animations/` and are all standard Mixamo (65 bones). Root motion is removed when baking.
- Sheets go to `client/public/assets/avatars/<id>/<team>-<mood>.webp`, along with `portrait-<team>.webp`. Their sizes and strides go to `client/src/floor/avatarSheets.json`. The list of people players can pick is `shared/src/avatars.ts`.
- Moods map to net worth in `shared/src/mood.ts`.
- Unused clips are kept for later: Walking_1, Walking_2, Standard_Walk, Walking_Backwards, Walking_Turn_180 and Start_Walking.

## Slots

The creative director's Red/Blue Slot UI Pack is kept whole in `art/slots/` (CLAUDE_INTEGRATION.md, manifest.json, cabinets, symbols).

- Web copies are in `client/public/assets/slots/`:
  - symbols as 256 px WebP;
  - both cabinets at full size, plus a 360 px floor version each.
- The cabinet geometry (reel cell edges, readouts and buttons, in source pixels) is copied into `client/src/slotCabinets.json`. The slot screen scales everything together from it.
- Reel strips, paylines, the paytable and jackpot rules live in `shared/src/slots.ts`.
- `shared/test/slots.test.ts` measures the return over a million spins. Currently about 93% before the 2% jackpot slice, with the jackpot hitting about 1 in 27,000 spins.

## Cutscenes

The creative director's Cutscene Art Pack has 19 scenes of layered PNGs, with a manifest and CLAUDE_INTEGRATION.md. It's kept outside git because the source is 72 MB; the web copies are in `client/public/assets/cutscenes/`.

- Every layer is resized by two thirds (a 1280×720 stage) and saved as WebP, 4.1 MB in total.
- `manifest.json` there is the pack's manifest with `.webp` paths. Rects stay in 1920×1080 stage units.
- `client/src/cutscenes.ts` plays a scene from its id and state: team, rank, bot card, live text, caption.
- `client/src/cutsceneTriggers.ts` decides when scenes play.
- Bot cards map to the regulars in `shared/src/pokerBot.ts` (`card`):

  | Card | Bot |
  |---|---|
  | red-careful | Rocco |
  | red-knowing | Mira |
  | red-wild | Jojo |
  | blue-relaxed | Lou |
  | blue-sharp | Dee |
  | blue-patient | Sal |

- Not wired yet:
  - hot-streak, which needs server-side win streaks;
  - rival-intro, which waits for the High Limit rival's table (Dominique “The Ledger” Kessler; her name prints live, the CD's baked title was dropped).
  Both can be replayed from the menu.

## Music

The creative director's Suno tracks (future bass) are loudness-normalised with ffmpeg: −16 to −17 LUFS for loops, −14 to −15 for stingers and scene music. They're saved as 128 kbps MP3 in `client/public/assets/audio/music/`.

| File | Track |
|---|---|
| title | Neon Jackpot |
| floor | Detuned Dreams |
| poker | Tense Filtered Chords |
| slots | Bouncy Arcade Plucks |
| high-limit | High Limit Room |
| red-vs-blue | Red vs Blue |
| champion | Championship Confetti |
| sting-jackpot | Jackpot Fanfare |
| sting-big-win | Massive Supersaw Drop |
| sting-aww | Aww |

`client/src/audio.ts` plays them through Web Audio gain nodes, because iOS ignores media element volume. Sound effects from ElevenLabs will go on the same stings bus.

## Sound effects

The creative director's ElevenLabs effects have leading silence trimmed. They're loudness-normalised (−18 to −26 LUFS by role), trimmed and faded where the take ran long, and saved as 96 kbps MP3 in `client/public/assets/audio/sfx/` as `<name>-<take>.mp3`. `audio.sfx(name)` picks a take at random.

| Name | Takes | Source prompt | Plays on |
|---|---|---|---|
| card-deal | 4 | card deal | each card dealt |
| card-flip | 2 | card flip | board cards, reveals, dealer's hole card |
| card-fold | 1 | fold toss | folds |
| card-shuffle | 1 | riffle shuffle | each new poker hand |
| chip-single, chip-stack, chip-big-push, chip-collect | 1 each | chips | calls/bets, raises, all-ins, pots and pushes |
| coins | 4 | coins (trimmed to 2.8 s) | wins |
| coin-pour | 1 | hundreds of metal tokens | wins of 10× and up, jackpots |
| slot-spin, reel-stop | 1 each | futuristic slot / reel stop | spin, each reel landing |
| slot-win | 3 | casino jackpot win (5.5 s) | slot wins of 10× and up |
| jackpot-alarm | 1 | casino jackpot alarm (7 s) | the League Jackpot |
| win-chime | 3 | bright arcade chime | wins |
| crowd | 4 | casino crowd erupting (6.5 s) | big hits on the floor, champion |
| badge | 1 | metal badge forged (5 s) | rank-ups, unlocks, champion |
| neon | 4 | neon tubes flickering (4 s) | Press Start, openers, unlocks |
| rise | 3 | gentle rising synth | your turn |
| buzz | 2 | muted low digital buzz | refused actions |
| tap | 1 | soft glassy click (take 4 was near-silent, left out) | buttons |
| roulette-spin, roulette-drop | 1 each | wheel spin, ball bouncing | roulette |
| tick | 1 | quiet clock tick | your last five seconds to act at poker |
| groan | 4 | small crowd groaning (3.5 s) | your all-in loses, busting out, debt hit |
| womp | 1 | plaque slid + sad womp (3.5 s) | busting out, debt hit |
| rope | 1 | velvet rope unhooked | High Limit and Rank 100 Pit unlocks |
| steps | 4 | footsteps on carpet, each made into a 6.5 s loop | while your avatar walks |
| ambience-poker | — | quiet card room, take 4, seamless 28 s loop | at the poker tables, instead of the floor loop |
| ambience-floor | — | distant busy casino, take 4, made into a seamless 28 s loop | under the music, on the effects volume |

## Teammate portraits

The CD's 32 league teammate portraits (16 per team, Neon Championship set), resized from 619 px PNGs to 256 px WebP (about 9 KB each) in `client/public/assets/teammates/red-01.webp` … `blue-16.webp`. `shared/src/teammates.ts` gives each one a name, a style line, ratings and favourite games; the sixteen archetypes are mirrored on both teams so neither side starts stronger.

## Dealer portraits

The CD's 32 dealer portraits (house staff, three uniforms: ivory, black and gold), resized from 512 px PNGs to 256 px WebP in `client/public/assets/dealers/dealer-01.webp` … `dealer-32.webp`. Each table's `dealer.portrait` in `shared/src/config.ts` picks one, matched to the dealer's name and personality: ivory for the main floor, black for the poker room, gold for High Limit and the showier tables. The five poker tables got dealers too. Fifteen portraits are unassigned, kept for future tables. Each dealer's voice slot is in `shared/src/voiceLines.ts`.

On the floor the dealers use the players' bodies (`man-1`…`man-4`, `woman-1`, `woman-2`): `node tools/avatars/bake-dealers.mjs` renders each standing idle in the ivory, black and gold shirts (one frame per direction) into `client/public/assets/dealers-floor/` and `client/src/floor/dealerSheets.json`. `dealerSheetFor` in `client/src/floor/FloorScene.ts` picks the uniform from the portrait number (01–12 ivory, 13–20 black, 21–32 gold), a man's or woman's body from the dealer's voice slot, and the body by table. The floor cuts the sprite at the waist so the table's back rail hides the rest.
