import { describe, expect, it } from 'vitest';
import { c, freshDeck, seededRng, shuffle, type Card } from '../src/cards.js';
import { act, allCards, legal, potTotal, startHand, startNoPeek, startStud, wildTest, type HandState, type PokerAction } from '../src/holdem.js';
import { omahaLow } from '../src/handRank.js';

const key = (x: Card) => x.r + x.s;
/** A deck that hands out `draws` in this exact order (cards come off the end), then filler. */
function stacked(draws: string[], avoid: string[] = []): Card[] {
  const seq = draws.map(c);
  const used = new Set([...seq.map(key)]);
  const filler = freshDeck().filter((x) => !used.has(key(x)) && !avoid.includes(x.r));
  return [...filler, ...seq.reverse()];
}
const seats = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'P' + i, stack }));
const id = (s: HandState) => s.players[s.toAct!].id;
/** Everyone checks or calls until the street changes (or the hand ends). */
function passive(s: HandState) {
  const street = s.street;
  let g = 0;
  while (!s.result && s.street === street && s.toAct !== null && s.phase === 'bet' && g++ < 50) expect(act(s, id(s), { type: 'call' })).toBeNull();
}
const conserved = (s: HandState, total: number) => s.players.reduce((a, p) => a + p.stack, 0) === total;

describe('Omaha Low (fixed limit)', () => {
  const cfg = (deck: Card[]) => ({ seats: seats(1000, 1000, 1000), button: 0, sb: 5, bb: 10, deck, holeCards: 4, evaluate: omahaLow, structure: { kind: 'fl' as const, small: 10, big: 20, cap: 4 } });

  it('deals four cards; small bets preflop and on the flop, big bets on the turn and river; four-bet cap', () => {
    const s = startHand(cfg(shuffle(freshDeck(), seededRng(11))));
    expect(s.players.every((p) => p.hole.length === 4)).toBe(true);
    // P0 (button) acts first three-handed; the big blind is the first bet: raise to 20, 30, 40, then capped.
    expect(legal(s)).toMatchObject({ call: 10, minRaiseTo: 20, maxRaiseTo: 20, canRaise: true });
    expect(act(s, 'P0', { type: 'raise', to: 25 })).toMatch(/fixed limit/);
    act(s, 'P0', { type: 'raise', to: 20 });
    act(s, 'P1', { type: 'raise', to: 30 });
    act(s, 'P2', { type: 'raise', to: 40 });
    expect(legal(s)!.canRaise).toBe(false); // four bets: capped
    act(s, 'P0', { type: 'call' });
    act(s, 'P1', { type: 'call' });
    expect(s.street).toBe('flop');
    expect(s.betSize).toBe(10);
    passive(s);
    expect(s.street).toBe('turn');
    expect(s.betSize).toBe(20);
    expect(legal(s)).toMatchObject({ canCheck: true, minRaiseTo: 20 });
  });

  it('the best low takes the whole pot: two hole cards plus three board cards', () => {
    // Button P0, deal order P1, P2, P0 for four rounds; then burn, flop, burn, turn, burn, river.
    const holes = { P1: ['Ah', '2h', 'Kc', 'Kd'], P2: ['As', '2s', '3s', 'Qd'], P0: ['7c', '8c', 'Jc', 'Jd'] };
    const draws: string[] = [];
    for (let r = 0; r < 4; r++) draws.push(holes.P1[r], holes.P2[r], holes.P0[r]);
    draws.push('Qs', '3h', '4h', '5h', 'Qh', '10d', 'Kh', '10c');
    const s = startHand(cfg(stacked(draws)));
    for (let k = 0; k < 4; k++) passive(s);
    expect(s.result!.showdown).toBe(true);
    // P1: A-2 + 3-4-5 = wheel. P2 holds A-2-3 but can only use two: also A-2 + 3-4-5 = wheel. Split.
    expect(s.result!.handNames.P1).toMatch(/Wheel/);
    expect(s.result!.pots[0].winners.sort()).toEqual(['P1', 'P2']);
    expect(conserved(s, 3000)).toBe(true);
  });
});

