import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import type { MediaItem } from '@/contracts/common';
import type { DeskFile } from '@/contracts/hands';

const kindOf = (mime: string): MediaItem['kind'] =>
  mime === 'image/gif'
    ? 'gif'
    : ((/^(image|video|audio)\//.exec(mime)?.[1] as 'image' | 'video' | 'audio' | undefined) ?? 'file');

/** A file as it leaves somebody's computer. What was sent stays as it was, whatever becomes of the original. */
export async function parcel(file: DeskFile, volume: string): Promise<MediaItem> {
  const id = newId('file');
  const from = parseVfsUrl(file.url);
  const path = `/${id}/${file.name}`;
  if (from) await vfs.copy(from.volume, from.path, volume, path);
  return {
    id,
    kind: kindOf(file.mime),
    url: from ? vfsUrl(volume, path) : file.url,
    name: file.name,
    sizeBytes: file.sizeBytes,
    ...(file.width && { width: file.width, height: file.height }),
    ...(file.alt && { alt: file.alt }),
    provenance: 'fictional'
  };
}
/** The same as Markdown, for places in which pictures stand in the text. */
export const asMarkdown = ({ kind, name = 'file', alt, url }: MediaItem): string =>
  `${kind === 'image' || kind === 'gif' ? '!' : ''}[${(alt ?? name).replace(/[[\]\n]/g, ' ').slice(0, 120)}](${encodeURI(url)})`;
