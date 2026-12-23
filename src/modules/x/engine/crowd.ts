import { z } from 'zod';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { faces } from '@/world/faces';
import { withoutNote } from '@/world/fame';
import { overlap, recall } from '@/world/journal';
import { orgOf } from '@/world/orgs';
import { inWords } from '@/world/pictures/look';
import { accountById, accountOfActor, cleanHandle, findAccount, patchAccount } from './accounts';
import { speaksFor } from './audience';
import { CATALOGUE } from './catalogue';
import { finalMetrics } from './metrics';
import { wantedGifs } from './pictures';
import { describeAge, postLine, postsBy, storedPost } from './posts';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { Wanted } from './pictures';
import type { StoredAccount, StoredPost, XPost } from './types';

/* What people write under a post, whoever wrote the post. The words are Claude's; what hangs on them has to exist. */

export const COMMENTING = `HOW PEOPLE COMMENT
Nobody under a post is there to help its author. Each stopped for a second, for a reason of their own, typed, and went on scrolling.
- points comes first: the different things that go through heads under THIS post, each in three to eight words, as far apart as possible, one more than comments are asked for. At most two are about its main claim, at most one weighs good against bad, at most one wants proof, numbers or details, and none of them does where <standing> is given: there more than half are the joy, the thanks, the pride, the jokes and the plans of people who love it, or, when the post takes something from them, their anger, their hurt and their goodbyes. The others: a small thing in it nobody meant to be noticed, who says it, a joke, a memory, a grudge, envy, a wrong idea of what it says, what it reminds somebody of, what it does to their own day. Nothing that stands in <points_made>, also not in other words.
- point: the one this comment makes, copied from the list. Each is used once. A comment is that point and nothing else, never two of them with "but" between.
- why comes first, in at most twelve words: the one thing in THIS post that stopped exactly this person (a word, a number, a claim, something in the picture, who says it, what it leaves out) and what they want with their comment: be funny, be right, know one thing, sell, needle, be seen, get something off their chest, tell what happened to them.
- text is what they then type, and only that. Somebody who had not seen the post could not have written it, and under any other post it would make no sense.
- They talk to the post itself: to 0. At most one in five answers somebody else's comment, where that one really asks for it.
- After "now" stands how much of it they read and about how many words they type today. Keep to both. After "writes" stands how they type: a note for you, never part of a text.
- "remembers" holds. Whoever vouched for something, was promised it, got it or gave it a name knows that and does not ask for it again as if it were new. When the post asks what was, whoever has it in their "remembers" says it, also that they had it differently.
- A pet word or a habit after "writes" is in one of three comments of the same person. When their "remembers" shows it already, this one does without: another beginning, another mood, no slogan and no offer they made before.
- Work, place and history decide what they notice. Who does this for a living corrects the detail with a case of their own; a customer remembers their own bill; somebody from there knows the street; a fan defends; a joker turns the one word that can be turned. Some read only half, take a joke seriously, miss the point or make it about themselves. A person this post would leave cold does not appear: leave them out, do not stretch their job or hobby until it fits.
- Where <standing> is given, many here are no strangers to the author: a fan is warm, proud, silly or protective, because it is theirs. Everywhere else:
- Strangers are not polite by nature. Many are dry, mocking, doubting, bored, envious or annoyed, some say it with contempt; others are warm without a reason, gush, or cheer for somebody they never met. Around death and illness they are short and kind, and some tell of their own. Nobody gives balanced advice.
- Jokes are those of X today: deadpan, absurd, specific, one line, never explained.
- Tone is heard, above all that of an account that speaks for a company or an office. When it jokes, roasts somebody, throws shade, posts a meme or bites back, that is what most talk about, and nobody answers it as if it were an announcement. How they take it follows from how good the line really is: with a good one people laugh, carry it on, show it to a friend, want to know who runs this account; some still find it beneath a company. One that tries too hard gets pity, a dry word or silence. Fans of whoever it was aimed at bite back. On the wrong day (an outage, layoffs, an accident, customers waiting for an answer) hardly anybody laughs, and they say why. Look at the newest of <earlier> first: trouble the author told of today is still going on until they say that it is over, and whoever sits in it reads the joke as "so this is what you have time for". A stiff line in a funny thread is teased or passed over. All this also holds for a person who tries to be funny.
- Never: the post in other words; a verdict with nothing behind it (bold, huge, fair, interesting, love this, respect, good luck); general advice; "not X but Y"; "the real question is"; a question only to keep the talk going; "doing a lot of work"; "X is the easy part, Y is the job"; "ask me how I know"; "put it in writing"; "keep the receipts"; a word about how they themselves write. At most one in three asks something.
- No two make the same point, and no two are built the same. Everybody sees the comments above theirs: once the mistake is corrected, the next one laughs at it, defends it, or talks about something else in the post; once somebody has comforted, the next one tells a memory. Go through your list before you add one: is this idea there?
- Shape: a fragment, one long breath without commas, two words, a number, a quoted word of the post with "??" behind it, a small story in two sentences, capitals, one emoji. Many have two to eight words, hardly any more than two sentences. At most one in four has the shape "statement. second statement".
- Nobody states a fact about the author, their product or the world that is not given here. Whoever wants to know asks, whoever guesses is plainly guessing. What is not there is not there: a post without a picture shows nobody's face or haircut.
- Everybody writes in their own spelling. Under a post in another language most write in that language.
- with: "words" for most. Something hangs on a comment where it says it better than words; text is then "" or a few words, and what says exactly what it is:
  gif: they say their point with a GIF and nothing else. what is the two or three words they type to find one that says exactly that: a face, a gesture or a well-known meme, never the subject
  picture: what is a meme, chart, sketch or screenshot they made on a screen. Say which kind, exactly what is on it and every word in it. Never a photo, never a real person, only numbers given here
  old: what is the number of an entry in <earlier>, held next to this post because it contradicts it, foretold it or is funny beside it
  page: what is the number of an entry in <pages>, as a screenshot they just took of it; their words fit what stands there
  link: what is such a number, to send others there
  poll: what is only the two to four answers, at most 25 letters each, separated by " / ", from somebody who loves polls; the question is their text and does not stand in what
- newcomers: people who are not in the list and come because of what this post is, never more than <situation> allows; [] is fine. Each wants something from it. Kinds that exist, not a menu: somebody whose trade is exactly what the post is about and who sees at once what is wrong or missing; somebody it happened to; an account that lives on outrage and twists what the author did into bait; a parody of the author or their company; somebody who works for a competitor and does not say so; the writer of a small newsletter who wants a quote; a customer or former colleague with a score to settle; somebody who has kept the author's old posts; a seller of coins, courses or AI secrets who pastes the same line everywhere (spam true). Good bait sounds reasonable: it takes one true thing out of its place and lets the others fight. They are invented: no real person, company or outlet, no name of a public person. In the list of comments they are new_1, new_2 ...`;

