import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { colourOf, groundFor, INK, isLight, textOn } from './colour';
import { VOLUME } from './state';
import type { Logo } from './state';

/** Large enough for every place that shows one. */
export const SIDE = 512;
/** What a finger still moves smoothly on an old phone. */
const WORK_SIDE = 1600;

export function canvas(width: number, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = Math.max(1, Math.round(width));
  element.height = Math.max(1, Math.round(height));
  const context = element.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot draw.');
  context.imageSmoothingQuality = 'high';
  return [element, context];
}

/** Any picture this browser can show, brought down to a size it can move. Null when it cannot. */
export async function decode(file: Blob): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // Drawings without a size of their own come as 0 x 0.
    const [w, h] = [image.naturalWidth || 1024, image.naturalHeight || 1024];
    const vector = /svg/.test(file.type);
    const scale = vector ? 1024 / Math.max(w, h) : Math.min(1, WORK_SIDE / Math.max(w, h));
    const [element, context] = canvas(w * scale, h * scale);
    context.drawImage(image, 0, 0, element.width, element.height);
    return element;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function decodeUrl(url: string): Promise<HTMLCanvasElement | null> {
  const file = parseVfsUrl(url);
  try {
    if (!file) return await decode(await (await fetch(url)).blob());
    const data = await vfs.read(file.volume, file.path);
    const type = /\.svg$/i.test(file.path) ? 'image/svg+xml' : '';
    return await decode(new Blob([data as Uint8Array<ArrayBuffer>], { type }));
  } catch {
    return null;
  }
}

export function seesThrough(element: HTMLCanvasElement): boolean {
  const [small, context] = canvas(64);
  context.drawImage(element, 0, 0, 64, 64);
  const { data } = context.getImageData(0, 0, small.width, small.height);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 200) clear++;
  return clear > 40;
}

const bytes = (element: HTMLCanvasElement, mime: string): Promise<Uint8Array> =>
  new Promise((resolve, reject) =>
    element.toBlob(
      (blob) =>
        blob
          ? void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
          : reject(new Error('This picture could not be saved.')),
      mime,
      0.92
    )
  );

async function keep(element: HTMLCanvasElement, mime: 'image/png' | 'image/jpeg'): Promise<string> {
  const path = `/logos/${newId('logo')}.${mime === 'image/png' ? 'png' : 'jpg'}`;
  await vfs.write(VOLUME, path, await bytes(element, mime));
  return vfsUrl(VOLUME, path);
}

/** Saves a square picture as a logo. What has no ground gets one, or it would vanish on a dark screen. */
export async function keepLogo(square: HTMLCanvasElement, made: Logo['made']): Promise<Logo> {
  const [element, context] = canvas(SIDE);
  context.drawImage(square, 0, 0, SIDE, SIDE);
  const { data } = context.getImageData(0, 0, SIDE, SIDE);
  const colour = colourOf(data);
  if (!seesThrough(element))
    return { url: await keep(element, made === 'letter' ? 'image/png' : 'image/jpeg'), colour, made };
  const [plate, paint] = canvas(SIDE);
  paint.fillStyle = isLight(data) ? INK : '#ffffff';
  paint.fillRect(0, 0, SIDE, SIDE);
  // Profile pictures are round in most places: the corners of the square have to stay inside.
  const inset = SIDE * 0.13;
  paint.drawImage(element, inset, inset, SIDE - 2 * inset, SIDE - 2 * inset);
  return { url: await keep(plate, 'image/png'), mark: await keep(element, 'image/png'), colour, made };
}

export const initialOf = (name: string): string => (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '').toUpperCase();

/** The first letter on a ground of the company's colour. */
export async function letterLogo(name: string): Promise<Logo> {
  const [element, context] = canvas(SIDE);
  const ground = groundFor(name);
  const font = `600 ${SIDE * 0.62}px 'Google Sans Flex Variable', 'Roboto Flex Variable', system-ui, sans-serif`;
  await document.fonts?.load(font, initialOf(name)).catch(() => undefined);
  context.fillStyle = ground;
  context.fillRect(0, 0, SIDE, SIDE);
  context.fillStyle = textOn(ground);
  context.font = font;
  const letter = initialOf(name) || 'C';
  const box = context.measureText(letter);
  // Centred by its ink, not by the line it stands on.
  context.fillText(
    letter,
    (SIDE - box.actualBoundingBoxRight + box.actualBoundingBoxLeft) / 2,
    (SIDE + box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2
  );
  return { url: await keep(element, 'image/png'), colour: ground, made: 'letter' };
}

/** A picture that nobody chose in the end. */
export async function dropLogo(logo: Logo | null | undefined): Promise<void> {
  for (const url of [logo?.url, logo?.mark]) {
    const file = url ? parseVfsUrl(url) : null;
    if (file) await vfs.rm(file.volume, file.path).catch(() => undefined);
  }
}
