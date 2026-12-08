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
const { BaccaratTable } = await import('../src/tables/baccaratTable.js');
const { RouletteTable } = await import('../src/tables/rouletteTable.js');
const { rdOutcome, rdPayout } = await import('../../shared/src/reddog.js');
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
/** Step the fake clock until a condition holds (timings vary with the cards). */
const until = (ok: () => boolean, max = 120_000) => { for (let t = 0; t < max && !ok(); t += 50) vi.advanceTimersByTime(50); expect(ok()).toBe(true); };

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

describe('craps: Don’t Come', () => {
  const cycle = () => LEAGUE.timers.crapsBetMs + LEAGUE.timers.crapsRollMs + LEAGUE.timers.crapsResultMs + 10;
  const dc = (t: InstanceType<typeof CrapsTable>, pid: string) => t.view(pid).myBets.filter((b) => b.spot === 'dont_come' && b.payout == null);

  it('opens after the point, travels to its own number, and wins with lay odds on the seven out', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    t.join(s.a.id);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'dont_come', amount: 10 }))).toMatch(/once a point is set/);
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }));
    roll(4, 4); vi.advanceTimersByTime(cycle()); // point 8
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'dont_come', amount: 10 }))).toBeNull();
    roll(2, 2); vi.advanceTimersByTime(cycle()); // 4: Don't Come moves behind the 4
    const [bet] = dc(t, s.a.id);
    expect(bet).toMatchObject({ point: 4, amount: 10 });
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: `odds:${bet.id}`, amount: 40 }))).toMatch(/3×/);
    expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: `odds:${bet.id}`, amount: 30 }))).toBeNull(); // lay 30 to win 15
    expect(wallet(s, s.a.id)).toBe(1000 - 10 - 10 - 30);
    roll(3, 4); vi.advanceTimersByTime(cycle()); // seven out: pass loses, Don't Come wins 10 + lay 15
    expect(dc(t, s.a.id)).toEqual([]);
    expect(wallet(s, s.a.id)).toBe(1000 - 10 - 10 - 30 + 20 + 30 + 15);
    expect(s.balanced()).toBe(true);
  });

  it('first roll: 2 or 3 wins, 12 pushes, 7 or 11 loses; its own number loses once it has travelled', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    t.join(s.a.id);
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }));
    roll(3, 3); vi.advanceTimersByTime(cycle()); // point 6
    let w = wallet(s, s.a.id);
    const step = (d1: number, d2: number, delta: number) => {
      expect(t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'dont_come', amount: 10 }))).toBeNull();
      roll(d1, d2); vi.advanceTimersByTime(cycle());
      w += delta;
      expect(wallet(s, s.a.id)).toBe(w);
    };
    step(1, 2, +10); // 3 wins
    step(1, 1, +10); // 2 wins
    step(6, 6, 0); // 12 pushes
    step(5, 6, -10); // 11 loses
    step(4, 5, -10); // 9: travels to the 9 (stake still out)
    expect(dc(t, s.a.id)).toEqual([expect.objectContaining({ point: 9 })]);
    roll(5, 4); vi.advanceTimersByTime(cycle()); // the 9 again: Don't Come on 9 loses
    expect(dc(t, s.a.id)).toEqual([]);
    expect(wallet(s, s.a.id)).toBe(w);
    expect(s.balanced()).toBe(true);
  });

  it('works through the come-out with its lay odds off: a 7 wins the flat bet, its number loses it, odds come back', () => {
    const s = setup();
    const t = new CrapsTable(tableById('craps-1')!, s.runtime);
    t.join(s.a.id);
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'pass', amount: 10 }));
    roll(4, 4); vi.advanceTimersByTime(cycle()); // point 8
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'dont_come', amount: 10 }));
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: 'dont_come', amount: 10 })); // adds to the same fresh bet
    roll(4, 5); vi.advanceTimersByTime(cycle()); // to the 9 (20 chips)
    const [b9] = dc(t, s.a.id);
    expect(b9).toMatchObject({ point: 9, amount: 20 });
    t.handle(s.a.id, op('craps-1', { op: 'bet', spot: `odds:${b9.id}`, amount: 30 }));
    roll(5, 3); vi.advanceTimersByTime(cycle()); // 8: point made, table goes back to the come-out
    expect(t.view(s.a.id).point).toBeNull();
    const before = wallet(s, s.a.id);
    roll(3, 4); vi.advanceTimersByTime(cycle()); // come-out 7: Don't Come wins 20, the lay odds come back untouched
    expect(wallet(s, s.a.id)).toBe(before + 40 + 30);
    expect(dc(t, s.a.id)).toEqual([]);
    expect(s.balanced()).toBe(true);
  });
});

