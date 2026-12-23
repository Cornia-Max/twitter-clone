import { z } from 'zod';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { recall } from '@/world/journal';
import { settleIfChanged } from './flow';
import { freshPart } from './intake';
import { ask, followLater, isRetry, mailPlayer, mayAct, submitFor } from './people';
import { allCases, caseById, isOver, move, takedowns } from './state';
import type { Email } from '@/contracts/comms';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { TakedownCase } from '@/contracts/takedowns';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Whoever wrote to the player about something of theirs looks whether anything came of it. */
    'takedowns.follow': { id: Id };
  }
}

const FOLLOW = `You are ONE rights holder. Some days ago you wrote to the player because something they published uses your work, and it is still online unchanged. Decide what you do now, as you really would, from what was said since.
let_go: it is not worth more time; most small matters end here. remind: one more short email with a date, for somebody who has not answered at all. notice: a formal takedown notice to the company that hosts it; ordinary for a company whose request was refused or ignored, costs nothing and needs no lawyer.
wait: something is agreed or still being talked about, or the date you gave them yourself is not over yet. Whoever has said no outright gets no third letter: it is a notice now, or it is not worth it. When the player gave an answer you can live with, let it go. Nobody claims more than what was found. Write plainly, no placeholders, never in the name of a real person.`;
const Follow = z.object({
  decision: z.enum(['let_go', 'wait', 'remind', 'notice']),
  subject: z.string(),
  email: z
    .string()
    .describe('to the player: the reminder, or one or two lines that the notice was sent; may be empty'),
  claim: z.string().describe('for a notice: what was copied and what should happen; else empty')
});

const REMINDER = 'Asked again';
const REMINDERS = 2;

/** The player put other words or pictures there, and nothing of the original was found since. */
function reworked({ evidenceId, material, platform }: TakedownCase): boolean {
  const { evidence, looked } = takedowns.get();
  const now = looked[`${platform}:${material.ref}`];
  const found = evidence.filter(({ item }) => item.ref === material.ref);
  const first = found.find(({ id }) => id === evidenceId);
  return !!first && !!now && now !== first.version && !found.some(({ version }) => version === now);
}

async function followsUp(id: Id, at: Ms, late: Ms): Promise<void | { retryIn: Ms }> {
  const item = caseById(id);
  const actor = item?.claimant.actorId ? getActor(item.claimant.actorId) : undefined;
  if (!item || item.stage !== 'letter' || !mayAct(actor)) return;
  if (await settleIfChanged(id, at)) return;
  if (reworked(item)) {
    move(id, { stage: 'settled' }, { at, by: 'uploader', title: 'Changed by the uploader' });
    return;
  }
  const evidence = takedowns.get().evidence.find((e) => e.id === item.evidenceId);
  const answer = await ask(
    () =>
      brain.json({
        task: 'takedowns.follow',
        lane: 'react',
        system: FOLLOW,
        schema: Follow,
        prompt: [
          worldBrief({ news: 0 }),
          `<you>\n${actorCard(actor)}\n</you>`,
          `<remembered>\n${recall({ actorId: actor.id, about: item.material.title, limit: 8 }).join('\n')}\n</remembered>`,
          `<online address="${item.material.url}">\n${item.material.title}\n${item.material.shows}\n</online>`,
          `<so_far>\n${item.entries.map((e) => `${new Date(e.at).toDateString()}: ${e.title}. ${e.text ?? ''}`).join('\n')}\n</so_far>`,
          evidence && `<found>\n${evidence.facts}\n</found>`,
          item.baseless && 'You know that this claim does not hold.'
        ]
          .filter(Boolean)
          .join('\n')
      }),
    late,
    'react'
  );
  if (!answer) return;
  if (isRetry(answer)) return answer;
  if (caseById(id)?.stage !== 'letter') return;
  const now = Math.max(at, clock.now() - DAY);
  if (answer.decision === 'let_go') {
    move(id, { stage: 'closed' }, { at: now, by: 'claimant', title: 'Let it go' });
    return;
  }
  if (answer.decision === 'wait') {
    followLater(id, now);
    return;
  }
  if (answer.decision === 'notice' && evidence && !item.baseless) {
    move(id, { stage: 'closed' }, { at: now, by: 'claimant', title: 'Went to the platform' });
    submitFor(actor, evidence, { work: evidence.source.title, claim: answer.claim, wholeThing: true }, now);
  } else {
    if (item.entries.filter(({ title }) => title === REMINDER).length >= REMINDERS) return;
    move(id, {}, { at: now, by: 'claimant', title: REMINDER, text: answer.email.trim() });
    followLater(id, now);
  }
  mailPlayer(actor, answer.subject || `About ${item.material.title}`, answer.email, now);
}

/** What the player writes to the other side belongs to the case, and nobody waits two weeks after a clear answer. */
function answered({ to, text, at }: Email): void {
  const addresses = new Set(to.map(({ email }) => email.toLowerCase()));
  for (const { id, stage, playerIs, claimant, uploader } of allCases()) {
    const other = playerIs === 'uploader' ? claimant : uploader;
    if (isOver(stage) || !playerIs || playerIs === 'host' || !addresses.has(other.email?.toLowerCase() ?? ''))
      continue;
    move(id, {}, { at, by: playerIs, title: 'Wrote back', text: freshPart(text).slice(0, 1200) });
    if (stage === 'letter')
      schedule(
        'takedowns.follow',
        { id },
        { at: at + (1 + 2 * chaos.next()) * DAY, key: `takedowns.follow:${id}` }
      );
    return;
  }
}

export const startFollowUps = (): Unsubscribe[] => [
  bus.on('mail.sent', answered),
  onTask('takedowns.follow', ({ id }, task) => followsUp(id, task.at, waitedFor(task)))
];
