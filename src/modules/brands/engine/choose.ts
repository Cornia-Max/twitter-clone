import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { isProud, LISTENERS, linesAbout, listenerOf, opponentsOf, sameHouse } from './list';
import type { Ms } from '@/contracts/common';
import type { Listener } from './list';

/** One post of the player, as far as it matters for who comes. */
export interface Heard {
  id: string;
  /** With what is on its pictures and what it quotes. */
  text: string;
  /** Handles it is directed at: with an @, or whose post it answers or quotes. */
  addressed: string[];
  /** The player turned to them, and they answer that by themselves: they do not drop by here a second time. */
  answering?: string[];
  /** Who has already said something in this thread, and how often. */
  spoke: Record<string, number>;
  /** An answer below somebody's post: nobody new drops by there. */
  isReply: boolean;
  followers: number;
  country?: string;
  at: Ms;
  /** The post comes from the account of a company: its own house does not drop by, its opponents do. */
  author?: string;
  /** The accounts of every company the player runs, whichever of them the post is from. */
  own?: string[];
  /** Whoever governs where the post is about, when that is not America. */
  leader?: string;
  /** The player tells in public what one of them has offered: the others want to be in on it. */
  bidding?: boolean;
  /** They show something they have just started, and these companies help founders. One of them is always there. */
  patrons?: string[];
}

export interface Guest {
  handle: string;
  /** In our list; otherwise somebody the player named who has to be looked up. */
  listener?: Listener;
  why: 'addressed' | 'named' | 'rival' | 'passing' | 'house';
  /** Says something about this post, that much is settled. What, is theirs. */
  speaks?: boolean;
  /** How often they have already answered in this thread. */
  turn: number;
}

/** Names that are also ordinary words. They count only the way a name is written. */
const ORDINARY =
  /^(target|visa|ford|dell|chase|subway|unity|linear|render|railway|sprite|calm|hinge|gap|united|zoom|steam|sentry|puma|delta|apple|flow|on|nothing|theo|casey|jason|expedia|converse|minecraft|snickers|citi|puma|discord|intel|x|sony|crocs|tinder|instagram|replit|cohere|juici|ups|hp|uber|wise|monster|cursor|claude|runway|canva|framework|notion|docker|slack|figma|stripe|square|shell|shopify|oreo|gemini|grace|bumble|lyft|tide|dove|corvette|pilot|naval|amd|gap|ihop|duo|yc|hbo|jeep|kia|razer|switch 2|musk|vance|snoop|railway|neon)$/i;
/** Never by name alone: "On", "Nothing beats this" say nothing about a company. */
const NEVER_BY_NAME = /^(on|nothing|theo|casey|jason|calm|render|tonka)$/i;

const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]?");

const patterns = new Map<string, RegExp[]>();
function patternsOf(listener: Listener): RegExp[] {
  const known = patterns.get(listener.handle);
  if (known) return known;
  const names = NEVER_BY_NAME.test(listener.name) ? [] : [listener.name];
  const made = [...names, ...listener.words].map((one) => {
    const plain = ORDINARY.test(one);
    // "iPhone's", "Nikes": what belongs to them, and more than one of it.
    return new RegExp(`(?<![\\p{L}\\p{N}@])${escape(one)}(?:['’]?s)?(?![\\p{L}\\p{N}])`, plain ? 'u' : 'iu');
  });
  patterns.set(listener.handle, made);
  return made;
}

/** Everybody a text speaks of without an @, in the order they stand there. */
export function namedIn(text: string, country?: string): Listener[] {
  // Links and handles are not what somebody says about a company.
  const said = text.replace(/https?:\/\/\S+/g, ' ').replace(/@\w+/g, ' ');
  return LISTENERS.filter((one) => !one.country || one.country === country)
    .flatMap((one) => {
      const at = Math.min(
        ...patternsOf(one).map((pattern) => {
          const index = said.search(pattern);
          return index < 0 ? Infinity : index;
        })
      );
      return at < Infinity ? [{ one, at }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ one }) => one);
}

