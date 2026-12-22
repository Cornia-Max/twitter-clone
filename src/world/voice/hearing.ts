/* What the microphone understood, turned into turns of a conversation. No browser in here, so all of it can be tested. */

export interface Heard {
  text: string;
  final: boolean;
  confidence?: number;
}

const wordsOf = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);
const bare = (word: string): string =>
  word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * One text out of the pieces a speech service sends. Chrome on Android repeats itself: every guess comes as another
 * piece, each longer than the one before ("hello", "hello how", "hello how are you").
 */
export const joinHeard = (pieces: Heard[]): string => partsOf(pieces).join(' ');
function partsOf(pieces: Heard[]): string[] {
  const parts: string[] = [];
  for (const { text } of pieces) {
    const next = text.trim();
    if (!next) continue;
    const last = parts.at(-1);
    if (last !== undefined && grows(last, next)) parts[parts.length - 1] = next;
    else if (last === undefined || !grows(next, last)) parts.push(next);
  }
  return parts;
}
/** 'hello how' → 'hello how are': the longer one is a better version of the shorter one. */
function grows(from: string, to: string): boolean {
  const a = wordsOf(from).map(bare);
  const b = wordsOf(to).map(bare);
  if (b.length < a.length) return false;
  // The word at the end was only half heard then.
  return a.every((word, i) =>
    i === a.length - 1 && a.length > 1 ? b[i].startsWith(word[0] ?? '') : b[i] === word
  );
}

/** Holds what has been understood in one run of the microphone, and what of it has been handed over already. */
export class Hearing {
  private all: string[] = [];
  /** The words handed over, as they were understood then, and how many words of `all` they are by now. */
  private taken: string[] = [];
  private given = 0;
  /** Said before the microphone was started anew, and not handed over yet. */
  private before = '';

  hear(pieces: Heard[]): void {
    const parts = partsOf(pieces).map(wordsOf);
    this.all = parts.flat();
    let end = 0;
    const ends = parts.map(({ length }) => (end += length));
    this.given = reach(this.taken, this.all.map(bare), ends);
  }
  get text(): string {
    return [this.before, ...this.all.slice(this.given)].filter(Boolean).join(' ');
  }
  /** These words are dealt with. Later corrections of them are not another sentence. */
  take(): string {
    const { text } = this;
    this.taken = this.all.map(bare);
    this.given = this.all.length;
    this.before = '';
    return text;
  }
  /** The service starts over and forgets; what was not handed over stays. */
  restart(): void {
    this.before = this.text;
    this.all = [];
    this.taken = [];
    this.given = 0;
  }
}

/**
 * How many words at the beginning of `now` are a later version of `before`. The service corrects itself afterwards, and
 * "wanna" becomes "want to": the words behind it move, and none of them is new. It rather ends where a piece does (`ends`).
 */
function reach(before: string[], now: string[], ends: number[]): number {
  if (!before.length) return 0;
  const most = Math.min(now.length, before.length + 4);
  // Changes that turn all of `before` into the first k words of `now`.
  let row = Array.from({ length: most + 1 }, (_, k) => k);
  for (const word of before) {
    const next = [row[0] + 1];
    for (let k = 1; k <= most; k++)
      next.push(Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (alike(word, now[k - 1]) ? 0 : 1)));
    row = next;
  }
  const cost = row.map((changes, k) => changes - (ends.includes(k) ? 0.9 : 0));
  let best = 0;
  for (let k = 1; k <= most; k++) if (cost[k] < cost[best]) best = k;
  // Nothing of it is left: it was put quite differently, and is as long as it was.
  return row[best] >= before.length ? Math.min(before.length, now.length) : best;
}

/** Whether what this device plays comes back through its microphone. It shows after a sentence or two. */
export type Echoes = 'unknown' | 'yes' | 'no';

export interface Air {
  /** Everything the others have said aloud since the microphone was last dealt with, as far as it could be heard. */
  said: string;
  /** For how long nobody has been speaking when the last word arrived, in ms. 0: they were still at it. */
  quiet: number;
  echoes: Echoes;
  /** Nothing has been added to it for a while, although an echo would have gone on. */
  settled?: boolean;
}

/** About how long one word takes, in ms. */
const WORD = 330;

/**
 * Tells the player's own words from the voices of the others coming back through the loudspeaker. An echo repeats them in
 * their order, from the beginning, a moment later. An answer picks a few of them out ("cash or card?" "card"), or
 * names a choice while the recording has gone on to the next one.
 */
