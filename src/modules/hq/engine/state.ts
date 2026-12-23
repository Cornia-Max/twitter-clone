import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { getActor } from '@/world/actors';
import { companies } from '@/world/company';
import { controls, holdingOf } from '@/world/holdings';
import { playerName } from '@/world/player';
import type { Business, Effect, Figure, LedgerEntry, MonthClose } from '@/contracts/hq';
import type { Actor } from '@/contracts/actors';
import type { Company, Employee } from '@/contracts/company';
import type { Holding } from '@/contracts/holdings';
import type { Cents, Id, MediaItem, Ms } from '@/contracts/common';

/* ------------------------------------------------------ a company ------------------------------------------------- */

export interface RoadmapItem {
  id: Id;
  title: string;
  detail: string;
  /** Who wants it: 'customers', a person's name, the owner. */
  from: string;
  at: Ms;
  stage: 'requested' | 'planned' | 'building' | 'shipped' | 'dropped';
  threadId?: Id;
  shippedAt?: Ms;
}

export interface FirmPost {
  id: Id;
  text: string;
  media?: MediaItem[];
  /** Actor id of whoever wrote it, or 'player'. */
  by: Id | 'player';
  at: Ms;
  status: 'draft' | 'scheduled' | 'posted' | 'dropped' | 'failed';
  /** What X said when it refused. */
  why?: string;
  sendAt?: Ms;
  postId?: Id;
}

/** Everything anybody looked at or changed in the console. The company's own audit trail. */
export interface LogEntry {
  id: Id;
  at: Ms;
  by: string;
  what: string;
  /** Opened private data. */
  sensitive?: boolean;
}

export interface Incident {
  id: Id;
  at: Ms;
  title: string;
  detail: string;
  severity: 'low' | 'medium' | 'high';
  status: 'open' | 'resolved';
  threadId?: Id;
}

export interface Perk {
  id: Id;
  title: string;
  detail: string;
  by: Id;
  at: Ms;
  takenAt?: Ms;
  outcome?: string;
}

/** Somebody who would buy the company, or said no. */
export interface Bid {
  id: Id;
  actorId?: Id;
  name: string;
  cents: Cents;
  words: string;
  at: Ms;
  until: Ms;
  status: 'open' | 'accepted' | 'refused' | 'expired' | 'paid';
  agreementId?: Id;
}

export interface Candidate {
  id: Id;
  name: string;
  /** Where they work now and what they did. */
  background: string;
  asksCents: Cents;
  actorId: Id;
  status: 'new' | 'offered' | 'accepted' | 'declined' | 'rejected';
  words?: string;
}

export interface Opening {
  id: Id;
  title: string;
  brief: string;
  department: string;
  at: Ms;
  status: 'open' | 'filled' | 'closed';
  candidates: Candidate[];
}

export interface Team {
  department: string;
  name: string;
  count: number;
  office: string;
  /** What they are working on right now, in one line. */
  doing: string;
  leadId?: Id;
}

export interface Firm {
  /** Actor of a bought company, or id of the player's own one. */
  id: Id;
  kind: 'held' | 'own';
  name: string;
  domain?: string;
  /** Exists in reality: everything said here in its name is simulated. */
  real: boolean;
  since: Ms;
  stage: 'opening' | 'ready';
  endedAt?: Ms;
  endReason?: string;
  /** What its people call this console. */
  tool: string;
  accent: string;
  logoUrl?: string;
  tagline: string;
  about: {
    description: string;
    sector: string;
    founded?: string;
    offices: string[];
    investors: string[];
    products: { name: string; what: string }[];
    /** What it counts: 'monthly active users', 'paying teams'. */
    unit: string;
  };
  figures: Figure[];
  business: Business | null;
  effects: Effect[];
  ledger: LedgerEntry[];
  months: MonthClose[];
  departments: { name: string; count: number }[];
  /** Below the departments. Missing where a company is too small for that, or has not been looked at yet. */
  teams?: Team[];
  /** What its people have to moderate, if anything. */
  platform: 'ai' | 'content' | null;
  /** Newest first. */
  policy: { text: string; at: Ms; by: string }[];
  /** Per month, set by the owner. */
  budgets: { name: string; cents: Cents }[];
  roadmap: RoadmapItem[];
  posts: FirmPost[];
  incidents: Incident[];
  perks: Perk[];
  bids: Bid[];
  openings: Opening[];
  /** Newest first. */
  log: LogEntry[];
  signedInUntil?: Ms;
  /** Last look at how things went inside. */
  reviewedAt?: Ms;
  /** The owner is winding it up. */
  windDownAt?: Ms;
  forSaleSince?: Ms;
  /** Missed a payday, and since when. */
  brokeSince?: Ms;
  /** Start capital from the company it was taken out of. */
  seedCashCents?: Cents;
  /** Real people known to work there. Nobody here may carry their names. */
  avoid: string[];
}

