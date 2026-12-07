/**
 * Luck, gear, skill points and milestones (League Play).
 *
 * Luck is a percentage chance of a small bonus on a winning blackjack hand: +10% of the bet, paid
 * by the house. It comes from the Lucky Blackjack Outfit (+2 per piece, +4 more for the full set)
 * and from skill points spent on Luck training (+1 each, up to +3), capped at 15. Gear and skill
 * points are kept from season to season. Dominique "The Ledger" Kessler holds court at High Limit
 * Blackjack and cuts everyone's Luck there by 40% (+10 → +6). Your Luck shows before you sit.
 */
import { LEAGUE } from './config.js';

export type GearId = 'cufflinks' | 'vest' | 'fedora' | 'ring';

export interface GearDef {
  id: GearId;
  name: string;
  luck: number;
  /** How it's earned (the milestone). */
  from: string;
}

export const GEAR: GearDef[] = [
  { id: 'cufflinks', name: 'Lucky Cufflinks', luck: 2, from: 'Play 50 blackjack hands' },
  { id: 'vest', name: 'Silk Vest', luck: 2, from: 'Win 25 blackjack hands' },
  { id: 'fedora', name: 'Midnight Fedora', luck: 2, from: 'Get 5 blackjacks' },
  { id: 'ring', name: 'The Ledger’s Signet', luck: 2, from: 'Beat Dominique: win 10 hands at High Limit Blackjack in one season' },
];
export const OUTFIT_NAME = 'Lucky Blackjack Outfit';
/** The whole outfit adds this on top of its pieces. */
export const SET_BONUS = 4;
/** Luck training: +1 per level, at most this many levels; level n costs n skill points. */
export const LUCK_TRAINING_MAX = 3;
export const trainingCost = (level: number) => level + 1;
/** A Luck win bonus is this share of the bet. */
export const LUCK_BONUS_PCT = 10;
/** Dominique's table keeps this share of your Luck. */
export const RIVAL_LUCK_FACTOR = 0.6;
export const RIVAL = { name: 'Dominique “The Ledger” Kessler', tableId: 'bj-2', winsToBeat: 10 };

/** Your Luck in percentage points: gear, the set bonus and training, capped. */
export function luckPct(gear: readonly string[], training: number): number {
  const owned = GEAR.filter((g) => gear.includes(g.id));
  const fromGear = owned.reduce((a, g) => a + g.luck, 0) + (owned.length === GEAR.length ? SET_BONUS : 0);
  return Math.min(LEAGUE.luck.capPct, fromGear + Math.min(training, LUCK_TRAINING_MAX));
}

/** Luck at a given table: Dominique's table cuts it. */
export const luckAt = (pct: number, tableId: string) => (tableId === RIVAL.tableId ? Math.floor(pct * RIVAL_LUCK_FACTOR) : pct);

/** The Luck bonus on a winning hand: chips added to the payout (at least 1). */
export const luckBonus = (bet: number) => Math.max(1, Math.round((bet * LUCK_BONUS_PCT) / 100));

export interface MilestoneDef {
  id: string;
  label: string;
  desc: string;
  target: number;
  /** Skill points it pays. */
  points: number;
  gear?: GearId;
}

export const MILESTONES: MilestoneDef[] = [
  { id: 'first-round', label: 'First chips down', desc: 'Play your first round at any table.', target: 1, points: 1 },
  { id: 'cufflinks', label: 'Regular at the felt', desc: 'Play 50 blackjack hands.', target: 50, points: 1, gear: 'cufflinks' },
  { id: 'vest', label: 'Card sharp', desc: 'Win 25 blackjack hands.', target: 25, points: 1, gear: 'vest' },
  { id: 'fedora', label: 'Natural', desc: 'Get 5 blackjacks.', target: 5, points: 1, gear: 'fedora' },
  { id: 'ring', label: 'Beat the Ledger', desc: 'Win 10 hands at High Limit Blackjack (Dominique’s table) in one season.', target: 10, points: 2, gear: 'ring' },
  { id: 'poker-pots', label: 'Pot taker', desc: 'Win 10 pots at live poker.', target: 10, points: 1 },
  { id: 'dealers-choice', label: 'Everything in the book', desc: 'Play 5 different games at Dealer’s Choice.', target: 5, points: 1 },
  { id: 'streak', label: 'On fire', desc: 'Win 5 rounds in a row.', target: 5, points: 1 },
  { id: 'big-win', label: 'Big hit', desc: 'Win 25 times your bet in one round.', target: 1, points: 1 },
  { id: 'team-player', label: 'Team player', desc: 'Lend chips to a teammate who asks.', target: 1, points: 1 },
  { id: 'high-limit', label: 'High roller', desc: 'Reach a 10,000 bankroll.', target: 10_000, points: 1 },
  { id: 'podium', label: 'Hardware', desc: 'Finish a season as champion or MVP.', target: 1, points: 2 },
];

export interface MilestoneProgress {
  id: string;
  label: string;
  desc: string;
  target: number;
  progress: number;
  done: boolean;
  points: number;
  gear: GearId | null;
}

/** What the Milestones screen gets: your outfit, Luck, skill points and every milestone. */
export interface GearView {
  gear: GearId[];
  luck: number;
  training: number;
  points: number;
  milestones: MilestoneProgress[];
}
