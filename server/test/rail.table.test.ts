import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrapsView } from '../../shared/src/protocol.js';

/** Dice, the wheel and the keno draw come from randomInt: feed it a script. */
const script: number[] = [];
vi.mock('node:crypto', async (orig) => {
  const real = await orig<typeof import('node:crypto')>();
  return { ...real, randomInt: (n: number) => (script.length ? script.shift()! : real.randomInt(n)) };
});

const { openDb } = await import('../src/db.js');
const { Ledger } = await import('../src/ledger.js');
const { CrapsTable, SicBoTable } = await import('../src/tables/diceTables.js');
const { KenoTable, WheelTable } = await import('../src/tables/drawTables.js');
const { BingoTable } = await import('../src/tables/bingoTable.js');
const { RedDogTable } = await import('../src/tables/redDogTable.js');
const { rdPayout } = await import('../../shared/src/reddog.js');
const { LEAGUE, tableById } = await import('../../shared/src/config.js');
const { WHEEL_SEGMENTS } = await import('../../shared/src/draws.js');

function setup() {
  const ledger = new Ledger(openDb(':memory:'));
  const club = ledger.createClub('Dice Night');
  const a = ledger.createPlayer(club.code, 'Ace', 1, { x: 0, y: 0 }).player;
  const b = ledger.createPlayer(club.code, 'Bee', 2, { x: 0, y: 0 }).player;
  const toasts: string[] = [];
  const runtime = {
    ledger, code: club.code, nameOf: (id: string) => ledger.player(id)!.name, colorOf: () => 0,
    toastPlayer: (_: string, t: string) => toasts.push(t), afterSettlement: () => {}, refreshPlayer: () => {}, pushTable: () => {},
  };
  const balanced = () => [a.id, b.id].every((id) => { const r = ledger.audit(id); return r.wallet === r.ledgerSum; });
  return { ledger, club, a, b, runtime: runtime as never, toasts, balanced };
}
const op = (tableId: string, o: Record<string, unknown>) => ({ t: 'game', tableId, ...o }) as never;
const wallet = (s: ReturnType<typeof setup>, id: string) => s.ledger.player(id)!.wallet;
/** randomInt(6) values for a roll of d1 and d2. */
const roll = (...d: number[]) => script.push(...d.map((x) => x - 1));

beforeEach(() => { vi.useFakeTimers(); script.length = 0; });
afterEach(() => vi.useRealTimers());

describe('sic bo', () => {
  it('two players bet one shake; payouts land once and the ledger balances', () => {
    const s = setup();
    const t = new SicBoTable(tableById('sic-bo-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'bet', spot: 'big', amount: 20 }))).toBeNull();
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'bet', spot: 'single_6', amount: 10 }))).toBeNull();
    expect(t.handle(s.b.id, op('sic-bo-1', { op: 'bet', spot: 'small', amount: 50 }))).toBeNull();
    expect(t.handle(s.b.id, op('sic-bo-1', { op: 'bet', spot: 'triple', amount: 5 }))).toMatch(/Small, Big/);
    expect(wallet(s, s.a.id)).toBe(970);
    roll(6, 6, 3); // 15: Big wins, two sixes
    vi.advanceTimersByTime(LEAGUE.timers.sicBoBetMs + LEAGUE.timers.sicBoShakeMs + 10);
    expect(t.view(s.a.id)).toMatchObject({ phase: 'result', dice: [6, 6, 3] });
    expect(wallet(s, s.a.id)).toBe(970 + 40 + 30);
    expect(wallet(s, s.b.id)).toBe(950);
    expect(s.balanced()).toBe(true);
    expect(s.toasts.some((x) => /total 15, Big/.test(x))).toBe(true);
  });

  it('clear takes back this window’s bets; limits hold', () => {
    const s = setup();
    const t = new SicBoTable(tableById('sic-bo-1')!, s.runtime);
    t.join(s.a.id);
    t.handle(s.a.id, op('sic-bo-1', { op: 'bet', spot: 'big', amount: 400 }));
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'bet', spot: 'big', amount: 200 }))).toMatch(/1–500/);
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'clear' }))).toBeNull();
    expect(wallet(s, s.a.id)).toBe(1000);
    expect(t.view(s.a.id).myBets).toHaveLength(0);
  });
});