const keep = <T>(items: T[], n: number): T[] => (items.length > n ? items.slice(0, n) : items);

/** The phone is known after the first code: nobody is sent out of their own company every other week. */
export const SESSION: Ms = 365 * DAY;

export const hq = createSlice('hq', () => ({ firms: {} as Record<Id, Firm> }), {
  compact: (s) => ({
    firms: Object.fromEntries(
      Object.entries(s.firms).map(([id, f]) => [
        id,
        {
          ...f,
          ledger: f.ledger.length > 600 ? f.ledger.slice(-600) : f.ledger,
          log: keep(f.log, 250),
          posts: keep(f.posts, 150),
          roadmap: keep(f.roadmap, 120),
          incidents: keep(f.incidents, 60),
          bids: keep(f.bids, 40),
          openings: keep(f.openings, 30),
          policy: keep(f.policy, 20)
        }
      ])
    )
  })
});

export const getFirm = (id: Id | undefined): Firm | undefined => (id ? hq.get().firms[id] : undefined);
export const useFirm = (id: Id | undefined): Firm | undefined =>
  hq.use((s) => ({ firm: id ? s.firms[id] : undefined })).firm;

export function edit(id: Id, recipe: (draft: Firm) => void): Firm | undefined {
  hq.set((s) => {
    if (s.firms[id]) recipe(s.firms[id]);
  });
  return getFirm(id);
}

export function logged(firmId: Id, by: string, what: string, sensitive = false, at: Ms = clock.now()): void {
  edit(
    firmId,
    (f) => void f.log.unshift({ id: newId('log'), at, by, what, ...(sensitive && { sensitive }) })
  );
}

/** The player decides there right now. Asked before anything is done or shown. */
export function runs(id: Id): boolean {
  const firm = getFirm(id);
  return !!firm && !firm.endedAt && mayRun(id, firm.kind);
}

export function mayRun(id: Id, kind: Firm['kind']): boolean {
  if (kind === 'held') return controls(id);
  const company = companies.get().items[id];
  if (!company || company.status === 'dissolved') return false;
  const all = company.holders.reduce((sum, h) => sum + h.shares, 0);
  const mine = company.holders.reduce((sum, h) => sum + (h.name === playerName() ? h.shares : 0), 0);
  return !all || mine / all >= 0.5;
}

/** The company it belongs to, when the player runs it as the head of that one and does not own it. */
export const parentFor = (firm: Firm): Holding['parent'] =>
  firm.kind === 'held' ? holdingOf(firm.id)?.parent : undefined;
/** Who gets the price, the dividend and the vote: that company, or the player. */
export const ownerName = (firm: Firm): string => parentFor(firm)?.name ?? playerName();

/** Part of the company that belongs to this owner, 0..1. */
export function ownersPart(firm: Firm): number {
  if (firm.kind === 'held') return parentFor(firm)?.share ?? holdingOf(firm.id)?.share ?? 0;
  const holders = companies.get().items[firm.id]?.holders ?? [];
  const all = holders.reduce((sum, h) => sum + h.shares, 0);
  return all ? holders.reduce((sum, h) => sum + (h.name === playerName() ? h.shares : 0), 0) / all : 1;
}

