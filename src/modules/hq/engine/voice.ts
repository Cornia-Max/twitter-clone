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
import type { NewXPost, XAccount, XPost } from '@/contracts/social';
import type { Firm, FirmPost, Thread } from './state';

/** The company's own account on X: what it says, and who writes to it. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'hq.post': { firmId: Id; postId: Id };
  }
}

export const LONGEST = 280;

/**
 * Its account on X. A bought company brings the one it has. A founded one has none until the player opens it on X and
 * names it here.
 */
export function xAccountOf(firm: Firm): XAccount | undefined {
  const social = tryService('social');
  const mine = social?.companyAccount(mindOf(firm));
  if (mine || firm.kind === 'own') return mine;
  const handle = getActor(mindOf(firm))?.handles.x;
  return handle ? social?.account(handle) : undefined;
}
export const handleOf = (firm: Firm): string | undefined =>
  xAccountOf(firm)?.handle ?? (firm.kind === 'held' ? getActor(mindOf(firm))?.handles.x : undefined);

/** Says something as the company. People who run a company post from its account; X may refuse, in its own words. */
function say(firm: Firm, input: NewXPost, importance: number, at?: Ms): { post?: XPost; why?: string } {
  const social = tryService('social');
  const account = social?.companyAccount(mindOf(firm));
  try {
    if (social && account) return { post: social.createPost(input, account.id, at) };
    // Its real profile could not be read yet. The company speaks all the same.
    if (firm.kind === 'held')
      return { post: social?.postAs({ ...input, actorId: companyActorId(firm), importance, at }) };
    return { why: `${firm.name} has no account on X yet.` };
  } catch (error) {
    return { why: error instanceof Error ? error.message : undefined };
  }
}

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
  const { post, why } = say(firm, { text: draft.text, media: draft.media }, 0.4, at);
  edit(firmId, (f) => {
    const p = f.posts.find((one) => one.id === id);
    if (p)
      Object.assign(p, post ? { status: 'posted', postId: post.id, sendAt: at } : { status: 'failed', why });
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

/** What people write to it on X. */
export function mentionsFor(firm: Firm): XPost[] {
  const account = xAccountOf(firm);
  return account ? (tryService('social')?.mentionsOf(account.id) ?? []) : [];
}

/** Answers a post as the company. */
export const replyAs = (firm: Firm, post: XPost, text: string): { post?: XPost; why?: string } =>
  runs(firm.id) && text.trim() ? say(firm, { text: text.trim(), replyToId: post.id }, 0.2) : {};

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
