# The Gambler’s League asset integration

Copy this folder into your public asset directory and load `manifest.json` relative to that folder. File paths in the manifest are relative to the manifest. Use `cards['Q_hearts']` to render the queen of hearts and `cardBack` for unrevealed cards. The deck covers 52 distinct fronts and one reusable back. Send hidden cards to the browser as back-only placeholders until the game rules allow a reveal.

Use `chips[String(amount)]` to render an exact denomination. Use the numeric key for chip accounting and the label for display. K means thousand and M means million. Available values follow a 1–5–10 ladder from 1 through 500,000,000. The dollar signs are cosmetic labels for fictional in-game chips. For arbitrary amounts, compose a stack from the available denominations.

Cards are 320 × 448 and chips are 256 × 256. All sprites are RGBA PNGs with transparent outer edges. Preserve the aspect ratio and scale through CSS or the game engine. For accessibility, announce visible cards by rank and suit, unrevealed cards as face down, and chips by their full denomination. Keep previews out of runtime asset loading.
