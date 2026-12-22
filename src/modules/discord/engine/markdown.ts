import type { Id, Ms } from '@/contracts/common';

/** Discord's own dialect of Markdown, which differs from GFM in almost every rule: no tables, no images, no HTML. */
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b' | 'i' | 'u' | 's' | 'spoiler'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; url: string; c: Inline[] }
  | { t: 'user' | 'role' | 'channel'; id: Id }
  | { t: 'everyone'; v: string }
  | { t: 'emoji'; name: string; id: Id }
  | { t: 'time'; at: Ms; style: string }
  | { t: 'br' };
export type Block =
  | { t: 'p' | 'sub'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3; c: Inline[] }
  | { t: 'quote'; c: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'pre'; lang: string; v: string };

type Rule = [RegExp, (match: RegExpExecArray) => Inline | null];
const wrap =
  (t: 'b' | 'i' | 'u' | 's' | 'spoiler'): Rule[1] =>
  (m) => ({ t, c: parseInline(m[1]) });

const URL_TAIL = /[.,:;"')\]!?*_~|]+$/;
/** Sentence punctuation after a link is not part of it; a closing bracket is when it was opened inside. */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const tail = URL_TAIL.exec(url)?.[0];
    if (!tail) return url;
    if (tail.endsWith(')') && url.split('(').length >= url.split(')').length) return url;
    url = url.slice(0, -1);
  }
}