describe('craps', () => {
  it('a Pass bet rides from the come-out to its point across rolls, with odds, and settles once', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    const cycle = LEAGUE.timers.crapsBetMs + LEAGUE.timers.crapsRollMs + LEAGUE.timers.crapsResultMs + 10;
    t.join(s.a.id);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'come', amount: 10 }))).toMatch(/once a point is set/);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }))).toBeNull();
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'horn', amount: 6 }))).toMatch(/multiples of 4/);
    roll(2, 4); // come-out 6: the point
    vi.advanceTimersByTime(cycle);
    let v = t.view(s.a.id);
    expect(v).toMatchObject({ point: 6, phase: 'betting' });
    expect(v.myBets).toEqual([expect.objectContaining({ spot: 'pass', payout: null, fresh: false })]);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }))).toMatch(/come-out/);
    const pass = v.myBets[0].id;
    expect(t.handle(s.a.id, op('craps-1', { op: `bet`, spot: `odds:${pass}`, amount: 40 }))).toMatch(/3×/);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: `odds:${pass}`, amount: 25 }))).toBeNull();
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'point_8', amount: 12 }))).toBeNull();
    expect(wallet(s, s.a.id)).toBe(1000 - 10 - 25 - 12);
    roll(5, 4); // 9: nothing decided
    vi.advanceTimersByTime(cycle);
    expect(t.view(s.a.id).myBets.map((b) => b.spot).sort()).toEqual(['pass', 'point_8']);
    roll(4, 2); // 6: point made. Pass 10 + odds 25 at 6:5 (30); place 8 stays.
    vi.advanceTimersByTime(cycle - LEAGUE.timers.crapsResultMs);
    v = t.view(s.a.id);
    expect(v.point).toBeNull();
    expect(v.call).toMatch(/point is made/);
    expect(wallet(s, s.a.id)).toBe(1000 - 10 - 25 - 12 + 20 + 25 + 30);
    expect(s.balanced()).toBe(true);
    // Each wager settled exactly once; the place bet is still open, in the newest round.
    const rows = s.ledger.db.prepare('SELECT spec, status FROM wagers ORDER BY created_at').all() as { spec: string; status: string }[];
    expect(rows.map((r) => [JSON.parse(r.spec).spot, r.status])).toEqual([['pass', 'settled'], ['point_8', 'open']]);
    // A restart voids the open round and refunds the place bet.
    t.shutdown();
    expect(wallet(s, s.a.id)).toBe(1000 - 10 - 25 + 20 + 25 + 30);
    expect(s.balanced()).toBe(true);
  });

  it('seven out takes the line and passes the dice', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    const cycle = LEAGUE.timers.crapsBetMs + LEAGUE.timers.crapsRollMs + LEAGUE.timers.crapsResultMs + 10;
    t.join(s.a.id); t.join(s.b.id);
    expect(t.view(null).shooter).toBe('Ace');
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }));
    t.handle(s.b.id, op('craps-1', { op: 'bet', spot: 'dont_pass', amount: 10 }));
    roll(4, 4); vi.advanceTimersByTime(cycle);
    roll(3, 4); vi.advanceTimersByTime(cycle - LEAGUE.timers.crapsResultMs);
    expect(t.view(null)).toMatchObject({ point: null, shooter: 'Bee', call: expect.stringMatching(/Seven out/) });
    expect(wallet(s, s.a.id)).toBe(990);
    expect(wallet(s, s.b.id)).toBe(1010);
    expect(s.balanced()).toBe(true);
  });
});

