# The Gambler’s League slot symbols

Each symbol is a separate 512 × 512 RGBA PNG with a centered pivot and a transparent margin. Use the same set on the League Red and League Blue cabinet art. Load each image by ID from the manifest and place it in the center of a reel cell. Fit the full source image inside each cell with its aspect ratio intact. Keep symbol layers above the empty reel artwork and clip animated reel content to the reel window. Reel weights, payouts, and special behavior are defined by the game.

Each cabinet PNG is blank in the reel windows and numeric readouts. The cabinet manifest uses source pixels with a top-left origin and [left, top, right, bottom] rectangles. Adjacent pairs of xEdges and yEdges define the 15 reel cells. Scale the artwork and all overlays together, preserving aspect ratio. Place live credits, bet, and win values over their readout rectangles, and use the button rectangles for real, labeled controls. The art has no logic.
