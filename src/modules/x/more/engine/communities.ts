import { z } from 'zod';
import { mirror } from '@/mirror';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import {
  accountById,
  accountOfActor,
  bystanderWave,
  castLine,
  isMine,
  myId,
  patchPost,
  personOf,
  peopleKnown,
  pickCast,
  postLine,
  putPosts,
  setBusy,
  setCircles,
  setTrouble,
  storedPost,
  systemNote,
  writtenPost
} from '../../engine';
import { troubleText } from '../../engine/brain-trouble';
import { poisson } from '../../engine/impact';
import { followersAt } from '../../engine/metrics';
import { isOut, posts } from '../../engine/state';
import type { ActResult, StoredPost } from '../../engine';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { FollowerWave } from '../../engine/types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.community.join': { communityId: Id; byId: Id; asking?: boolean };
    'x.community.answer': { communityId: Id; accountId: Id };
  }
}

export interface Community {
  id: Id;
  name: string;
  purpose: string;
  rules: string[];
  bannerUrl?: string;
  /** Who took the picture, when it comes from an archive. */
  credit?: string;
  /** What to look for in the archive, until something hangs. */
  photo?: string;
  /** Hue of the banner while there is no picture. */
  hue: number;
  createdAt: Ms;
  /** Account ids. The first one founded it. */
  mods: Id[];
  access: 'open' | 'approval';
  /** Nameless members; those with a name are in `named`. */
  others: number;
  growth: FollowerWave[];
  named: Record<Id, Ms>;
  /** Accounts of the player in it. */
  mine: Record<Id, Ms>;
  requests: Record<Id, Ms>;
  removed: Id[];
  /** When its members were last given something to say. */
  livelyAt?: Ms;
}
export const communities = createSlice('x.communities', () => ({
  byId: {} as Record<Id, Community>,
  discoveredAt: 0 as Ms
}));
const edit = (id: Id, change: (c: Community) => void): void =>
  communities.set((s) => void (s.byId[id] && change(s.byId[id])));

export const communityOf = (id: Id): Community | undefined => communities.get().byId[id];
export const membersIn = (c: Community, now = clock.now()): number =>
  followersAt(c.others, c.growth, now) + Object.keys(c.named).length + Object.keys(c.mine).length;
export const isMod = (c: Community, accountId = myId()): boolean => !!accountId && c.mods.includes(accountId);
export const inCommunity = (c: Community, accountId = myId()): boolean => !!accountId && !!c.mine[accountId];

export const communityPosts = (id: Id, now = clock.now()): StoredPost[] =>
  Object.values(posts.get().byId)
    .filter((p) => p.communityId === id && !p.replyToId && isOut(p, now))
    .sort((a, b) => b.createdAt - a.createdAt);

/* ----------------------------------------------------- joining ---------------------------------------------------- */

export function joinCommunity(id: Id): ActResult & { waiting?: boolean } {
  const community = communityOf(id);
  const accountId = myId();
  if (!community || !accountId) return { ok: false, message: 'Log in to X to join.' };
  if (community.removed.includes(accountId))
    return { ok: false, message: 'You were removed from this Community.' };
  if (community.access === 'approval') {
    edit(id, (c) => void (c.requests[accountId] = clock.now()));
    schedule(
      'x.community.answer',
      { communityId: id, accountId },
      { in: chaos.float(0.1, 14) * HOUR, key: `x.community:${id}:${accountId}` }
    );
    return { ok: true, waiting: true };
  }
  edit(id, (c) => void (c.mine[accountId] = clock.now()));
  void enlivenCommunity(id);
  return { ok: true };
}
export function leaveCommunity(id: Id): ActResult {
  const community = communityOf(id);
  const accountId = myId();
  if (!community || !accountId) return { ok: false, message: 'This Community doesn’t exist.' };
  if (community.mods[0] === accountId)
    return { ok: false, message: 'You founded this Community. Delete it, or keep running it.' };
  edit(id, (c) => {
    delete c.mine[accountId];
    delete c.requests[accountId];
    c.mods = c.mods.filter((m) => m !== accountId);
  });
  return { ok: true };
}

