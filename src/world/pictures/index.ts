import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { mimeOf } from '@/ui/mime';
import { cleanSvg } from '@/ui/safe-svg';
import type { Lane, Sight } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { MediaItem, Ms } from '@/contracts/common';

/* Claude's eyes and hands. `look` tells everybody what a picture shows, so that they react to what is really in it.
   `draw` makes new pictures: in the look of what an account really posts, or out of another picture. */

type Visible = Pick<MediaItem, 'kind' | 'url' | 'posterUrl' | 'alt'>;

interface Loaded {
  sight: Omit<Sight, 'label'>;
  dataUrl: string;
  width: number;
  height: number;
}

/** Longest side Claude gets to see. More costs more and shows it nothing new. */
const SIDE = 1024;

async function bytesOf(url: string): Promise<Blob | null> {
  const file = parseVfsUrl(url);
  if (file)
    return new Blob([(await vfs.read(file.volume, file.path)) as Uint8Array<ArrayBuffer>], {
      type: mimeOf(file.path)
    });
  try {
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (response.ok) return await response.blob();
  } catch {
    // The host does not let pages of other sites read its pictures: our own server asks instead.
  }
  if (!url.startsWith('https:')) return null;
  const answer = await mirror.raw(url, { base64: true });
  if (!answer || answer.status !== 200 || answer.truncated || !/^image\//.test(answer.contentType))
    return null;
  const binary = Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0));
  return new Blob([binary], { type: answer.contentType });
}

