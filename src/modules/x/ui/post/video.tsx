import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { duration } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { display } from '../core/theme';
import { Icon } from '../core/icons';
import { sizedImage } from './media-grid';
import type { MediaItem } from '@/contracts/common';

/** Only one video on the whole page plays at a time, and sound stays as the player last chose it. */
let playing: HTMLVideoElement | null = null;
let soundOn = false;

const clock = (seconds: number): string => duration(Math.max(0, seconds) * 1000, 'clock');

/**
 * Video in the timeline: starts muted when it is mostly on screen, stops when it leaves, counts down in the corner. A
 * tap opens it large; GIFs just loop.
 */
export function PostVideo({
  item,
  onOpen,
  compact,
  controls,
  className
}: {
  item: MediaItem;
  onOpen?: () => void;
  compact?: boolean;
  /** Seek bar and play button, for the full-screen viewer. */
  controls?: boolean;
  className?: string;
}): React.JSX.Element {
  const video = useRef<HTMLVideoElement>(null);
  const url = useMediaUrl(item.url);
  const poster = useMediaUrl(item.posterUrl);
  const gif = item.kind === 'gif';
  // Loading waits until the post is on screen for the first time.
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(gif || !soundOn);
  const [time, setTime] = useState({ at: 0, length: (item.durationMs ?? 0) / 1000 });
  const byHand = useRef(false);

  useEffect(() => {
    const element = video.current;
    if (!element || !url || failed) return;
    element.muted = gif || !soundOn;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.5) return element.pause();
        setNear(true);
        if (byHand.current || (!gif && !display.get().autoplay)) return;
        if (!gif && playing && playing !== element) playing.pause();
        if (!gif) playing = element;
        void element.play().catch(() => {
          // Browsers refuse sound before the first click: play silently instead.
          element.muted = true;
          setMuted(true);
          void element.play().catch(() => undefined);
        });
      },
      { threshold: [0, 0.5] }
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.pause();
      if (playing === element) playing = null;
    };
  }, [url, gif, near, failed]);

  const toggleSound = (): void => {
    soundOn = muted;
    if (video.current) video.current.muted = !muted;
    setMuted(!muted);
  };
  const togglePlay = (): void => {
    const element = video.current;
    if (!element) return;
    byHand.current = !element.paused;
    if (element.paused) void element.play().catch(() => undefined);
    else element.pause();
  };

  if (url === null || failed)
    return (
      <div
        className={cn(
          'grid size-full place-items-center bg-black p-4 text-center text-[13px] text-white',
          className
        )}
      >
        The media could not be played.
      </div>
    );
  return (
    <div className={cn('group/video relative size-full bg-black', className)}>
      <video
        ref={video}
        src={near || controls ? url : undefined}
        poster={poster ? sizedImage(poster, 'medium') : undefined}
        loop={gif || !controls}
        muted={muted}
        playsInline
        disablePictureInPicture
        preload='none'
        aria-label={item.alt || (gif ? 'GIF' : 'Video')}
        className={cn('absolute inset-0 size-full', controls ? 'object-contain' : 'object-cover')}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onTimeUpdate={(event) => {
          const { currentTime, duration: length } = event.currentTarget;
          setTime((old) =>
            controls || Math.floor(old.at) !== Math.floor(currentTime)
              ? { at: currentTime, length: Number.isFinite(length) ? length : old.length }
              : old
          );
        }}
        onError={(event) => event.currentTarget.getAttribute('src') && setFailed(true)}
      />
      <button
        type='button'
        className='absolute inset-0 focus-visible:-outline-offset-4'
        aria-label={onOpen ? 'Open video' : paused ? 'Play' : 'Pause'}
        onClick={(event) => {
          event.stopPropagation();
          if (onOpen && !gif) onOpen();
          else togglePlay();
        }}
      />
      {paused && (near || !item.posterUrl) && (
        <span className='pointer-events-none absolute inset-0 grid place-items-center'>
          <span
            className={cn(
              'grid place-items-center rounded-full border-4 border-white bg-(--x-accent) text-white',
              compact ? 'size-10' : 'size-14'
            )}
          >
            <Icon name='play' size={compact ? 16 : 24} className='ml-0.5' />
          </span>
        </span>
      )}
      {gif ? (
        <span className='pointer-events-none absolute bottom-3 left-3 rounded-[4px] bg-black/77 px-1 text-[13px] font-bold text-white'>
          GIF
        </span>
      ) : controls ? (
        <div className='absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-4 pt-8 pb-3 text-[13px] text-white'>
          <button
            type='button'
            aria-label={paused ? 'Play' : 'Pause'}
            onClick={togglePlay}
            className='grid size-6 place-items-center'
          >
            {paused ? (
              <Icon name='play' size={18} />
            ) : (
              <svg viewBox='0 0 24 24' width={20} height={20} fill='currentColor' aria-hidden>
                <path d='M4 2h5v20H4V2zm11 0h5v20h-5V2z' />
              </svg>
            )}
          </button>
          <input
            type='range'
            aria-label='Seek'
            min={0}
            max={time.length || 1}
            step={0.05}
            value={Math.min(time.at, time.length || 1)}
            onChange={(event) => {
              if (video.current) video.current.currentTime = Number(event.target.value);
              setTime({ ...time, at: Number(event.target.value) });
            }}
            className='h-1 min-w-0 flex-1 cursor-pointer accent-white'
          />
          <span className='shrink-0 tabular-nums'>
            {clock(time.at)} / {clock(time.length)}
          </span>
          <button
            type='button'
            aria-label={muted ? 'Unmute' : 'Mute'}
            onClick={toggleSound}
            className='grid size-6 place-items-center'
          >
            <Icon name={muted ? 'soundOff' : 'sound'} />
          </button>
        </div>
      ) : (
        <>
          {time.length > 0 && (
            <span className='pointer-events-none absolute bottom-3 left-3 rounded-[4px] bg-black/77 px-1 text-[13px] text-white tabular-nums'>
              {clock(time.length - time.at)}
            </span>
          )}
          {!compact && (
            <button
              type='button'
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={(event) => {
                event.stopPropagation();
                toggleSound();
              }}
              className='absolute right-3 bottom-3 grid size-7 place-items-center rounded-full bg-black/77 text-white'
            >
              <Icon name={muted ? 'soundOff' : 'sound'} size={16} />
            </button>
          )}
        </>
      )}
    </div>
  );
}
