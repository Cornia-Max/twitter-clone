import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { openApp } from '@/os/api';
import { compact, timeAgo } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { Spinner } from '@/ui/spinner';
import { useNow, MINUTE } from '@/kernel/clock';
import { preview } from '../engine/notify';
import { permissionsIn } from '../engine/permissions';
import { resolveText } from '../engine/resolve-text';
import { send } from '../engine/messages';
import { createThread, threadsOf } from '../engine/servers';
import { fetchPosts } from '../engine/talk';
import { guilds, live, messages, myId, useMe } from '../engine/state';
import { ForumIcon } from './icons';
import { Area, Button, Empty, Field, IconButton, SCROLL, useShell } from './kit';
import { AnyEmoji } from './markup';
import { troubleText } from './trouble';
import { UserAvatar, UserName } from './user-bits';
import type { Channel, Server } from '../engine/types';
import type { Id } from '@/contracts/common';

export function Forum({
  channel,
  server,
  onBack
}: {
  channel: Channel;
  server: Server;
  onBack?: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const { read } = useMe();
  const [tag, setTag] = useState<Id | null>(null);
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const now = useNow(MINUTE);
  guilds.use((s) => ({ channels: s.channels }));
  const byChannel = messages.use((s) => ({ all: s.byChannel })).all;
  const { loading, failed } = live.use((s) => ({
    loading: s.loading[channel.id],
    failed: s.failed[channel.id]
  }));
  const posts = threadsOf(channel.id)
    .filter(
      (post) => (!tag || post.tagIds?.includes(tag)) && post.name.toLowerCase().includes(text.toLowerCase())
    )
    .map((post) => ({ post, list: byChannel[post.id] ?? [] }))
    .sort((a, b) => (b.list.at(-1)?.at ?? b.post.createdAt) - (a.list.at(-1)?.at ?? a.post.createdAt));
  useEffect(() => {
    if (server.kind === 'public' && !threadsOf(channel.id).length) void fetchPosts(channel.id);
  }, [server.kind, channel.id]);
  const mayPost = permissionsIn(server, myId(), channel).has('send') && !server.members[myId()]?.pending;
  const trouble = failed ? troubleText(failed) : null;
  return (
    <section aria-label={channel.name} className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2',
          shell.narrow ? 'h-14' : 'h-12'
        )}
      >
        {onBack && (
          <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        )}
        <ForumIcon className='ml-2 text-(--d-muted)' />
        <h1 className='truncate text-[16px] font-semibold text-(--d-strong)'>{channel.name}</h1>
        {channel.topic && !shell.narrow && (
          <span className='ml-2 truncate border-l border-(--d-line) pl-3 text-[14px] text-(--d-subtle)'>
            {channel.topic}
          </span>
        )}
      </header>
      <div className={cn('flex-1 bg-(--d-lowest) p-4', SCROLL)}>
        <div className='mx-auto max-w-[1100px]'>
          {writing ? (
            <NewPost channel={channel} server={server} onClose={() => setWriting(false)} />
          ) : (
            <div className='flex gap-2 rounded-lg border border-(--d-line-muted) bg-(--d-high) p-3'>
              <Field
                className='min-w-0 flex-1'
                aria-label='Search or create a post'
                placeholder={mayPost ? 'Search or create a post…' : 'Search posts'}
                prefix={<Search size={18} />}
                value={text}
                onChange={(event) => setText(event.target.value)}
                inputClassName='h-10!'
              />
              {mayPost && (
                <Button className='h-10' onClick={() => setWriting(true)}>
                  <Plus size={18} /> New Post
                </Button>
              )}
            </div>
          )}
          {!!channel.tags?.length && (
            <div className='mt-3 flex flex-wrap gap-2'>
              {channel.tags.map(({ id, name, emoji }) => (
                <button
                  key={id}
                  type='button'
                  aria-pressed={tag === id}
                  className={cn(
                    'flex h-7 items-center gap-1 rounded-full border border-(--d-line) px-3 text-[14px] font-medium',
                    tag === id ? 'bg-[#5865f2] text-white' : 'bg-(--d-high) hover:bg-(--d-highest)'
                  )}
                  onClick={() => setTag(tag === id ? null : id)}
                >
                  {emoji && <AnyEmoji value={emoji} size={14} />}
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className='mt-3 space-y-2'>
            {posts.map(({ post, list }) => {
              const [first] = list;
              const last = list.at(-1);
              const image = first?.attachments?.find(({ kind }) => kind === 'image');
              const unread = (last?.at ?? 0) > (read[post.id] ?? 0);
              return (
                <button
                  key={post.id}
                  type='button'
                  className='flex w-full gap-4 rounded-lg border border-(--d-line-muted) bg-(--d-high) p-4 text-left hover:border-(--d-line-strong)'
                  onClick={() => shell.go(`/channels/${server.id}/${post.id}`)}
                >
                  <span className='min-w-0 flex-1'>
                    {!!post.tagIds?.length && (
                      <span className='mb-1.5 flex flex-wrap gap-1'>
                        {post.tagIds.map((id) => {
                          const found = channel.tags?.find((t) => t.id === id);
                          return found ? (
                            <span
                              key={id}
                              className='flex items-center gap-1 rounded-full bg-(--d-active) px-2 text-[12px] leading-5 font-medium text-(--d-subtle)'
                            >
                              {found.emoji && <AnyEmoji value={found.emoji} size={12} />}
                              {found.name}
                            </span>
                          ) : null;
                        })}
                      </span>
                    )}
                    <span
                      className={cn(
                        'line-clamp-2 text-[18px] leading-6 font-semibold',
                        unread ? 'text-(--d-strong)' : 'text-(--d-muted)'
                      )}
                    >
                      {post.name}
                    </span>
                    {first && (
                      <span className='mt-1 line-clamp-2 text-[14px] leading-5 text-(--d-subtle)'>
                        <UserName id={first.authorId} server={server} className='font-semibold' />:{' '}
                        {preview(first, server)}
                      </span>
                    )}
                    <span className='mt-3 flex items-center gap-2 text-[14px] text-(--d-muted)'>
                      {last && <UserAvatar id={last.authorId} size={16} />}
                      <span>{compact(Math.max(0, list.length - 1))} replies</span>
                      <span aria-hidden>·</span>
                      <span>{timeAgo(last?.at ?? post.createdAt, { now })}</span>
                    </span>
                  </span>
                  {image && <FirstPicture url={image.url} />}
                </button>
              );
            })}
          </div>
          {loading && (
            <div className='grid place-items-center py-10 text-(--d-muted)'>
              <Spinner size={28} />
            </div>
          )}
          {!posts.length && !loading && (
            <Empty
              icon={<ForumIcon size={64} />}
              title={trouble?.title ?? (text || tag ? 'No posts match' : 'There are no posts yet')}
              text={
                trouble?.text ?? (mayPost ? 'Kick off your forum by starting the first post.' : undefined)
              }
            >
              {trouble ? (
                <div className='flex gap-2'>
                  {trouble.settings && (
                    <Button onClick={() => openApp('settings', '/claude')}>Open Settings</Button>
                  )}
                  <Button look='plain' onClick={() => void fetchPosts(channel.id)}>
                    Try Again
                  </Button>
                </div>
              ) : null}
            </Empty>
          )}
        </div>
      </div>
    </section>
  );
}

function NewPost({
  channel,
  server,
  onClose
}: {
  channel: Channel;
  server: Server;
  onClose: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [tagIds, setTagIds] = useState<Id[]>([]);
  return (
    <form
      className='rounded-lg border border-(--d-line-muted) bg-(--d-high) p-4'
      onSubmit={(event) => {
        event.preventDefault();
        const post = createThread(channel.id, { name: title, tagIds });
        if (!post) return;
        send(post.id, { text: resolveText(text, { server, channel }) });
        shell.go(`/channels/${server.id}/${post.id}`);
      }}
    >
      <input
        autoFocus
        aria-label='Title'
        placeholder='Title'
        maxLength={100}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        className='w-full bg-transparent text-[20px] font-semibold text-(--d-strong) outline-none placeholder:text-(--d-placeholder)'
      />
      <Area
        aria-label='Message'
        placeholder='Enter a message…'
        className='mt-3'
        rows={4}
        maxLength={2000}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className='mt-3 flex flex-wrap items-center gap-2'>
        {channel.tags?.map(({ id, name }) => (
          <button
            key={id}
            type='button'
            aria-pressed={tagIds.includes(id)}
            className={cn(
              'h-7 rounded-full border border-(--d-line) px-3 text-[14px] font-medium',
              tagIds.includes(id) && 'bg-[#5865f2] text-white'
            )}
            onClick={() =>
              setTagIds(tagIds.includes(id) ? tagIds.filter((t) => t !== id) : [...tagIds, id].slice(0, 5))
            }
          >
            {name}
          </button>
        ))}
        <span className='flex-1' />
        <Button look='plain' onClick={onClose}>
          Cancel
        </Button>
        <Button type='submit' disabled={!title.trim() || !text.trim()}>
          Post
        </Button>
      </div>
    </form>
  );
}

/** The picture beside a post in the list; one that was sent from this phone lies in its storage. */
function FirstPicture({ url }: { url: string }): React.JSX.Element | null {
  const src = useMediaUrl(url);
  return src === null ? null : (
    <span className='size-[72px] shrink-0 overflow-hidden rounded-lg bg-neutral-500/15'>
      {src && <img src={src} alt='' className='size-full object-cover' />}
    </span>
  );
}
