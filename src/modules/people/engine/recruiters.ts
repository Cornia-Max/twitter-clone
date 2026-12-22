import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { deliverEmail } from '@/world/comms';
import { worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { introduce } from './folk';
import { hiring, jobOf, memberOf } from './state';
import { jobText } from './situation';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody who lives off placement fees has seen the job. */
    'people.recruiter': { jobId: Id };
  }
}

const SYSTEM = `You write a cold email from an independent recruiter to a founder who has just posted a job. The recruiter is invented, and so is the agency: no real person or firm. Good recruiters name what they noticed about the job, say in two lines whom they have in mind (without a name), and state their terms: a fee of 15 to 25 percent of the first yearly salary, due only when somebody starts. Others send something generic. Decide which kind this one is. 60 to 130 words, plain text, no subject inside, signed with first name and agency.`;
const Letter = z.object({
  name: z.string(),
  picture: z.enum(['man', 'woman']),
  age: z.number(),
  place: z.string().describe('"City, ST"'),
  agency: z.string(),
  voice: z.string().describe('how they write, under 10 words'),
  feePercent: z.number(),
  subject: z.string(),
  email: z.string()
});

/** Not every job is noticed, and nobody writes about the same one twice. */
export function maybeNoticed(jobId: Id, at: Ms = clock.now()): void {
  const r = rng(`recruiter:${jobId}`);
  if (r.chance(0.55)) schedule('people.recruiter', { jobId }, { at: at + r.float(1.2, 5) * DAY });
}

export function recruiterPowers(actor: Actor): Power[] {
  const fee = memberOf(actor.id)?.recruiter?.feePart;
  if (!fee) return [];
  const open = Object.values(hiring.get().jobs)
    .filter(({ status }) => status === 'open')
    .slice(-3);
  if (!open.length) return [];
  return [
    {
      id: 'send_candidates',
      weight: 0.7,
      what: `send people for an open job, only once the player has clearly accepted a fee. Open: ${open.map((j, i) => `${i + 1} = ${j.title}`).join(', ')}. amount: the agreed fee in percent of the first yearly salary. text: the number of the job, a colon, and what kind of people.`,
      allow: ({ amount, text }) =>
        !amount || amount < 5 || amount > 35
          ? 'name the agreed fee, between 5 and 35 percent'
          : open[(parseInt(text ?? '') || 1) - 1]
            ? true
            : 'there is no such job',
      run: ({ amount = 20, text = '' }, moment) => {
        const job = open[(parseInt(text) || 1) - 1];
        const at = moment?.at ?? clock.now();
        schedule(
          'people.bring',
          {
            jobId: job.id,
            by: actor.id,
            count: 2,
            hint: text.replace(/^\s*\d+\s*:?/, '').slice(0, 300),
            feePart: Math.round(amount) / 100
          },
          { at: at + rng(`${actor.id}:${at}`).float(4, 26) * HOUR }
        );
        return `${actor.name} is sending two people for ${job.title}, for ${Math.round(amount)}% of the first yearly salary of whoever starts.`;
      }
    }
  ];
}

export const startRecruiters = (): Unsubscribe[] => [
  onTask('people.recruiter', async ({ jobId }, task) => {
    const job = jobOf(jobId);
    const company = currentCompany();
    if (job?.status !== 'open' || !company) return;
    if (!brainAvailable('react')) return waitedFor(task) < 5 * DAY ? { retryIn: 3 * HOUR } : undefined;
    try {
      const l = await brain.json({
        task: 'people.recruiter',
        lane: 'react',
        system: SYSTEM,
        prompt: `${worldBrief({ news: 1 })}\nThe job, on LinkedIn:\n${jobText(job)}`,
        schema: Letter,
        maxTokens: 700
      });
      const met = introduce(
        {
          name: l.name,
          picture: l.picture,
          age: l.age,
          place: l.place,
          voice: l.voice,
          headline: `Recruiter at ${l.agency}`,
          notes: [
            `I am a recruiter at ${l.agency}. I wrote to the founder of ${company.name} about the job ${job.title}: I can send people for a fee of ${Math.round(l.feePercent)}% of the first yearly salary, due when somebody starts.`
          ]
        },
        {
          company: l.agency,
          recruiter: { agency: l.agency, feePart: Math.min(0.35, Math.max(0.1, l.feePercent / 100)) }
        }
      );
      if (!met) return;
      deliverEmail({
        from: { name: met.actor.name, email: met.actor.handles.email! },
        subject: l.subject,
        text: l.email,
        actorId: met.actor.id,
        at: clock.now()
      });
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 3 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  })
];
