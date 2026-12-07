/**
 * The voice line bank: who says what. Fifteen ElevenLabs voices fill fifteen slots:
 *  - the house announcer;
 *  - six dealer voices (man or woman; young, middle-aged or older), shared by the dealers by look;
 *  - eight teammate voices (four per team: younger and older man, younger and older woman).
 * Lines live at assets/audio/voices/<slot>/<line>.mp3. tools/voices/make-recorder.mjs turns this bank
 * into the recording script; the client plays a line if its file exists and skips it quietly if not.
 */

export type DealerSlot = 'dealer-man-young' | 'dealer-man-mid' | 'dealer-man-older' | 'dealer-woman-young' | 'dealer-woman-mid' | 'dealer-woman-older';
export type MateSlot = `${'red' | 'blue'}-${'man' | 'woman'}-${'young' | 'older'}`;
export type VoiceSlot = 'announcer' | DealerSlot | MateSlot;

export const DEALER_SLOTS: DealerSlot[] = ['dealer-man-young', 'dealer-man-mid', 'dealer-man-older', 'dealer-woman-young', 'dealer-woman-mid', 'dealer-woman-older'];
export const MATE_SLOTS: MateSlot[] = ['red-man-young', 'red-man-older', 'red-woman-young', 'red-woman-older', 'blue-man-young', 'blue-man-older', 'blue-woman-young', 'blue-woman-older'];
export const VOICE_SLOTS: VoiceSlot[] = ['announcer', ...DEALER_SLOTS, ...MATE_SLOTS];

/** Who each dealer sounds like (matched to their portrait). */
export const DEALER_VOICE: Record<string, DealerSlot> = {
  'bj-1': 'dealer-man-mid', 'bj-2': 'dealer-woman-young', 'rl-1': 'dealer-man-mid', 'cs-1': 'dealer-woman-mid', 'tcp-1': 'dealer-man-young',
  'bac-1': 'dealer-man-older', 'pg-1': 'dealer-woman-mid', 'big-six-1': 'dealer-man-young', 'rd-1': 'dealer-woman-mid', 'craps-1': 'dealer-man-older', 'sic-bo-1': 'dealer-woman-young',
  'bingo-1': 'dealer-woman-older', 'keno-1': 'dealer-woman-older', 'holdem-1': 'dealer-woman-young', 'omaha-low-1': 'dealer-woman-mid',
  'ftq-1': 'dealer-man-young', 'baseball-1': 'dealer-woman-young', 'midnight-1': 'dealer-man-older',
  'dc-1': 'dealer-woman-mid', 'war-1': 'dealer-woman-young', 'tcd-1': 'dealer-man-young',
};

