import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { notify } from '@/world/comms';
import { atHome } from '@/world/ringing';
import { APP } from './app';
import { followCopies } from './copies';
import { followEnergy, keepPhone, phoneAt, spare } from './energy';
import { homePlace } from './home';
import { followShops } from './protect';
import { cableThefts } from './risk';
import { crime, log } from './state';
import { cable, followStreet } from './street';
import { claim, followVisits, look, planNight, truth } from './visits';
import type { CrimeService } from '@/contracts/crime';
import type { ModuleDef } from '@/contracts/module';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'crime.cat': { gearId: Id };
  }
}

/** Looks one day ahead, so that a week away sees as many nights as a week at the screen. Costs nothing. */
export function plan(until: Ms): void {
  const place = homePlace();
  if (!place || crime.get().quiet)
    return void (crime.get().plannedTo < until && crime.set((s) => void (s.plannedTo = until)));
  // An old world begins today, not with the nights it has already lived through.
  let from = crime.get().plannedTo || Math.floor(clock.now() / DAY) * DAY;
  for (; from < until; from += DAY) {
    planNight(from + DAY);
    const date = new Date(from + DAY).toLocaleDateString('sv-SE', { timeZone: place.timezone });
    const r = rng(`cable:${place.lat}:${date}`);
    const lately = crime.get().cables.some(({ at }) => from - at < 60 * DAY) ? 1.8 : 1;
    if (r.chance((cableThefts(place.countryCode) * lately) / 365)) {
      const what = r.chance(0.4) ? 'power' : 'line';
      cable({
        what,
        hours: what === 'power' ? clamp(r.pareto(5, 1.8), 5, 40) : clamp(r.pareto(9, 1.5), 9, 90),
        at: atHome(date, 0, 0) + r.float(1, 5) * HOUR
      });
    }
    const camera = crime.get().gear.find(({ kind, view }) => kind === 'camera' && view !== 'room');
    if (camera && r.chance(0.22))
      schedule(
        'crime.cat',
        { gearId: camera.id },
        { at: atHome(date, 0, 0) + r.float(0, 5) * HOUR, key: `crime:cat:${date}` }
      );
  }
  crime.set((s) => void (s.plannedTo = from));
}

export function startCrime(Copies: CrimeService['Copies']): Unsubscribe[] {
  provide('crime', {
    useQuiet: () => crime.use((s) => s.quiet),
    setQuiet: (on) => crime.set((s) => void (s.quiet = on)),
    Copies,
    spare,
    crowded: () => clock.now() < crime.get().crowdedUntil,
    thefts: () => crime.get().thefts,
    look,
    truth,
    claim,
    phone: (real) => phoneAt(real),
    cable
  });
  // Cameras take every cat for a visitor now and then.
  onTask('crime.cat', ({ gearId }, { at }) => {
    const camera = crime.get().gear.find(({ id }) => id === gearId);
    if (!camera || tryService('local')?.cutOff().includes('internet')) return;
    log({ kind: 'cat', text: 'Animal seen', at, gearId });
    notify({
      appId: APP,
      title: 'Front door: motion seen',
      body: 'Something moved in front of the camera.',
      path: `/camera/${gearId}?at=${at}`,
      group: 'camera',
      at,
      silent: true
    });
  });
  followStreet();
  return [...followEnergy(), ...followCopies(), ...followVisits(), followShops()];
}

export const crimeTicks: ModuleDef['ticks'] = [
  {
    everyMs: 10 * MINUTE,
    run: (now) => {
      plan(now + DAY);
      keepPhone(now);
    }
  }
];
export const catchUpCrime = (_: Ms, to: Ms): void => plan(to + DAY);
