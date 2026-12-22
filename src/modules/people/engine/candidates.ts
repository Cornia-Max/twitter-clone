import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { keepMember, tidy } from './folk';
import { notice } from './notices';
import { skillOf } from './pay';
import { candidateText, jobText } from './situation';
import { candidateOf, editCandidate, hiring, jobOf, memberOf, nameOf } from './state';
import { receive, send } from './threads';
import { afterHours, nextOfficeTime } from './worktime';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Candidate, Resume, Stage } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.takehome': { candidateId: Id };
    'people.references': { candidateId: Id };
  }
}

export const STAGE_NAME: Record<Stage, string> = {
  applied: 'Applied',
  screen: 'Screening',
  interview: 'Interview',
  takehome: 'Take-home',
  references: 'References',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn'
};
export const isOpenCandidate = ({ stage }: Candidate): boolean =>
  stage !== 'rejected' && stage !== 'withdrawn' && stage !== 'hired';

export function moveTo(id: Id, stage: Stage, why?: string, at: Ms = clock.now()): void {
  editCandidate(id, (c) => {
    if (c.stage === stage) return;
    c.stage = stage;
    c.stageAt = at;
    c.log.push({ at, text: why ?? `Moved to ${STAGE_NAME[stage]}` });
  });
}
export const logOn = (id: Id, text: string, at: Ms = clock.now()): void =>
  void editCandidate(id, (c) => void c.log.push({ at, text }));

export const markSeen = (id: Id): void => {
  if (candidateOf(id)?.seen === false) editCandidate(id, (c) => void (c.seen = true));
};
export const rate = (id: Id, rating: Candidate['rating']): void =>
  void editCandidate(id, (c) => void (c.rating = c.rating === rating ? undefined : rating));
export const addNote = (id: Id, text: string): void => {
  const clean = text.trim();
  if (clean) editCandidate(id, (c) => void c.notes.push({ at: clock.now(), text: clean }));
};
export const removeNote = (id: Id, at: Ms): void =>
  void editCandidate(id, (c) => void (c.notes = c.notes.filter((n) => n.at !== at)));

/* ------------------------------------------------- the whole resume ----------------------------------------------- */

const RESUME = `You write the resume of an invented person who applied for a job, and what they answered in the application form, exactly as they would have written it themselves: good people are concrete, weak ones hide behind words, some exaggerate. Everything has to agree with what is known about them; what is said under "truth" may shine through between the lines (a gap, a vague title, a missing year) but is never admitted.
experience: 2 to 5 positions, newest first, with employers that do not exist unless they are large and well known; text is one or two lines of what they did, with numbers only where such a person would have them.
education: one or two entries, or none.
letter: a cover letter of 60 to 140 words when such a person would write one, otherwise empty.
answers: one per question, in order.`;

export const ResumeSchema = z.object({
  about: z.string().describe('the About section, 1 to 4 sentences, or empty'),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      from: z.string().describe("'Mar 2021'"),
      to: z.string().nullable().describe("'Jan 2024', null when still there"),
      place: z.string(),
      text: z.string()
    })
  ),
  education: z.array(z.object({ school: z.string(), degree: z.string(), from: z.string(), to: z.string() })),
  skills: z.array(z.string()).describe('5 to 12 skills, as listed on a profile')
});
export const asResume = (r: z.infer<typeof ResumeSchema>): Resume => ({
  about: r.about.trim().slice(0, 900),
  experience: r.experience.slice(0, 6).map(({ to, ...p }) => ({
    ...p,
    title: tidy(p.title, 90),
    company: tidy(p.company, 70),
    text: p.text.trim().slice(0, 400),
    ...(to && { to })
  })),
  education: r.education.slice(0, 3),
  skills: r.skills
    .map((s) => tidy(s, 40))
    .filter(Boolean)
    .slice(0, 14)
});

const reading = new Map<Id, Promise<void>>();
/** Written once, when somebody opens the application. */
export function openApplication(id: Id): Promise<void> {
  const candidate = candidateOf(id);
  if (!candidate || (memberOf(candidate.actorId)?.resume && candidate.answers)) return Promise.resolve();
  const running = reading.get(id);
  if (running) return running;
  const work = readApplication(candidate).finally(() => reading.delete(id));
  reading.set(id, work);
  return work;
}
async function readApplication(c: Candidate): Promise<void> {
  const job = jobOf(c.jobId);
  const actor = getActor(c.actorId);
  if (!job || !actor) return;
  const known = memberOf(c.actorId)?.resume;
  const result = await brain.json({
    task: 'people.resume',
    lane: 'live',
    system: RESUME,
    prompt: [
      worldBrief({ news: 0 }),
      `<posting>\n${jobText(job)}\n</posting>`,
      `<person>\n${actorCard(actor)}\nNow: ${c.current}. ${c.years} years in the trade.\nHow good they are at it, 0 to 1: ${c.skill.toFixed(2)}\nWrote with the application: ${oneLine(c.pitch) || 'nothing'}\nTruth: ${c.truth}${known ? `\nTheir profile, which stays as it is: ${JSON.stringify(known).slice(0, 1500)}` : ''}\n</person>`,
      `<questions>\n${job.questions.map((q, i) => `${i + 1}. ${oneLine(q)}`).join('\n') || 'none'}\n</questions>`
    ].join('\n'),
    schema: ResumeSchema.extend({ letter: z.string(), answers: z.array(z.string()) }),
    maxTokens: 2500
  });
  if (!known) keepMember(c.actorId, { resume: asResume(result) });
  editCandidate(c.id, (d) => {
    d.letter = result.letter.trim() || undefined;
    d.answers = job.questions.map((_, i) => result.answers[i]?.trim() ?? '');
  });
}