/** What this bunch is like. Which things people hang on comments is chance, whether it fits is up to them. */
export function wishes(
  count: number,
  newcomers: number,
  /** What there is around the player's own post; none for somebody else's. */
  scene?: Scene
): string {
  const kinds = [
    count > 2 && chaos.chance(0.8) && 'gif',
    count > 9 && chaos.chance(0.6) && 'another gif',
    count > 3 && chaos.chance(0.35) && 'picture',
    count > 3 && !!scene?.earlier.length && chaos.chance(0.4) && 'old',
    count > 3 && !!scene?.pages.length && chaos.chance(0.6) && chaos.pick(['page', 'page', 'link']),
    count > 7 && chaos.chance(0.12) && 'poll'
  ].filter((kind): kind is string => !!kind);
  // Asked for in general, everybody types words after all.
  const places = chaos
    .sample(
      Array.from({ length: count }, (_, i) => i + 1),
      kinds.length
    )
    .toSorted((a, b) => a - b);
  // Left alone, Claude picks whoever has the strongest accent.
  const from =
    scene && count > 1
      ? 'Unless the post is in another language, about half of them are by people who live in the United States, the others live all over the world. '
      : '';
  return `First ${count + 1} points, then ${count} comments; fewer only when the post gives people nothing to say. ${from}${
    kinds.length
      ? `Not all are words this time. ${places
          .map((place, i) => `Number ${place} of them has "with": "${kinds[i].replace('another ', '')}"`)
          .join('. ')}. By whoever that suits, and "what" is never empty there.`
      : 'All are words this time.'
  } Newcomers: ${newcomers ? `${newcomers > 1 && chaos.chance(0.75) ? '1 to' : 'up to'} ${newcomers}` : 'none'}.`;
}

