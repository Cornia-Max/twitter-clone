import { useEffect, useSyncExternalStore } from 'react';
import { clock } from './clock';
import { createSlice } from './slice';
import type { Stretch } from './clock';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** Seconds of this world per real second. */
export const SPEEDS = [1, 10, 60, 600] as const;

/** The course of time, saved with the world: it goes into backups and is back before anything else starts. */
export const time = createSlice('time', () => ({
  stretches: [] as Stretch[],
  /** What the player chose. It holds while the page is open and nothing needs real time. */
  speed: 1
}));

/* ------------------------------------------------- what needs real time ------------------------------------------ */

/** Something that goes on in real time and cannot be shortened: a phone call, a conversation at a table. */
export interface Hold {
  /** For the player, as a sentence without its full stop: 'You are on the phone with Maria'. */
  why: string;
  /** When it is over by itself. The player is then offered to skip exactly that far. */
  until?: Ms;
  /** What the player finds at the end, for the button: 'Skip to your arrival'. */
  offer?: string;
  /** The clock may still run faster: a train ride. */
  mayRunFast?: boolean;
  /** Only the clock must not run faster: the player is reading or deciding something. */
  maySkip?: boolean;
  /** Where the player deals with it: the door somebody is knocking at. */
  open?: { appId: string; path: string };
}
const holds = new Map<string, () => Hold | null | undefined>();

/** Says that time cannot be skipped now, and why. Asked often: read state, do no work. */
export function holdTime(id: string, ask: () => Hold | null | undefined): Unsubscribe {
  holds.set(id, ask);
  return () => void holds.delete(id);
}

/** What keeps the player from skipping now. `except`: what they have decided to sit through, by its `why`. */
export function heldBy(except?: string): Hold | null {
  for (const ask of holds.values()) {
    const hold = ask();
    if (hold && !hold.maySkip && hold.why !== except) return hold;
  }
  return null;
}

/** A second is a second while this is on the screen: nobody can read a question whose answer changes meanwhile. */
export function useRealTime(why: string): void {
  useEffect(() => {
    const stop = holdTime(`screen:${why}`, () => ({ why, maySkip: true }));
    followSpeed();
    return () => {
      stop();
      followSpeed();
    };
  }, [why]);
}

/** A program of the player that really computes on this device. It takes as long as it takes. */
export interface RunningProgram {
  /** 'train.py' */
  name: string;
  /** 'vast-7f21' */
  where: string;
  /** Ends it the way closing the page would. */
  stop: () => void;
}
let programs: () => RunningProgram[] = () => [];
export function watchPrograms(list: () => RunningProgram[]): Unsubscribe {
  programs = list;
  return () => void (programs = () => []);
}
export const runningPrograms = (): RunningProgram[] => programs();

/** Why the clock cannot run faster at the moment. */
function mustBeReal(): Hold | null {
  for (const ask of holds.values()) {
    const hold = ask();
    if (hold && !hold.mayRunFast) return hold;
  }
  const [program] = programs();
  return program ? { why: `${program.name} is running on ${program.where} and needs real time` } : null;
}

/* ------------------------------------------------------- speed ---------------------------------------------------- */

let running = false;
/** Set by kernel/skip.ts: the clock is being moved by hand. */
let byHand = false;
export const moveByHand = (on: boolean): void => {
  byHand = on;
  clock.setSpeed(on ? 0 : 1);
  followSpeed();
};
export const skipping = (): boolean => byHand;

/** What the clock waits for, and since when. A line that is dead holds nobody up for longer than this. */
const awaited = new Map<Promise<unknown>, Ms>();
const AWAITED_FOR: Ms = 25_000;
/**
 * Somebody whose answer the days ahead depend on: a deputy who decides, a call that is held. While days pass in seconds the
 * clock stands still until they are done, longer than it does for everybody else. `kernel/skip.ts` has the end of all patience.
 */
export function clockWaits<T>(work: Promise<T>): Promise<T> {
  if (byHand) {
    awaited.set(work, performance.now());
    const done = (): void => void awaited.delete(work);
    work.then(done, done);
  }
  return work;
}
export const clockIsAwaited = (): boolean =>
  [...awaited.values()].some((since) => performance.now() - since < AWAITED_FOR);

/** Lets the clock run as fast as the player wants, as long as they are here and nothing needs real time. */
export function followSpeed(): void {
  if (!running || byHand) return;
  const { speed } = time.get();
  const here = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const wanted = speed > 1 && here && !mustBeReal() ? speed : 1;
  if (clock.speed() === wanted) clock.touch();
  else clock.setSpeed(wanted);
  keepTime();
}

export function chooseSpeed(speed: number): void {
  time.set((s) => void (s.speed = (SPEEDS as readonly number[]).includes(speed) ? speed : 1));
  followSpeed();
}

function keepTime(): void {
  if (time.get().stretches !== clock.history()) time.set((s) => ({ ...s, stretches: clock.history() }));
}

/** Before any module starts: the clock goes on from where this world was. */
export function startTime(reached: Ms): void {
  const { stretches } = time.get();
  clock.restore(Array.isArray(stretches) ? stretches : [], reached);
  keepTime();
}
/** The world is up: from now on it may run fast. */
export function runTime(): void {
  running = true;
  followSpeed();
}
export function stopTime(): void {
  if (running) clock.setSpeed(1);
  running = false;
  byHand = false;
  keepTime();
}

/** How fast the clock runs right now, what the player chose, and what holds it up. */
export function useSpeed(): { now: number; chosen: number; hold: Hold | null } {
  const now = useSyncExternalStore(clock.subscribe, clock.speed, clock.speed);
  const chosen = time.use((s) => s.speed);
  return { now, chosen, hold: chosen > 1 && now === 1 ? mustBeReal() : null };
}
