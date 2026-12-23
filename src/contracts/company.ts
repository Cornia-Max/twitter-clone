import type { Cents, Id, Ms } from './common';

export type CompanyStatus = 'filing' | 'active' | 'delinquent' | 'chapter11' | 'chapter7' | 'dissolved';

export interface Company {
  id: Id;
  name: string;
  legalName: string;
  type: 'C Corporation' | 'LLC' | 'Public Benefit Corporation' | 'Sole Proprietorship';
  state: string;
  /** Where it is registered: ISO code of a country, or 'US-WY' for a state. Without it: Delaware. */
  country?: string;
  /** Form of that country, see src/world/companies. `type` says what it behaves like. */
  form?: string;
  status: CompanyStatus;
  sector: string;
  description: string;
  logoUrl?: string;
  domain?: string;
  address?: string;
  filedAt: Ms;
  incorporatedAt?: Ms;
  fileNumber?: string;
  ein?: string;
  sharesAuthorized: number;
  holders: {
    name: string;
    shares: number;
    class: 'common' | 'preferred' | 'option' | 'safe';
    investedCents?: Cents;
  }[];
  valuationCents?: Cents;
}

export interface Employee {
  id: Id;
  actorId: Id;
  title: string;
  department: string;
  /** What they are good at, 0..1 per skill, e.g. { 'ml-research': 0.8 }. */
  skills: Record<string, number>;
  salaryCents: Cents;
  equityBps: number;
  hiredAt: Ms;
  startsAt: Ms;
  endedAt?: Ms;
  status: 'offered' | 'active' | 'on_leave' | 'resigned' | 'fired';
  /** 0..1 */
  morale: number;
  currentTask?: string;
}
