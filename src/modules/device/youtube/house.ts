import { clock, DAY } from '@/kernel/clock';
import { controls, holdingOf } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { fields, newest, no, OFF, plain, report } from '@/world/orders';
import { draw } from '@/world/pictures';
import { grantPowers } from '@/world/powers';
import {
  changeChannel,
  changed,
  changeOf,
  changeVideo,
  channelOf,
  forgetChange,
  inThisWorld,
  postCommunity
} from './changed';
import { newOn, postRef, videoRef } from './talk';
import { countChannel, youtube } from './videos';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Line } from '@/world/orders';
import type { Power } from '@/world/powers';
import type { Video } from './videos';

/*
 * The YouTube channel of a company the player runs, in the hands of its people. They cannot film here, so no new videos;
 * everything around the videos that are there they really change.
 */

const watch = (id: string): string => `https://www.youtube.com/watch?v=${id}`;
const pathOf = (actor: Actor): string | undefined =>
  channelOf(holdingOf(actor.id)?.domain ?? orgOf(actor)?.domain);

/** The videos of the channel, newest first, also those that are out of sight now. */
const videosOf = (path: string): Video[] => {
  const s = youtube.get();
  const latest = s.about[path]?.latest ?? [];
  return [
    ...latest.flatMap((id) => s.videos[id] ?? []),
    ...Object.values(s.videos).filter(
      ({ id, channelPath }) => channelPath.toLowerCase() === path.toLowerCase() && !latest.includes(id)
    )
  ].map((video) => inThisWorld(video, changeOf(video.id)));
};
const viewsOf = ({ counts, views = '' }: Video): number =>
  counts?.views ??
  parseFloat(views) * ({ K: 1e3, M: 1e6, B: 1e9 }[/[KMB]/i.exec(views)?.[0].toUpperCase() ?? ''] ?? 1);

function which(all: Video[], said: string): Video[] | string {
  const link = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/.exec(said)?.[1];
  const words = plain(said);
  if (link) return all.filter(({ id }) => id === link);
  const titled = all.filter(
    ({ title }) => words.includes(plain(title)) || (words.length > 5 && plain(title).includes(words))
  );
  if (titled.length) return titled;
  if (/most (?:watched|viewed|popular)/i.test(said))
    return [...all].sort((a, b) => (viewsOf(b) || 0) - (viewsOf(a) || 0)).slice(0, 1);
  const day = /\byesterday\b/i.test(said) ? 1 : /\btoday\b/i.test(said) ? 0 : null;
  if (day !== null) {
    const at = new Date(clock.now() - day * DAY).toDateString();
    return all.filter(({ publishedAt }) => publishedAt && new Date(publishedAt).toDateString() === at);
  }
  const last = newest(said) ?? (/\b(?:last|latest|newest)\b/i.test(said) ? 1 : null);
  if (last) return all.slice(0, last);
  const told = words
    .split(' ')
    .filter((word) => word.length > 3 && !/^(video|about|with|that|youtube)$/.test(word));
  const about = told.length
    ? all.filter(({ title }) => told.every((word) => plain(title).includes(word)))
    : [];
  if (about.length === 1) return about;
  return `it is not clear which video is meant. There are ${(about.length ? about : all)
    .slice(0, 5)
    .map(({ title }) => `"${title}"`)
    .join(', ')}`;
}

