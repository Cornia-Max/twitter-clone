import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { mirror } from '@/mirror';
import { findActor, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import {
  fameLine,
  fameOf,
  famesIn,
  fameText,
  fansAmong,
  pullOf,
  stanceLine,
  stanceOf,
  withoutNote
} from '@/world/fame';
import { headlines } from '@/world/headlines';
import { controls } from '@/world/holdings';
import { findOrg, orgActor } from '@/world/orgs';
import { settings } from '@/world/settings';
import { talkedOf } from '@/world/story/talk';
import { accountOfActor, actorOfAccount, audienceOf, isUnread, viewAccount } from './accounts';
import { onClaudeTask } from './claude-task';
import { hasAccount, seekAccount, wantCounts } from './counts';
import { refillFeed } from './feed';
import { castLine, peopleKnown, pickCast } from './population';
import { Attached, ATTACHING, illustrate, makePiece, seePictures, sketcherOf, wantedGifs } from './pictures';
import { bystanderWave, patchPost, postLine, putPosts, storedPost, writtenPost, readersOf } from './posts';
import { addPulse } from './reputation';
import { isMine, isOut, isSilenced, life, myId, posts, relationsOf, trendState, xInFront } from './state';
import { lookup } from './sync';
import type {} from '@/contracts/events';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Fame } from '@/world/fame';
import type { Headline } from '@/world/headlines';
import type { Attaching, Wanted } from './pictures';
import type { StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.story': { story: Story };
  }
}

/** Something that happened in this world and is about to be talked about. */
interface Story {
  key: string;
  title: string;
  facts: string;
  importance: number;
  about: Headline['about'];
  /** Two to four words people would use for it. */
  phrase: string;
  /** Who it concerns; may announce it in their own words. */
  actorId?: Id;
  announce: boolean;
  url?: string;
  wave: number;
  /** When it was news. Trying again later does not make it any newer. */
  since?: Ms;
}

const POST_RULES = `Everyone writes like themselves on X: short, specific, about their own day, work, taste or the subject at hand. Vary form and length wildly: half-sentences, questions, a rant, a small observation, a bad joke. No hashtags, no newsreader tone, no summaries of the news, no two posts about the same thing from the same angle.
kind "post" stands alone. "reply" and "quote" need target, the number of an entry from <timeline>.
appeal: 0 to 10, how much readers like it; most are 2 to 4.
${ATTACHING}
Do not invent facts, numbers, quotes or events about real people and companies: use only what the news lines say, and let people cheer, joke, ask, doubt or complain about it.`;

const AMBIENT_SYSTEM = `You write what a handful of regular people post on X in the next few minutes.
About half ignore the news completely and post about their own lives and interests. The others react to one of the subjects listed or to somebody in the timeline.
${POST_RULES}`;

const STORY_SYSTEM = `Something just happened in this world and X talks about it. You write what people post in the first minutes.
React in proportion: for small stories two people shrug; for big ones there are jokes, plans, technical nitpicks, worries about jobs or prices, fans, haters, people who clearly did not read it, and someone asking what it means for them. Stay with the facts given; people may misjudge them but nobody adds new ones.
Where <standing> is given, it says how people stand to the one this is about and how each of them feels: it counts for more than the sentence before.
Entries marked REAL are official accounts or public figures. If one is marked ANNOUNCES it posts first, in its usual official voice, stating the facts in one or two posts. Other REAL entries speak only if it obviously concerns them, briefly and professionally, or not at all.
${POST_RULES}`;

const Post = (handles: [string, ...string[]], range: string): z.ZodType<{ posts: Written[] }> =>
  z.object({
    posts: z
      .array(
        z.object({
          by: z.enum(handles),
          kind: z.enum(['post', 'reply', 'quote']),
          target: z.number().describe('0 for a post of its own, else the number of a timeline entry'),
          text: z.string(),
          appeal: z.number().describe('0 to 10'),
          ...Attached
        })
      )
      .describe(range)
  });
interface Written extends Attaching {
  by: string;
  kind: 'post' | 'reply' | 'quote';
  target: number;
  text: string;
  appeal: number;
}

