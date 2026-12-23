import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { mirror } from '@/mirror';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { asksForProof } from '@/world/doubt';
import { fansAmong } from '@/world/fame';
import { comeUnder, ledBy, standMark } from '@/world/fans';
import { activeEmployees, currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { findOrg, orgActor, orgOf, orgsIn } from '@/world/orgs';
import { inWords, look, saidWithout, shown } from '@/world/pictures';
import { playerName, withoutRole } from '@/world/player';
import { profileFor } from './folk';
import { followersGrow, followersOfPage, ownFollowers, placeFollowers } from './network';
import { notice } from './notices';
import { linkedin, ME, memberOf, members, PAGE, posts } from './state';
import { REACTIONS } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { NewsItem } from '@/contracts/mirror';
import type { Comment, Post, Reaction } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Comments under something the player published. `wave` 0 comes within minutes. */
    'people.comments': { postId: Id; wave: number };
    /** Somebody answers the player's comment. */
    'people.answer': { postId: Id; commentId: Id };
  }
}

/* ------------------------------------------------------ reactions ------------------------------------------------- */

/** Posts live longer here than on X: half of the reactions come within ten hours. */
const HALF: Ms = 10 * HOUR;
/** How many have reacted by now, without the player. Grows by itself, nothing is counted while the tab is open. */
export const reactionsAt = (p: Post, now: Ms = clock.now()): number =>
  Math.floor(p.reach * (1 - 0.5 ** (Math.max(0, now - p.at) / HALF)));
/** The kinds in the order they are shown. */
export function kindsOf(p: Post, total: number): Reaction[] {
  if (total <= 0) return p.mine ? [p.mine] : [];
  const r = rng(`${p.id}:kinds`);
  const others = r.sample(REACTIONS.slice(1), 2);
  return [...new Set<Reaction>([...(p.mine ? [p.mine] : []), 'like', ...others])].slice(
    0,
    total < 4 ? 1 : total < 15 ? 2 : 3
  );
}
export const repostsAt = (p: Post, now?: Ms): number => Math.floor((reactionsAt(p, now) * p.appeal) / 14);

export function react(postId: Id, kind: Reaction | undefined): void {
  const before = postById(postId)?.mine;
  edit(postId, (p) => {
    if (kind) p.mine = kind;
    else delete p.mine;
  });
  const author = postById(postId)?.authorId;
  if (kind && !before && author && author !== ME && author !== PAGE) noteAbout(author, null, 1, 1);
}
export const reactTo = (postId: Id, commentId: Id): void =>
  edit(postId, (p) => {
    const c = p.comments.find(({ id }) => id === commentId);
    if (c) c.mine = c.mine ? undefined : 'like';
  });

export const postById = (id: Id): Post | undefined => posts.get().items.find((p) => p.id === id);
const edit = (id: Id, recipe: (p: Post) => void): void =>
  posts.set((s) => {
    const post = s.items.find((p) => p.id === id);
    if (post) recipe(post);
  });
export const savePost = (id: Id): void => edit(id, (p) => void (p.saved = !p.saved));
export const hidePost = (id: Id, hidden = true): void => edit(id, (p) => void (p.hidden = hidden));
export const deletePost = (id: Id): void => edit(id, (p) => void (p.deleted = true));
export const editPost = (id: Id, text: string): void => edit(id, (p) => void (p.text = text.trim()));

/* ----------------------------------------------------- the player posts ------------------------------------------- */

const audience = (as: Id): number => {
  const { connections, page } = linkedin.get();
  // A big page reaches a small part of those who follow it.
  if (as !== ME && as !== PAGE) return followersOfPage(getActor(as)) * 0.1;
  return as === PAGE
    ? (page?.followers ?? 0) + activeEmployees().length * 40
    : 12 + Object.keys(connections).length * 28 + ownFollowers() * 0.6 + placeFollowers() * 0.015;
};

