/* Small tools for words, shared by what decides, what keeps private things here and what reads the results. */

/** 'Beyoncé' and 'beyonce' are the same name, and so is a word with something invisible in it. */
export const fold = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .toLowerCase();

/** Only letters and digits: 'river-names', 'River Names' and 'rivernames' are the same thing. */
export const joined = (text: string): string => fold(text).replace(/[^\p{L}\p{N}]+/gu, '');

export const wordsIn = (text: string): string[] => text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.+-]*/gu) ?? [];

/** Says nothing about what somebody is looking for. */
export const SMALL = new Set(
  `a an the of to in on for and or but if is are was were be been being am as at by with from into about than then so it its this that these those there here
  how what why when where who whom whose which do does did done can could would should will shall may might must has have had having not no yes
  i me my mine we us our ours you your yours he him his she her hers they them their theirs myself yourself any some just also too very really please
  tell know think want need get got give make made let say said ask asked see seen look looking find send sent help hi hey hello dear thanks thank regards`
    .split(/\s+/)
    .filter(Boolean)
);

/** 'launches', 'launched' and 'launch' are one word to somebody who searches. */
export const stem = (word: string): string => {
  const plain = fold(word)
    .replace(/['’]s$/, '')
    .replace(/[^\p{L}\p{N}.]+/gu, '')
    .replace(/\.$/, '');
  return /\d/.test(plain) || plain.length < 5 ? plain : plain.replace(/(ings?|ed|es|s|e)$/, '');
};

/** The words of a query that carry it. */
export const telling = (text: string): string[] => [
  ...new Set(
    wordsIn(text)
      .filter((word) => !SMALL.has(fold(word)))
      .map(stem)
      .filter((word) => word.length > 1 || /\d/.test(word))
  )
];

/** Without them a page is about something else: names, numbers, abbreviations. */
export const names = (text: string): string[] => [
  ...new Set(
    wordsIn(text)
      .filter((word) => (/^\p{Lu}/u.test(word) || /\d/.test(word)) && !SMALL.has(fold(word)))
      .filter((word) => !/^(19|20)\d\d$/.test(word))
      .map(stem)
  )
];

/** Which part of these words a text has, 0 to 1. */
export function share(wanted: string[], text: string): number {
  if (!wanted.length) return 1;
  const there = new Set(wordsIn(text).map(stem));
  const whole = joined(text);
  return (
    wanted.filter((word) => there.has(word) || (word.length > 2 && whole.includes(joined(word)))).length /
    wanted.length
  );
}

/** Where somebody goes to look: their search engine, or straight to the place that knows it best. */
export const PLACES = ['web', 'x', 'weather', 'stock', 'github', 'huggingface'] as const;
export type PlaceId = (typeof PLACES)[number];
