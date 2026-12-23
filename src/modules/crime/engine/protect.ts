import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { localName } from '@/world/local-names';
import { cancelSubscription, charge, money, subscribe } from '@/world/money';
import { persona } from '@/world/personas';
import { simulatedPhoneNumber } from '@/world/player';
import { APP } from './app';
import { plugIn } from './energy';
import { gearOf, nameOf } from './gear';
import { homePlace } from './home';
import { crime, editTheft, has, log } from './state';
import type {} from '@/contracts/events';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Service } from './state';

/** An invented firm around the corner. Real ones are not blamed for a guard who sleeps. */
export function firm(): string {
  const place = homePlace();
  const r = rng(`firm:${place?.city}`);
  return `${r.pick(['Night Heron', 'Blue Gate', 'Harbor Watch', 'Lantern', 'Ironwood', 'Two Rivers'])} Security`;
}
const level = (): number => {
  const place = homePlace();
  const rent = place ? tryService('locality')?.rentLevel(place) : undefined;
  return Math.min(1.6, Math.max(0.35, (rent ?? 1500) / 1700));
};
export const priceOf = (kind: Service['kind']): number =>
  kind === 'alarm' ? Math.round(34 * level()) * 100 : Math.round((3900 * level()) / 50) * 5000;
export const repairPrice = (): number => Math.round((420 * level()) / 5) * 500;

const guardSeed = (): string => `guard:${homePlace()?.city}`;
export function guard(): { id: Id; name: string } | undefined {
  const place = homePlace();
  if (!place) return undefined;
  const base = persona(guardSeed());
  return { id: base.id, name: localName(guardSeed(), place.countryCode)?.name ?? base.name };
}
/** One night in six he sleeps. He would not say so. */
export function guardOn(at: Ms): 'awake' | 'asleep' | null {
  if (!running('guard')) return null;
  return rng(`${guardSeed()}:${Math.floor(at / DAY)}`).chance(0.17) ? 'asleep' : 'awake';
}
export const running = (kind?: Service['kind']): boolean => {
  const { service } = crime.get();
  return Boolean(
    service &&
    (!kind || service.kind === kind) &&
    money.get().subscriptions[service.subscriptionId]?.status !== 'canceled'
  );
};

export function hire(kind: Service['kind'], source: PaySource): { ok: boolean; message?: string } {
  if (kind === 'alarm' && !has('alarm')) return { ok: false, message: 'An alarm has to be in place first.' };
  const place = homePlace();
  const name = firm();
  const paid = subscribe({
    merchant: name,
    plan: kind === 'alarm' ? 'Alarm monitoring, day and night' : 'Night guard at your home',
    amountCents: priceOf(kind),
    interval: 'month',
    source,
    category: 'other',
    ref: 'crime:service'
  });
  if (!paid.ok) return paid;
  dismiss();
  const person = kind === 'guard' && place ? guard() : undefined;
  if (person && place)
    rememberActor({
      ...persona(guardSeed()),
      name: person.name,
      occupation: `Night guard for ${name}, watches the player's home`,
      bio: undefined,
      location: `${place.city}, ${place.country}`,
      handles: { phone: simulatedPhoneNumber(guardSeed(), place) }
    });
  crime.set(
    (s) =>
      void (s.service = {
        kind,
        firm: name,
        subscriptionId: paid.subscription.id,
        since: clock.now(),
        guardId: person?.id
      })
  );
  log({
    kind: 'device',
    text: kind === 'alarm' ? `${name} watches the alarm` : `${person?.name} watches your home at night`
  });
  return { ok: true };
}
export function dismiss(): void {
  const { service } = crime.get();
  if (!service) return;
  cancelSubscription(service.subscriptionId);
  crime.set((s) => void (s.service = null));
}

export function repair(theftId: Id, source: PaySource): ChargeResult {
  const paid = charge({
    source,
    amountCents: repairPrice(),
    merchant: 'Locksmith',
    memo: 'New door frame and lock',
    category: 'other'
  });
  if (paid.ok) {
    editTheft(theftId, (theft) => void (theft.broken = false));
    crime.set((s) => {
      for (const theft of s.thefts) if (theft.target === 'home') theft.broken = false;
    });
    log({ kind: 'device', text: 'The front door was repaired' });
  }
  return paid;
}

export const followShops = (): Unsubscribe =>
  bus.on('order.delivered', ({ items, at }) => {
    for (const { title, quantity, priceCents } of items)
      for (let i = 0; i < Math.min(quantity, 4); i++) {
        const found = gearOf(title);
        found.forEach((what, part) => {
          // The second camera of the same kind looks at what the first one does not see.
          const views = crime.get().gear.flatMap(({ view }) => view ?? []);
          const view =
            what.kind === 'camera' && views.includes('door') && !views.includes('room') ? 'room' : what.view;
          const gear = { ...what, view, id: newId('gear'), title, at, priceCents: part ? 0 : priceCents };
          crime.set((s) => void s.gear.push(gear));
          const label =
            gear.kind === 'camera'
              ? `Camera at the ${gear.view === 'room' ? 'servers' : 'front door'}`
              : nameOf(gear);
          if (gear.wh || gear.kind === 'generator') plugIn(gear.wh ?? 0, gear.kind === 'generator');
          log({ kind: 'device', text: `${label} is set up`, at, gearId: gear.id });
          if (!part)
            notify({
              appId: APP,
              title: `${label} is ready`,
              body: gear.kind === 'camera' ? 'See what it sees at any time.' : 'It is set up at home.',
              path: gear.kind === 'camera' ? `/camera/${gear.id}` : '/',
              group: 'device',
              at
            });
        });
        if (found.some(({ kind }) => kind === 'satellite' || kind === 'backup-line'))
          bus.emit('local.supply', { at: clock.now() });
      }
  });
