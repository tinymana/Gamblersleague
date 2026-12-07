import { describe, expect, it } from 'vitest';
import { c, freshDeck, seededRng, shuffle, type Card } from '../src/cards.js';
import { act, legal, startHand, startStud, type HandState, type PlayerState } from '../src/holdem.js';
import { highSpadeInHole, omahaLow8 } from '../src/handRank.js';
import { evaluatorFor, madeCommunity, waysFor } from '../src/pokerGames.js';
import { compareHands } from '../src/poker.js';

const cards = (s: string) => s.split(' ').map(c);
/** A deck that pops `seq` in order ('X' = any unused card, e.g. a burn), then filler. */
function deckOf(seq: string[]): Card[] {
  const named = seq.filter((x) => x !== 'X').map(c);
  const filler = freshDeck().filter((x) => !named.some((y) => y.r === x.r && y.s === x.s));
  const order = seq.map((x) => (x === 'X' ? filler.pop()! : c(x)));
  return [...filler, ...order.reverse()];
}
/** Hole cards in deal order: a card to each seat from the left of the button, round by round. */
function dealOrder(holes: string[][], button: number): string[] {
  const n = holes.length, out: string[] = [];
  for (let r = 0; r < holes[0].length; r++) for (let k = 1; k <= n; k++) out.push(holes[(button + k) % n][r]);
  return out;
}
const seats = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'P' + i, stack }));
const total = (s: HandState) => s.players.reduce((a, p) => a + p.stack, 0);
const pid = (s: HandState) => s.players[s.toAct!].id;
/** Check or call through to the end. */
function checkDown(s: HandState) {
  for (let k = 0; k < 200 && !s.result; k++) {
    const L = legal(s)!;
    if (L.canDiscard) act(s, pid(s), { type: 'discard', index: 0 });
    else act(s, pid(s), L.canCheck ? { type: 'check' } : { type: 'call' });
  }
}

describe('pot limit', () => {
  it('caps a raise at the pot after calling', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, holeCards: 4, deck: shuffle(freshDeck(), seededRng(1)), structure: { kind: 'pl' } });
    // UTG faces 10 into a pot of 15: call 10, then raise by 25 → to 35.
    expect(legal(s)).toMatchObject({ call: 10, minRaiseTo: 20, maxRaiseTo: 35 });
    expect(act(s, 'P0', { type: 'raise', to: 36 })).toMatch(/most you can raise is to 35/);
    expect(act(s, 'P0', { type: 'raise', to: 35 })).toBeNull();
    // Small blind: pot 50, call 30 → raise by 80 → to 115.
    expect(legal(s)).toMatchObject({ call: 30, maxRaiseTo: 115 });
  });
});

describe('Omaha Hi-Lo', () => {
  const o8 = { evaluate: evaluatorFor('omaha-hi-lo'), ways: waysFor('omaha-hi-lo'), holeCards: 4, structure: { kind: 'fl' as const, small: 10, big: 20, cap: 4 } };
  // Button P0; small blind P1 (folds, leaving 5 dead), big blind P2.
  const holes = [['As', '2s', 'Jd', '10c'], ['4c', '4d', 'Qh', 'Qs'], ['Kh', 'Kd', 'Qc', '9s']];

  it('splits high and low, the odd chip to the high', () => {
    const deck = deckOf([...dealOrder(holes, 0), 'X', '3h', '5d', '8c', 'X', 'Kc', 'X', '7h']);
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck, ...o8 });
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'fold' });
    checkDown(s);
    const pot = s.result!.pots[0];
    expect(pot.amount).toBe(25);
    expect(pot.split).toEqual([
      { label: 'High', winners: ['P2'], amount: 13, handName: 'Three Kings' },
      { label: 'Low', winners: ['P0'], amount: 12, handName: 'Seven-Five low' },
    ]);
    expect(s.result!.payouts).toMatchObject({ P0: 12, P2: 13 });
    expect(total(s)).toBe(3000);
  });

  it('no qualifying low: the high takes the whole pot', () => {
    const deck = deckOf([...dealOrder(holes, 0), 'X', '9h', '10d', 'Jc', 'X', 'Kc', 'X', '6h']);
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck, ...o8 });
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'fold' });
    checkDown(s);
    expect(s.result!.pots[0].split).toHaveLength(1);
    expect(s.result!.payouts.P2).toBe(25);
  });

  it('a low uses exactly two hole cards and three from the board', () => {
    expect(omahaLow8(cards('As 2s 3s 4s'), cards('5d 6d Kc Qc Jc'))).toBeNull(); // only two low board cards
    expect(omahaLow8(cards('As 2s Kd Kc'), cards('3d 4d 5c Qc Jc'))!.name).toMatch(/Wheel/);
    expect(omahaLow8(cards('As Ad Kd Kc'), cards('2d 3d 4c 5c 9c'))).toBeNull(); // one low hole card isn't enough
    expect(omahaLow8(cards('As 9d 2d Kc'), cards('3d 4d 9c Qc Jc'))).toBeNull(); // no five different ranks of eight or lower
  });

  it('shows both halves for the hand you hold', () => {
    expect(madeCommunity('omaha-hi-lo', cards('As 2s Jd 10c'), cards('3h 5d 8c'), null)).toBe('Ace high · Eight-Five low');
    expect(madeCommunity('omaha-hi-lo', cards('Kh Kd Qc 9s'), cards('3h 5d 8c'), null)).toBe('Pair of Kings · no low');
  });
});

