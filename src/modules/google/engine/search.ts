import { DAY } from '@/kernel/clock';
import { extensionOf } from '@/ui/mime';
import type { Email, EmailAddress } from '@/contracts/comms';
import type { Ms } from '@/contracts/common';

/** Gmail's search language: operators, quotes, minus, OR, ( ) and { }. */
export type Query =
  | { type: 'and' | 'or'; nodes: Query[] }
  | { type: 'not'; node: Query }
  | { type: 'term'; field: Field; value: string; exact?: boolean };

const FIELDS = [
  'from',
  'to',
  'cc',
  'bcc',
  'subject',
  'label',
  'in',
  'is',
  'has',
  'filename',
  'category',
  'before',
  'after',
  'older',
  'newer',
  'older_than',
  'newer_than',
  'larger',
  'smaller',
  'size',
  'list',
  'deliveredto'
] as const;
type Field = (typeof FIELDS)[number] | 'text';

interface Word {
  type: 'word';
  text: string;
  quoted: boolean;
}
interface Bracket {
  type: 'open' | 'close';
  char: string;
}
type Token = Bracket | Word | { type: 'op'; field: Field } | { type: 'minus' };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const char = input[i];
    if (/\s/.test(char)) i++;
    else if ('(){}'.includes(char)) {
      tokens.push({ type: '({'.includes(char) ? 'open' : 'close', char });
      i++;
    } else if (char === '"') {
      const end = input.indexOf('"', i + 1);
      const text = input.slice(i + 1, end < 0 ? undefined : end);
      if (text.trim()) tokens.push({ type: 'word', text: text.trim(), quoted: true });
      i = end < 0 ? input.length : end + 1;
    } else if (char === '-' && /\S/.test(input[i + 1] ?? ' ') && (i === 0 || /[\s({]/.test(input[i - 1]))) {
      tokens.push({ type: 'minus' });
      i++;
    } else {
      const word = /^[^\s"(){}]+/.exec(input.slice(i))![0];
      const split = /^([a-z_]+):(.*)$/i.exec(word);
      const field = split?.[1].toLowerCase() as Field | undefined;
      if (split && field && (FIELDS as readonly string[]).includes(field)) {
        tokens.push({ type: 'op', field });
        if (split[2]) tokens.push({ type: 'word', text: split[2], quoted: false });
      } else tokens.push({ type: 'word', text: word, quoted: false });
      i += word.length;
    }
  }
  return tokens;
}

const isOr = (token: Token): boolean => token.type === 'word' && !token.quoted && token.text === 'OR';

export function parseQuery(input: string): Query {
  const tokens = tokenize(input);
  let at = 0;

  const group = (field: Field, any: boolean): Query => {
    const nodes: Query[] = [];
    let or = false;
    while (at < tokens.length && tokens[at].type !== 'close') {
      const token = tokens[at];
      if (isOr(token)) {
        at++;
        or = nodes.length > 0;
        continue;
      }
      const next = one(field);
      if (!next) continue;
      if (or) {
        const previous = nodes.pop()!;
        nodes.push(
          previous.type === 'or'
            ? { type: 'or', nodes: [...previous.nodes, next] }
            : { type: 'or', nodes: [previous, next] }
        );
        or = false;
      } else nodes.push(next);
    }
    at++;
    return nodes.length === 1 ? nodes[0] : { type: any && nodes.length ? 'or' : 'and', nodes };
  };

  const one = (field: Field): Query | undefined => {
    const token = tokens[at++];
    if (!token || token.type === 'close') return undefined;
    if (token.type === 'minus') {
      const node = one(field);
      return node && { type: 'not', node };
    }
    if (token.type === 'open') return group(field, token.char === '{');
    if (token.type === 'op') {
      const next = tokens[at];
      // "from: ann" works like "from:ann"; an operator without a value is ignored while it is being typed.
      if (!next || (next.type !== 'word' && next.type !== 'open')) return undefined;
      return one(token.field);
    }
    if (token.type !== 'word') return undefined;
    return { type: 'term', field, value: token.text, ...(token.quoted && { exact: true }) };
  };

  const root = group('text', false);
  // A stray ')' must not swallow the rest.
  const rest: Query[] = [root];
  while (at < tokens.length) rest.push(group('text', false));
  return rest.length === 1 ? root : { type: 'and', nodes: rest };
}

/** '2026/12/01', '12/01/2026', '2026-12-01' or seconds → local midnight. */
function dateOf(value: string): Ms | null {
  const iso = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(value);
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]).getTime();
  if (us) return new Date(+us[3], +us[1] - 1, +us[2]).getTime();
  return /^\d{9,}$/.test(value) ? +value * 1000 : null;
}
function ageOf(value: string): Ms | null {
  const match = /^(\d+)([dmyh])$/i.exec(value);
  const unit = { h: DAY / 24, d: DAY, m: 30.44 * DAY, y: 365.25 * DAY }[match?.[2].toLowerCase() ?? ''];
  return match && unit ? +match[1] * unit : null;
}
function sizeOf(value: string): number | null {
  const match = /^([\d.]+)([km])?b?$/i.exec(value);
  return match ? +match[1] * { k: 1e3, m: 1e6 }[match[2]?.toLowerCase() as 'k' | 'm']! || +match[1] : null;
}

export interface SearchContext {
  now: Ms;
  /** The player's addresses, for from:me and to:me. */
  me: string[];
  muted?: ReadonlySet<string>;
}

export const mailSize = (mail: Email): number =>
  mail.text.length +
  (mail.html?.length ?? 0) +
  2000 +
  (mail.attachments ?? []).reduce((sum, a) => sum + a.sizeBytes, 0);