const INTERVAL = { calm: 14 * MINUTE, normal: 7 * MINUTE, busy: 3.5 * MINUTE };
/** How long the next ambient call waits. Nobody watching: the world barely moves, and barely costs. */
export const ambientEvery = (): Ms => INTERVAL[settings.get().activity] * (xInFront() ? 1 : 7);

let writing = false;
/** After a question that failed. Not kept: whoever loads the page again has waited long enough. */
let failed = 0;
let restUntil = 0;

/** What the regulars post when nothing in particular happens. One call covers the whole stretch until the next. */
export async function ambient(now: Ms): Promise<void> {
  const { lastAmbientAt } = life.get();
  const every = ambientEvery();
  if (writing || now - lastAmbientAt < every || Date.now() < restUntil || !brainAvailable('ambient')) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  writing = true;
  try {
    await peopleKnown();
    // Coming back after a while: the time in between was lived, not skipped.
    const gap = lastAmbientAt ? now - lastAmbientAt : 5 * HOUR;
    const count = gap > DAY / 2 ? 12 : xInFront() ? 8 : 5;
    const subjects = await currentSubjects();
    const late = gap > 3 * every;
    const [from, to] = late ? [now - Math.min(gap, 2 * DAY), now + every * 0.5] : [now, now + every];
    // What they write is dated to the hours before: nobody talks about what only happened after.
    const timeline = lately(now).filter((p) => !late || p.provenance === 'mirrored' || p.createdAt < from);
    const cast = pickCast({
      text: chaos.chance(0.4) ? subjects.join(' ') : '',
      count: count + 5,
      include: chaos.sample(Object.keys(relationsOf(myId()).following), 3),
      random: chaos
    }).filter((actor) => !actor.real);
    await write({
      system: AMBIENT_SYSTEM,
      task: 'x.ambient',
      // After days that were skipped this is what X shows, and it does not wait until everybody else has answered.
      lane: gap > DAY / 2 ? 'react' : 'ambient',
      cast,
      count,
      timeline,
      ...(late && { knownAt: from }),
      body: `<subjects>\n${subjects.map((s) => `- ${s}`).join('\n') || '- (a quiet day)'}\n</subjects>`,
      // Most of what one finds is from the last hours.
      times: (i, n) => to - (1 - (i + chaos.next()) / n) ** (to - from > DAY / 2 ? 2.2 : 1) * (to - from)
    });
    failed = 0;
    // Only now: a page that was closed while they still wrote would else find X as empty as before, and wait again.
    life.set((s) => void (s.lastAmbientAt = now));
  } catch (error) {
    restUntil = Date.now() + Math.min(every, 1.5 * MINUTE * 2 ** failed++);
    if (!(error instanceof BrainError)) throw error;
  } finally {
    writing = false;
  }
  refillFeed('foryou');
}

/** Real things people may have seen today. */
async function currentSubjects(): Promise<string[]> {
  const trends = trendState.get().items;
  const lines = chaos.sample(trends, 5).map((t) => (t.summary ? `${t.title}: ${t.summary}` : t.title));
  if (chaos.chance(0.5)) {
    const tech = await mirror.hackerNews('top', 12);
    lines.push(...chaos.sample(tech, 2).map(({ title }) => title));
  }
  return [
    ...talkedOf(clock.now(), (p) => chaos.chance(p)),
    ...lines.map((line) => line.replace(/\s+/g, ' ').slice(0, 180))
  ];
}

/** Recent posts worth answering or quoting: some real, some by the regulars. The player's are judged elsewhere. */
function lately(now: Ms): StoredPost[] {
  const recent = Object.values(posts.get().byId).filter(
    (p) =>
      isOut(p, now) &&
      now - p.createdAt < 10 * HOUR &&
      !p.repostOfId &&
      p.text.length > 15 &&
      !isMine(p.authorId) &&
      !p.replyToId
  );
  return [
    ...chaos.sample(
      recent.filter((p) => p.provenance === 'mirrored'),
      3
    ),
    ...chaos.sample(
      recent.filter((p) => p.provenance !== 'mirrored'),
      4
    )
  ];
}

