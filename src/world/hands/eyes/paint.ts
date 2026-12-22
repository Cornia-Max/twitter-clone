import { mirror } from '@/mirror';
import { canvasOf, dataUrlOf, imageOf } from '@/world/pictures/files';
import type { Box, Copy } from './agent';

/* A copied page becomes a picture: everything it shows is put into one SVG, because a picture cannot load anything and a
   canvas that has touched a foreign file can no longer be read. */

/** How many pixels of the picture one pixel of the page gets, as on the screens people have. */
export const SHARP = 2;

const files = new Map<string, Promise<string | null>>();
const MOST_FILES = 120;

const readAs = (blob: Blob): Promise<string> =>
  new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(blob);
  });

/** Photographs are carried no larger than they are shown: phones run out of memory otherwise. */
async function smaller(dataUrl: string, width: number): Promise<string> {
  if (/^data:image\/svg/.test(dataUrl) || dataUrl.length < 60_000) return dataUrl;
  const image = await imageOf(dataUrl);
  const wanted = Math.ceil(width * SHARP);
  if (!wanted || image.naturalWidth <= wanted * 1.3) return dataUrl;
  const { canvas, context } = canvasOf(wanted, (image.naturalHeight * wanted) / image.naturalWidth);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.9);
}

async function fetched({ url, width, font }: Copy['files'][number]): Promise<string | null> {
  const key = `${url} ${font ? '' : Math.ceil(width / 100)}`;
  let file = files.get(key);
  if (!file) {
    file = (async () => {
      if (font || url.startsWith('blob:')) {
        const answer = await fetch(url, { credentials: 'omit' });
        if (!answer.ok) return null;
        const data = await readAs(await answer.blob());
        return font ? data : smaller(data, width);
      }
      // GitHub's own address for faces sends every reader on to this one, but tells only its own pages.
      const face = /^https:\/\/github\.com\/([\w-]+)\.png(\?.*)?$/.exec(url);
      const at = face ? `https://avatars.githubusercontent.com/${face[1]}${face[2] ?? ''}` : url;
      const data = at.startsWith('data:') ? at : await dataUrlOf(at);
      return data && smaller(data, width);
    })().catch(() => null);
    files.set(key, file);
    void file.then((data) => {
      if (!data) files.delete(key);
    });
    // An address of a blob: is only good as long as the page that made it.
    if (url.startsWith('blob:')) files.delete(key);
    if (files.size > MOST_FILES) files.delete(files.keys().next().value!);
  }
  return file;
}

const NOTHING = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;
const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(CONTROL, '');

/** A few sample points: enough to notice that something is still missing. */
const signature = (canvas: HTMLCanvasElement): string => {
  const { context } = canvasOf(48, 48);
  context.drawImage(canvas, 0, 0, 48, 48);
  return context.getImageData(0, 0, 48, 48).data.join();
};