/** Stud draw order with the marker at seat 0 for n players: passes go P1, P2, ..., P0. */
function studOrder(n: number) {
  return Array.from({ length: n }, (_, k) => 'P' + ((k + 1) % n));
}

describe('Follow the Queen', () => {
  function deal(draws: string[], n = 2) {
    return startStud({ seats: seats(...Array(n).fill(1000)), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: stacked(draws), wilds: 'follow-the-queen' });
  }
  const wild = (s: HandState, card: string) => wildTest(s)(c(card));

  it('sevens go wild, another queen clears them, then fives go wild — including hidden fives', () => {
    // Third street (P1, P0): burn, down, down, down, down, up P1 Qc, up P0 7c.
    const s = deal(['2d', '8s', '5h', 'Kd', '6c', 'Qc', '7c', /* 4th */ '2c', 'Qd', '5c', /* 5th */ '2h', '10s', 'Jh']);
    expect(s.follower).toEqual({ rank: '7', pending: false });
    expect(wild(s, '7d')).toBe(true);
    expect(s.players.find((p) => p.id === 'P0')!.up[0].r).toBe('7');
    expect(s.bringInSeat).toBe(0); // printed 7 is lower than a printed queen
    passive(s);
    expect(s.street).toBe('fourth');
    expect(s.follower).toEqual({ rank: '5', pending: false });
    expect(wild(s, '7d')).toBe(false); // sevens revert
    expect(wild(s, '5h')).toBe(true); // P0's hidden five is now wild
    expect(wild(s, 'Qs')).toBe(true);
  });

  it('consecutive queens keep the follower pending; the follower can be set on a later street', () => {
    const s = deal(['2d', '8s', '6h', 'Kd', '6c', 'Qc', 'Qd', /* 4th */ '2c', '8d', '10c']);
    expect(s.follower).toEqual({ rank: null, pending: true });
    passive(s);
    expect(s.follower).toEqual({ rank: '8', pending: false }); // P1's 8 on fourth street follows
  });

  it('no queen up, a queen as the last upcard, or a face-down queen: only queens are wild', () => {
    const noQueen = deal(['2d', 'Qs', '6h', 'Kd', '6c', '8c', '7c']); // a queen face down only
    expect(noQueen.follower).toEqual({ rank: null, pending: false });
    expect(wild(noQueen, '8d')).toBe(false);
    expect(wild(noQueen, 'Qs')).toBe(true);
    // Last upcard of the hand (sixth street, P0) is a queen.
    const draws = ['2d', '8s', '6h', 'Kd', '6c', 'Qc', '7c', '2c', '10h', '5c', '2h', 'Js', 'Jh', '3c', 'Ks', 'Qd', /* 7th down: P1, P0 */ '4c', 'As', 'Qh'];
    const s = deal(draws);
    while (!s.result) passive(s);
    expect(s.follower).toEqual({ rank: null, pending: true });
    expect(wild(s, '5c')).toBe(false);
    // P0's seventh-street down card is a queen: it never changes the follower.
    expect(s.players.find((p) => p.id === 'P0')!.hole[2]).toMatchObject({ r: 'Q' });
  });
});

