import { clamp } from '@/kernel/rng';
import { DAY } from '@/kernel/clock';
import type { Gear } from '@/contracts/crime';
import type { Ms } from '@/contracts/common';

/*
 * How often somebody comes. The base is public: burglaries the police recorded per 100,000 people (UNODC, by country,
 * newest year each). People are not homes and not everybody reports, so for homes it is multiplied: 2.5 people in a home,
 * and about 45 in 100 burglaries reported (US and Dutch victim surveys). With that the United States come out at 1.5% of
 * homes a year, and its own survey says 1.2%. Where the police hears of very little, a victim survey says more:
 * Jamaica, JNCVS 2019: 9% of homes had a crime in the home within a year, about half of it break-ins.
 */
const RECORDED: Record<string, number> = {
  US: 268.5,
  CA: 304.5,
  GB: 370,
  IE: 177.7,
  AU: 608.6,
  NZ: 1148,
  DE: 352.4,
  FR: 458.1,
  ES: 297.6,
  IT: 262.2,
  NL: 181.3,
  BE: 409.8,
  SE: 597.8,
  NO: 289.8,
  DK: 517.3,
  FI: 110.6,
  CH: 516.4,
  AT: 703,
  PL: 148.5,
  PT: 149.5,
  GR: 124.6,
  JP: 34.8,
  KR: 20.1,
  SG: 2,
  HK: 11.9,
  CL: 462.3,
  CR: 457,
  IL: 114.3,
  CZ: 271,
  IS: 296.9,
  AE: 4.2
};
const SURVEYED: Record<string, number> = {
  JM: 0.045,
  ZA: 0.055,
  NG: 0.05,
  KE: 0.05,
  IN: 0.012,
  MX: 0.03,
  BR: 0.03,
  TT: 0.03,
  BB: 0.02,
  BS: 0.025,
  CO: 0.03,
  AR: 0.03,
  GH: 0.045
};
const PER_HOME = 2.5 / 0.45 / 100_000;

/** Share of homes that are broken into within a year. */
export const breakIns = (country: string): number => {
  const code = country.toUpperCase();
  return SURVEYED[code] ?? (RECORDED[code] ?? 250) * PER_HOME;
};
export const sourceOf = (country: string): string =>
  country.toUpperCase() === 'JM'
    ? 'Jamaica National Crime Victimisation Survey 2019'
    : SURVEYED[country.toUpperCase()]
      ? 'estimate from national victim surveys'
      : 'UNODC, burglaries recorded by the police, and how many are reported';

/**
 * Streets that lose a cable within a year. Nobody counts this by country: an estimate from what networks and utilities
 * report (Kingston had several cuts in 2025, South Africa has them every week, most of Europe hardly ever at homes).
 */
const CABLES: Record<string, number> = {
  JM: 0.3,
  TT: 0.2,
  ZA: 1.8,
  NG: 0.9,
  KE: 0.7,
  GH: 0.5,
  IN: 0.35,
  BR: 0.4,
  MX: 0.3,
  CO: 0.3,
  CL: 0.35,
  US: 0.03,
  GB: 0.03,
  FR: 0.03,
  DE: 0.02,
  IT: 0.04,
  ES: 0.05
};
export const cableThefts = (country: string): number => CABLES[country.toUpperCase()] ?? 0.03;

export interface Situation {
  at: Ms;
  country: string;
  /** What can be carried away, dollars. */
  worth: number;
  seen: { at: Ms; kind: 'post' | 'address' | 'fired' }[];
  gear: Pick<Gear, 'kind'>[];
  service?: 'alarm' | 'guard';
  /** The door is still open from the last time, and when they last came. */
  broken: boolean;
  lastAt?: Ms;
}

const KEEPS_AWAY: Partial<Record<Gear['kind'], number>> = {
  lock: 0.6,
  light: 0.75,
  camera: 0.75,
  alarm: 0.6
};

/** Chance within a year that somebody comes to this home. Shown wealth weighs more than wealth. */
export function homeRisk({ at, country, worth, seen, gear, service, broken, lastAt }: Situation): number {
  const lately = (kind: string, days: number): number =>
    seen.filter((one) => one.kind === kind && at - one.at < days * DAY).length;
  const shown = 1 + Math.min(3, lately('post', 90)) * 0.9;
  const address = lately('address', 365) ? 1.8 : 1;
  const angry = lately('fired', 90) ? 1.35 : 1;
  const tempting = 0.4 + 0.75 * Math.log10(1 + worth / 1000);
  let away = 1;
  for (const kind of new Set(gear.map((one) => one.kind))) away *= KEEPS_AWAY[kind] ?? 1;
  if (service) away *= service === 'guard' ? 0.35 : 0.75;
  const again = lastAt !== undefined && at - lastAt < 90 * DAY ? (broken ? 3 : 1.6) : 1;
  return clamp(breakIns(country) * tempting * shown * address * angry * away * again, 0.0005, 0.8);
}

/** Somebody who is there already: does what stands in their way send them off with nothing? */
export function sentAway(
  gear: Pick<Gear, 'kind'>[],
  guard: 'awake' | 'asleep' | null,
  playerHome: boolean
): number {
  const chance: Partial<Record<Gear['kind'], number>> = {
    lock: 0.35,
    light: 0.15,
    camera: 0.12,
    alarm: 0.45
  };
  let stays = 1;
  for (const kind of new Set(gear.map((one) => one.kind))) stays *= 1 - (chance[kind] ?? 0);
  if (guard === 'awake') stays *= 0.08;
  if (playerHome) stays *= 0.75;
  return 1 - stays;
}

/** A building site with copper on it, without anybody there at night. */
export const siteRisk = (country: string, security: 'fence' | 'cameras' | 'guards'): number =>
  clamp(breakIns(country) * 5 * { fence: 1, cameras: 0.55, guards: 0.15 }[security], 0.01, 0.5);
