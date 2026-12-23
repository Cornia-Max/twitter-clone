import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { pickFile } from '@/ui/file-picker';
import { timeAgo } from '@/ui/format';
import { Media } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { Avatar } from '@/ui/avatar';
import { useHoldings } from '@/world/holdings';
import { Alert, Btn, IconBtn, More, Sheet } from '../../shared/kit';
import { likePost, newOn, postRef, quietOn, talk, videoRef } from '../talk';
import { short } from '../videos';
import { Comments } from './comments';
import { bossOf, changeChannel, changed, changeVideo, forgetChange, postCommunity } from '../changed';
import type { MediaItem } from '@/contracts/common';
import type { VideoChange } from '../changed';
import type { Video } from '../videos';

/* What the owner of a channel has on it: YouTube Studio in small, right at the videos. */

/** The player runs the company that this channel belongs to. */
export function useBoss(path: string): boolean {
  useHoldings();
  return !!path && !!bossOf(path);
}

const FIELD =
  'mt-1 w-full rounded-lg border border-(--line) bg-transparent px-3 py-2 text-base leading-6 outline-none focus:border-(--primary)';

export function Studio({ video, onClose }: { video: Video; onClose: () => void }): React.JSX.Element {
  const change = changed.use((s) => s.videos[video.id]);
  const [title, setTitle] = useState(video.title);
  const [text, setText] = useState(video.text);
  const [state, setState] = useState<NonNullable<VideoChange['state']> | 'public'>(change?.state ?? 'public');
  const [comments, setComments] = useState(!change?.commentsOff);
  const [picture, setPicture] = useState(change?.thumbnail);
  const [sure, setSure] = useState(false);
  return (
    <>
      <Sheet open onClose={onClose} label='Edit video'>
        <form
          className='space-y-4 px-5 text-sm'
          onSubmit={(event) => {
            event.preventDefault();
            changeVideo(video.id, {
              ...(title.trim() && title !== video.title && { title: title.trim() }),
              ...(text !== video.text && { text }),
              ...(picture !== change?.thumbnail && { thumbnail: picture }),
              state: state === 'public' ? undefined : state,
              commentsOff: !comments
            });
            newOn(videoRef(video.id));
            toast('Saved');
            onClose();
          }}
        >
          <h2 className='text-xl font-medium'>Video details</h2>
          <label className='block'>
            Title
            <input
              value={title}
              maxLength={100}
              onChange={({ target }) => setTitle(target.value)}
              className={FIELD}
            />
          </label>
          <label className='block'>
            Description
            <textarea
              value={text}
              rows={5}
              maxLength={5000}
              onChange={({ target }) => setText(target.value)}
              className={FIELD}
            />
          </label>
          <label className='block'>
            Visibility
            <select
              value={state}
              onChange={({ target }) => setState(target.value as typeof state)}
              className={FIELD}
            >
              <option value='public'>Public</option>
              <option value='unlisted'>Unlisted</option>
              <option value='private'>Private</option>
            </select>
          </label>
          <label className='flex min-h-11 items-center gap-3'>
            <input
              type='checkbox'
              checked={comments}
              onChange={({ target }) => setComments(target.checked)}
              className='size-5'
            />
            Comments on
          </label>
          <div className='flex flex-wrap items-center gap-2'>
            <Btn
              look='outlined'
              onClick={() =>
                void pickFile({ accept: 'image/*' }).then((file) => file && setPicture(file.url))
              }
            >
              {picture ? 'Another thumbnail' : 'Change thumbnail'}
            </Btn>
            <Btn onClick={() => setSure(true)}>Delete forever</Btn>
            {change && (
              <Btn
                onClick={() => {
                  forgetChange(video.id);
                  toast('The video is as it was');
                  onClose();
                }}
              >
                Undo all changes
              </Btn>
            )}
          </div>
          <div className='flex justify-end gap-2'>
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn look='filled' type='submit'>
              Save
            </Btn>
          </div>
        </form>
      </Sheet>
      <Alert
        open={sure}
        onClose={() => setSure(false)}
        title='Permanently delete this video?'
        actions={
          <>
            <Btn onClick={() => setSure(false)}>Cancel</Btn>
            <Btn
              onClick={() => {
                changeVideo(video.id, { state: 'deleted' });
                quietOn(videoRef(video.id));
                toast('Video deleted');
                onClose();
              }}
            >
              Delete forever
            </Btn>
          </>
        }
      >
        “{video.title}” cannot be brought back in this world. The real video stays where it is.
      </Alert>
    </>
  );
}

