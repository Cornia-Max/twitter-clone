import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import type { Cents, Ms } from '@/contracts/common';

/** Something that lifted or hurt somebody at work, and fades. */
export interface Shock {
  at: Ms;
  /** -1..1 */
  by: number;
  /** Days until half of it is forgotten. */
  halfLife: number;
  why: string;
}

export interface Circumstances {
  salaryCents: Cents;
  /** What they could get elsewhere. */
  marketCents: Cents;
  equityBps: number;
  /** Hours of work waiting for them. */
  backlogHours: number;
  /** How they feel about the player, -100..100. */
  sentiment: number;
  /** Months the money lasts; Infinity when nobody worries. */
  runwayMonths: number;
  healthInsurance: boolean;
  /** Paydays that were missed and are still owed. */
  unpaid: number;
}

/** Where somebody's mood settles if nothing else happens. */
export function restingMorale(c: Circumstances): number {
  const pay = clamp((c.salaryCents / Math.max(1, c.marketCents) - 1) * 0.6, -0.3, 0.16);
  const equity = Math.min(0.06, c.equityBps / 2500);
  const weeks = c.backlogHours / 40;
  const load = weeks < 0.05 ? -0.04 : weeks <= 1 ? 0.03 : -Math.min(0.3, (weeks - 1) * 0.09);
  const boss = clamp(c.sentiment / 100, -1, 1) * 0.2;
  const worry = c.runwayMonths >= 6 ? 0 : -(1 - c.runwayMonths / 6) * 0.14;
  const care = c.healthInsurance ? 0.04 : -0.04;
  return clamp(0.62 + pay + equity + load + boss + worry + care - 0.25 * Math.min(2, c.unpaid), 0.02, 0.97);
}

const SETTLES_DAYS = 9;

export interface Mood {
  /** Without the shocks. */
  level: number;
  at: Ms;
  shocks: Shock[];
}

/** The mood at a moment, in closed form: the level drifts to where the circumstances put it, shocks fade on top. */
export function moraleAt(mood: Mood, resting: number, at: Ms): number {
  return clamp(levelAt(mood, resting, at) + shocksAt(mood.shocks, at), 0, 1);
}
export const levelAt = ({ level, at: since }: Mood, resting: number, at: Ms): number =>
  resting + (level - resting) * Math.exp(-Math.max(0, at - since) / (SETTLES_DAYS * DAY));
export const shocksAt = (shocks: Shock[], at: Ms): number =>
  shocks.reduce(
    (total, s) => (s.at > at ? total : total + s.by * 0.5 ** ((at - s.at) / (s.halfLife * DAY))),
    0
  );

/** Settles the level at `at`, so that new circumstances only count from now on, and drops what is forgotten. */
export const settleMood = (mood: Mood, resting: number, at: Ms): Mood => ({
  level: levelAt(mood, resting, at),
  at: Math.max(mood.at, at),
  shocks: mood.shocks.filter((s) => Math.abs(shocksAt([s], at)) > 0.004 || s.at > at)
});

/** How much gets done in an hour of work: a bad mood costs nearly half. */
export const efficiency = (morale: number, skill: number): number =>
  (0.55 + 0.5 * morale) * (0.6 + 0.6 * skill);

/** How good a finished piece of work is. `clarity`: how well it was explained; `luck` -1..1. */
export const qualityOf = (input: { skill: number; morale: number; clarity: number; luck: number }): number =>
  clamp(
    0.08 + input.skill * 0.55 + input.clarity * 0.2 + (input.morale - 0.5) * 0.3 + input.luck * 0.1,
    0.03,
    0.98
  );
