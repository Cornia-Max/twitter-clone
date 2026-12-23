import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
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
}

const KEEP = 300;
const sights = createSlice('sights', () => ({ byUrl: {} as Record<string, Meaning & { at: Ms }> }));
/** Pictures in data: URLs are long; their fingerprint is enough. */
const keyOf = ({ url, posterUrl }: Visible): string => {
  const address = posterUrl ?? url;
  return address.length > 300 ? `${address.length}:${hash(address)}` : address;
};
/** An older version of this world saw one frame of a GIF, or none, and took it for a photo. */
const isKnown = (item: Visible): boolean => {
  const sight = sights.get().byUrl[keyOf(item)];
  return !!sight && (item.kind !== 'gif' || sight.says !== undefined);
};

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

people: true when real people can be seen in it, also actors in a film.

from: the drawn or invented figure and what it is from ("Patrick Star, SpongeBob SquarePants"), or the name the meme is known by (find it first: it tells what people use it for). "" when there is none. With real people in it only what the words that came with it say, never what you recognise.

known_for: what that figure, that gesture or that meme is known for, in two to six words ("the dimmest one in town", "making fun of what was said", "watching a quarrel with pleasure"). "" for a photo, a screenshot and a chart.

face: for a GIF, a meme, a sticker or a reaction picture, whose state it holds up. What came up in a search for GIFs, or has a caption somebody would say to somebody else, always has one of the first three. "nobody" for a photo, a screenshot, a chart, a logo, a drawing for its own sake, and a film that merely shows something.
- "theirs": the sender holds up a mirror to whoever gets it: this is you. So with every figure that looks stupid, empty-headed, clumsy or ridiculous, above all one that is known for being dim or does something senseless. That it smiles or looks blank belongs to the joke: too dumb to notice. It is not about being fine, and the point is stupidity. A real person who merely pulls a face, stares or blinks is not that: it is the sender's own face.
- "mine": the sender's own reaction to what they just read or saw: a face, a gesture, an exit, somebody watching, crying, sweating, cheering, showing off. A figure who takes the blame or makes a fool of itself step by step can be the sender too, when the meme is used like that. Whoever sneaks off, hides or vanishes is always the sender, however dim the figure is otherwise: they want nothing to do with it.
- "the situation": what goes on around both: chaos, fire, everything falling apart and somebody in the middle of it acting as if nothing were wrong. The sender is in it too and speaks for themselves or for both, not about "you".

point: the picture put into one or two words for what it calls somebody, admits or feels, such as relief, boredom, cowardice, stupidity, triumph. "" when face is "nobody".

says: that point in the plainest words, as the sender would say it to the other person's face without any picture: one short sentence. "" when face is "nobody". Nothing that can be seen or read in the picture comes up in it: no thing, no gesture, no figure, no caption. No wit and nothing softened either: for "stupidity" held up to somebody it is simply "You are an idiot". For a well-known meme it is what everybody uses it for. Go by the whole course of it, from first to last, not by one gesture on the way: somebody who turns into a clown has made a fool of themselves. Used in two ways that are far apart: the usual one, then "or" and the other.
The titles are written by a machine that does not get the joke. The name it was filed under and the words somebody searched for are from people and often say outright what it means.
tone: one to three words for how that is said, such as mocking, fond, smug, sad, flirting, fed up, sarcastic. "" where says is "".`;

const Sights = (count: number) =>
  z.object({
    pictures: z
      .array(
        z.object({
          shows: z.string(),
          people: z.boolean(),
          from: z.string().describe('a name of at most eight words, or ""'),
          known_for: z.string().describe('two to six words, or ""'),
          face: z.enum(['theirs', 'mine', 'the situation', 'nobody']),
          point: z.string().describe('one or two words, or ""'),
          says: z.string().describe('one plain sentence of at most 12 words; "" only with face "nobody"'),
          tone: z.string().describe('one to three words, or ""')
        })
      )
      .describe(`exactly ${count}, in order`)
  });

/** What came with it, as far as it tells anything. */
function labelOf(item: Visible, i: number, picture: Loaded | null, moves: boolean): string {
  const kind = item.kind === 'gif' ? 'a GIF' : moves ? 'a film' : 'a picture';
  const name = nameOf(item.url);
  const words = searched.get(keyOf(item));
  const came = [
    item.alt?.trim() && `title: "${oneLine(item.alt).slice(0, 200)}"`,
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
      prompt: `${seen.map(({ item, picture, moves }, i) => labelOf(item, i, picture, moves)).join('\n')}\nTell what ${seen.length === 1 ? 'it shows and says' : `each of the ${seen.length} shows and says, in order`}.${again ? ' Somebody chose this GIF to say something with it to somebody else: "says" is never empty here.' : ''}`,
      schema: Sights(seen.length),
      maxTokens: 2000
    });
    const mute: Visible[] = [];
    seen.forEach(({ item }, i) => {
      const sight = pictures[i];
      if (!sight?.shows.trim()) return;
      // Nobody searches for a GIF that says nothing. Told on as a mere description, an insult is laughed at. A clip of
      // one's own may really only show something.
      const chosen = item.kind === 'gif' && (sight.face !== 'nobody' || !!nameOf(item.url));
      if (chosen && !sight.says.trim() && !again) return void mute.push(item);
      const came = `${item.alt ?? ''} ${nameOf(item.url)} ${searched.get(keyOf(item)) ?? ''}`;
      const silent = sight.face === 'nobody' && item.kind !== 'gif';
      keepSight(item, {
        ...sight,
        from: sight.people ? provenIn(sight.from, came) : sight.from,
        ...(silent && { says: '', tone: '' })
      });
    });
    if (mute.length) await seeAll(mute, lane, true);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

/** Remembers what is in a picture, so that nobody has to look again. */
export function keepSight(
  item: Visible,
  { shows, says, tone, from }: Record<'shows' | 'says' | 'tone' | 'from', string>
): void {
  const line = (text: string, most: number): string => oneLine(text).slice(0, most).trim();
  sights.set((s) => {
    s.byUrl[keyOf(item)] = {
      text: shows.trim().slice(0, 700),
      says: line(says, 180).replace(/^["“]|["”]$/g, ''),
      tone: line(tone, 40),
      from: line(from, 80),
      at: clock.now()
    };
    const old = Object.entries(s.byUrl).sort(([, a], [, b]) => b.at - a.at);
    for (const [key] of old.slice(KEEP)) delete s.byUrl[key];
  });
  searched.delete(keyOf(item));
}

/**
 * What a picture tells whoever sees it, for a prompt. What it says comes first: that is what people react to. Without a
 * look at it, what it is called.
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
  return `usually sent to say "${says}"${how ? ` (${how})` : ''}. It shows: ${text}`;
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
export function saidWithout(words = ''): string {
  const says = /usually sent to say "([^"]+)"/.exec(words)?.[1];
  const rest = words.replace(/\[[^\]]*\]/g, '').trim();
  if (!says || rest) return '';
  return `The newest message has no words, and it needs none: with it the sender says "${says}" to them, or whatever that becomes after what was said before. It lands as if it had been said out loud, by this sender, now. They show what it does to them the way they would (hurt, cold, laughing, giving it back), and never ask what it is supposed to mean.`;
}
