import { oneLine } from '@/brain/quote';
import { countryName } from '@/world/governments';
import { usd } from '@/world/money';
import { dateTime } from '../localtime';
import { currentTrip } from '../trips';
import { sentHome } from './index';
import { departure, journeyOf, permitFor } from './state';
import type { Ability } from '@/contracts/actors';
import type { Place } from '@/contracts/outside';
import type { Trip } from '../types';

const atBorder = (place: Place): boolean => place.id.startsWith('on:border:');

/** What lies in front of the officer. */
export function papersAt(trip: Trip): string {
  const journey = journeyOf(trip.journey?.id);
  if (!journey) return '';
  if (trip.journey?.way === 'back')
    return 'They come home on their own passport; the officer only looks up when something is odd, and customs may ask what is in the bag.';
  const { entry, back, stay, to } = journey;
  const permit = permitFor(entry.country, trip.arriveAt, entry.passport);
  return [
    `They have landed and stand in front of the border officer whose turn it is; others wait behind them. The officer has the passport (${countryName(entry.passport)}) open and wants to know why they come, for how long, where they stay and who pays, and believes what fits together.`,
    permit
      ? `Permit in the system: ${permit.name}, ${permit.status}. Asked for with these words: "${oneLine(permit.purpose)}".`
      : 'No permit is needed for a short visit.',
    back
      ? `Return ticket: ${back.segments[0].number} on ${dateTime(departure(back), to.timezone)}.`
      : 'No return ticket.',
    stay
      ? `Room: ${stay.place.name}, ${stay.nights} nights, ${usd(stay.nightCents)} a night.`
      : 'No address given for the stay.'
  ].join(' ');
}

/** The officer can also say no. */
export const borderDeeds = (place: Place): Ability[] =>
  atBorder(place) && currentTrip()?.journey?.way === 'out'
    ? [
        {
          id: 'refuse_entry',
          what: 'the border officer does not let the player into the country: the permit is cancelled and they are put on the next plane back. Decided after a second look and with a reason that would stand in a report: a lie that came out, work without a permit, threats, a bribe. Rudeness, nerves or a missing letter are no reason. text: the reason, one sentence.',
          run: ({ text = '' }) => sentHome(text.trim() || 'The purpose of the visit was not credible.')
        }
      ]
    : [];
