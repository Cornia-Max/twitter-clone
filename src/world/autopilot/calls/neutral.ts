/* Nobody in this world knows whether the player is a he or a she, and people say one of them all the same. On a call that
   somebody takes for the player, "he" and "she" are nearly always the player: they become "they", with the verb that fits. */

const ODD: Record<string, string> = {
  is: 'are',
  was: 'were',
  has: 'have',
  does: 'do',
  goes: 'go',
  "isn't": "aren't",
  "wasn't": "weren't",
  "hasn't": "haven't",
  "doesn't": "don't"
};
/** 'decides' -> 'decide', 'tries' -> 'try'. Words that end in s and are none of these stay as they are. */
function plural(verb: string): string {
  const small = verb.toLowerCase();
  if (ODD[small]) return ODD[small];
  if (/(?:ss|us|always|perhaps)$/.test(small) || !/[a-z]{2}s$/.test(small)) return verb;
  if (/(?:sh|ch|ss|x|zz)es$/.test(small)) return verb.slice(0, -2);
  return /[^aeiou]ies$/.test(small) ? `${verb.slice(0, -3)}y` : verb.slice(0, -1);
}
const like = (model: string, word: string): string =>
  /^[A-Z]/.test(model) ? word[0].toUpperCase() + word.slice(1) : word;

