import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { areaCodes } from './area-codes';
import type { GeoPlace } from '@/contracts/common';
import type { Player } from '@/contracts/identity';

export const player = createSlice('player', () => ({ me: null as Player | null }));

export const getPlayer = (): Player | null => player.get().me;
export const usePlayer = (): Player | null => player.use(({ me }) => ({ me })).me;
export const playerName = (): string => {
  const me = getPlayer();
  return me ? `${me.firstName} ${me.lastName}`.trim() : 'You';
};

const SPORT =
  /\b(match|teams?|games?|goals?|league|coach|season|nba|nfl|fifa|ball|scored?|club|transfer|draft|chess)\b/i;
/**
 * The questions call them "the player", and now and then somebody who answers does so too. That is never part of what
 * people read: there they have a name. A footballer stays a player.
 */
export function withoutRole(text: string, name = playerName()): string {
  const loud = text.replace(/\[?\bTHE PLAYER\b\]?/g, /[a-z]{3}/.test(text) ? name : name.toUpperCase());
  return SPORT.test(loud) ? loud : loud.replace(/[[(]?\bthe player\b[\])]?/gi, name);
}

/**
 * For news that is about them: reporters are told what "the player" did, and some of them print "a player's post". Whose
 * readers have never heard of a player see a name.
 */
export const inPrint = (text: string, name = playerName()): string =>
  text
    .replace(/\b(the|an?) (?:X )?player['’]?s? (?=(?:X )?account\b)/gi, (_, article: string) =>
      article.startsWith('T') || article.startsWith('A') ? 'The ' : 'the '
    )
    .replace(/[[(]?\b(?:the|an?) (?:X )?player\b[\])]?/gi, name);

/** The same where nobody can be meant but them: in their file, in a record of a court, in what happened around them. */
export const byTheirName = (text: string): string =>
  text.replace(/[[(]?\bthe player\b[\])]?/gi, playerName());
/** The same for every sentence of an answer. */
export function byTheirNameIn<T>(answer: T): T {
  if (typeof answer === 'string') return byTheirName(answer) as T;
  if (Array.isArray(answer)) return answer.map(byTheirNameIn) as T;
  if (!answer || typeof answer !== 'object') return answer;
  return Object.fromEntries(Object.entries(answer).map(([key, one]) => [key, byTheirNameIn(one)])) as T;
}

/**
 * Fictional-use numbers only: +1 (area) 555-0100 through 555-0199 are reserved and can never ring a real phone. Without
 * a place it is one from where the player lives.
 */
export function simulatedPhoneNumber(seed: string, place: GeoPlace | undefined = getPlayer()?.home): string {
  const r = rng(`phone:${seed}:${clock.now()}`);
  return `+1 (${r.pick(areaCodes(place))}) 555-01${String(r.int(0, 99)).padStart(2, '0')}`;
}
