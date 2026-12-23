import type { AbilityArgs } from '@/contracts/actors';
import type { Cents, Id, MediaItem, Ms, Provenance } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { Posting } from './demand';
import type { Safe } from './captable';
import type { Mood } from './morale';
import type { PayLine } from './pay';

/* ------------------------------------------------------- people --------------------------------------------------- */

export interface Position {
  title: string;
  company: string;
  /** '2021', 'Mar 2021' */
  from: string;
  /** Absent: still there. */
  to?: string;
  place?: string;
  text?: string;
}
export interface School {
  school: string;
  degree: string;
  from: string;
  to: string;
}
export interface Resume {
  about: string;
  experience: Position[];
  education: School[];
  skills: string[];
}

/** What makes a member of LinkedIn an investor. */
export interface Investor {
  firm: string;
  kind: 'angel' | 'seed fund' | 'venture capital' | 'accelerator';
  role: string;
  minCents: Cents;
  maxCents: Cents;
  /** What they put money into, and what they never touch. */
  thesis: string;
  /** Where things stand with the player. */
  status: 'unknown' | 'talking' | 'offered' | 'invested' | 'passed';
  statusAt?: Ms;
  /** When they last sat down and decided. */
  decidedAt?: Ms;
  investedCents?: Cents;
  /** Last time they heard how the company is doing. */
  updatedAt?: Ms;
  domain: string;
}

/** The LinkedIn side of an actor. Name, picture and place are the actor's. */
export interface Member {
  id: Id;
  headline: string;
  company?: string;
  connections: number;
  openToWork?: boolean;
  /** What they are good at, 0..1 per skill. Nobody shows it to the player. */
  skills?: Record<string, number>;
  asksCents?: Cents;
  resume?: Resume;
  investor?: Investor;
  /** Lives off placement fees: part of the first yearly salary. */
  recruiter?: { agency: string; feePart: number };
  addedAt: Ms;
}

export interface Me {
  accountId: Id;
  firstName: string;
  lastName: string;
  headline: string;
  about: string;
  location: string;
  industry?: string;
  pronouns?: string;
  photoUrl?: string;
  coverUrl?: string;
  experience: Position[];
  education: School[];
  skills: string[];
  slug: string;
  joinedAt: Ms;
  openToWork?: boolean;
  /** People who looked at the profile, newest first. */
  viewers: { actorId: Id; at: Ms }[];
  /** And those of whom one only learns how many they were, newest first. */
  passers?: { at: Ms; count: number }[];
}

/* ------------------------------------------------------ LinkedIn -------------------------------------------------- */

export const REACTIONS = ['like', 'celebrate', 'support', 'love', 'insightful', 'funny'] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface Comment {
  id: Id;
  authorId: Id;
  text: string;
  at: Ms;
  replyToId?: Id;
  mine?: Reaction;
  provenance: Provenance;
}

/** 'me' and 'page' (the player's company) or an actor. */
export type AuthorId = Id;

export interface Post {
  id: Id;
  authorId: AuthorId;
  text: string;
  at: Ms;
  media?: MediaItem[];
  /** Link card. */
  article?: { url: string; title: string; site: string; imageUrl?: string };
  repostOfId?: Id;
  jobId?: Id;
  provenance: Provenance;
  /** Reactions it will have in the end; how many it has now follows from its age. */
  reach: number;
  /** 0..1, how much people care. */
  appeal: number;
  comments: Comment[];
  mine?: Reaction;
  /** Members known to have reacted, for the names under the post. */
  reactedBy: { actorId: Id; kind: Reaction }[];
  saved?: boolean;
  hidden?: boolean;
  deleted?: boolean;
}

export type NoticeKind =
  | 'reaction'
  | 'comment'
  | 'accepted'
  | 'invite'
  | 'applicant'
  | 'viewed'
  | 'follow'
  | 'job'
  | 'post'
  | 'system';
export interface Notice {
  id: Id;
  kind: NoticeKind;
  at: Ms;
  actorId?: AuthorId;
  /** Text after the name. */
  text: string;
  path: string;
  read: boolean;
}

export interface Invite {
  actorId: Id;
  at: Ms;
  direction: 'in' | 'out';
  note?: string;
}

