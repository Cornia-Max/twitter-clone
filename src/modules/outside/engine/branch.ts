import { deskNamed } from '@/world/desks';
import { playerName } from '@/world/player';
import type { Ability } from '@/contracts/actors';
import type { Place } from '@/contracts/outside';

/** A branch of a company the player is a customer of: whoever sits there has the same file as the service line. */
const deskIn = (place: Place) =>
  ['bank', 'shop', 'office', 'other'].includes(place.kind) ? deskNamed(place.name) : undefined;

export function atTheBranch(place: Place): string {
  const desk = deskIn(place);
  if (!desk) return '';
  return [
    `This is a branch of ${desk.org}, with people who work the counter and the desks and other customers in front of them. ${playerName()} has come in without an appointment. Staff look a customer up in the system once they have shown who they are, and can do there only what is listed.`,
    `What the system says about ${playerName()}, for staff only:\n${desk.facts?.() ?? 'Nothing.'}`
  ].join('\n');
}

export const branchDeeds = (place: Place): Ability[] => deskIn(place)?.abilities?.() ?? [];