/* ------------------------------------------------------- turning down --------------------------------------------- */

export function reject(id: Id, message: string): void {
  const c = candidateOf(id);
  if (!c || !isOpenCandidate(c)) return;
  const words = message.trim();
  const late = c.interviews.some(({ status }) => status === 'done') || !!c.takeHome?.text || !!c.offer;
  moveTo(id, 'rejected', words ? 'Turned down with a message' : 'Turned down without a word');
  const company = currentCompany()?.name ?? 'The company';
  noteAbout(
    c.actorId,
    words
      ? `${company} turned me down as ${jobOf(c.jobId)?.title}: "${oneLine(words).slice(0, 200)}"`
      : `${company} never told me why I was not taken${late ? ', after all the work I had put in' : ''}.`,
    words ? (late ? -5 : -2) : late ? -18 : -6
  );
  if (words) send(c.actorId, words);
}

/* ------------------------------------------------------- take-home ------------------------------------------------ */

export function sendTakeHome(id: Id, brief: string, days: number): void {
  const c = candidateOf(id);
  const text = brief.trim();
  if (!c || !text) return;
  const now = clock.now();
  const dueAt = now + days * DAY;
  editCandidate(id, (d) => {
    d.takeHome = { brief: text, sentAt: now, dueAt, status: 'sent' };
  });
  moveTo(id, 'takehome', 'Take-home task sent');
  send(
    c.actorId,
    `We would like you to work on a small task. You have until ${new Date(dueAt).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.\n\n${text}`,
    {
      cue: 'The player has just sent a take-home task. If it is unpaid and far too much work, or insulting, they say so or refuse; otherwise they confirm briefly and start. They do not solve it in this message.'
    }
  );
  const r = rng(`${id}:${now}`);
  schedule(
    'people.takehome',
    { candidateId: id },
    { at: now + days * DAY * r.float(0.45, 1.02), key: `takehome:${id}` }
  );
}

const TASK = `An applicant hands in the take-home task a company gave them. Do the task as this person would: their skill (0 to 1) decides how good it is. Skilled people solve it properly, briefly, with a remark about what they left out; average ones miss a case or hide a doubt; weak ones produce something that looks finished and has a real mistake they do not notice, or miss the point. Never comment on the quality yourself.
note: the message they send with it, one to three sentences in their voice.
files: 1 to 3 files with complete content, in the format such work has (.md, .py, .sql, .ts, .csv, .html). At most 150 lines in all.
refuses: true when this person would rather withdraw than do it (too much unpaid work, better offer); then files is empty and note says so.`;

async function handIn(c: Candidate, at: Ms): Promise<void> {
  const job = jobOf(c.jobId);
  const actor = getActor(c.actorId);
  if (!job || !actor || !c.takeHome) return;
  const { note, files, refuses } = await brain.json({
    task: 'people.takehome',
    lane: 'react',
    effort: 'medium',
    system: TASK,
    prompt: `${worldBrief({ news: 0 })}\n<applicant>\n${actorCard(actor)}\n${candidateText(c)}\nSkill in ${skillOf(job.title, job.department)}: ${c.skill.toFixed(2)}\n</applicant>\n<task>\n${quoted(c.takeHome.brief)}\n</task>`,
    schema: z.object({
      refuses: z.boolean(),
      note: z.string(),
      files: z.array(z.object({ name: z.string(), content: z.string() }))
    }),
    maxTokens: 6000
  });
  const { saveFiles } = await import('./papers');
  const saved = refuses ? [] : await saveFiles(`Hiring/${tidy(actor.name, 60)}`, files);
  editCandidate(c.id, (d) => {
    if (!d.takeHome) return;
    Object.assign(d.takeHome, {
      status: refuses ? 'refused' : 'delivered',
      text: note.trim(),
      files: saved,
      deliveredAt: at
    });
  });
  if (refuses) moveTo(c.id, 'withdrawn', 'Did not want to do the task', at);
  else logOn(c.id, 'Handed in the take-home task', at);
  receive(c.actorId, note, at, saved);
}

/* ------------------------------------------------------- references ----------------------------------------------- */

