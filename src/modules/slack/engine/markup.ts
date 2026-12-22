import { ME } from './types';
import { userOf, staffOf } from './people';
import type { Workspace } from './types';
import type { Id } from '@/contracts/common';

/** One stretch of a line with its look. */
export type Piece =
  | { type: 'text'; text: string }
  | { type: 'bold' | 'italic' | 'strike'; pieces: Piece[] }
  | { type: 'code'; text: string }
  | { type: 'link'; url: string; text: string }
  | { type: 'user'; id: Id }
  | { type: 'channel'; id: Id }
  | { type: 'group'; name: string }
  | { type: 'emoji'; name: string };
export type Block =
  | { type: 'line'; pieces: Piece[] }
  | { type: 'quote'; lines: Piece[][] }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: Piece[][] };

const TOKEN =
  /`([^`\n]+)`|<@([^>\s]+)>|<#([^>\s]+)>|<!(\w+)>|<((?:https?|mailto):[^>|\s]+)(?:\|([^>]+))?>|\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|_([^\s_](?:[^_\n]*[^\s_])?)_(?![\w_])|~([^\s~](?:[^~\n]*[^\s~])?)~(?![\w~])|((?:https?:\/\/)[^\s<>|]+[^\s<>|.,;:!?)\]'"])|\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|dev|app|blog)(?:\/[^\s<>|]*[^\s<>|.,;:!?)\]'"])?)(?![\w@-])|:([a-z0-9_+-]{2,40}):/g;

export function piecesOf(line: string, depth = 0): Piece[] {
  const pieces: Piece[] = [];
  let last = 0;
  const text = (to: number): void => {
    if (to > last) pieces.push({ type: 'text', text: line.slice(last, to) });
  };
  for (const match of line.matchAll(TOKEN)) {
    const [all, code, user, channel, group, url, label, bold, italic, strike, bare, site, emoji] = match;
    const before = line[match.index - 1];
    // snake_case_words and 2*3*4 are no formatting.
    if ((bold ?? italic ?? strike) !== undefined && before && /[\p{L}\p{N}_*~]/u.test(before)) continue;
    // The second half of a mail address is no website.
    if (site && before && /[@./\w-]/.test(before)) continue;
    if (match.index < last) continue;
    text(match.index);
    last = match.index + all.length;
    if (code !== undefined) pieces.push({ type: 'code', text: code });
    else if (user) pieces.push({ type: 'user', id: user });
    else if (channel) pieces.push({ type: 'channel', id: channel });
    else if (group) pieces.push({ type: 'group', name: group });
    else if (url) pieces.push({ type: 'link', url, text: label ?? url.replace(/^mailto:/, '') });
    else if (bare) pieces.push({ type: 'link', url: bare, text: bare });
    else if (site) pieces.push({ type: 'link', url: `https://${site}`, text: site });
    else if (emoji) pieces.push({ type: 'emoji', name: emoji });
    else {
      const inner = bold ?? italic ?? strike ?? '';
      pieces.push({
        type: bold !== undefined ? 'bold' : italic !== undefined ? 'italic' : 'strike',
        pieces: depth < 3 ? piecesOf(inner, depth + 1) : [{ type: 'text', text: inner }]
      });
    }
  }
  text(line.length);
  return pieces;
}

const BULLET = /^\s*[•\-*]\s+(?=\S)/;
const NUMBER = /^\s*\d{1,2}[.)]\s+(?=\S)/;

