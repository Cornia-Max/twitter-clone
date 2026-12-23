import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { notify } from '@/world/comms';
import { charge } from '@/world/money';
import { APP } from './app';
import { crime, has, log } from './state';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'crime.battery': { why: 'low' | 'empty' };
    'crime.fridge': { since: Ms };
    'crime.crowd': Record<string, never>;
  }
}

/* Batteries, a generator and what hangs on them. Everything is computed from the last known state and the time since. */

const ROUTER_W = 18;
const FRIDGE_W = 65;
/** Litres in a small generator's own tank and the can next to it. */
export const FUEL_MAX = 24;
const perHour = (load: number): number => 0.3 + load / 2400;
/** A mean price at the pump, dollars per litre, brought home in a can. */
const LITRE_CENTS = 145;

export interface Power {
  capacityWh: number;
  wh: number;
  /** What the batteries can carry at once. */
  watts: number;
  houseW: number;
  serversW: number;
  /** The servers fit on it and are switched to it. */
  carriesServers: boolean;
  generatorW: number;
  generator: boolean;
  fuelL: number;
  /** The street gives nothing. */
  off: boolean;
  /** Something of the player's own gives power. */
  on: boolean;
}

const outageNow = () => tryService('local')?.outage();
export const serversAtHome = () => {
  const center = tryService('datacenter');
  return (center?.sites() ?? [])
    .filter(({ kind, status }) => kind === 'home' && status !== 'closed')
    .flatMap(({ id }) => center?.nodes(id) ?? [])
    .filter(({ gone, status }) => !gone && status !== 'terminated');
};

/** Pure: how it is at this moment, whatever happened since somebody last looked. */
export function powerAt(at: Ms = clock.now()): Power {
  const { gear, energy } = crime.get();
  const batteries = gear.filter(({ kind }) => kind === 'ups' || kind === 'station');
  const capacityWh = batteries.reduce((sum, { wh = 0 }) => sum + wh, 0);
  const batteryW = batteries.reduce((sum, { watts = 0 }) => sum + watts, 0);
  const generatorW = Math.max(0, ...gear.map(({ kind, watts = 0 }) => (kind === 'generator' ? watts : 0)));
  // A UPS keeps the router; for the kitchen it takes something bigger.
  const houseW = ROUTER_W + (generatorW || gear.some(({ kind }) => kind === 'station') ? FRIDGE_W : 0);
  const serversW = serversAtHome().reduce((sum, { watts }) => sum + watts, 0);
  const outage = outageNow();

  let { wh, fuelL, generator } = energy;
  const fits = (watts: number): boolean => energy.servers && serversW > 0 && houseW + serversW <= watts;
  const step = (hours: number, off: boolean): void => {
    if (hours <= 0) return;
    let rest = hours;
    if (off && generator) {
      const load = houseW + (fits(generatorW) ? serversW : 0);
      const runs = Math.min(rest, fuelL / perHour(load));
      fuelL = Math.max(0, fuelL - runs * perHour(load));
      wh = Math.min(capacityWh, wh + runs * Math.max(0, Math.min(400, generatorW - load)));
      if (fuelL < 0.01) {
        generator = false;
        fuelL = 0;
      }
      rest -= runs;
    }
    if (rest <= 0) return;
    wh = off
      ? Math.max(0, wh - rest * (houseW + (fits(batteryW) ? serversW : 0)))
      : Math.min(capacityWh, wh + (rest * capacityWh) / 3);
  };
  const cutAt = outage && !energy.off ? Math.min(at, Math.max(energy.at, outage.startedAt)) : null;
  if (cutAt !== null) {
    step((cutAt - energy.at) / HOUR, false);
    step((at - cutAt) / HOUR, true);
  } else step((at - energy.at) / HOUR, energy.off && Boolean(outage));

  const off = Boolean(outage);
  const watts = generator ? generatorW : batteryW;
  return {
    capacityWh,
    wh,
    watts,
    houseW,
    serversW,
    carriesServers: fits(watts),
    generatorW,
    generator,
    fuelL,
    off,
    on: generator || wh > 0.5
  };
}