/** Who each teammate sounds like (matched to their portrait). */
export const MATE_VOICE: Record<string, MateSlot> = Object.fromEntries([
  ...['woman-young', 'man-older', 'woman-young', 'man-young', 'man-young', 'woman-older', 'woman-young', 'woman-young', 'man-older', 'woman-young', 'man-older', 'woman-young', 'man-young', 'woman-young', 'woman-older', 'man-young']
    .map((v, i) => [`red-${String(i + 1).padStart(2, '0')}`, `red-${v}`]),
  ...['woman-young', 'man-older', 'woman-young', 'man-young', 'man-older', 'woman-young', 'woman-older', 'man-young', 'woman-young', 'man-older', 'woman-young', 'woman-young', 'woman-older', 'man-young', 'man-young', 'woman-young']
    .map((v, i) => [`blue-${String(i + 1).padStart(2, '0')}`, `blue-${v}`]),
]) as Record<string, MateSlot>;

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function words(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const BINGO_NICK: Record<number, string> = { 11: 'Legs eleven!', 22: 'Two little ducks, twenty-two!', 66: 'Clickety-click, sixty-six!', 88: 'Two fat ladies, eighty-eight!', 7: 'Lucky seven!', 45: 'Halfway there, forty-five!' };

type Bank = Record<string, string>;

const DEALER_COMMON: Bank = {
  'bets-open': 'Place your bets.', 'bets-please': 'Bets, please.', 'last-call': 'Last call for bets.', 'no-more-bets': 'No more bets.',
  'good-luck': 'Good luck, everyone.', winner: 'Winner!', 'nice-hand': 'Nice hand.', push: 'That’s a push.', 'next-time': 'Better luck next time.',
  welcome: 'Welcome to my table.', shuffle: 'Shuffling up.', 'here-we-go': 'Here we go.', congrats: 'Congratulations!', 'big-winner': 'We have a big winner!',
  thanks: 'Thanks for playing.', 'house-wins': 'The house takes this one.',
};

/** Lines only the dealers of a given table say. */
const GAME_LINES: Record<string, Bank> = {
  blackjack: {
    blackjack: 'Blackjack!', 'dealer-busts': 'Dealer busts!', 'dealer-bj': 'Dealer has blackjack.', double: 'Doubling down.', split: 'Splitting.',
    ...Object.fromEntries([17, 18, 19, 20, 21].map((n) => [`dealer-${n}`, `Dealer has ${words(n)}.`])),
  },
  roulette: {
    'ball-rolling': 'The ball is rolling.',
    ...Object.fromEntries(Array.from({ length: 37 }, (_, n) => [`rl-${n}`, n === 0 ? 'Zero, green!' : `${cap(words(n))}, ${RED.has(n) ? 'red' : 'black'}.`])),
  },
  craps: {
    'coming-out': 'Coming out!', 'new-shooter': 'New shooter coming out!', 'winner-7': 'Seven, winner on the come-out!', yo: 'Yo-leven!',
    aces: 'Aces! Craps two.', 'ace-deuce': 'Ace-deuce, craps three.', midnight: 'Midnight! Craps twelve.', 'seven-out': 'Seven out! Line away.',
    'point-made': 'Winner! The point is made.',
    ...Object.fromEntries([4, 5, 6, 8, 9, 10].map((n) => [`point-${n}`, `The point is ${words(n)}. Mark it!`])),
    ...Object.fromEntries([4, 6, 8, 10].map((n) => [`hard-${n}`, `${cap(words(n))}, the hard way!`])),
    ...Object.fromEntries([3, 4, 5, 6, 8, 9, 10, 11].map((n) => [`roll-${n}`, `${cap(words(n))}.`])),
  },
  'sic-bo': {
    shaking: 'Shaking the dome.', small: 'Small wins!', big: 'Big wins!', triple: 'A triple! Small and Big lose.',
    ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => i + 4).map((n) => [`total-${n}`, `Total ${words(n)}.`])),
  },
  keno: {
    'keno-start': 'Here come the balls.', 'keno-done': 'That’s twenty. Check your tickets.',
    ...Object.fromEntries(Array.from({ length: 80 }, (_, i) => i + 1).map((n) => [`keno-${n}`, `${cap(words(n))}.`])),
  },
  bingo: {
    'bingo-start': 'Eyes down, here we go!', 'bingo-done': 'That’s thirty balls. Check your cards.', 'bingo-line': 'We have a line!',
    ...Object.fromEntries(Array.from({ length: 75 }, (_, i) => i + 1).map((n) => [`bingo-${n}`, BINGO_NICK[n] ?? `${'BINGO'[Math.floor((n - 1) / 15)]}, ${words(n)}.`])),
  },
  'big-six': {
    'round-she-goes': 'Round and round she goes!', 'wheel-one': 'One dollar!', 'wheel-two': 'Two dollars!', 'wheel-five': 'Five dollars!',
    'wheel-ten': 'Ten dollars!', 'wheel-twenty': 'Twenty dollars!', 'wheel-special': 'The GL special! Twenty-four to one!',
  },
  baccarat: {
    'player-wins': 'Player wins.', 'banker-wins': 'Banker wins.', tie: 'It’s a tie.', 'natural-8': 'A natural eight!', 'natural-9': 'A natural nine!',
    'player-draws': 'Player draws.', 'banker-draws': 'Banker draws.',
  },
  stud: {
    qualifies: 'Dealer qualifies.', 'no-qualify': 'Dealer doesn’t qualify.', 'raise-or-fold': 'Raise or fold?', 'play-or-fold': 'Play or fold?', 'pair-plus': 'Pair Plus pays!',
  },
  'red-dog': {
    'rd-consecutive': 'Consecutive. That’s a push.', 'rd-pair': 'A pair! Let’s see if we hit three.', 'rd-trips': 'Three of a kind! Eleven to one!',
    'rd-raise': 'Raise or stand?', 'rd-inside': 'Inside! Winner!', 'rd-outside': 'Outside. House takes it.',
    ...Object.fromEntries([1, 2, 3].map((n) => [`rd-spread-${n}`, `Spread of ${words(n)}. Pays ${['', 'five', 'four', 'two'][n]} to one.`])),
    ...Object.fromEntries([4, 5, 6, 7, 8, 9, 10, 11].map((n) => [`rd-spread-${n}`, `Spread of ${words(n)}. Even money.`])),
  },
  war: { 'war-tie': 'A tie! War, or surrender?', 'war-go': 'War! Burning three.', 'war-win': 'You win the war!', 'war-surrender': 'Surrender. Half comes back.' },
  'pai-gow': { 'house-way': 'Setting the house way.', 'both-win': 'You win both hands!', 'one-each': 'One each. That’s a push.', 'pai-gow': 'Pai Gow. Nothing in it.' },
  poker: {
    blinds: 'Blinds are in.', flop: 'The flop.', turn: 'The turn.', river: 'The river.', showdown: 'Showdown.', 'all-in': 'All in!', 'ship-it': 'Ship it!',
    'third-street': 'Third street.', 'last-card': 'Last card, face down.', 'queen-up': 'A queen! New wild card.', 'wild-threes': 'Threes and nines are wild.',
  },
};

