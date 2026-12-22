import { memo } from 'react';
import { RelativeTime } from '@/ui/format';
import { useBusyPost } from './use-busy-post';
import { usePost, useXAccount } from '../../engine';
import { dropLastLink } from '../core/entities';
import { internalPath, to } from '../core/routes';
import { useNav } from '../core/nav';
import { AvatarImage, NameBadges } from '../parts/avatar';
import { PostText } from '../parts/post-text';
import { ArticleCard, PostNotice } from './attachments';
import { MediaGrid, PostImage } from './media-grid';
import type { Id } from '@/contracts/common';

/** A post inside another post. */
export const QuoteCard = memo(function QuoteCard({
  id,
  still
}: {
  id: Id;
  still?: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  const post = usePost(id);
  const author = useXAccount(post?.authorId);
  const unreachable = useBusyPost(id, !!post);

  if (!post || !author)
    return (
      <div className='rounded-2xl border border-(--x-line) bg-(--x-card) px-3 py-3 text-(--x-dim)'>
        {unreachable ? (
          'This post is unavailable.'
        ) : (
          <span className='block h-4 w-2/5 animate-pulse rounded bg-(--x-field)' />
        )}
      </div>
    );
  if (post.status === 'deleted' || post.status === 'removed')
    return <PostNotice post={post} handle={author.handle} />;

  const pictures = post.media.filter(({ kind }) => kind !== 'file' && kind !== 'audio');
  const text = dropLastLink(post.text, (url) => !!post.quoteId && !!internalPath(url));
  // One small picture sits beside the words; more, or a picture alone, go below at full width.
  const beside = pictures.length === 1 && text.length > 90 && pictures[0].kind === 'image';
  return (
    <div
      role='link'
      tabIndex={still ? -1 : 0}
      className='cursor-pointer overflow-hidden rounded-2xl border border-(--x-line) transition-colors duration-200 hover:bg-(--x-hover)'
      onClick={(event) => {
        event.stopPropagation();
        if (!still) navigate(to.post(author.handle, id));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target === event.currentTarget && !still) {
          event.stopPropagation();
          navigate(to.post(author.handle, id));
        }
      }}
    >
      <div className='px-3 pt-3'>
        <div className='flex min-w-0 items-center gap-1'>
          <AvatarImage account={author} size={20} className='mr-0.5' />
          <span className='truncate font-bold'>{author.name}</span>
          <NameBadges account={author} provenance={post.provenance} size={16} />
          <span className='min-w-8 truncate text-(--x-dim)'>@{author.handle}</span>
          <span className='shrink-0 text-(--x-dim)'>
            · <RelativeTime at={post.createdAt} />
          </span>
        </div>
        {(text || beside) && (
          <div className='mt-1 flex gap-3'>
            {beside && (
              <PostImage
                item={pictures[0]}
                className='mb-3 size-[92px] shrink-0 rounded-xl border border-(--x-line) object-cover'
              />
            )}
            <p className='line-clamp-5 min-w-0 whitespace-pre-wrap'>
              <PostText text={text} />
            </p>
          </div>
        )}
        {post.article && (
          <div className='mt-2'>
            <ArticleCard article={post.article} />
          </div>
        )}
        {post.poll && <p className='mt-1 text-(--x-dim)'>Show this poll</p>}
        {!pictures.length && post.card?.title && (
          <p className='mt-1 truncate text-(--x-dim)'>{post.card.domain}</p>
        )}
      </div>
      {pictures.length > 0 && !beside ? (
        <MediaGrid media={pictures} compact className='mt-2 rounded-none! border-x-0! border-b-0!' />
      ) : (
        <div className='h-3' />
      )}
    </div>
  );
});
