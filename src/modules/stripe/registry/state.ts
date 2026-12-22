import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { FilingKind, Speed } from './fees';

export interface FounderDraft {
  id: Id;
  name: string;
  email: string;
  /** Percent of the shares set aside for founders. */
  percent: number;
  isPlayer: boolean;
  title: string;
  director: boolean;
}

export interface AtlasDraft {
  step: string;
  structure: 'corporation' | 'llc';
  legalName: string;
  description: string;
  industry: string;
  website: string;
  line1: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
  phone: string;
  founders: FounderDraft[];
  poolPercent: number;
  /** Officer titles to founder ids. */
  officers: { president: Id; secretary: Id; treasurer: Id };
  birthday: string;
  ssnLast4: string;
  signature: string;
  files83b: boolean;
}

export interface Filing {
  id: Id;
  kind: FilingKind;
  via: 'atlas' | 'state' | 'company';
  companyId: Id;
  /** Name asked for: the new one for an amendment. */
  name: string;
  type: Company['type'];
  speed: Speed | 'online';
  submittedAt: Ms;
  decidesAt: Ms;
  status: 'pending' | 'approved' | 'rejected';
  reason?: string;
  decidedAt?: Ms;
  costCents: Cents;
  /** Submission number printed on the receipt. */
  number: string;
}

export interface CompanyPapers {
  companyId: Id;
  /** 'company' is the app of that name, whose filings are decided at once. */
  via: 'atlas' | 'state' | 'company';
  registeredAgent: string;
  issuedAt?: Ms;
  /** C corporations: the 30 days in which an 83(b) election can be made. */
  election?: { dueAt: Ms; filedAt?: Ms; missed?: boolean };
  einRequestedAt?: Ms;
  parCents: number;
  officers?: string[];
  signedAt?: Ms;
  /** The name typed under the certificate. */
  signature?: string;
}

export interface FranchiseTax {
  id: Id;
  companyId: Id;
  year: number;
  type: Company['type'];
  /** Part of the year the corporation existed; the franchise tax is due for that part only. */
  share?: number;
  /** As the state calculated it. */
  assessedCents: Cents;
  /** After the player recalculated it. */
  taxCents: Cents;
  reportCents: Cents;
  dueAt: Ms;
  noticeAt: Ms;
  status: 'open' | 'paid' | 'void';
  paidAt?: Ms;
  paidCents?: Cents;
}

export const emptyDraft = (): AtlasDraft => ({
  step: 'company',
  structure: 'corporation',
  legalName: '',
  description: '',
  industry: '',
  website: '',
  line1: '',
  city: '',
  state: '',
  zip: '',
  phone: '',
  founders: [],
  poolPercent: 0,
  officers: { president: '', secretary: '', treasurer: '' },
  birthday: '',
  ssnLast4: '',
  signature: '',
  files83b: true
});

export const registry = createSlice('stripe_registry', () => ({
  draft: null as AtlasDraft | null,
  filings: {} as Record<Id, Filing>,
  papers: {} as Record<Id, CompanyPapers>,
  taxes: {} as Record<Id, FranchiseTax>,
  /** Names held for 120 days, by name key. */
  reserved: {} as Record<string, { name: string; until: Ms }>,
  /** Certificates of good standing, by authentication number. */
  certificates: {} as Record<string, { companyId: Id; at: Ms }>,
  /** Entities found in the real register, so that they can still be looked up offline. */
  seen: {} as Record<string, RegisteredEntity>
}));

/** One line of the public register. */
export interface RegisteredEntity {
  fileNumber: string;
  name: string;
  kind: string;
  residency: string;
  state: string;
  formedAt?: Ms;
  agent?: { name: string; address: string; city: string; state: string; zip: string };
  active: boolean;
  /** Set for companies of this world. */
  companyId?: Id;
}

export const filingsOf = (companyId: Id): Filing[] =>
  Object.values(registry.get().filings)
    .filter((f) => f.companyId === companyId)
    .sort((a, b) => b.submittedAt - a.submittedAt);
