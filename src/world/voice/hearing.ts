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
export function joinHeard(pieces: Heard[]): string {
  const parts: string[] = [];
  for (const { text } of pieces) {
    const next = text.trim();
    if (!next) continue;
    const last = parts.at(-1);
    if (last !== undefined && grows(last, next)) parts[parts.length - 1] = next;
    else if (last === undefined || !grows(next, last)) parts.push(next);
  }
  return parts.join(' ');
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
  private given = 0;
  /** Said before the microphone was started anew, and not handed over yet. */
  private before = '';

  hear(pieces: Heard[]): void {
    this.all = wordsOf(joinHeard(pieces));
    // The service has thought better of it and dropped words: what comes next is new all the same.
    if (this.all.length < this.given) this.given = this.all.length;
  }
  get text(): string {
    return [this.before, ...this.all.slice(this.given)].filter(Boolean).join(' ');
  }
  /** These words are dealt with. Later corrections of them are not another sentence. */
  take(): string {
    const { text } = this;
    this.given = this.all.length;
    this.before = '';
    return text;
  }
  /** The service starts over and forgets; what was not handed over stays. */
  restart(): void {
    this.before = this.text;
    this.all = [];
    this.given = 0;
  }
}

/**
 * Takes out of what the microphone heard what was only the other side coming back through the loudspeaker. Runs of at
 * least two words that were just said count as echo, a single word only when it is all there is.
 */
export function withoutEcho(heard: string, spoken: string): string {
  const said = wordsOf(spoken).map(bare).filter(Boolean);
  const words = wordsOf(heard);
  const keys = words.map(bare);
  if (!said.length || !words.length) return heard.trim();
  const echo = new Array<boolean>(words.length).fill(false);
  for (let i = 0; i < keys.length; i++) {
    let longest = 0;
    for (let j = 0; j < said.length; j++) {
      let n = 0;
      while (i + n < keys.length && j + n < said.length && alike(keys[i + n], said[j + n])) n++;
      if (n > longest) longest = n;
    }
    if (longest >= 2 || (longest === 1 && keys.length <= 2))
      for (let n = 0; n < longest; n++) echo[i + n] = true;
  }
  const own = words.filter((_, i) => !echo[i]);
  // A few misheard words between long runs of echo are echo too.
  const share = own.length / words.length;
  return own.length < words.length && (share < 0.34 || own.length < 2) ? '' : own.join(' ');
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

/** How long a silence has to be until the player is done with what they are saying, in ms. */
export function patience(text: string, final: boolean): number {
  const words = wordsOf(text);
  if (GOES_ON.test(text.trim())) return 1500;
  // Digits are read out with pauses.
  if (/\d\s*$/.test(text) && words.length < 12) return 1150;
  if (final) return 420;
  return words.length <= 2 ? 640 : 720;
}
