import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { LISTENERS, linesAbout, listenerOf } from './list';
import type { Ms } from '@/contracts/common';
import type { Listener } from './list';

/** One post of the player, as far as it matters for who comes. */
export interface Heard {
  id: string;
  /** With what is on its pictures and what it quotes. */
  text: string;
  /** Handles it is directed at: with an @, or whose post it answers or quotes. */
  addressed: string[];
  /** Who has already said something in this thread, and how often. */
  spoke: Record<string, number>;
  /** An answer below somebody's post: nobody new drops by there. */
  isReply: boolean;
  followers: number;
  country?: string;
  at: Ms;
}

export interface Guest {
  handle: string;
  /** In our list; otherwise somebody the player named who has to be looked up. */
  listener?: Listener;
  why: 'addressed' | 'named' | 'rival' | 'passing';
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
const MOST = 6;

/**
 * Who may say something about a post. Decides only who has it in front of them; whether they open their mouth is theirs.
 * The same post always finds the same people, also when Claude could not be asked at the first try.
 * `moments`: when somebody last came by unasked, and who.
 */
export function guestsFor(heard: Heard, moments: { at: Ms; handle: string }[]): Guest[] {
  const { text, spoke, followers, at } = heard;
  const random = rng(`brands:${heard.id}`);
  const guests = new Map<string, Guest>();
  const add = (handle: string, why: Guest['why']): void => {
    const key = handle.toLowerCase();
    if (guests.has(key) || guests.size >= MOST) return;
    guests.set(key, { handle, listener: listenerOf(handle), why, turn: (spoke[key] ?? 0) + 1 });
  };
  for (const handle of heard.addressed) {
    const listener = listenerOf(handle);
    const turn = spoke[handle.toLowerCase()] ?? 0;
    // Accounts that never talk to anybody do it once in a blue moon, and that is news.
    if (random.chance(listener?.silent ? 0.02 : (STAYS[turn] ?? 0.04))) add(handle, 'addressed');
  }
  const named = namedIn(text, heard.country).slice(0, 3);
  for (const { handle, silent } of named) if (random.chance(silent ? 0.02 : 0.95)) add(handle, 'named');

  // Rivals love it when somebody else is talked about.
  const about = [...guests.values()].flatMap(({ listener }) => listener ?? []).filter((one) => !one.person);
  const rivals = LISTENERS.filter(
    (one) =>
      !one.silent &&
      !one.person &&
      about.some(({ line }) => line === one.line) &&
      (!one.country || one.country === heard.country)
  );
  if (about.length && !heard.isReply && random.chance(0.75))
    for (const { handle } of random.sample(rivals, 3)) add(handle, 'rival');

  if (!heard.isReply) {
    const today = moments.filter((one) => at - one.at < DAY && one.at <= at);
    const often = momentsPerDay(followers);
    const lines = linesAbout(text);
    const chance = !today.length ? 0.9 : today.length >= often ? 0 : Math.min(0.9, 0.45 + often * 0.06);
    if (lines.size && random.chance(chance)) {
      const lately = new Set(moments.filter((one) => at - one.at < 3 * DAY).map(({ handle }) => handle));
      const fits = LISTENERS.filter(
        (one) =>
          !one.silent &&
          lines.has(one.line) &&
          !lately.has(one.handle) &&
          (!one.country || one.country === heard.country)
      );
      // Those who govern and people first: of a line with forty names only some see it.
      const byLine = [...lines].flatMap((line) =>
        random.sample(
          fits.filter((one) => one.line === line),
          2
        )
      );
      for (const { handle } of random.sample(byLine, 4)) add(handle, 'passing');
    }
  }
  return [...guests.values()];
}
