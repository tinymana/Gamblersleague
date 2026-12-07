/** Dice games: craps (line, come, odds, place, field, props) and sic bo. Pure rules. */

// ---- craps ---------------------------------------------------------------------------------

export type CrapsBet =
  | 'pass' | 'dont_pass' | 'come' | 'dont_come' | 'field' | 'big_6' | 'big_8' | 'any_seven' | 'any_craps' | 'c_and_e' | 'horn'
  | 'horn_2' | 'horn_3' | 'horn_11' | 'horn_12' | 'hard_4' | 'hard_6' | 'hard_8' | 'hard_10'
  | 'point_4' | 'point_5' | 'point_6' | 'point_8' | 'point_9' | 'point_10';

export const CRAPS_LABEL: Record<CrapsBet, string> = {
  pass: 'Pass Line', dont_pass: 'Don’t Pass', come: 'Come', dont_come: 'Don’t Come', field: 'Field', big_6: 'Big 6', big_8: 'Big 8',
  any_seven: 'Any Seven', any_craps: 'Any Craps', c_and_e: 'C & E', horn: 'Horn', horn_2: 'Aces (2)', horn_3: 'Ace-Deuce (3)',
  horn_11: 'Yo (11)', horn_12: 'Midnight (12)', hard_4: 'Hard 4', hard_6: 'Hard 6', hard_8: 'Hard 8', hard_10: 'Hard 10',
  point_4: 'Place 4', point_5: 'Place 5', point_6: 'Place 6', point_8: 'Place 8', point_9: 'Place 9', point_10: 'Place 10',
};

export const POINTS = [4, 5, 6, 8, 9, 10];
export const CRAPS_BETS = Object.keys(CRAPS_LABEL) as CrapsBet[];
/** Odds behind a line or come bet: up to this many times the flat bet. */
export const MAX_ODDS = 3;
const CRAPS = [2, 3, 12];

export interface CrapsWager {
  bet: CrapsBet;
  amount: number;
  /** Come / don't come bets move to their own point. */
  point: number | null;
  /** Odds behind a pass/come (or laid on a don't) bet. */
  odds: number;
}

/** Bets that may be placed only before / after the point is set. */
export function crapsBetOpen(bet: CrapsBet, point: number | null): string | null {
  if ((bet === 'pass' || bet === 'dont_pass') && point !== null) return 'Line bets go down on the come-out roll.';
  if ((bet === 'come' || bet === 'dont_come') && point === null) return 'Come bets open once a point is set.';
  return null;
}

/** Bets that need specific multiples so payouts stay in whole chips. */
export function crapsUnit(bet: CrapsBet): number {
  return bet === 'horn' ? 4 : bet === 'c_and_e' ? 2 : 1;
}

/** Winnings (not including stake) for true odds behind a point. Rounded down. */
export function oddsWin(point: number, amount: number, lay: boolean): number {
  const [n, d] = point === 4 || point === 10 ? [2, 1] : point === 5 || point === 9 ? [3, 2] : [6, 5];
  return lay ? Math.floor((amount * d) / n) : Math.floor((amount * n) / d);
}

/** Place bet winnings: 4/10 9:5, 5/9 7:5, 6/8 7:6 (rounded down). */
export function placeWin(point: number, amount: number): number {
  const [n, d] = point === 4 || point === 10 ? [9, 5] : point === 5 || point === 9 ? [7, 5] : [7, 6];
  return Math.floor((amount * n) / d);
}

export type CrapsResolution =
  | { kind: 'win'; payout: number }
  | { kind: 'lose' }
  | { kind: 'push' }
  | { kind: 'stay'; moveTo?: number };

/**
 * Resolve one wager against a roll. `point` is the table point before this roll (null on the
 * come-out). Place bets and hardways are off on the come-out roll; odds on come bets too.
 */