/** A moderator looks at who is asking: an empty or restricted profile gets nowhere. */
function answerRequest(id: Id, accountId: Id, at: Ms): void {
  const community = communityOf(id);
  const account = accountById(accountId);
  if (!community?.requests[accountId] || !account) return;
  const doubtful = account.suspended || account.locked || (!account.bio && account.posts < 3);
  edit(id, (c) => {
    delete c.requests[accountId];
    if (!doubtful) c.mine[accountId] = at;
  });
  systemNote(
    accountId,
    'system',
    doubtful
      ? `Your request to join ${community.name} was declined. The moderators want to see a filled-in profile first.`
      : `You’re in: the moderators of ${community.name} accepted your request.`,
    undefined,
    at
  );
}

/* ----------------------------------------------------- running one ------------------------------------------------ */

export interface CommunityForm {
  name: string;
  purpose: string;
  rules: string[];
  access: Community['access'];
  bannerUrl?: string;
}
export function createCommunity(form: CommunityForm): Community | string {
  const accountId = myId();
  const account = accountById(accountId);
  if (!accountId || !account) return 'Log in to X first.';
  if (form.name.trim().length < 3) return 'A Community name needs at least 3 characters.';
  if (form.purpose.trim().length < 10) return 'Say in a sentence what this Community is about.';
  if (
    Object.values(communities.get().byId).some((c) => c.name.toLowerCase() === form.name.trim().toLowerCase())
  )
    return 'A Community with this name already exists.';
  const id = String(Math.floor(clock.now() * 700 + chaos.int(0, 699)));
  const now = clock.now();
  const community: Community = {
    ...form,
    name: form.name.trim(),
    purpose: form.purpose.trim(),
    rules: form.rules.map((r) => r.trim()).filter(Boolean),
    id,
    hue: rng(id).int(0, 360),
    createdAt: now,
    mods: [accountId],
    others: 0,
    growth: [],
    named: {},
    mine: { [accountId]: now },
    requests: {},
    removed: []
  };
  communities.set((s) => void (s.byId[id] = community));
  // The first to come are followers the subject speaks to.
  drawIn(community, account.followers * 0.012 + 1.2, 3 * DAY);
  return community;
}
export const updateCommunity = (id: Id, form: Partial<CommunityForm>): void =>
  edit(id, (c) => {
    if (isMod(c)) Object.assign(c, form);
  });
export function deleteCommunity(id: Id): void {
  const community = communityOf(id);
  if (!community || community.mods[0] !== myId()) return;
  communities.set((s) => void delete s.byId[id]);
}
export function removeMember(id: Id, memberId: Id): void {
  edit(id, (c) => {
    delete c.named[memberId];
    c.mods = c.mods.filter((m) => m !== memberId);
    c.removed.push(memberId);
  });
  const community = communityOf(id);
  const account = accountById(memberId);
  if (community && account && getActor(account.actorId ?? account.id))
    noteAbout(
      account.actorId ?? account.id,
      `the player threw them out of the X Community ${community.name}`,
      -15,
      3
    );
}
export const setMod = (id: Id, memberId: Id, on: boolean): void =>
  edit(id, (c) => {
    c.mods = on ? [...new Set([...c.mods, memberId])] : c.mods.filter((m) => m !== memberId);
  });
