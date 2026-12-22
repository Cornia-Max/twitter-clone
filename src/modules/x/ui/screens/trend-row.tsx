import { useState } from 'react';
import { compact, timeAgo } from '@/ui/format';
import { clock } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { useMediaUrl } from '@/ui/media';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { useOpenLink } from '../parts/link';
import { IconButton } from '../parts/button';
import { XMenu } from '../parts/menu';
import type { NewsItem } from '@/contracts/mirror';
import type { XTrend } from '../../engine';

/** One subject people post about. The three dots hide it until the app is opened again. */
export function TrendRow({ trend, rank }: { trend: XTrend; rank?: number }): React.JSX.Element | null {
  const { navigate } = useNav();
  const { toast } = useActions();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div
      role='link'
      tabIndex={0}
      className='flex cursor-pointer items-start justify-between gap-3 px-4 py-3 transition-colors duration-200 hover:bg-(--x-hover)'
      onClick={() => navigate(trend.summary ? to.story(trend.title) : to.search(trend.title))}
      onKeyDown={(event) =>
        event.key === 'Enter' && event.target === event.currentTarget && navigate(to.search(trend.title))
      }
      data-trend={trend.id}
    >
      <div className='min-w-0'>
        <p className='text-[13px] leading-4 text-(--x-dim)'>
          {rank !== undefined && `${rank} · `}
          {trend.category || 'Trending'}
        </p>
        <p className='flex items-center gap-1 font-bold'>
          <span dir='auto'>{trend.title}</span>
          <SimMark provenance={trend.provenance} />
        </p>
        {!!trend.posts && (
          <p className='text-[13px] leading-4 text-(--x-dim)'>{compact(trend.posts)} posts</p>
        )}
      </div>
      <XMenu
        label='More'
        trigger={
          <IconButton label='More' tone='accent' className='-mt-1.5 -mr-2 text-(--x-dim)!'>
            <Icon name='more' size={18.75} />
          </IconButton>
        }
        items={['Not interested in this', 'This trend is harmful or spammy'].map((label) => ({
          label,
          icon: <Icon name='sad' size={18.75} />,
          onSelect: () => {
            setHidden(true);
            toast('Thanks. X will use this to make your timeline better.');
          }
        }))}
      />
    </div>
  );
}

/** A real headline. Opens the article at its publisher. */
export function NewsRow({ item, compact: small }: { item: NewsItem; compact?: boolean }): React.JSX.Element {
  const open = useOpenLink();
  const image = useMediaUrl(item.imageUrl);
  const [failed, setFailed] = useState(false);
  return (
    <a
      href={item.url}
      className='flex gap-3 px-4 py-3 transition-colors duration-200 hover:bg-(--x-hover)'
      onClick={(event) => {
        event.preventDefault();
        open(item.url);
      }}
    >
      <span className='min-w-0 flex-1'>
        <span className={small ? 'line-clamp-3 font-bold' : 'line-clamp-3 text-[17px] leading-5.5 font-bold'}>
          {item.title}
        </span>
        <span className='mt-1 block truncate text-[13px] text-(--x-dim)'>
          {item.source}
          {item.publishedAt ? ` · ${timeAgo(item.publishedAt, { now: clock.now(), style: 'long' })}` : ''}
        </span>
      </span>
      {image && !failed && (
        <img
          src={image}
          alt=''
          loading='lazy'
          referrerPolicy='no-referrer'
          onError={() => setFailed(true)}
          className={
            small
              ? 'size-14 shrink-0 rounded-xl object-cover'
              : 'size-[84px] shrink-0 rounded-2xl object-cover'
          }
        />
      )}
    </a>
  );
}