export function resolveCraps(w: CrapsWager, d1: number, d2: number, point: number | null): CrapsResolution {
  const t = d1 + d2;
  const hard = d1 === d2;
  const lineWin = (amount: number, odds: number, pt: number, lay: boolean) => amount * 2 + (odds ? odds + oddsWin(pt, odds, lay) : 0);
  switch (w.bet) {
    case 'pass':
    case 'come': {
      const own = w.bet === 'pass' ? point : w.point;
      if (own === null) {
        if (t === 7 || t === 11) return { kind: 'win', payout: w.amount * 2 };
        if (CRAPS.includes(t)) return { kind: 'lose' };
        return w.bet === 'come' ? { kind: 'stay', moveTo: t } : { kind: 'stay' };
      }
      if (t === own) return { kind: 'win', payout: w.bet === 'come' && point === null ? w.amount * 2 + w.odds : lineWin(w.amount, w.odds, own, false) };
      if (t === 7) {
        // Come odds are off on the come-out: returned when a 7 wins the come-out for others.
        if (w.bet === 'come' && point === null) return { kind: 'win', payout: w.odds };
        return { kind: 'lose' };
      }
      return { kind: 'stay' };
    }
    case 'dont_pass':
    case 'dont_come': {
      const own = w.bet === 'dont_pass' ? point : w.point;
      if (own === null) {
        if (t === 2 || t === 3) return { kind: 'win', payout: w.amount * 2 };
        if (t === 12) return { kind: 'push' };
        if (t === 7 || t === 11) return { kind: 'lose' };
        return w.bet === 'dont_come' ? { kind: 'stay', moveTo: t } : { kind: 'stay' };
      }
      const off = w.bet === 'dont_come' && point === null;
      if (t === 7) return { kind: 'win', payout: off ? w.amount * 2 + w.odds : lineWin(w.amount, w.odds, own, true) };
      if (t === own) return off && w.odds ? { kind: 'win', payout: w.odds } : { kind: 'lose' };
      return { kind: 'stay' };
    }
    case 'field':
      if (t === 2 || t === 12) return { kind: 'win', payout: w.amount * 3 };
      if ([3, 4, 9, 10, 11].includes(t)) return { kind: 'win', payout: w.amount * 2 };
      return { kind: 'lose' };
    case 'big_6':
    case 'big_8': {
      const n = w.bet === 'big_6' ? 6 : 8;
      if (t === n) return { kind: 'win', payout: w.amount * 2 };
      return t === 7 ? { kind: 'lose' } : { kind: 'stay' };
    }
    case 'any_seven':
      return t === 7 ? { kind: 'win', payout: w.amount * 5 } : { kind: 'lose' };
    case 'any_craps':
      return CRAPS.includes(t) ? { kind: 'win', payout: w.amount * 8 } : { kind: 'lose' };
    case 'c_and_e':
      if (CRAPS.includes(t)) return { kind: 'win', payout: w.amount + w.amount * 3 };
      if (t === 11) return { kind: 'win', payout: w.amount + w.amount * 7 };
      return { kind: 'lose' };
    case 'horn':
      if (t === 2 || t === 12) return { kind: 'win', payout: w.amount + (w.amount * 27) / 4 };
      if (t === 3 || t === 11) return { kind: 'win', payout: w.amount + w.amount * 3 };
      return { kind: 'lose' };
    case 'horn_2':
    case 'horn_12':
      return t === (w.bet === 'horn_2' ? 2 : 12) ? { kind: 'win', payout: w.amount * 31 } : { kind: 'lose' };
    case 'horn_3':
    case 'horn_11':
      return t === (w.bet === 'horn_3' ? 3 : 11) ? { kind: 'win', payout: w.amount * 16 } : { kind: 'lose' };
    case 'hard_4':
    case 'hard_6':
    case 'hard_8':
    case 'hard_10': {
      if (point === null) return { kind: 'stay' }; // off on the come-out
      const n = Number(w.bet.split('_')[1]);
      if (t === n && hard) return { kind: 'win', payout: w.amount + w.amount * (n === 4 || n === 10 ? 7 : 9) };
      if (t === 7 || t === n) return { kind: 'lose' };
      return { kind: 'stay' };
    }
    default: {
      // Place bets: off on the come-out.
      const n = Number(w.bet.split('_')[1]);
      if (point === null) return { kind: 'stay' };
      if (t === n) return { kind: 'win', payout: w.amount + placeWin(n, w.amount) };
      return t === 7 ? { kind: 'lose' } : { kind: 'stay' };
    }
  }
}

/** The table point after a roll. */
export function nextPoint(point: number | null, total: number): number | null {
  if (point === null) return POINTS.includes(total) ? total : null;
  return total === point || total === 7 ? null : point;
}

// ---- sic bo --------------------------------------------------------------------------------

export type SicBoBet = 'small' | 'big' | `total_${number}` | `single_${number}`;

/** Total pays (x:1) per standard sic bo tables. */
export const SICBO_TOTAL_PAYS: Record<number, number> = { 4: 60, 5: 30, 6: 17, 7: 12, 8: 8, 9: 6, 10: 6, 11: 6, 12: 6, 13: 8, 14: 12, 15: 17, 16: 30, 17: 60 };

export function validSicBo(bet: string): bet is SicBoBet {
  if (bet === 'small' || bet === 'big') return true;
  const m = /^(total|single)_(\d+)$/.exec(bet);
  if (!m) return false;
  const n = Number(m[2]);
  return m[1] === 'total' ? n >= 4 && n <= 17 : n >= 1 && n <= 6;
}

/** Chips returned for a sic bo bet on dice [a, b, c]. Small/Big lose on any triple. */
export function sicBoPayout(bet: SicBoBet, amount: number, dice: number[]): number {
  const total = dice[0] + dice[1] + dice[2];
  const triple = dice[0] === dice[1] && dice[1] === dice[2];
  if (bet === 'small') return !triple && total >= 4 && total <= 10 ? amount * 2 : 0;
  if (bet === 'big') return !triple && total >= 11 && total <= 17 ? amount * 2 : 0;
  const [kind, nStr] = bet.split('_');
  const n = Number(nStr);
  if (kind === 'total') return total === n ? amount * (SICBO_TOTAL_PAYS[n] + 1) : 0;
  const count = dice.filter((d) => d === n).length;
  return count ? amount * (count + 1) : 0;
}

export const SICBO_LABEL = (bet: string): string =>
  bet === 'small' ? 'Small (4–10)' : bet === 'big' ? 'Big (11–17)' : bet.startsWith('total_') ? `Total ${bet.slice(6)}` : `Single ${bet.slice(7)}`;