/** What the channel wrote to its subscribers, and for its owner the place to write it. */
export function Community({
  path,
  name,
  picture,
  boss
}: {
  path: string;
  name: string;
  picture?: string;
  boss: boolean;
}): React.JSX.Element | null {
  const now = useNow(60_000);
  const posts = changed.use((s) => s.channels[path]?.posts);
  const [text, setText] = useState('');
  const [art, setArt] = useState<MediaItem>();
  if (!boss && !posts?.length) return null;
  return (
    <section className='mb-4 border-b border-(--hair) px-4 pb-4 @3xl:px-6'>
      <h2 className='pb-2 text-base font-medium'>Posts</h2>
      {boss && (
        <form
          className='mb-4 rounded-xl border border-(--line) p-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            newOn(postRef(path, postCommunity(path, text, art && [art]).id));
            setText('');
            setArt(undefined);
            toast('Posted');
          }}
        >
          <textarea
            value={text}
            rows={2}
            aria-label='Post to your subscribers'
            placeholder='What’s on your mind?'
            onChange={({ target }) => setText(target.value)}
            className='w-full resize-none bg-transparent text-base leading-6 outline-none placeholder:text-(--sub)'
          />
          {art && <Media item={art} className='mb-2 max-h-48 rounded-lg' />}
          <div className='flex justify-end gap-2'>
            <Btn
              onClick={() =>
                void pickFile({ accept: 'image/*' }).then(
                  (file) =>
                    file &&
                    setArt({
                      id: file.url,
                      kind: 'image',
                      url: file.url,
                      name: file.name,
                      alt: file.name,
                      provenance: 'player'
                    })
                )
              }
            >
              {art ? 'Another image' : 'Image'}
            </Btn>
            <Btn look='filled' type='submit' disabled={!text.trim()}>
              Post
            </Btn>
          </div>
        </form>
      )}
      {posts?.map((post) => (
        <article key={post.id} className='flex gap-3 py-3 text-sm'>
          <Avatar name={name} src={picture} size={36} />
          <div className='min-w-0 flex-1'>
            <p className='text-xs text-(--sub)'>
              <b className='text-(--text)'>{name}</b>{' '}
              {timeAgo(post.at, { now: Math.max(now, post.at), style: 'long' })}{' '}
              <SimMark provenance='simulated' />
            </p>
            <p className='pt-1 leading-5 break-words whitespace-pre-wrap'>{post.text}</p>
            {post.media?.map((item) => (
              <Media key={item.id} item={item} controls className='mt-2 max-h-96 rounded-xl' />
            ))}
            <Reactions room={postRef(path, post.id)} channel={name} />
          </div>
          {boss && (
            <More
              size={40}
              label='More about this post'
              items={[
                {
                  label: 'Delete',
                  onSelect: () => {
                    quietOn(postRef(path, post.id));
                    changeChannel(path, (channel) => {
                      channel.posts = channel.posts.filter(({ id }) => id !== post.id);
                    });
                    toast('Post deleted');
                  }
                }
              ]}
            />
          )}
        </article>
      ))}
    </section>
  );
}

/** What people tapped and wrote under a community post. */
function Reactions({ room, channel }: { room: string; channel: string }): React.JSX.Element {
  const now = useNow(30_000);
  const thread = talk.use((s) => s.byRef[room]);
  const [open, setOpen] = useState(false);
  const count = thread?.comments.filter(({ at }) => at <= now + 1000).length ?? 0;
  return (
    <>
      <div className='-ml-2 flex items-center pt-1 text-xs text-(--sub)'>
        <IconBtn
          icon={thread?.liked ? 'thumb_up_fill' : 'thumb_up'}
          label='Like this post'
          size={40}
          iconSize={20}
          pressed={!!thread?.liked}
          onClick={() => likePost(room)}
        />
        <span className='min-w-5'>{thread?.likes ? short(thread.likes) : ''}</span>
        <IconBtn
          icon='chat_bubble'
          label='Comments on this post'
          size={40}
          iconSize={20}
          pressed={open}
          onClick={() => setOpen(!open)}
        />
        <span>{count || ''}</span>
      </div>
      {open && <Comments room={room} channel={channel} onlyList />}
    </>
  );
}
