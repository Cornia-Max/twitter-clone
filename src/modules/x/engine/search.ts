import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { worldBrief } from '@/world/brief';
import { secrets } from '@/world/settings';
import { accountOfActor, viewAccount } from './accounts';
import { troubleText } from './brain-trouble';
import { officialsMeant, searchCatalogue } from './catalogue';
import { metricsAt } from './metrics';
import { allPeople, castLine, peopleKnown, pickCast } from './population';
import {
  bystanderWave,
  fetchPost,
  importPosts,
  parseStatusUrl,
  postLine,
  putPosts,
  writtenPost
} from './posts';
import { matches, parseQuery } from './query';
import { accounts, isOut, posts, relationsOf, searches, setBusy, setTrouble, myId } from './state';
import { isMisspelt } from './spelling';
import { lookup } from './sync';
import type { Id } from '@/contracts/common';
import type { ParsedQuery } from './query';
import type { StoredAccount, StoredPost, XSearchTab } from './types';

export const searchKey = (query: string): string => query.trim().toLowerCase().replace(/\s+/g, ' ');

/** People and organisations whose name or handle fits, best known first. For the results page and the type-ahead. */
export function matchAccounts(query: string, limit = 20): StoredAccount[] {
  const wanted = searchKey(query).replace(/^@/, '');
  if (!wanted) return [];
  const own = relationsOf(myId());
  const governing = officialsMeant(query).map(({ handle }) => handle.toLowerCase());
  return Object.values(accounts.get().byId)
    .map((account) => {
      const [name, handle] = [account.name.toLowerCase(), account.handle.toLowerCase()];
      const fit =
        handle === wanted || name === wanted
          ? 4
          : handle.startsWith(wanted) || name.startsWith(wanted)
            ? 2.5
            : ` ${name}`.includes(` ${wanted}`)
              ? 2
              : wanted.length > 2 && (name.includes(wanted) || handle.includes(wanted))
                ? 1
                : account.followers > 5000 && (isMisspelt(wanted, name) || isMisspelt(wanted, handle))
                  ? 0.8
                  : wanted.length > 3 && account.bio.toLowerCase().includes(wanted)
                    ? 0.4
                    : 0;
      return {
        account,
        score: governing.includes(handle)
          ? 40 - governing.indexOf(handle)
          : fit && fit * 2 + Math.log10(account.followers + 1) * 0.6 + (own.following[account.id] ? 2 : 0)
      };
    })
    .filter(({ account, score }) => score > 0 && !own.blocked[account.id])
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ account }) => viewAccount(account));
}

/** The name somebody meant and did not spell right. `undefined` when there is something by what they typed. */
export function spelledRight(query: string): string | undefined {
  const { words, plain } = parseQuery(query);
  // With an operator, a tag or quotes somebody knows what they are looking for.
  if (!words.length || words.join(' ') !== searchKey(query) || words.length > 3) return undefined;
  // A short one is easily another word altogether: "ample". The account then only stands among the people.
  if (plain.length < 6) return undefined;
  // Nearly every misspelling is also the name of some account that nobody has heard of.
  const { following } = relationsOf(myId());
  const isThere = Object.values(accounts.get().byId).some(
    ({ id, name, handle, followers, provenance }) =>
      (provenance !== 'mirrored' || followers > 2000 || following[id]) &&
      [name, handle].some((one) => ` ${one.toLowerCase()}`.includes(` ${plain}`))
  );
  if (isThere) return undefined;
  const [best] = searchCatalogue(plain, 1);
  return best && [best.name, best.handle].some((one) => isMisspelt(plain, one)) ? best.name : undefined;
}

const searchable = (post: StoredPost): Parameters<typeof matches>[1] => {
  const { byId } = accounts.get();
  const author = byId[post.authorId];
  const parent = posts.get().byId[post.replyToId ?? ''];
  const { likes, reposts } = metricsAt(post.metrics, post.waves, clock.now());
  return {
    text: `${post.text} ${post.card?.title ?? ''}`,
    handle: author?.handle ?? '',
    replyToHandle: byId[parent?.authorId ?? '']?.handle,
    createdAt: post.createdAt,
    likes,
    reposts,
    mediaKinds: post.media.map(({ kind }) => kind),
    hasLink: !!post.card || /https?:\/\//.test(post.text),
    isReply: !!post.replyToId,
    verified: !!author && author.verified !== 'none'
  };
};

