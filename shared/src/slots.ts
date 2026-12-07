/**
 * League slots: 5 reels × 3 rows, 10 paylines, on the Red and Blue League cabinets.
 *
 *  - Line wins pay left to right from the first reel; Holo Wild stands in for any symbol except
 *    the Jackpot Crown and the GL Chip.
 *  - GL Chip is a scatter: three or more anywhere pay a multiple of the total bet.
 *  - Five Jackpot Crowns on a line win the club's running jackpot (a share of it below the
 *    full-jackpot bet). Every spin adds a slice of the bet to the jackpot; the house funds it.
 *
 * Pure: the server picks reel stops with crypto randomness and settles through the ledger.
 */
export const SYMBOLS = ['ruby-seven', 'sapphire-diamond', 'platinum-bell', 'spade-shield', 'chrome-horseshoe', 'chrome-cherries', 'gl-chip', 'holo-wild', 'jackpot-crown'] as const;
export type SlotSymbol = (typeof SYMBOLS)[number];

export const SYMBOL_LABEL: Record<SlotSymbol, string> = {
  'ruby-seven': 'Ruby Seven', 'sapphire-diamond': 'Sapphire Diamond', 'platinum-bell': 'Platinum Bell', 'spade-shield': 'Spade Shield',
  'chrome-horseshoe': 'Chrome Horseshoe', 'chrome-cherries': 'Chrome Cherries', 'gl-chip': 'GL Chip', 'holo-wild': 'Holo Wild', 'jackpot-crown': 'Jackpot Crown',
};

export const SLOTS = {
  reels: 5,
  rows: 3,
  /** Total bet per spin; a line bet is a tenth of it. */
  bets: [10, 20, 50, 100, 200],
  /** Bet that wins the whole jackpot; smaller bets win that fraction of it. */
  fullJackpotBet: 100,
  jackpotSeed: 10_000,
  /** Share of every bet added to the running jackpot (house-funded). */
  jackpotRate: 0.02,
} as const;

/** Rows per reel for each payline (0 top, 1 middle, 2 bottom). */
export const PAYLINES: number[][] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [1, 0, 1, 2, 1],
];

/** Line pays as multiples of the line bet, by count of matching symbols from the left. */
export const PAYTABLE: Partial<Record<SlotSymbol, Record<number, number>>> = {
  'holo-wild': { 3: 80, 4: 400, 5: 1_600 },
  'jackpot-crown': { 3: 60, 4: 320 }, // five on a line: the jackpot
  'ruby-seven': { 3: 50, 4: 200, 5: 800 },
  'sapphire-diamond': { 3: 30, 4: 130, 5: 400 },
  'platinum-bell': { 3: 25, 4: 80, 5: 240 },
  'spade-shield': { 3: 16, 4: 50, 5: 160 },
  'chrome-horseshoe': { 3: 10, 4: 32, 5: 100 },
  'chrome-cherries': { 2: 2, 3: 6, 4: 20, 5: 64 },
};

/** GL Chip scatter pays, as multiples of the total bet. */
export const SCATTER_PAYS: Record<number, number> = { 3: 2, 4: 10, 5: 50 };

/** Symbol counts on each reel strip (each strip is 32 stops). */
const COUNTS: Record<SlotSymbol, number[]> = {
  'ruby-seven': [2, 2, 2, 2, 2],
  'sapphire-diamond': [3, 3, 3, 3, 3],
  'platinum-bell': [3, 4, 4, 4, 4],
  'spade-shield': [5, 5, 5, 5, 5],
  'chrome-horseshoe': [6, 6, 6, 6, 6],
  'chrome-cherries': [7, 6, 6, 7, 7],
  'gl-chip': [2, 2, 2, 2, 2],
  'holo-wild': [0, 1, 1, 1, 1],
  'jackpot-crown': [4, 3, 3, 2, 2],
};