export function publish(input: {
  text: string;
  /** The player, the page of their company, or a company they run. */
  as?: Id;
  media?: MediaItem[];
  article?: Post['article'];
  repostOfId?: Id;
  jobId?: Id;
}): Post {
  const as = input.as ?? ME;
  const now = clock.now();
  const buzz = tryService('social')?.buzz() ?? 0;
  const id = newId('lip');
  const post: Post = {
    id,
    authorId: as,
    text: input.text.trim(),
    at: now,
    ...(input.media?.length && { media: input.media }),
    ...(input.article && { article: input.article }),
    ...(input.repostOfId && { repostOfId: input.repostOfId }),
    ...(input.jobId && { jobId: input.jobId }),
    provenance: 'player',
    appeal: 0.4,
    reach: Math.round(
      audience(as) * 0.02 * (1 + buzz * 6) * rng(id).float(0.5, 1.7) * (input.media?.length ? 1.4 : 1)
    ),
    comments: [],
    reactedBy: []
  };
  posts.set((s) => void s.items.unshift(post));
  const write = (): void =>
    void record({
      text: `${playerName()} posted on LinkedIn${as === ME ? '' : ` for ${authorName(as)}`}: "${oneLine(inWords(post.text, post.media)).slice(0, 260)}"`,
      public: true,
      weight: 0.1,
      mine: true
    });
  if (post.media?.length)
    void look(post.media)
      .catch(() => undefined)
      .then(write);
  else write();
  // Whoever speaks for a name everybody knows is read by people they have never met.
  if (readers(as).length || nameOf(post))
    schedule(
      'people.comments',
      { postId: id, wave: 0 },
      { in: rng(id).float(4, 22) * MINUTE, key: `comments:${id}:0` }
    );
  return post;
}

/** The organisation a post speaks for. */
const nameOf = ({ authorId, text }: Post): Id | undefined =>
  authorId === PAGE ? currentCompany()?.id : authorId === ME ? ledBy(text) : authorId;

const teamOf = (author: Id): Id[] =>
  author === ME || author === PAGE
    ? activeEmployees().map(({ actorId }) => actorId)
    : (tryService('hq')?.staff(author) ?? []).map(({ actorId }) => actorId);
const readers = (author: Id): Actor[] => {
  const { connections } = linkedin.get();
  const team = teamOf(author);
  return [...new Set([...team, ...Object.keys(connections)])].flatMap((id) => {
    const actor = getActor(id);
    return actor?.simulatable && !actor.relation.blockedPlayer ? [actor] : [];
  });
};

const COMMENTS = `You decide who of the player's LinkedIn contacts reacts to a post and what they write, in each person's own voice. LinkedIn is polite and a little stiff, but these are people: a short "Congrats!", a real question, a story of their own that is only half about it, honest doubt, a colleague who knows better. No hashtags. Most write one or two lines. Nobody writes when the post gives them nothing to say: leave comments empty then. Whoever is marked as a follower has never met the player: they follow the page because of what the organisation does, write under their own name where their boss and their clients can read it, and say what it is to their own work.
appeal: how much this post makes such people react, 0 (nobody cares) to 1 (they tell others about it).
reactions: those who only press a button.`;

export const saidIn = ({ text, media = [] }: Post): string =>
  [text, ...media.map((item) => `[${item.kind}${shown(item) ? `: ${shown(item)}` : ''}]`)]
    .filter(Boolean)
    .join('\n');

