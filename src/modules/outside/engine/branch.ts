import { deskBehind } from '@/world/desks';
import { playerName } from '@/world/player';
import type { Ability } from '@/contracts/actors';
import type { Place } from '@/contracts/outside';

/** A branch of a company: whoever sits there has the same file as the service line, or a counter where one becomes a customer. */
const deskIn = (place: Place) =>
  ['bank', 'shop', 'office', 'other'].includes(place.kind) ? deskBehind(place) : undefined;

export function atTheBranch(place: Place): string {
  const desk = deskIn(place);
  if (!desk) return '';
  return [
    `This is a branch of ${desk.org}, with people who work the counter and the desks and other customers in front of them. ${playerName()} has come in without an appointment. Staff look a customer up in the system once they have shown who they are, and can do there only what is listed.`,
    'The desk where such things are done is staffed: the person behind it is one of the people in the room and gets to the player within a minute or two. Whoever sends a customer on sends them to somebody who is there. What is on the list is done today, on the spot, by the one they are talking to; they come back another day only for something they did not bring. What is not on the list cannot be done here: staff say so, and promise nothing for later.',
    `What the system says about ${playerName()}, for staff only:\n${desk.facts?.() ?? 'Nothing.'}`
  ].join('\n');
}

export const branchDeeds = (place: Place): Ability[] => deskIn(place)?.abilities?.() ?? [];
