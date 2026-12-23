import { bytesOf, canvasOf, sightOf } from './files';
import { framesOfGif } from './gif-frames';
import type { Loaded, Visible } from './files';

/* A GIF or a short film on one sheet: a few of its moments in order, numbered. One picture costs a tenth of six, and
   what a GIF says is mostly in what happens, not in its first frame. */

/** How wide the whole sheet is. */
const WIDTH = 700;
const GAP = 4;
const MOMENTS = 6;
/** A film somebody would have to download for minutes is known by its still. */
const MOST_BYTES = 14_000_000;
/** After this the first frame has to do: people are waiting to react. */
const PATIENCE = 9000;

interface Film {
  width: number;
  height: number;
  /** How many different pictures there are at most. */
  frames: number;
  /** Shows the moment that lies `share` (0..1) of the way through. */
  at(share: number): Promise<CanvasImageSource>;
  close(): void;
}

const soon = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, no) => setTimeout(() => no(new Error('This film takes too long.')), ms))
  ]);

const once = (target: EventTarget, name: string): Promise<void> =>
  new Promise((done, no) => {
    target.addEventListener(name, () => done(), { once: true });
    target.addEventListener('error', () => no(new Error('This film cannot be played.')), { once: true });
  });

/** What a file is stands in its first bytes; servers and file names are often wrong. */
export function typeOf(bytes: Uint8Array): string {
  const text = String.fromCharCode(...bytes.subarray(0, 16));
  if (text.startsWith('GIF8')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.slice(4, 8) === 'ftyp') return /avi[fs]/.test(text.slice(8)) ? 'image/avif' : 'video/mp4';
  if (text.startsWith('\x1a\x45\xdf\xa3')) return 'video/webm';
  return '';
}

async function openVideo(file: Blob): Promise<Film> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const address = URL.createObjectURL(file);
  const close = (): void => {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(address);
  };
  try {
    const ready = once(video, 'loadeddata');
    video.src = address;
    video.load();
    // An iPhone fetches no frame before somebody plays the film. Without sound it may be started like this.
    const nudge = setTimeout(
      () =>
        void video
          .play()
          .then(() => video.pause())
          .catch(() => undefined),
      700
    );
    await soon(ready, PATIENCE).finally(() => clearTimeout(nudge));
  } catch (error) {
    close();
    throw error;
  }
  // What a browser recorded itself does not say how long it is.
  const length = Number.isFinite(video.duration) ? video.duration : 0;
  return {
    width: video.videoWidth,
    height: video.videoHeight,
    frames: length > 0.25 ? MOMENTS : 1,
    async at(share) {
      const time = length * share;
      if (Math.abs(video.currentTime - time) > 0.01) {
        const there = once(video, 'seeked');
        video.currentTime = time;
        // A phone that is busy shows the frame it has rather than none.
        await soon(there, 2500).catch(() => undefined);
        // Safari says it is there before the picture is.
        if ('requestVideoFrameCallback' in video)
          await Promise.race([
            new Promise((done) => video.requestVideoFrameCallback(done)),
            new Promise((done) => setTimeout(done, 80))
          ]);
      }
      return video;
    },
    close
  };
}

async function openImages(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Film | null> {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(type))) return null;
  const decoder = new ImageDecoder({ data: bytes, type });
  await soon(decoder.completed, PATIENCE);
  const frames = decoder.tracks.selectedTrack?.frameCount ?? 1;
  const { image: first } = await decoder.decode();
  const { displayWidth: width, displayHeight: height } = first;
  first.close();
  let last: VideoFrame | undefined;
  return {
    width,
    height,
    frames,
    async at(share) {
      last?.close();
      ({ image: last } = await decoder.decode({ frameIndex: Math.floor(share * frames) }));
      return last;
    },
    close() {
      last?.close();
      decoder.close();
    }
  };
}

function openGif(bytes: Uint8Array): Film {
  const gif = framesOfGif(bytes);
  const { canvas, context } = canvasOf(gif.width, gif.height);
  return {
    width: gif.width,
    height: gif.height,
    frames: gif.count,
    at(share) {
      const pixels = gif.frame(Math.floor(share * gif.count));
      context.putImageData(new ImageData(pixels, gif.width, gif.height), 0, 0);
      return Promise.resolve(canvas);
    },
    close: () => undefined
  };
}

/** How the moments lie on the sheet, so that each is as large as it can be. */
export function gridOf(width: number, height: number, frames: number): { across: number; down: number } {
  const shape = width / height;
  const [across, down] = shape < 0.7 ? [4, 1] : shape < 1.9 ? [3, 2] : [2, 3];
  if (frames >= across * down) return { across, down };
  const few = Math.min(across, frames);
  return { across: few, down: Math.max(1, Math.floor(frames / few)) };
}

async function layOut(film: Film): Promise<HTMLCanvasElement> {
  const { across, down } = gridOf(film.width, film.height, film.frames);
  const wide = Math.min((WIDTH - GAP * (across - 1)) / across, film.width * 1.6);
  const high = (wide * film.height) / film.width;
  const { canvas, context } = canvasOf(wide * across + GAP * (across - 1), high * down + GAP * (down - 1));
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const count = across * down;
  for (let i = 0; i < count; i++) {
    const x = (i % across) * (wide + GAP);
    const y = Math.floor(i / across) * (high + GAP);
    context.drawImage(await film.at((i + 0.5) / count), x, y, wide, high);
    context.fillStyle = '#000';
    context.fillRect(x, y, 18, 18);
    context.fillStyle = '#fff';
    context.font = 'bold 13px sans-serif';
    context.fillText(String(i + 1), x + 5, y + 14);
  }
  return canvas;
}

const MOVES = /^data:image\/gif|\.(?:gif|webp|apng)(?:$|\?)/i;
export const mayMove = ({ kind, url }: Visible): boolean =>
  kind === 'gif' || kind === 'video' || (kind === 'image' && MOVES.test(url));

/** Null for what does not move, or cannot be had: then `load` shows what there is. */
export async function sheetOf(item: Visible): Promise<Loaded | null> {
  if (!mayMove(item)) return null;
  let film: Film | null = null;
  try {
    const file = await soon(bytesOf(item.url, MOST_BYTES), PATIENCE);
    if (!file) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = typeOf(bytes) || file.type;
    if (type.startsWith('video/')) film = await openVideo(new Blob([bytes], { type }));
    else if (type.startsWith('image/'))
      film =
        (await openImages(bytes, type).catch(() => null)) ?? (type === 'image/gif' ? openGif(bytes) : null);
    if (!film || film.frames < 2 || !film.width || !film.height) return null;
    const canvas = await soon(layOut(film), PATIENCE);
    const seen = sightOf(canvas);
    return seen && { ...seen, width: canvas.width, height: canvas.height, canvas };
  } catch {
    return null;
  } finally {
    film?.close();
  }
}

/** Tenor keeps every GIF as a film and as a GIF file, and the letters before its name say which one it is. */
export function twinOf(item: Visible): Visible | null {
  const [, start, name] = /^(https:\/\/media\.tenor\.com\/[\w-]+)AAAPo\/(.+)\.mp4$/.exec(item.url) ?? [];
  return start ? { ...item, url: `${start}AAAAM/${name}.gif` } : null;
}
