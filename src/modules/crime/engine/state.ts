import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Gear, Theft } from '@/contracts/crime';
import type { Id, Ms } from '@/contracts/common';

export type EventKind = 'person' | 'cat' | 'car' | 'light' | 'alarm' | 'power' | 'line' | 'device' | 'fridge';
export interface HomeEvent {
  id: Id;
  at: Ms;
  kind: EventKind;
  text: string;
  gearId?: Id;
  theftId?: Id;
}
export interface Copy {
  /** The server has been told to make one every night. */
  on: boolean;
  name: string;
  /** The last good one. */
  at?: Ms;
  bytes?: number;
  subscriptionId?: Id;
}
export interface Service {
  kind: 'alarm' | 'guard';
  firm: string;
  subscriptionId: Id;
  since: Ms;
  guardId?: Id;
}

export const crime = createSlice('crime', () => ({
  /** One line in Settings: nobody comes, no cable is taken. */
  quiet: false,
  gear: [] as Gear[],
  /** Days up to here have been thought about. */
  plannedTo: 0,
  thefts: [] as Theft[],
  events: [] as HomeEvent[],
  /** Things of some worth that were delivered to the door: a thief wants them, the insurer wants the receipt. */
  bought: [] as { title: string; cents: number; at: Ms }[],
  /** Who could know what stands there. */
  seen: [] as { at: Ms; kind: 'post' | 'address' | 'fired'; text: string }[],
  energy: { at: 0, wh: 0, off: false, servers: true, generator: false, fuelL: 0 },
  phone: null as null | { from: Ms; level: number; up: boolean },
  crowdedUntil: 0,
  copies: {} as Record<Id, Copy>,
  encrypted: [] as Id[],
  service: null as Service | null,
  /** Cables that were taken in the street. They come back for the new one. */
  cables: [] as { at: Ms; what: 'power' | 'line' }[]
}));

export function log(event: Omit<HomeEvent, 'id' | 'at'> & { at?: Ms }): HomeEvent {
  const entry: HomeEvent = { ...event, id: newId('homeev'), at: event.at ?? clock.now() };
  crime.set((s) => {
    s.events.push(entry);
    s.events.sort((a, b) => a.at - b.at);
    if (s.events.length > 160) s.events.splice(0, s.events.length - 160);
  });
  return entry;
}

export const theftById = (id: Id): Theft | undefined => crime.get().thefts.find((theft) => theft.id === id);
export const editTheft = (id: Id, change: (theft: Theft) => void): void =>
  crime.set((s) => {
    const theft = s.thefts.find((one) => one.id === id);
    if (theft) change(theft);
  });
export const has = (kind: Gear['kind']): boolean => crime.get().gear.some((gear) => gear.kind === kind);
