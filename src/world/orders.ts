import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { NOT_DONE } from './powers';
import type { Ms } from '@/contracts/common';

/*
 * Whoever is told to do something for a company gets it in a sentence. This finds the thing that is meant, and what is
 * wanted with it, the same way on every platform the company has an account on.
 */

export interface Thing {
  /** 'owner/name' */
  id: string;
  type: string;
  /** How much it is used, and how much it is liked, by what the platform counts. */
  downloads: number;
  likes: number;
  createdAt: Ms;
}

const MOST_AT_ONCE = 25;
const label = ({ type, id }: Thing): string => `${type} ${id}`;

const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER = '\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten';
const WORD = '(\\d+|two|three|four|five|six|seven|eight|nine|ten)?';
const ORDERS: [RegExp, (a: Thing, b: Thing) => number][] = [
  [
    new RegExp(
      `\\b(?:most|top|highest|biggest)\\b\\W*${WORD}\\W*(?:most\\W*)?(?:downloaded|downloads|popular|used|starred|stars)`,
      'i'
    ),
    (a, b) => b.downloads - a.downloads || b.likes - a.likes
  ],
  [
    new RegExp(
      `\\b(?:least|fewest)\\b\\W*${WORD}\\W*(?:downloaded|downloads|popular|used|starred|stars)`,
      'i'
    ),
    (a, b) => a.downloads - b.downloads
  ],
  [new RegExp(`\\b(?:most|top)\\b\\W*${WORD}\\W*(?:liked|likes)`, 'i'), (a, b) => b.likes - a.likes],
  [new RegExp(`\\b(?:oldest|first)\\b\\W*${WORD}`, 'i'), (a, b) => a.createdAt - b.createdAt],
  [
    new RegExp(`\\b(?:newest|latest|last|(?:most )?recent)\\b\\W*${WORD}`, 'i'),
    (a, b) => b.createdAt - a.createdAt
  ]
];
/** "The three newest", "the newest three", "the newest". */
function counted(text: string, found: RegExpExecArray): number {
  const said =
    found[1] ?? new RegExp(`\\b(${NUMBER})\\s+(?:of the\\s+)?$`, 'i').exec(text.slice(0, found.index))?.[1];
  return said ? Number(said) || COUNT.indexOf(said.toLowerCase()) : 1;
}
/** How many of the newest are meant. null: nothing of the kind was said. */
export function newest(text: string): number | null {
  const found = new RegExp(`\\b(?:newest|latest|last|(?:most )?recent|open)\\b\\W*${WORD}`, 'i').exec(text);
  return found && Math.min(MOST_AT_ONCE, Math.max(1, counted(text, found)));
}

/** For comparing: only letters and digits, in small ones. */
export const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * What somebody means: by name, "the most downloaded model", "all from 2023". A text says why it is not clear.
 * `nouns`: what the kinds of things there are called.
 */
