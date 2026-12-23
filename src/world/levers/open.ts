import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { isScheduled, onTask, schedule } from '@/kernel/scheduler';
import { worldBrief } from '../brief';
import { companies } from '../company';
import { recall } from '../journal';
import { findOrg, orgActor } from '../orgs';
import { gripOf, modeOf } from './grips';
import { pull } from './hold';
import { mayBegin } from './powers';
import { bondsOf, isMine, nameOf, neighbours, reachOver } from './reach';
import { levers } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Once in a while somebody may have had enough of somebody else. */
    'levers.look': Record<string, never>;
  }
}

/** Those who hold the most over the most. */
const STRONG = [
  'google.com',
  'apple.com',
  'x.com',
  'microsoft.com',
  'anthropic.com',
  'openai.com',
  'nvidia.com',
  'aws.amazon.com',
  'cloudflare.com',
  'stripe.com',
  'github.com',
  'discord.com'
];

const LOOK = `You know the companies of this world and what has happened lately. Decide whether one of them now uses something it controls against another one. That is rare: it breaks trust and perhaps contracts, its own customers are hit too, authorities look, and the other side hits back. Most times nobody does, and then ref is none. Somebody does only when something in the news or in what they remember gives that company a reason of its own that is weighty enough: a rival that has gone too far, a rule that was broken, an unpaid bill, a contract that runs out, pressure from outside.
When one does: how is the id of the way, the mildest that serves the purpose; days how long; said is what it says publicly, one or two sentences in its own voice with a reason people could believe; really is the true reason; notice is the short letter to the one who is hit; headline is what a newspaper writes, under 14 words.
No real person is quoted, no numbers of users or traffic are named.`;

async function look(at: Ms): Promise<void> {
  if (!mayBegin(at)) return;
  const pairs = chaos.sample(STRONG, 5).flatMap((domain) => {
    const org = findOrg(domain);
    if (!org) return [];
    const by = orgActor(org).id;
    // What the player's companies do is the player's business.
    if (isMine(by)) return [];
    const reached: { by: Id; on: Id; reaches: ReturnType<typeof reachOver> }[] = chaos
      .sample(neighbours(by), 3)
      .map((on) => ({ by, on, reaches: chaos.sample(reachOver(by, on), 2) }));
    return reached.filter(({ reaches }) => reaches.length);
  });
  // Among so many large ones the player's own small company would never come up, although its suppliers see it daily.
  const { items, currentId } = companies.get();
  const own = currentId && items[currentId];
  const supplier =
    own && chaos.chance(0.5)
      ? chaos.sample(
          neighbours(own.id).flatMap((by) => {
            const reaches = reachOver(by, own.id).filter(({ target }) =>
              target.keys[0]?.startsWith('account:')
            );
            return reaches.length && !isMine(by) ? [{ by, on: own.id, reaches }] : [];
          }),
          1
        )
      : [];
  pairs.push(...supplier);
  const options = pairs.flatMap(({ by, on, reaches }) => reaches.map((reach) => ({ by, on, reach })));
  if (!options.length) return;
  const answer = await brain.json({
    task: 'levers.look',
    lane: 'ambient',
    system: LOOK,
    maxTokens: 700,
    schema: z.object({
      why: z.string().describe('under 30 words: what speaks for it, or why nobody does'),
      ref: z.enum(['none', ...options.map((_, i) => `g${i + 1}`)] as [string, ...string[]]),
      how: z.string(),
      days: z.number(),
      said: z.string(),
      really: z.string(),
      notice: z.string(),
      headline: z.string()
    }),
    prompt: `${worldBrief({ news: 12, at })}
<remembered>\n${recall({ about: [...new Set(pairs.flatMap(({ by, on }) => [nameOf(by), nameOf(on)]))].join(' '), limit: 10, at }).join('\n') || 'nothing special'}\n</remembered>
<ties>\n${[...new Set(pairs.flatMap(({ by, on }) => bondsOf(by, on)))].join('\n') || 'none known'}\n</ties>
${supplier.length && own ? `<small_customer>\n${own.name}: ${oneLine(own.description).slice(0, 300)}. A small company, one of very many customers. A supplier acts against it only when something above shows a rule of the supplier that it broke, or an unpaid bill, and names that.\n</small_customer>\n` : ''}<could>\n${options
      .map(
        ({ by, on, reach }, i) =>
          `g${i + 1}: ${nameOf(by)} against ${nameOf(on)}: ${gripOf(reach.grip).name} for ${reach.target.thing}. how: ${gripOf(
            reach.grip
          )
            .modes.map(({ id, what }) => `${id} = ${what}`)
            .join('; ')}`
      )
      .join('\n')}\n</could>`
  });
  const chosen = options[Number(answer.ref.slice(1)) - 1];
  if (!chosen || !answer.said.trim()) return;
  levers.set((s) => void (s.begunAt = at));
  pull({
    ...chosen.reach,
    by: chosen.by,
    mode: modeOf(chosen.reach.grip, answer.how.trim()).id,
    days: clamp(Math.round(answer.days) || 14, 2, 120),
    said: answer.said,
    notice: answer.notice,
    truth: answer.really,
    headline: answer.headline,
    at
  });
}

const again = (): void => {
  if (!isScheduled('levers.look'))
    schedule('levers.look', {}, { in: chaos.float(5, 11) * DAY, key: 'levers.look' });
};

export function startLooks(): Unsubscribe {
  const stop = onTask('levers.look', async (_, task) => {
    // Skipped weeks are looked at once, and nobody is asked twice about the same quiet time.
    if (clock.now() - task.at < 20 * DAY && brainAvailable('ambient'))
      try {
        await look(task.at);
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
      }
    schedule(
      'levers.look',
      {},
      { at: Math.max(task.at + chaos.float(5, 11) * DAY, clock.now() + HOUR), key: 'levers.look' }
    );
  });
  again();
  return stop;
}