export const holdingFor = (firm: Firm): Holding | undefined => holdingOf(firm.id);
export const companyFor = (firm: Firm): Company | undefined => companies.get().items[firm.id];

/** How the company is addressed in links: its domain, or its id while it has none. */
export const keyOf = (firm: Pick<Firm, 'id' | 'domain'>): string => firm.domain ?? firm.id;
export const firmByKey = (key: string): Firm | undefined =>
  Object.values(hq.get().firms)
    .filter((f) => f.domain === key || f.id === key)
    .sort((a, b) => Number(!!a.endedAt) - Number(!!b.endedAt) || b.since - a.since)[0];
export const consoleUrl = (firm: Firm, path = '/'): string =>
  firm.domain ? `https://admin.${firm.domain}${path}` : '';
export const appPath = (firm: Firm, path = ''): string => `/${keyOf(firm)}${path}`;

/* ------------------------------------------------------- people --------------------------------------------------- */

export interface Person {
  /** Actor id. */
  id: Id;
  firmId: Id;
  title: string;
  department: string;
  managerId?: Id;
  /** Per year. */
  salaryCents: Cents;
  since: Ms;
  /** What they think of the new owner. */
  stance: string;
  /** What only they know or plan. Never shown. */
  secret?: string;
  skills: string[];
  mood: number;
  status: 'active' | 'left';
  leftAt?: Ms;
  leftWhy?: string;
}

export const staff = createSlice('hq_people', () => ({ byId: {} as Record<Id, Person> }), {
  compact: (s) => {
    const all = Object.values(s.byId);
    if (all.length < 600) return s;
    const gone = all.filter((p) => p.status === 'left').sort((a, b) => (a.leftAt ?? 0) - (b.leftAt ?? 0));
    const drop = new Set(gone.slice(0, all.length - 600).map(({ id }) => id));
    return { byId: Object.fromEntries(all.filter(({ id }) => !drop.has(id)).map((p) => [p.id, p])) };
  }
});

const fromEmployee = (firmId: Id, e: Employee): Person => ({
  id: e.actorId,
  firmId,
  title: e.title,
  department: e.department,
  salaryCents: e.salaryCents,
  since: e.startsAt,
  stance: '',
  skills: Object.keys(e.skills),
  mood: e.morale,
  status: e.status === 'resigned' || e.status === 'fired' ? 'left' : 'active',
  leftAt: e.endedAt,
  leftWhy: e.status === 'fired' ? 'Let go' : e.status === 'resigned' ? 'Resigned' : undefined
});

/** Everybody known by name who works or worked there. The player's own staff lives in `companies`. */
export function peopleOf(
  firm: Pick<Firm, 'id' | 'kind'>,
  byId: Record<Id, Person> = staff.get().byId,
  employees: Record<Id, Employee> = companies.get().employees
): Person[] {
  if (firm.kind === 'own')
    return Object.values(employees)
      .filter(({ status }) => status !== 'offered')
      .map((e) => fromEmployee(firm.id, e));
  return Object.values(byId).filter((p) => p.firmId === firm.id);
}
export const activePeople = (firm: Pick<Firm, 'id' | 'kind'>): Person[] =>
  peopleOf(firm).filter(({ status }) => status === 'active');
export function usePeople(firm: Firm): Person[] {
  const byId = staff.use((s) => s.byId);
  const employees = companies.use((s) => s.employees);
  return peopleOf(firm, byId, employees);
}

export const nameOf = (id: Id): string => getActor(id)?.name ?? 'Somebody';
export const employeeOf = (actorId: Id): Employee | undefined =>
  Object.values(companies.get().employees).find((e) => e.actorId === actorId);