export function answerMember(id: Id, memberId: Id, accept: boolean): void {
  edit(id, (c) => {
    delete c.requests[memberId];
    if (accept) c.named[memberId] = clock.now();
    else c.removed.push(memberId);
  });
}
/** A moderator takes a post off the Community. It stays the author's, but nobody reads it there. */
export function removeFromCommunity(postId: Id): void {
  const post = storedPost(postId);
  const community = post?.communityId ? communityOf(post.communityId) : undefined;
  if (!post || !community || !isMod(community)) return;
  patchPost(postId, (p) => {
    p.status = 'removed';
    p.statusReason = `Removed by the moderators of ${community.name}.`;
  });
  const actor = personOf(accountById(post.authorId)?.actorId ?? post.authorId);
  if (actor)
    noteAbout(rememberActor(actor).id, `the player removed their post from ${community.name} on X`, -6, 2);
}

/** Some of those who hear about a Community ask to get in: a few by name, the rest as a number. */
function drawIn(community: Community, mean: number, within: Ms, at = clock.now()): void {
  const count = Math.min(5000, poisson(mean, chaos));
  if (!count) return;
  const named = pickCast({
    text: `${community.name} ${community.purpose}`,
    count: Math.min(count, 5),
    exclude: [...Object.keys(community.named), ...community.removed],
    preferFamiliar: true,
    random: chaos
  }).filter((a) => !a.real);
  for (const actor of named)
    schedule(
      'x.community.join',
      { communityId: community.id, byId: accountOfActor(actor).id },
      { at: at + chaos.float(0.02, 1) * within }
    );
  const rest = count - named.length;
  if (rest > 0) edit(community.id, (c) => void c.growth.push({ at, tau: within / 2, amount: rest }));
}

function arrive(communityId: Id, byId: Id, at: Ms, asking = false): void {
  const community = communityOf(communityId);
  const account = accountById(byId);
  if (!community || !account || community.named[byId] || community.removed.includes(byId)) return;
  const [founder] = community.mods;
  if (community.access === 'approval' || asking) {
    if (community.requests[byId]) return;
    edit(communityId, (c) => void (c.requests[byId] = at));
    if (isMine(founder))
      systemNote(founder, 'system', `@${account.handle} asked to join ${community.name}.`, undefined, at);
  } else edit(communityId, (c) => void (c.named[byId] = at));
}

function onJudged(postId: Id, quality: number, finalViews: number): void {
  const post = storedPost(postId);
  const community = post?.communityId ? communityOf(post.communityId) : undefined;
  if (!post || !community) return;
  if (isMod(community, post.authorId)) return drawIn(community, finalViews * 0.004 * quality, 2 * DAY);
  if (quality < 0.15 && chaos.chance(0.3)) {
    patchPost(postId, (p) => {
      p.status = 'removed';
      p.statusReason = `Removed by the moderators of ${community.name}.`;
    });
    systemNote(
      post.authorId,
      'moderation',
      `The moderators of ${community.name} removed your post: it adds nothing to the Community.`,
      postId
    );
  }
}

/* ------------------------------------------------------ the others ------------------------------------------------ */

const DISCOVER_SYSTEM = `You invent the Communities people can find on X. Each has a specific subject and the kind of name its founders would really give it: some plain, some with an in-joke, none generic. Never the name or trademark of a real company, person or existing Community, and never how groups are written elsewhere: no "r/", no "#", no server, no name of a real forum or subreddit.
photo: two or three plain words for the thing in the picture above it, as one would look it up in a photo archive ("tomato seedlings", "night train"), never a person or a brand.
purpose: one sentence, at most 140 characters. rules: two to four short rules its moderators really needed.
size: how many members such a niche would gather, 200 to 400000; most are small.`;

let hanging = false;
/**
 * The pictures above the Communities, from the free archive of Wikimedia Commons, one after the other as it asks its
 * visitors to. When it has had enough of us for now the colours stay, and the next visit goes on from there.
 */
