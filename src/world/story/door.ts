import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { oddDates } from './dates';
import { LINE, TAG, unmarked, WHO } from './marks';
import { isOut, matterOf, stories } from './state';
import type { Actor } from '@/contracts/actors';
import type { Party, Story } from './state';

/*
 * The one door through which everybody learns what is true. Every question to Claude goes through it (src/brain): what is
 * public reaches whoever talks about it, what only some know stands next to their name and nowhere else.
 *
 * Whoever writes a card of somebody puts `insideMark(actor)` into it. The mark is empty for everybody who knows nothing, and
 * is replaced here by what they know, if the question has to do with it.
 */

/** Who somebody is to a story. Set by ./who, which knows the people; this file is loaded before them. */
let sideOf: (story: Story, actor: Actor) => Party | true | undefined = () => undefined;
export const setSides = (find: typeof sideOf): void => void (sideOf = find);

const MARK = /⟦inside:([^⟧]*)⟧/g;
/** At most so much of one question is about stories: some 120 tokens each. */
const MOST = 520;

/** For the card of somebody in a prompt: a mark for whoever knows more than the public, '' for everybody else. */
export function insideMark(actor: Actor | undefined): string {
  if (!actor) return '';
  const { items } = stories.get();
  if (!items.length) return '';
  const known = items.flatMap((story, i) => {
    if (story.goneAt || story.known === 'me') return [];
    const side = sideOf(story, actor);
    return side ? [`${i}${side === true ? '' : `/${story.parties.indexOf(side)}`}`] : [];
  });
  return known.length ? `⟦inside:${known.join(' ')}⟧` : '';
}

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const tests = new Map<string, RegExp>();
function says(text: string, word: string): boolean {
  let test = tests.get(word);
  if (!test) {
    if (tests.size > 800) tests.clear();
    // 'contract' is also said by who writes 'contracts'; three letters stand for themselves.
    test = new RegExp(
      `(?<![\\p{L}\\p{N}])${escape(plain(word))}${word.length > 3 ? '' : '(?![\\p{L}\\p{N}])'}`,
      'u'
    );
    tests.set(word, test);
  }
  return test.test(text);
}

/** How many of the words that belong to a story stand in a text. */
export function touches(story: Pick<Story, 'calls' | 'parties'>, text: string): number {
  const where = plain(text);
  const words = new Set(
    [...story.calls, ...story.parties.map(({ name }) => name)]
      .map((word) => word.trim())
      .filter((w) => w.length > 1)
  );
  let hits = 0;
  // 'trump' and 'donald trump' are one word for one thing.
  const seen: string[] = [];
  for (const word of [...words].sort((a, b) => b.length - a.length))
    if (!seen.some((long) => plain(long).includes(plain(word))) && says(where, word)) {
      hits++;
      seen.push(word);
    }
  return hits;
}

/** What everybody gets with every question says nothing about what this one is about. */
const talkOf = (prompt: string): string =>
  prompt
    .replace(/<world>[\s\S]*?<\/world>/g, '')
    .replace(/<(powers|abilities|news|real_news)>[\s\S]*?<\/\1>/g, '');

