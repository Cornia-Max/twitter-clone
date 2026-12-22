import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { orgOf } from '@/world/orgs';
import { canvasOf, load, sightOf } from './files';
import { paletteOf } from './colour';
import { CHOOSE_SYSTEM } from './prompts';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { MirrorXPost } from '@/contracts/mirror';
import type { Tone } from './colour';
import type { Loaded } from './files';

export interface Example {
  picture: Loaded;
  tones: Tone[];
  /** What was said with it. */
  post: string;
}

const CHOICE = z.object({
  same: z.array(z.number().int()).describe('numbers from the sheet, closest first')
});

/** What invented people and companies have had drawn: their next picture shall look like the last ones. */
const works = createSlice('works', () => ({ byActor: {} as Record<Id, { url: string; at: Ms }[]> }), {
  compact: (s) => ({
    byActor: Object.fromEntries(
      Object.entries(s.byActor)
        .sort(([, a], [, b]) => (b[0]?.at ?? 0) - (a[0]?.at ?? 0))
        .slice(0, 120)
    )
  })
});

export function rememberWork(actor: Actor | undefined, url: string): void {
  if (!actor || actor.real) return;
  works.set((s) => {
    s.byActor[actor.id] = [{ url, at: clock.now() }, ...(s.byActor[actor.id] ?? [])].slice(0, 3);
  });
}

/** A picture an account posted, and what it said with it. */
interface Work {
  url: string;
  post: string;
  at: Ms;
  /** The first frame of a film: a title card at best. */
  film?: boolean;
}

/** What real accounts posted, by handle. When X does not answer, their design team still has a face. */
const houses = createSlice('houses', () => ({ byHandle: {} as Record<string, { works: Work[]; at: Ms }> }), {
  compact: (s) => ({
    byHandle: Object.fromEntries(
      Object.entries(s.byHandle)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 50)
    )
  })
});
/** As many as fit on one sheet and can still be told apart. */
const MOST = 20;

const hostOf = (address: string | undefined): string => {
  try {
    return address
      ? new URL(/^https?:/.test(address) ? address : `https://${address}`).hostname.replace(/^www\./, '')
      : '';
  } catch {
    return '';
  }
};

/** Pages there are designed by the platform, whoever they belong to. */
const SHARED =
  /(^|\.)(github\.com|github\.io|huggingface\.co|modelscope\.cn|youtube\.com|x\.com|twitter\.com|linktr\.ee|medium\.com|substack\.com|notion\.site|discord\.gg|apple\.com|play\.google\.com)$/;

/**
 * Does the account's own team stand behind the picture of this post? A link preview is designed by the site it leads
 * to, so it only counts when that is their own.
 */
export function isOwnWork(post: MirrorXPost, handle: string, homes: string[]): boolean {
  if (post.repostOf || post.handle.toLowerCase() !== handle.toLowerCase()) return false;
  if (!post.media[0] || !/^(image|video|gif)$/.test(post.media[0].kind)) return false;
  const to = post.card && hostOf(post.card.domain || post.card.url);
  return (
    !to ||
    homes.some(
      (home) =>
        home && !SHARED.test(home) && (to === home || to.endsWith(`.${home}`) || home.endsWith(`.${to}`))
    )
  );
}

/** Tones of a picture, read from its pixels. */
export function tonesOf({ canvas }: Loaded): Tone[] {
  const { canvas: small, context } = canvasOf(160, Math.max(1, (160 * canvas.height) / canvas.width));
  context.imageSmoothingEnabled = false;
  context.drawImage(canvas, 0, 0, small.width, small.height);
  return paletteOf(context.getImageData(0, 0, small.width, small.height).data);
}

const oneLine = (text: string, most: number): string =>
  text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, most);

/** X serves every picture in several sizes. The original can have ten megabytes. */
const sized = (url: string, size: 'small' | 'medium'): string =>
  url.replace(/^(https:\/\/pbs\.twimg\.com\/media\/.*[?&]name=)\w+/, `$1${size}`);

/** The pictures a real organisation posted lately, newest first. */
async function worksOf(actor: Actor, handle: string, patient = true): Promise<Work[]> {
  const key = handle.toLowerCase();
  const known = houses.get().byHandle[key];
  if (known && known.works.length > 5 && clock.now() - known.at < 8 * HOUR) return known.works;
  const older = mirror
    .xPosts(handle)
    .then(({ cursor }) => (cursor ? mirror.xPosts(handle, { cursor }) : null));
  const [profile, media, before] = await Promise.all([
    mirror.xProfile(handle),
    mirror.xPosts(handle, { kind: 'media' }),
    older
  ]);
  const homes = [orgOf(actor)?.domain ?? '', hostOf(actor.website), hostOf(profile?.website)];
  const found = [
    ...(profile?.latest ?? []),
    ...media.posts,
    ...(before?.posts ?? []),
    ...(profile?.highlights ?? [])
  ].flatMap((post): Work[] => {
    if (!isOwnWork(post, handle, homes)) return [];
    const [{ kind, url, posterUrl }] = post.media;
    // The first frame of a film is mostly its title card.
    const still = kind === 'image' ? url : posterUrl;
    return still
      ? [
          {
            url: still,
            post: oneLine(post.text || post.card?.title || '', 140),
            at: post.createdAt,
            ...(kind !== 'image' && { film: true })
          }
        ]
      : [];
  });
  const all = [...new Map([...(known?.works ?? []), ...found].map((work) => [work.url, work])).values()].sort(
    (a, b) => b.at - a.at
  );
  // Films are cut from other material than pictures are made of. They only count where there is little else.
  const pictures = all.filter(({ film }) => !film);
  const works = (pictures.length > 5 ? pictures : all).slice(0, MOST);
  if (found.length) houses.set((s) => void (s.byHandle[key] = { works, at: clock.now() }));
  // The sources have a busy moment now and then, and without their pictures nobody can draw like them.
  if (!works.length && !profile && patient) {
    await new Promise((done) => setTimeout(done, 8000));
    return worksOf(actor, handle, false);
  }
  return works;
}

