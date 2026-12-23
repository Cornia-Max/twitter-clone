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