/** Names that come up on a page with many subjects, of whom it is known what people think. */
const namesToday = (body: string, timeline: StoredPost[], until = clock.now()): Fame[] =>
  famesIn(
    [
      body,
      ...timeline.map(({ text }) => text),
      ...headlines
        .get()
        .items.filter(({ at }) => at <= until)
        .slice(0, 4)
        .map(({ title }) => title)
    ].join('\n')
  );

const HAVE_KNOWN = `Whoever talks about them talks as somebody who has known them for years. Nobody asks who that is, whether it is true, for proof, numbers, a source or somebody who checks it from outside, and nobody waits to see it first. How somebody stands to them is in their line`;

const knownText = (names: Fame[], sides: boolean): string =>
  names.length
    ? `<known>
${names.map((fame) => fameLine(fame, `${clock.now()}`)).join('\n')}
${HAVE_KNOWN}: ${sides ? 'whoever cares for one of them takes its side, and what is good news for one may be bad news for the other.' : 'it shows where they write about them, and most write about something else.'}
</known>`
    : '';

async function write(options: {
  system: string;
  task: string;
  cast: Actor[];
  count: number;
  timeline: StoredPost[];
  body: string;
  times: (index: number, total: number) => Ms;
  notes?: Map<Id, string>;
  /** What the post of whoever announces it shows. */
  shows?: string;
  lane?: 'ambient' | 'react';
  boost?: number;
  /** They write in the past: this is the last moment they know of, and nothing of what the player did since. */
  knownAt?: Ms;
  /** All of it is about this name, which everybody knows, and how somebody feels hangs on `seed`. */
  about?: { fame: Fame; seed: string };
}): Promise<StoredPost[]> {
  const { cast, count, timeline, knownAt, about } = options;
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  if (!people.size || count < 1) return [];
  if (xInFront()) await seePictures(timeline.slice(-4), options.lane ?? 'ambient');
  const names = about
    ? famesIn(options.body).filter(({ id }) => id !== about.fame.id)
    : namesToday(options.body, timeline, knownAt);
  const stands = (actor: Actor): string =>
    actor.real
      ? ''
      : [
          ...(about ? [stanceLine(actor, about.fame, 0, about.seed)] : []),
          ...names
            .filter((fame) => stanceOf(actor, fame) !== 'other')
            .map((fame) => stanceLine(actor, fame, 0))
        ].join('');
  const invented = cast.filter((actor) => !actor.real);
  const share = !about
    ? names.length &&
      `At most ${Math.ceil(count / 4)} of them ${count > 4 ? 'are' : 'is'} about ${names.map(({ name }) => name).join(' or ')}, what it makes or what happened to it; all the others are about something else entirely, each about something of their own.`
    : // Where two well-known names meet, nobody can say beforehand whom most of them cheer for.
      !names.some(({ known }) => known === 'everybody') && fansAmong(count, invented, about.fame);
  const official = [...people].find(([, { id }]) => options.notes?.has(id))?.[0];
  const all = official ? count + 1 : count;
  const answer = await brain.json({
    task: options.task,
    lane: options.lane ?? 'ambient',
    system: options.system,
    prompt:
      `${knownAt ? worldBrief({ news: 4, at: knownAt, only: ['ai_race', 'government'] }) : worldBrief({ news: 4 })}
${options.body}
${about ? `${fameText(about.fame, about.seed, 'event')}\n` : ''}${knownText(names, !!about)}
<timeline>
${timeline.map((p, i) => `${i + 1}. ${postLine(p, { limit: 260 })}`).join('\n') || '(empty)'}
</timeline>
<cast>
${[...people].map(([handle, actor]) => `${castLine(actor, handle, { stranger: !!knownAt })}${stands(actor)}${options.notes?.get(actor.id) ?? ''}`).join('\n')}
</cast>
${official ? `The first post is by @${official}: it ANNOUNCES this, so that whoever reads only this one post knows what happened.${options.shows ? ` The post itself shows ${options.shows}.` : ''} After it write` : 'Write'} ${count} posts by different people from the cast. ${share || ''}`.trim(),
    schema: Post([...people.keys()] as [string, ...string[]], `${all} to ${all + 1} posts`)
  });
  const list = answer.posts
    .slice(0, all + 1)
    .toSorted((a, b) => Number(b.by === official) - Number(a.by === official));
  const gifs = wantedGifs(
    list.map(({ gif = '', text }) => {
      const [, says, words] = /^(.*):\s*([^:]+)$/.exec(gif.trim()) ?? [];
      return {
        words: words ?? gif,
        means: [says, text && `With the words: ${text}`].filter(Boolean).join('. ')
      };
    })
  );
  const wanted: [Id, Wanted][] = [];
  const out: StoredPost[] = [];
  // Whoever comes with a chart needs no picture drawn: the post would wait for it, and the news come after the talk of it.
  const sketcher = sketcherOf(list.filter(({ by }) => !options.shows || by !== official));
  let canvas: Id | undefined;
  for (const [i, entry] of list.entries()) {
    const actor = people.get(entry.by);
    const gif = gifs[i];
    if (!actor || !(entry.text.trim() || gif)) continue;
    const target = entry.kind === 'post' ? undefined : timeline[Math.round(entry.target) - 1];
    const at = Math.max(options.times(i, list.length), target ? target.createdAt + 30 * SECOND : 0);
    const appeal = clamp(entry.appeal / 10, 0, 1);
    const post = writtenPost({
      author: accountOfActor(actor),
      text: withoutNote(entry.text),
      at,
      ...(target && (entry.kind === 'reply' ? { replyTo: target } : { quoteId: target.id }))
    });
    if (entry === sketcher) canvas = post.id;
    if (gif) {
      post.making = true;
      wanted.push([post.id, gif]);
    }
    if (actor.real && isUnread(accountOfActor(actor))) post.awaits = appeal;
    const wave = bystanderWave({
      actor: { reach: audienceOf(actor) },
      appeal,
      at,
      crowd: entry.kind === 'reply' && target ? readersOf(target) : 0,
      seed: post.id
    });
    const lift = 1 + (options.boost ?? 0) * chaos.float(0.5, 6);
    wave.views = Math.round(wave.views * lift);
    wave.likes = Math.round(wave.likes * lift);
    wave.reposts = Math.round(wave.reposts * lift);
    post.waves = [wave];
    out.push(post);
  }
  putPosts(out);
  for (const [id, gif] of wanted) makePiece(id, { gif });
  if (canvas && xInFront()) illustrate(canvas, sketcher?.picture);
  return out;
}

