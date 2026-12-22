import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { orgOf } from '@/world/orgs';
import { dossier } from './dossier';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/** Something that has been done and that outsiders can see. */
export interface Said {
  actorId: Id;
  did: string;
  because: string;
  importance: number;
  at: Ms;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'agency.voice': { items: Said[] };
  }
}

/** Below this nobody's web team gets out of bed. */
const WORTH_A_PAGE = 0.25;
const TOGETHER = 6 * MINUTE;

/** What was done gets announced, explained or passed over in silence by whoever did it. Several share one call. */
export function sayLater(item: Said): void {
  const actor = getActor(item.actorId);
  if (!actor?.simulatable) return;
  const waiting = pendingTasks('agency.voice')[0];
  schedule(
    'agency.voice',
    { items: [...(waiting?.payload.items ?? []), item].slice(-6) },
    { at: waiting?.at ?? clock.now() + chaos.float(0.3, 1) * TOGETHER, key: 'agency.voice' }
  );
}

/** Offices of a state and newsrooms keep their real pages; private people have none we may touch. */
const mayPublish = (actor: Actor): boolean => {
  const sector = orgOf(actor)?.sector;
  return actor.kind === 'org' && sector !== 'government' && sector !== 'regulator' && sector !== 'media';
};
const hostOf = (actor: Actor): string | undefined =>
  orgOf(actor)?.domain ??
  actor.website
    ?.replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];

const SYSTEM = `Several people and organisations just did something that others can see. For each, write what they themselves say about it in public, if they say anything.
post: one post on X in their own voice, copying the length, tone, capitals and habits of their real posts where examples are given; null when they would rather not draw attention to it, when it is routine, or when they do not speak on X. Bad news is worded the way they would word it: short, late, vague or defiant. No hashtags unless their examples have them, no links, no "excited to announce".
picture: for an organisation that posts and usually shows a picture with news like this: what that picture shows, in one or two sentences, without inventing facts; otherwise null.
page: for an organisation, when this deserves an entry in its news room: what the page has to say, as notes for their web team, two or three sentences; otherwise null. Most things deserve no page.
Say only what the line about the deed says was done. Add no numbers, names, dates, quotes or promises that are not given.`;

async function speak(items: Said[]): Promise<void> {
  const social = tryService('social');
  const sites = tryService('sites');
  if (!social && !sites) return;
  const speakers = items.flatMap((item) => {
    const actor = getActor(item.actorId);
    return actor?.simulatable ? [{ item, actor }] : [];
  });
  if (!speakers.length) return;
  const refs = speakers.map((_, i) => `s${i + 1}`);
  const cards = await Promise.all(
    speakers.map(async ({ item, actor }, i) =>
      [
        `<${refs[i]}>`,
        actorCard(actor),
        await dossier(actor.id),
        `DONE: ${item.did}`,
        item.because && `Privately because: ${item.because}`,
        !actor.handles.x && 'Not on X.',
        `</${refs[i]}>`
      ]
        .filter(Boolean)
        .join('\n')
    )
  );
  const { words } = await brain.json({
    task: 'agency.voice',
    lane: 'ambient',
    system: SYSTEM,
    prompt: `${worldBrief({ at: Math.max(...items.map(({ at }) => at)) })}\n${cards.join('\n')}`,
    schema: z.object({
      words: z.array(
        z.object({
          who: z.enum(refs as [string, ...string[]]),
          post: z.string().nullable(),
          picture: z.string().nullable(),
          page: z.string().nullable()
        })
      )
    })
  });
  const heard = new Set<string>();
  for (const { who, post, picture, page } of words) {
    const speaker = speakers[refs.indexOf(who)];
    if (!speaker || heard.has(who)) continue;
    heard.add(who);
    const { item, actor } = speaker;
    const host = hostOf(actor);
    let url: string | undefined;
    if (page?.trim() && host && sites && item.importance >= WORTH_A_PAGE && mayPublish(actor))
      try {
        url = (
          await sites.announce({ host, byId: actor.id, brief: `${item.did}\n${page.trim()}`, at: item.at })
        )?.url;
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
      }
    if (post?.trim() && social && actor.handles.x)
      social.postAs({
        actorId: actor.id,
        text: post.trim().slice(0, 1200),
        url,
        // A link brings its own picture.
        picture: url || actor.kind !== 'org' ? undefined : (picture ?? undefined),
        importance: item.importance,
        at: Math.min(clock.now(), item.at + chaos.float(1, 12) * MINUTE)
      });
  }
}

export const startVoice = (): Unsubscribe[] => [
  onTask('agency.voice', async ({ items }, task) => {
    if (waitedFor(task) > DAY) return;
    if (!brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
    try {
      await speak(items);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && error.problem !== 'bad_output') return { retryIn: 30 * MINUTE };
    }
  })
];
