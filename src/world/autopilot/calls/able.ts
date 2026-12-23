import { brainAvailable } from '@/brain';
import { shareLimit, shareSpent } from '../look';
import { pilotOf } from '../state';
import { botName, phoneTalks } from './state';
import type { Id } from '@/contracts/common';
import type { Pilot } from '../types';

/** Why it cannot talk at the moment, in words for the player. */
export function unable(pilot: Pilot): string | undefined {
  if (shareSpent() >= shareLimit(pilot))
    return `${botName()} has used its part of today\u2019s Claude budget, so this one is for you`;
  if (!brainAvailable('live')) return `${botName()} cannot talk without Claude, so this one is for you`;
  return undefined;
}

/** Appointments of a company are held on the phone when somebody is there who can sit in for the player. */
export function sitsIn(companyId: Id): boolean {
  const pilot = pilotOf(companyId);
  return !!pilot?.on && phoneTalks.get().takes !== 'none' && !unable(pilot);
}
/** The kind of a call that is such an appointment. */
export const MEETING = 'seat.meeting';
