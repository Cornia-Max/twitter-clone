import { openApp, toast } from '@/os/api';
import { vfs } from '@/kernel/vfs';
import { extensionOf } from '@/ui/mime';
import { parseVfsUrl } from '@/ui/media-url';
import { freePath, PHONE } from '@/ui/phone-files';
import { mirror } from '@/mirror';
import type { MediaItem } from '@/contracts/common';

export type FileItem = Pick<MediaItem, 'url' | 'name' | 'kind'>;

export async function bytesOf(url: string): Promise<Uint8Array> {
  const file = parseVfsUrl(url);
  if (file) return vfs.read(file.volume, file.path);
  const answer = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => null);
  if (answer?.ok) return new Uint8Array(await answer.arrayBuffer());
  // Many servers let no other page read their files.
  const raw = await mirror.raw(url, { base64: true });
  if (raw?.status !== 200 || raw.truncated) throw new Error('not reachable');
  return Uint8Array.from(atob(raw.body), (c) => c.charCodeAt(0));
}

export function nameOf({ url, name, kind }: FileItem): string {
  const last = /^(?:data|blob):/.test(url)
    ? ''
    : decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() ?? '');
  const given = (name || last || 'image').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  if (extensionOf(given)) return given;
  const type = /^data:image\/(\w+)/.exec(url)?.[1] ?? (kind === 'gif' ? 'gif' : 'png');
  return `${given}.${type.replace('jpeg', 'jpg')}`;
}

/** Pictures land where Photos finds them, everything else with the downloads. */
export async function saveToPhone(item: FileItem): Promise<void> {
  const picture = item.kind === 'image' || item.kind === 'gif' || item.kind === 'svg';
  const folder = picture ? '/Pictures/Discord' : '/Download';
  try {
    const path = await freePath(PHONE, `${folder}/${nameOf(item)}`);
    await vfs.write(PHONE, path, await bytesOf(item.url));
    toast(picture ? 'Image saved' : 'Download complete', {
      label: 'Open',
      run: () =>
        picture ? openApp('photos') : openApp('files', `/?volume=phone&path=${encodeURIComponent(folder)}`)
    });
  } catch {
    toast(picture ? 'This image could not be saved.' : 'This file could not be downloaded.');
  }
}