describe('the Roll button', () => {
  it('rolls at once when everyone here with a bet has pressed it; spectators and the clock still work', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    expect(t.handle(s.a.id, op('craps-1', { op: 'roll' }))).toMatch(/Place a bet/);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }))).toBeNull();
    expect(t.handle(s.b.id, op('craps-1', { op: 'bet', spot: 'field', amount: 10 }))).toBeNull();
    expect((t.view(s.a.id) as CrapsView).roll).toEqual({ can: true, ready: false, waiting: 2 });
    roll(3, 4);
    expect(t.handle(s.a.id, op('craps-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id)).toMatchObject({ phase: 'betting', roll: { can: false, ready: true, waiting: 1 } });
    expect(t.handle(s.b.id, op('craps-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('live'); // no waiting for the clock
    vi.advanceTimersByTime(LEAGUE.timers.crapsRollMs + 10);
    expect(t.view(s.a.id)).toMatchObject({ phase: 'result', dice: [3, 4] });
    expect(t.handle(s.a.id, op('craps-1', { op: 'roll' }))).toMatch(/already rolling|Place a bet/);
    expect(s.balanced()).toBe(true);
    // Next roll, alone: one press and the dice go. A player who walked away doesn't hold it up.
    vi.advanceTimersByTime(LEAGUE.timers.crapsResultMs + 10);
    t.part(s.b.id);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'field', amount: 10 }))).toBeNull();
    roll(1, 1);
    expect(t.handle(s.a.id, op('craps-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('live');
  });

  it('sic bo shakes the same way', () => {
    const s = setup();
    const t = new SicBoTable(tableById('sic-bo-1')!, s.runtime);
    t.join(s.a.id);
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'bet', spot: 'big', amount: 20 }))).toBeNull();
    roll(2, 3, 4);
    expect(t.handle(s.a.id, op('sic-bo-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('live');
  });
});

describe('Big Six', () => {
  it('pays the segment the wheel stops on', () => {
    const s = setup();
    const t = new WheelTable(tableById('big-six-1')!, s.runtime);
    t.join(s.a.id);
    t.handle(s.a.id, op('big-six-1', { op: 'bet', spot: 'five', amount: 10 }));
    t.handle(s.a.id, op('big-six-1', { op: 'bet', spot: 'one', amount: 10 }));
    expect(t.handle(s.a.id, op('big-six-1', { op: 'bet', spot: 'joker', amount: 10 }))).toMatch(/Pick/);
    script.push(WHEEL_SEGMENTS.indexOf('five'));
    vi.advanceTimersByTime(LEAGUE.timers.wheelBetMs + LEAGUE.timers.wheelSpinMs + 10);
    expect(t.view(s.a.id)).toMatchObject({ landed: 'five', phase: 'result' });
    expect(wallet(s, s.a.id)).toBe(980 + 60);
    expect(s.balanced()).toBe(true);
  });
});

describe('keno', () => {
  it('tickets ride one draw; balls come out one at a time and hits are counted', () => {
    const s = setup();
    const t = new KenoTable(tableById('keno-1')!, s.runtime);
    t.join(s.a.id);
    expect(t.handle(s.a.id, op('keno-1', { op: 'bet', numbers: [1, 2, 3, 4, 5], amount: 10 }))).toBeNull();
    expect(t.handle(s.a.id, op('keno-1', { op: 'bet', numbers: [1, 1], amount: 10 }))).toMatch(/different numbers/);
    for (let i = 0; i < 4; i++) t.handle(s.a.id, op('keno-1', { op: 'bet', numbers: [80 - i], amount: 1 }));
    expect(t.handle(s.a.id, op('keno-1', { op: 'bet', numbers: [50], amount: 1 }))).toMatch(/Up to 5 tickets/);
    // Fisher–Yates with j = i every time leaves the pool in order: the draw is the top 20 balls.
    for (let i = 79; i > 0; i--) script.push(i);
    vi.advanceTimersByTime(LEAGUE.timers.kenoBetMs + LEAGUE.timers.kenoBallMs * 3);
    const mid = t.view(s.a.id);
    expect(mid.phase).toBe('live');
    expect(mid.drawn.length).toBeGreaterThanOrEqual(3);
    expect(mid.drawn.length).toBeLessThan(20);
    vi.advanceTimersByTime(LEAGUE.timers.kenoBallMs * 20);
    const v = t.view(s.a.id);
    expect(v.phase).toBe('result');
    expect(v.drawn).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const five = v.myBets.find((b) => b.spot === 'pick-5')!;
    expect(five).toMatchObject({ hits: 5, payout: 6000 }); // 600× for five of five
    expect(v.myBets.filter((b) => b.spot === 'pick-1').every((b) => b.payout === 0)).toBe(true);
    expect(wallet(s, s.a.id)).toBe(1000 - 14 + 6000);
    expect(s.balanced()).toBe(true);
  });
});

