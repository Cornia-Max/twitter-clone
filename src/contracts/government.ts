import type { Id, Ms } from './common';

/**
 * What an act of a government changes while it holds. `hardware`: what servers, chips and graphics cards cost there.
 * `permits`: how long a building permit and a grid connection take there. `costs`: what running a company of that
 * business costs. `reputation`: how the companies concerned are seen.
 */
export type RuleOn = 'hardware' | 'permits' | 'costs' | 'reputation';

export interface Rule {
  actId: Id;
  title: string;
  country: string;
  on: RuleOn;
  /** Plus is a burden, minus a relief. */
  percent: number;
  url: string;
}

/** What governments have decided in this world, for whoever owns the thing they decide about. */
export interface GovernmentService {
  /** What holds in a country right now. Rules of the European Union hold in its members. */
  rules(on: RuleOn, country: string): Rule[];
  /** 1 while nothing holds: a duty of ten percent is 1.1. */
  factor(on: RuleOn, country: string): number;
}

declare module '@/kernel/services' {
  interface Services {
    government: GovernmentService;
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Something that took time or cost money there takes `ratio` times as much from now on. */
    'government.rule': {
      on: RuleOn;
      country: string;
      countries: string[];
      ratio: number;
      why: string;
      at: Ms;
    };
  }
}
