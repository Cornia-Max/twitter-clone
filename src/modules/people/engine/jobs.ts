import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge } from '@/world/money';
import { playerName } from '@/world/player';
import { countOf, drawFit, expectedBetween, pull, viewsFor } from './demand';
import { publicFacts } from './facts';
import { introduce, namesTaken, nudge, stateIn, tidy } from './folk';
import { notice } from './notices';
import { goingRate, skillOf } from './pay';
import { jobText } from './situation';
import { maybeNoticed } from './recruiters';
import { activeCompany, candidatesFor, editJob, hiring, jobOf } from './state';
import { usd } from './words';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Climate } from './demand';
import type { Candidate, Job } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A look at who applied since the last time. */
    'people.applicants': { jobId: Id };
    'people.jobBill': { jobId: Id };
    /** Somebody was recommended, or a recruiter found somebody. */
    'people.bring': { jobId: Id; by: Id; count: number; hint?: string; feePart?: number };
  }
}

const PER_CALL = 8;
/** Nobody reads more than this for one position. */
const MOST = 90;

export const DEPARTMENTS = [
  'Engineering',
  'Research',
  'Data',
  'Design',
  'Product',
  'Marketing',
  'Sales',
  'Support',
  'Operations',
  'People',
  'Finance',
  'Legal'
];

/** What people say about working for the player, 0..1. Nobody knows anything at first. */
export function reputation(): number {
  const { reviews } = hiring.get();
  // Three neutral opinions as a prior, so that one angry former colleague is not the whole truth.
  const sum = reviews.reduce((total, { stars }) => total + (stars - 1) / 4, 0);
  const mood = tryService('social')?.sentiment() ?? 0;
  return clamp((sum + 3 * 0.5) / (reviews.length + 3) + mood * 0.08, 0.03, 0.97);
}

const climate = (job: Job): Climate => ({
  reputation: reputation(),
  buzz: tryService('social')?.buzz() ?? 0,
  appeal: job.appeal
});

export type NewJob = Pick<
  Job,
  | 'title'
  | 'department'
  | 'workplace'
  | 'location'
  | 'type'
  | 'salaryMinCents'
  | 'salaryMaxCents'
  | 'description'
  | 'skills'
  | 'questions'
  | 'dailyBudgetCents'
  | 'source'
>;

export function postJob(input: NewJob): { ok: true; job: Job } | { ok: false; message: string } {
  const company = activeCompany();
  if (!company)
    return { ok: false, message: 'Only a registered company in good standing can post a job here.' };
  if (!input.title.trim()) return { ok: false, message: 'Add a job title.' };
  const now = clock.now();
  const job: Job = {
    ...input,
    title: tidy(input.title, 90),
    description: input.description.trim(),
    id: String(4_100_000_000 + (hash(newId('job')) % 89_999_999)),
    companyId: company.id,
    postedAt: now,
    status: 'open',
    appeal: 0.5,
    views: 0,
    drawnTo: now,
    ageAt: 0,
    spentCents: 0,
    billedTo: now
  };
  hiring.set((s) => void (s.jobs[job.id] = job));
  record({
    text: `${playerName()} posted a job on LinkedIn: ${job.title} at ${company.name}, ${job.workplace.toLowerCase()}, ${job.salaryMaxCents ? `${usd(job.salaryMinCents)} to ${usd(job.salaryMaxCents)} a year` : 'pay not stated'}.`,
    public: true,
    weight: 0.2,
    mine: true
  });
  nextLook(job.id);
  maybeNoticed(job.id);
  if (job.dailyBudgetCents > 0)
    schedule('people.jobBill', { jobId: job.id }, { in: DAY, key: `jobBill:${job.id}` });
  return { ok: true, job };
}