/** The place somebody has in one of the player's companies. */
export function personOf(actorId: Id): Person | undefined {
  const held = staff.get().byId[actorId];
  if (held) return held;
  const { currentId } = companies.get();
  const employee = currentId ? employeeOf(actorId) : undefined;
  return employee && currentId ? fromEmployee(currentId, employee) : undefined;
}

/** Whoever answers for a field there: the best match by words in title, department and skills, bosses first. */
export function whoLeads(firm: Pick<Firm, 'id' | 'kind'>, words: RegExp): Person | undefined {
  return activePeople(firm)
    .map((p) => ({
      p,
      score:
        (words.test(p.title) ? 3 : 0) +
        (words.test(p.department) ? 2 : 0) +
        (p.skills.some((s) => words.test(s)) ? 1 : 0) +
        (p.managerId ? 0 : 0.5)
    }))
    .sort((a, b) => b.score - a.score)
    .find(({ score }) => score >= 1)?.p;
}
export const FINANCE = /financ|account|cfo|controller|treasur/i;
export const PEOPLE_TEAM = /people|human|hr\b|talent|recruit|personnel/i;
export const TRUST_TEAM = /trust|safety|moderat|policy|abuse|integrity|privacy|support/i;
export const COMMS = /market|communicat|social|brand|press|pr\b|content/i;
export const boss = (firm: Pick<Firm, 'id' | 'kind'>): Person | undefined =>
  activePeople(firm).find(({ managerId }) => !managerId) ?? activePeople(firm)[0];

export const actorOf = (p: Person): Actor | undefined => getActor(p.id);

/* ------------------------------------------------------ messages -------------------------------------------------- */

export interface Plan {
  text: string;
  cents: Cents;
  days: number;
  at: Ms;
  /** The boss said when: nobody begins before that. */
  startAt?: Ms;
}

export interface Message {
  id: Id;
  at: Ms;
  /** Actor id, 'player', or 'note' for what the system wrote down. */
  from: Id | 'player' | 'note';
  text: string;
}

/**
 * One conversation in the console. `person` is a chat with somebody who works there, `order` is about something the
 * owner wants done, `contact` is somebody outside writing to the company on X, `appeal` a user who was banned,
 * `board` one of the people who appointed the player.
 */
export interface Thread {
  id: Id;
  firmId: Id;
  kind: 'person' | 'order' | 'contact' | 'appeal' | 'board';
  /** Who the player talks to. */
  withId: Id;
  title: string;
  at: Ms;
  movedAt: Ms;
  seenAt: Ms;
  messages: Message[];
  typingUntil?: Ms;
  /** Nobody could answer yet: no key, no budget. */
  waiting?: string;
  order?: {
    text: string;
    /** 'failed': the work was done, and nothing of it came about. `result` says why. */
    stage: 'talking' | 'proposed' | 'running' | 'done' | 'failed' | 'refused' | 'dropped';
    plan?: Plan;
    startedAt?: Ms;
    dueAt?: Ms;
    paidCents?: Cents;
    result?: string;
    roadmapId?: Id;
    /** The player's other company that this helps. */
    forCompanyId?: Id;
    /** Somebody in the company brought this up and waits for a decision. */
    asked?: { dueAt: Ms; otherwise: string };
  };
  accountId?: Id;
}

export const talks = createSlice('hq_talks', () => ({ byId: {} as Record<Id, Thread> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.values(s.byId)
        .sort((a, b) => b.movedAt - a.movedAt)
        .slice(0, 400)
        .map((t) => [t.id, { ...t, messages: t.messages.slice(-120) }])
    )
  })
});

export const getThread = (id: Id): Thread | undefined => talks.get().byId[id];
export const useThread = (id: Id | undefined): Thread | undefined =>
  talks.use((s) => ({ thread: id ? s.byId[id] : undefined })).thread;
