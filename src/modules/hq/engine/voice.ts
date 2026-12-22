import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { oneLine } from '@/brain/quote';
import { companyActorId, answersFor, insideOf, mindOf } from './talk';
import { edit, getFirm, logged, openThread, put, runs } from './state';
import { tell } from './tell';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { XPost } from '@/contracts/social';
import type { Firm, FirmPost, Thread } from './state';

/** The company's own account on X: what it says, and who writes to it. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'hq.post': { firmId: Id; postId: Id };
  }
}

export const LONGEST = 280;

/** Handle of its account, when it has one. Companies without one get theirs with the first post. */
export const handleOf = (firm: Firm): string | undefined => getActor(mindOf(firm))?.handles.x;

export function savePost(
  firmId: Id,
  input: { id?: Id; text: string; media?: MediaItem[]; by?: Id | 'player'; at?: Ms }
): Id | null {
  const text = input.text.trim();
  if (!runs(firmId) || (!text && !input.media?.length)) return null;
  const id = input.id ?? newId('fp');
  edit(firmId, (f) => {
    const known = f.posts.find((p) => p.id === id);
    if (known) Object.assign(known, { text, media: input.media ?? known.media });
    else
      f.posts.unshift({
        id,
        text,
        ...(input.media?.length && { media: input.media }),
        by: input.by ?? 'player',
        at: input.at ?? clock.now(),
        status: 'draft'
      } satisfies FirmPost);
  });
  return id;
}

export function dropPost(firmId: Id, id: Id): void {
  if (runs(firmId))
    edit(firmId, (f) => {
      const post = f.posts.find((p) => p.id === id);
      if (post && post.status !== 'posted') post.status = 'dropped';
    });
}

export function schedulePost(firmId: Id, id: Id, at: Ms): boolean {
  if (!runs(firmId) || at <= clock.now()) return false;
  edit(firmId, (f) => {
    const post = f.posts.find((p) => p.id === id);
    if (post) Object.assign(post, { status: 'scheduled', sendAt: at });
  });
  schedule('hq.post', { firmId, postId: id }, { at, key: `hq.post:${id}` });
  return true;
}

/** Publishes it from the company's account. People react to it like to anything else on X. */
export function publish(firmId: Id, id: Id, at: Ms = clock.now()): boolean {
  const firm = getFirm(firmId);
  const draft = firm?.posts.find((p) => p.id === id);
  if (!firm || !draft || draft.status === 'posted' || !runs(firmId)) return false;
  const post = tryService('social')?.postAs({
    actorId: companyActorId(firm),
    text: draft.text,
    media: draft.media,
    importance: 0.4,
    at
  });
  edit(firmId, (f) => {
    const p = f.posts.find((one) => one.id === id);
    if (p) Object.assign(p, post ? { status: 'posted', postId: post.id, sendAt: at } : { status: 'failed' });
  });
  if (!post) return false;
  logged(firmId, playerName(), `Posted on X: ${oneLine(draft.text).slice(0, 80)}`, false, at);
  record({
    text: `${firm.name} posted on X, approved by ${playerName()}: "${oneLine(draft.text).slice(0, 240)}"`,
    who: [firmId],
    public: true,
    weight: 0.2,
    mine: true,
    at
  });
  return true;
}

/** What X may offer one day; until then the post itself shows its answers. */
interface MoreSocial {
  repliesTo?: (postId: Id) => XPost[];
  mentionsOf?: (accountId: Id) => XPost[];
}
export function mentionsFor(firm: Firm): XPost[] | null {
  const social = tryService('social');
  const more = social as (typeof social & MoreSocial) | undefined;
  if (!more?.repliesTo && !more?.mentionsOf) return null;
  const account = handleOf(firm) ? more.account(handleOf(firm)!) : undefined;
  const found = [
    ...(account ? (more.mentionsOf?.(account.id) ?? []) : []),
    ...firm.posts.flatMap((p) => (p.postId ? (more.repliesTo?.(p.postId) ?? []) : []))
  ];
  return [...new Map(found.map((p) => [p.id, p])).values()].sort((a, b) => b.createdAt - a.createdAt);
}

/** Answers a post as the company. */
export function replyAs(firm: Firm, post: XPost, text: string): boolean {
  if (!runs(firm.id) || !text.trim()) return false;
  return !!tryService('social')?.postAs({
    actorId: companyActorId(firm),
    text: text.trim(),
    replyToId: post.id,
    importance: 0.2
  });
}

/** Somebody writes to the company in a private message. */
export function incoming(firm: Firm, actorId: Id, text: string, at: Ms): Thread {
  const thread = openThread({
    id: `dm:${firm.id}:x:${actorId}`,
    firmId: firm.id,
    kind: 'contact',
    withId: actorId,
    title: getActor(actorId)?.headline ?? '',
    at
  });
  put(thread.id, actorId, text, at);
  tell(firm, {
    title: `${getActor(actorId)?.name ?? 'Somebody'} on X`,
    body: text,
    path: `/social/messages/${thread.id}`,
    at
  });
  return thread;
}

export const startVoice = (): Unsubscribe[] => {
  answersFor('contact', (thread) => {
    const firm = getFirm(thread.firmId);
    return {
      channel: 'x_dm',
      situation: firm
        ? `You wrote to the official account of ${firm.name} on X in a private message, and the company answers. You do not know who types there.\nWhat the company is: ${insideOf(firm).split('\n')[0]}`
        : ''
    };
  });
  return [
    onTask('hq.post', ({ firmId, postId }, task) => {
      const post = getFirm(firmId)?.posts.find((p) => p.id === postId);
      if (post?.status === 'scheduled') publish(firmId, postId, task.at);
    })
  ];
};
