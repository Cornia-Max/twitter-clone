import type { Ms } from '@/contracts/common';

/** X's search operators. */
export interface ParsedQuery {
  /** Lowercase words that must all appear. */
  words: string[];
  phrases: string[];
  without: string[];
  tags: string[];
  from?: string;
  to?: string;
  mentioning?: string;
  since?: Ms;
  until?: Ms;
  minFaves?: number;
  minRetweets?: number;
  filter: string[];
  /** What is left for people and engines that do not know operators. */
  plain: string;
}

export function parseQuery(query: string): ParsedQuery {
  const out: ParsedQuery = { words: [], phrases: [], without: [], tags: [], filter: [], plain: '' };
  const rest = query.replace(/"([^"]+)"/g, (_, phrase: string) => {
    out.phrases.push(phrase.toLowerCase());
    return ' ';
  });
  for (const token of rest.split(/\s+/).filter(Boolean)) {
    const [, operator, value] = /^(-?[a-z_]+):(.+)$/i.exec(token) ?? [];
    const lower = value?.toLowerCase().replace(/^@/, '');
    switch (operator?.toLowerCase()) {
      case 'from':
        out.from = lower;
        continue;
      case 'to':
        out.to = lower;
        continue;
      case 'since':
      case 'until': {
        const at = Date.parse(value);
        if (!Number.isNaN(at)) out[operator.toLowerCase() as 'since' | 'until'] = at;
        continue;
      }
      case 'min_faves':
        out.minFaves = Number(value) || 0;
        continue;
      case 'min_retweets':
        out.minRetweets = Number(value) || 0;
        continue;
      case 'filter':
        out.filter.push(lower);
        continue;
    }
    if (/^@\w+$/.test(token)) out.mentioning = token.slice(1).toLowerCase();
    else if (/^#[\p{L}\p{N}_]+$/u.test(token)) out.tags.push(token.slice(1).toLowerCase());
    else if (/^-\S/.test(token)) out.without.push(token.slice(1).toLowerCase());
    else if (token !== 'OR') out.words.push(token.toLowerCase());
  }
  out.plain = [...out.phrases, ...out.tags, ...out.words, out.mentioning].filter(Boolean).join(' ');
  return out;
}

export interface Searchable {
  text: string;
  handle: string;
  replyToHandle?: string;
  createdAt: Ms;
  likes: number;
  reposts: number;
  mediaKinds: string[];
  hasLink: boolean;
  isReply: boolean;
  verified: boolean;
}

/** "pie" is in "pies" but not in "copied". Languages that write without spaces are searched anywhere. */
function says(text: string, word: string): boolean {
  if (/[^\u0000-\u024f]/.test(word)) return text.includes(word);
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    if (!at || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true;
  return false;
}

export function matches(q: ParsedQuery, post: Searchable): boolean {
  const text = `${post.text} ${post.handle}`.toLowerCase();
  const handle = post.handle.toLowerCase();
  if (q.from && handle !== q.from) return false;
  if (q.to && post.replyToHandle?.toLowerCase() !== q.to) return false;
  if (q.mentioning && !text.includes(`@${q.mentioning}`) && handle !== q.mentioning) return false;
  if (q.since && post.createdAt < q.since) return false;
  if (q.until && post.createdAt >= q.until) return false;
  if (q.minFaves && post.likes < q.minFaves) return false;
  if (q.minRetweets && post.reposts < q.minRetweets) return false;
  for (const kind of q.filter) {
    if (kind === 'media' && !post.mediaKinds.length) return false;
    if (kind === 'images' && !post.mediaKinds.includes('image')) return false;
    if (kind === 'videos' && !post.mediaKinds.includes('video')) return false;
    if (kind === 'links' && !post.hasLink) return false;
    if (kind === 'replies' && !post.isReply) return false;
    if (kind === 'verified' && !post.verified) return false;
  }
  if (q.tags.some((tag) => !text.includes(tag))) return false;
  if (q.phrases.some((phrase) => !text.includes(phrase))) return false;
  if (q.without.some((word) => says(text, word))) return false;
  return q.words.every((word) => says(text, word) || handle.includes(word));
}
