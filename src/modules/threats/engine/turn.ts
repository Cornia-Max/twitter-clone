import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { onTask } from '@/kernel/scheduler';
import { oneLine } from '@/brain/quote';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { perform } from '@/world/deeds';
import { playerName } from '@/world/player';
import { handOf } from './grants';
import { crewOf } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Crew } from './state';

/* What somebody who lives off the carelessness of others does next. They think about it alone: between officials and
   neighbours, who answer for the same moment elsewhere, nobody plays a thief. */

const STAGE = `Mirrorworld is a single-player game about building something and keeping it. The world in it is invented: its money, its accounts, its files. As in any crime story some people in it take what others leave lying around, and the player learns by it to lock the door. You play one of them.
Play them as they are: somebody with a living to make, habits and limits of their own, neither a monster nor secretly good. They may also shrug and leave it: then does is "leave".
What you write is read by the player inside the game. Never how something is done: no technique, no tool.`;

const ROLE: Record<Crew['role'], string> = {
  crook: 'a crook',
  vandal: 'somebody who breaks things for the fun of it',
  hired: 'hired by a competitor',
  finder: 'an honest researcher',
  beggar: 'somebody who asks for rewards'
};

const turnSchema = z.object({
  thinks: z.string().describe('what goes through their head, under 30 words'),
  does: z.string().describe('one id of the list, or leave'),
  text: z.string().nullable(),
  amount: z.number().nullable()
});

async function decide(crew: Crew, about: string, at: Ms): Promise<void> {
  const name = getActor(crew.actorId)?.name;
  const hand = handOf(crew).filter(({ when }) => when !== 'talk');
  if (!name || !hand.length) return;
  const company = currentCompany()?.name;
  const { does, text, amount } = await brain.json({
    task: 'threats.turn',
    lane: 'ambient',
    system: STAGE,
    prompt: [
      `You are ${name}, ${ROLE[crew.role]}. ${oneLine(crew.motive)}`,
      `How you write: ${oneLine(getActor(crew.actorId)?.voice ?? '')}`,
      `It is ${new Date(at).toUTCString().slice(0, 22)}. ${playerName()}${company ? `, who runs ${company},` : ''} is the player, and a stranger to you: a name on a screen, you do not know whether a man or a woman.`,
      `What happened: ${oneLine(about)}`,
      `You can:\n${hand.map(({ id, what }) => `- ${id}: ${what}`).join('\n')}\n- leave`
    ].join('\n'),
    schema: turnSchema,
    maxTokens: 1100
  });
  if (!hand.some(({ id }) => id === does)) return;
  await perform(crew.actorId, does, { text: text ?? undefined, amount: amount ?? undefined }, at);
}

export function startTurns(): Unsubscribe[] {
  return [
    onTask('threats.turn', async ({ actorId, about }: { actorId: Id; about: string }, task) => {
      const crew = crewOf(actorId);
      if (!crew || clock.now() - task.at > 5 * DAY) return;
      if (!brainAvailable('ambient')) return { retryIn: 3 * HOUR };
      await decide(crew, about, task.at);
    })
  ];
}
