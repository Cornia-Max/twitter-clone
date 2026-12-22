/** Ends of sentences, but not the dot in "Dr.", "a.m." or "$2.50". */
const END = /([.!?…]+["'”’)]*)(?=\s|$)/g;
const SHORT = /\b(?:mr|mrs|ms|dr|st|sr|jr|vs|no|dept|inc|ltd|co|etc|[a-z]\.[a-z]|[a-z])\.$/i;

/**
 * What of a text that is still being written can be said already: whole sentences. `rest` is what has been begun. With
 * `all` nothing more is coming.
 */
export function sentencesOf(text: string, all = false): { ready: string[]; rest: string } {
  const ready: string[] = [];
  let from = 0;
  for (const match of text.matchAll(END)) {
    const to = match.index + match[0].length;
    // The dot at the very end may still turn into "2.5" or "...".
    if (to === text.length && !all) break;
    const sentence = text.slice(from, to).trim();
    if (
      SHORT.test(sentence) &&
      to < text.length &&
      !/[!?]$/.test(sentence) &&
      !/\s[A-Z]/.test(text.slice(to, to + 2))
    )
      continue;
    if (/\b(?:mr|mrs|ms|dr|st)\.$/i.test(sentence)) continue;
    if (sentence) ready.push(sentence);
    from = to;
  }
  const rest = text.slice(from).trim();
  if (!all || !rest) return { ready, rest };
  return { ready: [...ready, rest], rest: '' };
}

/** What is written for the eye and cannot be said: stage directions, markdown, emoji, labels. */
export const speakable = (text: string): string =>
  text
    .replace(/\*\*/g, '')
    .replace(/\*[^*\n]{1,60}\*|\[[^\]\n]{1,60}\]|\((?:laughs?|sighs?|pauses?|chuckles?)[^)]*\)/gi, ' ')
    .replace(/https?:\/\/(?:www\.)?/g, '')
    .replace(/[*_`#]/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The part of a line that has been heard, in whole words. */
export function heardOf(text: string, chars: number): string {
  if (chars >= text.length) return text;
  const end = text.slice(chars).search(/\s/);
  return end < 0 ? text : text.slice(0, chars + end).trimEnd();
}