const short = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most).replace(/\s+\S*$/, '')} ...`;

const when = (story: Story): string => {
  const ended = story.endedAt
    ? ` until ${new Date(story.endedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}, not any more`
    : '';
  return `${story.sinceText ? `since ${story.sinceText}` : 'for some time'}${ended}`;
};
/** For a while people remember that they have not always known it. */
const heard = ({ newsAt }: Story): string =>
  newsAt && clock.now() - newsAt < 30 * DAY
    ? `, but it only became known on ${new Date(newsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`
    : '';

/** The matter itself, as far as there is room. */
const core = (story: Story, most = MOST - 60): string =>
  short(
    matterOf(story.facts)
      .map(({ text }) => oneLine(text))
      .join(' '),
    most
  );

/** For src/brain/knowledge: what anybody could know about what is being talked about. */
export function publicLines(words: string): string {
  const { items } = stories.get();
  const open = items.filter((story) => isOut(story));
  if (!open.length) return '';
  const talk = talkOf(words);
  const found = open
    .map((story) => ({ story, hits: touches(story, talk) }))
    .filter(({ hits }) => hits >= 2)
    .sort((a, b) => b.hits - a.hits || b.story.at - a.story.at)
    .slice(0, 2);
  // A picture of such a sentence travels without its mark: nobody who exists is heard on a war that is none.
  const hush = found.some(({ story }) => story.grave && !story.goneAt)
    ? '\nOnly invented people say anything about it: no real person, office, company or newsroom is quoted on it or posts about it.'
    : '';
  const lines = found
    .map(({ story }) =>
      story.goneAt
        ? `What was reported about "${oneLine(story.title)}" was a rumour. Nobody could ever show that anything like it happened.`
        : story.known === 'everybody'
          ? `Widely known, and nobody doubts that it is so, ${when(story)}${heard(story)}: ${core(story, found.length > 1 ? 260 : 400)} Nobody asks for a source, a proof, a number or a contract${story.accuses ? ', though whoever it blames may deny their part' : ''}: people say what they think of it, what it means for them, or joke.`
          : `It has come out and people talk about it (${when(story)}), those concerned have their own version: ${core(story, found.length > 1 ? 260 : 380)}`
    )
    .join('\n');
  return `${lines}${hush}`;
}

/** Puts next to each name what that person knows and nobody else in the question. */
function placed(prompt: string): string {
  const { items } = stories.get();
  const talk = talkOf(prompt.replace(MARK, ''));
  const used = new Map<Story, number>();
  const cost = { left: MOST };
  const text = prompt.replace(MARK, (_, list: string) => {
    const lines = list.split(' ').flatMap((one) => {
      const [i, p] = one.split('/').map(Number);
      const story = items[i];
      if (!story || story.goneAt || touches(story, talk) < 1) return [];
      const number = used.get(story) ?? used.size + 1;
      if (!used.has(story)) {
        if (used.size === 2) return [];
        used.set(story, number);
      }
      const party = Number.isInteger(p) ? story.parties[p] : undefined;
      const own = party
        ? story.facts.filter(({ of }) => of === party.name).map(({ text: t }) => oneLine(t))
        : [];
      const side = own.length && cost.left > 0 ? ` Their side of it: ${short(own.join(' '), 180)}` : '';
      cost.left -= side.length;
      return [`Knows matter ${number} from the inside.${side}`];
    });
    return lines.join(' ');
  });
  if (!used.size) return text;
  const matters = [...used].map(([story, number]) =>
    isOut(story)
      ? `Matter ${number}: ${oneLine(story.title)}. Everybody knows it. How it was for one side stands only in that one's own lines: nobody else knows that part or hints at it.`
      : `Matter ${number}, true, ${when(story)}, NOT public: ${core(story, 320)} Only whoever's own lines say that they know it does; nobody else here has any idea, and nothing they say may hint at it.`
  );
  return `<known_to_few>\n${matters.join('\n')}\nThose who know behave as they really would: asked for it they do not simply confirm it, and whether they dodge, lie, brag, get nervous or let something slip follows from who they are.\n</known_to_few>\n${text}`;
}

/** Stands in what ./check has found out about a file: then the dates are in there already. */
export const CHECKED = 'Whoever looks into these files finds';
const HAS_FILE = /\[(?:Attachment|file|image|gif)\b|<file name=/;
/** What somebody sent, without what the world itself has written around it. */
const filesIn = (prompt: string): string =>
  [...prompt.matchAll(/<file name=[^>]*>([\s\S]*?)<\/file>|\[(?:file|image): ([\s\S]*?)\](?=\s|$)/g)]
    .map(([, file = '', words = '']) => `${file}\n${words}`)
    .join('\n')
    // Messages are indented in a prompt.
    .replace(/\n {4}/g, '\n');
/** A watermark is for whoever sees the picture outside of the game. In here it would be all that anybody talks about. */
const STAMP = /[^.\n]*\bSIMULATED\b[^.\n]*(?:\.|(?=\n)|$)/g;

/** Every question to Claude, on its way out. */
export function throughTheDoor<T extends { prompt: string }>(request: T): T {
  let { prompt } = request;
  if (prompt.includes('⟦inside:')) prompt = placed(prompt);
  if (prompt.includes(TAG) || prompt.includes(WHO) || prompt.includes(LINE)) prompt = unmarked(prompt);
  if (HAS_FILE.test(prompt)) {
    if (/\bSIMULATED\b/.test(prompt)) prompt = prompt.replace(STAMP, '');
    const odd = prompt.includes(CHECKED) ? [] : oddDates(filesIn(prompt), clock.now());
    if (odd.length)
      prompt += `\n<looked_twice>\nSomebody who looks at the dates in what was sent finds: ${odd.map(oneLine).join(' ')} Not everybody looks.\n</looked_twice>`;
  }
  return prompt === request.prompt ? request : { ...request, prompt };
}

/**
 * For those who write or decide in the player's name: what the player knows and others do not, so that nothing is given
 * away by accident. `to`: whoever it is written to.
 */
export function playerKnows(words: string, to?: Actor): string {
  const found = stories
    .get()
    .items.filter((story) => !story.goneAt && !isOut(story))
    .map((story) => ({ story, hits: touches(story, words) }))
    .filter(({ hits }) => hits >= 2)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 1);
  return found
    .map(({ story }) => {
      const side = to && story.known !== 'me' ? sideOf(story, to) : undefined;
      return `The player knows, and it is not public (${when(story)}): ${core(story, 300)} ${
        story.known === 'me'
          ? 'Nobody else knows it.'
          : to
            ? `${to.name} ${side ? 'knows it too' : 'does not know it'}.`
            : 'Only those involved know it.'
      } It is not mentioned unless the player wants it said.`;
    })
    .join('\n');
}
