/**
 * How to play: a plain-language guide for every game, shown from the ⓘ button on each table.
 * The table's own `rules` and `payouts` (config.ts) follow the guide as the fine print, so these
 * stay short: what you're trying to do, how a round goes on screen, and a couple of tips.
 */
import type { PokerVariant, TableDef } from './config.js';

/** Which hand-ranking chart goes with a game. */
export type RankChart = 'poker' | 'wild' | 'three-card' | 'low' | 'hi-lo' | 'baccarat';

export interface Guide {
  /** One or two sentences: what you're trying to do. */
  goal: string;
  /** How a round goes, in order. */
  steps: string[];
  tips: string[];
  chart?: RankChart;
}

const LIVE_POKER_STEPS = [
  'Sit down and choose how many chips to bring from your wallet. You play the other players, not the house.',
  'When it’s your turn, fold (give up the hand), check (pass if nobody has bet), call (match the bet) or raise (bet more).',
  'Last player left, or the best hand at the showdown, takes the pot.',
];

const STUD_STEPS = [
  'Everyone antes. You get two cards face down and one face up; the lowest upcard has to bring it in (a small forced bet).',
  'Three more cards come face up, one at a time, then a last card face down, with a round of betting after each.',
  'At the showdown, the best five of your seven cards wins.',
];

