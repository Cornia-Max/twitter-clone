/** Lower case, letters and digits only, single spaces. Two people who mean the same search type it differently. */
export const normalise = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const FILLER = new Set('a an the for of and or with in on to by from my best good cheap new buy'.split(' '));

export const wordsOf = (text: string): string[] => {
  const all = normalise(text).split(' ').filter(Boolean);
  const useful = all.filter((word) => !FILLER.has(word));
  return useful.length ? useful : all;
};

/** 'cards' finds 'card'; 'mice' does not find 'mouse', which is what `words` of a product are for. */
export const stem = (word: string): string =>
  word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
