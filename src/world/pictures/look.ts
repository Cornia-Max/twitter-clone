import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { parseVfsUrl } from '@/ui/media-url';
import { telling } from '../lookup/words';
import { load } from './files';
import { mayMove, sheetOf, twinOf } from './film';
import type { Lane } from '@/brain';
import type { Ms } from '@/contracts/common';
import type { Loaded, Visible } from './files';

/** What a picture shows, and what somebody says by sending it when it is one of those that say something. */
interface Meaning {
  text: string;
  /** Unknown for what was looked at before anybody asked for it; '' when it says nothing. */
  says?: string;
  tone?: string;
  /** The drawn or invented figure in it, and where that is from. */
  from?: string;
  /**
   * Which question it was asked (`ASKED`). Until the second one an insult was often taken for a silly picture, until the
   * third the words of one sender could pass for what it tells everybody.
   */
  asked?: number;
}

const ASKED = 3;
const KEEP = 300;
export const sights = createSlice('sights', () => ({ byUrl: {} as Record<string, Meaning & { at: Ms }> }));
/** Pictures in data: URLs are long; their fingerprint is enough. */
const keyOf = ({ url, posterUrl }: Visible): string => {
  const address = posterUrl ?? url;
  return address.length > 300 ? `${address.length}:${hash(address)}` : address;
};
/** A GIF an older version of this world looked at is looked at once more: it was often misunderstood. */
const isKnown = (item: Visible): boolean => {
  const sight = sights.get().byUrl[keyOf(item)];
  return !!sight && (item.kind !== 'gif' || sight.asked === ASKED);
};

/** Something is known about it, if only what its sender meant by it: enough for a comment among many. */
export const isSeen = (item: Visible): boolean => !!sights.get().byUrl[keyOf(item)];

/** What somebody typed to find a GIF says more about it than its title. Only until it has been looked at. */
const searched = new Map<string, string>();
export function foundBy(item: Visible, words: string): void {
  if (!words.trim()) return;
  if (searched.size > 60) searched.clear();
  searched.set(keyOf(item), oneLine(words).slice(0, 60));
}

/** The name its uploader gave it: Tenor puts it into the address. */
export function nameOf(url: string): string {
  const [, name] = /^https:\/\/media\d*\.tenor\.com\/[^/]+\/([^/?]+)\.\w+$/.exec(url) ?? [];
  if (!name) return '';
  try {
    return decodeURIComponent(name).replace(/[-_]+/g, ' ').trim();
  } catch {
    return '';
  }
}

const LOOK_SYSTEM = `You look at pictures for the people of this world who saw them, so that somebody who only has your words can react as if they had seen it.

shows: one to three plain sentences: what kind of picture it is (photo, screenshot, chart, meme, logo, drawing), what it shows, short readable text word for word, the numbers that matter, and anything striking, funny, wrong or embarrassing in it. No praise and no guesses about intent. Whoever reads about one picture does not know the others.
A sheet of small numbered frames is one GIF or film: tell what happens from the first frame to the last as one thing, in one or two sentences, without a word about frames, numbers or a sheet.
Never say or guess who a real person is, however famous: describe them the way a stranger would. Only a name that stands in the words that came with the picture may be used. Drawn and invented figures (cartoons, puppets, masks) are named.

people: true when real people can be seen in it, also actors in a film. Drawn figures, puppets and masks are no people.

from: the drawn or invented figure and what it is from ("Patrick Star, SpongeBob SquarePants"), or the name the meme is known by (find it first: it tells what people use it for). "" when there is none. With real people in it only what the words that came with it say, never what you recognise.

sent: true for everything somebody sends to say something with it: every GIF with a figure, a face, an animal, a gesture or a scene in it, a meme, a sticker, a reaction picture, whatever has a caption one would say to another. false for a photo, a screenshot, a chart, a logo, a drawing for its own sake, and a film or GIF that merely shows how a thing works or looks (a product, a screen, a place). With false, does, says and tone are "" and dim is false.

does: what everybody uses this one for, as a verb in two to six words ("mocks what was just said", "enjoys other people's quarrel", "walks out of it", "is swamped with work"). Not what the figure is doing with its props: what the SENDER is doing to the other person or admitting about themselves. The titles are written by a machine that does not get the joke. The name it was filed under and the words somebody searched for are from people and often say outright what it means.

dim: true when a drawn or invented figure in it looks stupid, empty-headed or clumsy or does something senseless (a thing on its head, drooling, a blank grin, nothing in its skull), however pleased it is with itself, and also when the words in it or with it call somebody stupid. That is a mirror held up to whoever gets it, and "does" is "calls them stupid". It is not a mirror when the figure sneaks off, hides, cries, laughs, dances, works, celebrates, or sits in the middle of a disaster, nor when a real person pulls a face: there it is the sender.

says: Picture this: you wrote something, and the only answer you get is this GIF. Put into the plainest words what you have just been told: one short sentence to your face, with "you" when it is about you, with "I" when the sender talks about themselves. Whoever is told they are dim hears "You are an idiot". Nothing that can be seen or read in the picture comes up in it: no thing, no gesture, no figure, no caption, no actor. No wit and nothing softened. Go by the whole course of it, from first to last: somebody who turns into a clown has made a fool of themselves. Whoever watches something with relish enjoys the trouble the others are in, and not a film. Used in two ways that are far apart: the usual one, then "or" and the other.
tone: one to three words for how that is said, such as mocking, fond, smug, sad, flirting, fed up, sarcastic.`;