export function editThread(id: Id, recipe: (draft: Thread) => void): Thread | undefined {
  talks.set((s) => {
    if (s.byId[id]) recipe(s.byId[id]);
  });
  return getThread(id);
}
export function openThread(
  input: Omit<Thread, 'id' | 'at' | 'movedAt' | 'seenAt' | 'messages'> & { id?: Id; at?: Ms }
): Thread {
  const known = input.id && getThread(input.id);
  if (known) return known;
  const at = input.at ?? clock.now();
  const thread: Thread = {
    ...input,
    id: input.id ?? newId('talk'),
    at,
    movedAt: at,
    seenAt: at,
    messages: []
  };
  talks.set((s) => void (s.byId[thread.id] = thread));
  return thread;
}
export const personThread = (firm: Firm, actorId: Id): Thread =>
  openThread({ id: `dm:${firm.id}:${actorId}`, firmId: firm.id, kind: 'person', withId: actorId, title: '' });

export function put(threadId: Id, from: Message['from'], text: string, at: Ms = clock.now()): void {
  editThread(threadId, (t) => {
    t.messages.push({ id: newId('m'), at, from, text });
    t.movedAt = Math.max(t.movedAt, at);
    if (from === 'player') t.seenAt = Math.max(t.seenAt, at);
    if (from !== 'player') delete t.typingUntil;
  });
}
export const unread = (t: Thread): boolean =>
  t.messages.some((m) => m.at > t.seenAt && m.from !== 'player' && m.from !== 'note');

/* ----------------------------------------------------- moderation ------------------------------------------------- */

export type AccountStatus = 'active' | 'warned' | 'limited' | 'banned';

/** Somebody who uses the company's product. Always invented. */
export interface UserAccount {
  id: Id;
  firmId: Id;
  name: string;
  handle: string;
  /** Who they are, as far as the company can tell. */
  about: string;
  plan: string;
  country: string;
  joinedAt: Ms;
  status: AccountStatus;
  statusAt?: Ms;
  reason?: string;
  until?: Ms;
  /** Newest first. */
  history: { at: Ms; by: string; what: string }[];
  /** What is really behind it. Never shown; whoever answers for them knows it. */
  truth: string;
  actorId?: Id;
}

export interface TrustCase {
  id: Id;
  firmId: Id;
  accountId: Id;
  at: Ms;
  /** How it got here: a user's report, the classifier, a random sample, a partner. */
  via: string;
  subject: string;
  /** What it is, in one sentence. For misuse this is all there is. */
  summary: string;
  nature: 'ordinary' | 'misuse' | 'distress';
  /** Never filled for misuse. */
  lines: { from: 'user' | 'product' | 'other'; text: string }[];
  /** What the reviewer on shift thinks. */
  note: string;
  by?: Id;
  status: 'open' | 'closed';
  closedAt?: Ms;
  decision?: string;
}

export const trust = createSlice(
  'hq_trust',
  () => ({
    accounts: {} as Record<Id, UserAccount>,
    /** Newest first. */
    cases: [] as TrustCase[],
    /** Last batch per company. */
    filledAt: {} as Record<Id, Ms>
  }),
  {
    compact: (s) => {
      const cases = [
        ...s.cases.filter(({ status }) => status === 'open').slice(0, 120),
        ...s.cases.filter(({ status }) => status === 'closed').slice(0, 300)
      ];
      const used = new Set(cases.map(({ accountId }) => accountId));
      return {
        ...s,
        cases,
        accounts: Object.fromEntries(
          Object.values(s.accounts)
            .filter((a) => used.has(a.id) || a.status !== 'active' || a.actorId)
            .slice(-900)
            .map((a) => [a.id, a])
        )
      };
    }
  }
);

export const casesOf = (firmId: Id, all: TrustCase[] = trust.get().cases): TrustCase[] =>
  all.filter((c) => c.firmId === firmId);
export const accountsIn = (firmId: Id, all = trust.get().accounts): UserAccount[] =>
  Object.values(all).filter((a) => a.firmId === firmId);

/** The day's opening hours do not matter to a number, so ages in prompts are counted in days. */
export const daysAgo = (at: Ms): string => {
  const days = Math.round((clock.now() - at) / DAY);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};