/** Which game lines each table's dealer says. */
export const TABLE_GAME: Record<string, keyof typeof GAME_LINES> = {
  'bj-1': 'blackjack', 'bj-2': 'blackjack', 'rl-1': 'roulette', 'craps-1': 'craps', 'sic-bo-1': 'sic-bo', 'keno-1': 'keno', 'bingo-1': 'bingo',
  'big-six-1': 'big-six', 'rd-1': 'red-dog', 'bac-1': 'baccarat', 'cs-1': 'stud', 'tcp-1': 'stud', 'pg-1': 'pai-gow',
  'holdem-1': 'poker', 'omaha-low-1': 'poker', 'ftq-1': 'poker', 'baseball-1': 'poker', 'midnight-1': 'poker',
  'dc-1': 'poker', 'war-1': 'war', 'tcd-1': 'stud',
};

const ANNOUNCER: Bank = {
  welcome: 'Welcome to the Gambler’s League. Tonight, it’s Red versus Blue.',
  'jackpot-1': 'Jackpot! The League Jackpot just hit on Slot Row!', 'jackpot-2': 'Somebody just broke the bank on Slot Row. Jackpot!',
  'billion-red': 'Team Red is worth a billion! Team Red wins the month!', 'billion-blue': 'Team Blue is worth a billion! Team Blue wins the month!',
  'month-red': 'That’s the month. Team Red takes it!', 'month-blue': 'That’s the month. Team Blue takes it!', 'month-tie': 'Dead even. What a month.',
  'lead-red': 'Team Red takes the lead!', 'lead-blue': 'Team Blue takes the lead!',
  'final-hour': 'One hour left in the month. Make it count.', 'final-ten': 'Ten minutes left in the month!',
  'new-month': 'A new month starts now. Everybody’s back to a thousand chips.', draft: 'Draft day! Pick your eight.',
  'big-win-1': 'Big winner on the floor!', 'big-win-2': 'Now that’s how you play the Gambler’s League!',
  billionaire: 'Ladies and gentlemen, we have a billionaire on the floor!',
  'rank-up': 'Congratulations. You just ranked up.', 'high-limit': 'The High Limit Rail is open to you.', 'pit-100': 'Welcome to the Rank 100 Pit.',
  loan: 'The house fronts you a thousand. Don’t forget who you owe.', debt: 'Unpaid loans just came off your team’s legacy.',
};

const MATE: Bank = {
  'drafted-1': 'Let’s go! Put me to work.', 'drafted-2': 'Good pick. You won’t regret it.', 'drafted-3': 'I’m in. Point me at a table.',
  'love-1': 'Oh, now we’re talking. This is my game.', 'love-2': 'My favourite table. Watch this.',
  'hate-1': 'This? Really? Fine, but don’t blame me.', 'hate-2': 'Not my game, but I’ll give it a shot.',
  'bench': 'Taking a breather. Call me when you need me.',
  'hot-1': 'I’m on fire tonight!', 'hot-2': 'Chips are stacking up over here!',
  'cold-1': 'Rough session. I’ll get it back.', 'cold-2': 'The cards hate me today.',
  broke: 'I’m tapped out. Had to borrow from the house.', 'team-win': 'That’s our month! Great work, team!',
  'ask-1': 'Hey boss, I’m running low. Can you spot me a few chips?', 'ask-2': 'Rough night. Lend me some chips? I’ll pay you back, promise.',
  thanks: 'You’re a lifesaver. I won’t forget this.', 'no-thanks': 'Fine. I’ll go ask the house.',
  repay: 'Told you I’d pay you back. There’s a little something extra in there, too.',
};

export interface VoiceLine { slot: VoiceSlot; id: string; text: string }

/** Every line to record: what each slot says. Game lines go only to the slots of that game's dealers. */
export function voiceLines(): VoiceLine[] {
  const out: VoiceLine[] = [];
  for (const [id, text] of Object.entries(ANNOUNCER)) out.push({ slot: 'announcer', id, text });
  for (const slot of DEALER_SLOTS) {
    for (const [id, text] of Object.entries(DEALER_COMMON)) out.push({ slot, id, text });
    const games = new Set(Object.entries(DEALER_VOICE).filter(([, s]) => s === slot).map(([table]) => TABLE_GAME[table]));
    for (const g of games) for (const [id, text] of Object.entries(GAME_LINES[g])) out.push({ slot, id, text });
  }
  for (const slot of MATE_SLOTS) for (const [id, text] of Object.entries(MATE)) out.push({ slot, id, text });
  return out;
}

export const voiceFile = (slot: VoiceSlot, id: string) => `assets/audio/voices/${slot}/${id}.mp3`;