export const VARIANT_GUIDE: Record<PokerVariant, Guide> = {
  holdem: {
    goal: 'Make the best five-card poker hand from your two private cards and five shared cards, or get everyone else to fold.',
    steps: [
      'Two players post the blinds (forced bets) and everyone gets two cards face down.',
      'Betting round, then the flop (three shared cards), another round, the turn (a fourth), another round, the river (a fifth) and a last round.',
      ...LIVE_POKER_STEPS.slice(1),
    ],
    tips: ['Use any mix of your two cards and the board: both, one, or even none.', 'Your position matters: acting last lets you see what everyone else does first.'],
    chart: 'poker',
  },
  'crazy-pineapple': {
    goal: 'Hold’em with an extra card: start with three, throw one away after the flop betting, then play it like Hold’em.',
    steps: [
      'Blinds, then three cards each face down. Bet, then the flop comes.',
      'After the betting on the flop, everyone throws away one card (tap the one to drop). You keep two.',
      'Turn and river as in Hold’em; best five from your two and the board wins.',
    ],
    tips: ['Three cards make strong starts more common, so expect bigger hands at the showdown.', 'Keep the two that work with the flop, not the two that looked best before it.'],
    chart: 'poker',
  },
  'double-board': {
    goal: 'Hold’em with two boards dealt at once. Half the pot goes to the best hand on each board.',
    steps: [
      'Blinds, two cards each, and betting as in Hold’em.',
      'Each street deals a card to Board A and a card to Board B.',
      'At the showdown, each board is judged on its own: your two cards plus that board. One player can win both halves.',
    ],
    tips: ['A hand that’s strong on both boards can scoop the whole pot.', 'Winning one board only gets half, so think before putting in your whole stack.'],
    chart: 'poker',
  },
  '444': {
    goal: 'Four private cards, five shared, and every 4 is wild. Make the best five from any of your nine cards.',
    steps: [
      'Blinds, then four cards each face down. Betting as in Hold’em: flop, turn and river.',
      'Every 4, in your hand or on the board, can stand for any card you want.',
      'Use any number of your four cards, from none to all four, with the board. Best high hand takes the pot.',
    ],
    tips: ['Five of a kind is possible and beats a straight flush.', 'With wild cards out, big hands are common: a flush is weaker here than in Hold’em.'],
    chart: 'wild',
  },
  'omaha-high': {
    goal: 'Like Hold’em, but with four private cards, and you must use exactly two of them with exactly three from the board.',
    steps: [
      'Blinds, then four cards each face down. Flop, turn and river with betting each time.',
      'Pot limit: the most you can raise is the size of the pot.',
      'Best five-card hand using exactly two of yours and three shared cards wins.',
    ],
    tips: ['Four of one suit in your hand doesn’t make a flush unless three of that suit are on the board.', 'Hands run big in Omaha: a pair rarely wins.'],
    chart: 'poker',
  },
  'omaha-low': {
    goal: 'Omaha where the lowest hand wins: four private cards, use exactly two with exactly three from the board.',
    steps: [
      'Blinds, four cards each, then flop, turn and river with fixed-limit betting.',
      'Aces count low, and straights and flushes don’t count against you. The best hand is A-2-3-4-5.',
      'Lowest five-card hand wins the whole pot; there’s always a winner.',
    ],
    tips: ['Start with an ace and a two or three: they make the best lows.', 'Compare lows from the top card down: 8-5-4-2-A beats 8-6-3-2-A.'],
    chart: 'low',
  },
  'omaha-hi-lo': {
    goal: 'Omaha with the pot split: half to the best high hand, half to the best low (eight or better).',
    steps: [
      'Blinds, four cards each, then flop, turn and river with fixed-limit betting.',
      'Use exactly two of your cards and three from the board. You can use different cards for your high and your low.',
      'A low needs five different cards of 8 or under. If nobody has one, the high hand takes it all.',
    ],
    tips: ['The best starts can win both ways: A-2 with another ace or suited cards.', 'Winning both halves (a scoop) is how you get ahead in split games.'],
    chart: 'hi-lo',
  },
  'big-o': {
    goal: 'Five-card Omaha, pot limit, split high and low (eight or better).',
    steps: [
      'Blinds, then five cards each face down. Flop, turn and river with pot-limit betting.',
      'Use exactly two of your five cards with exactly three from the board, for high and for low separately.',
      'Half the pot to the best high, half to the best low of 8 or under; no low and the high takes it all.',
    ],
    tips: ['Five cards give everyone lots of chances: expect strong hands.', 'Aces with low cards play well both ways.'],
    chart: 'hi-lo',
  },
  'five-card-draw': {
    goal: 'The classic: five private cards, one chance to swap some, best hand wins.',
    steps: [
      'Blinds, then five cards each face down, and a round of betting.',
      'The draw: tap up to three cards to throw away and get new ones (or stand pat and keep all five).',
      'Another round of betting, then the best five-card hand wins.',
    ],
    tips: ['How many cards someone draws tells you a lot: one card often means a straight or flush try.', 'Keep pairs and throw away the rest.'],
    chart: 'poker',
  },
  'seven-card-stud': {
    goal: 'Seven cards each, some face up for everyone to see. Best five of your seven wins. No wild cards.',
    steps: STUD_STEPS,
    tips: ['Watch the upcards: if the cards you need are showing in other hands, they’re gone.', 'The best hand showing bets first from fourth street on.'],
    chart: 'poker',
  },
  'high-chicago': {
    goal: 'Seven-card stud with half the pot to the best high hand and half to the highest spade dealt face down.',
    steps: [
      ...STUD_STEPS.slice(0, 2),
      'At the showdown, half goes to the best five-card hand. The other half goes to the highest spade among the downcards of players still in (ace of spades is best).',
    ],
    tips: ['A face-down ace of spades guarantees half the pot. Stay in.', 'Your spade counts even if it isn’t part of your best five.'],
    chart: 'poker',
  },
  'follow-the-queen': {
    goal: 'Seven-card stud where queens are wild, and so is whatever card turns up face up right after a queen.',
    steps: [
      ...STUD_STEPS.slice(0, 2),
      'Queens are always wild. When a queen is dealt face up, the next upcard’s rank becomes wild too. Another queen face up changes it.',
      'Best five of your seven wins; five of a kind is the top hand.',
    ],
    tips: ['The wild rank can change on the very last upcard, so don’t count on it.', 'With so many wilds, a full house is only an average hand.'],
    chart: 'wild',
  },
  baseball: {
    goal: 'Seven-card stud with threes and nines wild, and every four dealt face up earns you a free extra card.',
    steps: [
      ...STUD_STEPS.slice(0, 2),
      'Threes and nines are wild. A four dealt face up gets you another card face up straight away.',
      'Best five of your cards wins; five of a kind is the top hand.',
    ],
    tips: ['Big hands are normal here: four of a kind won’t always win.', 'Count the threes and nines showing; that tells you how many wilds are left.'],
    chart: 'wild',
  },
  'midnight-baseball': {
    goal: 'No peeking: everyone gets seven cards face down and flips them one at a time, trying to beat the hand showing.',
    steps: [
      'Ante, then seven cards each face down. Nobody looks at their own.',
      'The first player flips a card and bets. Then each player in turn flips cards one at a time until their showing hand beats the leader’s, and bets.',
      'Run out of cards without beating the leader and you’re out. Last hand standing wins. Threes and nines are wild; a flipped four earns a free card.',
    ],
    tips: ['Tap your next face-down card to flip it.', 'It’s mostly luck, so keep the bets small and enjoy it.'],
    chart: 'wild',
  },
};