async function hangPictures(): Promise<void> {
  if (hanging) return;
  hanging = true;
  try {
    for (const { id, photo, bannerUrl } of Object.values(communities.get().byId)) {
      if (!photo || bannerUrl) continue;
      const found = await mirror.images(photo, 8).catch(() => []);
      if (!found.length) return;
      const wide = found.find(({ width, height }) => width >= 900 && width > height * 1.15);
      edit(id, (c) => {
        delete c.photo;
        if (!wide) return;
        c.bannerUrl ??= wide.thumbUrl;
        c.credit ??= wide.credit;
      });
    }
  } finally {
    hanging = false;
  }
}

export async function discoverCommunities(topics: string[]): Promise<void> {
  void hangPictures();
  const { byId, discoveredAt } = communities.get();
  const strangers = Object.values(byId).filter((c) => !c.mods.some(isMine)).length;
  if (strangers >= 8 && clock.now() - discoveredAt < 7 * DAY) return;
  if (strangers >= 40) return;
  setBusy('communities', true);
  setTrouble('communities');
  try {
    const { communities: found } = await brain.json({
      task: 'x.communities',
      lane: 'live',
      system: DISCOVER_SYSTEM,
      prompt: `The person looking around likes: ${topics.join(', ') || 'a bit of everything'}.\nWrite 8 Communities; about five near their interests, three far from them.${
        strangers
          ? `\nThese exist already: ${Object.values(byId)
              .map((c) => c.name)
              .join(', ')}`
          : ''
      }`,
      schema: z.object({
        communities: z
          .array(
            z.object({
              name: z.string(),
              purpose: z.string(),
              rules: z.array(z.string()),
              size: z.number(),
              photo: z.string(),
              approval: z.boolean().describe('true when people have to ask; one in four')
            })
          )
          .describe('8 entries')
      }),
      maxTokens: 3500
    });
    await peopleKnown();
    const now = clock.now();
    communities.set((s) => {
      s.discoveredAt = now;
      for (const one of found.slice(0, 10)) {
        const name = one.name
          .trim()
          .replace(/^(r\/|#)/i, '')
          .slice(0, 30);
        if (!name || Object.values(s.byId).some((c) => c.name.toLowerCase() === name.toLowerCase())) continue;
        const id = String(Math.floor(now * 700 + chaos.int(0, 699_999)));
        const people = pickCast({ text: `${name} ${one.purpose}`, count: 14, random: chaos }).filter(
          (a) => !a.real
        );
        const since = now - chaos.float(60, 1100) * DAY;
        const named = Object.fromEntries(
          people.map((a) => [accountOfActor(a).id, chaos.float(since, now)] as const)
        );
        s.byId[id] = {
          id,
          name,
          purpose: one.purpose.trim().slice(0, 160),
          rules: one.rules
            .map((r) => r.trim())
            .filter(Boolean)
            .slice(0, 5),
          hue: chaos.int(0, 360),
          photo: one.photo.trim(),
          createdAt: since,
          mods: Object.keys(named).slice(0, 2),
          access: one.approval ? 'approval' : 'open',
          others: Math.round(clamp(one.size, 60, 400_000) * chaos.float(0.8, 1.2)),
          growth: [],
          named,
          mine: {},
          requests: {},
          removed: []
        };
      }
    });
    void hangPictures();
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    setTrouble('communities', troubleText(error));
  } finally {
    setBusy('communities', false);
  }
}

const TALK_SYSTEM = `You write what members of a Community on X post there. Everybody writes like themselves, about the subject of the Community and with the knowledge of someone who is really into it: a problem they are stuck on, something they made, a question, an argument, a dry joke. Different lengths, no hashtags, no greetings, no summaries.
kind "post" stands alone; "reply" answers the numbered post in target. Respect the rules of the Community, mostly.
Do not invent facts about real people or companies.
appeal: 0 to 10, most are 2 to 4.`;

/** What the members have been talking about since somebody last looked. One call, at most every 45 minutes. */
export async function enlivenCommunity(id: Id): Promise<void> {
  const community = communityOf(id);
  const now = clock.now();
  if (!community || now - (community.livelyAt ?? 0) < 45 * MINUTE) return;
  const people = Object.keys(community.named)
    .map((memberId) => personOf(accountById(memberId)?.actorId ?? memberId))
    .filter((a): a is Actor => !!a?.simulatable);
  if (!people.length || !brainAvailable('live')) return;
  const key = `community:${id}`;
  edit(id, (c) => void (c.livelyAt = now));
  setBusy(key, true);
  setTrouble(key);
  try {
    const gap = community.livelyAt ? now - community.livelyAt : 20 * HOUR;
    const count = Math.min(people.length, gap > 6 * HOUR ? 6 : 3);
    const recent = communityPosts(id, now).slice(0, 6);
    const cast = new Map(chaos.sample(people, count + 3).map((a) => [accountOfActor(a).handle, a] as const));
    const { posts: written } = await brain.json({
      task: 'x.community',
      lane: 'live',
      system: TALK_SYSTEM,
      prompt: `${worldBrief({ news: 3 })}\n<community name="${community.name}">\n${community.purpose}\nRules: ${community.rules.join(' / ')}\n</community>\n<recent>\n${recent.map((p, i) => `${i + 1}. ${postLine(p, { limit: 300 })}`).join('\n') || '(nothing yet)'}\n</recent>\n<members>\n${[...cast].map(([handle, a]) => castLine(a, handle)).join('\n')}\n</members>\nWrite ${count} entries by different members.`,
      schema: z.object({
        posts: z
          .array(
            z.object({
              by: z.enum([...cast.keys()] as [string, ...string[]]),
              kind: z.enum(['post', 'reply']),
              target: z.number(),
              text: z.string(),
              appeal: z.number()
            })
          )
          .describe(`${count} entries`)
      }),
      maxTokens: 2500
    });
    const out: StoredPost[] = [];
    const readers = membersIn(community) * 0.15;
    for (const [i, entry] of written.slice(0, count + 1).entries()) {
      const actor = cast.get(entry.by);
      if (!actor || !entry.text.trim()) continue;
      const target = entry.kind === 'reply' ? recent[Math.round(entry.target) - 1] : undefined;
      const at = Math.max(
        now - Math.min(gap, 20 * HOUR) * (1 - (i + chaos.float(0.2, 0.9)) / written.length),
        target ? target.createdAt + 30 * SECOND : 0
      );
      const post = writtenPost({
        author: accountOfActor(rememberActor(getActor(actor.id) ?? actor)),
        text: entry.text,
        at,
        replyTo: target
      });
      post.communityId = id;
      post.waves = [
        bystanderWave({
          actor: { reach: readers },
          appeal: clamp(entry.appeal / 10, 0, 1),
          at,
          crowd: target ? readers : 0,
          seed: post.id
        })
      ];
      out.push(post);
      if (target && isMine(target.authorId))
        schedule(
          'x.arrive',
          { accountId: target.authorId, postId: post.id, kind: 'reply' },
          { at: Math.max(at, now) }
        );
    }
    putPosts(out);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    edit(id, (c) => void (c.livelyAt = community.livelyAt));
    setTrouble(key, troubleText(error));
  } finally {
    setBusy(key, false);
  }
}

export function startCommunities(): Unsubscribe[] {
  setCircles((id) => {
    const community = communityOf(id);
    return (
      community && {
        ids: Object.keys(community.named),
        size: membersIn(community),
        name: community.name,
        joined: !!community.mine[myId() ?? '']
      }
    );
  });
  return [
    onTask('x.community.join', ({ communityId, byId, asking }, task) =>
      arrive(communityId, byId, task.at, asking)
    ),
    onTask('x.community.answer', ({ communityId, accountId }, task) =>
      answerRequest(communityId, accountId, task.at)
    ),
    bus.on('x.judged', ({ postId, quality, finalViews }) => onJudged(postId, quality, finalViews))
  ];
}