/** Reel strips, built by spreading each symbol evenly so identical symbols rarely stack. */
export const STRIPS: SlotSymbol[][] = Array.from({ length: SLOTS.reels }, (_, reel) => {
  const items: { s: SlotSymbol; pos: number }[] = [];
  for (const s of SYMBOLS) {
    const n = COUNTS[s][reel];
    for (let k = 0; k < n; k++) items.push({ s, pos: (k + 0.5 + (reel * 0.37 + SYMBOLS.indexOf(s) * 0.21) % 1) / n });
  }
  return items.sort((a, b) => a.pos - b.pos).map((x) => x.s);
});

export interface LineWin {
  line: number;
  symbol: SlotSymbol;
  count: number;
  /** Multiple of the line bet. */
  pays: number;
}

export interface SpinOutcome {
  stops: number[];
  /** grid[reel][row] */
  grid: SlotSymbol[][];
  lines: LineWin[];
  scatter: { count: number; pays: number };
  jackpot: boolean;
  /** Line and scatter wins as a multiple of the total bet (jackpot not included). */
  multiple: number;
}

export function gridFor(stops: number[]): SlotSymbol[][] {
  return stops.map((stop, reel) => {
    const strip = STRIPS[reel];
    return Array.from({ length: SLOTS.rows }, (_, row) => strip[(stop + row) % strip.length]);
  });
}

function evalLine(symbols: SlotSymbol[]): { symbol: SlotSymbol; count: number; pays: number } | null {
  const isWild = (x: SlotSymbol) => x === 'holo-wild';
  const pay = (s: SlotSymbol, n: number) => PAYTABLE[s]?.[n] ?? 0;
  // Pure wild run from the left.
  let wildRun = 0;
  while (wildRun < symbols.length && isWild(symbols[wildRun])) wildRun++;
  let best: { symbol: SlotSymbol; count: number; pays: number } | null = wildRun >= 3 ? { symbol: 'holo-wild', count: wildRun, pays: pay('holo-wild', wildRun) } : null;
  const target = symbols[wildRun];
  if (target && target !== 'gl-chip') {
    let n = 0;
    for (const x of symbols) {
      if (x === target || (isWild(x) && target !== 'jackpot-crown')) n++;
      else break;
    }
    // Crowns need real crowns from the first reel.
    if (target === 'jackpot-crown' && wildRun > 0) n = 0;
    const p = pay(target, n);
    if (p && (!best || p > best.pays)) best = { symbol: target, count: n, pays: p };
    if (target === 'jackpot-crown' && n === 5) best = { symbol: target, count: 5, pays: 0 };
  }
  return best && (best.pays > 0 || (best.symbol === 'jackpot-crown' && best.count === 5)) ? best : null;
}

export function evaluateSpin(stops: number[]): SpinOutcome {
  const grid = gridFor(stops);
  const lines: LineWin[] = [];
  let jackpot = false;
  let lineMultiple = 0;
  PAYLINES.forEach((rows, line) => {
    const w = evalLine(rows.map((row, reel) => grid[reel][row]));
    if (!w) return;
    if (w.symbol === 'jackpot-crown' && w.count === 5) jackpot = true;
    lines.push({ line, ...w });
    lineMultiple += w.pays;
  });
  const chips = grid.flat().filter((x) => x === 'gl-chip').length;
  const scatter = { count: chips, pays: SCATTER_PAYS[Math.min(chips, 5)] ?? 0 };
  return { stops, grid, lines, scatter, jackpot, multiple: lineMultiple / PAYLINES.length + scatter.pays };
}

/** Random reel stops: rng(n) returns 0..n-1. */
export function spinStops(rng: (n: number) => number): number[] {
  return STRIPS.map((strip) => rng(strip.length));
}

/** Chips paid for a spin (line + scatter), rounded down; the jackpot is paid separately. */
export function spinPayout(outcome: SpinOutcome, bet: number): number {
  const lineBet = bet / PAYLINES.length;
  const lineWins = outcome.lines.reduce((a, w) => a + w.pays, 0);
  return Math.floor(lineWins * lineBet + outcome.scatter.pays * bet);
}

/** The share of the jackpot a bet wins. */
export const jackpotShare = (bet: number) => Math.min(1, bet / SLOTS.fullJackpotBet);