export function blocksOf(text: string): Block[] {
  return text.split(/```/).flatMap((part, i, all): Block[] => {
    if (i % 2 && i < all.length - 1) return [{ type: 'code', text: part.replace(/^\w*\n|\n$/g, '') }];
    const blocks: Block[] = [];
    const lines = (i % 2 ? `\`\`\`${part}` : part).split('\n');
    // The line breaks around a block of code belong to it.
    if (i && !lines[0].trim()) lines.shift();
    if (i < all.length - 1 && lines.length && !lines.at(-1)?.trim()) lines.pop();
    for (const line of lines) {
      const last = blocks.at(-1);
      if (/^>/.test(line)) {
        const pieces = piecesOf(line.replace(/^>\s?/, ''));
        if (last?.type === 'quote') last.lines.push(pieces);
        else blocks.push({ type: 'quote', lines: [pieces] });
      } else if (BULLET.test(line) || NUMBER.test(line)) {
        const ordered = NUMBER.test(line);
        const pieces = piecesOf(line.replace(ordered ? NUMBER : BULLET, ''));
        if (last?.type === 'list' && last.ordered === ordered) last.items.push(pieces);
        else blocks.push({ type: 'list', ordered, items: [pieces] });
      } else blocks.push({ type: 'line', pieces: piecesOf(line) });
    }
    return blocks;
  });
}

/** Ids become names: for prompts (`handles`), notifications, search and lists. */
export const plain = (text: string, ws: Workspace | undefined, handles = false): string =>
  text
    .replace(/<@([^>\s]+)>/g, (_, id: string) => {
      const user = userOf(ws, id);
      return `@${handles ? user.handle : user.name}`;
    })
    .replace(/<#([^>\s]+)>/g, (_, id: string) => `#${ws?.channels[id]?.name ?? 'channel'}`)
    .replace(/<!(\w+)>/g, '@$1')
    .replace(/<((?:https?|mailto):[^>|\s]+)\|([^>]+)>/g, handles ? '$2 ($1)' : '$2')
    .replace(/<((?:https?|mailto):[^>|\s]+)>/g, '$1');

/** For a line in a list: without the signs of formatting. */
export const flat = (text: string, ws: Workspace | undefined): string =>
  plain(text, ws)
    .replace(/```(?:\w*\n)?/g, ' ')
    .replace(/(^|[\s(])[*_~`]+(?=\S)|(?<=\S)[*_~`]+(?=[\s.,!?)]|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/** What somebody typed becomes what Slack keeps: @names and #channels turn into ids. Code stays as it is. */
export function resolve(text: string, ws: Workspace, options: { mayPingAll?: boolean } = {}): string {
  const people = [ME, ...staffOf(ws).map(({ actorId }) => actorId)]
    .map((id) => userOf(ws, id))
    .sort((a, b) => b.name.length - a.name.length);
  const channels = Object.values(ws.channels).filter(({ kind, archived }) => kind === 'channel' && !archived);
  const named = (typed: string): string | undefined => {
    const wanted = typed.toLowerCase().replace(/\.$/, '');
    const found =
      people.find(({ handle }) => handle === wanted) ??
      ((some) => (some.length === 1 ? some[0] : undefined))(
        people.filter(({ handle }) => handle.split('.')[0] === wanted)
      );
    return found && `<@${found.id}>${typed.endsWith('.') ? '.' : ''}`;
  };
  return text
    .split(/(```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+)/)
    .map((part, i) => {
      if (i % 2) return part;
      let out = part;
      for (const { name, id } of people) if (name.includes(' ')) out = out.replaceAll(`@${name}`, `<@${id}>`);
      out = out.replace(
        /(^|[^\w<@])@([\p{L}\p{N}][\p{L}\p{N}.'-]*)/gu,
        (all, before: string, typed: string) => {
          if (/^(channel|here|everyone)$/i.test(typed))
            return options.mayPingAll === false ? all : `${before}<!${typed.toLowerCase()}>`;
          const id = named(typed);
          return id ? `${before}${id}` : all;
        }
      );
      return out.replace(/(^|[^\w<&])#([a-z0-9][\w-]*)/gi, (all, before: string, typed: string) => {
        const channel = channels.find(({ name }) => name === typed.toLowerCase());
        return channel ? `${before}<#${channel.id}>` : all;
      });
    })
    .join('');
}

/** Models write Markdown now and then; Slack has a markup of its own. */
export const fromMarkdown = (text: string): string =>
  text
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/~~([^~\n]+)~~/g, '~$1~')
    .replace(/(^|\n)#{1,4}\s+([^\n]+)/g, '$1*$2*')
    .replace(/!?\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '<$2|$1>');
