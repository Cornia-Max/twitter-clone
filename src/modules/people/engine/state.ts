import { createSlice } from '@/kernel/slice';
import { currentAccount } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { companies, currentCompany } from '@/world/company';
import type { Actor } from '@/contracts/actors';
import type { Company, Employee } from '@/contracts/company';
import type { Id, Ms } from '@/contracts/common';
import type { WorkItem } from '@/contracts/workforce';
import type { Safe } from './captable';
import type {
  Candidate,
  CompanyPage,
  Contractor,
  Deal,
  Sale,
  Invite,
  Job,
  Me,
  Member,
  Notice,
  PayrollRun,
  PayrollSetup,
  Post,
  Premium,
  StaffFile,
  Thread
} from './types';

const newest = <T extends { at: Ms }>(items: T[], count: number): T[] =>
  items.length <= count ? items : [...items].sort((a, b) => b.at - a.at).slice(0, count);

/** The player's LinkedIn. */
export const linkedin = createSlice(
  'people_linkedin',
  () => ({
    me: null as Me | null,
    connections: {} as Record<Id, Ms>,
    invites: [] as Invite[],
    following: {} as Record<Id, Ms>,
    notices: [] as Notice[],
    noticesSeenAt: 0 as Ms,
    page: null as CompanyPage | null,
    premium: null as Premium | null,
    trialUsed: false,
    savedJobs: [] as string[],
    appliedJobs: {} as Record<string, { at: Ms; title: string; company: string; url: string }>,
    searches: [] as string[],
    /** When somebody last wrote something for the feed. */
    feedAt: 0 as Ms,
    settings: { theme: 'device' as 'device' | 'light' | 'dark', inviteMail: true, openProfile: true }
  }),
  { compact: (s) => ({ ...s, notices: newest(s.notices, 150), searches: s.searches.slice(0, 12) }) }
);

export const posts = createSlice('people_posts', () => ({ items: [] as Post[] }), {
  compact: (s) => ({
    items: [
      ...s.items.filter(({ provenance }) => provenance === 'player').slice(0, 200),
      ...newest(
        s.items.filter(({ provenance }) => provenance !== 'player'),
        160
      )
    ].sort((a, b) => b.at - a.at)
  })
});

export const threads = createSlice('people_threads', () => ({ byId: {} as Record<Id, Thread> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.entries(s.byId).map(([id, t]) => [id, { ...t, messages: t.messages.slice(-120) }])
    )
  })
});

/** Everybody with a LinkedIn profile that somebody has looked at. */
export const members = createSlice(
  'people_members',
  () => ({
    byId: {} as Record<Id, Member>,
    /** Search words -> who was found. */
    found: {} as Record<string, { at: Ms; ids: Id[] }>,
    suggested: [] as Id[],
    suggestedAt: 0 as Ms,
    dismissed: [] as Id[]
  }),
  {
    compact: (s) => {
      const found = Object.entries(s.found).sort(([, a], [, b]) => b.at - a.at);
      return { ...s, found: Object.fromEntries(found.slice(0, 60)) };
    }
  }
);

export const hiring = createSlice('people_hiring', () => ({
  jobs: {} as Record<Id, Job>,
  candidates: {} as Record<Id, Candidate>,
  /** Lifts or lowers what is said about working here, 0..1. */
  reviews: [] as {
    id: Id;
    at: Ms;
    actorId: Id;
    stars: number;
    title: string;
    text: string;
    job: string;
    former: boolean;
  }[]
}));

export const staff = createSlice('people_staff', () => ({ files: {} as Record<Id, StaffFile> }));

export const work = createSlice('people_work', () => ({ items: [] as WorkItem[] }), {
  compact: (s) => {
    const open = s.items.filter(({ status }) => status === 'doing' || status === 'blocked');
    const closed = s.items.filter(({ status }) => status === 'done' || status === 'dropped').slice(-150);
    return { items: [...closed, ...open] };
  }
});

