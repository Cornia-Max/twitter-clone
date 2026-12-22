import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Overlay } from '@/os/surface';
import { onBack } from '@/os/api';
import { useSwipe } from '@/ui/gestures';
import { Spinner } from '@/ui/spinner';
import { usePost, useThread, useXAccount } from '../../engine';
import { ComposerForm } from '../compose/composer';
import { useComposer } from '../compose/model';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { useXClass } from '../core/theme';
import { AltBadge, isPicture, PostImage } from '../post/media-grid';
import { ActionBar } from '../post/action-bar';
import { FocusedPost, PostCard } from '../post/post-card';
import { PostVideo } from '../post/video';
import { IconButton } from '../parts/button';
import type { Id } from '@/contracts/common';

function Side({ id }: { id: Id }): React.JSX.Element {
  const { groups } = useThread(id);
  const composer = useComposer({ replyTo: id });
  return (
    <aside className='w-[350px] shrink-0 overflow-y-auto border-l border-(--x-line) bg-(--x-bg)'>
      <FocusedPost id={id} />
      <div className='border-b border-(--x-line)'>
        <ComposerForm composer={composer} variant='reply' />
      </div>
      {groups.slice(0, 40).map(([reply]) => (
        <PostCard key={reply} id={reply} showReplyingTo={false} />
      ))}
    </aside>
  );
}

/** A post's pictures and videos, as large as they get. Swipe or use the arrow keys. */
export function Lightbox({
  handle,
  id,
  index
}: {
  handle: string;
  id: Id;
  index: number;
}): React.JSX.Element {
  const theme = useXClass();
  const { close, layout, navigate } = useNav();
  const post = usePost(id);
  const author = useXAccount(post?.authorId);
  const [bars, setBars] = useState(true);
  const media = post?.media.filter(({ kind }) => kind !== 'file' && kind !== 'audio') ?? [];
  const at = Math.min(index, Math.max(0, media.length - 1));
  const item = media[at];
  const wide = layout !== 'narrow';
  const move = (step: number): void => {
    if (media[at + step]) navigate(to.photo(handle, id, at + step), { replace: true });
  };
  const swipe = useSwipe({ onLeft: () => move(1), onRight: () => move(-1), onUp: close, onDown: close });
  useEffect(
    () =>
      onBack(() => {
        close();
        return true;
      }),
    [close]
  );
  return (
    <Overlay>
      <div
        role='dialog'
        aria-modal
        aria-label='Media'
        tabIndex={-1}
        ref={(node) => node?.focus({ preventScroll: true })}
        className={cn(theme, 'absolute inset-0 flex bg-black! outline-none')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          } else if ((event.target as Element).closest('textarea, input')) return;
          else if (event.key === 'ArrowRight') move(1);
          else if (event.key === 'ArrowLeft') move(-1);
        }}
      >
        <div className='relative flex min-w-0 flex-1 flex-col bg-black text-white' {...swipe}>
          <div
            className='relative min-h-0 flex-1'
            onClick={(event) => (wide ? event.target === event.currentTarget && close() : setBars(!bars))}
          >
            {!item ? (
              <div className='grid h-full place-items-center'>
                {post ? (
                  <p>This media is no longer available.</p>
                ) : (
                  <Spinner size={26} strokeWidth={4} variant='ring' color='var(--x-accent)' label='Loading' />
                )}
              </div>
            ) : isPicture(item) ? (
              <PostImage
                key={item.id}
                item={item}
                size='large'
                eager
                className='pointer-events-none absolute inset-0 m-auto size-full bg-transparent! object-contain'
              />
            ) : (
              <div className='absolute inset-0' onClick={(event) => event.stopPropagation()}>
                <PostVideo key={item.id} item={item} controls />
              </div>
            )}
            {item?.alt && isPicture(item) && <AltBadge alt={item.alt} />}
          </div>
          <div
            className={cn(
              'absolute inset-x-0 top-0 flex justify-between p-3 transition-opacity',
              !bars && 'pointer-events-none opacity-0'
            )}
          >
            <IconButton label='Close' tone='dark' onClick={close}>
              <Icon name='close' />
            </IconButton>
            {media.length > 1 && (
              <span className='rounded-full bg-black/60 px-3 py-1.5 text-[13px]'>
                {at + 1} / {media.length}
              </span>
            )}
          </div>
          {wide && at > 0 && (
            <IconButton
              label='Previous'
              tone='dark'
              className='absolute top-1/2 left-3 -translate-y-1/2'
              onClick={() => move(-1)}
            >
              <Icon name='back' />
            </IconButton>
          )}
          {wide && at < media.length - 1 && (
            <IconButton
              label='Next'
              tone='dark'
              className='absolute top-1/2 right-3 -translate-y-1/2'
              onClick={() => move(1)}
            >
              <Icon name='right' />
            </IconButton>
          )}
          {post && author && (
            <div
              className={cn(
                'mx-auto w-full max-w-[600px] shrink-0 px-6 py-3 transition-opacity [--x-dim:#e7e9ea]',
                !bars && 'pointer-events-none opacity-0'
              )}
            >
              <ActionBar post={post} author={author} />
            </div>
          )}
        </div>
        {layout === 'full' && post && <Side id={id} />}
      </div>
    </Overlay>
  );
}