export function spare(): { house: boolean; servers: boolean; line: boolean } {
  const line = has('satellite') || has('backup-line');
  const power = powerAt();
  return power.off
    ? { house: power.on, servers: power.on && power.carriesServers, line }
    : { house: false, servers: false, line };
}

/** Hours until nothing of one's own gives power any more. */
export function hoursLeft(power: Power = powerAt()): number {
  const load = (watts: number): number =>
    power.houseW +
    (crime.get().energy.servers && power.houseW + power.serversW <= watts ? power.serversW : 0);
  const batteryW = crime
    .get()
    .gear.reduce((sum, { kind, watts = 0 }) => sum + (kind === 'ups' || kind === 'station' ? watts : 0), 0);
  return (power.generator ? power.fuelL / perHour(load(power.generatorW)) : 0) + power.wh / load(batteryW);
}

export const span = (hours: number): string => {
  const minutes = Math.round(hours * 60);
  if (minutes < 90) return `${Math.max(1, minutes)} min`;
  const whole = Math.round(hours);
  return whole < 48 ? `${whole} hours` : `${Math.round(hours / 24)} days`;
};

/** Writes down how it is now, and plans the moment at which it changes by itself. */
function settle(at: Ms = clock.now()): Power {
  const power = powerAt(at);
  crime.set((s) => {
    s.energy.at = at;
    s.energy.wh = power.wh;
    s.energy.off = power.off;
    s.energy.generator = power.off && power.generator;
    s.energy.fuelL = power.fuelL;
  });
  cancelTask('crime:low');
  cancelTask('crime:empty');
  if (power.off && power.on) {
    const hours = hoursLeft(power);
    schedule('crime.battery', { why: 'empty' }, { at: at + hours * HOUR + 2000, key: 'crime:empty' });
    if (hours > 0.25)
      schedule('crime.battery', { why: 'low' }, { at: at + hours * 0.8 * HOUR, key: 'crime:low' });
  }
  return power;
}

/** After every change: the router, the servers and the status bar follow. */
const tell = (at: Ms): void => bus.emit('local.supply', { at });

const STORM = /wind|storm|hurricane|tornado|cyclone|flood|quake/i;

/** Without power at home nothing charges the phone. Four and a half percent an hour is a phone that is being used. */
const PER_HOUR = 0.045;
export function phoneAt(real: number, at: Ms = clock.now()): number | undefined {
  const { phone } = crime.get();
  if (!phone) return undefined;
  const hours = Math.max(0, at - phone.from) / HOUR;
  if (!phone.up) return Math.max(0.02, phone.level - hours * PER_HOUR);
  const level = phone.level + hours * 0.6;
  return level >= real ? undefined : level;
}

/** The street went dark, or came back. */
function follow(at: Ms): void {
  const before = crime.get().energy.off;
  const outage = outageNow();
  const power = settle(clock.now());
  if (outage && !before) {
    log({ kind: 'power', text: 'Power outage at home', at: outage.startedAt });
    if (power.on) {
      const left = span(hoursLeft(power));
      log({ kind: 'power', text: `Running on battery, about ${left} left`, at: outage.startedAt });
      notify({
        appId: APP,
        title: 'Power outage at home',
        body: `Running on battery. About ${left} left${
          power.serversW
            ? power.carriesServers
              ? ', servers included'
              : '. The servers need more than it can give'
            : ''
        }.`,
        path: '/power',
        group: 'power',
        at: outage.startedAt
      });
    } else if (power.generatorW)
      notify({
        appId: APP,
        title: 'Power outage at home',
        body: 'The generator is off. Start it to have power again.',
        path: '/power',
        group: 'power',
        at: outage.startedAt
      });
    schedule(
      'crime.fridge',
      { since: outage.startedAt },
      { at: outage.startedAt + 6 * HOUR, key: 'crime:fridge' }
    );
    // Everybody around turns to their phone at once, and the masts run on batteries.
    if (STORM.test(outage.cause) && !outage.stolen) {
      const r = rng(`crowd:${outage.id}`);
      const until = outage.startedAt + r.float(40, 130) * MINUTE;
      if (until > clock.now()) {
        crime.set((s) => void (s.crowdedUntil = until));
        schedule('crime.crowd', {}, { at: until, key: 'crime:crowd' });
        queueMicrotask(() => tell(at));
      }
    }
  }
  if (!outage && before) {
    cancelTask('crime:fridge');
    log({ kind: 'power', text: 'Power is back', at });
  }
  followPhone(clock.now());
}