async function comment(post: Post, wave: number, at: Ms): Promise<void> {
  const r = rng(`${post.id}:${wave}`);
  const crowd = readers(post.authorId);
  const team = new Set(teamOf(post.authorId));
  const outside = await comeUnder(nameOf(post), {
    ...{ count: 7, seed: `${post.id}:${wave}`, named: true },
    not: new Set([...team, ...crowd.map(({ id }) => id), ...post.comments.map(({ authorId }) => authorId)])
  });
  const strangers = outside?.people ?? [];
  const chosen = [...r.sample(crowd, Math.min(strangers.length ? 2 : 6, crowd.length)), ...strangers];
  const most = strangers.length ? 6 : 3;
  if (!chosen.length) return;
  const refs = chosen.map((_, i) => `r${i + 1}`) as [string, ...string[]];
  if (post.media?.length) await look(post.media);
  const { appeal, comments, reactions } = await brain.json({
    task: 'people.comments',
    lane: 'react',
    system: COMMENTS,
    prompt: [
      worldBrief({ news: 1 }),
      ...chosen.map(
        (a, i) =>
          `<${refs[i]}>${a.name}, ${memberOf(a.id)?.headline ?? profileFor(a).headline}. Voice: ${a.voice}. ${strangers.includes(a) ? `A follower. ${standMark(a)}` : `Feels about ${playerName()}: ${a.relation.sentiment}${team.has(a.id) ? '. Works for them' : ''}`}</${refs[i]}>`
      ),
      `<post by="${authorName(post.authorId)}">\n${quoted(saidIn(post))}\n</post>`,
      post.comments.length > 0 &&
        `<comments_so_far>\n${post.comments
          .slice(-6)
          .map((c) => `${c.authorId === ME ? playerName() : getActor(c.authorId)?.name}: ${oneLine(c.text)}`)
          .join('\n')}\n</comments_so_far>`,
      saidWithout(saidIn(post), true),
      outside && `4 to 6 comments. ${fansAmong(5, strangers, outside.fame)}`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      appeal: z.number(),
      comments: z.array(z.object({ ref: z.enum(refs), text: z.string() })).describe(`0 to ${most}`),
      reactions: z.array(z.object({ ref: z.enum(refs), kind: z.enum(REACTIONS) }))
    }),
    maxTokens: 1400
  });
  const written = comments.slice(0, most).flatMap(({ ref, text }, i): Comment[] => {
    const author = chosen[refs.indexOf(ref)];
    // Whoever has written under one's post can be looked up, and remembers it.
    if (author && strangers.includes(author)) rememberActor(author);
    return author && text.trim() && !(outside && asksForProof(text))
      ? [
          {
            id: newId('lic'),
            authorId: author.id,
            text: withoutRole(text.trim()),
            at: at + i * MINUTE,
            provenance: 'fictional'
          }
        ]
      : [];
  });
  const real = clamp(appeal, 0, 1);
  edit(post.id, (p) => {
    p.comments.push(...written);
    if (wave === 0) {
      p.appeal = real;
      p.reach = Math.round(p.reach * (0.3 + real * 2.6)) + reactions.length + written.length;
    }
    for (const { ref, kind } of reactions) {
      const actor = chosen[refs.indexOf(ref)];
      if (actor && !p.reactedBy.some(({ actorId }) => actorId === actor.id))
        p.reactedBy.push({ actorId: actor.id, kind });
    }
  });
  const path = `/feed/update/${post.id}`;
  for (const c of written)
    notice({
      kind: 'comment',
      actorId: c.authorId,
      text: `commented on your post: "${oneLine(c.text).slice(0, 90)}"`,
      path,
      push: true,
      at
    });
  const [first] = reactions;
  if (first)
    notice({
      kind: 'reaction',
      actorId: chosen[refs.indexOf(first.ref)]?.id,
      text:
        reactions.length > 1
          ? `and ${reactions.length - 1} ${reactions.length === 2 ? 'other' : 'others'} reacted to your post`
          : 'reacted to your post',
      path,
      at
    });
  if (post.authorId === PAGE) followersGrow(Math.round(real * 5));
  // Under the words of a name everybody knows people go on writing for a day.
  const more = outside ? wave < 2 : wave === 0 && crowd.length > 5;
  if (more && real > 0.35)
    schedule(
      'people.comments',
      { postId: post.id, wave: wave + 1 },
      { at: at + r.float(2, 9) * HOUR, key: `comments:${post.id}:${wave + 1}` }
    );
}

/** The player writes under a post. */
export function addComment(postId: Id, text: string, replyToId?: Id): void {
  const post = postById(postId);
  const words = text.trim();
  if (!post || !words) return;
  const comment: Comment = {
    id: newId('lic'),
    authorId: ME,
    text: words,
    at: clock.now(),
    provenance: 'player',
    ...(replyToId && { replyToId })
  };
  edit(postId, (p) => void p.comments.push(comment));
  const other = addressee(post, comment);
  if (other)
    schedule(
      'people.answer',
      { postId, commentId: comment.id },
      { in: rng(comment.id).float(2, 40) * MINUTE, key: `answer:${comment.id}` }
    );
}
export const removeComment = (postId: Id, id: Id): void =>
  edit(postId, (p) => void (p.comments = p.comments.filter((c) => c.id !== id)));