/* ------------------------------------------------------ stories --------------------------------------------------- */

const STOP =
  /^(the|a|an|of|to|in|on|for|and|by|with|its|is|are|has|have|says?|after|from|at|as|new|first|into|over|their|his|her)$/i;
/** The words a headline would trend under: its proper names, or its first meaningful words. */
export function phraseOf(title: string): string {
  const names = title.match(/\b[A-Z][\w.-]*(?:\s+(?:[A-Z][\w.-]*|\d[\w.]*))*/g) ?? [];
  const best = names.map((n) => n.replace(/^(The|A|An)\s+/, '')).filter((n) => n.length > 3 && !STOP.test(n));
  const pick = best.find((n) => /\d/.test(n)) ?? best.find((n) => /\s/.test(n)) ?? best[0];
  if (pick) return pick.split(/\s+/).slice(0, 4).join(' ');
  return title
    .split(/\s+/)
    .filter((w) => !STOP.test(w))
    .slice(0, 3)
    .join(' ');
}

const storySize = (importance: number): number => clamp(Math.round(1 + importance * 13), 1, 13);

type Told = Pick<Story, 'phrase' | 'title' | 'importance'>;

/** What a title says besides whom or what it is about; word endings do not matter. */
const gistOf = ({ title, phrase }: Told): string[] => {
  const subject = new Set(phrase.toLowerCase().split(/\s+/));
  const words = title.toLowerCase().match(/[\p{L}\p{N}$][\p{L}\p{N}./,%-]*/gu) ?? [];
  return [
    ...new Set(words.map((w) => w.replace(/[.,]+$/, '')).filter((w) => !STOP.test(w) && !subject.has(w)))
  ];
};
const figures = (gist: string[]): string[] => gist.filter((word) => /[\d/]/.test(word));
const stem = (word: string): string => word.slice(0, 5);