describe('Big O', () => {
  it('deals five cards and plays two of them', () => {
    const s = startHand({ seats: seats(1000, 1000), button: 0, sb: 5, bb: 10, holeCards: 5, deck: shuffle(freshDeck(), seededRng(9)), evaluate: evaluatorFor('big-o'), ways: waysFor('big-o'), structure: { kind: 'pl' } });
    expect(s.players.every((p) => p.hole.length === 5)).toBe(true);
    checkDown(s);
    expect(s.result!.showdown).toBe(true);
    expect(total(s)).toBe(2000);
  });
});

describe('Double Board Hold’em', () => {
  it('splits the pot between the best hand on each board', () => {
    // Heads-up, button P0 (small blind): P1 gets the first card.
    const holes = [['As', 'Ad'], ['7c', '7h']];
    const deck = deckOf([...dealOrder(holes, 0),
      'X', '2c', '5d', '9s', 'X', '7d', '2h', 'Qs', // two flops
      'X', 'Jh', 'X', '4c', // two turns
      'X', 'Kc', 'X', '3d']); // two rivers
    const s = startHand({ seats: seats(1000, 1000), button: 0, sb: 5, bb: 10, deck, boards: 2, ways: waysFor('double-board') });
    checkDown(s);
    expect(s.board.map((x) => x.r)).toEqual(['2', '5', '9', 'J', 'K']);
    expect(s.board2!.map((x) => x.r)).toEqual(['7', '2', 'Q', '4', '3']);
    expect(s.result!.pots[0].split!.map((x) => [x.label, x.winners, x.amount])).toEqual([['Board A', ['P0'], 10], ['Board B', ['P1'], 10]]);
    expect(s.result!.handNames.P1).toBe('A: Pair of Sevens · B: Three Sevens');
  });
});

