import { LEAGUE } from './config.js';
import type { PlayerStatus } from './protocol.js';

/**
 * How a player walks the floor: the more they're up, the happier the walk; the further down,
 * the sadder. Owing the house loan or being out of the season reads as down.
 */
export type Mood = 'sad' | 'walk' | 'happy' | 'strut';

export const MOOD_LADDER: { mood: Mood; from: number }[] = [
  { mood: 'sad', from: -Infinity },
  { mood: 'walk', from: LEAGUE.startingBankroll / 2 },
  { mood: 'happy', from: LEAGUE.startingBankroll * 2 },
  { mood: 'strut', from: 100_000 },
];

export function moodFor(netWorth: number, loan: number, status: PlayerStatus): Mood {
  if (status === 'spectator' || loan > 0) return 'sad';
  let mood: Mood = 'sad';
  for (const step of MOOD_LADDER) if (netWorth >= step.from) mood = step.mood;
  return mood;
}
