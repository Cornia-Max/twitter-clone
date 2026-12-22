import { labelOf } from './dom';

export const isByline = (element: Element): boolean => {
  const words = labelOf(element);
  return (
    !!words &&
    words.length < 160 &&
    (/^(by|written by|authors?:?|about the authors?)(\s|$)/i.test(words) ||
      /(^|[\s_-])(author|byline)([\s_-]|$)/i.test(element.getAttribute('class') ?? ''))
  );
};

const NAME = /^\p{Lu}[\p{L}'’.-]+(\s\p{Lu}[\p{L}'’.-]*){1,3}$/u;
const NO_NAME =
  /\b(news|blog|press|product|products|release|research|company|case|study|article|articles|read|get|try|start|share|learn|view|sign|contact|talk|back|table|of|more|related|latest|open|source|engineering|policy|security|science|data|cloud|ai|models?|team|community|customer|partner|partnerships?|event|update|updated|announcements?|published|category|topics?|insights|stories|resources)\b/i;
const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** A link to a person ends in their name or handle, or in a place for authors and profiles. */
function leadsToPerson(href: string, names: string[]): boolean {
  if (/\/(authors?|people|team|by|in|@[^/]+)(\/|$)/i.test(href)) return true;
  const handle = plain(
    href
      .replace(/[?#].*$/, '')
      .replace(/\/$/, '')
      .split('/')
      .at(-1) ?? ''
  );
  return names.some((name) =>
    name.split(/\s/).some((word) => handle.includes(plain(word).slice(0, 4) || '-'))
  );
}

/** Names of people standing alone, with nothing in the markup that says so. */
export function namesPeople(element: Element, organisation: string): boolean {
  const words = labelOf(element);
  if (words.length > 160) return false;
  const names = words.split(/\s*(?:,|&|\band\b)\s*/).filter(Boolean);
  if (!names.length || !names.every((name) => NAME.test(name) && !NO_NAME.test(name))) return false;
  if (names.some((name) => plain(name).includes(plain(organisation)))) return false;
  const href = element.closest('a[href]')?.getAttribute('href');
  return !href || leadsToPerson(href, names);
}
