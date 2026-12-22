import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { importToPhone } from '@/ui/file-picker';
import { describeFile } from '@/ui/phone-files';
import { parseVfsUrl } from '@/ui/media-url';
import type { MediaItem } from '@/contracts/common';
import type { PickedFile } from '@/ui/file-picker';

export const ACCEPT = 'image/*,video/mp4,video/quicktime,video/webm';
const MB = 1_000_000;
const LIMIT = { image: 5 * MB, gif: 15 * MB, video: 512 * MB };

/** Width, height and length, read from the file itself so the timeline can reserve the right space. */
async function measure(file: PickedFile, kind: MediaItem['kind']): Promise<Partial<MediaItem>> {
  const data = await vfs.read(file.volume, file.path);
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: file.mime });
  const url = URL.createObjectURL(blob);
  try {
    if (kind === 'video') {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = reject;
        video.src = url;
      });
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        durationMs: Math.round(video.duration * 1000)
      };
    }
    const image = new Image();
    image.src = url;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Files of the phone as attachments. Files X would refuse come back as a sentence. */
export async function toMedia(files: PickedFile[]): Promise<{ media: MediaItem[]; refused?: string }> {
  const media: MediaItem[] = [];
  let refused: string | undefined;
  for (const file of files) {
    const kind = file.mime === 'image/gif' ? 'gif' : file.mime.startsWith('video/') ? 'video' : 'image';
    if (!/^(image|video)\//.test(file.mime)) refused = 'Some of your media could not be loaded.';
    else if (file.sizeBytes > LIMIT[kind])
      refused = {
        image: 'Photos can be up to 5 MB.',
        gif: 'GIFs can be up to 15 MB.',
        video: 'Videos can be up to 512 MB.'
      }[kind];
    else
      try {
        media.push({
          id: newId('media'),
          kind,
          url: file.url,
          name: file.name,
          sizeBytes: file.sizeBytes,
          provenance: 'player',
          ...(await measure(file, kind))
        });
      } catch {
        refused = 'Some of your media could not be loaded.';
      }
  }
  return { media, refused };
}

/** Pasted or dropped from the player's own device: goes through the phone's Download folder like any upload. */
export const fromDevice = async (files: File[]): Promise<{ media: MediaItem[]; refused?: string }> =>
  toMedia(
    (
      await importToPhone(
        files.map((file) => ({ file, relativePath: file.name })),
        { accept: ACCEPT }
      )
    ).files
  );

/** `media=vfs:phone:/…` of a share or a deep link. */
export async function fromUrls(urls: string[]): Promise<{ media: MediaItem[]; refused?: string }> {
  const files: PickedFile[] = [];
  const web: MediaItem[] = [];
  for (const url of urls) {
    const place = parseVfsUrl(url);
    const stat = place && (await vfs.stat(place.volume, place.path));
    if (place && stat) files.push(describeFile(place.volume, { path: place.path, size: stat.size }));
    else if (/^(https:|data:image)/.test(url))
      web.push({ id: newId('media'), kind: 'image', url, provenance: 'player' });
  }
  const own = await toMedia(files);
  return { ...own, media: [...own.media, ...web] };
}