const NEW = ['new_1', 'new_2', 'new_3'] as const;
const HANGING = ['gif', 'picture', 'old', 'page', 'link', 'poll'] as const;

const Newcomer = z.object({
  name: z.string(),
  handle: z.string().describe('4 to 15 letters, digits, underscores'),
  bio: z.string(),
  is: z.string().describe('who they are and what they are after, one sentence'),
  voice: z.string().describe('how they write'),
  followers: z.number(),
  blue: z.boolean().describe('pays for the checkmark'),
  picture: z.enum(['man', 'woman', 'something else', 'none']),
  spam: z.boolean()
});
export type Newcomer = z.infer<typeof Newcomer>;
export const Newcomers = z.array(Newcomer).describe('0 to 3, in the order new_1, new_2, new_3');

/** Thought of before anybody types, or everybody says the first thing that comes to mind. */
export const pointsFor = (count: number) =>
  z.array(z.string()).describe(`${count + 1} of them, three to eight words each, as far apart as possible`);
export const pointsMade = (said: StoredPost[]): string[] =>
  said.flatMap(({ point }) => point ?? []).slice(-40);
export const madeText = (made: string[]): string =>
  made.length ? `<points_made>\n${made.join('\n')}\n</points_made>` : '';

/** What had failed at the company of an account works again by now. False when nothing had failed. */
function worksAgain(post: StoredPost): boolean {
  const author = accountById(post.authorId);
  const speaker = author && speaksFor(author, post.text);
  const org = speaker && orgOf(speaker);
  const failed = org
    ? (tryService('status')?.outages?.(post.createdAt - 2 * DAY) ?? []).filter(
        ({ domain, from }) => domain === org.domain && from <= post.createdAt
      )
    : [];
  return failed.length > 0 && failed.every(({ endedAt = Infinity }) => endedAt <= post.createdAt);
}

/** Trouble of the same day hangs over whatever its author says next. In the list of earlier posts it is overlooked. */
function shadowOf(post: StoredPost): string {
  const bad = postsBy(post.authorId, post.createdAt).find(
    ({ id, mood = 0, createdAt }) => id !== post.id && mood <= -0.3 && post.createdAt - createdAt < 10 * HOUR
  );
  return bad
    ? `\n${describeAge(post.createdAt - bad.createdAt)} before this the same account wrote: "${bad.text.replace(/\s+/g, ' ').slice(0, 220)}", and people took it badly. ${
        worksAgain(post)
          ? 'What had failed then works again by now, and everybody here knows it: nobody writes as if it were still down. But if something is gone, dearer or somebody was harmed, that is NOT over as long as neither this post nor one after that says so, and'
          : 'If something is broken, gone, dearer or somebody was harmed, and neither this post nor one after that says it is over, then it is NOT over, and'
      } everybody here reads this post against it. A post about the trouble itself is answered as what it says. But a joke, a jab or a boast now counts as bad news in the sense of <standing>, and backfires: two or three laugh all the same, all the others ask in their own words whether this is what the author has time for, hold that post next to it, throw the joke back at the author, or say what they themselves are waiting for since then.`
    : '';
}

const ALL_QUOTES =
  'Every one of these is a quote post: they show the post to their own followers and put a few words above it, so they talk about it and its author to people who have not seen it: "to" is 0.';

/**
 * Unless this is said last, everybody under a comment answers the post at the top once more. `quotes`: they show it to
 * their own followers instead of answering.
 */
