import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { startContact } from './contact';
import { maybeSomething } from './encounters';
import { settleHome } from './home';
import { nearest } from './places';
import { settleScene, wakeScene } from './scene';
import { currentPlace, outside } from './state';
import { onArrival, settleTrip, startTrips, travelTime } from './trips';
import { arrange, cancel, outcomes, settleVisits, visitAt, visits } from './visits';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** Journeys first: somebody who arrived while nobody looked did not miss the appointment there. */
export function settle(now: Ms): void {
  settleTrip(now);
  settleScene(now);
  settleVisits(now);
}

export function tick(now: Ms): void {
  settle(now);
  void settleHome();
  void maybeSomething(now);
}

export function startOutside(): Unsubscribe[] {
  provide('outside', {
    arrange,
    cancel: (id, reason) => cancel(id, reason),
    visits,
    whereabouts: () => {
      const { since, trip } = outside.get();
      return {
        place: currentPlace(),
        since,
        ...(trip && trip.arriveAt > clock.now() && { travellingTo: trip.to, arrivesAt: trip.arriveAt })
      };
    },
    travelTime,
    nearest,
    outcomes
  });
  wakeScene();
  return [
    ...startTrips(),
    ...startContact(),
    onArrival((place, at) => {
      const visit = visitAt(place, at);
      return visit && `${visit.title}. Go in when you are ready.`;
    })
  ];
}
