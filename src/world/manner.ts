/* The card of a person says how they write. That is a note for whoever plays them and never part of what they say. */

const bare = (text: string): string => ` ${(text.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).join(' ')} `;

/** What somebody calls their own words when they announce how they are meant: "blunt answer", "dry take". */
const SAID = new Set('answer take reply opinion comment verdict'.split(' '));
/** Goes along with it and says nothing by itself. */
const ASIDE = new Set('a an the my and all just here sorry lol haha as always from me sir'.split(' '));

/** Whether these few words are nothing but a note on how their writer writes. */
function isNote(part: string, note: string): boolean {
  const words = bare(part).trim().split(' ');
  const rest = words.filter((word) => !ASIDE.has(word));
  if (words.length > 6 || rest.length < 2) return false;
  if (note.includes(` ${rest.join(' ')} `)) return true;
  const noted = (word: string): boolean => note.includes(` ${word} `);
  return SAID.has(rest.at(-1)!) && rest.slice(0, -1).every(noted);
}

/**
 * Claude sometimes types the note about how somebody writes along with what they write: "…, a joke at the end",
 * "Blunt answer.". What is nothing else stays as it was: there would be nothing left.
 */
export function withoutNotes(text: string, voice: string | undefined): string {
  const note = bare(voice ?? '');
  if (!note.trim()) return text;
  const kept = text
    .split(/(?<=[.!?])(?=\s)|(?<=\n)/)
    .map((sentence) => {
      if (isNote(sentence, note)) return '';
      const [, words, end] = /^(.*?)([.!?]*\s*)$/s.exec(sentence)!;
      const cut = [...words.matchAll(/[,;]\s/g)].find(({ index }) => isNote(words.slice(index + 1), note));
      return cut ? words.slice(0, cut.index) + end : sentence;
    })
    .join('')
    .trim();
  let out = kept || text;
  for (let least = 3; ; least = 2) {
    const at = Math.max(...[', ', '. ', '; ', '\n'].map((mark) => out.trimEnd().lastIndexOf(mark)));
    const tail = bare(out.slice(at + 1));
    if (at < 1 || tail.trim().split(' ').length < least || !note.includes(tail)) return out;
    out = out.slice(0, at).trimEnd();
  }
}