function addressee(post: Post, comment: Comment): Actor | undefined {
  const to = comment.replyToId
    ? post.comments.find(({ id }) => id === comment.replyToId)?.authorId
    : post.authorId;
  const actor = to && to !== ME && to !== PAGE ? getActor(to) : undefined;
  return actor?.simulatable && actor.kind !== 'org' ? actor : undefined;
}

const ANSWER = `Somebody on LinkedIn reads a comment addressed to them and decides whether to answer it publicly. Short, in their own voice. A thank-you only when there is something to thank for. text is empty when they would leave it at that. liking: they press Like. feeling: what it does to how they see the person, -8 to 5; mostly 0 or 1.`;

async function answer(post: Post, comment: Comment, at: Ms): Promise<void> {
  const actor = addressee(post, comment);
  if (!actor) return;
  if (post.media?.length) await look(post.media);
  const { text, feeling } = await brain.json({
    task: 'people.answer',
    lane: 'react',
    system: ANSWER,
    prompt: `${worldBrief({ news: 0 })}\n<you>\n${actorCard(actor)}\n</you>\n<post by="${authorName(post.authorId)}">\n${quoted(saidIn(post))}\n</post>\n<comments>\n${post.comments
      .slice(-8)
      .map((c) => `${authorName(c.authorId)}: ${oneLine(c.text)}`)
      .join('\n')}\n</comments>\nThe last word of ${playerName()} is addressed to you.`,
    schema: z.object({ text: z.string(), feeling: z.number() }),
    maxTokens: 300
  });
  noteAbout(
    actor.id,
    `${playerName()} wrote to me under a LinkedIn post: "${oneLine(comment.text).slice(0, 160)}"`,
    clamp(feeling, -8, 5)
  );
  if (!text.trim()) return;
  edit(
    post.id,
    (p) =>
      void p.comments.push({
        id: newId('lic'),
        authorId: actor.id,
        text: withoutRole(text.trim()),
        at,
        replyToId: comment.replyToId ?? comment.id,
        provenance: 'fictional'
      })
  );
  notice({
    kind: 'comment',
    actorId: actor.id,
    text: `replied to your comment: "${oneLine(text).slice(0, 90)}"`,
    path: `/feed/update/${post.id}`,
    push: true,
    at
  });
}
export const authorName = (id: Id): string =>
  id === ME
    ? playerName()
    : id === PAGE
      ? (currentCompany()?.name ?? 'Company')
      : (getActor(id)?.name ?? 'LinkedIn Member');

/* ------------------------------------------------------ the feed --------------------------------------------------- */

const FEED = `You write what shows up in somebody's LinkedIn feed: one post per author, in that author's unmistakable voice. Real LinkedIn, not a parody: a new job, what went wrong in a project, a hiring note, a proud parent, an opinion about tools at work, a conference photo described in words, a question, a dry industry remark; one of them may be the well-known kind that turns a small event into a lesson with one sentence per line. Lengths differ a lot: two lines to 150 words. Hashtags rarely, at most three, only by those who would. No emojis except where that person would.
Organisations: their social media team, only from the facts given about them; nothing invented, no numbers or announcements that are not in the facts. When the facts give nothing, a hiring or culture post without claims.
People: invented; what happens to them happens in their own small world. They may talk about the news given.
appeal: how many of their contacts react, 0 to 1.
comment: at most one comment by another person of the list, or empty.`;

let loading: Promise<boolean> | null = null;
/** New posts by people and organisations the player follows. True when there is something new. */
export function refreshFeed(): Promise<boolean> {
  loading ??= fill().finally(() => (loading = null));
  return loading;
}
export const feedIsOld = (now: Ms = clock.now()): boolean => now - linkedin.get().feedAt > 5 * HOUR;

