import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.js';
import { Ledger } from '../src/ledger.js';
import { checkMilestones, gearView, luckOf, progress, trainLuck } from '../src/milestones.js';
import { GEAR, luckAt, luckBonus, luckPct } from '../../shared/src/gear.js';

function setup() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('Lucky Night');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
  return { ledger, club, a };
}
/** Settle one blackjack round for the player with the given hands. */
function bjRound(s: ReturnType<typeof setup>, tableId: string, hands: { outcome: string; blackjack?: boolean }[], win: boolean) {
  const r = s.ledger.openRound(s.club.code, tableId, 'blackjack');
  const w = s.ledger.placeWager(s.a.id, r, 10, {});
  if (!w.ok) throw new Error(w.error);
  s.ledger.settleRound(r, new Map([[w.wagerId, win ? 20 : 0]]), {}, new Map([[w.wagerId, { g: 'blackjack', split: false, dealer: 20, hands: hands.map((h) => ({ outcome: h.outcome, total: 20, doubled: false, blackjack: !!h.blackjack })) }]]));
}

describe('Luck', () => {
  it('gear, the set bonus and training add up, capped at 15; Dominique cuts it by 40%', () => {
    expect(luckPct([], 0)).toBe(0);
    expect(luckPct(['cufflinks', 'vest'], 0)).toBe(4);
    expect(luckPct(GEAR.map((g) => g.id), 0)).toBe(12); // 4 × 2 + the set bonus 4
    expect(luckPct(GEAR.map((g) => g.id), 3)).toBe(15); // capped
    expect(luckPct([], 9)).toBe(3); // training tops out at +3
    expect(luckAt(10, 'bj-2')).toBe(6);
    expect(luckAt(10, 'bj-1')).toBe(10);
    expect(luckBonus(100)).toBe(10);
    expect(luckBonus(3)).toBe(1);
  });
});

describe('milestones and gear', () => {
  it('blackjack hands earn the cufflinks, wins the vest, naturals the fedora — with skill points, once', () => {
    const s = setup();
    for (let k = 0; k < 49; k++) bjRound(s, 'bj-1', [{ outcome: 'lose' }], false);
    expect(checkMilestones(s.ledger, s.a.id).map((m) => m.id)).toEqual(['first-round']);
    bjRound(s, 'bj-1', [{ outcome: 'blackjack', blackjack: true }], true);
    const got = checkMilestones(s.ledger, s.a.id);
    expect(got.map((m) => m.id)).toEqual(['cufflinks']);
    expect(checkMilestones(s.ledger, s.a.id)).toEqual([]); // only once
    for (let k = 0; k < 4; k++) bjRound(s, 'bj-1', [{ outcome: 'blackjack', blackjack: true }], true);
    for (let k = 0; k < 20; k++) bjRound(s, 'bj-1', [{ outcome: 'win' }], true);
    expect(checkMilestones(s.ledger, s.a.id).map((m) => m.id).sort()).toEqual(['fedora', 'streak', 'vest']); // 24 wins in a row: on fire too
    const v = gearView(s.ledger, s.a.id);
    expect(v.gear).toEqual(['cufflinks', 'vest', 'fedora']);
    expect(v.points).toBe(5); // first round, three gear milestones, the streak
    expect(v.luck).toBe(6);
    expect(luckOf(s.ledger, s.a.id)).toBe(6);
  });

  it('beating Dominique: 10 wins at her table in one season earns the signet and the full-set bonus', () => {
    const s = setup();
    s.ledger.db.prepare("INSERT INTO player_gear (player_id, item, at) VALUES (?, 'cufflinks', 0), (?, 'vest', 0), (?, 'fedora', 0)").run(s.a.id, s.a.id, s.a.id);
    for (let k = 0; k < 9; k++) bjRound(s, 'bj-2', [{ outcome: 'win' }], true);
    expect(progress(s.ledger, s.a.id).find((m) => m.id === 'ring')!.progress).toBe(9);
    bjRound(s, 'bj-2', [{ outcome: 'win' }], true);
    expect(checkMilestones(s.ledger, s.a.id).map((m) => m.id)).toContain('ring');
    expect(luckOf(s.ledger, s.a.id)).toBe(12);
  });

  it('skill points buy Luck training: level n costs n points, up to +3', () => {
    const s = setup();
    expect(trainLuck(s.ledger, s.a.id)).toMatch(/costs 1 skill point/);
    s.ledger.db.prepare('UPDATE players SET skill_points = 6 WHERE id = ?').run(s.a.id);
    expect(trainLuck(s.ledger, s.a.id)).toBeNull();
    expect(trainLuck(s.ledger, s.a.id)).toBeNull();
    expect(trainLuck(s.ledger, s.a.id)).toBeNull();
    expect(trainLuck(s.ledger, s.a.id)).toMatch(/maxed/);
    expect(gearView(s.ledger, s.a.id)).toMatchObject({ training: 3, points: 0, luck: 3 });
  });

  it('gear and training survive the season reset', () => {
    const s = setup();
    s.ledger.db.prepare("UPDATE clubs SET season_key = '2099-01' WHERE code = ?").run(s.club.code);
    s.ledger.db.prepare("INSERT INTO player_gear (player_id, item, at) VALUES (?, 'vest', 0)").run(s.a.id);
    s.ledger.db.prepare('UPDATE players SET luck_training = 2, skill_points = 1 WHERE id = ?').run(s.a.id);
    s.ledger.rolloverSeason(s.club.code, '2099-02');
    expect(gearView(s.ledger, s.a.id)).toMatchObject({ gear: ['vest'], training: 2, points: 1, luck: 4 });
  });
});