export function pick<T extends Thing>(
  items: T[],
  text: string,
  nouns: Record<string, T['type']>
): T[] | string {
  const wanted = text.trim();
  const kinds = Object.entries(nouns).filter(([word]) => new RegExp(`\\b${word}s?\\b`, 'i').test(wanted));
  const typed = kinds.length ? items.filter(({ type }) => kinds.some(([, kind]) => kind === type)) : items;
  const words = ` ${plain(wanted)} `;
  const parts = wanted
    .split(/[\n,;]|\band\b/i)
    .map((part) => plain(part.replace(/https?:\/\/[\w.]+\/(datasets\/|spaces\/)?/, '')))
    .filter(Boolean);
  const exact = (list: T[]): T[] =>
    list.filter(({ id, type }) =>
      parts.some((part) => {
        const bare = part
          .replace(/^(the |our )*(model|dataset|space|repo|repository) /, '')
          .replace(/ (model|dataset|space|repo|repository)$/, '');
        return [part, bare].some(
          (said) => said === plain(id) || said === plain(id.split('/')[1]) || said === `${type} ${plain(id)}`
        );
      })
    );
  const hit = exact(typed).length ? exact(typed) : exact(items);
  if (hit.length) return hit.slice(0, MOST_AT_ONCE);
  // The longest names that stand in the sentence: "DeepSeek-V3.2-Exp" is not "DeepSeek-V3".
  const inside = typed
    .filter(
      ({ id }) => words.includes(` ${plain(id.split('/')[1])} `) && plain(id.split('/')[1]) !== 'readme'
    )
    .filter(({ id }, _, all) => {
      const name = plain(id.split('/')[1]);
      return !all.some((other) => {
        const longer = plain(other.id.split('/')[1]);
        return longer.length > name.length && longer.startsWith(name);
      });
    });
  if (inside.length) return inside.slice(0, MOST_AT_ONCE);
  const year = /\b(?:from|of|in|made in|published in)?\s*(20[12]\d)\b/.exec(wanted)?.[1];
  const dated = year
    ? typed.filter(({ createdAt }) => createdAt > 0 && new Date(createdAt).getUTCFullYear() === Number(year))
    : typed;
  for (const [pattern, sort] of ORDERS) {
    const found = pattern.exec(wanted);
    if (!found || !dated.length) continue;
    const said = counted(wanted, found);
    return [...dated].sort(sort).slice(0, Math.min(MOST_AT_ONCE, Math.max(1, said)));
  }
  if (year) return dated.length ? dated.slice(0, MOST_AT_ONCE) : `nothing there is from ${year}`;
  if (/\b(all|every|everything)\b/i.test(wanted)) return typed.slice(0, MOST_AT_ONCE);
  // "Our datasets", and nothing that tells one from another: all of them.
  if (
    kinds.some(([word]) => new RegExp(`^(?:the |our |its |both )*(?:public )?${word}s$`).test(words.trim()))
  )
    return typed.slice(0, MOST_AT_ONCE);
  const near = typed.filter(({ id }) => {
    const name = plain(id);
    const rest = words
      .trim()
      .replace(/\b(the|our|a|old|model|dataset|space|repo|repository|s)\b/g, '')
      .split(' ')
      .filter((word) => word.length > 1);
    return rest.length > 0 && rest.every((word) => name.includes(word));
  });
  if (near.length === 1) return near;
  const some = near.length ? near : typed;
  if (typed.length === 1 && !near.length && /\b(model|dataset|space|repo)/i.test(wanted)) return typed;
  return near.length
    ? `"${wanted.slice(0, 80)}" fits several: ${some.slice(0, 8).map(label).join(', ')}. Which one?`
    : `no repository there is called "${wanted.slice(0, 80)}"${some.length ? `. There are ${some.slice(0, 8).map(label).join(', ')}` : ''}`;
}