/** Everything known that answers a query, in the order of the chosen tab. */
export function searchPosts(query: string, tab: XSearchTab, limit = 60): Id[] {
  const q = parseQuery(query);
  const now = clock.now();
  const { blocked } = relationsOf(myId());
  const found = searches.get().cache[searchKey(query)];
  const extra = new Set(found?.postIds);
  const hits = Object.values(posts.get().byId).filter(
    (post) =>
      isOut(post, now) &&
      !post.repostOfId &&
      post.status === 'live' &&
      !blocked[post.authorId] &&
      (tab !== 'media' || post.media.length > 0) &&
      (extra.has(post.id) || matches(q, searchable(post)))
  );
  const score = (post: StoredPost): number => {
    if (tab === 'latest') return post.createdAt;
    const { likes, reposts } = metricsAt(post.metrics, post.waves, now);
    return Math.log10(1 + likes + 2 * reposts) + 3 / (1 + (now - post.createdAt) / DAY);
  };
  return hits
    .map((post) => ({ id: post.id, value: score(post) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map(({ id }) => id);
}

const SEARCH_SYSTEM = `Someone searches X. You write what regular, fictional people have posted about that subject in the last days.
Only subjects ordinary people would post about: opinions, questions, jokes, experiences, small arguments. If the query is about a real person or company, people react to what is publicly known and in the lines you are given; they never report new facts, numbers, scandals or quotes.
Every post is about what was searched for. Whoever searches types in small letters and in any order; the people here never saw that: they name the thing the way they themselves would in the middle of their sentence, a name spelled as it is spelled, in their own grammar, and not twice. Different angles, lengths and moods. hoursAgo: 0 to 96. appeal: 0 to 10, mostly 1 to 5.`;

/**
 * Looks further than what is already here: the exact handle, names in the catalogue, X pages found on the web, the
 * official API when there is a token, and one round of posts by people of this world. Once per query, then cached.
 */
export async function runSearch(query: string): Promise<void> {
  const key = searchKey(query);
  if (!key) return;
  const cached = searches.get().cache[key];
  const now = clock.now();
  if (cached && now - cached.at < 30 * MINUTE && cached.written) return;
  const busy = `search:${key}`;
  setBusy(busy, true);
  setTrouble(busy);
  const q = parseQuery(query);
  // What is found first stands there first.
  const add = (found: { accountIds?: Id[]; postIds?: Id[]; written?: boolean }): void =>
    searches.set((s) => {
      const { accountIds = [], postIds = [], written = false } = s.cache[key] ?? {};
      s.cache[key] = {
        at: now,
        accountIds: found.accountIds ?? accountIds,
        postIds: [...new Set([...postIds, ...(found.postIds ?? [])])],
        written: found.written ?? written
      };
    });
  try {
    const outcome = await Promise.allSettled([
      findPeople(q).then((accountIds) => add({ accountIds })),
      findRealPosts(query, q).then((postIds) => add({ postIds })),
      cached?.written ? Promise.resolve(cached.postIds) : writeResults(query, q)
    ]);
    const written = outcome[2];
    // The same question would be refused, and paid for, again.
    const refused =
      written.status === 'rejected' &&
      written.reason instanceof BrainError &&
      written.reason.problem === 'refused';
    add({
      postIds: written.status === 'fulfilled' ? written.value : [],
      written: written.status === 'fulfilled' || refused
    });
    if (written.status === 'rejected') setTrouble(busy, troubleText(written.reason));
  } finally {
    setBusy(busy, false);
  }
}

async function findPeople(q: ParsedQuery): Promise<Id[]> {
  const name = q.from ?? q.mentioning ?? q.plain;
  const handles = new Set<string>(searchCatalogue(name, 5).map(({ handle }) => handle.toLowerCase()));
  const squeezed = name.replace(/\s+/g, '');
  if (/^\w{2,15}$/.test(squeezed)) handles.add(squeezed.toLowerCase());
  if (handles.size < 5 && !q.from) {
    const results = await mirror.webSearch(`site:x.com ${name}`);
    for (const { url } of results) {
      const handle = /(?:twitter|x)\.com\/(\w{1,15})(?:[/?]|$)/.exec(url)?.[1]?.toLowerCase();
      if (handle && !['i', 'home', 'search', 'hashtag', 'explore', 'intent', 'share'].includes(handle))
        handles.add(handle);
      if (handles.size >= 8) break;
    }
  }
  const found = await Promise.all([...handles].slice(0, 8).map((handle) => lookup(handle, HOUR)));
  return found.filter((a): a is StoredAccount => !!a).map(({ id }) => id);
}

async function findRealPosts(query: string, q: ParsedQuery): Promise<Id[]> {
  if (secrets.get().xBearerToken) return importPosts(await mirror.xSearch(query));
  if (!q.plain) return [];
  const results = await mirror.webSearch(`site:x.com ${q.plain}`);
  const links = results.map(({ url }) => parseStatusUrl(url)).filter((l) => l !== null);
  const found = await Promise.all(links.slice(0, 6).map(({ id, handle }) => fetchPost(id, handle)));
  return found.filter((p): p is StoredPost => !!p).map(({ id }) => id);
}

async function writeResults(query: string, q: ParsedQuery): Promise<Id[]> {
  // "from:nasa" and bare handles are answered by the real thing.
  if (q.from || q.to || !q.plain || (q.mentioning && !q.words.length)) return [];
  if (/^\w{4,15}$/.test(q.plain) && searchCatalogue(q.plain, 1)[0]?.handle.toLowerCase() === q.plain)
    return [];
  const [news] = await Promise.all([mirror.news({ query: q.plain, limit: 5 }), peopleKnown()]);
  const cast = pickCast({ text: q.plain, count: 10, random: chaos });
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const known = searchPosts(query, 'top', 5).map((id) => posts.get().byId[id]);
  const Results = z.object({
    posts: z
      .array(
        z.object({
          by: z.enum([...people.keys()] as [string, ...string[]]),
          text: z.string(),
          hoursAgo: z.number(),
          appeal: z.number()
        })
      )
      .describe('6 to 8 posts')
  });
  const answer = await brain.json({
    task: 'x.search',
    lane: 'live',
    system: SEARCH_SYSTEM,
    prompt: `${worldBrief({ news: 5 })}
<query>${query.slice(0, 200)}</query>
<news>
${news.map(({ title, source }) => `- ${title} (${source})`).join('\n') || '- none'}
</news>
<already_there>
${known.map((p) => `- ${postLine(p, { limit: 180 })}`).join('\n') || '-'}
</already_there>
<cast>
${[...people].map(([handle, actor]) => castLine(actor, handle)).join('\n')}
</cast>`,
    schema: Results
  });
  const now = clock.now();
  const written = answer.posts.slice(0, 12).flatMap(({ by, text, hoursAgo, appeal }) => {
    const actor = people.get(by);
    if (!actor || !text.trim()) return [];
    const at = now - clamp(hoursAgo + chaos.next(), 0.05, 100) * HOUR;
    const post = writtenPost({ author: accountOfActor(actor), text, at });
    post.waves = [bystanderWave({ actor, appeal: clamp(appeal / 10, 0, 1), at, seed: post.id })];
    return [post];
  });
  putPosts(written);
  return written.map(({ id }) => id);
}

export function rememberSearch(query: string): void {
  const text = query.trim();
  if (text) searches.set((s) => void (s.recent = [text, ...s.recent.filter((q) => q !== text)].slice(0, 12)));
}
export const forgetSearch = (query?: string): void =>
  searches.set((s) => void (s.recent = query ? s.recent.filter((q) => q !== query) : []));

/** Suggestions while typing, without asking anybody: known accounts, then catalogue names to look up. */
export function suggest(query: string, limit = 8): { accounts: StoredAccount[]; handles: string[] } {
  const known = matchAccounts(query, limit);
  const have = new Set(known.map(({ handle }) => handle.toLowerCase()));
  const wanted = searchKey(query).replace(/^@/, '');
  const regulars =
    wanted.length > 2 && known.length < limit
      ? allPeople()
          .filter(
            (p) =>
              (p.handles.x?.toLowerCase().startsWith(wanted) || p.name.toLowerCase().startsWith(wanted)) &&
              !have.has(p.handles.x?.toLowerCase() ?? '')
          )
          .slice(0, 3)
          .map((p) => p.handles.x as string)
      : [];
  return {
    accounts: known,
    handles: [
      ...searchCatalogue(query, 5)
        .map(({ handle }) => handle)
        .filter((handle) => !have.has(handle.toLowerCase())),
      ...regulars
    ]
  };
}