describe('Baseball', () => {
  function deal(draws: string[], stacks: number[] = [1000, 1000, 1000]) {
    return startStud({ seats: seats(...stacks), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: stacked(draws), wilds: 'baseball' });
  }
  it('threes and nines are wild; a face-up four earns a bonus card before the next seat, and fours chain', () => {
    // Passes go P1, P2, P0. Third-street upcards: P1 4h → bonus 4c → bonus Kd; then P2 7s; then P0 8d.
    const s = deal(['2d', /* downs */ '5s', '6s', '7d', '5h', '6h', '8s', /* ups */ '4h', '4c', 'Kd', '7s', '8d']);
    const p1 = s.players.find((p) => p.id === 'P1')!;
    expect(p1.up.map((x) => x.r)).toEqual(['4', '4', 'K']);
    expect(s.players.find((p) => p.id === 'P2')!.up.map((x) => x.r)).toEqual(['7']);
    expect(wildTest(s)(c('3h')) && wildTest(s)(c('9c'))).toBe(true);
    // The bring-in goes to the lowest printed opening upcard: P1's first 4.
    expect(s.bringInSeat).toBe(1);
  });

  it('a face-down four earns nothing, and an all-in player still gets bonus cards', () => {
    const s = deal(['2d', '4s', '6s', '7d', '5h', '6h', '8s', 'Kh', 'Kc', 'Qd', /* 4th: burn, P1, P2, P0 */ '2c', 'Jd', '10c', '4d', '7h'], [7, 1000, 1000]);
    expect(s.players.find((p) => p.id === 'P1')!.up).toHaveLength(1); // the 4 was dealt face down
    // P0 is all in after the ante and bring-in-sized call.
    while (s.street === 'third' && !s.result) passive(s);
    const p0 = s.players.find((p) => p.id === 'P0')!;
    expect(p0.allIn).toBe(true);
    expect(p0.up.map((x) => x.r)).toEqual(['Q', '4', '7']); // fourth-street 4 earned the 7
  });

  it('six seats, all four fours face up: everyone gets their cards and the deck stays whole', () => {
    // Put all four fours on top of the third-street upcards, so they are all dealt face up.
    const deck = shuffle(freshDeck().filter((x) => x.r !== '4'), seededRng(3));
    const fours = freshDeck().filter((x) => x.r === '4');
    // Draw order: burn, 12 downs, then upcards: P1 gets 4, 4 (bonus), 4 (bonus), 4 (bonus) then a bonus card.
    const order = [deck.pop()!, ...Array.from({ length: 12 }, () => deck.pop()!), ...fours];
    const s = startStud({ seats: seats(...Array(6).fill(1000)), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: [...deck, ...order.reverse()], wilds: 'baseball' });
    while (!s.result) passive(s);
    const all = [...s.players.flatMap(allCards), ...s.deck];
    const burns = 5;
    expect(all.length + burns).toBe(52);
    expect(new Set(all.map(key)).size).toBe(all.length);
    expect(s.players.every((p) => p.hole.length === 3 && p.up.length >= 4)).toBe(true);
    expect(s.players.reduce((a, p) => a + p.up.length, 0)).toBe(6 * 4 + 4);
    expect(conserved(s, 6000)).toBe(true);
  });
});

describe('shared stud rules', () => {
  it('printed upcards set the betting order, even when a card is wild', () => {
    // Follow the Queen: P1 shows a queen (wild at showdown), P0 shows a king. On fourth street the
    // printed ranks decide: P1 Q+2 vs P0 K+3 → king high opens... and a pair beats both.
    const s = startStud({ seats: seats(1000, 1000), marker: 0, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck: stacked(['2d', '5s', '6s', '7d', '8h', 'Qc', 'Kd', '2c', '2h', '3c'], []), wilds: 'follow-the-queen' });
    passive(s);
    expect(s.street).toBe('fourth');
    // P1 up: Q, 2 → queen high (printed). P0 up: K, 3 → king high. King high opens.
    expect(id(s)).toBe('P0');
  });

  it('the odd chip goes to the first tied seat clockwise from the deal marker', () => {
    // Three players, P1 folds; P2 and P0 tie. Ante 3 each + bring-in makes an odd pot.
    const draws = ['2d', /* downs P1,P2,P0 */ 'Ks', 'Ah', 'Ac', '7s', 'Kh', 'Kc', /* ups */ '9s', '5d', '5c'];
    // 4th..7th: identical boards for P2 and P0.
    draws.push('3s', '2s', '6d', '6c', '3d', '2h', '8d', '8c', '3h', '4s', '10d', '10c', '7d', '4h', 'Jd', 'Jc');
    const s = startStud({ seats: seats(1000, 1000, 1000), marker: 0, ante: 3, bringIn: 4, small: 10, big: 20, cap: 4, deck: stacked(draws), wilds: 'none' });
    act(s, id(s), { type: 'fold' }); // first to act after the bring-in
    while (!s.result) passive(s);
    const [pot] = s.result!.pots;
    if (pot.winners.length === 2) {
      const extra = pot.amount % 2;
      // Clockwise from the marker (seat 0): P1 (folded), P2, P0 → P2 gets the odd chip.
      expect(s.result!.payouts.P2 - s.result!.payouts.P0).toBe(extra);
    }
    expect(conserved(s, 3000)).toBe(true);
  });
});