describe('the Big Six Spin button', () => {
  it('spins at once when the only bettor presses it', () => {
    const s = setup();
    const t = new WheelTable(tableById('big-six-1')!, s.runtime);
    t.join(s.a.id);
    expect(t.handle(s.a.id, op('big-six-1', { op: 'roll' }))).toMatch(/Place a bet/);
    expect(t.handle(s.a.id, op('big-six-1', { op: 'bet', spot: WHEEL_SEGMENTS[0], amount: 10 }))).toBeNull();
    expect(t.view(s.a.id).roll).toMatchObject({ can: true, ready: false });
    expect(t.handle(s.a.id, op('big-six-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('live');
    expect(t.handle(s.a.id, op('big-six-1', { op: 'roll' }))).toMatch(/already spinning/);
    vi.advanceTimersByTime(LEAGUE.timers.wheelSpinMs + 10);
    expect(t.view(s.a.id).phase).toBe('result');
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
  it('two cards up first, Inside and Outside bets, the third card settles them', () => {
    const s = setup();
    const t = new RedDogTable(tableById('rd-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    const v = t.view(s.a.id);
    expect(v.phase).toBe('betting');
    expect(v.cards).toHaveLength(2);
    expect(v.spread).toBeGreaterThanOrEqual(1);
    expect(v.sides!.inside.ranks + v.sides!.outside.ranks).toBe(11);
    expect(t.handle(s.a.id, op('rd-1', { op: 'bet', spot: 'ante', amount: 10 }))).toMatch(/Inside or Outside/);
    expect(t.handle(s.a.id, op('rd-1', { op: 'bet', spot: 'inside', amount: 10 }))).toBeNull();
    expect(t.handle(s.a.id, op('rd-1', { op: 'bet', spot: 'outside', amount: 20 }))).toBeNull();
    expect(t.handle(s.b.id, op('rd-1', { op: 'bet', spot: 'outside', amount: 10 }))).toBeNull();
    until(() => t.view(s.a.id).phase === 'result');
    const r = t.view(s.a.id);
    expect(r.cards).toHaveLength(3);
    expect(r.outcome).toBe(rdOutcome(r.cards as never));
    const pay = (side: 'inside' | 'outside', amt: number) => rdPayout(r.cards as never, side, amt);
    expect(r.myBets.find((b) => b.spot === 'inside')!.payout).toBe(pay('inside', 10));
    expect(r.myBets.find((b) => b.spot === 'outside')!.payout).toBe(pay('outside', 20));
    expect(wallet(s, s.a.id)).toBe(1000 - 30 + pay('inside', 10) + pay('outside', 20));
    expect(wallet(s, s.b.id)).toBe(1000 - 10 + pay('outside', 10));
    expect(s.balanced()).toBe(true);
    // The next hand opens with two new cards.
    until(() => t.view(s.a.id).phase === 'betting');
    expect(t.view(s.a.id).cards).toHaveLength(2);
  });

  it('Draw: the third card comes as soon as everyone with a bet presses it', () => {
    const s = setup();
    const t = new RedDogTable(tableById('rd-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    t.handle(s.a.id, op('rd-1', { op: 'bet', spot: 'inside', amount: 10 }));
    t.handle(s.b.id, op('rd-1', { op: 'bet', spot: 'outside', amount: 10 }));
    expect(t.handle(s.a.id, op('rd-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id)).toMatchObject({ phase: 'betting', roll: { ready: true, waiting: 1 } });
    expect(t.handle(s.b.id, op('rd-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('live');
    expect(t.view(s.a.id).cards).toHaveLength(3);
    expect(t.handle(s.a.id, op('rd-1', { op: 'roll' }))).toMatch(/already out/);
  });
});

describe('Roulette Spin button', () => {
  it('spins once every bettor here has pressed it', () => {
    const s = setup();
    const t = new RouletteTable(tableById('rl-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    expect(t.spinNow(s.a.id)).toMatch(/Place a bet/);
    expect(t.bet(s.a.id, 'red', [], 10)).toBeNull();
    expect(t.bet(s.b.id, 'black', [], 10)).toBeNull();
    expect(t.spinNow(s.a.id)).toBeNull();
    expect(t.view(s.a.id)).toMatchObject({ phase: 'betting', roll: { ready: true, can: false, waiting: 1 } });
    expect(t.spinNow(s.b.id)).toBeNull();
    expect(t.view(s.a.id).phase).toBe('spinning');
    expect(t.spinNow(s.a.id)).toMatch(/already spinning/);
    until(() => t.view(s.a.id).phase === 'result');
    expect(s.balanced()).toBe(true);
  });
});

describe('Baccarat Deal button', () => {
  it('deals once every bettor here has pressed it; the clock still deals for everyone else', () => {
    const s = setup();
    const t = new BaccaratTable(tableById('bac-1')!, s.runtime);
    t.join(s.a.id); t.join(s.b.id);
    expect(t.handle(s.a.id, op('bac-1', { op: 'roll' }))).toMatch(/Place a bet/);
    t.handle(s.a.id, op('bac-1', { op: 'bet', spot: 'banker', amount: 10 }));
    t.handle(s.b.id, op('bac-1', { op: 'bet', spot: 'player', amount: 10 }));
    expect(t.handle(s.a.id, op('bac-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id)).toMatchObject({ phase: 'betting', roll: { ready: true, can: false, waiting: 1 } });
    expect(t.handle(s.b.id, op('bac-1', { op: 'roll' }))).toBeNull();
    expect(t.view(s.a.id).phase).toBe('dealing');
    expect(t.handle(s.a.id, op('bac-1', { op: 'roll' }))).toMatch(/already out/);
    until(() => t.view(s.a.id).phase === 'result');
    expect(s.balanced()).toBe(true);
    until(() => t.view(s.a.id).phase === 'betting');
    expect(t.view(s.a.id).roll).toMatchObject({ ready: false, can: false });
  });
});