const Sights = (count: number) =>
  z.object({
    pictures: z
      .array(
        z.object({
          shows: z.string(),
          people: z.boolean(),
          from: z.string().describe('a name of at most eight words, or ""'),
          sent: z.boolean(),
          does: z.string().describe('a verb and what it does, two to six words, or ""'),
          dim: z.boolean(),
          says: z.string().describe('one plain sentence of at most 12 words; "" only when "sent" is false'),
          tone: z.string().describe('one to three words, or ""')
        })
      )
      .describe(`exactly ${count}, in order`)
  });

/** What came with it, as far as it tells anything. */
function labelOf(item: Visible, i: number, picture: Loaded | null, moves: boolean): string {
  const kind = item.kind === 'gif' ? 'a GIF' : moves ? 'a film' : 'a picture';
  const name = nameOf(item.url);
  // A file from the player's phone has no title, but sometimes a name that says it all.
  const file = !item.alt?.trim() && parseVfsUrl(item.url)?.path.split('/').at(-1);
  const words = searched.get(keyOf(item));
  const came = [
    item.alt?.trim() && `title: "${oneLine(item.alt).slice(0, 200)}"`,
    file && `file name: "${oneLine(file).slice(0, 80)}"`,
    name && `filed under: "${name.slice(0, 80)}"`,
    words && `found by searching for: "${words}"`
  ].filter(Boolean);
  return `Picture ${i + 1} is ${kind}${picture ? '' : ' that could not be opened: go by the words that came with it'}. ${came.length ? `Came with it: ${came.join('; ')}.` : 'No words came with it.'}`;
}

/**
 * The parts of a name that stand in the words that came with a picture. Real people are in it, and nobody is named from
 * their face.
 */
const PLAIN = /^(memes?|scene|clip|film|movie|series|show|cartoon|reaction|character|the|from|with)$/;
function provenIn(name: string, came: string): string {
  const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const there = new Set(words(came));
  return name
    .split(/[,;()]/)
    .map((part) => part.trim())
    .filter((part) => {
      const telling = words(part).filter((word) => !PLAIN.test(word));
      return telling.length > 0 && telling.every((word) => there.has(word));
    })
    .join(', ');
}

interface View {
  picture: Loaded | null;
  moves: boolean;
}
async function open(item: Visible): Promise<View> {
  const twin = mayMove(item) ? twinOf(item) : null;
  const sheet = (await sheetOf(item)) ?? (twin && (await sheetOf(twin)));
  if (sheet) return { picture: sheet, moves: true };
  return { picture: (await load(item)) ?? (twin && (await load(twin))), moves: false };
}

/** Two who react to the same post look at its picture at the same moment: that is one look. */
const looking = new Map<string, Promise<void>>();

/** Looks at up to four pictures nobody has looked at yet. Afterwards `shown()` knows what is in them. */
export async function look(items: Visible[], lane: Lane = 'react'): Promise<void> {
  const unknown = [
    ...new Map(items.filter((item) => !isKnown(item)).map((item) => [keyOf(item), item])).values()
  ].slice(0, 4);
  const others = unknown.flatMap((item) => looking.get(keyOf(item)) ?? []);
  const fresh = unknown.filter((item) => !looking.has(keyOf(item)));
  if (fresh.length && brainAvailable(lane)) {
    const work = seeAll(fresh, lane).finally(() => {
      for (const item of fresh) looking.delete(keyOf(item));
    });
    for (const item of fresh) looking.set(keyOf(item), work);
    others.push(work);
  }
  await Promise.all(others);
}

/**
 * "Caught wearing the bottle like a hat": that is the picture once more and not what it says. Words it is filed under or
 * was searched by are said with it, whatever can be seen.
 */