/** The first applications come within hours, then the inbox is worth a look twice a day. */
function nextLook(jobId: Id): void {
  const all = candidatesFor(jobId);
  // The place is taken, or a pile lies there that nobody has read: the next ones can come together.
  const patient = all.some(({ stage }) => stage === 'hired') || all.filter((c) => !c.seen).length > 14;
  const wait = all.length
    ? rng(`${jobId}:${all.length}`).float(5, 12) * HOUR * (patient ? 3 : 1)
    : rng(jobId).float(1.2, 4) * HOUR;
  schedule('people.applicants', { jobId }, { in: wait, key: `applicants:${jobId}` });
}

export function editPosting(jobId: Id, change: Partial<NewJob>): void {
  editJob(jobId, (j) => void Object.assign(j, change));
  const job = jobOf(jobId);
  if (job?.status === 'open' && job.dailyBudgetCents > 0)
    schedule(
      'people.jobBill',
      { jobId },
      { at: Math.max(clock.now(), job.billedTo) + DAY, key: `jobBill:${jobId}` }
    );
}
export function setJobStatus(jobId: Id, status: Job['status']): void {
  const now = clock.now();
  editJob(jobId, (j) => {
    if (j.status === 'open') {
      j.ageAt += now - j.drawnTo;
      j.drawnTo = now;
    } else if (status === 'open') {
      j.drawnTo = now;
      j.billedTo = now;
    }
    j.status = status;
    j.closedAt = status === 'closed' ? now : undefined;
  });
  const job = jobOf(jobId);
  if (status !== 'open' || !job) return;
  nextLook(jobId);
  if (job.dailyBudgetCents > 0) schedule('people.jobBill', { jobId }, { in: DAY, key: `jobBill:${jobId}` });
}
export const deleteJob = (jobId: Id): void =>
  hiring.set((s) => {
    delete s.jobs[jobId];
  });

/* ---------------------------------------------------- who applies ------------------------------------------------- */

const APPLICANTS = `You invent the people who apply for a job. Each reference comes with initials, how well they fit (0 to 1) and how good they are at the main skill (0 to 1): keep to that. A low fit is what real inboxes are full of: another trade, too junior, too far away, mass applications, inflated titles. A high fit is somebody one would call the same day.
They are invented, and so are their employers unless it is a well-known large company. No two alike: different ages, origins, paths, ways of writing. Where they live matches the job: near it when it is on site; when it is remote, somewhere in the country or region the posting names, and only now and then farther away.
place: "City, ST" in the United States, otherwise "City, Country".
current: job title and employer now, or since when they are looking.
asksUsd: what they hope to earn a year, realistic for them, not for the posting.
pitch: the two lines they typed into the message field, in their own voice, typos and all; empty for those who never bother.
truth: what a careful interview or a call to a former boss would bring to light, one concrete fact, good or bad: a project somebody else did, a gap, why they really leave, a strength they undersell, another offer they wait for.
voice: how they write, under 10 words.
appeal: how the posting itself reads to good people of this trade, 0 (vague, red flags, insulting pay) to 1 (they would send it to a friend).`;

const Person = (refs: [string, ...string[]]) =>
  z.object({
    ref: z.enum(refs),
    name: z.string(),
    picture: z.enum(['man', 'woman']),
    age: z.number(),
    place: z.string(),
    headline: z.string().describe('their LinkedIn headline, under 100 characters'),
    current: z.string(),
    years: z.number().describe('years in this trade, 0 to 35'),
    asksUsd: z.number(),
    pitch: z.string(),
    truth: z.string(),
    voice: z.string()
  });

interface Draft {
  seed: string;
  at: Ms;
  fit: number;
  skill: number;
}