describe('bingo', () => {
  it('cards are dealt on purchase, 30 balls come out, lines pay', () => {
    const s = setup();
    const t = new BingoTable(tableById('bingo-1')!, s.runtime);
    t.join(s.a.id);
    for (let i = 0; i < 4; i++) expect(t.handle(s.a.id, op('bingo-1', { op: 'bet', amount: 10 }))).toBeNull();
    expect(t.handle(s.a.id, op('bingo-1', { op: 'bet', amount: 10 }))).toMatch(/Up to 4 cards/);
    const cards = t.view(s.a.id).myBets;
    expect(cards.every((c) => c.numbers!.length === 25 && c.numbers![12] === 0)).toBe(true);
    vi.advanceTimersByTime(LEAGUE.timers.bingoBetMs + LEAGUE.timers.bingoBallMs * 31 + 10);
    const v = t.view(s.a.id);
    expect(v.phase).toBe('result');
    expect(v.drawn).toHaveLength(30);
    const paid = v.myBets.reduce((a, b) => a + b.payout!, 0);
    expect(wallet(s, s.a.id)).toBe(1000 - 40 + paid);
    expect(v.myBets.every((b) => typeof b.hits === 'number')).toBe(true);
    expect(s.balanced()).toBe(true);
  });
});

describe('Red Dog', () => {
  it('ante, the spread, a raise while it’s up, and the payout the rules say', () => {
    const s = setup();
    const t = new RedDogTable(tableById('rd-1')!, s.runtime);
    const T = LEAGUE.timers;
    t.join(s.a.id);
    // Play hands until one opens with a spread, then raise on it.
    for (let hand = 0; hand < 40; hand++) {
      expect(t.handle(s.a.id, op('rd-1', { op: 'bet', spot: 'ante', amount: 10 }))).toBeNull();
      vi.advanceTimersByTime(T.redDogBetMs + 10);
      const v = t.view(s.a.id);
      expect(v.cards).toHaveLength(2);
      if (v.deciding) {
        expect(t.handle(s.a.id, op('rd-1', { op: 'raise' }))).toBeNull();
        expect(t.handle(s.a.id, op('rd-1', { op: 'raise' }))).toMatch(/already raised/);
        expect(t.view(s.a.id).myBets[0]).toMatchObject({ amount: 10, odds: 10 });
        vi.advanceTimersByTime(T.redDogDecideMs + T.redDogCardMs * 2 + 10);
        const r = t.view(s.a.id);
        expect(r.phase).toBe('result');
        expect(r.cards).toHaveLength(3);
        expect(r.myBets[0].payout).toBe(rdPayout(r.cards as never, 10, 10));
        expect(s.balanced()).toBe(true);
        return;
      }
      expect(t.handle(s.a.id, op('rd-1', { op: 'raise' }))).toMatch(/only raise while the spread/);
      vi.advanceTimersByTime(T.redDogCardMs * 4 + T.redDogResultMs + 10);
    }
    throw new Error('no spread in 40 hands');
  });
});
