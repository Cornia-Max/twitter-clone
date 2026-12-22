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

export interface StatusService {
  /** Failures of the products of a company, by its domain, newest first. Empty for whoever has no such page here. */
  incidents(domain: string, days: number): StatusIncident[];
}

declare module '@/kernel/services' {
  interface Services {
    status: StatusService;
  }
}