export const GAME_GUIDE: Partial<Record<TableDef['game'], Guide>> = {
  blackjack: {
    goal: 'Get closer to 21 than the dealer without going over. Number cards count their value, faces 10, aces 1 or 11.',
    steps: [
      'Sit down, pick a chip and place your bet, then tap Deal.',
      'You get two cards; the dealer shows one. Hit to take a card, Stand to stop, Double to double your bet for one card, Split a pair into two hands.',
      'The dealer draws until 17 or more. Beat the dealer’s total, or let the dealer bust, to win.',
    ],
    tips: ['An ace and a ten-value card first up is blackjack and pays 3 to 2.', 'Stand on 17 or more. With 12–16, hit if the dealer shows 7 or higher.'],
  },
  roulette: {
    goal: 'Guess where the ball lands on a wheel numbered 0 to 36. Everyone at the table bets on the same spin.',
    steps: [
      'Pick a chip, then tap the felt: a number, red or black, odd or even, a dozen, and so on.',
      'When the timer hits zero, betting closes and the wheel spins.',
      'Bets covering the winning number pay; the rest are swept.',
    ],
    tips: ['Red/black and odd/even win almost half the time but pay only 1:1. A single number pays 35:1.', 'Zero is green, so it loses every outside bet.'],
  },
  caribbean: {
    goal: 'Beat the dealer’s five-card poker hand. Bigger hands pay more on your raise.',
    steps: [
      'Sit down, place your ante and tap Deal. You get five cards; the dealer shows one.',
      'Raise (twice your ante) if you like your hand, or fold and lose the ante.',
      'The dealer needs ace-king or better to play. If not, your ante pays and your raise comes back.',
    ],
    tips: ['Raise with any pair or better.', 'With ace-king, raise if the dealer’s upcard matches one of your cards.'],
    chart: 'poker',
  },
  'three-card': {
    goal: 'Beat the dealer’s three-card hand. An optional Pair Plus bet pays on your own hand alone.',
    steps: [
      'Sit down, place your ante (and Pair Plus if you want it), then tap Deal.',
      'Look at your three cards. Play (a bet equal to your ante) or fold.',
      'The dealer needs queen high or better to qualify. Higher hand wins.',
    ],
    tips: ['Play any hand that’s queen-6-4 or better.', 'In three-card hands a straight beats a flush.'],
    chart: 'three-card',
  },
  'three-card-draw': {
    goal: 'Three Card Poker with a twist: you may swap one card before deciding to play.',
    steps: [
      'Sit down, place your ante and tap Deal.',
      'Tap a card to swap it for a new one, or keep all three. Then play (a bet equal to your ante) or fold.',
      'The dealer swaps one card too and needs queen high to qualify. Higher hand wins.',
    ],
    tips: ['Play king-9 or better after the draw.', 'Keep a pair; otherwise swap your lowest card.'],
    chart: 'three-card',
  },
  baccarat: {
    goal: 'Bet on which hand, Player or Banker, ends closer to 9. You don’t play the hands: the cards are dealt by fixed rules.',
    steps: [
      'Pick a chip and tap Player, Banker or Tie before the timer runs out.',
      'Two cards to each side; a third card may come by the fixed rules.',
      'The side closer to 9 wins. Only the last digit counts: 7 + 8 = 15 counts as 5.',
    ],
    tips: ['Banker wins slightly more often, which is why it pays 5% commission.', 'Tie pays 8:1 but rarely comes up.'],
    chart: 'baccarat',
  },
  'red-dog': {
    goal: 'Two cards go up. Bet whether the third card lands Inside (between them) or Outside (beyond them).',
    steps: [
      'Two cards are dealt face up. The spread is how many ranks fit between them.',
      'Pick a chip and tap Inside or Outside (or both). Each button shows what it pays this hand. Press Draw when you’re done.',
      'The third card comes. Between the two: Inside wins. Lower or higher: Outside wins. Matching either card: everyone loses.',
    ],
    tips: ['A wide spread makes Inside likely, so it pays little; a narrow one pays big.', 'The buttons show how many of the 13 ranks win each side.'],
  },
  'pai-gow': {
    goal: 'Split seven cards into a five-card hand and a two-card hand, and beat the dealer’s two hands.',
    steps: [
      'Sit down, place your bet and tap Deal. You get seven cards.',
      'Tap cards to move them between your five-card hand and your two-card hand. The five-card hand must be the stronger one.',
      'Win both hands to win. Win one and lose one: push.',
    ],
    tips: ['Not sure? Tap House way and the dealer’s method sets it for you.', 'Pushes are common, so a hand goes a long way.'],
    chart: 'poker',
  },
  'big-six': {
    goal: 'Bet on where the big money wheel stops. Rarer symbols pay more.',
    steps: ['Pick a chip and tap a symbol before the timer runs out.', 'The wheel spins; the flapper stops on a segment.', 'Bets on that symbol pay what it shows.'],
    tips: ['$1 comes up most often but pays only 1:1.', 'It’s a fun game with a steep house edge, so keep bets small.'],
  },
  slots: {
    goal: 'Spin the reels and line up matching symbols on any of ten paylines.',
    steps: ['Pick your bet.', 'Tap Spin.', 'Matching symbols from the left reel on a line pay; three GL Chips anywhere pay too.'],
    tips: ['Bet 100 or more to win the whole jackpot on five crowns.', 'Every spin adds to the club’s jackpot.'],
  },
  'jacks-or-better': {
    goal: 'Video poker: make the best hand you can from five cards with one draw. A pair of jacks or better gets paid.',
    steps: ['Pick a coin size and how many coins, then tap Deal.', 'Tap the cards you want to hold.', 'Tap Draw: the rest are replaced and your final hand is paid.'],
    tips: ['Always hold a pair of jacks or better.', 'Play five coins: the royal flush pays more than three times as much.'],
    chart: 'poker',
  },
  'casino-war': {
    goal: 'Higher card than the dealer wins. That’s it.',
    steps: ['Place your bet (and an optional Tie bet), then tap Deal.', 'One card each. Higher card wins; aces are high.', 'On a tie, go to war (add the same again) or surrender half.'],
    tips: ['Always go to war: surrendering gives the house more of an edge.', 'The Tie bet pays 10:1 but costs a lot over time.'],
  },
  craps: {
    goal: 'Bet on the dice. The basic bet, Pass Line, wins on a 7 or 11 first roll, or if your point comes up again before a 7.',
    steps: [
      'Pick a chip and tap Pass Line. Press Roll when you’re ready; the dice go once everyone with a bet is ready.',
      'First roll: 7 or 11 wins, 2, 3 or 12 loses. Any other number becomes the point.',
      'Keep rolling: the point again wins, a 7 first loses.',
    ],
    tips: ['After a point is set, add Odds behind your Pass Line bet: it pays true odds with no house edge.', 'The centre bets pay big but lose more over time.'],
  },
  'sic-bo': {
    goal: 'Bet on three dice. Small is a total of 4–10, Big 11–17, or bet a total or a number.',
    steps: ['Pick a chip and tap a bet on the felt. Press Shake when you’re ready.', 'Three dice are shaken under the dome.', 'Bets that match the dice pay.'],
    tips: ['Small and Big win almost half the time and pay 1:1, but lose on any triple.', 'Single numbers pay more for each die that shows them.'],
  },
  bingo: {
    goal: 'Mark off called numbers to complete lines on your card.',
    steps: ['Buy up to four cards for the next game.', 'Thirty balls are called; matches mark themselves.', 'Lines across, down or diagonal pay, and four corners pays a bonus.'],
    tips: ['More cards mean more chances in the same game.', 'The centre square is free.'],
  },
  keno: {
    goal: 'Pick numbers, then see how many come up in a draw of 20 out of 80.',
    steps: ['Tap 1 to 10 numbers and set your bet.', 'Twenty balls are drawn.', 'You win by how many of your numbers hit.'],
    tips: ['Picking more numbers raises the top prize but makes it harder to win anything.', 'Pick 10 even pays if none of your numbers come up.'],
  },
};