describe('Crazy Pineapple', () => {
  const cfg = { holeCards: 3, discardAfterFlop: true };
  it('everyone throws one card away after the flop betting, in order from the button', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(5)), ...cfg });
    expect(s.players.every((p) => p.hole.length === 3)).toBe(true);
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'call' });
    act(s, 'P2', { type: 'check' });
    expect(s.street).toBe('flop');
    expect(act(s, 'P1', { type: 'discard', index: 0 })).toMatch(/not time/);
    act(s, 'P1', { type: 'check' });
    act(s, 'P2', { type: 'check' });
    act(s, 'P0', { type: 'check' });
    expect(s.phase).toBe('discard');
    expect(legal(s)!.canDiscard).toBe(true);
    expect(pid(s)).toBe('P1');
    expect(act(s, 'P1', { type: 'check' })).toMatch(/Throw away/);
    const kept = s.players[1].hole.slice(1);
    act(s, 'P1', { type: 'discard', index: 0 });
    act(s, 'P2', { type: 'discard', index: 2 });
    expect(s.street).toBe('flop'); // the turn waits for the last discard
    act(s, 'P0', { type: 'discard', index: 1 });
    expect(s.street).toBe('turn');
    expect(s.board).toHaveLength(4);
    expect(s.players[1].hole).toEqual(kept);
    expect(s.players.every((p) => p.hole.length === 2)).toBe(true);
    expect(pid(s)).toBe('P1');
  });

  it('all in before the flop: the run-out still stops for the discards', () => {
    const s = startHand({ seats: seats(100, 100), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(6)), ...cfg });
    act(s, 'P0', { type: 'raise', to: 100 });
    act(s, 'P1', { type: 'call' });
    expect(s.result).toBeNull();
    expect(s.street).toBe('flop');
    expect(s.phase).toBe('discard');
    act(s, pid(s), { type: 'discard', index: 0 });
    act(s, pid(s), { type: 'discard', index: 0 });
    expect(s.result!.showdown).toBe(true);
    expect(s.board).toHaveLength(5);
    expect(total(s)).toBe(200);
  });
});

describe('High Chicago and Seven-Card Stud', () => {
  it('half to the high hand, half to the highest spade face down', () => {
    expect(highSpadeInHole(cards('Kh 2s 9s'))!.name).toBe('9♠ in the hole');
    expect(highSpadeInHole(cards('Kh 2d 9c'))).toBeNull();
    const ways = waysFor('high-chicago')!;
    // Spades face up don't count.
    const p = { hole: cards('2d 3c 4h'), up: cards('As Ks Qs Js') } as PlayerState;
    expect(ways[1].evaluate(p, {} as HandState)).toBeNull();
  });

  it('random hands: the spade half goes to the best spade in the hole, and chips are kept', () => {
    let splits = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = startStud({ seats: seats(500, 500, 500, 500), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: shuffle(freshDeck(), seededRng(seed)), wilds: 'none', ways: waysFor('high-chicago') });
      checkDown(s);
      expect(total(s)).toBe(2000);
      for (const pot of s.result!.pots) {
        const spade = pot.split?.find((x) => x.label === 'High spade');
        if (!spade) continue;
        splits++;
        const best = Math.max(...s.players.filter((q) => pot.eligible.includes(q.id)).map((q) => highSpadeInHole(q.hole)?.ranks[0] ?? 0));
        for (const w of spade.winners) expect(highSpadeInHole(s.players.find((q) => q.id === w)!.hole)!.ranks[0]).toBe(best);
      }
    }
    expect(splits).toBeGreaterThan(30);
  });

  it('plain stud has no wild cards', () => {
    const s = startStud({ seats: seats(500, 500), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: shuffle(freshDeck(), seededRng(3)), wilds: 'none' });
    expect(compareHands(s.evaluate(cards('Qs Qd 2c 7h 9d'), []), s.evaluate(cards('Qc Qh 2d 7c 9h'), []))).toBe(0);
    expect(s.evaluate(cards('Qs Qd 2c 7h 9d 3s 4c'), []).name).toBe('Pair of Queens');
    checkDown(s);
    expect(total(s)).toBe(1000);
  });
});