const [CELL, HEAD, COLUMNS] = [{ width: 296, height: 186 }, 24, 5];

/** All of them on one page with their numbers. */
export function sheetOf(pictures: Loaded[]): Loaded['sight'] | null {
  const rows = Math.ceil(pictures.length / COLUMNS);
  const [wide, high] = [CELL.width + 8, CELL.height + HEAD + 8];
  const { canvas, context } = canvasOf(COLUMNS * wide, rows * high);
  context.fillStyle = '#777';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = '700 20px Arial, sans-serif';
  context.textBaseline = 'middle';
  pictures.forEach(({ canvas: picture }, i) => {
    const [x, y] = [(i % COLUMNS) * wide + 4, Math.floor(i / COLUMNS) * high + 4];
    context.fillStyle = '#000';
    context.fillRect(x, y, CELL.width, HEAD);
    context.fillStyle = '#fff';
    context.fillText(String(i + 1), x + 8, y + HEAD / 2 + 1);
    const scale = Math.min(CELL.width / picture.width, CELL.height / picture.height);
    const [w, h] = [picture.width * scale, picture.height * scale];
    context.drawImage(picture, x + (CELL.width - w) / 2, y + HEAD + (CELL.height - h) / 2, w, h);
  });
  return sightOf(canvas)?.sight ?? null;
}

export interface Purpose {
  brief: string;
  task: string;
  lane: Lane;
  signal?: AbortSignal;
}

/** Teams make charts, launch pictures and event posters in different ways: which ones are models for this brief? */
async function choose(works: Work[], { brief, task, lane, signal }: Purpose): Promise<Work[]> {
  if (!works.length) return works;
  const small = await Promise.all(
    works.map(async (work) => ({
      work,
      picture: await load({ kind: 'image', url: sized(work.url, 'small') }, 420)
    }))
  );
  // A film that opens on an empty page teaches nothing.
  const seen = small.flatMap(({ work, picture }) =>
    picture && (tonesOf(picture)[0]?.share ?? 0) < 0.96 ? [{ work, picture }] : []
  );
  const sheet = seen.length > 0 && sheetOf(seen.map(({ picture }) => picture));
  if (!sheet) return seen.length ? seen.map(({ work }) => work) : works;
  try {
    const { same } = await brain.json({
      task,
      lane,
      system: CHOOSE_SYSTEM,
      prompt: `<posts>\n${seen.map(({ work }, i) => `${i + 1}: ${work.post || '(no text)'}`).join('\n')}\n</posts>\n<brief>\n${brief}\n</brief>`,
      pictures: [{ label: 'Their recent pictures', ...sheet }],
      schema: CHOICE,
      effort: 'low',
      maxTokens: 1500,
      signal
    });
    const chosen = [...new Set(same)].flatMap((n) => seen[n - 1]?.work ?? []);
    // None is an answer as well: whoever only posts snapshots has shown no design to follow.
    if (chosen.length || !same.length) return chosen;
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'aborted') throw error;
  }
  return seen.map(({ work }) => work);
}

/**
 * Up to four pictures the account really made for occasions like this one; of invented accounts, what was drawn for
 * them before. What public figures post are mostly photos of people, which are nothing to learn a style from.
 */
export async function examplesOf(actor: Actor | undefined, purpose?: Purpose): Promise<Example[]> {
  if (!actor) return [];
  const handle = actor.handles.x;
  let own: Work[] = [];
  if (!actor.real) own = (works.get().byActor[actor.id] ?? []).map((work) => ({ ...work, post: '' }));
  else if (handle && actor.kind !== 'public_figure') {
    own = await worksOf(actor, handle);
    if (purpose) own = await choose(own, purpose);
  }
  const loaded = await Promise.all(
    own.slice(0, 5).map(async ({ url, post }) => ({
      post,
      picture: await load({ kind: 'image', url: sized(url, 'medium') }, 768)
    }))
  );
  return loaded
    .flatMap(({ picture, post }) => (picture ? [{ picture, post, tones: tonesOf(picture) }] : []))
    .filter(({ tones }) => !tones.length || tones[0].share < 0.96)
    .slice(0, 4);
}

export const describeTones = (tones: Tone[]): string =>
  tones.map(({ colour, share }) => `${colour} ${share < 0.01 ? '<1' : Math.round(share * 100)} %`).join(', ');
