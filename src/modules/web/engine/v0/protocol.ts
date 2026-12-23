import { normalizePath } from '@/kernel/vfs';

/**
 * How v0 answers: text with a few tags in it, readable while it is still being written. A tag that is not closed yet is
 * work in progress.
 */

export type Piece =
  | { kind: 'title'; text: string }
  | { kind: 'site'; name: string; tagline: string }
  | { kind: 'use'; kits: string[] }
  | { kind: 'look'; body?: string; display?: string; tokens: Record<string, string> }
  | { kind: 'file'; path: string; text: string; done: boolean }
  | { kind: 'edit'; path: string; changes: { from: string; to: string }[]; done: boolean }
  | { kind: 'delete'; path: string }
  | { kind: 'do'; action: string; args: Record<string, string> }
  | { kind: 'end'; why: End };

/** Why v0 stops here. The last answer has to say it, so that words alone never pass for work. */
export type End = 'done' | 'answer' | 'ask';

export interface Reply {
  /** Everything outside the tags: what v0 says. */
  words: string;
  pieces: Piece[];
}

const attributes = (text: string): Record<string, string> =>
  Object.fromEntries([...text.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map(([, name, value]) => [name, value]));

const pathOf = (path: string | undefined): string => normalizePath((path ?? '').replace(/^\.?\//, ''));

/** Models like to wrap code in a fence although nobody asked. */
const unfenced = (text: string): string =>
  text
    .replace(/^\s*```[\w-]*\n/, '')
    .replace(/\n```\s*$/, '\n')
    .replace(/^\n+/, '');

const TAG = /<(title|site|use|look|file|edit|delete|do|action|end)\b([^>]*?)(\/?)>/;
/** Notes in square brackets are how this app talks to Claude, never what v0 says to somebody. */
const NOTES = /^[ \t]*\[(?:Done|Not finished|Buttons|Tested|Nothing was)\b[^\]\n]*\]?[ \t]*$/gim;

export function readReply(text: string): Reply {
  const pieces: Piece[] = [];
  let words = '';
  let rest = text;
  for (;;) {
    const open = TAG.exec(rest);
    if (!open) {
      // The beginning of a tag is not something v0 says.
      words += rest.replace(/<\/?[a-z]*(\s[^>]*)?$/, '');
      break;
    }
    words += rest.slice(0, open.index);
    const [whole, name, raw, closed] = open;
    const given = attributes(raw);
    rest = rest.slice(open.index + whole.length);
    let inner = '';
    let done = true;
    if (name === 'end') {
      const why = given.why as End;
      pieces.push({ kind: 'end', why: ['answer', 'ask'].includes(why) ? why : 'done' });
      continue;
    }
    if (!closed) {
      const end = rest.indexOf(`</${name}>`);
      done = end >= 0;
      inner = done ? rest.slice(0, end) : rest;
      rest = done ? rest.slice(end + name.length + 3) : '';
    }
    if (name === 'file') {
      if (given.path) pieces.push({ kind: 'file', path: pathOf(given.path), text: unfenced(inner), done });
    } else if (name === 'edit') {
      const changes = [...inner.matchAll(/<old>\n?([\s\S]*?)\n?<\/old>\s*<new>\n?([\s\S]*?)\n?<\/new>/g)].map(
        ([, from, to]) => ({ from, to })
      );
      if (given.path) pieces.push({ kind: 'edit', path: pathOf(given.path), changes, done });
    } else if (!done && !closed) break;
    else if (name === 'title') pieces.push({ kind: 'title', text: inner.trim() });
    else if (name === 'site')
      pieces.push({ kind: 'site', name: given.name ?? '', tagline: given.tagline ?? '' });
    else if (name === 'use')
      pieces.push({ kind: 'use', kits: (given.kits ?? inner).split(/[\s,]+/).filter(Boolean) });
    else if (name === 'do' || name === 'action') {
      // <action do="publish"/> is what comes out when Claude mixes up the two words.
      const { action = given.do ?? given.name ?? '', ...args } = given;
      if (name === 'action') delete args.do;
      // What is sent somewhere has quotes in it, so it stands inside the tag.
      if (inner.trim()) args.body ??= inner.trim();
      if (action) pieces.push({ kind: 'do', action, args });
    } else if (name === 'delete') pieces.push({ kind: 'delete', path: pathOf(given.path ?? inner.trim()) });
    else
      pieces.push({
        kind: 'look',
        body: given.body,
        display: given.display,
        tokens: Object.fromEntries(
          [...inner.matchAll(/--([\w-]+)\s*:\s*([^;\n]+)/g)].map(([, token, value]) => [token, value.trim()])
        )
      });
  }
  return {
    words: words
      .replace(/<\/end>/g, '')
      .replace(NOTES, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    pieces
  };
}

/** Applies old/new blocks. Returns the text, or the block that is not in the file. */
export function applyChanges(
  text: string,
  changes: { from: string; to: string }[]
): { text: string } | { missing: string } {
  let out = text;
  for (const { from, to } of changes) {
    if (out.includes(from)) {
      out = out.replace(from, () => to);
      continue;
    }
    // Indentation is what models get wrong; the words decide.
    const loose = from
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    const found = loose && new RegExp(loose).exec(out);
    // The same edit once more, after an answer that something else held up.
    if (!found && to.trim().length > 12 && out.includes(to.trim())) continue;
    if (!found) return { missing: from };
    out = out.slice(0, found.index) + to.trim() + out.slice(found.index + found[0].length);
  }
  return { text: out };
}
