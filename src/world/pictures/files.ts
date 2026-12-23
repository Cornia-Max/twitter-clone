import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { parseVfsUrl } from '@/ui/media-url';
import { mimeOf } from '@/ui/mime';
import type { Sight } from '@/brain';
import type { MediaItem } from '@/contracts/common';

export type Visible = Pick<MediaItem, 'kind' | 'url' | 'posterUrl' | 'alt'>;

export interface Loaded {
  sight: Omit<Sight, 'label'>;
  dataUrl: string;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

/** Longest side Claude gets to see. More costs more and shows it nothing new. */
export const SIDE = 1024;

/** Hosts that do not let pages of other sites read their pictures: our own server asks them instead. */
const closed = new Set(['www.artic.edu', 'openaccess-cdn.clevelandart.org']);

/** `most`: something larger than that is left where it is. */
export async function bytesOf(url: string, most = Infinity): Promise<Blob | null> {
  const file = parseVfsUrl(url);
  if (file)
    return new Blob([(await vfs.read(file.volume, file.path)) as Uint8Array<ArrayBuffer>], {
      type: mimeOf(file.path)
    });
  const host = url.startsWith('https:') ? new URL(url).host : '';
  if (!closed.has(host))
    try {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (Number(response.headers.get('content-length') ?? 0) > most) {
        await response.body?.cancel();
        return null;
      }
      if (response.ok) return await response.blob();
    } catch {
      closed.add(host);
    }
  if (!host) return null;
  const answer = await mirror.raw(url, { base64: true });
  if (!answer || answer.status !== 200 || answer.truncated || !/^image\//.test(answer.contentType))
    return null;
  const binary = Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0));
  return new Blob([binary], { type: answer.contentType });
}

export async function imageOf(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export function canvasOf(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot draw on a canvas.');
  return { canvas, context };
}

/** The file itself, in an address that needs no network. Null when it is no picture or cannot be had. */
export async function dataUrlOf(url: string): Promise<string | null> {
  const file = await bytesOf(url).catch(() => null);
  if (!file || !/^image\//.test(file.type)) return null;
  return new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => done(null);
    reader.readAsDataURL(file);
  });
}

/** The way Claude takes pictures. Null when the canvas cannot be read. */
export function sightOf(canvas: HTMLCanvasElement): Pick<Loaded, 'sight' | 'dataUrl'> | null {
  let dataUrl = canvas.toDataURL('image/webp', 0.86);
  // Safari cannot write WebP and answers with a PNG, which for a photo is ten times as large.
  if (dataUrl.startsWith('data:image/png')) dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const [, mediaType, data] = /^data:(image\/(?:webp|png|jpeg));base64,(.+)$/.exec(dataUrl) ?? [];
  return data ? { sight: { mediaType: mediaType as Sight['mediaType'], data }, dataUrl } : null;
}

/** Null when it cannot be shown: gone, blocked, or a video without a still. */
export async function load(item: Visible, side = SIDE): Promise<Loaded | null> {
  const url =
    item.kind === 'video' || item.kind === 'audio' || item.kind === 'file' ? item.posterUrl : item.url;
  if (!url) return null;
  let address: string | undefined;
  try {
    const source = await bytesOf(url);
    if (!source) return null;
    address = URL.createObjectURL(source);
    const image = await imageOf(address);
    const [w, h] = [image.naturalWidth || side, image.naturalHeight || side];
    const scale = Math.min(1, side / Math.max(w, h));
    const { canvas, context } = canvasOf(w * scale, h * scale);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const seen = sightOf(canvas);
    return seen && { ...seen, width: canvas.width, height: canvas.height, canvas };
  } catch {
    return null;
  } finally {
    if (address) URL.revokeObjectURL(address);
  }
}
