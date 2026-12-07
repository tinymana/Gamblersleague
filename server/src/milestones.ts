/**
 * Milestones, gear, skill points and Luck (shared/src/gear.ts). Progress is worked out from what's
 * already recorded (settled wagers and their details, the ledger, past seasons), so nothing extra
 * is tracked as you play. A milestone reached is recorded once, with its skill points and gear.
 */
import { GEAR, LUCK_TRAINING_MAX, MILESTONES, RIVAL, luckPct, trainingCost, type GearId, type GearView, type MilestoneProgress } from '../../shared/src/gear.js';
import type { Ledger } from './ledger.js';

const now = () => Date.now();

export function gearOf(ledger: Ledger, pid: string): GearId[] {
  return (ledger.db.prepare('SELECT item FROM player_gear WHERE player_id = ?').all(pid) as { item: GearId }[]).map((r) => r.item);
}

export function luckOf(ledger: Ledger, pid: string): number {
  const p = ledger.player(pid);
  return p ? luckPct(gearOf(ledger, pid), p.luck_training ?? 0) : 0;
}

/** How far a player is along every milestone. */
export function progress(ledger: Ledger, pid: string): MilestoneProgress[] {
  const p = ledger.player(pid);
  if (!p) return [];
  const doneIds = new Set((ledger.db.prepare('SELECT milestone FROM player_milestones WHERE player_id = ?').all(pid) as { milestone: string }[]).map((r) => r.milestone));
  const rows = ledger.db.prepare(`SELECT w.amount, w.payout, w.detail, r.game, r.table_id, r.season FROM wagers w JOIN rounds r ON r.id = w.round_id
      WHERE w.player_id = ? AND w.status = 'settled'`).all(pid) as { amount: number; payout: number; detail: string | null; game: string; table_id: string; season: number | null }[];
  let bjHands = 0, bjWins = 0, naturals = 0, pots = 0, bigWin = 0;
  const rivalWins = new Map<number, number>();
  const dcGames = new Set<string>();
  for (const r of rows) {
    if (r.game === 'blackjack' && r.detail) {
      const d = JSON.parse(r.detail) as { hands?: { outcome: string; blackjack: boolean }[] };
      for (const hnd of d.hands ?? []) {
        bjHands++;
        const won = hnd.outcome === 'win' || hnd.outcome === 'blackjack';
        if (won) bjWins++;
        if (hnd.blackjack) naturals++;
        if (won && r.table_id === RIVAL.tableId) rivalWins.set(r.season ?? 0, (rivalWins.get(r.season ?? 0) ?? 0) + 1);
      }
    }
    if (r.detail && r.detail.includes('"g":"holdem"') && r.payout > r.amount) pots++;
    if (r.table_id === 'dc-1') dcGames.add(r.game);
    if (r.payout >= r.amount * 26) bigWin = 1;
  }
  const lent = (ledger.db.prepare("SELECT COUNT(*) n FROM ledger WHERE player_id = ? AND kind = 'mate-loan'").get(pid) as { n: number }).n;
  const podium = (ledger.db.prepare('SELECT COUNT(*) n FROM seasons WHERE champion_id = ? OR mvp_id = ?').get(pid, pid) as { n: number }).n;
  const value: Record<string, number> = {
    'first-round': rows.length ? 1 : 0, cufflinks: bjHands, vest: bjWins, fedora: naturals, ring: Math.max(0, ...rivalWins.values()),
    'poker-pots': pots, 'dealers-choice': dcGames.size, streak: p.best_streak ?? 0, 'big-win': bigWin, 'team-player': lent ? 1 : 0,
    'high-limit': ledger.bankroll(pid), podium: podium ? 1 : 0,
  };
  return MILESTONES.map((m) => {
    const done = doneIds.has(m.id);
    return { id: m.id, label: m.label, desc: m.desc, target: m.target, progress: done ? m.target : Math.min(m.target, value[m.id] ?? 0), done, points: m.points, gear: m.gear ?? null };
  });
}

/** Record any milestones just reached (points and gear). Returns them, for the announcement. */
export function checkMilestones(ledger: Ledger, pid: string): MilestoneProgress[] {
  const fresh = progress(ledger, pid).filter((m) => !m.done && m.progress >= m.target);
  for (const m of fresh) {
    const ins = ledger.db.prepare('INSERT OR IGNORE INTO player_milestones (player_id, milestone, at) VALUES (?, ?, ?)').run(pid, m.id, now());
    if (Number(ins.changes) !== 1) continue;
    ledger.db.prepare('UPDATE players SET skill_points = skill_points + ? WHERE id = ?').run(m.points, pid);
    if (m.gear) ledger.db.prepare('INSERT OR IGNORE INTO player_gear (player_id, item, at) VALUES (?, ?, ?)').run(pid, m.gear, now());
    m.done = true;
  }
  return fresh;
}

/** Spend skill points on the next level of Luck training. */
export function trainLuck(ledger: Ledger, pid: string): string | null {
  const p = ledger.player(pid);
  if (!p) return 'Unknown player.';
  const level = p.luck_training ?? 0;
  if (level >= LUCK_TRAINING_MAX) return `Luck training is maxed at +${LUCK_TRAINING_MAX}.`;
  const cost = trainingCost(level);
  const res = ledger.db.prepare('UPDATE players SET skill_points = skill_points - ?, luck_training = luck_training + 1 WHERE id = ? AND skill_points >= ? AND luck_training = ?').run(cost, pid, cost, level);
  return Number(res.changes) === 1 ? null : `Luck training level ${level + 1} costs ${cost} skill point${cost > 1 ? 's' : ''}.`;
}

export function gearView(ledger: Ledger, pid: string): GearView {
  const p = ledger.player(pid)!;
  const gear = gearOf(ledger, pid);
  return { gear: GEAR.map((g) => g.id).filter((id) => gear.includes(id)), luck: luckPct(gear, p.luck_training ?? 0), training: p.luck_training ?? 0, points: p.skill_points ?? 0, milestones: progress(ledger, pid) };
}
