import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clamp } from '@/kernel/rng';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { act, actorCard, actors, getActor, noteAbout } from './actors';
import { worldBrief } from './brief';
import { publishHeadline } from './headlines';
import { recall, record } from './journal';
import { controls } from './holdings';
import { grantPowers, powersOf } from './powers';
import { playerName } from './player';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Lane } from '@/brain';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'deeds.later': { actorId: Id; what: string; depth: number };
  }
}

/**
 * Everything nobody thought of. A mind may do whatever it likes, described in its own words; a referee who takes nobody's
 * side works out what that really does to this world, with the powers they have, and what follows from it later.
 */
const REFEREE = `You are the referee of the world. Somebody decided to do something; you decide what really happens. You take nobody's side and have no interest in a good story, only in what would really follow.
Check first whether they can do it at all: means, access, law, distance, time, the people it takes. What they cannot do fails, or works only partly, and trying has a price too. Large things take weeks and start with a first step: rule on that step now and put the next one under "later".
outcome is what actually happened, one factual sentence in the past tense with names, numbers and places, as a chronicler would write it down. No feelings, no moral, nothing that contradicts the supplied facts.
effects are the listed powers this deed amounts to, with their arguments. Use every one that fits and none that does not; a deed can be real without any of them, because people will remember the outcome.
public says whether outsiders could find out right away. importance is how much the wider world would care: 0 nobody, 0.1 a small circle, 0.4 trade press, 0.7 national news, 1 everyone.
touches lists the names of others whom it concerns enough to react themselves.
later is at most two things that will follow by themselves if nobody interferes, with the hours until then.
towardsPlayer is how the deed changes what they feel about the player, -20 to 20, usually 0.`;

/** So that a chain of consequences ends some day. */
const DEEPEST = 6;

export interface Outcome {
  happened: boolean;
  text: string;
}

export async function enact(
  actorId: Id,
  deed: string,
  options: { because?: string; lane?: Lane; depth?: number } = {}
): Promise<Outcome | null> {
  const actor = getActor(actorId);
  if (!actor?.simulatable || !deed.trim()) return null;
  const { because, lane = 'react', depth = 0 } = options;
  const powers = powersOf(actor).filter(({ id }) => id !== OWN_IDEA);
  const known = recall({ actorId, about: `${deed} ${because ?? ''}`, limit: 10 });

  const Ruling = z.object({
    possible: z.boolean(),
    outcome: z.string(),
    effects: z.array(
      z.object({
        id: z.enum(['none', ...powers.map(({ id }) => id)] as [string, ...string[]]),
        amount: z.number().nullable(),
        text: z.string().nullable()
      })
    ),
    public: z.boolean(),
    importance: z.number().describe('0 to 1'),
    touches: z.array(z.string()),
    later: z.array(z.object({ hours: z.number(), what: z.string() })).describe('0 to 2'),
    towardsPlayer: z.number()
  });
  const ruling = await brain.json({
    task: 'world.referee',
    lane,
    system: REFEREE,
    prompt: [
      worldBrief(),
      `<who>\n${actorCard(actor)}\n</who>`,
      controls(actorId) && `${playerName()} owns and runs ${actor.name}.`,
      known.length > 0 && `<facts>\n${known.join('\n')}\n</facts>`,
      powers.length > 0 &&
        `<powers>\n${powers.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</powers>`,
      because && `<because>\n${because}\n</because>`,
      `<deed>\n${deed.slice(0, 1200)}\n</deed>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Ruling
  });

  const text = ruling.outcome.trim();
  if (!text) return null;
  const weight = clamp(ruling.importance, 0, 1);
  record({ text, who: [actorId], public: ruling.public, weight: 0.2 + weight * 0.8 });
  noteAbout(actorId, null, clamp(ruling.towardsPlayer, -20, 20), 1);
  if (!ruling.possible) return { happened: false, text };

  for (const { id, amount, text: argument } of ruling.effects.slice(0, 4))
    if (id !== 'none')
      await act(actorId, id, {
        ...(amount !== null && Number.isFinite(amount) && { amount }),
        ...(argument?.trim() && { text: argument.trim() })
      });
  if (ruling.public && weight >= 0.15)
    publishHeadline({
      title: text,
      facts: text,
      kind: 'other',
      about: 'world',
      actorId,
      importance: weight,
      tags: []
    });

  const touched = ruling.touches.map((name) => byName(name)).filter((id): id is Id => !!id && id !== actorId);
  if (touched.length)
    tryService('agency')?.stir({ actorIds: [...new Set(touched)].slice(0, 5), about: text });
  if (depth < DEEPEST)
    for (const { hours, what } of ruling.later.slice(0, 2))
      if (what.trim())
        schedule(
          'deeds.later',
          { actorId, what: what.trim(), depth: depth + 1 },
          { in: clamp(hours, 0.2, 24 * 120) * HOUR }
        );
  return { happened: true, text };
}

function byName(name: string): Id | undefined {
  const wanted = name.toLowerCase().replace(/^@/, '').trim();
  if (wanted.length < 2) return undefined;
  return Object.values(actors.get().byId).find(
    (actor) =>
      actor.name.toLowerCase() === wanted ||
      Object.values(actor.handles).some((handle) => handle?.toLowerCase() === wanted)
  )?.id;
}

/** Everybody has this one. */
const OWN_IDEA = 'own_idea';

/** Called once at boot by the `agency` module. */
export function startDeeds(): Unsubscribe[] {
  return [
    grantPowers('deeds', (actor) => [
      {
        id: OWN_IDEA,
        always: true,
        what: 'anything else they would really do that is not on this list, in your own words. text: exactly what they do, to or with whom, how and why. Prefer this to squeezing an idea into something listed that does not fit.',
        allow: ({ text }) => ((text?.trim().length ?? 0) > 8 ? true : 'say what exactly they do'),
        run: async ({ text = '' }) => {
          await enact(actor.id, text);
          return ''; // recorded by the referee
        }
      }
    ]),
    onTask('deeds.later', async ({ actorId, what, depth }, task) => {
      if (!brainAvailable('ambient')) return { retryIn: 20 * MINUTE };
      try {
        await enact(actorId, what, {
          lane: 'ambient',
          depth,
          because: `This was set in motion earlier and is due since ${new Date(task.at).toLocaleString('en-US')}. If the facts changed in the meantime, it happens differently or not at all.`
        });
      } catch (error) {
        if (error instanceof BrainError && clock.now() - task.at < 48 * HOUR) return { retryIn: 20 * MINUTE };
      }
    })
  ];
}