/** Whether two titles tell the same thing. That they share a name does not make them one event. */
export function sameEvent(a: Told, b: Told, apart: Ms): boolean {
  const [one, other] = [a.phrase.toLowerCase(), b.phrase.toLowerCase()];
  if (!one.includes(other) && !other.includes(one)) return false;
  // A product and its version, twice in a few minutes: the release and the headline about it.
  if (apart < 5 * MINUTE && /\d/.test(one) && /\d/.test(other)) return true;
  const [x, y] = [gistOf(a), gistOf(b)];
  if (!x.length || !y.length) return true;
  const [n, m] = [figures(x), figures(y)];
  if (n.length && m.length && !n.some((word) => m.includes(word))) return false;
  const stems = new Set(y.map(stem));
  return x.filter((word) => stems.has(stem(word))).length * 2 > Math.min(x.length, y.length);
}

/** The same event often reaches X twice; it is one conversation, unless it turns out to be much bigger. */
const known = (story: Told, now: Ms): boolean =>
  life
    .get()
    .stories.some(
      (s) =>
        now - s.at < 6 * HOUR && story.importance < 2 * s.importance + 0.1 && sameEvent(s, story, now - s.at)
    );

export function tell(story: Omit<Story, 'wave' | 'since'>, now = clock.now()): void {
  if (known(story, now)) return;
  life.set(
    (s) =>
      void s.stories.push({ at: now, title: story.title, phrase: story.phrase, importance: story.importance })
  );
  // Trivia stays trivia: it is in everybody's brief, but rarely worth a post.
  if (story.importance < 0.04 && !chaos.chance(story.importance * 10)) return;
  schedule(
    'x.story',
    { story: { ...story, wave: 0, since: now } },
    { in: chaos.float(20, 90) * SECOND, key: `x.story:${story.key}` }
  );
}

/**
 * How long a story may wait for Claude, and from when on people talk about it. After a skip of weeks nobody starts on old
 * news, but what the player's own company brings out stands on X from the day on which it came out.
 */
export function timeOf(
  story: Pick<Story, 'announce' | 'wave' | 'since' | 'actorId'> & { key?: string },
  now: Ms
): Ms | undefined {
  const since = story.since ?? now;
  const own = !!story.actorId && controls(story.actorId);
  // So does a new model: whoever looks at the account of its maker finds it there.
  if (story.announce && story.wave === 0 && (own || story.key?.startsWith('release:')))
    return now - since > (own ? 21 : 60) * DAY ? undefined : since;
  // Somebody who skips an hour finds what was said in that hour, not everybody starting to talk as they come back.
  return now - since > 2 * DAY ? undefined : story.wave === 0 ? Math.max(since, now - 6 * HOUR) : now;
}