export interface Message {
  id: Id;
  from: 'player' | 'actor';
  text: string;
  at: Ms;
  files?: { name: string; url: string; sizeBytes?: number }[];
  provenance: Provenance;
}
export interface Thread {
  /** The other side's actor id. */
  id: Id;
  messages: Message[];
  readAt: Ms;
  /** When they opened the last message of the player. */
  seenAt?: Ms;
  typingUntil?: Ms;
  subject?: string;
  archived?: boolean;
  starred?: boolean;
  /** Paid message to somebody outside the network. */
  inmail?: boolean;
}

export interface CompanyPage {
  companyId: Id;
  slug: string;
  tagline: string;
  about: string;
  industry: string;
  size: string;
  website: string;
  location: string;
  logoUrl?: string;
  coverUrl?: string;
  createdAt: Ms;
  followers: number;
  followersAt: Ms;
}

export interface Premium {
  plan: 'career' | 'business' | 'recruiter';
  subscriptionId: Id;
  since: Ms;
  inmails: number;
  refilledAt: Ms;
}

/* ------------------------------------------------------- hiring --------------------------------------------------- */

export interface Job extends Posting {
  id: Id;
  companyId: Id;
  location: string;
  type: 'Full-time' | 'Part-time' | 'Contract' | 'Temporary' | 'Internship';
  skills: string[];
  questions: string[];
  source: PaySource | null;
  postedAt: Ms;
  closedAt?: Ms;
  status: 'open' | 'paused' | 'closed';
  /** How the posting reads to people who look for such a job. Unknown until somebody read it. */
  appeal: number;
  views: number;
  /** Applications were drawn up to here. */
  drawnTo: Ms;
  /** Time it has been visible, without the pauses. */
  ageAt: Ms;
  spentCents: Cents;
  billedTo: Ms;
}

export const STAGES = [
  'applied',
  'screen',
  'interview',
  'takehome',
  'references',
  'offer',
  'hired',
  'rejected',
  'withdrawn'
] as const;
export type Stage = (typeof STAGES)[number];

export interface Interview {
  id: Id;
  at: Ms;
  minutes: number;
  /** Google Meet code: abc-defg-hij */
  code: string;
  status: 'proposed' | 'confirmed' | 'countered' | 'live' | 'done' | 'missed' | 'cancelled';
  counterAt?: Ms;
  transcript: { from: 'player' | 'actor'; text: string; at: Ms }[];
  startedAt?: Ms;
  endedAt?: Ms;
  calendarId?: Id;
  /** Face to face, there. Without it they meet on Google Meet. */
  place?: Place;
  visitId?: Id;
  /** What came of it, when it was in person. */
  summary?: string;
}
export interface TakeHome {
  brief: string;
  sentAt: Ms;
  dueAt: Ms;
  status: 'sent' | 'working' | 'delivered' | 'refused';
  text?: string;
  files?: { name: string; url: string }[];
  deliveredAt?: Ms;
}
export interface Reference {
  name: string;
  relation: string;
  askedAt: Ms;
  answeredAt?: Ms;
  text?: string;
}
export interface JobOffer {
  salaryCents: Cents;
  equityBps: number;
  signingCents: Cents;
  /** Day they start, at the opening of the office. */
  startsAt: Ms;
  sentAt: Ms;
  expiresAt: Ms;
  status: 'sent' | 'countered' | 'accepted' | 'declined' | 'withdrawn' | 'expired';
  agreementId: Id;
  counter?: { salaryCents?: Cents; text: string; at: Ms };
  note?: string;
}

export interface Candidate {
  id: Id;
  actorId: Id;
  jobId: Id;
  companyId: Id;
  source: 'applied' | 'sourced' | 'referral' | 'recruiter';
  /** Who brought them, when somebody did. */
  broughtBy?: Id;
  /** Part of the first yearly salary owed to the recruiter. */
  feePart?: number;
  appliedAt: Ms;
  stage: Stage;
  stageAt: Ms;
  rating?: 'good' | 'maybe' | 'no';
  seen: boolean;
  years: number;
  /** 'Data analyst at Brightwell Logistics' */
  current: string;
  /** US state for payroll, '' abroad. */
  state: string;
  asksCents: Cents;
  /** 0..1, hidden. */
  fit: number;
  skill: number;
  /** One line they wrote with the application. */
  pitch: string;
  /** What a careful interviewer or a reference would bring to light. Hidden from the player. */
  truth: string;
  letter?: string;
  answers?: string[];
  notes: { at: Ms; text: string }[];
  interviews: Interview[];
  takeHome?: TakeHome;
  references: Reference[];
  offer?: JobOffer;
  log: { at: Ms; text: string }[];
}

/* -------------------------------------------------------- staff --------------------------------------------------- */