function followPhone(at: Ms): void {
  // A bill nobody paid leaves days to charge it somewhere else; a dark street does not.
  const dark = Boolean(outageNow()) && (tryService('local')?.cutOff().includes('electricity') ?? false);
  const { phone } = crime.get();
  if (dark && (!phone || phone.up)) {
    const level = phoneAt(1, at) ?? rng(`phone:${Math.floor(at / HOUR)}`).float(0.55, 0.92);
    crime.set((s) => void (s.phone = { from: at, level, up: false }));
  } else if (!dark && phone && !phone.up)
    crime.set((s) => void (s.phone = { from: at, level: phoneAt(1, at) ?? 1, up: true }));
  else if (phone?.up && phoneAt(1, at) === undefined) crime.set((s) => void (s.phone = null));
}

export function startGenerator(on: boolean): { ok: boolean; message?: string } {
  const power = settle();
  if (on && !power.generatorW) return { ok: false, message: 'There is no generator.' };
  if (on && power.fuelL < 0.05) return { ok: false, message: 'The tank is empty.' };
  if (on && !power.off) return { ok: false, message: 'There is power from the street.' };
  crime.set((s) => void (s.energy.generator = on));
  settle();
  log({ kind: 'power', text: on ? 'Generator started' : 'Generator stopped' });
  tell(clock.now());
  followPhone(clock.now());
  return { ok: true };
}
export const fuelPrice = (): number => Math.round(Math.max(0, FUEL_MAX - powerAt().fuelL) * LITRE_CENTS);
export function refuel(source: PaySource): ChargeResult {
  const power = settle();
  const paid = charge({
    source,
    amountCents: Math.round((FUEL_MAX - power.fuelL) * LITRE_CENTS),
    merchant: 'Gas station',
    memo: `${Math.round(FUEL_MAX - power.fuelL)} L of gasoline`,
    category: 'utilities'
  });
  if (paid.ok) {
    crime.set((s) => void (s.energy.fuelL = FUEL_MAX));
    settle();
  }
  return paid;
}
export function serversOnBackup(on: boolean): void {
  settle();
  crime.set((s) => void (s.energy.servers = on));
  settle();
  tell(clock.now());
}

export function followEnergy(): Unsubscribe[] {
  onTask('crime.battery', ({ why }, { at }) => {
    const power = settle(clock.now());
    if (!power.off) return;
    if (why === 'low' && power.on) {
      log({ kind: 'power', text: `Backup power is low, about ${span(hoursLeft(power))} left`, at });
      notify({
        appId: APP,
        title: 'Backup power is low',
        body: `About ${span(hoursLeft(power))} left.`,
        path: '/power',
        group: 'power',
        at
      });
      return;
    }
    if (power.on) return;
    log({
      kind: 'power',
      text: power.generatorW ? 'The generator is out of fuel' : 'The battery is empty',
      at
    });
    tell(at);
    followPhone(clock.now());
  });
  onTask('crime.fridge', ({ since }, { at }) => {
    if (outageNow()?.startedAt !== since || spare().house) return;
    log({ kind: 'fridge', text: 'The fridge has been without power for 6 hours', at });
    notify({
      appId: APP,
      title: 'The fridge has been off for 6 hours',
      body: 'Meat, milk and leftovers in it are no longer safe to eat.',
      path: '/activity',
      group: 'power',
      at
    });
  });
  onTask('crime.crowd', (_, { at }) => tell(at));
  if (!crime.get().energy.at) crime.set((s) => void (s.energy.at = clock.now()));
  return [bus.on('local.supply', ({ at }) => follow(at))];
}
/** New batteries come charged by a third, as shops ship them. */
export function plugIn(wh: number, fuel: boolean): void {
  settle();
  crime.set((s) => {
    s.energy.wh += wh * 0.3;
    if (fuel) s.energy.fuelL = Math.max(s.energy.fuelL, 3.6);
  });
  settle();
}
export const keepPhone = followPhone;
