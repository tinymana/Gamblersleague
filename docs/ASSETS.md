# Assets

| Asset | Location | Source |
| --- | --- | --- |
| Title art (Neon Championship) | `client/public/assets/title.png` | Approved master reference, 1672×941 |
| Cards (52 + GL back, 320×448) and chips (18, 256×256, $1–$500M) | `client/public/assets/pack/` with `manifest.json` | Custom card and chip asset pack. The integration guide is in `docs/asset-pack/` |
| Tabletops (33 layouts × blue/black/red felt, 1440×900) | `client/public/assets/tabletops/<felt>/` with `manifest.json` | Tabletop packs, converted to WebP by `tools/convert_tabletops.py`. The guide and comparison sheet are in `docs/asset-pack/` |
| Studio wordmark | `site/img/tinymana-wordmark.png` | Official Tiny Mana Studios logo |

## Rules the code follows

- Cards are looked up by manifest key (`Q_hearts`). Hidden cards use `cardBack` and are announced as "Face-down card". Visible cards are announced by rank and suit.
- Chips are looked up by integer value (`chips["500000000"]`). Arbitrary amounts are composed greedily from the 1–5–10 ladder (`composeStack`), and the exact total always shows next to the stack.
- Tabletop overlays use the manifest anchors in the 1440×900 space. All three felts share coordinates, so the felt can change without moving anything. Each table's default felt is `TableDef.felt` in `shared/src/config.ts`, and players can override it in the menu.
- Aspect ratios are preserved everywhere (`aspect-ratio` in CSS, uniform scaling in Phaser).
- If the asset pack is missing, cards fall back to same-ratio placeholders, and tables are drawn with Phaser graphics.

## Updating tabletops

```bash
python3 -I tools/convert_tabletops.py blue=<blue pack> black=<felt variants>/black red=<felt variants>/red client/public/assets/tabletops
```

Jokers for Pai Gow are not in the card pack yet. They'll be separate assets when Pai Gow is built.