const words = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}@.+$€£%#-]+/gu, ' ')} `;
/** Words match from their start ('invo' finds 'invoice'), quoted phrases literally. */
const contains = (haystack: string, needle: string, exact?: boolean): boolean => {
  const wanted = needle.toLowerCase();
  return exact
    ? haystack.toLowerCase().includes(wanted)
    : words(haystack).includes(` ${words(wanted).trim()}`);
};

function who(list: EmailAddress[], value: string, context: SearchContext): boolean {
  if (value.toLowerCase() === 'me') return list.some(({ email }) => context.me.includes(email.toLowerCase()));
  const wanted = value.toLowerCase();
  return list.some(({ name, email }) => email.toLowerCase().includes(wanted) || contains(name, value));
}

const slugged = (text: string): string => text.toLowerCase().replace(/[\s/_]+/g, '-');

function place(mail: Email, value: string, context: SearchContext): boolean {
  switch (value.toLowerCase()) {
    case 'anywhere':
      return true;
    case 'inbox':
      return mail.folder === 'inbox';
    case 'sent':
      return mail.folder === 'sent';
    case 'draft':
    case 'drafts':
      return mail.folder === 'drafts';
    case 'spam':
      return mail.folder === 'spam';
    case 'trash':
    case 'bin':
      return mail.folder === 'trash';
    case 'archive':
      return mail.folder === 'archive';
    case 'scheduled':
      return mail.folder === 'scheduled';
    case 'snoozed':
      return !!mail.snoozedUntil && mail.snoozedUntil > context.now;
    case 'starred':
      return mail.starred;
    case 'important':
      return !!mail.important;
    case 'unread':
      return !mail.read;
    default:
      return mail.labels.some((label) => slugged(label) === slugged(value));
  }
}

function term(
  mail: Email,
  { field, value, exact }: Extract<Query, { type: 'term' }>,
  context: SearchContext
): boolean {
  switch (field) {
    case 'text':
      return contains(
        [
          mail.subject,
          mail.text,
          ...[mail.from, ...mail.to, ...(mail.cc ?? [])].flatMap(({ name, email }) => [name, email]),
          ...(mail.attachments ?? []).map(({ name }) => name)
        ].join(' \n '),
        value,
        exact
      );
    case 'from':
      return who([mail.from], value, context);
    case 'to':
      return who([...mail.to, ...(mail.cc ?? []), ...(mail.bcc ?? [])], value, context);
    case 'deliveredto':
      return who(mail.to, value, context);
    case 'cc':
      return who(mail.cc ?? [], value, context);
    case 'bcc':
      return who(mail.bcc ?? [], value, context);
    case 'list':
      return mail.from.email.toLowerCase().includes(value.toLowerCase());
    case 'subject':
      return contains(mail.subject, value, exact);
    case 'in':
      return place(mail, value, context);
    case 'label':
      return place(mail, value, context);
    case 'category':
      return mail.category === value.toLowerCase();
    case 'is':
      if (value.toLowerCase() === 'read') return mail.read;
      if (value.toLowerCase() === 'muted') return !!context.muted?.has(mail.threadId);
      return /^(unread|starred|important|snoozed)$/i.test(value) && place(mail, value, context);
    case 'has': {
      const what = value.toLowerCase();
      if (what === 'attachment') return !!mail.attachments?.length;
      if (what === 'userlabels') return mail.labels.length > 0;
      if (what === 'nouserlabels') return !mail.labels.length;
      if (what === 'pdf') return !!mail.attachments?.some(({ name }) => extensionOf(name) === 'pdf');
      if (what === 'image') return !!mail.attachments?.some(({ mime }) => mime.startsWith('image/'));
      if (what === 'link') return /https?:\/\//.test(mail.text);
      return false;
    }
    case 'filename':
      return !!mail.attachments?.some(
        ({ name }) =>
          contains(name.replace(/\./g, ' '), value) || name.toLowerCase().includes(value.toLowerCase())
      );
    case 'before':
    case 'older': {
      const limit = dateOf(value);
      return limit !== null && mail.at < limit;
    }
    case 'after':
    case 'newer': {
      const limit = dateOf(value);
      return limit !== null && mail.at >= limit;
    }
    case 'older_than': {
      const age = ageOf(value);
      return age !== null && context.now - mail.at > age;
    }
    case 'newer_than': {
      const age = ageOf(value);
      return age !== null && context.now - mail.at <= age;
    }
    case 'size':
    case 'larger': {
      const size = sizeOf(value);
      return size !== null && mailSize(mail) > size;
    }
    case 'smaller': {
      const size = sizeOf(value);
      return size !== null && mailSize(mail) < size;
    }
  }
}

export function matches(query: Query, mail: Email, context: SearchContext): boolean {
  if (query.type === 'term') return term(mail, query, context);
  if (query.type === 'not') return !matches(query.node, mail, context);
  return query.type === 'and'
    ? query.nodes.every((node) => matches(node, mail, context))
    : query.nodes.some((node) => matches(node, mail, context));
}

/** Spam and the bin are searched only when the query asks for them. */
export function looksInBin(query: Query): boolean {
  if (query.type === 'term')
    return (
      (query.field === 'in' || query.field === 'label') && /^(anywhere|spam|trash|bin)$/i.test(query.value)
    );
  return query.type === 'not' ? false : query.nodes.some(looksInBin);
}

/** Plain words of the query, for highlighting. */
export function wordsIn(query: Query): string[] {
  if (query.type === 'term') return query.field === 'text' || query.field === 'subject' ? [query.value] : [];
  return query.type === 'not' ? [] : query.nodes.flatMap(wordsIn);
}
