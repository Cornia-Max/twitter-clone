import { z } from 'zod';
import { brainAvailable, BrainError } from '@/brain';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { vfs } from '@/kernel/vfs';
import { vfsUrl } from '@/ui/media-url';
import { chooseGif, draw, look, shown } from '@/world/pictures';
import { accountById, actorOfAccount } from './accounts';
import { ancestorsOf, patchPost, repliesTo, storedPost } from './posts';
import { isMine, posts } from './state';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Task } from '@/kernel/scheduler';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.art': { postId: Id; brief: string };
    /** What somebody attaches to a comment: a picture they make, a screenshot of a page, or a GIF they look for. */
    'x.piece': { postId: Id } & Piece;
  }
}

/** One of them. */
interface Piece {
  picture?: string;
  shot?: string;
  gif?: Wanted;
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
  gif: z
    .string()
    .describe(
      '"" almost always; else what they say with a GIF, a colon, and two or three words to find it by'
    ),
  picture: z.string().describe('"" almost always; else what the picture they made shows')
};
export interface Attaching {
  gif?: string;
  picture?: string;
}
export const ATTACHING = `gif and picture are "" for most. Now and then somebody answers with a reaction GIF, with a word or no text at all. They know first what they want to say: give that, a colon, and the search words they would type ("I do not believe a word: side eye"). Rarely somebody attaches a picture they made on a screen: a meme, a chart, a sketch, a screenshot of their own work. Say what kind it is, exactly what is on it and every word in it. Never a photo, never a real person.`;

/** The one of them who made a picture. Drawing costs more than writing, so there is never more than one. */
export const sketcherOf = <T extends Attaching>(entries: T[]): T | undefined =>
  entries.find(({ picture, gif }) => picture?.trim() && !gif?.trim());

/** What somebody wants to say with a GIF, and the words they look for it with. */
export interface Wanted {
  words: string;
  means: string;
}
/** At most this many GIFs in one bunch of posts, or the timeline becomes a fairground. */
const GIFS = 3;
export function wantedGifs(entries: (Partial<Wanted> | undefined)[]): (Wanted | undefined)[] {
  let left = GIFS;
  return entries.map((entry) => {
    const words = entry?.words?.trim();
    return words && left-- > 0 ? { words, means: entry?.means?.trim() || words } : undefined;
  });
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

/* ------------------------------------------------ what hangs on a comment ------------------------------------------ */

/** The comment appears together with what it shows: until then nobody sees it (`making`). */
export const makePiece = (postId: Id, piece: Piece): void =>
  void schedule('x.piece', { postId, ...piece }, { in: SECOND, key: `x.piece:${postId}` });

/** After this nobody still sends it. */
const PIECE_TIME = 20 * MINUTE;

/** What of the player this answers: no piece of it goes into a search. */
const playersWords = (post: StoredPost): string =>
  [post, ...ancestorsOf(post), storedPost(post.quoteId)]
    .flatMap((one) => (one && isMine(one.authorId) ? one.text : []))
    .join('\n');

async function attach(
  { postId, picture, shot, gif }: { postId: Id } & Piece,
  task: Pick<Task, 'at' | 'since'>
): Promise<void | { retryIn: Ms }> {
  const post = storedPost(postId);
  if (!post?.making) return undefined;
  const late = waitedFor(task) > PIECE_TIME;
  // The camera needs a page that is on the screen, the artist a free easel.
  if (!late && !gif && (shot ? document.visibilityState === 'hidden' : drawing.size >= EASELS))
    return { retryIn: 20 * SECOND };
  if (!gif) drawing.add(postId);
  const by = actorOfAccount(accountById(post.authorId));
  const made = late
    ? null
    : await (
        gif
          ? chooseGif({ ...gif, said: playersWords(post) })
          : shot
            ? screenshotOf(shot, by)
            : draw({
                brief: `${picture?.slice(0, 900) ?? ''}${post.text ? `\nIt goes with this comment on X: "${post.text.slice(0, 300)}"` : ''}`,
                by,
                task: 'x.art',
                lane: 'react'
              })
      )
        .catch((error: unknown) => {
          if (!(error instanceof BrainError)) console.error('[x] piece', error);
          return null;
        })
        .finally(() => drawing.delete(postId));
  drawing.delete(postId);
  if (!storedPost(postId)?.making) return undefined;
  // A comment that was nothing but its picture was never sent.
  if (!made && !post.text && !post.quoteId && !repliesTo(postId, Infinity).length)
    return posts.set((s) => void delete s.byId[postId]);
  patchPost(postId, (draft) => {
    delete draft.making;
    if (made) draft.media = [made];
    if (draft.createdAt > task.at && draft.createdAt < clock.now())
      move(draft, clock.now() - draft.createdAt);
  });
  return undefined;
}

/** What they really see when they open it now, on their own device. */
async function screenshotOf(url: string, by: Actor | undefined): Promise<MediaItem | null> {
  if (!by) return null;
  const [{ photograph }, { accountsFor, deviceOf }, { fileOf }] = await Promise.all([
    import('@/world/hands/eyes/window'),
    import('@/world/hands/eyes/device'),
    import('@/world/hands/eyes/paint')
  ]);
  const device = deviceOf(by);
  const { canvas } = await photograph(
    {
      url,
      phone: true,
      ...device.phone,
      dark: device.phoneDark,
      battery: rng(`battery:${by.id}`).int(14, 98),
      accounts: accountsFor(by),
      place: by.location ?? ''
    },
    { part: 'window' }
  );
  const { bytes, mime } = await fileOf(canvas);
  const path = `/shots/${newId('shot')}.${mime.replace('image/', '').replace('jpeg', 'jpg')}`;
  await vfs.write('pictures', path, bytes);
  return {
    id: newId('media'),
    kind: 'image',
    url: vfsUrl('pictures', path),
    width: canvas.width,
    height: canvas.height,
    alt: `Screenshot of ${url}`,
    provenance: 'fictional'
  };
}

export const startPictures = (): Unsubscribe[] => [
  onTask('x.art', ({ postId, brief }) => make(postId, brief)),
  onTask('x.piece', attach)
];