export const facing = (post: StoredPost, quotes = false): string =>
  `${quotes ? ALL_QUOTES : addressed(post)}${wordless(post)}${shadowOf(post)}`;

const handleOf = (post: StoredPost): string => `@${accountById(post.authorId)?.handle ?? 'them'}`;

/** Read as a picture, a GIF gets jokes about what is in it, and what was said with it is lost. */
function wordless(post: StoredPost): string {
  if (post.text.trim()) return '';
  const said = /^\[[^\]:]+: "([^"]+)"/.exec(inWords('', post.media))?.[1];
  if (!said) return '';
  const who = handleOf(post);
  const above = storedPost(post.replyToId);
  const whom = above ? handleOf(above) : 'everybody';
  return ` ${who} typed nothing and needed to type nothing: with the GIF ${who} told ${whom} "${said}". Read it as if those words stood there. Every point is about THAT being said here: that somebody says it to ${whom}, whether it is earned, what they did for it, who is saying it, what one says back, whose side one is on. No point and no comment is about the GIF, the figure in it or anything that can be seen in it: everybody knows it and nobody mentions it.`;
}

function addressed(post: StoredPost): string {
  if (!post.replyToId) return '';
  const who = handleOf(post);
  const words = inWords(post.text, post.media).replace(/\s+/g, ' ').slice(0, 240);
  return `${who} wrote this as a comment. Everybody here has just read ${words ? `"${words}"` : 'it'} and writes back to ${who} about that: agrees, teases, doubts, corrects, asks, carries the joke on. What stands above it was answered elsewhere: here nobody says what they think of it, and points has nothing about it either.`;
}

/** Everything one comment says about itself, besides what the place it is written in adds. */
export const commentFields = (handles: string[]) => ({
  by: z.enum([...NEW, ...handles]),
  point: z.string().describe('one of the points, word for word'),
  why: z.string().describe('what in this post stopped them, and what they want; 12 words at most'),
  to: z.number().describe('0 for the post, or the number of the comment it answers'),
  text: z.string(),
  with: z.enum(['words', ...HANGING]).describe('words: nothing hangs on it'),
  what: z.string().describe('"" for words; else exactly what hangs there, as described for its kind'),
  appeal: z
    .number()
    .describe(
      '0 to 10: 0 nobody likes it, 4 some do, 8 the one everybody laughs at or agrees with; one of them has 7 or more'
    )
});

export interface Said {
  by: string;
  to: number;
  text: string;
  appeal: number;
  why?: string;
  /** What it comes down to. */
  point?: string;
  with?: 'words' | (typeof HANGING)[number];
  what?: string;
}

/** What hangs on a comment. `picture` and `shot` are made when somebody can see them. */
export interface Extras {
  media?: MediaItem;
  quoteId?: Id;
  poll?: XPost['poll'];
  picture?: string;
  /** A page to take a screenshot of. */
  shot?: string;
  gif?: Wanted;
}

/** What the comments can point at: it is there, and whoever opens it finds it. */
export interface Scene {
  earlier: StoredPost[];
  pages: { url: string; text: string }[];
  known: string[];
}

const READING = 2500;
const inTime = <T>(work: Promise<T> | undefined): Promise<T | null> =>
  Promise.race([
    work?.catch(() => null) ?? Promise.resolve(null),
    new Promise<null>((resolve) => setTimeout(resolve, READING, null))
  ]);

