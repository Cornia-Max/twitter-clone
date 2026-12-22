import type { Id, Ms } from './common';

/** What a company's public status page says about a failure. */
export interface StatusIncident {
  id: Id;
  title: string;
  impact: 'minor' | 'major' | 'critical';
  components: string[];
  from: Ms;
  /** When it is over, once it is. */
  resolvedAt?: Ms;
  /** Newest first, only what has been posted. */
  updates: { at: Ms; stage: string; text: string }[];
  url: string;
}

/** A product that does not work right now, whether its company has said so or not. */
export interface ProductOutage {
  id: Id;
  /** Of whoever runs it. */
  domain: string;
  /** 'Claude' */
  name: string;
  /** What is not working, as its users would say. */
  what: string;
  from: Ms;
  endedAt?: Ms;
  statusUrl?: string;
  /** What the company has said to its users so far, oldest first. */
  said: { at: Ms; text: string }[];
}

export interface StatusService {
  /** Failures of the products of a company, by its domain, newest first. Empty for whoever has no such page here. */
  incidents(domain: string, days: number): StatusIncident[];
  /** What people cannot use, running or over since `since`. Small hiccups are left out. */
  outages?(since: Ms): ProductOutage[];
}

declare module '@/kernel/services' {
  interface Services {
    status: StatusService;
  }
}
