import { useState } from 'react';
import cn from 'clsx';
import { useMediaUrl } from '@/ui/media';
import { SafeSvg } from '@/ui/safe-svg';
import { ImageOff } from 'lucide-react';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { PostVideo } from './video';
import type { MediaItem } from '@/contracts/common';
import type { Id } from '@/contracts/common';
import type { CSSProperties } from 'react';

/** Real pictures come in named sizes: a grid cell does not need the 4096 px original. */
export function sizedImage(url: string, size: 'small' | 'medium' | 'large' | 'orig'): string {
  if (
    !/^https:\/\/pbs\.twimg\.com\/(media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//.test(
      url
    )
  )
    return url;
  const next = new URL(url);
  next.searchParams.set('name', size);
  return next.href;
}

export function PostImage({
  item,
  size = 'small',
  className,
  style,
  eager
}: {
  item: MediaItem;
  size?: 'small' | 'medium' | 'large';
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
}): React.JSX.Element {
  const url = useMediaUrl(item.url);
  const [failed, setFailed] = useState(false);
  if (url === null || failed)
    return (
      <span
        role='img'
        aria-label={item.alt || 'This image can’t be loaded'}
        className={cn('grid place-items-center bg-(--x-field) text-(--x-dim)', className)}
        style={style}
      >
        <ImageOff size={22} strokeWidth={1.6} aria-hidden />
      </span>
    );
  return (
    <img
      src={url && sizedImage(url, size)}
      alt={item.alt ?? 'Image'}
      width={item.width}
      height={item.height}
      loading={eager ? 'eager' : 'lazy'}
      decoding='async'
      draggable={false}
      referrerPolicy='no-referrer'
      className={cn('bg-(--x-field)', className)}
      style={style}
      onError={() => url && setFailed(true)}
    />
  );
}

/** GIFs of X are short videos; picked ones are real .gif files. */
export const isPicture = ({ kind, url }: MediaItem): boolean =>
  kind === 'image' || kind === 'svg' || (kind === 'gif' && !/\.(mp4|webm|mov)(\?|$)/i.test(url));

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** How a single picture or video sits in the column: its own shape, but neither a sliver nor a tower. */
export function singleFrame(item: MediaItem): CSSProperties {
  const natural = item.width && item.height ? item.width / item.height : 16 / 9;
  const ratio = clamp(natural, 0.75, 5);
  return ratio < 1
    ? { aspectRatio: String(ratio), width: `min(100%, ${Math.round(510 * ratio)}px)` }
    : { aspectRatio: String(ratio), maxHeight: 510 };
}

export function AltBadge({ alt }: { alt: string }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <span className='absolute bottom-3 left-3 z-10 max-w-[calc(100%-24px)]'>
      <button
        type='button'
        aria-expanded={open}
        aria-label='Image description'
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
        className={cn(
          'block bg-black/77 text-left text-white',
          open
            ? 'max-h-40 overflow-y-auto rounded-xl px-3 py-2 text-[13px] leading-4 font-normal'
            : 'rounded-[4px] px-1 text-[13px] leading-5 font-bold'
        )}
      >
        {open ? alt : 'ALT'}
      </button>
    </span>
  );
}

/** One to four pictures or videos, the way X tiles them. */
export function MediaGrid({
  media,
  link,
  compact,
  className
}: {
  media: MediaItem[];
  /** Where a tap leads; without it the pictures are not interactive (inside a quote). */
  link?: { handle: string; id: Id };
  compact?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const { navigate } = useNav();
  const shown = media.filter(({ kind }) => kind !== 'file' && kind !== 'audio').slice(0, 4);
  if (!shown.length) return null;
  const single = shown.length === 1;
  const cell = (item: MediaItem, i: number): React.JSX.Element => {
    const open = link ? () => navigate(to.photo(link.handle, link.id, i)) : undefined;
    const film = item.kind === 'video' || (item.kind === 'gif' && !isPicture(item));
    if (film) return <PostVideo key={item.id} item={item} onOpen={open} compact={compact || !single} />;
    const picture =
      item.kind === 'svg' && item.url.startsWith('<') ? (
        <SafeSvg svg={item.url} alt={item.alt ?? ''} className='absolute inset-0 size-full object-cover' />
      ) : (
        <PostImage
          item={item}
          size={single ? 'medium' : 'small'}
          className='absolute inset-0 size-full object-cover'
        />
      );
    return (
      <div key={item.id} className='relative size-full overflow-hidden'>
        {open ? (
          <button
            type='button'
            className='absolute inset-0 cursor-pointer focus-visible:-outline-offset-4'
            aria-label={item.alt || 'Image'}
            onClick={(event) => {
              event.stopPropagation();
              open();
            }}
          >
            {picture}
          </button>
        ) : (
          picture
        )}
        {item.kind === 'gif' && (
          <span className='pointer-events-none absolute bottom-3 left-3 rounded-[4px] bg-black/77 px-1 text-[13px] font-bold text-white'>
            GIF
          </span>
        )}
        {item.alt && open && item.kind !== 'gif' && <AltBadge alt={item.alt} />}
      </div>
    );
  };
  return (
    <div
      className={cn('relative overflow-hidden rounded-2xl border border-(--x-line)', className)}
      style={single ? singleFrame(shown[0]) : { aspectRatio: '16 / 9' }}
    >
      {single ? (
        cell(shown[0], 0)
      ) : (
        <div className='absolute inset-0 grid grid-cols-2 gap-0.5'>
          {shown.length === 4 ? (
            shown.map(cell)
          ) : shown.length === 3 ? (
            <>
              {cell(shown[0], 0)}
              <div className='grid min-h-0 grid-rows-2 gap-0.5'>
                {shown.slice(1).map((item, i) => cell(item, i + 1))}
              </div>
            </>
          ) : (
            shown.map(cell)
          )}
        </div>
      )}
    </div>
  );
}
