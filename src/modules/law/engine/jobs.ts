import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { proposeEngagement, quality } from './counsel';
import { recordOf } from './minds';
import { caseOf, law, saidNo } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Engagement, Job, Lawyer } from './state';

/* UpCounsel: the player says what it is about, and lawyers who want the work write what they would do and what it costs. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'law.proposals': { jobId: Id };
  }
}

export const UPCOUNSEL = 'www.upcounsel.com';

export function postJob(input: Pick<Job, 'about' | 'field' | 'caseId' | 'companyId' | 'lawyerId'>): Job {
  const job: Job = { ...input, id: newId('job'), at: clock.now(), proposals: [] };
  law.set((s) => void (s.jobs[job.id] = job));
  schedule(
    'law.proposals',
    { jobId: job.id },
    { in: chaos.float(25, 170) * MINUTE, key: `law:job:${job.id}` }
  );
  return job;
}

export function closeJob(id: Id): void {
  law.set((s) => {
    const job = s.jobs[id];
    if (job) job.closedAt ??= clock.now();
  });
}

const BIDDING = `Lawyers on a marketplace read a job somebody posted. They live from matters like these and are paid up front, so a lost cause is work too. Each decides alone whether to bid: is it their field, is it worth their time, does the client sound like trouble. Two to four usually do. A client who knows that it costs more than it can bring, and wants it anyway, is a client: whoever likes the matter says once what it will cost and takes it.
- text: the proposal as that lawyer writes it, 50 to 110 words, about this matter and not about lawyers in general. How good and how honest they are shows in what they say, what they leave out and what they promise.
- retainerUsd and estimateUsd: up front, and for the whole matter as they see it at their rate. contingencyPercent only for claims for money where they would take a share instead, otherwise null.`;

async function bid(job: Job, at: Ms): Promise<void> {
  const { lawyers, firms } = law.get();
  const asked = job.lawyerId
    ? [lawyers[job.lawyerId]].filter((l): l is Lawyer => !!l)
    : Object.values(lawyers);
  if (!asked.length) return;
  const file = caseOf(job.caseId);
  const { bids } = await brain.json({
    task: 'law.proposals',
    lane: 'react',
    system: BIDDING,
    prompt: [
      asked
        .map(
          (l, i) =>
            `L${i + 1}: ${l.name}, ${l.title}, ${firms[l.firmId]?.name}; ${l.practice.join(', ')}; ${usd(l.hourlyCents)} an hour. ${getActor(l.id)?.voice ?? ''} Work: ${quality(l)}.`
        )
        .join('\n'),
      job.lawyerId ? 'Only this lawyer was asked, and may say no in the text with everything else at 0.' : '',
      `<job field="${job.field}">\n${job.about}\n</job>`,
      file && `<attached>\n${recordOf(file, { for: file.playerIs, room: 1500 })}\n</attached>`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 1800,
    schema: z.object({
      bids: z.array(
        z.object({
          lawyer: z.string().describe('L1, L2 ...'),
          text: z.string(),
          retainerUsd: z.number(),
          estimateUsd: z.number(),
          contingencyPercent: z.number().nullable()
        })
      )
    })
  });
  const proposals = bids.flatMap((b) => {
    const number = /^\W*L?(\d+)\b/i.exec(b.lawyer)?.[1];
    const lawyer = number ? asked[Number(number) - 1] : asked.find(({ name }) => b.lawyer.includes(name));
    if (!lawyer || !b.text.trim()) return [];
    const limit = lawyer.hourlyCents * 400;
    return [
      {
        lawyerId: lawyer.id,
        at,
        text: b.text.trim(),
        retainerCents: clamp(Math.round(b.retainerUsd * 100), 0, limit),
        estimateCents: clamp(Math.round(b.estimateUsd * 100), 0, limit * 4),
        ...(b.contingencyPercent && { contingency: clamp(b.contingencyPercent / 100, 0.1, 0.5) }),
        status: 'open' as const
      }
    ];
  });
  law.set((s) => void (s.jobs[job.id] && (s.jobs[job.id].proposals = proposals)));
  const names = proposals.filter((p) => !saidNo(p)).map(({ lawyerId }) => lawyers[lawyerId].name);
  const no = names.length ? undefined : proposals.find(saidNo);
  deliverEmail({
    from: { name: 'UpCounsel', email: 'support@upcounsel.com' },
    brand: 'upcounsel',
    subject: names.length
      ? `${names.length} ${names.length === 1 ? 'proposal' : 'proposals'} for your legal job`
      : no
        ? `${lawyers[no.lawyerId].name} cannot take your legal job`
        : 'No proposals for your legal job',
    text: `Hi ${playerName().split(' ')[0]},\n\n${no ? `${lawyers[no.lawyerId].name} answered:\n\n${no.text}\n\nYou can ask somebody else. Your job:` : names.length ? `${names.join(', ')} sent you ${names.length === 1 ? 'a proposal' : 'proposals'}. Compare them and choose who you want to work with:` : 'No attorney has sent a proposal. A job that says more about what happened, and what you want, usually gets some:'}\n\nhttps://${UPCOUNSEL}/jobs/${job.id}`,
    category: 'primary',
    important: names.length > 0,
    provenance: 'simulated',
    at
  });
}

/** Takes a proposal: the lawyer's engagement letter arrives in the client portal. */
export function acceptProposal(jobId: Id, lawyerId: Id): Engagement | null {
  const job = law.get().jobs[jobId];
  const proposal = job?.proposals.find((p) => p.lawyerId === lawyerId && p.status === 'open');
  if (!job || !proposal) return null;
  const engagement = proposeEngagement(lawyerId, {
    about: job.about.slice(0, 400),
    retainerCents: proposal.retainerCents,
    contingency: proposal.contingency,
    caseId: job.caseId,
    companyId: job.companyId
  });
  law.set((s) => {
    for (const p of s.jobs[jobId].proposals) p.status = p.lawyerId === lawyerId ? 'accepted' : 'declined';
    s.jobs[jobId].closedAt = clock.now();
  });
  return engagement;
}

export const startJobs = (): Unsubscribe =>
  onTask('law.proposals', async ({ jobId }, task) => {
    const job = law.get().jobs[jobId];
    if (!job || job.closedAt || job.proposals.length) return;
    try {
      await bid(job, task.at);
    } catch (error) {
      if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < 10 * DAY)
        return { retryIn: HOUR };
      throw error;
    }
  });