export const neutral = (text: string): string =>
  text
    .replace(/\u2019/g, "'")
    .replace(
      /\b(is|was|has|does|isn't|wasn't|hasn't|doesn't) s?he\b/gi,
      (_, verb) => `${like(verb, plural(verb))} they`
    )
    .replace(
      /\b(s?he)'s (been|got|had|gone|asked|said|told|decided)\b/gi,
      (_, who, did) => `${like(who, 'they')}'ve ${did}`
    )
    .replace(/\b(s?he)'s\b/gi, (_, who) => like(who, "they're"))
    .replace(
      /\b(s?he)((?: (?:also|only|really|usually|already|still|just|always|never))?) ([a-z']+)/gi,
      (_, who, how, verb) => `${like(who, 'they')}${how} ${plural(verb)}`
    )
    .replace(/\bs?he\b/gi, (who) => like(who, 'they'))
    .replace(/\b(?:him|her)self\b/gi, (one) => like(one, 'themselves'))
    .replace(/\bhim\b/gi, (one) => like(one, 'them'))
    .replace(/\bhis\b/gi, (one) => like(one, 'their'));

/** The same for a sentence in writing that names the player: 'Alex decides it himself' -> 'Alex decides it themselves'. */
export function neutralFor(text: string, first: string): string {
  // "Alex decides it. I cannot promise he does it today": the next sentence may still be about them.
  let still = false;
  return first.trim()
    ? text.replace(/[^.!?\n]+[.!?]*/g, (one) => {
        const at = one.indexOf(first);
        const before = still;
        still = at >= 0 && !/\s\p{Lu}\p{Ll}+/u.test(one.slice(at + first.length));
        // Another name in it, at its beginning too, may be the one they mean.
        if (
          at < 0 &&
          before &&
          /^\s*(?:I|We|S?he|Nothing|Nobody|No|The|This|That|It|Then|Until|Once|When|If|As|You|Please)\b/.test(
            one
          ) &&
          !/\s\p{Lu}\p{Ll}+/u.test(one.trim())
        )
          return neutral(one);
        // A second name in it may be the one they mean.
        const rest = at < 0 ? '' : one.slice(at + first.length).replace(/^ \p{Lu}[\p{L}'\u2019-]+/u, '');
        return at < 0 || !/\b(?:s?he|him|his|(?:him|her)self)\b/i.test(rest) || /\s\p{Lu}\p{Ll}+/u.test(rest)
          ? one
          : one.slice(0, one.length - rest.length) + neutral(rest);
      })
    : text;
}

/** A line that begins and ends like one. */
export const asLine = (text: string): string => text.replace(/^\p{Ll}/u, (one) => one.toUpperCase());

const quote = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** On a card that the player reads they are "you", whatever it was called when it was written: 'Alex decides' -> 'you decide'. */
export function toYou(text: string, name: { first: string; last?: string }): string {
  const first = quote(name.first.trim());
  if (!first) return text;
  const who = `\\b${first}(?: ${quote(name.last ?? '')})?`;
  const start = (at: number, all: string): boolean => /(?:^|[.!?]\s+|\n)$/.test(all.slice(0, at));
  const you = (at: number, all: string, word: string): string =>
    start(at, all) ? word[0].toUpperCase() + word.slice(1) : word;
  return text
    .replace(/\u2019/g, "'")
    .replace(
      new RegExp(
        `${who}'s (call|decision|company|turn|yes|no|word|okay|approval|calendar|answer|side)\\b`,
        'g'
      ),
      (_, what: string, at: number, all: string) => `${you(at, all, 'your')} ${what}`
    )
    .replace(
      new RegExp(`${who}'s (been|got|had|gone|asked|said|told|decided)\\b`, 'g'),
      (_, did: string, at: number, all: string) => `${you(at, all, 'you')}'ve ${did}`
    )
    .replace(
      new RegExp(`\\b(is|was|has|does) ${first}\\b`, 'gi'),
      (_, verb: string) => `${like(verb, plural(verb))} you`
    )
    .replace(
      new RegExp(`${who} ((?:also|only|really|still|just|always|never|personally) )?([a-z']+)`, 'g'),
      (_, how: string | undefined, verb: string, at: number, all: string) =>
        `${you(at, all, 'you')} ${how ?? ''}${/^(?:and|or|from|at|to|with|for|about|by|on|in)$/.test(verb) ? verb : plural(verb)}`
    )
    .replace(new RegExp(`${who}'s\\b`, 'g'), (_, at: number, all: string) => you(at, all, 'your'))
    .replace(new RegExp(`${who}\\b`, 'g'), (_, at: number, all: string) => you(at, all, 'you'))
    .replace(/\byou or you\b/gi, 'you');
}

/** Without the full stop that the line it goes into has of its own. */
export const bare = (text: string): string => text.trim().replace(/[.\s]+$/, '');

/** A button and a headline hold a few words: the first thing that is said, as far as it fits. */
export function brief(text: string, max: number): string {
  const whole = bare(text);
  if (whole.length <= max) return whole;
  const parts = whole.split(
    /(?<=[^\d]),\s|[;:.]\s|\s[-\u2013\u2014]\s|\s(?=(?:and|but|so|because|if|which|once|when|until|unless|after|before)\b)/
  );
  let out = parts[0];
  for (const part of parts.slice(1)) {
    const more = whole.slice(0, whole.indexOf(part, out.length) + part.length);
    if (more.length > max) break;
    out = more;
  }
  if (out.length < max * 0.4) out = whole;
  if (out.length <= max) return bare(out).replace(/,$/, '');
  const cut = out.slice(0, max + 1).replace(/\s+\S*$/, '');
  return bare(cut).replace(/[,;:]?(?:\s+(?:and|or|the|a|an|to|for|of|with|at|by|in|on|from|is|that))*$/i, '');
}

/** Whoever reads it is told by the assistant itself: 'above the bot's limit' -> 'above my limit', 'Autopilot said no' -> 'I said no'. */
export function bySelf(text: string, name: string): string {
  const it = `(?:[Tt]he (?:assistant|bot|Autopilot)|Autopilot|${quote(name.trim() || 'Autopilot')})`;
  return text
    .replace(new RegExp(`(^|[.!?] )${it}'s (?=\\p{Ll})`, 'gu'), '$1My ')
    .replace(new RegExp(`(?<![\\p{L}\\d])${it}'s (?=\\p{Ll})`, 'gu'), 'my ')
    .replace(
      new RegExp(
        `(?<![\\p{L}\\d])${it} (?=(?:\\w+ed|said|told|gave|took|made|will|did|could|cannot)\\b)`,
        'gu'
      ),
      'I '
    );
}
