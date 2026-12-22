import type { Cents, Id, Ms } from './common';
import type { EmailAttachment } from './comms';
import type { Company } from './company';
import type { PaySource } from './money';

export interface NameAnswer {
  /**
   * free: nobody has it. taken: a company of the register has it. real: a well-known organisation is called that.
   * wrong: no register would take it, `text` says why.
   */
  state: 'free' | 'taken' | 'real' | 'wrong';
  text?: string;
  /** Who has it. */
  by?: string;
  /** Well-known name inside this one: it would be accepted, but its owner may object. */
  near?: string;
}

export interface CostLine {
  label: string;
  cents: Cents;
  note?: string;
}

/** A company registered on the spot, the way online registers do it. */
export interface OnlineFiling {
  legalName: string;
  type: 'LLC' | 'C Corporation';
  description: string;
  address: string;
  sharesAuthorized: number;
  holders: { name: string; shares: number }[];
  /** As typed by whoever signs. */
  signature: string;
  logoUrl?: string;
}

export interface FilingView {
  id: Id;
  kind: 'formation' | 'amendment' | 'dissolution' | 'trade_name';
  via: 'atlas' | 'state' | 'company';
  name: string;
  status: 'pending' | 'approved' | 'rejected';
  reason?: string;
  submittedAt: Ms;
  decidesAt: Ms;
  decidedAt?: Ms;
  number: string;
  costCents: Cents;
}

export interface DueView {
  id: Id;
  label: string;
  cents: Cents;
  dueAt: Ms;
}

type Outcome = { ok: true; companyId: Id; filingId: Id } | { ok: false; message: string };

/** The register of companies: the same one that Stripe Atlas and the state's own website file with. */
export interface RegisterService {
  checkName(legalName: string, type: Company['type'], except?: Id): Promise<NameAnswer>;
  /** What a filing costs, line by line. */
  cost(kind: 'formation' | 'amendment' | 'dissolution', of: Company['type'] | Id): CostLine[];
  /** Yearly cost of staying registered. */
  yearly(type: Company['type']): CostLine[];
  fileOnline(input: OnlineFiling, source: PaySource): Promise<Outcome>;
  /** Change of name or end of the company, decided on the spot too. */
  changeOnline(
    kind: 'amendment' | 'dissolution',
    companyId: Id,
    source: PaySource,
    legalName?: string
  ): Promise<Outcome>;
  /** Newest first. */
  filings(companyId: Id): FilingView[];
  papers(companyId: Id): (EmailAttachment & { title: string; at: Ms })[];
  registeredAgent(companyId: Id): string | undefined;
  /** The agent's address in Delaware as it stands on the certificate, on one line. */
  registeredOffice?(companyId: Id): string | undefined;
  /** A certificate of good standing. The state sells it on the spot, and only to a company that owes it nothing. */
  goodStanding?(
    companyId: Id,
    source: PaySource
  ): { ok: true; number: string; paper: EmailAttachment } | { ok: false; message: string };
  /** What is owed to the state. */
  dues(companyId: Id): DueView[];
  payDue(id: Id, source: PaySource): { ok: true } | { ok: false; message: string };
}

declare module '@/kernel/services' {
  interface Services {
    register: RegisterService;
  }
}
