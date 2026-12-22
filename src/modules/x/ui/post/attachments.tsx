import { useState } from 'react';
import cn from 'clsx';
import { FileText, Link as LinkIcon } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { plural } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { openUrl } from '@/os/api';
import { rateNote, vote } from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useOpenLink } from '../parts/link';
import { PostText } from '../parts/post-text';
import { XMenu } from '../parts/menu';
import { useNav } from '../core/nav';
import type { Id, Ms } from '@/contracts/common';
import type { XPost } from '../../engine';

/** Link preview: the picture with its headline on it and the site below, or a small row without a picture. */
export function LinkCard({ card }: { card: NonNullable<XPost['card']> }): React.JSX.Element {
  const open = useOpenLink();
  const image = useMediaUrl(card.imageUrl);
  const [failed, setFailed] = useState(false);
  const go = (event: React.MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    open(card.url);
  };
  if (image && !failed)
    return (
      <div>
        <a
          href={card.url}
          onClick={go}
          className='relative block aspect-[1.91/1] overflow-hidden rounded-2xl border border-(--x-line)'
        >
          <img
            src={image}
            alt=''
            loading='lazy'
            decoding='async'
            draggable={false}
            referrerPolicy='no-referrer'
            className='absolute inset-0 size-full bg-(--x-field) object-cover'
            onError={() => setFailed(true)}
          />
          {card.title && (
            <span className='absolute bottom-3 left-3 line-clamp-1 max-w-[calc(100%-24px)] rounded-[4px] bg-black/77 px-2 text-[13px] leading-5 text-white'>
              {card.title}
            </span>
          )}
        </a>
        <a
          href={card.url}
          onClick={go}
          className='mt-1 inline-block text-[13px] leading-4 text-(--x-dim) hover:underline'
        >
          From {card.domain}
        </a>
      </div>
    );
  return (
    <a
      href={card.url}
      onClick={go}
      className='flex min-h-[86px] overflow-hidden rounded-2xl border border-(--x-line) transition-colors duration-200 hover:bg-(--x-hover)'
    >
      <span className='grid w-[86px] shrink-0 place-items-center border-r border-(--x-line) bg-(--x-card) text-(--x-dim)'>
        <LinkIcon size={26} strokeWidth={1.7} aria-hidden />
      </span>
      <span className='flex min-w-0 flex-col justify-center gap-0.5 p-3'>
        <span className='truncate text-(--x-dim)'>{card.domain}</span>
        <span className='line-clamp-1'>{card.title || card.url}</span>
        {card.description && <span className='line-clamp-1 text-(--x-dim)'>{card.description}</span>}
      </span>
    </a>
  );
}

export function ArticleCard({
  article,
  path
}: {
  article: NonNullable<XPost['article']>;
  path?: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const cover = useMediaUrl(article.coverUrl);
  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-(--x-line)',
        path && 'cursor-pointer transition-colors duration-200 hover:bg-(--x-hover)'
      )}
      onClick={
        path
          ? (event) => {
              event.stopPropagation();
              navigate(path);
            }
          : undefined
      }
    >
      {cover && (
        <div className='relative'>
          <img
            src={cover}
            alt=''
            loading='lazy'
            decoding='async'
            className='aspect-[5/2] w-full bg-(--x-field) object-cover'
            referrerPolicy='no-referrer'
          />
          <span className='absolute bottom-2 left-2 flex h-6 items-center gap-1 rounded-md bg-black/77 px-2 text-[13px] leading-4 font-bold text-white'>
            <FileText size={13} aria-hidden /> Article
          </span>
        </div>
      )}
      <div className='p-3'>
        {!cover && (
          <p className='mb-1 flex items-center gap-1 text-[13px] leading-4 text-(--x-dim)'>
            <FileText size={13} aria-hidden /> Article
          </p>
        )}
        <p className='line-clamp-2 font-bold'>{article.title}</p>
        <p className='mt-0.5 line-clamp-2 text-(--x-dim)'>{plainText(article.body)}</p>
      </div>
    </div>
  );
}

/** The first words of an article, without its Markdown. */
const plainText = (markdown: string): string =>
  markdown
    .slice(0, 600)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\`*_[\]<>])/g, '$1')
    .replace(/[#*_>`]/g, '')
    .slice(0, 220);

/** "2 days left", "Final results". */
export function pollTime(endsAt: Ms, now: Ms): string {
  const left = endsAt - now;
  if (left <= 0) return 'Final results';
  if (left >= DAY - 30 * MINUTE) return `${plural(Math.round(left / DAY), 'day')} left`;
  if (left >= HOUR) return `${plural(Math.round(left / HOUR), 'hour')} left`;
  return `${plural(Math.max(1, Math.round(left / MINUTE)), 'minute')} left`;
}