function onlyDescribes({ says, shows }: { says: string; shows: string }, came: string): boolean {
  const seen = telling(shows.replace(/["“][^"”]*["”]/g, ''));
  const known = telling(came);
  return telling(says).some((word) => word.length > 3 && seen.includes(word) && !known.includes(word));
}

async function seeAll(items: Visible[], lane: Lane, again = false): Promise<void> {
  const views = await Promise.all(items.map(open));
  const seen = items.flatMap((item, i) =>
    // What a GIF is called still tells what it says; a photo nobody can open tells nothing.
    views[i].picture || (item.kind === 'gif' && (item.alt?.trim() || nameOf(item.url)))
      ? [{ item, ...views[i] }]
      : []
  );
  if (!seen.length) return;
  try {
    const { pictures } = await brain.json({
      task: 'world.look',
      lane,
      system: LOOK_SYSTEM,
      pictures: seen.flatMap(({ picture }, i) =>
        picture ? [{ label: `Picture ${i + 1}`, ...picture.sight }] : []
      ),
      prompt: `${seen.map(({ item, picture, moves }, i) => labelOf(item, i, picture, moves)).join('\n')}\nTell what ${seen.length === 1 ? 'it shows and says' : `each of the ${seen.length} shows and says, in order`}.${again ? ' Somebody chose this to say something with it to somebody else, so "sent" is true and "says" is never empty here. Nothing that can be seen in it stands in "says", no thing and no gesture: only what the sender tells the other one, or admits about themselves. If the figure in it is dim or does something senseless, "says" tells whoever gets it that they are stupid, with "you".' : ''}`,
      schema: Sights(seen.length),
      maxTokens: 2000
    });
    const mute: Visible[] = [];
    seen.forEach(({ item }, i) => {
      const sight = pictures[i];
      if (!sight?.shows.trim()) return;
      // Nobody searches for a GIF that says nothing. Told on as a mere description, an insult is laughed at. A clip of
      // one's own may really only show something.
      const chosen =
        sight.sent || (item.kind === 'gif' && (sight.dim || !!nameOf(item.url) || !!sight.from.trim()));
      const filed = `${nameOf(item.url)} ${searched.get(keyOf(item)) ?? ''}`;
      const spoken =
        sight.says.trim() && (!sight.dim || /\byou/i.test(sight.says)) && !onlyDescribes(sight, filed);
      if (chosen && !spoken && !again) return void mute.push(item);
      const came = `${item.alt ?? ''} ${filed}`;
      keepSight(item, {
        ...sight,
        from: sight.people ? provenIn(sight.from, came) : sight.from,
        ...(!chosen && { says: '', tone: '' })
      });
    });
    if (mute.length) await seeAll(mute, lane, true);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

/**
 * Remembers what is in a picture, so that nobody has to look again. What the one who sends a GIF makes of it holds until
 * somebody else has to understand it: then it is looked at, for they mean it their own way.
 */
export function keepSight(
  item: Visible,
  { shows, says, tone, from }: Record<'shows' | 'says' | 'tone' | 'from', string>,
  bySender = false
): void {
  if (bySender && sights.get().byUrl[keyOf(item)]) return;
  const line = (text: string, most: number): string => oneLine(text).slice(0, most).trim();
  sights.set((s) => {
    s.byUrl[keyOf(item)] = {
      text: shows.trim().slice(0, 700),
      says: line(says, 180)
        .replace(/^["“]|["”]$/g, '')
        .replaceAll('"', "'"),
      tone: line(tone, 40),
      from: line(from, 80),
      ...(!bySender && { asked: ASKED }),
      at: clock.now()
    };
    const old = Object.entries(s.byUrl).sort(([, a], [, b]) => b.at - a.at);
    for (const [key] of old.slice(KEEP)) delete s.byUrl[key];
  });
  if (!bySender) searched.delete(keyOf(item));
}

/**
 * What a picture tells whoever sees it, for a prompt. What it says comes first: that is what people react to. What can be
 * seen in a GIF that says something is left out: whoever reads of a bottle on a head jokes about bottles and overhears
 * the insult. A meme that is a still picture is read word for word. Without a look at it, what it is called.
 */
export function shown(item: Visible): string | undefined {
  const sight = sights.get().byUrl[keyOf(item)];
  if (!sight || (item.kind === 'gif' && sight.says === undefined)) {
    const name = nameOf(item.url);
    const title = item.alt?.trim() || sight?.text;
    return (name && title ? `${title} (known as "${name}")` : title || name) || undefined;
  }
  const { text, says, tone, from } = sight;
  if (!says) return text;
  const how = [tone, from].filter(Boolean).join('; ');
  return `usually sent to say "${says}"${how ? ` (${how})` : ''}${item.kind === 'gif' ? '' : `. It shows: ${text}`}`;
}

/** Words and pictures as one thing that was said, for what is remembered and told on: `nice one [GIF: "You fool"]`. */
export const inWords = (text: string, media: Visible[] = []): string =>
  [
    text.trim(),
    ...media.map((item) => {
      const says = sights.get().byUrl[keyOf(item)]?.says;
      const what = says ? `"${says}"` : shown(item)?.slice(0, 120);
      return `[${item.kind === 'gif' ? 'GIF' : item.kind}${what ? `: ${what}` : ''}]`;
    })
  ]
    .filter(Boolean)
    .join(' ');

/**
 * For the end of a conversation whose newest words are nothing but a GIF. Read as a description it gets "what do you
 * mean?" for an answer, and the insult or the joke in it is lost.
 */
export function saidWithout(words = '', toAll = false): string {
  const says = /usually sent to say "([^"]+)"/.exec(words)?.[1];
  const rest = words.replace(/\[[^\]]*\]/g, '').trim();
  if (!says || rest) return '';
  return `The newest message has no words, and it needs none: with it the sender says "${says}" to ${toAll ? 'everybody who follows them' : 'them'}, or whatever that becomes after what was said before. It lands as if it had been said out loud, by this sender, now. They show what it does to them the way they would (hurt, cold, laughing, giving it back), and never ask what it is supposed to mean.`;
}