/** The guide for a table, or for the poker game being played there right now. */
export function guideFor(def: TableDef, variant?: PokerVariant | null): Guide | null {
  const v = variant ?? def.poker?.variant;
  if (def.game === 'dealers-choice') return v ? VARIANT_GUIDE[v] : null;
  if (def.poker) return VARIANT_GUIDE[def.poker.variant];
  return GAME_GUIDE[def.game] ?? null;
}

/** The hand-ranking charts, best first. */
export const RANK_CHARTS: Record<RankChart, { title: string; rows: [string, string][]; note?: string }> = {
  poker: {
    title: 'Poker hands, best first',
    rows: [
      ['Royal flush', 'A K Q J 10, one suit'], ['Straight flush', 'Five in a row, one suit'], ['Four of a kind', 'Four of one rank'],
      ['Full house', 'Three of a kind and a pair'], ['Flush', 'Any five of one suit'], ['Straight', 'Five in a row, any suits'],
      ['Three of a kind', 'Three of one rank'], ['Two pair', 'Two different pairs'], ['One pair', 'Two of one rank'], ['High card', 'None of the above'],
    ],
  },
  wild: {
    title: 'Poker hands with wild cards, best first',
    rows: [
      ['Five of a kind', 'Five of one rank (needs a wild)'], ['Straight flush', 'Five in a row, one suit'], ['Four of a kind', 'Four of one rank'],
      ['Full house', 'Three of a kind and a pair'], ['Flush', 'Any five of one suit'], ['Straight', 'Five in a row, any suits'],
      ['Three of a kind', 'Three of one rank'], ['Two pair', 'Two different pairs'], ['One pair', 'Two of one rank'], ['High card', 'None of the above'],
    ],
    note: 'A wild card can be any card you like.',
  },
  'three-card': {
    title: 'Three-card hands, best first',
    rows: [
      ['Straight flush', 'Three in a row, one suit'], ['Three of a kind', 'Three of one rank'], ['Straight', 'Three in a row'],
      ['Flush', 'Three of one suit'], ['Pair', 'Two of one rank'], ['High card', 'None of the above'],
    ],
    note: 'With only three cards, a straight is harder to make than a flush, so it ranks higher.',
  },
  low: {
    title: 'Low hands, best first',
    rows: [['A-2-3-4-5', 'The best low (a “wheel”)'], ['6-4-3-2-A', 'Next best'], ['8-7-6-5-4', 'Still a low'], ['K-Q-J-10-8', 'Any unpaired hand beats…'], ['A pair', '…any hand with a pair']],
    note: 'Aces count low. Straights and flushes don’t hurt a low. Compare from the highest card down.',
  },
  'hi-lo': {
    title: 'High and low',
    rows: [['High half', 'Normal poker hands (royal flush down to high card)'], ['Low half', 'Five different cards 8 or under; A-2-3-4-5 is best'], ['No low?', 'The high hand takes the whole pot']],
    note: 'Aces count low for the low half. Straights and flushes don’t hurt a low.',
  },
  baccarat: {
    title: 'Card values',
    rows: [['Ace', '1'], ['2 – 9', 'Face value'], ['10, J, Q, K', '0'], ['Total', 'Only the last digit counts (15 → 5)']],
    note: 'A first-two-card total of 8 or 9 is a natural and ends the hand.',
  },
};
