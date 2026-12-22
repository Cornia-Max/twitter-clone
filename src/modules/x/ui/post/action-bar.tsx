import { useState } from 'react';
import cn from 'clsx';
import { count } from '@/ui/format';
import { share } from '@/os/api';
import { bookmark, dislike, like, repost, useMyId } from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { brief } from '../core/numbers';
import { to } from '../core/routes';
import { motion } from '../core/theme';
import { XMenu } from '../parts/menu';
import { RollingCount } from './count';
import { postUrl, useCopyLink } from './share';
import type { XAccount, XPost } from '../../engine';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

const TONES = {
  accent: {
    on: 'text-(--x-accent)',
    hover: 'group-hover:text-(--x-accent)',
    halo: 'group-hover:bg-(--x-accent-soft)'
  },
  green: {
    on: 'text-(--x-repost)',
    hover: 'group-hover:text-(--x-repost)',
    halo: 'group-hover:bg-(--x-repost)/10'
  },
  pink: { on: 'text-(--x-like)', hover: 'group-hover:text-(--x-like)', halo: 'group-hover:bg-(--x-like)/10' }
};

function Action({
  icon,
  value,
  label,
  tone = 'accent',
  on,
  large,
  className,
  ...props
}: {
  icon: ReactNode;
  value?: number;
  label: string;
  tone?: keyof typeof TONES;
  on?: boolean;
  large?: boolean;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'>): React.JSX.Element {
  const { on: onClass, hover, halo } = TONES[tone];
  const { layout } = useNav();
  return (
    <button
      type='button'
      aria-label={value ? `${count(value)} ${label}` : label}
      title={label}
      className={cn(
        'group flex min-w-0 items-center text-[13px] leading-4 transition-colors duration-200',
        on ? onClass : cn('text-(--x-dim)', hover),
        className
      )}
      {...props}
    >
      <span
        className={cn(
          'relative -m-2 grid place-items-center rounded-full transition-colors duration-200',
          large ? 'size-[38px]' : 'size-[34px]',
          halo
        )}
      >
        {icon}
      </span>
      {value !== undefined && (
        <span className={cn('min-w-[1ch] text-left', layout === 'narrow' ? 'pl-1' : 'pl-3')}>
          {value > 0 && <RollingCount value={value} format={layout === 'narrow' ? brief : undefined} />}
        </span>
      )}
    </button>
  );
}

const joinTo = (verb: string, name: string): string =>
  `When you join X, you can ${verb} so ${name} knows you like it.`;

/** Reply, repost, like, views, bookmark, share: live numbers under every post. */
export function ActionBar({
  post,
  author,
  large,
  className
}: {
  post: XPost;
  author: XAccount;
  /** The focused post of a thread. */
  large?: boolean;
  className?: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const me = useMyId();
  const { attempt, toast, confirm } = useActions();
  const copy = useCopyLink();
  const [burst, setBurst] = useState(0);
  const { id, metrics, viewer } = post;
  const size = large ? 22 : 18.75;
  const mine = author.id === me;
  const reply = (): void =>
    void attempt(() => navigate(to.compose({ replyTo: id })), {
      icon: 'reply',
      tone: 'accent',
      title: 'Reply to join the conversation.',
      text: `Once you join X, you can respond to ${author.name}’s post.`
    });

  return (
    <div
      role='group'
      className={cn('flex items-center justify-between gap-1', className)}
      onClick={(event) => event.stopPropagation()}
    >
      <div className='flex flex-1 basis-0'>
        <Action
          large={large}
          label='Reply'
          value={metrics.replies}
          onClick={reply}
          data-act='reply'
          icon={<Icon name='reply' size={size} />}
        />
      </div>
      <div className='flex flex-1 basis-0'>
        <XMenu
          align='start'
          label='Repost'
          trigger={
            <Action
              large={large}
              label={viewer.reposted ? 'Reposted' : 'Repost'}
              tone='green'
              on={viewer.reposted}
              value={metrics.reposts + metrics.quotes}
              data-act='repost'
              icon={<Icon name='repost' size={size} />}
            />
          }
          items={[
            {
              label: viewer.reposted ? 'Undo repost' : 'Repost',
              icon: <Icon name='repost' size={18.75} />,
              danger: viewer.reposted,
              onSelect: () =>
                attempt(() => repost(id), {
                  icon: 'repost',
                  tone: 'repost',
                  title: 'Repost to spread the word.',
                  text: `When you join X, you can share ${author.name}’s post with your followers.`
                })
            },
            {
              label: 'Quote',
              icon: <Icon name='edit' size={18.75} />,
              onSelect: () =>
                attempt(() => navigate(to.compose({ quote: id })), {
                  icon: 'repost',
                  tone: 'repost',
                  title: 'Quote to add your own thoughts.',
                  text: `When you join X, you can share ${author.name}’s post with your followers.`
                })
            }
          ]}
        />
      </div>
      <div className='flex flex-1 basis-0'>
        <Action
          large={large}
          label={viewer.liked ? 'Liked' : 'Like'}
          tone='pink'
          on={viewer.liked}
          value={metrics.likes}
          data-act='like'
          onClick={() => {
            const done = attempt(() => like(id), {
              icon: 'heartFill',
              tone: 'like',
              title: 'Like a post to share the love.',
              text: joinTo('like posts', author.name)
            });
            setBurst(done && !viewer.liked ? burst + 1 : 0);
          }}
          icon={
            <>
              {burst > 0 && viewer.liked && <span key={burst} className={motion.burst} />}
              <Icon
                key={viewer.liked ? 'on' : 'off'}
                name={viewer.liked ? 'heartFill' : 'heart'}
                size={size}
                className={cn(burst > 0 && viewer.liked && motion.heart)}
              />
            </>
          }
        />
      </div>
      {post.replyToId && !mine && (
        <div className='hidden flex-1 basis-0 @lg:flex'>
          <Action
            large={large}
            label={viewer.disliked ? 'Undo dislike' : 'Dislike'}
            on={viewer.disliked}
            onClick={() => {
              if (attempt(() => dislike(id)) && !viewer.disliked)
                toast('Thanks. We’ll show fewer replies like this one.');
            }}
            icon={
              <svg
                viewBox='0 0 24 24'
                width={size}
                height={size}
                fill='none'
                stroke='currentColor'
                strokeWidth={2}
                aria-hidden
              >
                <path
                  d='M9.5 3h5v9.5h4.2L12 20.2l-6.7-7.7h4.2V3z'
                  fill={viewer.disliked ? 'currentColor' : 'none'}
                />
              </svg>
            }
          />
        </div>
      )}
      {!large && (
        <div className='flex flex-1 basis-0'>
          {(metrics.views > 0 || post.provenance !== 'mirrored') && (
            <Action
              label={mine ? 'View post analytics' : 'Views'}
              value={metrics.views}
              onClick={() =>
                mine
                  ? navigate(to.postAnalytics(author.handle, id))
                  : confirm({
                      title: 'Views',
                      text: 'Times this post was seen. Only the author can see how people engaged with it in detail.',
                      confirm: 'Dismiss',
                      cancel: false
                    })
              }
              icon={<Icon name='views' size={size} />}
            />
          )}
        </div>
      )}
      <Action
        large={large}
        className={large ? 'flex-1 basis-0' : 'mr-3'}
        label={viewer.bookmarked ? 'Bookmarked' : 'Bookmark'}
        on={viewer.bookmarked}
        value={large ? metrics.bookmarks : undefined}
        data-act='bookmark'
        onClick={() => {
          if (
            attempt(() => bookmark(id), {
              icon: 'bookmark',
              tone: 'accent',
              title: 'Bookmark to save posts for later.',
              text: 'Join X now to keep track of posts you want to come back to.'
            })
          )
            toast(
              viewer.bookmarked
                ? 'Removed from your Bookmarks'
                : {
                    text: 'Added to your Bookmarks',
                    action: { label: 'View', run: () => navigate(to.bookmarks) }
                  }
            );
        }}
        icon={<Icon name={viewer.bookmarked ? 'bookmarkFill' : 'bookmark'} size={size} />}
      />
      <XMenu
        label='Share'
        trigger={
          <Action
            large={large}
            label='Share post'
            data-act='share'
            icon={<Icon name='share' size={size} />}
          />
        }
        items={[
          {
            label: 'Copy link',
            icon: <Icon name='link' size={18.75} />,
            onSelect: () => copy(postUrl(author.handle, id))
          },
          {
            label: 'Share post via …',
            icon: <Icon name='share' size={18.75} />,
            onSelect: () =>
              void share({
                url: postUrl(author.handle, id),
                title: `${author.name} on X`,
                text: post.text.slice(0, 200)
              })
          },
          !!me && {
            label: 'Send via Chat',
            icon: <Icon name='mail' size={18.75} />,
            onSelect: () => navigate(to.sendPost(id))
          }
        ]}
      />
    </div>
  );
}