const sheets = new Map<string, Promise<string>>();
/** Like the agent does with its own: one format of the typefaces that are used, and every address complete. */
async function sheetOf(url: string, { families, letters }: Copy): Promise<string> {
  let text = sheets.get(url);
  if (!text) {
    text = (async () => {
      const direct = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(
        () => null
      );
      if (direct?.ok) return direct.text();
      const answer = await mirror.raw(url);
      return answer?.status === 200 && !answer.encoding ? answer.body : '';
    })().catch(() => '');
    sheets.set(url, text);
    if (sheets.size > 40) sheets.delete(sheets.keys().next().value!);
  }
  const fonts: Promise<[string, string | null]>[] = [];
  const used = new Set(families);
  let css = (await text)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@(?:import|charset)[^;]*;/gi, '')
    .replace(/@font-face\s*\{([^}]*)\}/gi, (_, body: string) => {
      const family = /font-family\s*:\s*["']?([^;"']+)/i.exec(body)?.[1].trim().toLowerCase() ?? '';
      const range = /unicode-range\s*:\s*([^;]+)/i.exec(body)?.[1] ?? '';
      const urls = [...body.matchAll(/url\(\s*["']?([^)"']+)["']?\s*\)(\s*format\([^)]*\))?/gi)];
      const best = urls.find(([all]) => /woff2/i.test(all)) ?? urls[0];
      if (!best || !used.has(family) || !covers(range, letters)) return '';
      const address = best[1].startsWith('data:') ? best[1] : new URL(best[1], url).href;
      const mark = `eyes-font:${fonts.length};`;
      fonts.push(fetched({ url: address, width: 0, font: true }).then((data) => [mark, data]));
      return `@font-face{${body.replace(/src\s*:[\s\S]*?(?=;\s*[\w-]+\s*:|;?\s*$)/gi, '')};src:url("${mark}")}`;
    });
  // Backgrounds of foreign sheets are left out: which of them are used cannot be told.
  css = css.replace(/url\(\s*["']?(?!data:|eyes-font|#)[^)]*\)/gi, 'none');
  for (const [mark, data] of await Promise.all(fonts)) css = css.replace(mark, data ?? 'data:,');
  return css;
}

export function covers(range: string, letters: string): boolean {
  const spans = [...range.matchAll(/U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/gi)].map(([, from, to]) => [
    parseInt(from.replace(/\?/g, '0'), 16),
    parseInt(to ?? from.replace(/\?/g, 'f'), 16)
  ]);
  if (!spans.length) return true;
  return [...letters].some((letter) => {
    const code = letter.codePointAt(0)!;
    return code > 32 && spans.some(([from, to]) => code >= from && code <= to);
  });
}

/** `frames`: what its sandboxed frames show, painted already, in the order of the page. */
export async function paint(
  copy: Copy,
  { crop, scale = SHARP, frames = [] }: { crop?: Box; scale?: number; frames?: (string | null)[] } = {}
): Promise<HTMLCanvasElement> {
  const { width, height, background } = copy;
  const ready = await Promise.all(copy.files.map(fetched));
  const filled = (text: string): string =>
    text.replace(/eyes:(\d+)/g, (_, n: string) => ready[Number(n)] ?? NOTHING);
  const html = filled(copy.html)
    .replace(CONTROL, '')
    .replace(/<img[^>]*?data-eyes-frame="(\d+)"[^>]*>/g, (tag, n: string) =>
      frames[Number(n)] ? tag.replace(NOTHING, frames[Number(n)]!) : tag
    );
  const foreign = await Promise.all(copy.sheets.map((url) => sheetOf(url, copy)));
  const css = filled(copy.css).replace(
    /\/\*eyes-sheet:(\d+)\*\//g,
    (_, n: string) => foreign[Number(n)] ?? ''
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" id="eyes" width="${width}" height="${height}"><style>${xml(css)}</style><foreignObject x="0" y="0" width="${width}" height="${height}">${html}</foreignObject></svg>`;
  // As a blob: address the canvas could not be read afterwards.
  const image = await imageOf(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const part = crop ? within(crop, width, height) : { x: 0, y: 0, width, height };
  const { canvas, context } = canvasOf(part.width * scale, part.height * scale);
  let before = '';
  // Safari shows the picture before the typefaces and photographs in it are ready.
  for (let i = 0; i < 6; i++) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, -part.x * scale, -part.y * scale, width * scale, height * scale);
    const now = signature(canvas);
    if (now === before) break;
    before = now;
    await new Promise((done) => setTimeout(done, 40));
  }
  return canvas;
}

function within(box: Box, width: number, height: number): Box {
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.ceil(box.width + box.x - x))),
    height: Math.max(1, Math.min(height - y, Math.ceil(box.height + box.y - y)))
  };
}

const MOST_BYTES = 950_000;
/** The file somebody sends: sharp letters first, and only as heavy as a screenshot is. */
export async function fileOf(canvas: HTMLCanvasElement): Promise<{ bytes: Uint8Array; mime: string }> {
  const as = (mime: string, quality?: number): Promise<Blob | null> =>
    new Promise((done) => canvas.toBlob(done, mime, quality));
  const png = await as('image/png');
  if (png && png.size <= MOST_BYTES)
    return { bytes: new Uint8Array(await png.arrayBuffer()), mime: 'image/png' };
  // Browsers that cannot write WebP answer with a PNG.
  for (const mime of ['image/webp', 'image/jpeg'])
    for (const quality of [0.92, 0.82, 0.7]) {
      const blob = await as(mime, quality);
      if (blob?.type === mime && blob.size <= MOST_BYTES)
        return { bytes: new Uint8Array(await blob.arrayBuffer()), mime };
    }
  const last = (await as('image/jpeg', 0.6)) ?? png;
  if (!last) throw new Error('This browser could not write the picture.');
  return { bytes: new Uint8Array(await last.arrayBuffer()), mime: last.type };
}
