import { z } from 'zod';
import { brainAvailable } from '@/brain';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { draw, look, shown } from '@/world/pictures';
import { accountById, actorOfAccount } from './accounts';
import { patchPost, storedPost } from './posts';
import type { Lane } from '@/brain';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.art': { postId: Id; brief: string };
  }
}

/* Pictures on X: what everybody sees in the ones that are there, and the ones people make themselves. */

/** Before anybody reacts to posts, Claude looks at what is on them. `postLine` then says it. */
export const seePictures = (posts: (StoredPost | undefined)[], lane?: Lane): Promise<void> =>
  look(
    posts.flatMap((post) => post?.media ?? []).filter(({ kind }) => kind !== 'audio' && kind !== 'file'),
    lane
  );

/** What somebody said, with what is on their pictures: `[image: …]`. */
export const withPictures = ({ text, media }: Pick<StoredPost, 'text' | 'media'>): string =>
  [
    text,
    ...media.map((item) => {
      const what = shown(item);
      return `[${item.kind}${what ? `: ${what}` : ''}]`;
    })
  ]
    .filter(Boolean)
    .join(' ');

/** Two more things somebody can put into a post. */
export const Attached = {
  gif: z.string().describe('"" almost always; else two or three words to find a reaction GIF by'),
  picture: z.string().describe('"" almost always; else what the picture they made shows')
};
export interface Attaching {
  gif?: string;
  picture?: string;
}
export const ATTACHING = `gif and picture are "" for most. Now and then somebody answers with a reaction GIF, with a word or no text at all: give the search words they would type. Rarely somebody attaches a picture they made on a screen: a meme, a chart, a sketch, a screenshot of their own work. Say what kind it is, exactly what is on it and every word in it. Never a photo, never a real person.`;

const GIF_TIME = 2500;

/** GIFs are real ones from the same search the player has. Without an answer in time there is none. */
export async function findGif(words: string | undefined): Promise<MediaItem | undefined> {
  const wanted = words?.trim().replace(/^["“”]+|["“”]+$/g, '');
  if (!wanted) return undefined;
  const found = await Promise.race([
    mirror.gifs(wanted.slice(0, 60)),
    new Promise<null>((resolve) => setTimeout(resolve, GIF_TIME, null))
  ]);
  // People do not always take the first one.
  const gif = found?.gifs[Math.floor(chaos.next() ** 2 * Math.min(6, found.gifs.length))];
  return (
    gif && {
      id: `gif_${gif.id}`,
      kind: 'gif',
      url: gif.url,
      width: gif.width,
      height: gif.height,
      alt: gif.title,
      provenance: 'mirrored'
    }
  );
}

/** The one of them who made a picture. Drawing costs more than writing, so there is never more than one. */
export const sketcherOf = <T extends Attaching>(entries: T[]): T | undefined =>
  entries.find(({ picture, gif }) => picture?.trim() && !gif?.trim());

/** At most this many GIFs in one bunch of posts, or the timeline becomes a fairground. */
const GIFS = 3;
export async function findGifs(entries: Attaching[]): Promise<(MediaItem | undefined)[]> {
  let left = GIFS;
  return Promise.all(entries.map(({ gif }) => (gif?.trim() && left-- > 0 ? findGif(gif) : undefined)));
}

/** Nobody waits longer for a picture before posting. */
const PATIENCE = 4 * MINUTE;
/** More than this at once would eat the day's budget. */
const EASELS = 3;
const drawing = new Set<Id>();
const move = (post: StoredPost, by: Ms): void => {
  post.createdAt += by;
  for (const wave of post.waves ?? []) wave.at += by;
};

/**
 * The post goes out together with its picture, as soon as that is ready, or without one when it takes too long.
 * Accounts that exist draw in the look of their own real pictures (`src/world/pictures`).
 */
export function illustrate(postId: Id, brief: string | undefined): void {
  const post = storedPost(postId);
  if (!brief?.trim() || !post || post.media.length || !brainAvailable('ambient')) return;
  if (pendingTasks('x.art').length + drawing.size >= EASELS) return;
  if (post.createdAt < clock.now() + PATIENCE)
    patchPost(postId, (draft) => move(draft, clock.now() + PATIENCE - draft.createdAt));
  schedule('x.art', { postId, brief: brief.slice(0, 900) }, { in: SECOND, key: `x.art:${postId}` });
}

/** "picture: …" at the end of what somebody writes is what they want to show with it. */
export function splitPicture(text: string): { text: string; picture?: string } {
  const at = /(?:^|\n|\s)\[?picture:\s*/i.exec(text);
  if (!at) return { text };
  return {
    text: text.slice(0, at.index).trim(),
    picture:
      text
        .slice(at.index + at[0].length)
        .replace(/\]\s*$/, '')
        .trim() || undefined
  };
}

async function make(postId: Id, brief: string): Promise<void> {
  const post = storedPost(postId);
  // Whoever has read it without a picture would wonder.
  if (!post || post.media.length || clock.now() - post.createdAt > 5 * MINUTE) return;
  drawing.add(postId);
  const art = await draw({
    brief: post.text ? `${brief}\nThe picture goes with this post on X: "${post.text.slice(0, 400)}"` : brief,
    by: actorOfAccount(accountById(post.authorId)),
    task: 'x.art',
    lane: 'ambient'
  }).finally(() => drawing.delete(postId));
  patchPost(postId, (draft) => {
    const out = clock.now() - draft.createdAt;
    if (art && out < 2 * MINUTE) draft.media = [art];
    if (out < 0) move(draft, out);
  });
}

export const startPictures = (): Unsubscribe[] => [
  onTask('x.art', ({ postId, brief }) => make(postId, brief))
];