async function runStory(story: Story): Promise<void | { retryIn: Ms }> {
  const now = clock.now();
  const from = timeOf(story, now);
  if (from === undefined) return undefined;
  if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
  // Whoever announces something does it from their real account, once it is known which one that is.
  const about = story.actorId ? getActor(story.actorId) : undefined;
  if (about?.kind === 'org') await seekAccount(about);
  const main = story.actorId ? getActor(story.actorId) : undefined;
  const announces = story.announce && story.wave === 0 && !!main?.simulatable && !!main.handles.x;
  const lane =
    story.importance >= 0.2 || story.about === 'player' || (announces && skipping()) ? 'react' : 'ambient';
  const [fame] = await Promise.all([fameIn(story, main, lane), peopleKnown()]);
  const count = Math.max(1, Math.round(storySize(story.importance) / (story.wave + 1)));
  const cast = pickCast({
    text: `${story.title} ${story.facts}`,
    count: count + 5,
    include: announces && main ? [main.id] : [],
    preferFamiliar: story.about === 'player',
    pull: fame && ((actor) => pullOf(actor, fame)),
    random: chaos
  });
  if (story.importance >= 0.5) cast.push(...concerned(story, main));
  const notes = new Map(announces && main ? [[main.id, '; ANNOUNCES this']] : []);
  // A release comes with the chart its maker drew up from the results. Nobody draws a second picture of it.
  const chart = headlines
    .get()
    .items.find(
      ({ title, kind, media }) => kind === 'model_release' && title === story.title && media?.length
    )?.media;
  const written = await write({
    system: STORY_SYSTEM,
    task: 'x.story',
    lane,
    cast,
    count,
    notes,
    ...(chart && { shows: 'the chart with all the test results' }),
    ...(fame && { about: { fame, seed: `${story.key}:${story.wave}` } }),
    timeline: Object.values(posts.get().byId)
      .filter((p) => isOut(p, now) && now - p.createdAt < 8 * HOUR && p.text.includes(story.phrase))
      .slice(-5),
    body: `<event>\n${story.title}\n${story.facts}${story.url ? `\nLink: ${story.url}` : ''}\nImportance: ${Math.round(story.importance * 10)} of 10${story.wave ? '\nThis is a few hours old; people now talk about details and consequences, and about what they have done with it since.' : ''}\n</event>`,
    times: (i, n) =>
      i === 0 && announces
        ? from
        : // Most of them in the first minutes: what is new is said at once or not at all.
          from + ((i + chaos.next()) / n) ** 1.7 * (10 + 50 * story.importance) * MINUTE,
    boost: story.importance
  });
  const account = main && accountOfActor(main);
  const announcement = announces && written.find((p) => p.authorId === account?.id);
  if (announcement && chart) patchPost(announcement.id, (draft) => void (draft.media = chart));
  else if (announcement && story.importance >= 0.3)
    illustrate(announcement.id, `The picture for this announcement: ${story.title}. ${story.facts}`);
  if (story.about === 'player')
    addPulse({ at: now, weight: story.importance, mood: story.importance > 0.5 ? 0.1 : 0 });
  if (story.importance >= 0.35 && story.wave < 2)
    schedule(
      'x.story',
      { story: { ...story, wave: story.wave + 1, since: now } },
      { in: chaos.float(1.2, 4) * HOUR, key: `x.story:${story.key}:${story.wave + 1}` }
    );
  refillFeed('foryou');
  return undefined;
}

/**
 * Whom people have an opinion on in this story. A test site publishes results: they cheer for the maker of the model,
 * whom everybody knows, not for the site. Small stories do not ask what people think, they only use what is known.
 */
async function fameIn(
  story: Story,
  main: Actor | undefined,
  lane: 'ambient' | 'react'
): Promise<Fame | undefined> {
  const own = lane === 'react' ? await fameOf(main, lane) : undefined;
  const named = famesIn(`${story.title} ${story.facts}`);
  const all = [
    ...(own ? [own] : []),
    ...named.toSorted((a, b) => Number(b.id === main?.id) - Number(a.id === main?.id))
  ];
  return all.find(({ known }) => known === 'everybody') ?? all[0];
}

/** For the biggest stories a rival lab or a known voice may say something, marked as simulated like all of them. */
function concerned(story: Story, main: Actor | undefined): Actor[] {
  const labs = tryService('race')?.labs() ?? [];
  return chaos
    .sample(
      labs.filter(({ xHandle }) => xHandle && xHandle.toLowerCase() !== main?.handles.x?.toLowerCase()),
      2
    )
    .map(({ xHandle }) => findActor('x', xHandle as string))
    .filter((a): a is Actor => !!a?.simulatable && !isSilenced(accountOfActor(a)));
}

/** A headline of this world becomes a conversation in proportion to its importance. */
function onHeadline(headline: Headline): void {
  tell(
    {
      key: headline.id,
      title: headline.title,
      facts: headline.facts,
      importance: clamp(headline.importance, 0, 1),
      about: headline.about,
      phrase: phraseOf(headline.title),
      actorId: headline.actorId,
      announce:
        headline.about === 'rival' &&
        ['model_release', 'product_launch', 'outage', 'funding', 'research'].includes(headline.kind),
      url: headline.url
    },
    Math.min(headline.at, clock.now())
  );
}

