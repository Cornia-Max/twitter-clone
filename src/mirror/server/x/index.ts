import { MirrorError } from '../guard';
import { Lru } from '../limits';
import { linkMetas } from '../meta';
import { getJson, request, requestOk } from '../http';
import { Provisional } from '../routes';
import {
  answeredIn,
  fillParts,
  mergeProfiles,
  missingParts,
  ownerIn,
  postFromFx,
  postFromVx,
  profileFromFx,
  profileFromSyndication,
  profileFromVx,
  timelineFromFx
} from './embed';
import { officialPost, officialProfile, officialSearch } from './official';
import type { FxStatus, FxUser, VxUser } from './embed';
import type { MirrorXPage, MirrorXPost, MirrorXProfile } from '@/contracts/mirror';

export const VX = 'https://api.vxtwitter.com';
const FX = 'https://api.fxtwitter.com/2';

export const settled = async <T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> =>
  promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error })
  );

/** Resolves with undefined when the promise takes longer than `ms`. */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(resolve, ms, undefined))]);

export async function fxProfile(handle: string): Promise<MirrorXProfile | null> {
  const response = await request(`${FX}/profile/${handle}`, { accept: 'application/json', redirects: 0 });
  if (response.status === 404) return null;
  if (response.status !== 200) throw new MirrorError('status', 'Profile source failed', response.status);
  return profileFromFx(response.json<{ user?: FxUser }>().user ?? {});
}

/**
 * What each source last said about an account. The sources are throttled now and then, and a profile should not lose
 * its check mark, its banner or its link cards because one of them had a bad minute.
 */
const heard = new Lru<MirrorXProfile>(400);
export function recall(
  source: 'fx' | 'syndication',
  handle: string,
  profile: MirrorXProfile | null | undefined
): MirrorXProfile | undefined {
  const key = `${source}|${handle.toLowerCase()}`;
  if (profile) heard.set(key, profile, 6 * 3_600_000);
  return profile ?? heard.get(key);
}

/** In a bad hour this source says of everybody that they do not exist. Their posts still name them in full. */
export async function fxAuthor(handle: string): Promise<MirrorXProfile | null> {
  const { results = [] } = await getJson<{ results?: FxStatus[] }>(
    `${FX}/profile/${handle}/statuses?count=5&with_replies=1`,
    { redirects: 0 }
  );
  return recall('fx', handle, ownerIn(results, handle)) ?? null;
}

/** When it is busy, this source says that somebody's posts do not exist. Often they do again a moment later. */
async function again<T>(run: () => Promise<T>): Promise<T> {
  for (const pause of [1500, 4000])
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof MirrorError) || !error.status || error.status === 429) throw error;
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  return run();
}

/** Marks a cursor that belongs to the timeline with replies. */
const WITH_REPLIES = 'r:';

/** Our cursors also say how old the last post was: X's own do not, and a repost has no time of its own. */
function readCursor(cursor: string): { replies: boolean; before?: number; from: string } {
  const [, replies, before, from] = /^(r:)?(?:(\d{13})\.)?(.*)$/.exec(cursor) ?? [];
  return { replies: !!replies, before: before ? Number(before) : undefined, from: from ?? '' };
}

/** A page of an account's timeline: posts and reposts, everything with its replies, or only posts with pictures. */
export async function xPosts(handle: string, kind = 'posts', cursor = ''): Promise<MirrorXPage> {
  const { replies: onReplies, before, from } = readCursor(cursor);
  const load = async (replies: boolean): Promise<MirrorXPage> => {
    const query = new URLSearchParams({
      count: '20',
      ...(from && { cursor: from }),
      ...(replies && { with_replies: '1' })
    });
    const path = kind === 'media' ? 'media' : 'statuses';
    const { results = [], cursor: more } = await getJson<{
      results?: FxStatus[];
      cursor?: { bottom?: string | null } | null;
    }>(`${FX}/profile/${handle}/${path}?${query}`, { redirects: 0 });
    recall('fx', handle, ownerIn(results, handle));
    const posts = timelineFromFx(results, handle, before);
    // The last page names itself as the next one.
    const next = results.length && more?.bottom && more.bottom !== from ? more.bottom : undefined;
    const last = posts.at(-1)?.createdAt ?? before;
    const parents = kind === 'replies' ? answeredIn(results, handle) : [];
    return {
      posts:
        kind === 'replies' || !replies
          ? posts
          : posts.filter((post) => (post.replyToHandle ?? handle).toLowerCase() === handle.toLowerCase()),
      ...(parents.length && { parents }),
      cursor: next && `${replies ? WITH_REPLIES : ''}${last ? `${last}.` : ''}${next}`
    };
  };
  const withReplies = kind === 'replies' || onReplies;
  // Whoever scrolls down has something to read while they wait.
  if (cursor || kind !== 'posts') return again(() => load(kind !== 'media' && withReplies));
  // The two timelines come from different places there, and one of them has a bad hour now and then.
  return load(false).catch(() => load(true));
}

/** The second source answers 404 for a missing account, and with a web page instead of data for a missing post. */
export const denies = ({ value, error }: { value?: unknown; error?: unknown }): boolean =>
  value === null || error instanceof SyntaxError || (error instanceof MirrorError && error.status === 404);

