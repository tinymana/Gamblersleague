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
  - vera-intro, which waits for Vera's table.
  Both can be replayed from the menu.