async function invent(
  job: Job,
  drafts: Draft[],
  extra: { source: Candidate['source']; by?: Id; feePart?: number; hint?: string }
): Promise<Candidate[]> {
  const refs = drafts.map((_, i) => `a${i + 1}`) as [string, ...string[]];
  const { people, appeal } = await brain.json({
    task: 'people.applicants',
    lane: 'react',
    system: APPLICANTS,
    prompt: [
      worldBrief({ news: 2 }),
      `<posting>\n${jobText(job)}\n</posting>`,
      `<company_as_seen_from_outside>\n${publicFacts()}\n</company_as_seen_from_outside>`,
      extra.hint && `<brought_by_somebody>\n${oneLine(extra.hint)}\n</brought_by_somebody>`,
      `Usual pay for this job${job.location ? ` in ${oneLine(job.location)}` : ''}: ${usd(goingRate(job.title, job.department, job.location))} a year.`,
      `Others who are here already, nobody has their names: ${namesTaken().join(', ') || 'nobody'}.`,
      ...drafts.map(
        ({ seed, fit, skill }, i) =>
          `<${refs[i]}>${nudge(seed)}; fit ${fit.toFixed(2)}; skill ${skill.toFixed(2)}</${refs[i]}>`
      )
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 5000,
    schema: z.object({
      people: z.array(Person(refs)).describe('everybody, once'),
      appeal: z.number().describe('0 to 1')
    })
  });
  editJob(job.id, (j) => void (j.appeal = clamp((j.appeal + clamp(appeal, 0, 1) * 2) / 3, 0, 1)));
  const main = skillOf(job.title, job.department);
  const out: Candidate[] = [];
  for (const [i, draft] of drafts.entries()) {
    const p = people.find(({ ref }) => ref === refs[i]);
    if (!p) continue;
    const asksCents = Math.round(clamp(p.asksUsd, 12_000, 900_000) / 500) * 50_000;
    const met = introduce(
      {
        ...p,
        at: draft.at,
        notes: [`I applied at ${currentCompany()?.name ?? 'a company'} as ${job.title}. ${p.truth}`]
      },
      {
        openToWork: true,
        company: p.current.split(/ at /).at(-1),
        asksCents,
        skills: { [main]: draft.skill }
      }
    );
    if (!met) continue;
    out.push({
      id: newId('cand'),
      actorId: met.actor.id,
      jobId: job.id,
      companyId: job.companyId,
      source: extra.source,
      ...(extra.by && { broughtBy: extra.by }),
      ...(extra.feePart && { feePart: extra.feePart }),
      appliedAt: draft.at,
      stage: 'applied',
      stageAt: draft.at,
      seen: false,
      years: Math.round(clamp(p.years, 0, 45)),
      current: tidy(p.current, 100),
      state: stateIn(p.place),
      asksCents,
      fit: draft.fit,
      skill: draft.skill,
      pitch: p.pitch.trim().slice(0, 500),
      truth: tidy(p.truth, 300),
      notes: [],
      interviews: [],
      references: [],
      log: [{ at: draft.at, text: extra.source === 'applied' ? 'Applied on LinkedIn' : 'Was brought in' }]
    });
  }
  hiring.set((s) => {
    for (const c of out) s.candidates[c.id] = c;
  });
  return out;
}

const draftsFor = (job: Job, count: number, from: Ms, to: Ms, seed: string): Draft[] =>
  Array.from({ length: count }, (_, i) => {
    const id = `${job.id}:${seed}:${i}`;
    const r = rng(id);
    const fit = drawFit(id, job, reputation());
    return {
      seed: id,
      at: Math.round(r.float(from, to)),
      fit,
      skill: clamp(fit * 0.75 + 0.2 + r.gauss(0, 0.1), 0.05, 0.97)
    };
  }).sort((a, b) => a.at - b.at);

/** Whoever applied since the last look, with everything they wrote. */
async function look(job: Job, now: Ms): Promise<void> {
  const age = job.ageAt + (now - job.drawnTo);
  const known = candidatesFor(job.id).length;
  const expected = expectedBetween(pull(job, climate(job)), job.ageAt, age);
  const drawn = countOf(expected, `${job.id}:${job.drawnTo}`);
  const count = Math.min(drawn, PER_CALL, MOST - known);
  const from = job.drawnTo;
  const found =
    count > 0 ? await invent(job, draftsFor(job, count, from, now, String(from)), { source: 'applied' }) : [];
  editJob(job.id, (j) => {
    j.ageAt = age;
    j.drawnTo = now;
    j.views += viewsFor(expected, j.appeal);
  });
  if (!found.length) return;
  notice({
    kind: 'applicant',
    actorId: found[0].actorId,
    text:
      found.length > 1
        ? `and ${found.length - 1} ${found.length === 2 ? 'other' : 'others'} applied to your job ${job.title}`
        : `applied to your job ${job.title}`,
    path: `/hiring/jobs/${job.id}/applicants`,
    title: 'New applicants',
    push: true,
    at: now
  });
}

export const startJobs = (): Unsubscribe[] => [
  onTask('people.applicants', async ({ jobId }, task) => {
    const job = jobOf(jobId);
    if (job?.status !== 'open' || !activeCompany()) return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      await look(job, clock.now());
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 5 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
    if (candidatesFor(jobId).length < MOST) nextLook(jobId);
  }),
  onTask('people.bring', async ({ jobId, by, count, hint, feePart }, task) => {
    const job = jobOf(jobId);
    if (job?.status !== 'open') return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    // Nobody recommends just anybody.
    const drafts = draftsFor(job, count, task.at, task.at, `by:${by}:${task.at}`).map((d) => ({
      ...d,
      fit: clamp(d.fit + 0.22, 0.3, 0.95),
      skill: clamp(d.skill + 0.15, 0.3, 0.95)
    }));
    try {
      const found = await invent(job, drafts, {
        source: feePart ? 'recruiter' : 'referral',
        by,
        feePart,
        hint
      });
      if (found.length)
        notice({
          kind: 'applicant',
          actorId: found[0].actorId,
          text: `was recommended for your job ${job.title}`,
          path: `/hiring/jobs/${jobId}/applicants/${found[0].id}`,
          push: true
        });
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 3 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('people.jobBill', ({ jobId }, task) => {
    const job = jobOf(jobId);
    if (job?.status !== 'open' || !job.dailyBudgetCents || !job.source) return;
    const days = Math.max(1, Math.floor((task.at - job.billedTo) / DAY));
    const paid = charge({
      source: job.source,
      amountCents: job.dailyBudgetCents * days,
      merchant: 'LinkedIn Jobs',
      memo: `${job.title}, ${days === 1 ? 'one day' : `${days} days`}`,
      category: 'marketing',
      ref: `job:${jobId}`,
      at: task.at
    });
    if (!paid.ok) {
      editJob(jobId, (j) => void (j.dailyBudgetCents = 0));
      notice({
        kind: 'job',
        text: `Your payment for ${job.title} was declined. The post is no longer promoted.`,
        path: `/hiring/jobs/${jobId}`,
        push: true,
        at: task.at
      });
      return;
    }
    editJob(jobId, (j) => {
      j.spentCents += job.dailyBudgetCents * days;
      j.billedTo = task.at;
    });
    schedule('people.jobBill', { jobId }, { at: task.at + DAY, key: `jobBill:${jobId}` });
  })
];

const AD = `You write the description of a job posting for LinkedIn. Concrete and honest: what the company does in one or two sentences, what the person will do in the first months, what they need, what is offered. No numbers or benefits that are not given. 150 to 260 words, as Markdown: ### headings "About the role", "What you will do", "What we look for"; lists with "- ". Only the description.`;

/** "Write with AI": a first version of the posting, shown while it is written. */
export const draftPosting = (
  input: Pick<NewJob, 'title' | 'department' | 'workplace' | 'location' | 'type'>,
  onText: (text: string) => void
): Promise<string> => {
  let text = '';
  return brain.text({
    task: 'people.posting',
    lane: 'live',
    system: AD,
    prompt: `<company>\n${publicFacts()}\n</company>\n<position>\n${oneLine(input.title)}, ${oneLine(input.department)}, ${input.type}, ${input.workplace}${input.location ? `, ${oneLine(input.location)}` : ''}\n</position>`,
    maxTokens: 900,
    onDelta: (delta) => onText((text += delta))
  });
};
