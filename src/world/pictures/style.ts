import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { orgOf } from '@/world/orgs';
import { canvasOf, load } from './files';
import { paletteOf } from './colour';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { MirrorXPost } from '@/contracts/mirror';
import type { Tone } from './colour';
import type { Loaded } from './files';

export interface Example {
  picture: Loaded;
  tones: Tone[];
}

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

/** Pictures real accounts made, by handle. When X does not answer, their design team still has a face. */
const houses = createSlice('houses', () => ({ byHandle: {} as Record<string, { urls: string[]; at: Ms }> }), {
  compact: (s) => ({
    byHandle: Object.fromEntries(
      Object.entries(s.byHandle)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 80)
    )
  })
});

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

/**
 * Up to four pictures the account really made, newest first; of invented ones, what was drawn for them before. What
 * public figures post are mostly photos of people, which are nothing to learn a style from.
 */
export async function examplesOf(actor: Actor | undefined): Promise<Example[]> {
  if (!actor) return [];
  let urls: string[] = [];
  const handle = actor.handles.x;
  if (!actor.real) urls = (works.get().byActor[actor.id] ?? []).map(({ url }) => url);
  else if (handle && actor.kind !== 'public_figure') {
    const [profile, media] = await Promise.all([
      mirror.xProfile(handle),
      mirror.xPosts(handle, { kind: 'media' })
    ]);
    const homes = [orgOf(actor)?.domain ?? '', hostOf(actor.website), hostOf(profile?.website)];
    const own = [...media.posts, ...(profile?.latest ?? []), ...(profile?.highlights ?? [])]
      .filter((post) => isOwnWork(post, handle, homes))
      .map((post) => post.media[0]);
    // The first frame of a film is mostly its title card. Pictures say more about the look, so they go first.
    urls = [
      ...own.filter(({ kind }) => kind === 'image').map(({ url }) => url),
      ...own.flatMap(({ kind, posterUrl }) => (kind !== 'image' && posterUrl ? [posterUrl] : []))
    ];
    const key = handle.toLowerCase();
    const known = houses.get().byHandle[key]?.urls ?? [];
    if (urls.length < 2) urls = [...urls, ...known];
    else
      houses.set((s) => {
        s.byHandle[key] = { urls: [...new Set(urls)].slice(0, 6), at: clock.now() };
      });
  }
  const loaded = await Promise.all(
    [...new Set(urls)].slice(0, 6).map((url) => load({ kind: 'image', url }, 768))
  );
  return (
    loaded
      .flatMap((picture) => (picture ? [{ picture, tones: tonesOf(picture) }] : []))
      // A film that opens on an empty page teaches nothing.
      .filter(({ tones }) => !tones.length || tones[0].share < 0.96)
      .slice(0, 4)
  );
}

export const describeTones = (tones: Tone[]): string =>
  tones.map(({ colour, share }) => `${colour} ${share < 0.01 ? '<1' : Math.round(share * 100)} %`).join(', ');