/** The pages of newspapers put their real articles there, with the picture. */
export function pressPosts(news: NewsItem[], old: Post[], now: Ms): Post[] {
  const there = new Set(old.map(({ article }) => article?.url));
  const outlets = new Set<string>();
  return news.flatMap((item): Post[] => {
    const org = item.sourceDomain ? findOrg(item.sourceDomain) : undefined;
    if (!org || org.sector !== 'media' || outlets.has(org.domain) || outlets.size > 3) return [];
    if (!item.imageUrl || !item.snippet || there.has(item.url) || now - item.publishedAt > 2 * DAY) return [];
    outlets.add(org.domain);
    const actor = getActor(orgActor(org).id) ?? rememberActor(orgActor(org));
    const r = rng(item.url);
    const appeal = r.float(0.2, 0.6);
    return [
      {
        id: newId('lip'),
        authorId: actor.id,
        text: item.snippet.trim(),
        at: Math.min(item.publishedAt, now),
        article: { url: item.url, title: item.title, site: item.sourceDomain!, imageUrl: item.imageUrl },
        provenance: 'simulated',
        appeal,
        reach: Math.round(followersOfPage(actor) * 0.0004 * (0.2 + appeal * 2)),
        comments: [],
        reactedBy: []
      }
    ];
  });
}

async function fill(): Promise<boolean> {
  const [papers, people] = await Promise.all([fromThePress(), fromPeople()]);
  return papers || people;
}

async function fromThePress(): Promise<boolean> {
  const topics = await Promise.all(
    ['business', 'technology'].map((topic) => mirror.news({ topic, limit: 40 }).catch(() => []))
  );
  const news = topics.flat();
  const fresh = pressPosts(news, posts.get().items, clock.now());
  if (fresh.length) posts.set((s) => void (s.items = [...s.items, ...fresh].sort((a, b) => b.at - a.at)));
  return fresh.length > 0;
}

async function fromPeople(): Promise<boolean> {
  if (!brainAvailable('live')) return false;
  const now = clock.now();
  const { connections, following, feedAt } = linkedin.get();
  const r = rng(`feed:${now}`);
  const recent = new Set(
    posts
      .get()
      .items.filter((p) => now - p.at < 2 * DAY)
      .map(({ authorId }) => authorId)
  );
  const known = [...Object.keys(connections), ...members.get().suggested].filter((id) => !recent.has(id));
  const people = r.sample([...new Set(known)], 5).flatMap((id) => getActor(id) ?? []);
  const followed = Object.keys(following).flatMap((id) => {
    const actor = getActor(id);
    return actor?.kind === 'org' ? [actor] : [];
  });
  const orgs = followed.length
    ? followed
    : r.sample(orgsIn('ai', 'chips', 'cloud', 'software'), 6).map(orgActor);
  const agency = tryService('agency');
  const dossiers = await Promise.all(
    r
      .sample(
        orgs.filter(({ id }) => !recent.has(id)),
        // Somebody without contacts yet reads what companies post.
        agency ? Math.max(2, 6 - people.length) : 0
      )
      .map(async (actor) => ({ actor, facts: await agency!.dossier(actor.id).catch(() => '') }))
  );
  const authors = [
    ...people.map((actor) => ({ actor, facts: '' })),
    ...dossiers.filter(({ facts }) => facts)
  ];
  if (!authors.length) return false;
  const refs = authors.map((_, i) => `a${i + 1}`) as [string, ...string[]];
  const { items } = await brain.json({
    task: 'people.feed',
    lane: 'live',
    system: FEED,
    prompt: [
      worldBrief({ news: 4 }),
      `The feed belongs to ${playerName()}, ${linkedin.get().me?.headline ?? ''}.`,
      ...authors.map(({ actor, facts }, i) =>
        actor.kind === 'org'
          ? `<${refs[i]} organisation="${oneLine(actor.name)}">\n${facts.slice(0, 1500)}\n</${refs[i]}>`
          : `<${refs[i]}>${actor.name}, ${actor.age ?? ''}. ${memberOf(actor.id)?.headline ?? ''}. ${actor.location ?? ''}. Voice: ${actor.voice}</${refs[i]}>`
      )
    ].join('\n'),
    schema: z.object({
      items: z.array(
        z.object({
          ref: z.enum(refs),
          text: z.string(),
          appeal: z.number(),
          comment: z.string(),
          commentBy: z.enum([...refs, 'nobody'])
        })
      )
    }),
    maxTokens: 3500
  });
  const since = Math.max(feedAt, now - 20 * HOUR);
  const fresh = items.flatMap(({ ref, text, appeal, comment: words, commentBy }): Post[] => {
    const author = authors[refs.indexOf(ref)]?.actor;
    if (!author || !text.trim()) return [];
    const org = author.kind === 'org';
    const pull = clamp(appeal, 0, 1);
    const circle = org ? followersOfPage(author) : (memberOf(author.id)?.connections ?? 300);
    const at = Math.round(r.float(since, now - 4 * MINUTE));
    const by = authors[refs.indexOf(commentBy)]?.actor;
    return [
      {
        id: newId('lip'),
        authorId: author.id,
        text: text.trim(),
        at,
        provenance: org ? 'simulated' : 'fictional',
        appeal: pull,
        reach: Math.round(circle * (org ? 0.0015 : 0.035) * (0.2 + pull * 2) * r.float(0.5, 1.6)),
        comments:
          words.trim() && by && by.id !== author.id && by.kind !== 'org'
            ? [
                {
                  id: newId('lic'),
                  authorId: by.id,
                  text: words.trim(),
                  at: at + (now - at) / 2,
                  provenance: 'fictional'
                }
              ]
            : [],
        reactedBy: r
          .sample(
            people.filter(({ id }) => id !== author.id),
            1
          )
          .map(({ id }) => ({ actorId: id, kind: 'like' as const }))
      }
    ];
  });
  posts.set((s) => void (s.items = [...s.items, ...fresh].sort((a, b) => b.at - a.at)));
  linkedin.set((s) => void (s.feedAt = now));
  return fresh.length > 0;
}