export interface TimeOff {
  id: Id;
  kind: 'vacation' | 'sick' | 'other';
  from: string;
  to: string;
  note?: string;
  status: 'requested' | 'approved' | 'denied' | 'taken';
  askedAt: Ms;
}
/** Everything the company knows about one of its people beyond src/contracts/company.ts. */
export interface StaffFile {
  employeeId: Id;
  marketCents: Cents;
  state: string;
  /** Works from abroad: paid without withholding, as a contractor. */
  contractor: boolean;
  mood: Mood;
  timeOff: TimeOff[];
  /** Hours of paid leave used this year. */
  reviews: { at: Ms; text: string; answer?: string }[];
  raises: { at: Ms; fromCents: Cents; toCents: Cents }[];
  request?: { cents: Cents; text: string; at: Ms };
  notice?: { at: Ms; until: Ms; reason: string };
  managerId?: Id;
  personalEmail: string;
  candidateId?: Id;
  /** Part of the salary they put into the 401(k). */
  saves: number;
  signingCents?: Cents;
  /** Gets little done until then, for reasons of their own. */
  slowUntil?: Ms;
}

/* ------------------------------------------------------- payroll -------------------------------------------------- */

export interface PayrollRow {
  employeeId: Id;
  name: string;
  title: string;
  state: string;
  contractor: boolean;
  /** 80 for a full period. */
  hours: number;
  /** Hours of the period spent on paid leave. */
  leaveHours: number;
  salaryCents: Cents;
  bonusCents: Cents;
  grossCents: Cents;
  taxes: PayLine[];
  deductions: PayLine[];
  netCents: Cents;
  employerTaxes: PayLine[];
  benefits: PayLine[];
}
export interface PayrollRun {
  id: Id;
  companyId: Id;
  kind: 'regular' | 'dismissal' | 'offcycle';
  from: string;
  to: string;
  payday: string;
  deadline: Ms;
  status: 'open' | 'processing' | 'paid' | 'failed' | 'missed';
  rows: PayrollRow[];
  /** What leaves the bank: net pay, all taxes, benefits. */
  debitCents: Cents;
  submittedAt?: Ms;
  paidAt?: Ms;
  /** People still waiting for this pay. */
  owedSince?: Ms;
  /** When the money reaches the accounts, once it was submitted. */
  arrivesAt?: Ms;
  number: string;
}
export interface Contractor {
  id: Id;
  name: string;
  email: string;
  actorId?: Id;
  payments: { at: Ms; cents: Cents; memo: string }[];
}
export interface HealthPlan {
  id: string;
  name: string;
  /** Per person and month. */
  cents: Cents;
  deductible: string;
}
export interface PayrollSetup {
  companyId: Id;
  accountId: Id;
  plan: 'simple' | 'plus';
  since: Ms;
  autopilot: boolean;
  /** 'YYYY-MM-DD' of the first payday; the others follow every two weeks. */
  firstPayday: string;
  health: { planId: string; companyPart: number } | null;
  retirement: { match: number } | null;
  /** Gusto stopped the account after a debit bounced: reason. */
  suspended?: { at: Ms; reason: string; owedCents: Cents };
  feePaidTo: Ms;
}

/* ------------------------------------------------------ investors ------------------------------------------------- */

/** The whole company is to be sold: who has to agree, and what they said. */
export interface Sale {
  agreementId: Id;
  companyId: Id;
  buyer: string;
  cents: Cents;
  at: Ms;
  votes: { investorId: Id; name: string; answer: 'open' | 'yes' | 'no'; why?: string; at?: Ms }[];
}

export interface Deal {
  id: Id;
  companyId: Id;
  investorId: Id;
  investorName: string;
  kind: 'safe' | 'priced';
  investCents: Cents;
  capCents?: Cents;
  discount?: number;
  preMoneyCents?: Cents;
  optionPool?: number;
  boardSeat?: boolean;
  conditions?: string;
  agreementId: Id;
  status: 'offered' | 'signed' | 'closed' | 'dead';
  offeredAt: Ms;
  signedAt?: Ms;
  closesAt?: Ms;
  /** They hold the wire until something they asked for is there; how often they looked at it. */
  held?: { at: Ms; because: string; times: number };
  /** They decided to send the money. */
  released?: boolean;
  /** What has been done on the way to the wire. */
  paperwork: { at: Ms; text: string }[];
}
export type { Safe };

export interface PendingWords {
  args?: AbilityArgs;
  text: string;
}
