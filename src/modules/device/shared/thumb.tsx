import { useEffect, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import type { CSSProperties } from 'react';

const EDGE = 360;
const KEEP = 400;
const AT_ONCE = 3;

export interface Thumbnail {
  url: string;
  width: number;
  height: number;
  /** Films only. */
  durationMs?: number;
}

const cache = new Map<string, Promise<Thumbnail | null>>();
const waiting: (() => void)[] = [];
let running = 0;

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

const shrink = async (source: CanvasImageSource, width: number, height: number): Promise<string> => {
  const scale = Math.min(1, EDGE / Math.min(width, height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale))
  );
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 }));
};

/** Loads a film far enough to know its size, length and first picture. */
export async function openVideo(url: string, at = 0.1): Promise<HTMLVideoElement> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('This video cannot be played'));
  });
  // Recordings of a browser carry no length until somebody looks for their end.
  if (!Number.isFinite(video.duration)) {
    await new Promise<void>((resolve) => {
      video.ondurationchange = () => Number.isFinite(video.duration) && resolve();
      video.currentTime = 1e7;
      setTimeout(resolve, 2000);
    });
    video.ondurationchange = null;
  }
  await new Promise<void>((resolve) => {
    video.onseeked = () => resolve();
    video.currentTime = Math.min(at, Number.isFinite(video.duration) ? video.duration / 2 : at);
    setTimeout(resolve, 2000);
  });
  return video;
}

async function make(volume: string, path: string): Promise<Thumbnail | null> {
  const mime = mimeOf(path);
  const data = await vfs.read(volume, path);
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: mime });
  if (mime === 'image/svg+xml' || mime === 'image/gif') {
    const url = URL.createObjectURL(blob);
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    return { url, width: picture.naturalWidth || EDGE, height: picture.naturalHeight || EDGE };
  }
  if (mime.startsWith('video/')) {
    const url = URL.createObjectURL(blob);
    try {
      const video = await openVideo(url);
      return {
        url: await shrink(video, video.videoWidth, video.videoHeight),
        width: video.videoWidth,
        height: video.videoHeight,
        ...(Number.isFinite(video.duration) && { durationMs: video.duration * 1000 })
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const url = await shrink(bitmap, width, height);
  bitmap.close();
  return { url, width, height };
}

/** A small copy of a picture or film, made once. `version` is the file's mtime. */
export function thumbnail(volume: string, path: string, version: number): Promise<Thumbnail | null> {
  const key = `${volume}:${path}:${version}`;
  const known = cache.get(key);
  if (known) {
    cache.delete(key);
    cache.set(key, known);
    return known;
  }
  const made = inTurn(() => make(volume, path)).catch(() => null);
  cache.set(key, made);
  if (cache.size > KEEP) {
    const [oldest, old] = cache.entries().next().value!;
    cache.delete(oldest);
    void old.then((thumb) => thumb && URL.revokeObjectURL(thumb.url));
  }
  return made;
}

/** Undefined while it is made, null when the file is not a picture after all. */
export function useThumb(volume: string, path: string, version: number): Thumbnail | null | undefined {
  const key = `${volume}:${path}:${version}`;
  const [made, setMade] = useState<{ key: string; thumb: Thumbnail | null }>();
  useEffect(() => {
    let alive = true;
    void thumbnail(volume, path, version).then((thumb) => alive && setMade({ key, thumb }));
    return () => void (alive = false);
  }, [key, volume, path, version]);
  return made?.key === key ? made.thumb : undefined;
}

export function Thumb({
  volume,
  path,
  version,
  alt = '',
  className,
  style
}: {
  volume: string;
  path: string;
  version: number;
  alt?: string;
  className?: string;
  style?: CSSProperties;
}): React.JSX.Element {
  const thumb = useThumb(volume, path, version);
  return thumb ? (
    <img
      src={thumb.url}
      alt={alt}
      draggable={false}
      className={cn('object-cover', className)}
      style={style}
    />
  ) : (
    <span
      role='img'
      aria-label={alt}
      className={cn('block bg-(--high)', thumb === undefined && 'animate-pulse', className)}
      style={style}
    />
  );
}
