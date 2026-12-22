import { mirror } from '@/mirror';
import { mimeOf } from '@/ui/mime';
import { parseVfsUrl } from '@/ui/media-url';
import { cleanSvg } from '@/ui/safe-svg';
import { vfs } from '@/kernel/vfs';
import { backdrop, bounds, inkOn, inOneColour, median, rgbOf, tone, withoutBackdrop } from './pixels';
import type { PageView } from './dom';
import type { PictureJob } from './plan';
import type { Pixels, Rgb } from './pixels';
import type { SiteImage, SiteLook } from '@/contracts/sites';

const read = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('unreadable picture'));
    reader.readAsDataURL(blob);
  });

const isSvg = (text: string): boolean => /^\s*(<\?xml|<!--|<!doctype svg|<svg)/i.test(text);
const svgUrl = (source: string): string | null => {
  const clean = cleanSvg(source);
  return clean && `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
};

/** Any picture address as a data: URL, which is the only kind a sandboxed page and a canvas both accept. */
export async function dataUrl(url: string): Promise<string | null> {
  try {
    if (/^data:image\/svg/i.test(url)) {
      const [head, body] = [url.slice(0, url.indexOf(',')), url.slice(url.indexOf(',') + 1)];
      return svgUrl(/;base64/i.test(head) ? atob(body) : decodeURIComponent(body));
    }
    if (url.startsWith('data:image/')) return url;
    const file = parseVfsUrl(url);
    if (file) {
      const type = mimeOf(file.path);
      if (/svg/.test(type)) return svgUrl(await vfs.readText(file.volume, file.path));
      return await read(
        new Blob([(await vfs.read(file.volume, file.path)) as Uint8Array<ArrayBuffer>], { type })
      );
    }
    // Our own server, for the small mark of a site.
    if (url.startsWith('/api/')) {
      const answer = await fetch(url);
      const blob = answer.ok ? await answer.blob() : null;
      return blob && /^image\//.test(blob.type) && blob.size > 60 ? await read(blob) : null;
    }
    if (url.startsWith('blob:')) return await read(await (await fetch(url)).blob());
    if (!/^https:/i.test(url)) return null;
    const answer = await mirror.raw(url, { base64: true });
    if (!answer || answer.status !== 200 || answer.truncated) return null;
    if (/svg/.test(answer.contentType)) {
      const text = answer.encoding ? atob(answer.body) : answer.body;
      return isSvg(text) ? svgUrl(text) : null;
    }
    return /^image\//.test(answer.contentType) && answer.encoding
      ? `data:${answer.contentType.split(';')[0]};base64,${answer.body}`
      : null;
  } catch {
    return null;
  }
}

async function load(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image.naturalWidth ? image : null;
  } catch {
    return null;
  }
}

const canvas = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const element = document.createElement('canvas');
  element.width = Math.max(1, Math.round(width));
  element.height = Math.max(1, Math.round(height));
  return [element, element.getContext('2d', { willReadFrequently: true })!];
};

/** The picture at most `side` pixels large, as pixels. */
function pixelsOf(image: HTMLImageElement, side = 640): Pixels {
  const scale = Math.min(
    /svg/.test(image.src.slice(0, 30)) ? 8 : 1,
    side / Math.max(image.naturalWidth, image.naturalHeight)
  );
  const [element, context] = canvas(image.naturalWidth * scale, image.naturalHeight * scale);
  context.drawImage(image, 0, 0, element.width, element.height);
  const { data } = context.getImageData(0, 0, element.width, element.height);
  return { data, width: element.width, height: element.height };
}

/** The same for any address, null when it is not a picture. */
export async function pixelsOfUrl(url: string, side: number): Promise<Pixels | null> {
  const data = await dataUrl(url);
  const image = data ? await load(data) : null;
  return image && pixelsOf(image, side);
}

function draw({ data, width, height }: Pixels): HTMLCanvasElement {
  const [element, context] = canvas(width, height);
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return element;
}

const LETTERS = 'Inter, "Inter Variable", system-ui, sans-serif';

function wordmark(name: string, height: number, color: string): HTMLCanvasElement {
  const font = `600 ${height}px ${LETTERS}`;
  const [, probe] = canvas(1, 1);
  probe.font = font;
  const width = probe.measureText(name).width;
  const [element, context] = canvas(width + 2, height * 1.3);
  context.font = font;
  context.fillStyle = color;
  context.textBaseline = 'middle';
  context.fillText(name, 1, element.height / 2);
  return element;
}

const css = ([r, g, b]: Rgb): string => `rgb(${r}, ${g}, ${b})`;

interface Neighbourhood {
  /** One colour for all of them, or null when every logo keeps its own. */
  color: Rgb | null;
  height: number;
  width: number;
  ratio: number;
}

/** How the logos next to it are treated. */
async function neighbourhood(job: PictureJob, view: PageView, look: SiteLook): Promise<Neighbourhood> {
  const boxes = job.neighbours
    .map((element) => view.box(element))
    .filter(({ width, height }) => width > 8 && height > 6);
  const tones: ({ color: Rgb; mono: boolean } | null)[] = [];
  const heights: number[] = [];
  const ratios: number[] = [];
  for (const element of job.neighbours.slice(0, 5)) {
    const box = view.box(element);
    if (element.localName === 'svg') {
      // Drawn in the page itself: nearly always in the colour of the text around it.
      const fills = [...element.querySelectorAll('[fill]')].map((node) => node.getAttribute('fill') ?? '');
      const own = fills.filter((fill) => /^(#|rgb)/.test(fill));
      const color = rgbOf(look.text) ?? [0, 0, 0];
      tones.push(
        new Set(own).size > 1
          ? { color, mono: false }
          : { color: (own[0] && hex(own[0])) || color, mono: true }
      );
      heights.push(box.height);
      ratios.push(box.width / Math.max(1, box.height));
      continue;
    }
    const source = element.localName === 'img' ? element.getAttribute('src') : null;
    const url = source && (await dataUrl(source));
    const image = url && (await load(url));
    if (!image) continue;
    const pixels = withoutBackdrop(pixelsOf(image, 240));
    const seen = tone(pixels);
    const inner = bounds(pixels);
    tones.push(seen);
    if (inner && box.height > 0) {
      const scale = Math.min(box.width / pixels.width, box.height / pixels.height);
      heights.push(inner.height * scale);
      ratios.push(inner.width / inner.height);
    }
  }
  const known = tones.filter((one) => one !== null);
  const mono = known.length > 0 && known.filter((one) => one.mono).length >= known.length * 0.75;
  const color = mono
    ? ([0, 1, 2].map((c) => median(known.filter((one) => one.mono).map((one) => one.color[c]))) as Rgb)
    : null;
  return {
    color,
    height: median(heights) || median(boxes.map(({ height }) => height)) * 0.7 || 26,
    width: Math.max(90, median(boxes.map(({ width }) => width)) * 1.1),
    ratio: median(ratios) || 3
  };
}

const hex = (value: string): Rgb | null => {
  const [, digits] = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value) ?? [];
  if (!digits) return rgbOf(value);
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};

const sourceOf = (element: Element): string | null =>
  (element.localName === 'picture' ? element.querySelector('img') : element)?.getAttribute('src') || null;

const isCutOut = ({ data }: Pixels): boolean => data.some((value, i) => i % 4 === 3 && value < 40);

const finish = (element: HTMLCanvasElement): string => element.toDataURL('image/webp', 0.92);

const isColoured = (color: Rgb | null): boolean => !!color && Math.max(...color) - Math.min(...color) > 60;

/** Colours belong to a mark and stay. When half of it would vanish on this page, it gets the ground it was made for. */
export function drownsOn({ data }: Pixels, [r, g, b]: Rgb): string | null {
  const ground = (r * 299 + g * 587 + b * 114) / 1000;
  let [all, lost] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    all++;
    const light = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    if (Math.abs(light - ground) < 40) lost++;
  }
  return all && lost / all > 0.4 ? (ground < 128 ? '#ffffff' : '#111111') : null;
}

function onPlate(mark: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const edge = Math.round(mark.height * 0.18);
  const [plate, context] = canvas(mark.width + edge * 2, mark.height + edge * 2);
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(0, 0, plate.width, plate.height, edge);
  context.fill();
  context.drawImage(mark, edge, edge);
  return plate;
}

/** A partner's logo the way the logos beside it are: same height, same treatment, nothing around it. */
async function logo(job: PictureJob, given: SiteImage | undefined, view: PageView, look: SiteLook) {
  const alone = !job.neighbours.length || job.kind === 'icon';
  const beside: Neighbourhood = alone
    ? { color: null, height: 26, width: 220, ratio: 3 }
    : await neighbourhood(job, view, look);
  const url = given && (await dataUrl(given.url));
  const image = url ? await load(url) : null;
  const name =
    (job.words ?? given?.alt ?? '').replace(/\s*\b(logo|icon|wordmark)\b\s*/gi, ' ').trim() || 'Partner';
  const text = css(beside.color ?? rgbOf(look.text) ?? [20, 20, 20]);
  const sharp = 3;

  let mark: HTMLCanvasElement | null = null;
  if (image) {
    const given = pixelsOf(image);
    // A sign on its own coloured tile is the whole logo; only a row in one colour gets the bare sign.
    const tile = !beside.color && isColoured(backdrop(given));
    let pixels = tile ? given : withoutBackdrop(given);
    let plate: string | null = null;
    const inner = bounds(pixels);
    const colours = tone(pixels);
    if (beside.color) pixels = inOneColour(pixels, beside.color);
    else if (colours?.mono && !tile) {
      // A black mark on a dark page would be gone.
      const page = rgbOf(look.background) ?? [255, 255, 255];
      const lightness = ([r, g, b]: Rgb): number => (r * 299 + g * 587 + b * 114) / 1000;
      if (Math.abs(lightness(colours.color) - lightness(page)) < 70)
        pixels = inOneColour(pixels, rgbOf(look.text) ?? [0, 0, 0]);
    } else plate = drownsOn(pixels, rgbOf(look.background) ?? [255, 255, 255]);
    if (inner) {
      const whole = draw(pixels);
      const [cropped, context] = canvas(inner.width, inner.height);
      if (tile) {
        context.beginPath();
        context.roundRect(0, 0, inner.width, inner.height, Math.min(inner.width, inner.height) * 0.2);
        context.clip();
      }
      context.drawImage(whole, -inner.x, -inner.y);
      mark = plate ? onPlate(cropped, plate) : cropped;
    }
  }
  const ratio = mark ? mark.width / mark.height : 0;
  let result: HTMLCanvasElement;
  if (job.kind === 'icon' && mark) {
    // Just the sign, in the square the others have.
    const box = view.box(job.target);
    const side = Math.min(40, Math.max(14, box.height || 20));
    const [square, context] = canvas(side * sharp, side * sharp);
    const scale = Math.min(square.width / mark.width, square.height / mark.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      mark,
      (square.width - mark.width * scale) / 2,
      (square.height - mark.height * scale) / 2,
      mark.width * scale,
      mark.height * scale
    );
    return { url: square.toDataURL('image/png'), size: [side, side] as [number, number], alt: name };
  }
  if (mark && ratio >= 1.7) result = mark;
  else {
    // A lone symbol says nothing in a row of names, so it gets its name next to it, as brand guides prescribe.
    const height = beside.height * sharp;
    const letters = wordmark(name, height * (mark ? 0.72 : 0.9), text);
    if (mark) {
      const symbol = height * 1.05;
      const wide = symbol * ratio;
      const [lockup, context] = canvas(
        wide + height * 0.32 + letters.width,
        Math.max(symbol, letters.height)
      );
      context.drawImage(mark, 0, (lockup.height - symbol) / 2, wide, symbol);
      context.drawImage(letters, wide + height * 0.32, (lockup.height - letters.height) / 2);
      result = lockup;
    } else result = letters;
  }
  const shape = result.width / result.height;
  let height = beside.height * (mark && ratio >= 1.7 ? 1 : 1.12);
  let width = height * shape;
  if (width > beside.width) [width, height] = [beside.width, beside.width / shape];
  const [final, context] = canvas(width * sharp, height * sharp);
  context.imageSmoothingQuality = 'high';
  context.drawImage(result, 0, 0, final.width, final.height);
  return {
    url: final.toDataURL('image/png'),
    size: [Math.round(width), Math.round(height)] as [number, number],
    alt: name
  };
}

/**
 * Artwork for a card, made from what the site already uses there: the neighbour's picture out of focus and turned
 * around, with the partner's mark on it when there is one.
 */
async function cover(job: PictureJob, given: SiteImage | undefined, view: PageView, look: SiteLook) {
  const box = view.box(job.target);
  const width = Math.min(900, Math.max(48, box.width));
  const height = Math.min(700, Math.max(48, box.height));
  const [element, context] = canvas(width * 1.5, height * 1.5);
  const url = given && (await dataUrl(given.url));
  const own = url ? await load(url) : null;
  const pixels = own && withoutBackdrop(pixelsOf(own));
  const isMark = pixels && (/svg/.test(own.src.slice(0, 30)) || !bounds(pixels) || isCutOut(pixels));
  if (own && !isMark) {
    const scale = Math.max(element.width / own.naturalWidth, element.height / own.naturalHeight);
    context.drawImage(
      own,
      (element.width - own.naturalWidth * scale) / 2,
      (element.height - own.naturalHeight * scale) / 2,
      own.naturalWidth * scale,
      own.naturalHeight * scale
    );
    return {
      url: finish(element),
      size: [Math.round(width), Math.round(height)] as [number, number],
      alt: given?.alt ?? ''
    };
  }
  let pattern: HTMLImageElement | null = null;
  const sources = job.neighbours.map((one) => sourceOf(one)).filter((source) => source !== null);
  for (const source of sources.toReversed().slice(0, 4)) {
    const data = await dataUrl(source);
    pattern = data ? await load(data) : null;
    if (pattern) break;
  }
  if (!given && !sources.length) return null;
  if (!given && (!pattern || box.width < 140 || isCutOut(pixelsOf(pattern, 160)))) {
    // Small drawings do not survive being blurred, so the oldest one of the row serves again.
    const size: [number, number] = [Math.round(width), Math.round(height)];
    return { url: sources[sources.length - 1], size, alt: '' };
  }
  context.fillStyle = look.accent;
  context.fillRect(0, 0, element.width, element.height);
  if (pattern) {
    context.save();
    context.translate(element.width / 2, element.height / 2);
    context.scale(-1, 1);
    context.rotate(Math.PI);
    context.filter = `blur(${Math.round(element.width / 26)}px) saturate(1.15)`;
    const scale =
      1.7 * Math.max(element.width / pattern.naturalWidth, element.height / pattern.naturalHeight);
    const [wide, high] = [pattern.naturalWidth * scale, pattern.naturalHeight * scale];
    context.drawImage(pattern, -wide / 2, -high / 2, wide, high);
    context.restore();
  }
  if (pixels && own) {
    const { data } = context.getImageData(0, 0, element.width, element.height);
    const behind = tone({ data, width: element.width, height: element.height })?.color ?? [0, 0, 0];
    const bright = (behind[0] * 299 + behind[1] * 587 + behind[2] * 114) / 1000 > 150;
    const mark = draw(inOneColour(pixels, bright ? [18, 18, 18] : [255, 255, 255]));
    const scale = Math.min((element.width * 0.42) / mark.width, (element.height * 0.36) / mark.height);
    context.drawImage(
      mark,
      (element.width - mark.width * scale) / 2,
      (element.height - mark.height * scale) / 2,
      mark.width * scale,
      mark.height * scale
    );
  }
  return {
    url: finish(element),
    size: [Math.round(width), Math.round(height)] as [number, number],
    alt: given?.alt ?? ''
  };
}

/** Makes every picture a plan still needs. */
export async function makePictures(
  jobs: PictureJob[],
  images: Map<string, SiteImage>,
  view: PageView,
  look: SiteLook
): Promise<void> {
  for (const job of jobs) {
    const given = job.image === null ? undefined : images.get(job.image);
    // The part of the page it goes on may be black while the page is white, or the other way round.
    const background = view.ground(job.target);
    const there = job.look ?? { ...look, background, text: inkOn(background, look.text) };
    const made = await (job.kind === 'cover' ? cover : logo)(job, given, view, there);
    if (made) job.put(made.url, made.size, made.alt);
  }
}