/** The sites a post is about: those it links to, then the one in the author's profile. Only what can be read here. */
async function pagesAbout(post: StoredPost, author: StoredAccount): Promise<Scene['pages']> {
  const web = tryService('web');
  if (!web) return [];
  const named = web
    .projects()
    .filter(({ productionId, name }) => productionId && overlap(name.replace(/[-_]/g, ' '), post.text) > 0.5)
    .map(
      ({ defaultHost, domains }) => `https://${domains.find(({ verified }) => verified)?.name ?? defaultHost}`
    );
  const urls = [...(post.text.match(/https?:\/\/[^\s<>"')]+/g) ?? []), ...named];
  if (author.website)
    urls.push(/^https?:/.test(author.website) ? author.website : `https://${author.website}`);
  const read = await Promise.all(
    [...new Set(urls)].slice(0, 3).map(async (url) => ({ url, text: (await inTime(web.read(url))) ?? '' }))
  );
  return read.filter(({ text }) => text.trim()).slice(0, 2);
}

/** Yesterday's words of the author: the latest, those on the same subject and those everybody saw. */
function earlierBy(post: StoredPost): StoredPost[] {
  const own = postsBy(post.authorId, post.createdAt).filter(
    ({ id, repostOfId, text }) => id !== post.id && !repostOfId && text
  );
  // What they answered somewhere else concerns nobody here, unless it is about the same thing.
  const said = own.filter(({ replyToId, rootId }) => !replyToId || rootId === post.rootId);
  const alike = own
    .map((one) => ({ one, near: overlap(one.text, post.text) }))
    .filter(({ near }) => near > 0.2)
    .toSorted((a, b) => b.near - a.near)
    .slice(0, 4)
    .map(({ one }) => one);
  const loud = said.toSorted((a, b) => finalMetrics(b).likes - finalMetrics(a).likes).slice(0, 2);
  return [...new Set([...said.slice(0, 4), ...alike, ...loud])];
}

export async function sceneOf(post: StoredPost, author: StoredAccount): Promise<Scene> {
  return {
    earlier: author.isPlayer ? earlierBy(post) : [],
    pages: author.isPlayer ? await pagesAbout(post, author) : [],
    known: author.isPlayer
      ? recall({ about: post.text, limit: 6 }).filter(
          (line) =>
            !post.text ||
            (!line.includes(post.text.slice(0, 60)) &&
              (!/ replied to @/.test(line) || overlap(line, post.text) > 0.3))
        )
      : []
  };
}

export const sceneText = ({ earlier, pages, known }: Scene, now: Ms): string =>
  [
    `<earlier>\n${
      earlier
        .map(
          (p, i) =>
            `${i + 1}. ${describeAge(now - p.createdAt)} ago: ${postLine(p, { numbers: true, limit: 170 })}`
        )
        .join('\n') || '(nothing: this is their first post)'
    }\n</earlier>`,
    pages.length
      ? `<pages>\n${pages.map(({ url, text }, i) => `${i + 1}. ${url}, where it says now: ${text.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n')}\n</pages>`
      : '',
    known.length
      ? `<happened_lately to the author or elsewhere>\n${known.join('\n')}\n</happened_lately>`
      : ''
  ]
    .filter(Boolean)
    .join('\n');

/* ----------------------------------------------------- newcomers -------------------------------------------------- */

function ownHandle(wanted: string, name: string): string {
  const clean = (text: string): string => text.normalize('NFKD').replace(/\W/g, '').slice(0, 15);
  const base = [clean(wanted), clean(name)].find((one) => one.length >= 4) ?? `user${chaos.int(1000, 99999)}`;
  const taken = CATALOGUE.some(({ handle }) => cleanHandle(handle) === base.toLowerCase());
  if (!taken && !findAccount(base)) return base;
  return `${base.slice(0, 10)}_${chaos.int(100, 9999)}`;
}

/** Somebody steps out of the crowd, and stays: whoever has it in for the player does not forget them tomorrow. */
export function settle(newcomers: Newcomer[]): Map<string, { actor: Actor; spam: boolean }> {
  const found = new Map<string, { actor: Actor; spam: boolean }>();
  const looks = faces();
  for (const [i, one] of newcomers.slice(0, NEW.length).entries()) {
    if (!one.name.trim() || !one.is.trim()) continue;
    const id = newId('p');
    const actor = rememberActor({
      id,
      kind: 'persona',
      name: one.name.trim().slice(0, 50),
      real: false,
      simulatable: true,
      handles: { x: ownHandle(one.handle, one.name) },
      avatarUrl: looks.profile(id, one.picture),
      bio: one.bio.trim().slice(0, 160),
      occupation: one.is.trim().slice(0, 220),
      interests: [],
      voice: one.voice.trim().slice(0, 200),
      traits: {
        warmth: 0.3,
        skepticism: 0.6,
        humor: 0.5,
        generosity: 0.2,
        techSavvy: 0.5,
        temper: 0.5,
        activity: 0.8
      },
      reach: Math.round(clamp(one.followers, 0, one.spam ? 3000 : 400_000)),
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    });
    const account = accountOfActor(actor);
    patchAccount(account.id, (a) => void (a.verified = one.blue ? 'blue' : 'none'));
    found.set(NEW[i], { actor, spam: one.spam });
  }
  return found;
}

/* ------------------------------------------------------ choosing -------------------------------------------------- */

const wordsIn = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** The same thing said twice, or two sentences cut from one pattern. */
export function alike(a: string, b: string): boolean {
  const [x, y] = [wordsIn(a), wordsIn(b)];
  if (!x.length || !y.length) return a.trim() !== '' && a.trim() === b.trim();
  if (x.length < 3 || y.length < 3) return x.join(' ') === y.join(' ');
  if (x.slice(0, 3).join(' ') === y.slice(0, 3).join(' ')) return true;
  const other = new Set(y);
  const shared = new Set(x.filter((word) => other.has(word))).size;
  return shared / new Set([...x, ...y]).size > 0.5;
}

const stemsOf = (text: string): Set<string> =>
  new Set(
    wordsIn(text)
      .filter((word) => word.length > 3 || /\d/.test(word))
      .map((word) => word.slice(0, 5))
  );
/** Whether two points are one: most of what they are made of is the same. */
export function samePoint(a: string, b: string): boolean {
  const [x, y] = [stemsOf(a), stemsOf(b)];
  const shared = [...x].filter((stem) => y.has(stem)).length;
  return shared > 1 && shared / Math.min(x.size, y.size) >= 0.75;
}

/** Whoever makes a point somebody has made already keeps quiet. `made`: in earlier bunches. */
export function onePointEach<T extends Said>(entries: T[], made: string[] = []): T[] {
  const taken = [...made];
  return entries.map((entry) => {
    const point = entry.point?.trim().slice(0, 90);
    if (!point) return entry;
    if (taken.some((one) => one === point || samePoint(one, point))) return { ...entry, text: '', what: '' };
    taken.push(point);
    return { ...entry, point };
  });
}

/** The very same sentence under another post gives somebody away as a machine. "lol" does not. */
function saidElsewhere(text: string, actor: Actor | undefined): boolean {
  if (!actor || wordsIn(text).length < 4) return false;
  return postsBy(accountOfActor(actor).id, Infinity)
    .slice(0, 15)
    .some((one) => alike(one.text, text));
}

/**
 * Drops what people would not have written because it stood there already, and keeps the talk under the post itself: of
 * four comments at most one hangs under another. What answered a dropped one goes with it. Places stay as they were, so
 * the numbers in `to` still hold: first `existing`, then these. `older` ones have no number.
 */
export function select<T extends Said>(
  entries: T[],
  existing: { text: string }[] = [],
  older: { text: string }[] = [],
  /** Who wrote it. Their memory holds what they said elsewhere, and Haiku gladly lets them say it again. */
  writer?: (by: string) => Actor | undefined
): (T | undefined)[] {
  const before = [...existing, ...older].map(({ text }) => text);
  const out: (T | undefined)[] = [];
  let own = 0;
  let hanging = 0;
  for (const entry of entries) {
    const to = Math.round(entry.to);
    const target = to - existing.length - 1;
    const lost = to > 0 && target >= 0 && !out[target];
    const many = to > 0 && hanging + 1 > Math.max(1, own / 3);
    const text = withoutNote(entry.text.trim());
    if (
      lost ||
      many ||
      (!text && !readWith(entry)) ||
      (text && before.some((one) => alike(one, text))) ||
      saidElsewhere(text, writer?.(entry.by))
    ) {
      out.push(undefined);
      continue;
    }
    if (to > 0) hanging++;
    else own++;
    if (text) before.push(text);
    out.push({ ...entry, text });
  }
  return out;
}

/* ------------------------------------------------- what hangs on them --------------------------------------------- */

/** What hangs on it, in one value. Who only says that there is a GIF looks for what they wrote. */
export function readWith(entry: Said | undefined): { kind: string; what: string } | null {
  const kind = HANGING.find((one) => one === entry?.with);
  const what = entry?.what?.trim() || (kind === 'gif' ? entry?.text.trim().slice(0, 40) : '');
  return kind && what ? { kind, what } : null;
}

/** The most that fits on one line of a poll of X. */
const LONGEST_CHOICE = 25;
/** The answers of a poll. Its question sometimes stands in front of them once more, and is no answer. */
export function choicesIn(what: string): string[] {
  const labels = what
    .split(/\s*[/|\n]\s*/)
    .map((label) => label.replace(/^\s*(?:[-*•]|\d[.)])\s+/, '').trim())
    .filter(Boolean);
  const [first, ...answers] = labels;
  const asks = answers.length > 1 && (/[?:]$/.test(first) || first.length > LONGEST_CHOICE);
  return (asks ? answers : labels)
    .map((label) => {
      if (label.length <= LONGEST_CHOICE) return label;
      const cut = label.slice(0, LONGEST_CHOICE + 1);
      return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, LONGEST_CHOICE)).trim();
    })
    .slice(0, 4);
}

/** At most one drawing and one screenshot in one bunch, or the day's budget and the player's phone would feel it. */
export async function furnish(entries: (Said | undefined)[], scene: Scene): Promise<Extras[]> {
  const read = entries.map(readWith);
  const gifs = wantedGifs(
    read.map((one, i) =>
      one?.kind === 'gif'
        ? {
            words: one.what,
            means: [
              entries[i]?.point,
              entries[i]?.why,
              entries[i]?.text && `With the words: ${entries[i]?.text}`
            ]
              .filter(Boolean)
              .join('. ')
          }
        : undefined
    )
  );
  let drawn = false;
  let shot = false;
  return read.map((one, i): Extras => {
    if (gifs[i]) return { gif: gifs[i] };
    const number = Number(/\d+/.exec(one?.what ?? '')?.[0] ?? 0);
    const page = scene.pages[number - 1];
    switch (one?.kind) {
      case 'picture':
        if (drawn) return {};
        drawn = true;
        return { picture: one.what };
      case 'old': {
        const quoteId = scene.earlier[number - 1]?.id;
        return quoteId ? { quoteId } : {};
      }
      case 'page':
        if (shot || !page) return {};
        shot = true;
        return { shot: page.url };
      case 'link': {
        const entry = entries[i];
        if (page && entry && !entry.text.includes(page.url))
          entry.text = `${entry.text.trim()} ${page.url}`.trim();
        return {};
      }
      case 'poll': {
        const options = choicesIn(one.what);
        return options.length > 1 && entries[i]?.text.trim()
          ? { poll: { options: options.map((label) => ({ label, votes: 0 })), endsAt: clock.now() + DAY } }
          : {};
      }
      default:
        return {};
    }
  });
}

/** How the votes on somebody's poll come in. */
export const votesOn = (poll: XPost['poll'], at: Ms, views: number): Partial<StoredPost> =>
  poll
    ? {
        poll: { ...poll, endsAt: at + DAY },
        pollWaves: [
          {
            at,
            tau: 5 * HOUR,
            votes: poll.options.map(() => Math.round(views * chaos.float(0.01, 0.06) + chaos.float(0, 2)))
          }
        ]
      }
    : {};

/* ------------------------------------------------------- timing --------------------------------------------------- */

/**
 * When the i-th of n people writes: most while the post is young, the last long after. `soon` puts the first one within
 * the first minute, because somebody is always looking at the phone.
 */
export function momentOf(i: number, n: number, start: Ms, tau: Ms, soon = false): Ms {
  if (soon && i === 0) return start + chaos.float(12, 50) * 1000;
  const share = Math.min(0.97, (i + chaos.next()) / (n + 0.4)) ** 1.6;
  return start + Math.max(20_000, -Math.log(1 - share) * tau);
}