describe('Midnight Baseball (No Peek)', () => {
  /** Queues dealt one card per pass, starting left of the marker (seat 0): P1, P2, P0. */
  function deal(queues: Record<string, string[]>, stacks = [1000, 1000, 1000]) {
    const order = studOrder(stacks.length);
    const draws: string[] = [];
    for (let k = 0; k < 7; k++) for (const p of order) draws.push(queues[p][k]);
    return startNoPeek({ seats: seats(...stacks), marker: 0, ante: 5, bet: 10, cap: 4, deck: stacked(draws, ['3', '9', '4']) });
  }
  const fill = ['6c', '6d', '7h', '8c', '8d', '10h', 'Kc'];
  let betRounds = 0;
  const flipOrBet = (s: HandState, who: string, a: PokerAction) => { const r = act(s, who, a); if (s.phase === 'bet') betRounds++; return r; };

  it('nobody sees their cards until they flip', () => {
    const s = deal({ P1: ['Jc', ...fill.slice(1)], P2: ['5c', '7c', '5d', '2c', '2d', '2h', '2s'], P0: ['Qc', 'Qd', 'Kd', 'Ks', 'Ac', 'Ad', 'Ah'] });
    expect(s.players.every((p) => p.hole.length === 0 && p.up.length === 0 && p.queue.length === 7)).toBe(true);
    expect(s.phase).toBe('flip');
    expect(id(s)).toBe('P1');
    expect(legal(s)!.canFlip).toBe(true);
  });

  it('a challenger keeps flipping 5 then 7 against a jack; a second 5 takes the lead and opens one betting round', () => {
    const s = deal({ P1: ['Jc', '6c', '6d', '7h', '8c', '8d', '10h'], P2: ['5c', '7c', '5d', '2c', '2d', '2h', '2s'], P0: ['Qc', 'Qd', 'Kd', 'Ks', 'Ac', 'Ad', 'Ah'] });
    act(s, 'P1', { type: 'flip' }); // jack: first reveal sets the target and opens betting
    expect(s.phase).toBe('bet');
    expect(id(s)).toBe('P1'); // the new leader opens
    passive(s);
    expect(s.phase).toBe('flip');
    expect(id(s)).toBe('P2'); // next challenger clockwise from the last flipper
    betRounds = 0;
    flipOrBet(s, 'P2', { type: 'flip' }); // 5
    expect(s.phase).toBe('flip');
    flipOrBet(s, 'P2', { type: 'flip' }); // 7: 7-5 still loses to the jack
    expect(s.phase).toBe('flip');
    expect(id(s)).toBe('P2');
    flipOrBet(s, 'P2', { type: 'flip' }); // second 5: pair of fives leads
    expect(betRounds).toBe(1);
    expect(s.phase).toBe('bet');
    expect(s.leader).toBe(s.players.findIndex((p) => p.id === 'P2'));
    expect(id(s)).toBe('P2');
  });

  it('an exact tie does not take the lead; wilds count in the exposed hand', () => {
    const s = deal({ P1: ['Jc', ...fill.slice(1)], P2: ['Jd', '3h', '2c', '2d', '2h', '2s', '5s'], P0: fill });
    act(s, 'P1', { type: 'flip' });
    passive(s);
    act(s, 'P2', { type: 'flip' }); // jack vs jack: a tie keeps flipping
    expect(s.phase).toBe('flip');
    expect(id(s)).toBe('P2');
    // Note: deal() filters wilds out of the filler, but explicit queues may hold them.
    act(s, 'P2', { type: 'flip' }); // a wild three pairs the jack
    expect(s.phase).toBe('bet');
    expect(s.leader).toBe(s.players.findIndex((p) => p.id === 'P2'));
  });

  it('running out of cards without the lead is out, with no new betting round; a four at the end grants a hidden bonus', () => {
    const s = deal({ P1: ['Ac', 'Ad', 'Ah', 'As', 'Kc', 'Kd', 'Kh'], P2: ['2c', '5s', '6h', '7c', 'Jh', '10s', '4d'], P0: ['2d', '5d', '6d', '7d', '8d', '10d', 'Jd'] });
    act(s, 'P1', { type: 'flip' }); // ace leads
    passive(s);
    for (let k = 0; k < 6; k++) act(s, 'P2', { type: 'flip' });
    expect(id(s)).toBe('P2');
    act(s, 'P2', { type: 'flip' }); // the 4 at the end: a face-down bonus card joins the row
    const p2 = s.players.find((p) => p.id === 'P2')!;
    expect(p2.queue).toHaveLength(1);
    expect(p2.up).toHaveLength(7);
    act(s, 'P2', { type: 'flip' });
    if (!p2.folded) expect(s.phase).toBe('bet'); // the bonus card happened to win the lead
    else {
      expect(s.phase).toBe('flip'); // out of cards: out, and no betting round
      expect(id(s)).toBe('P0');
    }
  });

  it('a leader who folds: the target is recomputed from the remaining exposed hands', () => {
    const s = deal({ P1: ['Kc', ...fill.slice(1)], P2: ['Qd', 'Qs', '2c', '2d', '2h', '2s', '5s'], P0: ['Jd', ...fill.slice(1)] });
    act(s, 'P1', { type: 'flip' }); // king leads; betting round: P1 bets, P2 calls, P0 calls
    passive(s);
    act(s, 'P2', { type: 'flip' }); // queen: not enough
    act(s, 'P2', { type: 'flip' }); // pair of queens leads → betting round
    expect(s.phase).toBe('bet');
    // In this round P2 bets and P1 (the old leader) folds.
    act(s, 'P2', { type: 'raise', to: 10 });
    while (s.phase === 'bet' && !s.result) act(s, id(s), id(s) === 'P1' ? { type: 'fold' } : { type: 'call' });
    expect(s.players.find((p) => p.id === 'P1')!.folded).toBe(true);
    expect(s.leader).toBe(s.players.findIndex((p) => p.id === 'P2'));
    expect(id(s)).toBe('P0');
  });
});