export const payroll = createSlice(
  'people_payroll',
  () => ({
    setup: null as PayrollSetup | null,
    runs: [] as PayrollRun[],
    contractors: [] as Contractor[],
    /** Done items of the setup list, for the home page. */
    hidden: [] as string[]
  }),
  { compact: (s) => ({ ...s, runs: s.runs.slice(-80) }) }
);

export const funding = createSlice('people_funding', () => ({
  deals: [] as Deal[],
  safes: [] as Safe[],
  /** Price per share of the last priced round by investor, for anti-dilution. */
  paid: {} as Record<string, number>,
  askedUpdate: {} as Record<Id, Ms>,
  sales: [] as Sale[]
}));

/* ------------------------------------------------------ readers --------------------------------------------------- */

export const ME = 'me';
export const PAGE = 'page';

/** Signed in on LinkedIn with a finished profile. */
export function useMe(): Me | null {
  return linkedin.use((s) => ({ me: s.me })).me;
}
export const signedIn = (): boolean => !!currentAccount('linkedin') && !!linkedin.get().me;

export const memberOf = (id: Id): Member | undefined => members.get().byId[id];
export const useMember = (id: Id | undefined): Member | undefined =>
  members.use((s) => ({ member: id ? s.byId[id] : undefined })).member;

export const investors = (): { actor: Actor; member: Member }[] =>
  Object.values(members.get().byId).flatMap((member) => {
    const actor = member.investor && getActor(member.id);
    return actor ? [{ actor, member }] : [];
  });

export const jobOf = (id: Id): Job | undefined => hiring.get().jobs[id];
export const candidateOf = (id: Id): Candidate | undefined => hiring.get().candidates[id];
export const candidatesFor = (jobId: Id): Candidate[] =>
  Object.values(hiring.get().candidates).filter((c) => c.jobId === jobId);
/** The application of somebody that is still running, newest first. */
export const applicationOf = (actorId: Id): Candidate | undefined =>
  Object.values(hiring.get().candidates)
    .filter((c) => c.actorId === actorId)
    .sort((a, b) => b.appliedAt - a.appliedAt)
    .find(({ stage }) => stage !== 'rejected' && stage !== 'withdrawn' && stage !== 'hired');

export const editCandidate = (id: Id, recipe: (c: Candidate) => void): Candidate | undefined => {
  hiring.set((s) => {
    const candidate = s.candidates[id];
    if (candidate) recipe(candidate);
  });
  return candidateOf(id);
};
export const editJob = (id: Id, recipe: (j: Job) => void): void =>
  hiring.set((s) => {
    const job = s.jobs[id];
    if (job) recipe(job);
  });

export const fileOf = (employeeId: Id): StaffFile | undefined => staff.get().files[employeeId];
export const editFile = (employeeId: Id, recipe: (f: StaffFile) => void): void =>
  staff.set((s) => {
    const file = s.files[employeeId];
    if (file) recipe(file);
  });
export const employeeById = (id: Id): Employee | undefined => companies.get().employees[id];
export const isEmployed = (e: Employee | undefined): e is Employee =>
  !!e && (e.status === 'active' || e.status === 'on_leave');
/** Somebody on the player's own staff. */
export const employeeOf = (actorId: Id): Employee | undefined =>
  Object.values(companies.get().employees).find((e) => e.actorId === actorId && isEmployed(e));
export const nameOf = (actorId: Id): string => getActor(actorId)?.name ?? 'Somebody';
export const editEmployee = (id: Id, recipe: (e: Employee) => void): void =>
  companies.set((s) => {
    const employee = s.employees[id];
    if (employee) recipe(employee);
  });

/** The player's company while it can employ people. */
export function activeCompany(): Company | null {
  const company = currentCompany();
  return company && (company.status === 'active' || company.status === 'chapter11') ? company : null;
}
