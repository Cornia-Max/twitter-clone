import { Plane } from 'lucide-react';
import { clock, SECOND } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { offerDoors } from '@/world/console-sections';
import { player } from '@/world/player';
import { provide } from '@/kernel/services';
import { followSpeed, holdTime } from '@/kernel/time';
import { around, arrive, callerHere, takeAlong } from './arrivals';
import { startContact } from './contact';
import { direct, panel } from './direction';
import { maybeSomething } from './encounters';
import { settleHome } from './home';
import { settleJourneys, startJourneys } from './journey';
import { startHosts } from './journey/hosts';
import { startOffices } from '@/world/offices';
import { nearest, placesOf, searchPlaces } from './places';
import { streetsBetween } from './routes';
import { enterVisit, settleScene, startVisit, wakeScene } from './scene';
import { currentPlace, homePlace, outside, sameTown } from './state';
import { trafficAt } from './travel';
import { onArrival, settleTrip, startTrips, travelTime } from './trips';
import { amend, arrange, cancel, deadlineOf, outcomes, settleVisits, visitAt, visits } from './visits';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** Journeys first: somebody who arrived while nobody looked did not miss the appointment there. */
export function settle(now: Ms): void {
  settleTrip(now);
  settleJourneys(now);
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
    amend,
    cancel: (id, reason) => cancel(id, reason),
    visits,
    home: homePlace,
    whereabouts: () => {
      const { since, trip } = outside.get();
      return {
        place: currentPlace(),
        since,
        ...(trip && trip.arriveAt > clock.now() && { travellingTo: trip.to, arrivesAt: trip.arriveAt })
      };
    },
    arrive: (visit) => {
      const here = arrive(visit);
      // They wait as long as people really wait, not as long as a fast clock says.
      followSpeed();
      return here;
    },
    takeAlong,
    begin: startVisit,
    around,
    travelTime,
    nearest,
    find: async (tag, near, radius, limit) => (await placesOf(tag, near, radius, limit)) ?? [],
    search: async (query) => (await searchPlaces(query)) ?? [],
    drive: async (from, to) => {
      const { driveMs, path } = await streetsBetween(from, to);
      return { driveMs, path };
    },
    traffic: (at) => trafficAt(at, currentPlace().timezone),
    outcomes,
    direct,
    panel
  });
  offerDoors('outside', (companyId) => [
    {
      id: 'travel',
      label: 'Travel',
      icon: Plane,
      group: 'Company',
      open: () => openApp('outside', `/travel/new?company=${companyId}`)
    }
  ]);
  wakeScene();
  return [
    // Whoever has moved to another town wakes up there, not in the street they last stood in.
    player.subscribe((state, before) => {
      if (!state.me || !before.me || sameTown(state.me.home, before.me.home)) return;
      outside.set((s) => {
        Object.assign(s, { home: null, place: null, spot: null, trip: null, encounter: null, indoors: true });
        s.since = clock.now();
        s.recent = [];
      });
    }),
    holdTime('meeting', () => {
      const { scene } = outside.get();
      if (!scene || scene.status === 'over') return null;
      return {
        why: scene.byVideo ? 'You are in a video call' : `You are with people at ${scene.place.name}`
      };
    }),
    holdTime('door', () => {
      const visit = callerHere();
      const until = visit && deadlineOf(visit);
      if (!visit || until === undefined || until < clock.now()) return null;
      return {
        why: visit.title,
        until: until + SECOND,
        offer: visit.place.kind === 'home' ? 'Do not open until they leave' : 'Ignore them until they leave',
        open: { appId: 'outside', path: `/visit/${visit.id}` }
      };
    }),
    holdTime('trip', () => {
      const { trip } = outside.get();
      if (!trip || trip.arriveAt <= clock.now()) return null;
      return {
        why: `You are on your way to ${trip.to.name}`,
        until: trip.arriveAt,
        offer: 'Skip to your arrival',
        mayRunFast: true
      };
    }),
    ...startTrips(),
    ...startContact(),
    startHosts(),
    ...startJourneys(),
    ...startOffices(),
    onArrival((place, at) => {
      const visit = visitAt(place, at);
      // Whoever is brought somewhere does not decide when to go in.
      if (visit?.arrival) {
        enterVisit(visit.id);
        return visit.arrival.sign;
      }
      return visit && `${visit.title}. Go in when you are ready.`;
    })
  ];
}
