import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { jobsOf, startJob } from '@/world/hands';
import { overlap } from '@/world/journal';
import { employeeOf } from './people';
import { lineText } from './prompt';
import { channelOf, messagesIn, myId, serverOf } from './state';
import type { Planned } from './burst';
import type { UserId } from './types';
import type { Ability, TranscriptLine } from '@/contracts/actors';
import type { Id } from '@/contracts/common';

/** A direct message as `converse` and the deals module read it. */
export function dmTranscript(channelId: Id, count = 30): TranscriptLine[] {
  const channel = channelOf(channelId);
  return messagesIn(channelId)
    .filter(({ kind, ephemeral }) => kind === 'text' && !ephemeral)
    .slice(-count)
    .map((message) => ({
      from: message.authorId === myId() ? ('player' as const) : ('actor' as const),
      text: lineText(message, serverOf(channel?.serverId)),
      at: message.at
    }));
}

/** What someone can commit to in a direct message. Rebuilt when it takes effect, so it never works on old facts. */
export function dmAbilities(actorId: UserId, channelId: Id): Ability[] {
  const abilities: Ability[] = [];
  const employee = employeeOf(actorId);
  if (employee && tryService('workforce'))
    abilities.push({
      id: 'accept_work',
      what: 'take on a larger piece of work for the coming hours or days that ends in a document or a result to discuss (a plan, a design, a campaign, a study), as part of your job. What can be done in one sitting at your computer goes through at_computer instead, and so does everything in a repo, file, page or program. Only when you agree to it in your answer, and not for questions you can answer right here. text: "Title: what exactly you will deliver".',
      allow: ({ text }) => (text && text.length > 8 ? true : 'say what the work is'),
      run: ({ text = '' }) => {
        const [title, ...rest] = text.split(':');
        const item = tryService('workforce')?.assign(employee.id, {
          title: title.trim().slice(0, 80),
          detail: rest.join(':').trim() || text
        });
        return item ? `${getActor(actorId)?.name} started on "${item.title}".` : 'Nothing was started.';
      }
    });
  const actor = getActor(actorId);
  const contract =
    actor &&
    !employee &&
    tryService('deals')?.contractAbility({
      actorId,
      email: actor.handles.email,
      companyId: currentCompany()?.id,
      transcript: dmTranscript(channelId)
    });
  if (contract) abilities.push(contract);
  return abilities;
}

export async function runPlannedAct(channelId: Id, item: Extract<Planned, { type: 'act' }>): Promise<void> {
  const { actorId, act, args } = item;
  const text = typeof args.text === 'string' ? args.text : undefined;
  const employee = employeeOf(actorId);
  if (act === 'work') {
    const wish = `${args.title} ${args.detail}`;
    const atIt = jobsOf(actorId).some(({ doneAt, goal }) => !doneAt && overlap(goal, wish) > 0.5);
    if (employee && !atIt)
      tryService('workforce')?.assign(employee.id, {
        title: String(args.title),
        detail: String(args.detail),
        skill: args.skill ? String(args.skill) : undefined,
        place: { app: 'discord', ref: channelId }
      });
  } else if (act === 'hands') {
    const agreed = tryService('workforce')
      ?.work()
      .some(
        (item) =>
          item.employeeId === employee?.id &&
          item.status === 'doing' &&
          !item.jobId &&
          overlap(String(args.goal), `${item.title} ${item.detail}`) > 0.5
      );
    if (agreed) return;
    startJob({
      actorId,
      goal: String(args.goal),
      place: { app: 'discord', ref: channelId },
      at: clock.now() + 3 * SECOND + (Number(args.minutes) || 0) * MINUTE
    });
  } else if (act === 'deed')
    schedule('actor.act', { actorId, powerId: 'own_idea', args: { text } }, { in: 0 });
  else {
    const ability = dmAbilities(actorId, channelId).find(({ id }) => id === act);
    const amount = typeof args.amount === 'number' ? args.amount : undefined;
    if (ability && (ability.allow?.({ amount, text }) ?? true) === true) await ability.run({ amount, text });
  }
}