/** Names in an order that nothing there has: "delete hh-rlhf and foo-bar" is not done when only one of them exists. */
export function missing(items: Thing[], text: string): string[] {
  const names = items.flatMap(({ id }) => [plain(id), plain(id.split('/')[1])]);
  return text
    .split(/[\n,;]|\band\b/i)
    .map((part) =>
      part
        .trim()
        .replace(/^(?:(?:the|our|model|dataset|space|repo|repository)\s+)+/i, '')
        .replace(/^https?:\/\/[\w.]+\/(datasets\/|spaces\/)?/, '')
        .replace(/["'`.:]+$|^["'`]+/g, '')
    )
    .filter((part) => /^[\w./]+[-_/.][\w./-]+$/.test(part) && !names.includes(plain(part)));
}

export interface Talk {
  num: number;
  title: string;
}
const SMALL =
  /\b(?:the|an?|our|its|of|in|on|at|to|for|with|by|about|that|which|and|is|it|this|issues?|discussions?|pull requests?|pulls?|prs?|threads?|questions?|titled|called|named|title|subject|number|open|repository|repo|model|dataset|space|please|ones?|two|three|four|five|newest|latest|last|most|recent|all|every|both)\b/gi;
const WHICH = /\b(?:newest|latest|last|(?:most )?recent)\b/i;

const listed = (talks: Talk[]): string =>
  talks
    .slice(0, 8)
    .map(({ num, title }) => `#${num} "${title.slice(0, 80)}"`)
    .join(', ');

/**
 * Which conversations are meant: by number, by words of the title, "the newest three", or the only one there is. Never
 * just any of them: an answer under the wrong one stands there for everybody. `open`: the newest first.
 */
export function whichTalks(open: Talk[], said: string, noun = 'discussion'): number[] | string {
  const numbers = [
    ...said.matchAll(/#\s?(\d+)|\b(?:number|no\.|issue|discussion|pull request|pr)\s+(\d+)\b/gi)
  ].map(([, a, b]) => Number(a ?? b));
  if (numbers.length) return [...new Set(numbers)];
  if (!open.length) return `no open ${noun} is known there`;
  const quoted = [...said.matchAll(/["“”]([^"“”]{3,})["“”]|(?:^|\s)['‘]([^'’]{3,})['’](?=$|[\s.,;])/g)].map(
    ([, a, b]) => plain(a ?? b)
  );
  const words = plain(said.replace(/["“”'‘’]/g, ' ').replace(SMALL, ' '))
    .split(' ')
    .filter((word) => word.length > 1);
  const fits = open.filter(({ title }) => {
    const name = plain(title);
    return quoted.length
      ? quoted.some((one) => name.includes(one) || one.includes(name))
      : words.length > 0 && words.every((word) => name.includes(word));
  });
  if (fits.length && (fits.length === 1 || quoted.length > 1)) return fits.map(({ num }) => num);
  if (fits.length) {
    if (WHICH.test(said)) return [fits[0].num];
    if (/\b(?:all|every|both)\b/i.test(said)) return fits.map(({ num }) => num);
    return `several fit: ${listed(fits)}. Which one?`;
  }
  if (!quoted.length) {
    if (WHICH.test(said)) return open.slice(0, Math.min(10, newest(said) ?? 1)).map(({ num }) => num);
    if (/\b(?:all|every)\b/i.test(said)) return open.slice(0, 10).map(({ num }) => num);
    const count = new RegExp(`^\\W*(${NUMBER})\\b`, 'i').exec(said)?.[1];
    if (!words.length && open.length === 1 && !count) return [open[0].num];
  }
  return `${quoted.length || words.length ? `no open ${noun} there is called "${said.trim().slice(0, 80)}"` : `it was not said which ${noun} is meant`}. Open are ${listed(open)}`;
}

/** "recipe-ideas: thirty rows of ideas", "Safety datasets - all of ours": what it is called, and what is said about it. */
export function called(line: string): { name: string; about?: string } {
  const [, name, about] = /^\s*([^:\n]{2,80}?)(?::\s+|\s+[-–—]\s+)(\S[\s\S]*)$/.exec(line) ?? [];
  // "New dataset: recipe-ideas" says what kind of thing it is, and then its name.
  const kind =
    /^(?:(?:an?|the|our|new|open|publish|create|public)\s+)*(?:model|data ?set|space|repo|repository|collection|name|title)$/i;
  return name && !kind.test(name.trim()) ? { name: name.trim(), about: about.trim() } : { name: line.trim() };
}

/**
 * 'name: …' on lines of their own; what follows a key belongs to it. `long`: when given, only these go on over several
 * lines, and what stands below another one is again part of the text itself.
 */
export function fields<K extends string>(
  text: string,
  names: readonly K[],
  long: readonly K[] = names
): { head: string } & Partial<Record<K, string>> {
  const out: { head: string } & Partial<Record<string, string>> = { head: '' };
  let key: string | undefined;
  for (const row of rowsOf(text, names)) {
    const [, name, rest] = keyed(names).exec(row) ?? [];
    if (name) {
      key = name.toLowerCase();
      out[key] = rest.trim();
    } else if (key && (!out[key] || long.some((one) => one.toLowerCase() === key))) out[key] += `\n${row}`;
    else out.head = `${out.head}\n${row}`.replace(/^\n+/, '');
  }
  for (const name of Object.keys(out)) out[name] = out[name]?.trim();
  return out as { head: string } & Partial<Record<K, string>>;
}
const keyed = (names: readonly string[]): RegExp =>
  new RegExp(`^\\W{0,3}(${names.join('|')})\\W{0,2}\\s*:\\s*(.*)$`, 'i');
/** Orders often arrive on one line: "hh-rlhf; visibility: private; gated: off". */
const rowsOf = (text: string, names: readonly string[]): string[] =>
  text.includes('\n')
    ? text.split('\n')
    : text.split(new RegExp(`[;|]\\s*(?=(?:${names.join('|')})\\s*:)`, 'i'));

/**
 * Several things in one order, each with what changes about it: a line without a key below one with a key starts the
 * next. Otherwise the second repository would get the settings of the first, and the first would keep its own.
 */
export function blocks<K extends string>(text: string, names: readonly K[]): ReturnType<typeof fields<K>>[] {
  const parts: string[][] = [[]];
  let set = false;
  for (const row of rowsOf(text, names)) {
    if (!row.trim()) continue;
    const has = keyed(names).test(row);
    if (!has && set) {
      parts.push([]);
      set = false;
    }
    parts.at(-1)!.push(row);
    set ||= has;
  }
  return parts.filter((rows) => rows.length).map((rows) => fields(`${rows.join('\n')}\n`, names));
}

/* ---------------------------------------------------- carrying out ------------------------------------------------- */

export const ON = /^\W*(on|yes|true|auto|automatic|enable|enabled)\b/i;
export const OFF = /^\W*(off|no|none|false|open|disable|disabled|remove|removed)\b/i;

export const no = (why: string): string => `${NOT_DONE}${why}`;

export interface Line {
  what: string;
  /** Why it did not work. */
  error?: string;
}
/** Several things at once: what worked is told as done, what did not with its reason. */
export function report(who: string, place: string, lines: Line[]): string {
  const did = lines.filter(({ error }) => !error).map(({ what }) => what);
  const failed = lines.flatMap(({ what, error }) => (error ? [`${what} (${error})`] : []));
  if (!did.length) return no(failed.join('; ') || 'nothing there needed to be changed');
  return `${who} ${did.join('; ')} on ${place}.${failed.length ? ` Did not work: ${failed.join('; ')}.` : ''}`;
}

/** What somebody has to write for it. A text: why it could not be written. */
export async function asWritten<T>(run: () => Promise<T>): Promise<T | string> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BrainError) return `nobody could write it just now (${error.message})`;
    throw error;
  }
}

const Edits = z.object({
  title: z.string().describe('commit message, under 60 characters'),
  edits: z
    .array(z.object({ find: z.string(), replace: z.string() }))
    .describe(
      'passages copied from the file character by character, each once in it, with what takes their place'
    ),
  whole: z
    .string()
    .nullable()
    .describe('the complete new file when most of it changes or it is new, otherwise null'),
  summary: z.string().describe('what is different now, one plain sentence, under 25 words'),
  impossible: z.string().nullable().describe('why it cannot be done with what is known, otherwise null')
});

/** Lets somebody of the house change one text as ordered. A text as the answer: why not. */
export async function rework(input: {
  task: string;
  system: string;
  /** The house and the place the text stands in. */
  about: string;
  path: string;
  old: string | null;
  order: string;
}): Promise<{ text: string; title: string; summary: string } | string> {
  const { path, old, order } = input;
  const made = await asWritten(() =>
    brain.json({
      task: input.task,
      lane: 'live',
      system: input.system,
      schema: Edits,
      maxTokens: 7000,
      prompt: `${input.about}\n<file path="${path}">\n${old === null ? '(does not exist yet)' : old.slice(0, 40_000)}\n</file>\n<order>\n${order}\n</order>\nChange the file as ordered. Prefer few exact edits; facts, numbers, code and links that the order does not speak of stay as they are.`
    })
  );
  if (typeof made === 'string') return made;
  if (made.impossible) return made.impossible;
  let text = made.whole ?? old ?? '';
  if (!made.whole)
    for (const { find, replace } of made.edits) {
      const at = find ? text.indexOf(find) : -1;
      if (at < 0) return `the passage "${find.slice(0, 80)}" is not in ${path} any more`;
      text = text.slice(0, at) + replace + text.slice(at + find.length);
    }
  return { text, title: made.title, summary: made.summary };
}
