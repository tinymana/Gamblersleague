/** Builds a player's profile and per-game analytics from settled wagers. */
import { GAME_LABEL, type GameStats, type PlayerProfile, type StatLine, type WagerDetail } from '../../shared/src/analytics.js';
import { fmt } from '../../shared/src/chips.js';
import { CAT, CAT3 } from '../../shared/src/poker.js';
import { BET_LABEL, type RouletteBetKind } from '../../shared/src/roulette.js';
import { CRAPS_LABEL, SICBO_LABEL, type CrapsBet } from '../../shared/src/dice.js';
import { WHEEL_LABEL, type WheelSpot } from '../../shared/src/draws.js';
import type { Ledger } from './ledger.js';

interface Row {
  amount: number;
  payout: number;
  detail: string | null;
  spec: string;
  game: string;
  season: number | null;
  round_id: string;
  at: number;
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—');

export function buildProfile(ledger: Ledger, playerId: string, scope: 'season' | 'all'): PlayerProfile | null {
  const p = ledger.player(playerId);
  if (!p) return null;
  const club = ledger.club(p.club_code)!;
  const rows = ledger.db.prepare(`SELECT w.amount, w.payout, w.detail, w.spec, r.game, r.season, r.id AS round_id, w.created_at AS at
      FROM wagers w JOIN rounds r ON r.id = w.round_id
      WHERE w.player_id = ? AND w.status = 'settled' ${scope === 'season' ? 'AND r.season = ?' : ''} ORDER BY w.created_at`)
    .all(...(scope === 'season' ? [playerId, club.season] : [playerId])) as unknown as Row[];

  const byGame = new Map<string, Row[]>();
  for (const r of rows) byGame.set(r.game, [...(byGame.get(r.game) ?? []), r]);

  const games: GameStats[] = [];
  for (const [game, list] of byGame) games.push(gameStats(game, list));
  games.sort((a, b) => b.rounds - a.rounds);

  // Rounds overall (a roulette spin or baccarat coup with several bets is one round).
  const rounds = new Map<string, { net: number; game: string; at: number }>();
  for (const r of rows) {
    const cur = rounds.get(r.round_id) ?? { net: 0, game: r.game, at: r.at };
    cur.net += r.payout - r.amount;
    rounds.set(r.round_id, cur);
  }
  const rv = [...rounds.values()];
  const wagered = rows.reduce((a, r) => a + r.amount, 0);
  const net = rows.reduce((a, r) => a + r.payout - r.amount, 0);
  const seasonsPlayed = (ledger.db.prepare(`SELECT COUNT(DISTINCT r.season) n FROM wagers w JOIN rounds r ON r.id = w.round_id WHERE w.player_id = ?`).get(playerId) as { n: number }).n;
  const championships = (ledger.db.prepare('SELECT COUNT(*) n FROM seasons WHERE champion_id = ?').get(playerId) as { n: number }).n;
  const teamContribution = p.team
    ? (ledger.db.prepare(`SELECT COALESCE(SUM(payout - amount), 0) s FROM wagers WHERE player_id = ? AND status = 'settled' AND team = ?`).get(playerId, p.team) as { s: number }).s - ledger.playerDebt(playerId)
    : 0;
  const inPlay = ledger.inPlay(playerId);
  return {
    id: p.id, name: p.name, color: p.color, team: p.team, status: p.status,
    netWorth: p.wallet + inPlay - p.loan, chips: p.wallet + inPlay, loan: p.loan,
    scope, season: club.season, seasonsPlayed, championships, teamContribution,
    overall: {
      rounds: rv.length, wagered, net, roi: wagered ? Math.round((net / wagered) * 1000) / 10 : 0,
      winRate: rv.length ? Math.round((rv.filter((x) => x.net > 0).length / rv.length) * 100) : 0,
      biggestWin: Math.max(0, ...rv.map((x) => x.net)), biggestLoss: Math.min(0, ...rv.map((x) => x.net)),
      favorite: games[0] ? games[0].label : null,
    },
    games,
    recent: rv.slice(-10).reverse().map((x) => ({ game: GAME_LABEL[x.game] ?? x.game, net: x.net, at: x.at })),
  };
}

function gameStats(game: string, list: Row[]): GameStats {
  const rounds = new Map<string, number>();
  for (const r of list) rounds.set(r.round_id, (rounds.get(r.round_id) ?? 0) + r.payout - r.amount);
  const nets = [...rounds.values()];
  const wagered = list.reduce((a, r) => a + r.amount, 0);
  const net = list.reduce((a, r) => a + r.payout - r.amount, 0);
  const details = list.map((r) => (r.detail ? (JSON.parse(r.detail) as WagerDetail) : null)).filter((d): d is WagerDetail => !!d);
  return {
    game, label: GAME_LABEL[game] ?? game, rounds: nets.length, wagered, net,
    wins: nets.filter((n) => n > 0).length, losses: nets.filter((n) => n < 0).length, pushes: nets.filter((n) => n === 0).length,
    biggestWin: Math.max(0, ...nets), biggestLoss: Math.min(0, ...nets),
    avgBet: list.length ? Math.round(wagered / list.length) : 0,
    roi: wagered ? Math.round((net / wagered) * 1000) / 10 : 0,
    extra: extraFor(game, details, list.length),
  };
}

function count<T>(items: T[], f: (x: T) => boolean): number {
  return items.reduce((a, x) => a + (f(x) ? 1 : 0), 0);
}

function mostCommon(values: string[]): string | null {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  let best: string | null = null, n = 0;
  for (const [k, c] of m) if (c > n) [best, n] = [k, c];
  return best;
}

function extraFor(game: string, ds: WagerDetail[], bets: number): StatLine[] {
  if (game === 'blackjack') {
    const bj = ds.filter((d): d is Extract<WagerDetail, { g: 'blackjack' }> => d.g === 'blackjack');
    const hands = bj.flatMap((d) => d.hands);
    return [
      { label: 'Hands played', value: fmt(hands.length) },
      { label: 'Hand win rate', value: pct(count(hands, (h) => h.outcome === 'win' || h.outcome === 'blackjack'), hands.length) },
      { label: 'Blackjacks', value: fmt(count(hands, (h) => h.blackjack)) },
      { label: 'Busts', value: `${fmt(count(hands, (h) => h.outcome === 'bust'))} (${pct(count(hands, (h) => h.outcome === 'bust'), hands.length)})` },
      { label: 'Doubles', value: `${fmt(count(hands, (h) => h.doubled))} · won ${pct(count(hands, (h) => h.doubled && h.outcome === 'win'), count(hands, (h) => h.doubled))}` },
      { label: 'Splits', value: fmt(count(bj, (d) => d.split)) },
      { label: 'Dealer busts seen', value: fmt(count(bj, (d) => d.dealer > 21)) },
    ];
  }
  if (game === 'roulette') {
    const rl = ds.filter((d): d is Extract<WagerDetail, { g: 'roulette' }> => d.g === 'roulette');
    const straights = rl.filter((d) => d.kind === 'straight');
    const hitsByNumber = straights.filter((d) => d.hit).map((d) => String(d.numbers[0]));
    return [
      { label: 'Bets placed', value: fmt(bets) },
      { label: 'Bets that hit', value: pct(count(rl, (d) => d.hit), rl.length) },
      { label: 'Straight-up hits', value: `${fmt(straights.filter((d) => d.hit).length)} of ${fmt(straights.length)}` },
      { label: 'Favourite bet', value: ((k) => (k ? BET_LABEL[k as RouletteBetKind] ?? k : '—'))(mostCommon(rl.map((d) => d.kind))) },
      { label: 'Lucky number', value: mostCommon(hitsByNumber) ?? '—' },
      { label: 'Most common result', value: mostCommon(rl.map((d) => String(d.result))) ?? '—' },
    ];
  }
  if (game === 'caribbean' || game === 'three-card') {
    const st = ds.filter((d): d is Extract<WagerDetail, { g: 'caribbean' | 'three-card' }> => d.g === game);
    const best = st.reduce<Extract<WagerDetail, { g: 'caribbean' | 'three-card' }> | null>((a, d) => (!a || d.cat > a.cat ? d : a), null);
    const lines: StatLine[] = [
      { label: 'Hands', value: fmt(st.length) },
      { label: game === 'caribbean' ? 'Raised' : 'Played', value: pct(count(st, (d) => d.played), st.length) },
      { label: 'Folds', value: fmt(count(st, (d) => !d.played)) },
      { label: 'Dealer didn’t qualify', value: fmt(count(st, (d) => d.outcome === 'no-qualify')) },
      { label: 'Best hand', value: best ? best.hand : '—' },
      { label: 'Made hands (pair or better)', value: pct(count(st, (d) => d.cat >= (game === 'caribbean' ? CAT.PAIR : CAT3.PAIR)), st.length) },
    ];
    if (game === 'three-card') lines.push({ label: 'Pair Plus wins', value: `${fmt(count(st, (d) => d.sideWin))} of ${fmt(count(st, (d) => d.side > 0))}` });
    return lines;
  }
  if (game === 'baccarat') {
    const bc = ds.filter((d): d is Extract<WagerDetail, { g: 'baccarat' }> => d.g === 'baccarat');
    return [
      { label: 'Bets placed', value: fmt(bets) },
      { label: 'Player / Banker / Tie', value: ['player', 'banker', 'tie'].map((s) => fmt(count(bc, (d) => d.spot === s))).join(' / ') },
      { label: 'Called it right', value: pct(count(bc, (d) => d.spot === d.winner), bc.length) },
      { label: 'Favourite spot', value: ((s) => (s ? s[0].toUpperCase() + s.slice(1) : '—'))(mostCommon(bc.map((d) => d.spot))) },
      { label: 'Naturals seen', value: fmt(count(bc, (d) => d.natural)) },
    ];
  }
  if (game === 'pai-gow') {
    const pg = ds.filter((d): d is Extract<WagerDetail, { g: 'pai-gow' }> => d.g === 'pai-gow');
    const best = pg.reduce<Extract<WagerDetail, { g: 'pai-gow' }> | null>((a, d) => (!a || d.highCat > a.highCat ? d : a), null);
    return [
      { label: 'Hands', value: fmt(pg.length) },
      { label: 'Win / push / lose', value: ['win', 'push', 'lose'].map((o) => fmt(count(pg, (d) => d.outcome === o))).join(' / ') },
      { label: 'Played the house way', value: pct(count(pg, (d) => d.houseWay), pg.length) },
      { label: 'Best high hand', value: best ? best.high : '—' },
    ];
  }
  if (game === 'slots') {
    const sd = ds.filter((d): d is Extract<WagerDetail, { g: 'slots' }> => d.g === 'slots');
    return [
      { label: 'Spins', value: fmt(sd.length) },
      { label: 'Winning spins', value: pct(count(sd, (d) => d.multiple > 0 || d.jackpotWon > 0), sd.length) },
      { label: 'Best win (× bet)', value: sd.length ? `${Math.max(...sd.map((d) => d.multiple)).toFixed(1)}×` : '—' },
      { label: 'GL Chip scatters', value: fmt(count(sd, (d) => d.scatter >= 3)) },
      { label: 'Jackpots', value: fmt(count(sd, (d) => d.jackpotWon > 0)) },
      { label: 'Jackpot winnings', value: fmt(sd.reduce((a, d) => a + (d.jackpotWon ?? 0), 0)) },
    ];
  }
  if (['holdem', 'omaha-low', 'follow-the-queen', 'baseball', 'midnight-baseball'].includes(game)) {
    const stud = game === 'follow-the-queen' || game === 'baseball';
    const hd = ds.filter((d): d is Extract<WagerDetail, { g: 'holdem' }> => d.g === 'holdem');
    const best = hd.reduce<Extract<WagerDetail, { g: 'holdem' }> | null>((a, d) => (d.hand && (!a || d.cat > a.cat) ? d : a), null);
    const sd = hd.filter((d) => d.showdown);
    return [
      { label: 'Hands played', value: fmt(hd.length) },
      { label: 'Pots won', value: pct(count(hd, (d) => d.won), hd.length) },
      ...(game === 'midnight-baseball' ? [] : [
        { label: stud ? 'Raised on third street' : 'Raised before the flop', value: pct(count(hd, (d) => d.preflopRaise), hd.length) },
        { label: stud ? 'Folded on third street' : 'Folded before the flop', value: pct(count(hd, (d) => d.folded === 'preflop' || d.folded === 'third'), hd.length) },
      ]),
      { label: 'Showdowns won', value: `${fmt(count(sd, (d) => d.won))} of ${fmt(sd.length)}` },
      { label: 'Best hand shown', value: best?.hand ?? '—' },
      { label: 'Biggest pot', value: fmt(Math.max(0, ...hd.map((d) => d.pot))) },
      { label: 'Hands against friends', value: fmt(count(hd, (d) => d.vsPeople > 0)) },
    ];
  }
  if (game === 'craps' || game === 'sic-bo' || game === 'big-six' || game === 'keno' || game === 'bingo' || game === 'red-dog') {
    const rd = ds.filter((d): d is Extract<WagerDetail, { g: 'craps' | 'sic-bo' | 'big-six' | 'keno' | 'bingo' | 'red-dog' }> => d.g === game);
    const label = (spot: string) => (game === 'craps' ? CRAPS_LABEL[spot as CrapsBet] : game === 'sic-bo' ? SICBO_LABEL(spot) : game === 'big-six' ? WHEEL_LABEL[spot as WheelSpot] : game === 'bingo' ? 'Bingo card' : game === 'red-dog' ? (spot === 'raised' ? 'Raised' : 'Ante only') : `Pick ${spot.split('-')[1]}`) ?? spot;
    const lines: StatLine[] = [
      { label: game === 'keno' ? 'Tickets played' : 'Bets placed', value: fmt(rd.length) },
      { label: game === 'keno' ? 'Tickets that paid' : 'Bets that won', value: pct(count(rd, (d) => d.hit), rd.length) },
      { label: game === 'keno' ? 'Favourite ticket' : 'Favourite bet', value: ((k) => (k ? label(k) : '—'))(mostCommon(rd.map((d) => d.spot))) },
    ];
    if (game === 'bingo') {
      lines.push({ label: 'Most lines on a card', value: fmt(rd.reduce((a, d) => Math.max(a, d.hits ?? 0), 0)) });
    } else if (game === 'keno') {
      const best = rd.reduce<(typeof rd)[number] | null>((a, d) => (!a || (d.hits ?? 0) > (a.hits ?? 0) ? d : a), null);
      lines.push({ label: 'Best catch', value: best ? `${best.hits} of ${best.picks}` : '—' });
    } else lines.push({ label: game === 'big-six' ? 'Most common stop' : 'Most common roll', value: ((k) => (k ? (game === 'big-six' ? label(k) : k) : '—'))(mostCommon(rd.map((d) => d.result))) });
    return lines;
  }
  return [];
}