/** Draws any picture the browser can show onto a canvas no larger than `side`. */
async function rasterize(source: Blob, side: number): Promise<Loaded | null> {
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [w, h] = [image.naturalWidth || side, image.naturalHeight || side];
    const scale = Math.min(1, side / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/webp', 0.86);
    const [, mediaType, data] = /^data:(image\/(?:webp|png|jpeg));base64,(.+)$/.exec(dataUrl) ?? [];
    return data
      ? {
          sight: { mediaType: mediaType as Sight['mediaType'], data },
          dataUrl,
          width: canvas.width,
          height: canvas.height
        }
      : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Null when it cannot be shown: gone, blocked, or a video without a still. */
async function load(item: Visible, side = SIDE): Promise<Loaded | null> {
  const url =
    item.kind === 'video' || item.kind === 'audio' || item.kind === 'file' ? item.posterUrl : item.url;
  if (!url) return null;
  try {
    const source = await bytesOf(url);
    return source && (await rasterize(source, side));
  } catch {
    return null;
  }
}

/* ---------------------------------------------------- looking ---------------------------------------------------- */

const KEEP = 300;
const sights = createSlice('sights', () => ({ byUrl: {} as Record<string, { text: string; at: Ms }> }));
/** Pictures in data: URLs are long; their fingerprint is enough. */
const keyOf = ({ url, posterUrl }: Visible): string => {
  const address = posterUrl ?? url;
  return address.length > 300 ? `${address.length}:${hash(address)}` : address;
};

const LOOK_SYSTEM = `You look at pictures for the people of this world who saw them. Describe each one so that somebody who only has your words can react to it as if they had seen it.
One to three plain sentences: what kind of picture it is (photo, screenshot, chart, meme, logo, drawing), what it shows, short readable text word for word, the numbers that matter, and anything striking, funny, wrong or embarrassing in it. No praise and no guesses about intent.
Never say or guess who a real person in a photo is; describe them the way a stranger would.`;

/** Looks at up to four pictures nobody has looked at yet. Afterwards `shown()` knows what is in them. */
export async function look(items: Visible[], lane: Lane = 'react'): Promise<void> {
  const fresh = items.filter((item) => !sights.get().byUrl[keyOf(item)]).slice(0, 4);
  if (!fresh.length || !brainAvailable(lane)) return;
  const loaded = await Promise.all(fresh.map((item) => load(item)));
  const seen = fresh.flatMap((item, i) => (loaded[i] ? [{ item, picture: loaded[i] }] : []));
  if (!seen.length) return;
  try {
    const { pictures } = await brain.json({
      task: 'world.look',
      lane,
      system: LOOK_SYSTEM,
      pictures: seen.map(({ picture }, i) => ({ label: `Picture ${i + 1}`, ...picture.sight })),
      prompt: `Describe ${seen.length === 1 ? 'the picture' : `each of the ${seen.length} pictures, in order`}.`,
      schema: z.object({ pictures: z.array(z.string()).describe(`exactly ${seen.length}, in order`) }),
      maxTokens: 2000
    });
    sights.set((s) => {
      seen.forEach(({ item }, i) => {
        const text = pictures[i]?.trim();
        if (text) s.byUrl[keyOf(item)] = { text: text.slice(0, 700), at: clock.now() };
      });
      const old = Object.entries(s.byUrl).sort(([, a], [, b]) => b.at - a.at);
      for (const [key] of old.slice(KEEP)) delete s.byUrl[key];
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

/** What a picture shows, for a prompt: what Claude saw in it, else its alt text, else nothing. */
export const shown = (item: Visible): string | undefined =>
  sights.get().byUrl[keyOf(item)]?.text ?? item.alt?.trim() ?? undefined;

/* ---------------------------------------------------- drawing ---------------------------------------------------- */

export interface DrawRequest {
  /** What it is for and what has to be in it, with every fact and number that may appear. */
  brief: string;
  /** Whose picture it is. A real account draws in the look of the pictures it really posts. */
  by?: Actor;
  /** Pictures to work with: an original to copy and change, a logo, a screenshot, something to write on. */
  from?: { item: Visible; what: string }[];
  width?: number;
  height?: number;
  /** For the usage meter. */
  task?: string;
  lane?: Lane;
  signal?: AbortSignal;
}

const DRAW_SYSTEM = `You make the pictures that people and organisations of this world post, print, send and put on their sites. You draw each one by hand as a single self-contained SVG, and it has to pass for the work of the person or design team it comes from.
THE IDEA FIRST: one picture says one thing. Decide what, then composition, palette (exact hex values), sizes. An ordinary person's meme, screenshot or sketch looks like one: crooked, plain, quickly made. A company's announcement looks expensive: few elements, much space, exact alignment.
EXAMPLES of the account's own pictures may be given. Match them so closely that yours could stand between them: ground, palette, kind of drawing, line weight, texture, margins, size and place of type and logo. Never repeat one of them, and take over nothing that belongs to their old topics.
MATERIAL is given as ref:1, ref:2 and so on. Place it with <image href="ref:1" x="" y="" width="" height="" preserveAspectRatio="xMidYMid slice"/>, crop it with a clipPath, put things over or under it, or redraw it as shapes when something inside it has to change. When asked to copy a picture and change or add something, everything else stays as it is.
TYPE: generic families only (sans-serif, serif, monospace). A line of n characters at size s is about 0.55 x n x s wide, bold more: check that every line fits and break it with tspan where it does not. Nothing overlaps by accident and nothing leaves the picture. Text says only what the brief gives, or what such a picture always carries.
NUMBERS: only those of the brief, drawn to scale and labelled. Without numbers there is no chart.
PEOPLE: never draw, redraw or change a real person. A given picture that shows one may only be placed as it is, with nothing added that changes what they seem to do, wear, hold or say. If the task cannot be done otherwise, answer with the single word NO.
MEANS: shapes, paths, gradients, patterns, masks, clip paths, and filters no heavier than blur, shadow and fine grain. No scripts, no foreignObject, no external files. Under 12,000 characters.
The first child of the <svg> is <title>: one plain sentence saying what the picture shows.
Answer with the SVG and nothing else.`;

const REVIEW = `This is your picture as others see it. Look at it as a strict art director: text that is cut off, overlaps or is too small, things that collide, empty or broken areas, wrong proportions, a look that does not match the examples, anything the brief asked for that is missing. If something is wrong, answer with the complete corrected SVG. If nothing is, answer OK.`;

/** Finds the drawing in an answer, puts the material in and makes sure that a browser can show it. */
export function finishSvg(
  answer: string,
  material: string[],
  size: { width: number; height: number }
): { svg: string; title: string } | null {
  const placed = answer.replace(/(["'])ref:(\d+)\1/g, (_, quote: string, n: string) => {
    const url = material[Number(n) - 1];
    return url ? `${quote}${url}${quote}` : `${quote}#none${quote}`;
  });
  const svg = cleanSvg(placed);
  if (!svg) return null;
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (
    root.localName !== 'svg' ||
    !root.querySelector('path,rect,circle,ellipse,polygon,polyline,line,text,image')
  )
    return null;
  const title = root.querySelector('title')?.textContent?.trim().slice(0, 300) ?? '';
  if (!/viewBox=/.test(answer)) root.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
  root.setAttribute('width', String(size.width));
  root.setAttribute('height', String(size.height));
  return { svg: new XMLSerializer().serializeToString(root), title };
}

/**
 * Up to three pictures an organisation really posted, newest first. Link previews count: the same team makes them. What
 * public figures post are mostly photos of people, which are nothing to learn a style from.
 */
async function examplesOf(actor: Actor | undefined): Promise<Loaded[]> {
  const handle = actor?.real && actor.kind !== 'public_figure' ? actor.handles.x : undefined;
  if (!handle) return [];
  const profile = await mirror.xProfile(handle);
  const urls = [...(profile?.latest ?? []), ...(profile?.highlights ?? [])]
    .filter((post) => !post.repostOf && post.handle.toLowerCase() === handle.toLowerCase())
    .flatMap((post) => post.media.filter(({ kind }) => kind === 'image').slice(0, 1))
    .map(({ url }) => url);
  const loaded = await Promise.all(
    [...new Set(urls)].slice(0, 3).map((url) => load({ kind: 'image', url }, 768))
  );
  return loaded.filter((picture): picture is Loaded => !!picture);
}

/**
 * A new picture, or null when Claude is not available or will not draw this. Looks at its own work once and corrects it.
 * The result is a file on the disk 'pictures'; show it with `<Media>`.
 */
export async function draw(request: DrawRequest): Promise<MediaItem | null> {
  const {
    brief,
    by,
    from = [],
    width = 1200,
    height = 675,
    task = 'world.draw',
    lane = 'react',
    signal
  } = request;
  if (!brainAvailable(lane)) return null;
  const [examples, loaded] = await Promise.all([
    examplesOf(by),
    Promise.all(from.map(({ item }) => load(item)))
  ]);
  const material = from.flatMap(({ what }, i) => (loaded[i] ? [{ what, picture: loaded[i] }] : []));
  // Without the original there is nothing to copy from, and guessing it would be a fake.
  if (from.length && !material.length) return null;

  const prompt = `<artist>${by ? `${by.name}${by.real ? ' (real identity, simulated)' : ''}, ${by.kind.replace('_', ' ')}${by.voice ? `; tone: ${by.voice}` : ''}` : 'whoever would make this'}</artist>
<format>viewBox="0 0 ${width} ${height}"</format>
${material.length ? `<material>\n${material.map(({ what, picture }, i) => `ref:${i + 1} (${picture.width}x${picture.height}): ${what}`).join('\n')}\n</material>\n` : ''}<brief>
${brief}
</brief>`;
  const pictures: Sight[] = [
    ...examples.map(({ sight }, i) => ({ label: `Example ${i + 1}, posted by this account`, ...sight })),
    ...material.map(({ picture }, i) => ({ label: `ref:${i + 1}`, ...picture.sight }))
  ];
  const call = { task, lane, system: DRAW_SYSTEM, maxTokens: 9000, signal } as const;
  const files = material.map(({ picture }) => picture.dataUrl);
  try {
    const first = await brain.text({ ...call, pictures, prompt });
    let done = finishSvg(first, files, { width, height });
    if (!done) return null;
    const seen = await rasterize(new Blob([done.svg], { type: 'image/svg+xml' }), SIDE).catch(() => null);
    const second = await brain
      .text({
        ...call,
        history: [
          { role: 'user', content: prompt },
          { role: 'assistant', content: first }
        ],
        pictures: seen ? [...pictures, { label: 'Your picture', ...seen.sight }] : pictures,
        prompt: seen
          ? REVIEW
          : 'A browser cannot show this SVG: it is not well-formed. Answer with the complete corrected SVG.'
      })
      .catch((error: unknown) => {
        if (seen && error instanceof BrainError) return 'OK';
        throw error;
      });
    const better = finishSvg(second, files, { width, height });
    if (better) done = better;
    else if (!seen) return null;

    const path = `/${clock.date().toISOString().slice(0, 7)}/${newId('pic')}.svg`;
    await vfs.write('pictures', path, done.svg);
    return {
      id: path.slice(9, -4),
      kind: 'svg',
      url: vfsUrl('pictures', path),
      width,
      height,
      alt: done.title || brief.slice(0, 200),
      provenance: by?.real ? 'simulated' : 'fictional'
    };
  } catch (error) {
    if (error instanceof BrainError) return null;
    throw error;
  }
}