export async function embedPost(id: string, handle = 'i'): Promise<MirrorXPost | null> {
  const first = await settled(request(`${FX}/status/${id}`, { accept: 'application/json', redirects: 0 }));
  if (first.value?.status === 200) {
    const post = postFromFx(first.value.json<{ status?: FxStatus }>().status ?? {});
    if (post) return post;
  }
  const second = await settled(
    getJson<Parameters<typeof postFromVx>[0]>(`${VX}/${handle}/status/${id}`, { redirects: 0 }).then(
      postFromVx
    )
  );
  if (second.value) return second.value;
  // One source alone is sometimes wrong about something not existing; two are not.
  if (first.value?.status === 404 && denies(second)) return null;
  throw second.error ?? new MirrorError('unreachable', 'No post source answered');
}

const expanded = new Lru<string>(1000);

/** X shows where a t.co link leads, not the t.co link. Only some sources say it, so ask for the ones left in a bio. */
export async function expandLinks(text: string): Promise<string> {
  const links = [...new Set(text.match(/https?:\/\/t\.co\/\w+/g))].slice(0, 4);
  const targets = await Promise.all(
    links.map(async (link) => {
      const known = expanded.get(link);
      if (known) return [link, known] as const;
      const answer = await within(settled(request(link, { redirects: 0, timeoutMs: 3000 })), 1500);
      const target = answer?.value?.headers.location;
      if (!target || !/^https?:\/\//.test(target)) return [link, link] as const;
      expanded.set(link, target, 7 * 86_400_000);
      return [link, target] as const;
    })
  );
  return targets.reduce((out, [link, target]) => out.replaceAll(link, () => target), text);
}

async function embedProfile(handle: string): Promise<MirrorXProfile | Provisional | null> {
  const fx = settled(fxProfile(handle));
  const timeline = settled(xPosts(handle));
  const vx = settled(
    getJson<VxUser>(`${VX}/${handle}?with_tweets=true`, { redirects: 0 }).then(profileFromVx)
  );
  const syndication = settled(
    requestOk(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}`, {
      timeoutMs: 5000
    }).then((response) => profileFromSyndication(response.text()))
  );
  const [fromFx, page] = await Promise.all([fx, timeline]);
  const posts = page.value?.posts ?? [];
  // The timeline has it all. The others are only waited for when it did not come.
  const fromVx: Awaited<typeof vx> = (await (posts.length ? within(vx, 300) : vx)) ?? {};
  const fromSyndication = await within(
    syndication,
    posts.length ? 300 : fromVx.value?.latest.length ? 1200 : 5000
  );
  // The first source says 404 to big accounts too when it is busy, so it is only believed when another one agrees.
  if (
    fromFx.value === null &&
    !posts.length &&
    !fromVx.value &&
    (denies(fromVx) || fromSyndication?.value === null)
  )
    return null;
  const detailed = recall('fx', handle, fromFx.value);
  const profile = mergeProfiles({
    fx: detailed,
    vx: fromVx.value,
    syndication: recall('syndication', handle, fromSyndication?.value),
    timeline: posts
  });
  if (!profile)
    throw fromFx.error ?? fromVx.error ?? new MirrorError('unreachable', 'No profile source answered');
  // Quoted and reposted posts make a timeline readable: get the newest few, but never make the player wait for them.
  const parts = new Map<string, MirrorXPost>();
  const [metas, bio] = await Promise.all([
    linkMetas(
      profile.latest.flatMap((post) => (post.card && !post.card.title ? post.card.url : [])).slice(0, 10),
      2000
    ),
    expandLinks(profile.bio),
    within(
      Promise.all(
        missingParts(profile.latest)
          .slice(0, 8)
          .map(async (id) => {
            const post = await embedPost(id).catch(() => null);
            if (post) parts.set(id, post);
          })
      ),
      2500
    )
  ]);
  const latest = profile.latest.map((post) =>
    post.card && !post.card.title
      ? { ...post, card: { ...post.card, ...metas.get(post.card.url), imageUrl: post.card.imageUrl } }
      : post
  );
  const than = posts.at(-1)?.createdAt;
  const whole: MirrorXProfile = {
    ...profile,
    bio,
    latest: fillParts(latest, new Map(parts)),
    ...(than && page.value?.cursor && { older: { cursor: page.value.cursor, than } })
  };
  // Somebody who has posts, and none of them came, or whose banner nobody could tell: good for a moment only.
  const complete = (whole.latest.length || !whole.posts || whole.protected) && (detailed || whole.bannerUrl);
  return complete ? whole : new Provisional(whole);
}

/** Official API first when the player has a token; the public embed sources otherwise and as a fallback. */
export async function xProfile(handle: string, token?: string): Promise<MirrorXProfile | Provisional | null> {
  if (token) {
    const official = await officialProfile(handle, token).catch(() => null);
    if (official) return official;
  }
  return embedProfile(handle);
}

export async function xPost(id: string, handle?: string, token?: string): Promise<MirrorXPost | null> {
  if (token) {
    const official = await officialPost(id, token).catch(() => null);
    if (official) return official;
  }
  return embedPost(id, handle);
}

export const xSearch = (query: string, token?: string): Promise<MirrorXPost[]> =>
  token ? officialSearch(query, token) : Promise.resolve([]);

export async function xReplies(id: string, token?: string): Promise<MirrorXPost[]> {
  if (token) {
    const official = await officialSearch(`conversation_id:${id} is:reply`, token).catch(() => []);
    if (official.length) return official;
  }
  const { replies = [] } = await getJson<{ replies?: FxStatus[] }>(`${FX}/conversation/${id}`, {
    redirects: 0
  });
  return replies.flatMap((reply) => postFromFx(reply) ?? []);
}