export function askReferences(id: Id): void {
  const c = candidateOf(id);
  if (!c || c.references.length) return;
  moveTo(id, 'references', 'Asked for references');
  send(
    c.actorId,
    'Before we go further we would like to talk to two people you worked with. Could you send us their names and tell them we will call?',
    { quiet: true }
  );
  schedule(
    'people.references',
    { candidateId: id },
    { at: afterHours(clock.now(), rng(`${id}:refs`).float(4, 14)), key: `refs:${id}` }
  );
}

const REFERENCES = `Two former colleagues or bosses of an applicant were called by the company that wants to hire them. The applicant picked them, so they mean well, but they do not lie: what is said under "truth" shows in what they praise, what they leave out and how they answer the question whether they would hire this person again. They are invented.
text: what they said on the phone, as the caller wrote it down, 40 to 90 words each, with at least one concrete situation.`;

async function callReferences(c: Candidate, at: Ms): Promise<void> {
  const actor = getActor(c.actorId);
  if (!actor) return;
  const { people } = await brain.json({
    task: 'people.references',
    lane: 'react',
    system: REFERENCES,
    prompt: `<applicant>\n${actorCard(actor)}\n${candidateText(c)}\n</applicant>`,
    schema: z.object({
      people: z
        .array(
          z.object({
            name: z.string(),
            relation: z.string().describe('"Manager at X, 2019 to 2022"'),
            text: z.string()
          })
        )
        .describe('2')
    })
  });
  editCandidate(c.id, (d) => {
    d.references = people.slice(0, 3).map((p) => ({
      name: tidy(p.name, 60),
      relation: tidy(p.relation, 100),
      text: p.text.trim(),
      askedAt: d.stageAt,
      answeredAt: at
    }));
    d.log.push({ at, text: 'References answered' });
  });
  notice({
    kind: 'applicant',
    actorId: c.actorId,
    text: "'s references have answered",
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    push: true,
    at
  });
}

/** Adds somebody the player found on LinkedIn. They are asked first; this is when they say yes. */
export function joinPipeline(actorId: Id, jobId: Id, pitch: string, at: Ms = clock.now()): Candidate | null {
  const job = jobOf(jobId);
  const member = memberOf(actorId);
  const actor = getActor(actorId);
  if (!job || job.status === 'closed' || !actor) return null;
  const main = skillOf(job.title, job.department);
  const skill = member?.skills?.[main] ?? 0.4;
  const c: Candidate = {
    id: newId('cand'),
    actorId,
    jobId,
    companyId: job.companyId,
    source: 'sourced',
    appliedAt: at,
    stage: 'screen',
    stageAt: at,
    seen: true,
    years: member?.resume ? Math.max(1, new Date(at).getFullYear() - firstYear(member.resume)) : 5,
    current: member?.resume?.experience[0]
      ? `${member.resume.experience[0].title} at ${member.resume.experience[0].company}`
      : (actor.headline ?? ''),
    state: /,\s*([A-Z]{2})\b/.exec(actor.location ?? '')?.[1] ?? '',
    asksCents: member?.asksCents ?? Math.round((job.salaryMaxCents || 12_000_000) * 1.05),
    fit: Math.min(0.95, skill + 0.1),
    skill,
    pitch,
    truth: actor.relation.notes[0]?.text ?? 'Has a good job and is in no hurry.',
    answers: [],
    notes: [],
    interviews: [],
    references: [],
    log: [{ at, text: 'Interested after being contacted' }]
  };
  hiring.set((s) => void (s.candidates[c.id] = c));
  notice({
    kind: 'applicant',
    actorId,
    text: `is interested in ${job.title}`,
    path: `/hiring/jobs/${jobId}/applicants/${c.id}`,
    push: true,
    at
  });
  return c;
}
const firstYear = (r: Resume): number =>
  Math.min(...r.experience.map(({ from }) => Number(/\d{4}/.exec(from)?.[0] ?? 2020)));

export function withdraw(id: Id, why: string, at: Ms = clock.now()): string {
  const c = candidateOf(id);
  if (!c || !isOpenCandidate(c)) return '';
  moveTo(id, 'withdrawn', why ? `Withdrew: ${tidy(why, 160)}` : 'Withdrew', at);
  notice({
    kind: 'applicant',
    actorId: c.actorId,
    text: `withdrew from ${jobOf(c.jobId)?.title ?? 'your job'}`,
    path: `/hiring/jobs/${c.jobId}/applicants/${c.id}`,
    push: true,
    at
  });
  return `${nameOf(c.actorId)} withdrew the application${why ? `: ${tidy(why, 200)}` : ''}.`;
}

export const startCandidates = (): Unsubscribe[] => [
  onTask('people.takehome', async ({ candidateId }, task) => {
    const c = candidateOf(candidateId);
    if (!c || !isOpenCandidate(c) || !c.takeHome || c.takeHome.text) return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      await handIn(c, task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 4 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('people.references', async ({ candidateId }, task) => {
    const c = candidateOf(candidateId);
    if (!c || !isOpenCandidate(c) || c.references.length) return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      await callReferences(c, nextOfficeTime(task.at));
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 4 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  })
];
