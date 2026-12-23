import { hash } from '@/kernel/rng';

/* Whether one thing was made from another. Pure arithmetic: it says how much is the same, people say what that means. */

/* ------------------------------------------------------ text ------------------------------------------------------ */

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFKC')
    .match(/[\p{L}\p{N}]+/gu) ?? [];

const WIDTH = 5;
export function shingles(text: string): Set<number> {
  const all = words(text);
  const out = new Set<number>();
  for (let i = 0; i + WIDTH <= all.length; i++) out.add(hash(all.slice(i, i + WIDTH).join(' ')));
  return out;
}

export function contained(small: Set<number>, large: Set<number>): number {
  if (!small.size) return 0;
  let same = 0;
  for (const item of small) if (large.has(item)) same++;
  return same / small.size;
}

const HTML =
  /<(?:script|style|noscript|svg|template|head)\b[\s\S]*?<\/(?:script|style|noscript|svg|template|head)>|<!--[\s\S]*?-->|<[^>]+>/gi;
export const readable = (html: string): string =>
  html
    .replace(HTML, ' ')
    .replace(/&(?:nbsp|#160);/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(?:#39|rsquo|lsquo|apos);/g, "'")
    .replace(/&(?:quot|ldquo|rdquo);/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** What is left when everything is gone that is openly somebody else's: quotations, quoted lines. */
export const ownWords = (text: string): string =>
  text
    .replace(/^\s*>.*$/gm, ' ')
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, ' ')
    .replace(/["“„«][^"“”„«»]{8,}["”“»]/g, ' ');

export interface Overlap {
  /** Part of the smaller text that stands in the other one, 0..1. */
  share: number;
  /** Words both have in runs of five. */
  words: number;
}

/** Twelve words in a row can be a proverb; forty are no accident. */
export function sameText(copy: string, original: string): Overlap {
  const [a, b] = [shingles(ownWords(copy)), shingles(original)];
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  const share = contained(small, large);
  return { share, words: Math.round(share * small.size) };
}

const CREDITS = /\b(?:via|by|from|credit|credits|source|h\/t|hat tip|quoting|quote|said|says|©)\b/i;
/** Whether a text names whoever it was taken from. */
export function credits(text: string, ...names: (string | undefined)[]): boolean {
  const lower = text.toLowerCase();
  return names.some((name) => {
    const wanted = name?.trim().toLowerCase().replace(/^@/, '');
    if (!wanted || wanted.length < 2) return false;
    const at = lower.indexOf(wanted);
    if (at < 0) return false;
    return (
      lower.includes(`@${wanted}`) || CREDITS.test(text.slice(Math.max(0, at - 40), at + wanted.length + 20))
    );
  });
}

/* ------------------------------------------------------ code ------------------------------------------------------ */

/** Nobody owns these: every project has them, or a tool wrote them. */
const ANYBODYS =
  /(?:^|\/)(?:node_modules|vendor|dist|build|\.git|\.next|__pycache__|\.venv|venv|site-packages)\/|(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|uv\.lock|cargo\.lock|go\.sum|\.gitignore|\.gitattributes|\.editorconfig|licen[cs]e(?:\.\w+)?|copying|notice|code_of_conduct\.md|tsconfig\.json|\.prettierrc|\.eslintrc\w*)$/i;
export const isAnybodys = (path: string): boolean => ANYBODYS.test(path);

/** Lines that carry something: no brackets, imports or short glue. */
function codeLines(text: string): string[] {
  return text
    .split('\n')
    .map((row) => row.trim().replace(/\s+/g, ' '))
    .filter((row) => row.length > 11 && !/^(?:import |from \S+ import|#include|using |export \* )/.test(row));
}

export function codePrint(text: string): Set<number> {
  const rows = codeLines(text);
  const out = new Set<number>();
  for (let i = 0; i + 3 <= rows.length; i++) out.add(hash(rows.slice(i, i + 3).join('\n')));
  return out;
}

export interface SourceFile {
  path: string;
  text: string;
}

export interface FileMatch {
  path: string;
  from: string;
  share: number;
}

/** Below that many different runs of lines a file proves nothing. */
const LEAST = 8;

/** Whether there is enough in it to say where it comes from. */
export const tellsSomething = ({ path, text }: SourceFile): boolean =>
  !isAnybodys(path) && codePrint(text).size >= LEAST;

/** The files of `mine` that are, whole or in large part, files of `theirs`. */
export function sameFiles(mine: SourceFile[], theirs: SourceFile[]): FileMatch[] {
  const originals = theirs
    .filter(({ path }) => !isAnybodys(path))
    .map(({ path, text }) => ({ path, print: codePrint(text) }))
    .filter(({ print }) => print.size >= LEAST);
  return mine.flatMap(({ path, text }) => {
    if (isAnybodys(path)) return [];
    const print = codePrint(text);
    if (print.size < LEAST) return [];
    let best: FileMatch | null = null;
    for (const original of originals) {
      const share = contained(print, original.print);
      if (share >= 0.5 && share > (best?.share ?? 0)) best = { path, from: original.path, share };
    }
    return best ? [best] : [];
  });
}

/* ----------------------------------------------------- pictures --------------------------------------------------- */

/** Difference hash: whether each spot is brighter than its right neighbour, on a picture of 9 x 8 grey pixels. */
export function pictureHash(grey: ArrayLike<number>): string | null {
  let bits = '';
  let spread = 0;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const [left, right] = [grey[y * 9 + x], grey[y * 9 + x + 1]];
      bits += left > right ? '1' : '0';
      spread += Math.abs(left - right);
    }
  // A blank sheet or a plain gradient looks like every other one.
  if (spread / 64 < 4 || !/01.*01.*01/.test(bits)) return null;
  return bits.replace(/.{4}/g, (four) => parseInt(four, 2).toString(16));
}

export function pictureDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    for (; x; x &= x - 1) distance++;
  }
  return distance;
}

/** Of 64 bits: re-encoded, resized or slightly cropped copies stay below, different pictures are around 32. */
export const SAME_PICTURE = 7;
