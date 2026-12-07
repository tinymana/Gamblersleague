import { describe, expect, it } from 'vitest';
import { c, freshDeck, seededRng, shuffle, type Card } from '../src/cards.js';
import { act, buildPots, legal, potTotal, startHand, type HandState } from '../src/holdem.js';

/** A deck that deals the given hole cards (in deal order) then the board, then filler. */
function stacked(holes: string[][], board: string[] = []): Card[] {
  // Deal order: one card each starting left of the button, twice. Then burn, flop(3), burn, turn, burn, river.
  const n = holes.length;
  const order: Card[] = [];
  for (let r = 0; r < 2; r++) for (let k = 0; k < n; k++) order.push(c(holes[k][r]));
  const b = board.map(c);
  const filler = freshDeck().filter((x) => ![...order, ...b].some((y) => y.r === x.r && y.s === x.s));
  const seq = [...order, filler.pop()!, b[0], b[1], b[2], filler.pop()!, b[3], filler.pop()!, b[4]].filter(Boolean);
  // Cards are drawn from the end of the deck.
  return [...filler, ...seq.reverse()];
}
const seats = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'P' + i, stack }));
const chipsConserved = (s: HandState, start: number) => s.players.reduce((a, p) => a + p.stack, 0) === start;

describe('hold’em engine', () => {
  it('posts blinds and starts action left of the big blind', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(1)) });
    expect(s.sbSeat).toBe(1);
    expect(s.bbSeat).toBe(2);
    expect(s.players[s.toAct!].id).toBe('P3');
    expect(potTotal(s)).toBe(15);
    expect(s.players.every((p) => p.hole.length === 2)).toBe(true);
    expect(legal(s)).toMatchObject({ call: 10, canCheck: false, minRaiseTo: 20, maxRaiseTo: 1000 });
  });

  it('heads-up: the button posts the small blind and acts first preflop, last after', () => {
    const s = startHand({ seats: seats(500, 500), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(2)) });
    expect(s.sbSeat).toBe(0);
    expect(s.players[s.toAct!].id).toBe('P0');
    act(s, 'P0', { type: 'call' });
    expect(s.players[s.toAct!].id).toBe('P1'); // big blind option
    act(s, 'P1', { type: 'check' });
    expect(s.street).toBe('flop');
    expect(s.players[s.toAct!].id).toBe('P1');
  });

  it('everyone folds to a raise: the raiser takes the pot uncontested', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(3)) });
    expect(act(s, 'P0', { type: 'raise', to: 30 })).toBeNull();
    act(s, 'P1', { type: 'fold' });
    act(s, 'P2', { type: 'fold' });
    expect(s.result!.showdown).toBe(false);
    expect(s.result!.payouts.P0).toBe(45);
    expect(s.players.find((p) => p.id === 'P0')!.stack).toBe(1015);
    expect(chipsConserved(s, 3000)).toBe(true);
  });

  it('enforces the minimum raise, and a short all-in does not reopen raising', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000, 45), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(4)) });
    // P3 to act first (UTG); P0 button, P1 SB, P2 BB.
    act(s, 'P3', { type: 'call' });
    expect(act(s, 'P0', { type: 'raise', to: 15 })).toMatch(/minimum raise is to 20/);
    act(s, 'P0', { type: 'raise', to: 30 }); // raise of 20
    act(s, 'P1', { type: 'fold' });
    act(s, 'P2', { type: 'call' });
    // P3 goes all-in for 45: only 15 more than 30, short of a full raise (20).
    act(s, 'P3', { type: 'raise', to: 45 });
    expect(s.players[s.toAct!].id).toBe('P0');
    expect(legal(s)!.canRaise).toBe(false); // P0 already acted since the last full raise
    act(s, 'P0', { type: 'call' });
    expect(legal(s)!.canRaise).toBe(false);
    act(s, 'P2', { type: 'call' });
    expect(s.street).toBe('flop');
  });

  it('splits side pots between different winners and conserves chips', () => {
    // P0 (button) 100, P1 300, P2 300. P0 has aces, P1 kings, P2 queens; dry board.
    const deck = stacked([['Kh', 'Kd'], ['Qh', 'Qd'], ['Ah', 'Ad']], ['2c', '7s', '9d', '3h', '4s']);
    const s = startHand({ seats: seats(100, 300, 300), button: 0, sb: 5, bb: 10, deck });
    // Deal order starts left of the button: P1 gets Kh Kd, P2 Qh Qd, P0 Ah Ad.
    act(s, 'P0', { type: 'raise', to: 100 }); // all-in
    act(s, 'P1', { type: 'raise', to: 300 }); // all-in
    act(s, 'P2', { type: 'call' }); // all-in
    expect(s.result!.showdown).toBe(true);
    expect(s.board).toHaveLength(5);
    const [main, side] = s.result!.pots;
    expect(main).toMatchObject({ amount: 300, winners: ['P0'] });
    expect(side).toMatchObject({ amount: 400, winners: ['P1'] });
    expect(s.result!.payouts).toEqual({ P0: 300, P1: 400, P2: 0 });
    expect(chipsConserved(s, 700)).toBe(true);
  });

  it('returns an uncalled bet', () => {
    const s = startHand({ seats: seats(1000, 200), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(6)) });
    act(s, 'P0', { type: 'raise', to: 1000 }); // shove into a 200 stack
    act(s, 'P1', { type: 'call' }); // all-in for 200
    expect(s.result!.showdown).toBe(true);
    const p0 = s.players.find((p) => p.id === 'P0')!;
    // Whoever wins, P0 never loses more than 200.
    expect(p0.stack).toBeGreaterThanOrEqual(800);
    expect(chipsConserved(s, 1200)).toBe(true);
  });

  it('splits a tied pot and gives the odd chip left of the button', () => {
    // Board plays: a royal flush on board; everyone ties.
    const deck = stacked([['2c', '3d'], ['2d', '3c'], ['4c', '5d']], ['Ah', 'Kh', 'Qh', 'Jh', '10h']);
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck });
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'fold' }); // SB folds 5: pot 25, split two ways = 12 + 13
    act(s, 'P2', { type: 'check' });
    for (const st of ['flop', 'turn', 'river']) {
      expect(s.street).toBe(st);
      act(s, s.players[s.toAct!].id, { type: 'check' });
      act(s, s.players[s.toAct!].id, { type: 'check' });
    }
    expect(s.result!.pots[0].winners.sort()).toEqual(['P0', 'P2']);
    // Left of the button (P0) is P1 (folded), then P2: P2 gets the odd chip.
    expect(s.result!.payouts).toMatchObject({ P0: 12, P2: 13 });
    expect(chipsConserved(s, 3000)).toBe(true);
  });

  it('builds pots with folded money left in', () => {
    const pots = buildPots([{ id: 'A', total: 50, folded: false }, { id: 'B', total: 100, folded: true }, { id: 'C', total: 100, folded: false }]);
    expect(pots).toEqual([{ amount: 150, eligible: ['A', 'C'], contributors: ['A', 'B', 'C'] }, { amount: 100, eligible: ['C'], contributors: ['B', 'C'] }]);
  });

  it('random hands always conserve chips and finish', () => {
    const rng = seededRng(99);
    for (let h = 0; h < 400; h++) {
      const stacks = Array.from({ length: 2 + (h % 5) }, () => 20 + rng(500));
      const total = stacks.reduce((a, b) => a + b, 0);
      const s = startHand({ seats: seats(...stacks), button: h % stacks.length, sb: 5, bb: 10, deck: shuffle(freshDeck(), rng) });
      let guard = 0;
      while (!s.result && guard++ < 200) {
        const L = legal(s)!;
        const p = s.players[s.toAct!];
        const roll = rng(10);
        const a = roll < 2 ? { type: 'fold' as const } : roll < 4 && L.canRaise ? { type: 'raise' as const, to: rng(2) ? L.minRaiseTo : L.maxRaiseTo } : { type: 'call' as const };
        expect(act(s, p.id, a)).toBeNull();
      }
      expect(s.result).not.toBeNull();
      expect(chipsConserved(s, total)).toBe(true);
    }
  });
});