export function Poll({ post, mine }: { post: XPost; mine: boolean }): React.JSX.Element | null {
  const { attempt } = useActions();
  const now = useNow(MINUTE);
  const { poll } = post;
  if (!poll) return null;
  const total = poll.options.reduce((sum, { votes }) => sum + votes, 0);
  const over = poll.endsAt <= Math.max(now, clock.now());
  const results = over || mine || poll.playerVote !== undefined;
  const most = Math.max(...poll.options.map(({ votes }) => votes));
  return (
    <div onClick={(event) => event.stopPropagation()}>
      <div className='flex flex-col gap-2'>
        {poll.options.map(({ label, votes }, i) => {
          if (!results)
            return (
              <button
                key={i}
                type='button'
                className='h-8 truncate rounded-full border border-(--x-accent) px-4 font-bold text-(--x-accent) transition-colors duration-200 hover:bg-(--x-accent-soft)'
                onClick={() => attempt(() => vote(post.id, i))}
              >
                {label}
              </button>
            );
          const share = total ? (votes / total) * 100 : 0;
          const leads = votes === most && total > 0;
          return (
            <div key={i} className='relative flex h-8 items-center justify-between gap-3 px-3'>
              <span
                className={cn(
                  'absolute inset-y-0 left-0 min-w-1.5 rounded-[4px] transition-[width] duration-500',
                  leads ? 'bg-(--x-accent)/58' : 'bg-(--x-line-strong)/70'
                )}
                style={{ width: `${share}%` }}
              />
              <span className={cn('relative flex min-w-0 items-center gap-1.5', leads && 'font-bold')}>
                <span className='truncate'>{label}</span>
                {poll.playerVote === i && (
                  <svg
                    viewBox='0 0 24 24'
                    width={18}
                    height={18}
                    fill='currentColor'
                    role='img'
                    aria-label='Your vote'
                    className='shrink-0'
                  >
                    <path d='M9 20c-.264 0-.52-.104-.707-.293l-4.785-4.785c-.39-.39-.39-1.023 0-1.414s1.023-.39 1.414 0l3.946 3.945L18.075 4.41c.32-.45.94-.557 1.395-.24.45.318.56.942.24 1.394L9.817 19.577c-.17.24-.438.395-.732.42L9 20z' />
                  </svg>
                )}
              </span>
              <span className={cn('relative tabular-nums', leads && 'font-bold')}>
                {share.toFixed(1).replace('.0', '')}%
              </span>
            </div>
          );
        })}
      </div>
      <p className='mt-3 text-(--x-dim)'>
        {plural(total, 'vote')} · {pollTime(poll.endsAt, now)}
      </p>
    </div>
  );
}

/** Everybody rates a note once. */
const ratings = createSlice('x.noteRatings', () => ({ byPost: {} as Record<Id, boolean> }));

/** Context readers agreed on. Proposed notes are only seen by whoever wrote them. */
export function CommunityNote({ post }: { post: XPost }): React.JSX.Element | null {
  const { toast } = useActions();
  const rated = ratings.use((s) => s.byPost[post.id]);
  const note = post.communityNote;
  if (note?.status !== 'shown') return null;
  const rate = (helpful: boolean): void => {
    ratings.set((s) => void (s.byPost[post.id] = true));
    rateNote(post.id, helpful);
    toast('Thanks. Your rating helps decide which notes are shown.');
  };
  return (
    <div
      className='overflow-hidden rounded-2xl border border-(--x-line)'
      onClick={(event) => event.stopPropagation()}
    >
      <p className='flex items-center gap-2 bg-(--x-card) px-3 py-2.5 font-bold'>
        <Icon name='people' className='shrink-0 text-(--x-accent)' />
        Readers added context they thought people might want to know
      </p>
      <p className='border-b border-(--x-line) p-3 whitespace-pre-line'>
        <PostText text={note.text} />
      </p>
      <div className='flex items-center justify-between gap-3 px-3 py-2 text-[13px]'>
        <span>Do you find this helpful?</span>
        {post.provenance === 'mirrored' ? (
          <span className='text-(--x-dim)'>Written by real contributors</span>
        ) : rated ? (
          <span className='text-(--x-dim)'>You rated this note</span>
        ) : (
          <XMenu
            label='Rate this note'
            trigger={
              <button
                type='button'
                className='rounded-full border border-(--x-line-strong) px-3 py-1 font-bold hover:bg-(--x-press)'
              >
                Rate it
              </button>
            }
            items={[
              { label: 'Yes, it’s helpful', onSelect: () => rate(true) },
              { label: 'No, it’s not helpful', onSelect: () => rate(false) }
            ]}
          />
        )}
      </div>
    </div>
  );
}

/** Why part of a post is missing or shown to fewer people. */
export function PostNotice({ post, handle }: { post: XPost; handle?: string }): React.JSX.Element | null {
  if (post.status === 'live') return null;
  const text =
    post.status === 'limited'
      ? post.statusReason || 'Visibility limited: this post may violate the X Rules.'
      : post.status === 'removed'
        ? post.statusReason || 'This Post violated the X Rules.'
        : 'This Post was deleted by the Post author.';
  if (post.status === 'limited')
    return (
      <p className='mt-3 flex items-start gap-1.5 text-[13px] leading-4 text-(--x-dim)'>
        <Icon name='noViews' size={16} className='shrink-0' /> {text}
      </p>
    );
  return (
    <div
      className='rounded-2xl border border-(--x-line) bg-(--x-card) px-3 py-3 text-(--x-dim)'
      data-tombstone={handle}
    >
      {text}{' '}
      <button
        type='button'
        className='text-(--x-accent) hover:underline'
        onClick={(event) => {
          event.stopPropagation();
          openUrl(post.noticeUrl ?? 'https://help.x.com/en/rules-and-policies/notices-on-x');
        }}
      >
        Learn more
      </button>
    </div>
  );
}
