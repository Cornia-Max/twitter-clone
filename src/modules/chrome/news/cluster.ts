import { words } from '../search/rank';

const DULL = new Set(
  'the and for with from that this after over into says say said will what why how are was has have its his her their about amid new more than not but you your who out off all can could may near'.split(
    ' '
  )
);

/** The words that say what a headline is about. */
export const keywords = (title: string): string[] => [
  ...new Set(words(title).filter((word) => word.length > 2 && !DULL.has(word)))
];

/** What to search for to find other reports of the same event. */
export function coverageQuery(title: string): string {
  const main = title.replace(/\s[-|–]\s[^-|–]+$/, '');
  const list = main
    .split(/[^\p{L}\p{N}'’.$-]+/u)
    .filter((word) => word.length > 2 && !DULL.has(word.toLowerCase()));
  // Names say more than verbs do.
  const names = list.filter((word) => /^[\p{Lu}\d$]/u.test(word));
  const rest = list.filter((word) => !names.includes(word));
  return [...names, ...rest].slice(0, 6).join(' ');
}

/** Puts reports of the same event together, in the order of the first of each. */
export function cluster<T extends { title: string }>(items: T[]): T[][] {
  const groups: { about: Set<string>; items: T[] }[] = [];
  for (const item of items) {
    const about = keywords(item.title);
    const home = groups.find((group) => {
      const shared = about.filter((word) => group.about.has(word)).length;
      return shared >= 3 && shared / Math.min(about.length, group.about.size) >= 0.42;
    });
    if (home) home.items.push(item);
    else groups.push({ about: new Set(about), items: [item] });
  }
  return groups.map((group) => group.items);
}
