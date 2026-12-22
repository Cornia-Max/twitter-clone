import type { ArchivePicture } from '@/contracts/mirror';

/* Museums answer a search with whatever mentions one of its words. This keeps what designers can use. */

/** Words that say what kind of picture is wanted, not what is on it. */
const KIND =
  /^(?:old|vintage|antique|historic(?:al)?|early|public|domain|coloured|colored|engrav\w*|etchings?|lithographs?|woodcuts?|plates?|prints?|draw(?:n|ings?)|diagrams?|illustrat\w*|photo\w*|pictures?|images?|objects?|botanical|scientific|technical|patent|macro|close|up|with|from|the|of|and|for|in|on|an?)$/;
/** Designers want things here, and nobody has to meet the insides of a hospital because of a poster. */
const PEOPLE =
  /\b(?:m[ae]n|wom[ae]n|girls?|boys?|bab(?:y|ies)|child(?:ren)?|famil(?:y|ies)|lad(?:y|ies)|gentlem[ae]n|mothers?|fathers?|wi(?:fe|ves)|husbands?|sons?|daughters?|sisters?|brothers?|portraits?|self-portrait|nudes?|naked|saints?|st\.|virgin|christ|jesus|madonna|angels?|prisoners?|patients?|doctors?|physicians?|surgeons?|nurses?|soldiers?|sailors?|slaves?|vendors?|workers?|employees?|makers|weavers?|farmers?|sharecroppers?|homesteaders?|tenants?|migrants?|refugees?|miners?|operators?|foreman|students?|negro(?:es)?|colored|indians?|mexicans?|astronauts?|crew|commander|captains?|privates?|officers?|sergeants?|infantry|artillery|cavalry|troops|regiment|barber|player|hunters?|king|queen|monks?|priests?)\b/i;
const GRIM =
  /\b(?:diseas\w*|syphil\w*|leprosy|smallpox|tumou?rs?|cysts?|surg\w+|amput\w*|dissect\w*|corpses?|mumm(?:y|ies)|skulls?|wounds?|lesions?|urin\w*|f(?:o?e)t(?:al|us)|genital\w*|breasts?|navel|tortur\w*|execut\w*|punish\w*|sex|war|dead|death)\b/i;

const wordsIn = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .match(/[\p{L}\d]{2,}/gu) ?? [];
/** "harbor": how American archives spell it. */
export const american = (word: string): string => word.replace(/^(harb|col|arm|lab|vap|parl)our/, '$1or');
const stem = (word: string): string => american(word).replace(/(?:ies|es|s|y)$/, '');
export const grim = (text: string): boolean => GRIM.test(text);

/** Words the way people tag pictures: in both numbers, and two words written as one. */
export const tagsFor = (subject: string[]): string[] => [
  ...new Set(
    [...subject, ...(subject.length > 1 ? [subject.join('')] : [])].flatMap((word) => {
      const one = word.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
      return [word, one, one.endsWith('y') ? `${one.slice(0, -1)}ies` : `${one}s`];
    })
  )
];

/** What a search is about, without the kind of picture. */
export const subjectOf = (query: string): string[] => wordsIn(query).filter((word) => !KIND.test(word));

/** Asked for by a word in the search: how it looked in its place, drawn in black lines, or one thing on a plain ground. */
export type Look = 'photograph' | 'engraving' | 'object';
export const lookOf = (query: string): Look | undefined =>
  (['photograph', 'engraving', 'object'] as const).find((look) => new RegExp(`\\b${look}`, 'i').test(query));

const PRINTED =
  /\b(?:engrav\w*|etchings?|lithographs?|woodcuts?|woodblock|drawings?|prints?|watercolou?rs?|gouache|paintings?|plates?|diagrams?|illustrations?|sketch\w*|designs?)\b/i;
const suits = ({ title, credit }: ArchivePicture, look: Look): boolean =>
  look === 'photograph'
    ? /photograph|NASA/.test(`${title} ${credit}`) && !/engrav|lithograph/i.test(title)
    : look === 'engraving'
      ? PRINTED.test(title) || /Wellcome/.test(credit)
      : /Museum|Art Institute|USGS/.test(credit) && !PRINTED.test(title);

/** How much of the subject a title names. 0 when it is something else, or nothing for a designer. */
export function fits(title: string, subject: string[]): number {
  if (PEOPLE.test(title) || GRIM.test(title)) return 0;
  const words = wordsIn(title).map(stem);
  const hits = subject.map(stem).filter((word) =>
    // "Beetles", not "looming" for a loom.
    words.some((other) => other.startsWith(word) && other.length - word.length < 3)
  );
  return hits.length >= Math.ceil(subject.length / 2) ? hits.length : 0;
}

/** The best of every archive first, in turns: they answer very different questions well. */
export function best(archives: ArchivePicture[][], query: string, count: number): ArchivePicture[] {
  const subject = subjectOf(query);
  const look = lookOf(query);
  const found = archives.map((list) =>
    list
      .map((picture) => ({ picture, hits: fits(picture.title, subject) }))
      .filter(({ hits }) => hits)
      .map(({ picture, hits }) => ({ picture, hits: hits + (look && suits(picture, look) ? 0.6 : 0) }))
      .sort((a, b) => b.hits - a.hits)
  );
  const longest = Math.max(0, ...found.map((list) => list.length));
  const mixed = Array.from({ length: longest }, (_, i) => found.flatMap((list) => list[i] ?? [])).flat();
  // A museum has thirty clocks that are all called "Clock".
  const times = new Map<string, number>();
  return mixed
    .sort((a, b) => b.hits - a.hits)
    .flatMap(({ picture }) => {
      const same = times.get(picture.title) ?? 0;
      times.set(picture.title, same + 1);
      return same < 2 ? [picture] : [];
    })
    .slice(0, count);
}