/** Moments a day in which somebody well known stops at a post that does not name them. */
export const momentsPerDay = (followers: number): number => 2 + Math.floor(Math.log10(followers + 1) * 0.8);

/** Interest in one conversation fades: a few turns, then hardly anybody still answers. */
const STAYS = [1, 1, 1, 0.9, 0.6, 0.25, 0.1];
const MOST = 5;
/** Accounts that never talk to anybody do it once in a blue moon, and that is news. */
const BLUE_MOON = 0.02;

/** The more somebody is the first name everybody thinks of on a subject, the sooner it is them. */
const FIRST: Record<string, number> = {
  realdonaldtrump: 30,
  elonmusk: 3,
  sama: 3,
  ylecun: 2,
  garymarcus: 2,
  clementdelangue: 2,
  levelsio: 2,
  rauchg: 2,
  dhh: 2,
  paulg: 2,
  mcuban: 2
};
/** The order in which subjects count when a post is about several. */
const WEIGHT = [
  'those who govern',
  'people in ai',
  'founders and investors',
  'journalists',
  'tools for builders',
  'ai labs'
];
const weightOf = (line: string): number => (WEIGHT.includes(line) ? WEIGHT.length - WEIGHT.indexOf(line) : 0);

/** Who listens when a known company speaks about itself. Everywhere else it is the others in the same business. */
const LISTENS: Record<string, string> = {
  'ai labs': 'people in ai',
  'tools for builders': 'founders and investors',
  apps: 'founders and investors'
};
/** Somebody speaks for a company, not about their breakfast. */
const FOR_US = /\b(we|we['’]\w+|our|ours|us|wir|unser\w*|uns|nosotros|nuestr\w+|nous|notre|nos)\b/i;

const AMERICA =
  /\b(americans?|u\.?s\.?a?|united states|trump|vance|white house|washington|congress|tariffs?|texas|california|ohio|pennsylvania|michigan|florida|georgia|arizona|nevada|new york|illinois|indiana|wisconsin|tennessee|carolina|virginia|alabama|kentucky|missouri|iowa|kansas|utah|oregon|detroit|pittsburgh|cleveland|chicago|austin|houston|dallas|atlanta|phoenix|miami|seattle|boston)\b/i;

/**
 * Who may say something about a post, and who does for sure. The code settles that somebody comes when a moment is due;
 * the words, and whether the others open their mouth, are theirs. The same post always finds the same people, also when
 * Claude could not be asked at the first try. `moments`: when somebody last came by unasked, and who.
 */
export function guestsFor(heard: Heard, moments: { at: Ms; handle: string }[]): Guest[] {
  const { text, spoke, followers, at, author, own = author ? [author] : [], bidding } = heard;
  const random = rng(`brands:${heard.id}`);
  const guests = new Map<string, Guest>();
  const isOwn = (handle: string): boolean => own.some((one) => sameHouse(one, handle));
  const answering = new Set(heard.answering?.map((handle) => handle.toLowerCase()));
  const add = (handle: string, why: Guest['why'], speaks = false): void => {
    const key = handle.toLowerCase();
    if (guests.has(key) || answering.has(key) || guests.size >= MOST) return;
    const listener = listenerOf(handle);
    guests.set(key, { handle, listener, why, turn: (spoke[key] ?? 0) + 1, ...(speaks && { speaks }) });
  };
  const country = ({ country: home }: Listener): boolean => !home || home === heard.country;

  for (const handle of heard.addressed) {
    const listener = listenerOf(handle);
    const turn = spoke[handle.toLowerCase()] ?? 0;
    if (random.chance(listener?.silent ? BLUE_MOON : (STAYS[turn] ?? 0.04)))
      add(handle, isOwn(handle) ? 'house' : 'addressed', turn < 2 && !!listener);
  }
  // The company's own second account has nothing to add under its own news.
  const named = namedIn(text, heard.country)
    .filter(({ handle }) => !isOwn(handle))
    .slice(0, 3);
  named.forEach(({ handle, silent }, i) => {
    if (random.chance(silent ? BLUE_MOON : 0.95)) add(handle, 'named', !i && !heard.isReply);
  });
  if (heard.isReply) return [...guests.values()];

  // Two who come to the same post are one moment.
  const today = new Set(moments.map((one) => one.at).filter((then) => at - then < DAY && then <= at)).size;
  const often = momentsPerDay(followers);

  // The one everybody thinks of when somebody says the other name cannot leave it alone, about every second time.
  const about = [
    ...[...guests.values()].filter(({ why }) => why !== 'house').map(({ listener }) => listener),
    author ? listenerOf(author) : undefined
  ].filter((one): one is Listener => !!one && !one.person);
  const near = about
    .flatMap(({ handle }) => opponentsOf(handle).slice(0, 3))
    .filter(
      (one) => !one.silent && country(one) && !isOwn(one.handle) && !guests.has(one.handle.toLowerCase())
    );
  if (near.length && (bidding || (today <= often && random.chance(0.5)))) {
    const rival = random.pick(near);
    add(rival.handle, 'rival', true);
  }

  const patrons = (heard.patrons ?? []).filter(
    (handle) => !isOwn(handle) && !guests.has(handle.toLowerCase())
  );
  if (patrons.length && today < often) add(random.pick(patrons), 'passing');

  const lines = [...linesAbout(text)].sort((a, b) => weightOf(b) - weightOf(a));
  // "We will never sell your data" names no subject. From the head of a known company it is news to the whole trade.
  const trade = listenerOf(own.find((one) => listenerOf(one)) ?? '')?.line;
  if (!lines.length && trade && FOR_US.test(text)) lines.push(LISTENS[trade] ?? trade);
  const chance = !today ? 0.95 : today >= often ? 0 : Math.min(0.9, 0.5 + often * 0.06);
  if (!lines.length || !random.chance(chance)) return [...guests.values()];
  const lately = new Set(moments.filter((one) => at - one.at < 3 * DAY).map(({ handle }) => handle));
  const fits = LISTENERS.filter(
    (one) =>
      !one.silent &&
      lines.includes(one.line) &&
      !lately.has(one.handle) &&
      !answering.has(one.handle.toLowerCase()) &&
      country(one) &&
      !isOwn(one.handle)
  );
  // Of what a company says about its own trade the people of that trade take notice, not every firm in it.
  const strangers = author ? fits.filter((one) => one.person || one.line !== listenerOf(author)?.line) : fits;
  const from = (line: string, most: number): Listener[] => {
    const there = strangers.filter((one) => one.line === line);
    const picked: Listener[] = [];
    while (picked.length < most && there.length) {
      const one = random.weighted(
        there.map((item) => ({ item, weight: FIRST[item.handle.toLowerCase()] ?? 1 }))
      );
      picked.push(...there.splice(there.indexOf(one), 1));
    }
    return picked;
  };
  const [first] = lines;
  // Whoever is named already and speaks has the floor; then a passer-by may join in and does not have to.
  const free = !answering.size && ![...guests.values()].some(({ speaks }) => speaks);
  if (first === 'those who govern' && heard.leader && !AMERICA.test(text)) add(heard.leader, 'passing', free);
  const passing = [
    ...from(first, isProud(first) ? 2 : 1),
    ...lines.slice(1, 3).flatMap((line) => from(line, 1))
  ];
  passing.slice(0, 3).forEach(({ handle }, i) => {
    add(handle, 'passing', !i && free && isProud(first) && !guests.has(heard.leader?.toLowerCase() ?? ''));
  });
  return [...guests.values()];
}