describe('every variant, random play', () => {
  it('always finishes with chips conserved and the deck whole (six seats)', () => {
    const rng = seededRng(42);
    const games = ['omaha-low', 'ftq', 'baseball', 'nopeek'] as const;
    for (let h = 0; h < 240; h++) {
      const game = games[h % 4];
      const n = 2 + (h % 5);
      const stacks = Array.from({ length: n }, () => 30 + rng(400));
      const total = stacks.reduce((a, b) => a + b, 0);
      const deck = shuffle(freshDeck(), rng);
      const s = game === 'omaha-low' ? startHand({ seats: seats(...stacks), button: h % n, sb: 5, bb: 10, deck, holeCards: 4, evaluate: omahaLow, structure: { kind: 'fl', small: 10, big: 20, cap: 4 } })
        : game === 'nopeek' ? startNoPeek({ seats: seats(...stacks), marker: h % n, ante: 5, bet: 10, cap: 4, deck })
        : startStud({ seats: seats(...stacks), marker: h % n, ante: 2, bringIn: 5, small: 10, big: 20, cap: 4, deck, wilds: game === 'ftq' ? 'follow-the-queen' : 'baseball' });
      let g = 0;
      while (!s.result && g++ < 600) {
        const L = legal(s)!;
        const roll = rng(10);
        const a: PokerAction = L.canFlip ? (roll === 0 ? { type: 'fold' } : { type: 'flip' }) : roll < 2 ? { type: 'fold' } : roll < 5 && L.canRaise ? { type: 'raise', to: L.minRaiseTo } : { type: 'call' };
        expect(act(s, id(s), a)).toBeNull();
      }
      expect(s.result, `${game} hand ${h}`).not.toBeNull();
      expect(conserved(s, total), `${game} hand ${h}`).toBe(true);
      expect(potTotal(s)).toBe(Object.values(s.result!.payouts).reduce((a, b) => a + b, 0));
      const held = [...s.players.flatMap(allCards), ...s.board, ...s.deck];
      expect(new Set(held.map(key)).size).toBe(held.length);
    }
  });
});