export function ownWords(
  heard: string,
  { said, quiet, echoes, settled }: Air
): { own: string; /** Beyond doubt, some of it was an echo. */ echo: boolean } {
  const spoken = wordsOf(said).map(bare).filter(Boolean);
  const words = wordsOf(heard);
  const all = { own: words.join(' '), echo: false };
  if (!spoken.length || !words.length) return all;
  const at = follow(words.map(bare), spoken);
  const hits = at.flatMap((j, i) => (j < 0 ? [] : [{ i, j }]));
  if (!hits.length) return all;
  const [from, to] = [hits[0], hits.at(-1)!];
  if (hits.length < 0.6 * (to.i - from.i + 1)) return all;

  // How many words the others were ahead of it. An echo is a second or two behind.
  const behind = spoken.length + quiet / WORD - (to.j + 1);
  const share = hits.length / spoken.length;
  const plain = hits.length >= 4 && from.j <= 1 && behind <= 8;
  if (!plain) {
    // Even there the first words of a sentence are given a moment, in case that has changed.
    if (echoes === 'no' && (from.j > 0 || quiet > 0 || settled || behind > 4)) return all;
    if (echoes === 'yes') {
      if (behind > 7) return all;
    } else if (echoes === 'unknown') {
      const begins = from.j <= (hits.length > 1 ? 1 : 0);
      const long = hits.length >= 5 && share > 0.4;
      // One word could be anything. It counts once the echo had time to go on and did not.
      const early = hits.length < 2 && quiet === 0 && !settled;
      if (!(begins || long || early) || behind > (early || quiet > 0 ? 4 : 6)) return all;
      if (settled && quiet > 0 && !long && spoken.length - to.j > 2 && share < 0.5) return all;
    }
  }

  // Between two words of an echo, the ones that do not fit are misheard, unless there are more of them than were said.
  const own: string[] = [];
  let word = 0;
  let next = 0;
  for (const hit of [...hits, { i: words.length, j: spoken.length }]) {
    const strange = words.slice(word, hit.i);
    const missing = spoken.slice(next, hit.j);
    const last = hit.i === words.length;
    const split = strange.map(bare).join('') === missing.join('');
    if (!split && (strange.length > missing.length || (last && strange.length > 2))) own.push(...strange);
    [word, next] = [hit.i + 1, hit.j + 1];
  }
  return { own: own.join(' '), echo: plain };
}

/** For every word that was heard, the word of `said` it repeats, in the same order. -1: none. */
function follow(heard: string[], said: string[]): number[] {
  const [NEW, SKIP] = [0.5, 0.1];
  const cost = [new Array<number>(said.length + 1).fill(0)];
  for (let i = 1; i <= heard.length; i++) {
    const row = [cost[i - 1][0] + NEW];
    for (let j = 1; j <= said.length; j++)
      row.push(
        Math.min(
          cost[i - 1][j] + NEW,
          row[j - 1] + SKIP,
          alike(heard[i - 1], said[j - 1]) ? cost[i - 1][j - 1] : Infinity
        )
      );
    cost.push(row);
  }
  const at = new Array<number>(heard.length).fill(-1);
  let i = heard.length;
  // Of several places that fit equally well it is the last one.
  let j = cost[i].reduce((best, value, k) => (value <= cost[i][best] + 1e-9 ? k : best), 0);
  while (i > 0) {
    const here = cost[i][j];
    if (j > 0 && alike(heard[i - 1], said[j - 1]) && Math.abs(here - cost[i - 1][j - 1]) < 1e-9)
      at[--i] = --j;
    else if (Math.abs(here - cost[i - 1][j] - NEW) < 1e-9) i--;
    else j--;
  }
  return at;
}
const alike = (a: string, b: string): boolean =>
  a === b || (a.length > 4 && b.length > 4 && a.slice(0, 4) === b.slice(0, 4));

/** "Mm-hm", "yeah", "right": said while the other one talks, it means go on, not stop. */
export const isNod = (text: string): boolean =>
  /^(?:(?:uh|mm|mhm|hm+|m+|ah+|oh|huh|yeah|yep|yes|yup|ok|okay|right|sure|really|wow|i see|got it|true|exactly|nice|cool|good)(?:[\s,.!-]+|$)){1,3}(?:hm+|huh)?[.!]?$/i.test(
    text.trim()
  );

/** Nobody stops talking after these. */
const GOES_ON =
  /\b(and|or|but|so|because|cause|cuz|that|which|who|if|when|while|the|a|an|my|your|his|her|their|our|to|of|for|with|in|on|at|from|by|about|like|um|uh|er|erm|is|are|was|were|am|i'm|it's|than|then|as|i|we|they|he|she|you know|i mean|let me|gonna|wanna|want|need|mr|mrs|dr)$/i;

const ASKS =
  /^(?:(?:so|and|but|ok|okay|well|hey|hi|hello|no|yeah|wait|sorry)\s+)*(?:what|who|where|how|why|when|which)\b.*\b(?:for|you|about|at|from|with|is|are|was|were|to|in|on|i|we|they|he|she|want|need|like|that)$/i;

/** How long a silence has to be until the player is done with what they are saying, in ms. */
export function patience(text: string, final: boolean): number {
  const words = wordsOf(text);
  if (GOES_ON.test(text.trim()))
    // "What is it for", "who are you" end like that, too.
    return !ASKS.test(text.trim()) ? (final ? 1200 : 1500) : final ? 600 : 900;
  // Digits are read out with pauses.
  if (/\d\s*$/.test(text) && words.length < 12) return 1150;
  if (final) return 420;
  return words.length <= 2 ? 640 : 720;
}