describe('444', () => {
  const ev = evaluatorFor('444');
  it('every four is wild, in the hand or on the board', () => {
    expect(ev(cards('4h 4c 9s 2d'), cards('Ah Ad Ac 7s 8d')).name).toBe('Five Aces');
    // A board four is wild for everyone, assigned freely by each player.
    expect(ev(cards('Kh Qh 2c 3c'), cards('4s Jh 10h 7d 8d')).name).toBe('Royal flush');
    expect(ev(cards('2c 2d 7s 9h'), cards('4s Kd Qh 5c 3s')).name).toBe('Three Twos');
  });
  it('plays any number of your own cards, none to all four', () => {
    expect(ev(cards('2c 3d 7s 9h'), cards('Ah Kh Qh Jh 10h')).name).toBe('Royal flush'); // the board plays
    expect(ev(cards('Ks Kd Kh Kc'), cards('2s 7d 9h Jc 3s')).name).toBe('Four Kings');
  });
  it('five of a kind beats a straight flush, and equal hands tie however many wilds they used', () => {
    const fiveNines = ev(cards('9s 9d 4c 2h'), cards('9h 9c Kd 7s 3d'));
    const straightFlush = ev(cards('Js 10s 2d 3c'), cards('9s Qs Ks 6h 6d'));
    expect(fiveNines.name).toBe('Five Nines');
    expect(straightFlush.name).toBe('Straight flush, King high');
    expect(compareHands(fiveNines, straightFlush)).toBeGreaterThan(0);
    const oneWild = ev(cards('4c 2d 3h 7c'), cards('As Ad Kh Qd 9c'));
    const natural = ev(cards('Ac 2h 3s 7d'), cards('As Ad Kh Qd 9c'));
    expect(oneWild.name).toBe('Three Aces');
    expect(compareHands(oneWild, natural)).toBe(0);
  });
});

describe('Five-Card Draw', () => {
  const cfg = { holeCards: 5, draw: true, structure: { kind: 'fl' as const, small: 10, big: 20, cap: 4 } };
  it('a betting round, one draw of up to three cards in order from the button, then a last round', () => {
    const s = startHand({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(11)), ...cfg });
    expect(s.game).toBe('draw');
    expect(s.players.every((p) => p.hole.length === 5)).toBe(true);
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'call' });
    act(s, 'P2', { type: 'check' });
    expect(s.phase).toBe('draw');
    expect(pid(s)).toBe('P1');
    expect(act(s, 'P1', { type: 'check' })).toMatch(/Pick the cards/);
    expect(act(s, 'P1', { type: 'draw', indices: [0, 1, 2, 3] })).toMatch(/at most 3/);
    const kept = s.players[1].hole.slice(2);
    act(s, 'P1', { type: 'draw', indices: [0, 1] });
    expect(s.players[1].hole.slice(2)).toEqual(kept);
    expect(s.players[1].lastAction).toBe('draws 2');
    act(s, 'P2', { type: 'draw', indices: [] });
    expect(s.players[2].lastAction).toBe('stands pat');
    act(s, 'P0', { type: 'draw', indices: [4] });
    expect(s.phase).toBe('bet');
    expect(s.betSize).toBe(20); // big bets after the draw
    expect(pid(s)).toBe('P1');
    // No card is ever dealt twice.
    const all = s.players.flatMap((p) => p.hole).map((c) => c.r + c.s);
    expect(new Set(all).size).toBe(15);
    checkDown(s);
    expect(s.result!.showdown).toBe(true);
    expect(total(s)).toBe(3000);
  });

  it('all in before the draw: everyone still draws', () => {
    const s = startHand({ seats: seats(10, 1000), button: 0, sb: 5, bb: 10, deck: shuffle(freshDeck(), seededRng(12)), ...cfg });
    act(s, 'P0', { type: 'call' });
    expect(s.phase).toBe('draw');
    act(s, pid(s), { type: 'draw', indices: [0] });
    act(s, pid(s), { type: 'draw', indices: [1, 2] });
    expect(s.result!.showdown).toBe(true);
    expect(total(s)).toBe(1010);
  });

  it('bots stand pat on a made hand, keep pairs, and draw to flushes', async () => {
    const { botDraw } = await import('../src/pokerBot.js');
    expect(botDraw(cards('2h 3d 4s 5c 6h'))).toEqual([]); // straight
    expect(botDraw(cards('9h 9d Ks 4c 2h'))).toEqual([2, 3, 4]); // keep the pair
    expect(botDraw(cards('9h 9d Ks Kc 2h'))).toEqual([4]); // two pair: draw one
    expect(botDraw(cards('Ah 7h 4h 2h Kc'))).toEqual([4]); // four to a flush
    expect(botDraw(cards('5s 6d 7h 8c Kd'))).toEqual([4]); // open-ended straight draw
    expect(botDraw(cards('Ah Kd 7s 4c 2h'))).toEqual([2, 3, 4]); // keep the ace and king
  });
});