/** Somebody of this world posts by their own decision. */
export function postFor(actorId: Id, text: string, at: Ms = clock.now(), appeal = 0.5): Post | null {
  const actor = getActor(actorId);
  if (!actor || !text.trim()) return null;
  const org = actor.kind === 'org' || !!orgOf(actor);
  const circle = org
    ? followersOfPage(actor)
    : (memberOf(actorId)?.connections ?? profileFor(actor).connections);
  const post: Post = {
    id: newId('lip'),
    authorId: actorId,
    text: text.trim(),
    at,
    provenance: actor.real ? 'simulated' : 'fictional',
    appeal,
    reach: Math.round(circle * (org ? 0.002 : 0.05)),
    comments: [],
    reactedBy: []
  };
  posts.set((s) => void (s.items = [post, ...s.items].sort((a, b) => b.at - a.at)));
  if (linkedin.get().connections[actorId])
    notice({
      kind: 'post',
      actorId,
      text: `posted: "${oneLine(text).slice(0, 90)}"`,
      path: `/feed/update/${post.id}`,
      at
    });
  return post;
}
export function commentFor(actorId: Id, postId: Id, text: string, at: Ms = clock.now()): void {
  edit(
    postId,
    (p) =>
      void p.comments.push({
        id: newId('lic'),
        authorId: actorId,
        text: text.trim(),
        at,
        provenance: getActor(actorId)?.real ? 'simulated' : 'fictional'
      })
  );
  notice({
    kind: 'comment',
    actorId,
    text: `commented on your post: "${oneLine(text).slice(0, 90)}"`,
    path: `/feed/update/${postId}`,
    push: true,
    at
  });
}

export const startFeed = (): Unsubscribe[] => [
  onTask('people.comments', async ({ postId, wave }, task) => {
    const post = postById(postId);
    if (!post || post.deleted) return;
    if (!brainAvailable('react')) return waitedFor(task) > 2 * DAY ? undefined : { retryIn: HOUR };
    try {
      await comment(post, wave, task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 2 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('people.answer', async ({ postId, commentId }, task) => {
    const post = postById(postId);
    const own = post?.comments.find(({ id }) => id === commentId);
    if (!post || !own || !brainAvailable('react')) return;
    try {
      await answer(post, own, task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  })
];