async function videos(actor: Actor, path: string, text: string): Promise<string> {
  const wish = fields(text, ['title', 'description', 'thumbnail', 'visibility', 'comments', 'undo']);
  await countChannel(path);
  const all = videosOf(path);
  if (!all.length) return no('YouTube cannot be reached right now, so the videos are not known');
  const meant = which(all, wish.head);
  if (typeof meant === 'string') return no(meant);
  if (!meant.length) return no(`no video there fits "${wish.head.slice(0, 60)}"`);
  if (meant.length > 1 && (wish.title || wish.description))
    return no('one title or text is for one video, and several are meant');
  const lines: Line[] = [];
  for (const video of meant) {
    const name = `"${video.title}"`;
    if (wish.undo) {
      const is = changeOf(video.id);
      if (is?.state === 'deleted')
        lines.push({
          what: `bring ${name} back`,
          error: 'a deleted video cannot be brought back on YouTube'
        });
      else {
        forgetChange(video.id);
        lines.push({
          what: `put ${name} back as it was, ${watch(video.id)}`,
          ...(!is && { error: 'nothing was changed there' })
        });
      }
      continue;
    }
    if (changeOf(video.id)?.state === 'deleted') {
      lines.push({ what: `change ${name}`, error: 'it was deleted' });
      continue;
    }
    if (wish.title) {
      changeVideo(video.id, { title: wish.title.slice(0, 100) });
      lines.push({
        what: `changed the title of ${name} to "${wish.title.slice(0, 100)}", ${watch(video.id)}`
      });
    }
    if (wish.description !== undefined) {
      changeVideo(video.id, { text: wish.description.slice(0, 5000) });
      lines.push({ what: `changed the description of ${name}, ${watch(video.id)}` });
    }
    if (wish.thumbnail) {
      const art = await draw({
        brief: `${wish.thumbnail}\nA 16:9 thumbnail for the YouTube video "${video.title}" by ${actor.name}.`,
        by: actor,
        task: 'youtube.art',
        lane: 'react'
      }).catch(() => null);
      if (art) changeVideo(video.id, { thumbnail: art.url });
      lines.push({
        what: `changed the thumbnail of ${name}, ${watch(video.id)}`,
        ...(!art && { error: 'nobody could draw it just now' })
      });
    }
    if (wish.visibility) {
      const state = /delete|remove/i.test(wish.visibility)
        ? 'deleted'
        : /unlist/i.test(wish.visibility)
          ? 'unlisted'
          : /private|hid/i.test(wish.visibility)
            ? 'private'
            : undefined;
      changeVideo(video.id, { state });
      lines.push({
        what:
          state === 'deleted'
            ? `deleted ${name} for good`
            : `made ${name} ${state ?? 'public'}${state === 'private' ? '' : `, ${watch(video.id)}`}`
      });
    }
    if (wish.comments) {
      const off = OFF.test(wish.comments);
      changeVideo(video.id, { commentsOff: off });
      lines.push({ what: `turned the comments ${off ? 'off' : 'on'} under ${name}, ${watch(video.id)}` });
    }
  }
  for (const { id } of meant) if (!wish.undo) newOn(videoRef(id));
  return report(actor.name, 'its YouTube channel', lines);
}

async function channel(actor: Actor, path: string, text: string): Promise<string> {
  const wish = fields(text, ['post', 'picture', 'about', 'delete']);
  const lines: Line[] = [];
  const link = `https://www.youtube.com${path}`;
  if (wish.about) {
    changeChannel(path, (one) => void (one.about = wish.about!.slice(0, 1000)));
    lines.push({ what: `changed what the channel says about itself, ${link}` });
  }
  if (wish.delete) {
    const said = plain(wish.delete);
    const { posts = [] } = changed.get().channels[path] ?? {};
    const post =
      posts.find((one) => plain(one.text).includes(said)) ??
      (/last|latest/i.test(wish.delete) ? posts[0] : undefined);
    if (post) changeChannel(path, (one) => void (one.posts = one.posts.filter(({ id }) => id !== post.id)));
    lines.push({
      what: `deleted the community post "${(post?.text ?? wish.delete).slice(0, 80)}"`,
      ...(!post && { error: 'there is no such post' })
    });
  }
  const words = wish.post ?? (wish.about || wish.delete ? '' : wish.head);
  if (words.trim()) {
    const art = wish.picture
      ? await draw({
          brief: `${wish.picture}\nIt goes with this community post on YouTube: "${words.slice(0, 400)}"`,
          by: actor,
          task: 'youtube.art',
          lane: 'react'
        }).catch(() => null)
      : null;
    newOn(postRef(path, postCommunity(path, words.slice(0, 5000), art ? [art] : undefined).id));
    lines.push({
      what: `wrote a community post: "${words.slice(0, 200)}"${wish.picture && !art ? ' (without the picture, which nobody could draw just now)' : ''}, ${link}`
    });
  }
  return report(actor.name, 'its YouTube channel', lines);
}

export function housePowers(actor: Actor): Power[] {
  const path = controls(actor.id) ? pathOf(actor) : undefined;
  if (!path) return [];
  const known = videosOf(path)
    .slice(0, 6)
    .map(({ title }) => `"${title.slice(0, 60)}"`);
  const power = (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>): Power => ({
    when: 'ordered',
    public: true,
    announces: false,
    weight: 0.15,
    allow: ({ text }) => (text?.trim() ? true : 'needs a text'),
    ...rest
  });
  return [
    power({
      id: 'yt_video',
      what: `videos on the YouTube channel of ${actor.name}. New videos cannot be filmed or uploaded. text: first line which: the title, "our latest video", "the most watched", "yesterday"; then on lines of their own "title:", "description:", "thumbnail: what is on it", "visibility: public", "unlisted", "private" or "delete" (for good), "comments: off" or "on", or "undo: yes". Newest: ${known.join(', ') || 'read when somebody goes there'}`,
      run: ({ text = '' }) => videos(actor, path, text)
    }),
    power({
      id: 'yt_channel',
      what: `the YouTube channel of ${actor.name} itself. text: "post: a community post in its final words", with "picture: what is on it" if wanted; or "about: what the channel says about itself"; or "delete: words of a community post"`,
      announces: true,
      run: ({ text = '' }) => channel(actor, path, text)
    })
  ];
}
export const startHouse = (): Unsubscribe[] => [grantPowers('youtube.house', housePowers)];
