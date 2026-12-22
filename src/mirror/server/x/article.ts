import { decodeEntities, httpsUrl } from '../text';
import type { MirrorXPost } from '@/contracts/mirror';

/* Articles on X are Draft.js documents: a list of blocks with styles and entities on ranges of their text. */

interface Range {
  offset?: number;
  length?: number;
  style?: string;
  key?: number;
}
interface Block {
  type?: string;
  text?: string;
  inlineStyleRanges?: Range[];
  entityRanges?: Range[];
}
interface Entity {
  type?: string;
  data?: { url?: string; caption?: string; mediaItems?: { mediaId?: string }[]; tweetId?: string };
}
interface Picture {
  media_id?: string;
  media_info?: { original_img_url?: string };
}
export interface FxArticle {
  title?: string;
  preview_text?: string;
  cover_media?: Picture | null;
  content?: { blocks?: Block[]; entityMap?: { key?: string; value?: Entity }[] } | null;
  media_entities?: Picture[];
}

const MARKS: Record<string, string> = { BOLD: '**', ITALIC: '_', STRIKETHROUGH: '~~' };
const PREFIX: Record<string, string> = {
  'header-one': '## ',
  'header-two': '## ',
  'header-three': '### ',
  blockquote: '> ',
  'unordered-list-item': '- ',
  'ordered-list-item': '1. '
};

const escaped = (text: string): string => text.replace(/([\\`*_[\]<>])/g, '\\$1');

/** One paragraph in Markdown. Marks sit on words, not on the spaces around them, or they would not count. */
function inline({ text = '', inlineStyleRanges = [], entityRanges = [] }: Block, entities: Entity[]): string {
  const before = new Map<number, string>();
  const after = new Map<number, string>();
  const put = (range: Range, open: string, close: string): void => {
    let from = range.offset ?? 0;
    let to = from + (range.length ?? 0);
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (from >= to) return;
    before.set(from, `${before.get(from) ?? ''}${open}`);
    after.set(to, `${close}${after.get(to) ?? ''}`);
  };
  for (const range of entityRanges) {
    const url = httpsUrl(entities[range.key ?? -1]?.data?.url);
    if (url) put(range, '[', `](${url})`);
  }
  for (const range of inlineStyleRanges) {
    const mark = MARKS[(range.style ?? '').toUpperCase()];
    if (mark) put(range, mark, mark);
  }
  const cuts = [...new Set([0, text.length, ...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  return cuts
    .map(
      (from, i) =>
        `${after.get(from) ?? ''}${before.get(from) ?? ''}${escaped(decodeEntities(text.slice(from, cuts[i + 1] ?? from)))}`
    )
    .join('')
    .replace(/\n/g, '  \n');
}

export function articleFromFx(raw: FxArticle | null | undefined): MirrorXPost['article'] {
  if (!raw?.title) return undefined;
  const entities: Entity[] = [];
  for (const { key, value } of raw.content?.entityMap ?? []) if (value) entities[Number(key)] = value;
  const pictures = new Map(
    (raw.media_entities ?? []).map((item) => [item.media_id, httpsUrl(item.media_info?.original_img_url)])
  );
  const blocks = (raw.content?.blocks ?? []).map((block) => {
    if (block.type !== 'atomic') return `${PREFIX[block.type ?? ''] ?? ''}${inline(block, entities)}`;
    const { type, data } = entities[block.entityRanges?.[0]?.key ?? -1] ?? {};
    if (type === 'DIVIDER') return '---';
    if (type === 'TWEET' && data?.tweetId) return `https://x.com/i/status/${data.tweetId}`;
    return (data?.mediaItems ?? [])
      .map(({ mediaId }) => pictures.get(mediaId))
      .filter(Boolean)
      .map((url) => `![${escaped(data?.caption ?? '')}](${url})`)
      .join('\n\n');
  });
  return {
    title: decodeEntities(raw.title).trim(),
    preview: decodeEntities(raw.preview_text ?? '').trim(),
    coverUrl: httpsUrl(raw.cover_media?.media_info?.original_img_url),
    body: blocks.filter(Boolean).join('\n\n') || undefined
  };
}