const RULES: Rule[] = [
  [/\\([^0-9A-Za-z\s])/y, (m) => ({ t: 'text', v: m[1] })],
  [/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/y, (m) => ({ t: 'code', v: m[2].replace(/^ (.*) $/s, '$1') })],
  [/<@!?([\w:.-]+)>/y, (m) => ({ t: 'user', id: m[1] })],
  [/<@&([\w:.-]+)>/y, (m) => ({ t: 'role', id: m[1] })],
  [/<#([\w:.-]+)>/y, (m) => ({ t: 'channel', id: m[1] })],
  [/<a?:(\w+):([\w-]+)>/y, (m) => ({ t: 'emoji', name: m[1], id: m[2] })],
  [/<t:(\d{1,12})(?::([tTdDfFR]))?>/y, (m) => ({ t: 'time', at: Number(m[1]) * 1000, style: m[2] ?? 'f' })],
  [/<(https?:\/\/[^\s>]+)>/y, (m) => ({ t: 'link', url: m[1], c: [{ t: 'text', v: m[1] }] })],
  [
    /\[((?:\\.|[^[\]\\])+)\]\(<?(https?:\/\/[^\s<>)]+(?:\([^\s<>)]*\)[^\s<>)]*)*)>?(?: +"[^"]*")?\)/y,
    (m) => ({ t: 'link', url: m[2], c: parseInline(m[1]) })
  ],
  [
    /https?:\/\/[^\s<]+[^\s<]/y,
    (m) => {
      const url = trimUrl(m[0]);
      return { t: 'link', url, c: [{ t: 'text', v: url }] };
    }
  ],
  [/\*\*((?:\\.|[^\\])+?)\*\*(?!\*)/sy, wrap('b')],
  [/__((?:\\.|[^\\])+?)__(?!_)/sy, wrap('u')],
  [/~~((?:\\.|[^\\])+?)~~/sy, wrap('s')],
  [/\|\|((?:\\.|[^\\])+?)\|\|/sy, wrap('spoiler')],
  [/\*(?=\S)((?:\*\*|\\.|[^*\\])+?)(?<!\s)\*(?!\*)/sy, wrap('i')],
  [/_((?:__|\\.|[^\\_])+?)_(?!\w)/sy, wrap('i')],
  [/@(everyone|here)\b/y, (m) => ({ t: 'everyone', v: m[0] })],
  [/\n/y, () => ({ t: 'br' })]
];
/** Characters a rule can start with; everything else is copied without trying them. */
const SPECIAL = /[\\`<[h*_~|@\n]/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = (): void => {
    if (plain) out.push({ t: 'text', v: plain });
    plain = '';
  };
  for (let at = 0; at < text.length;) {
    SPECIAL.lastIndex = at;
    const next = SPECIAL.exec(text)?.index ?? text.length;
    plain += text.slice(at, next);
    at = next;
    if (at >= text.length) break;
    let taken = 0;
    for (const [pattern, build] of RULES) {
      pattern.lastIndex = at;
      const match = pattern.exec(text);
      const node = match && build(match);
      if (!match || !node) continue;
      // A bare link gives back the punctuation that followed it.
      taken = node.t === 'link' && match[0].startsWith('http') ? node.url.length : match[0].length;
      if (node.t === 'text') plain += node.v;
      else {
        flush();
        out.push(node);
      }
      break;
    }
    if (!taken) {
      plain += text[at];
      taken = 1;
    }
    at += taken;
  }
  flush();
  return out;
}

const FENCE = /```(?:([\w+#.-]+)\n)?\n*([\s\S]*?)\n*```/;
const BULLET = /^( *)([-*]|\d{1,9}\.) +(\S.*)$/;

function parseList(lines: string[], from: number): { block: Block; next: number } {
  const first = BULLET.exec(lines[from]) as RegExpExecArray;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: Block[][] = [];
  let i = from;
  while (i < lines.length) {
    const match = BULLET.exec(lines[i]);
    if (!match) {
      // An indented line without a bullet continues the item above it.
      const last = items.at(-1);
      if (last && /^ {2,}\S/.test(lines[i])) {
        last.push({ t: 'p', c: parseInline(lines[i].trim()) });
        i++;
        continue;
      }
      break;
    }
    if (match[1].length < indent) break;
    if (match[1].length > indent && items.length) {
      const nested = parseList(lines, i);
      items[items.length - 1].push(nested.block);
      i = nested.next;
      continue;
    }
    if (/\d/.test(match[2]) !== ordered) break;
    items.push([{ t: 'p', c: parseInline(match[3]) }]);
    i++;
  }
  return { block: { t: 'list', ordered, start: ordered ? parseInt(first[2]) : 1, items }, next: i };
}

function parseLines(text: string, depth: number): Block[] {
  const lines = text.split('\n');
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length && paragraph.some((line) => line.trim()))
      out.push({ t: 'p', c: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^(#{1,3}) +(\S.*)$/.exec(line);
    const small = /^-# +(\S.*)$/.exec(line);
    if (heading) {
      flush();
      out.push({ t: 'h', level: heading[1].length as 1 | 2 | 3, c: parseInline(heading[2].trim()) });
    } else if (small) {
      flush();
      out.push({ t: 'sub', c: parseInline(small[1]) });
    } else if (depth === 0 && line.startsWith('>>> ')) {
      flush();
      out.push({ t: 'quote', c: parseLines([line.slice(4), ...lines.slice(i + 1)].join('\n'), 1) });
      return out;
    } else if (depth === 0 && /^> /.test(line)) {
      flush();
      const quoted = [];
      while (i < lines.length && /^> /.test(lines[i])) quoted.push(lines[i++].slice(2));
      i--;
      out.push({ t: 'quote', c: parseLines(quoted.join('\n'), 1) });
    } else if (BULLET.test(line)) {
      flush();
      const { block, next } = parseList(lines, i);
      out.push(block);
      i = next - 1;
    } else paragraph.push(line);
  }
  flush();
  return out;
}

export function parseMessage(text: string): Block[] {
  const out: Block[] = [];
  let rest = text;
  for (;;) {
    const fence = FENCE.exec(rest);
    if (!fence) break;
    const before = rest.slice(0, fence.index).replace(/\n$/, '');
    if (before.trim()) out.push(...parseLines(before, 0));
    out.push({ t: 'pre', lang: fence[1] ?? '', v: fence[2] });
    rest = rest.slice(fence.index + fence[0].length).replace(/^\n/, '');
  }
  if (rest.trim()) out.push(...parseLines(rest, 0));
  return out;
}

const EMOJI =
  /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)(?:[\p{Emoji_Modifier}\uFE0F\u200D\u20E3]|\p{Extended_Pictographic}|\p{Regional_Indicator})*/gu;

/** Messages of nothing but emoji (up to 30) are shown large. */
export function isJumbo(text: string): boolean {
  const custom = text.match(/<a?:\w+:[\w-]+>/g)?.length ?? 0;
  const rest = text.replace(/<a?:\w+:[\w-]+>/g, '');
  const unicode = rest.match(EMOJI)?.length ?? 0;
  return custom + unicode > 0 && custom + unicode <= 30 && !rest.replace(EMOJI, '').trim();
}

/** Links that get a preview: not in code, not in <angle brackets>, each once. */
export function linksIn(text: string): string[] {
  const visible = text.replace(/```[\s\S]*?```|`[^`]*`|<https?:[^>]*>/g, ' ');
  return [...new Set((visible.match(/https?:\/\/[^\s<]+[^\s<]/g) ?? []).map(trimUrl))].slice(0, 5);
}

/** One line without markup, for notifications, reply previews and prompts. */
export function plainText(
  text: string,
  names: { user: (id: Id) => string; role: (id: Id) => string; channel: (id: Id) => string }
): string {
  return text
    .replace(/<@!?([\w:.-]+)>/g, (_, id: Id) => `@${names.user(id)}`)
    .replace(/<@&([\w:.-]+)>/g, (_, id: Id) => `@${names.role(id)}`)
    .replace(/<#([\w:.-]+)>/g, (_, id: Id) => `#${names.channel(id)}`)
    .replace(/<a?:(\w+):[\w-]+>/g, ':$1:')
    .replace(/<t:(\d+)(?::\w)?>/g, (_, at: string) => new Date(Number(at) * 1000).toLocaleString('en-US'))
    .replace(/<(https?:[^>]+)>/g, '$1');
}
/** Also drops the asterisks and spoilers, where nothing can be styled. */
export const flatText = (text: string): string =>
  text
    .replace(/\|\|[\s\S]+?\|\|/g, '▮▮▮▮')
    .replace(/```(?:[\w+#.-]+\n)?([\s\S]*?)```/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/^(#{1,3}|>{1,3}|-#) /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