async function onRelease(model: LabModel): Promise<void> {
  // Real releases already have their real announcement in the feed.
  if (model.provenance !== 'simulated' || model.labId === 'player') return;
  const lab = tryService('race')
    ?.labs()
    .find(({ id }) => id === model.labId);
  if (!lab || lab.brand === 'player') return;
  // Decided while weeks went by within seconds: it was said on the day on which it came out, not today.
  const now = Math.min(model.releasedAt, clock.now());
  const claims = model.results
    ?.filter(({ by }) => by === lab.name)
    .map(({ test, score }) => `${test} ${score}%`);
  const story = {
    key: `release:${model.id}`,
    title: `${lab.name} releases ${model.name}`,
    facts: `${model.blurb} Context ${model.contextLength.toLocaleString('en-US')} tokens, $${model.inputPerMUsd} in and $${model.outputPerMUsd} out per million tokens${model.openWeights ? ', open weights' : ''}.${claims?.length ? ` ${lab.name}'s own test results: ${claims.join(', ')}.` : ''}`,
    importance: tryService('race')?.importance(model) ?? 0.3,
    about: 'rival' as const,
    phrase: model.name,
    announce: true
  };
  if (known(story, now)) return;
  // The lab may not have been met yet; its real profile gives the announcement its face.
  const account = lab.xHandle ? await lookup(lab.xHandle) : null;
  // The account of a company the player runs belongs to nobody else, and its people still announce what it releases.
  const org = findOrg(lab.xHandle ?? lab.name);
  // The papers write about the same thing: as large as it is there, so that nobody announces it a second time.
  const news = headlines
    .get()
    .items.find(({ kind, title }) => kind === 'model_release' && title === story.title);
  tell(
    {
      ...story,
      importance: Math.max(story.importance, news?.importance ?? 0),
      actorId: actorOfAccount(account ?? undefined)?.id ?? (org && orgActor(org).id)
    },
    now
  );
}

export const startAmbient = (): Unsubscribe[] => [
  bus.on('headline', (headline) => {
    // Give a release event about the same thing the chance to come first.
    setTimeout(() => onHeadline(headline), 1500);
  }),
  bus.on('race.release', (model) => void onRelease(model)),
  onClaudeTask('x.story', ({ story }) => runStory(story))
];

/** Another module lets one of its actors say something on X. */
export function postAs(input: {
  actorId: Id;
  text: string;
  media?: MediaItem[];
  url?: string;
  card?: StoredPost['card'];
  replyToId?: Id;
  quoteId?: Id;
  at?: Ms;
  importance?: number;
  picture?: string;
}): StoredPost | undefined {
  const actor = getActor(input.actorId);
  if (!actor?.simulatable) return undefined;
  const at = input.at ?? clock.now();
  if (!hasAccount(actor)) {
    // It is said as soon as their account is found, or not on X at all.
    void seekAccount(actor).then((found) => found && postAs({ ...input, at }));
    return undefined;
  }
  const author = accountOfActor(actor);
  if (isSilenced(author)) return undefined;
  const text = input.url && !input.text.includes(input.url) ? `${input.text}\n\n${input.url}` : input.text;
  const post = writtenPost({
    author,
    text,
    at,
    replyTo: storedPost(input.replyToId),
    quoteId: input.quoteId,
    media: input.media,
    card: input.card
  });
  const appeal = 0.25 + 0.6 * clamp(input.importance ?? 0.3, 0, 1);
  // How many read it depends on how many really follow them.
  if (isUnread(author)) post.awaits = appeal;
  else {
    const reach = viewAccount(author).followers;
    post.waves = [bystanderWave({ actor: { reach }, appeal, at, seed: post.id })];
  }
  putPosts([post]);
  if (isUnread(author)) wantCounts([author.id]);
  illustrate(post.id, input.picture);
  refillFeed('foryou');
  return storedPost(post.id);
}
