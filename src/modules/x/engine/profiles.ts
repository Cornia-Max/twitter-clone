import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { isOnline } from '@/os/connection';
import { getActor, rememberActor } from '@/world/actors';
import { actorOfAccount, isUnread, localAccount, patchAccount } from './accounts';
import { troubleText } from './brain-trouble';
import { castLine } from './population';
import { bystanderWave, postsBy, putPosts, writtenPost } from './posts';
import { life, setBusy, setTrouble } from './state';
import { findOnX, lookup } from './sync';
import type { Id, Ms } from '@/contracts/common';
import type { StoredAccount } from './types';

const PROFILE_SYSTEM = `You fill in the X profile of one ordinary, fictional person: the bio they wrote themselves and some of the things they posted lately.
Bio: what this person would really put there, up to 160 characters, often just a few words; can be a joke, a list, a quote, or an empty string.
Posts: their own daily life, work, interests and opinions, in their voice, no two alike. Do not make up news or facts about real people and companies.
daysAgo: 0 to 40, how long ago each was posted. appeal: 0 to 10, mostly 1 to 4.`;

const Profile = z.object({
  bio: z.string(),
  posts: z
    .array(z.object({ text: z.string(), daysAgo: z.number(), appeal: z.number() }))
    .describe('6 to 9 posts')
});

const running = new Set<string>();
/** When somebody's posts were last asked for, in this session. */
const askedAt = new Map<Id, Ms>();

/** Opening a profile: real ones are mirrored, regulars of this world get their bio and older posts written once. */
export async function openProfile(handle: string, retry = false): Promise<StoredAccount | null> {
  const key = `profile:${handle.toLowerCase()}`;
  if (running.has(key)) return null;
  running.add(key);
  setBusy(key, true);
  setTrouble(key);
  try {
    // Whoever was open before is still there without a line; nobody new comes in.
    if (!isOnline()) {
      const before = localAccount(handle);
      if (before && !isUnread(before)) return before;
      setTrouble(key, 'Something went wrong. Check your connection and try again.');
      return null;
    }
    const account =
      localAccount(handle)?.provenance === 'fictional'
        ? localAccount(handle)
        : retry
          ? (await findOnX(handle)).account
          : await lookup(handle);
    // Known by name only: without an answer from X nobody can say what they post.
    if (!account || isUnread(account)) {
      const absent = !/^\w{1,15}$/.test(handle) || life.get().missing[handle.toLowerCase()];
      if (!absent) setTrouble(key, 'This profile can’t be reached right now.');
      return null;
    }
    if (account.provenance === 'fictional' && isBlank(account)) await fleshOut(account);
    return account;
  } catch (error) {
    setTrouble(key, troubleText(error));
    return null;
  } finally {
    running.delete(key);
    setBusy(key, false);
  }
}

/** Never written, or everything written was cleared away since. */
const isBlank = ({ id, fleshedOut }: StoredAccount): boolean =>
  !fleshedOut || (!postsBy(id).length && clock.now() - (askedAt.get(id) ?? 0) > DAY);

async function fleshOut(account: StoredAccount): Promise<void> {
  const actor = actorOfAccount(account);
  if (!actor) return;
  const known = postsBy(account.id).slice(0, 5);
  const settled = (): void => {
    askedAt.set(account.id, clock.now());
    patchAccount(account.id, (a) => void (a.fleshedOut = true));
  };
  const request = {
    task: 'x.profile',
    lane: 'live',
    system: PROFILE_SYSTEM,
    prompt: `Today is ${new Date(clock.now()).toDateString()}.\n<person>\n${castLine(actor, account.handle)}; name on X: ${account.name}\n</person>\n<already_posted>\n${known.map((p) => `- ${p.text}`).join('\n') || '-'}\n</already_posted>`,
    schema: Profile,
    maxTokens: 3000
  } as const;
  const profile = await brain.json(request).catch((error: unknown) => {
    // The same question would be refused, and paid for, again.
    if (error instanceof BrainError && error.problem === 'refused') settled();
    throw error;
  });
  settled();
  const now = clock.now();
  const bio = (account.bio || profile.bio).trim().slice(0, 160);
  patchAccount(account.id, (a) => void (a.bio = bio));
  if (getActor(actor.id)) rememberActor({ ...actor, bio });
  putPosts(
    profile.posts.slice(0, 10).map(({ text, daysAgo, appeal }) => {
      const at = Math.max(account.joinedAt, now - (clamp(daysAgo, 0, 60) + chaos.float(0.05, 0.95)) * DAY);
      const post = writtenPost({ author: account, text, at });
      post.waves = [bystanderWave({ actor, appeal: clamp(appeal / 10, 0, 1), at, seed: post.id })];
      return post;
    })
  );
}
