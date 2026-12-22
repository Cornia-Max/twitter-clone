import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { FileText, ImageOff, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { bytes, duration } from './format';
import { useMediaUrl } from './media-url';
import { extensionOf } from './mime';
import type { CSSProperties } from 'react';
import type { MediaItem } from '@/contracts/common';

export { useMediaUrl, parseVfsUrl, vfsUrl } from './media-url';

interface MediaProps {
  item: MediaItem;
  /** Sizes and shapes the picture itself; use `object-cover`/`object-contain` to choose the fit. */
  className?: string;
  style?: CSSProperties;
  /** Native controls on video. */
  controls?: boolean;
  /** Video plays muted while at least half of it is visible. On by default when there are no controls. */
  autoPlay?: boolean;
  loop?: boolean;
  /** Loads now instead of when scrolled near (above the fold, full-screen viewers). */
  eager?: boolean;
  onClick?: () => void;
}

function Missing({ item, className, style }: MediaProps): React.JSX.Element {
  return (
    <span
      role='img'
      aria-label={item.alt || 'Media could not be loaded'}
      className={cn('inline-grid min-h-20 min-w-20 place-items-center bg-neutral-500/15', className)}
      style={style}
    >
      <ImageOff size={22} strokeWidth={1.6} className='opacity-45' aria-hidden />
    </span>
  );
}

const ratio = (item: MediaItem): CSSProperties =>
  item.width && item.height ? { aspectRatio: `${item.width} / ${item.height}` } : {};

const isMovie = (item: MediaItem): boolean =>
  /^(mp4|m4v|webm|mov)$/.test(extensionOf(item.url.split(/[?#]/)[0])) || /^data:video/.test(item.url);

/** Any `MediaItem`: picture, drawing, video, GIF (file or silent looping video), sound, or a file chip. */
export function Media(props: MediaProps): React.JSX.Element {
  const { item } = props;
  if (item.kind === 'audio') return <AudioPlayer {...props} />;
  if (item.kind === 'file') return <FileChip {...props} />;
  if (item.kind === 'video' || (item.kind === 'gif' && isMovie(item))) return <Video {...props} />;
  return <Picture {...props} />;
}

function Picture(props: MediaProps): React.JSX.Element {
  const { item, className, style, eager, onClick } = props;
  const url = useMediaUrl(item.url);
  const [failed, setFailed] = useState<string>();
  if (url === null || (url && failed === url)) return <Missing {...props} />;
  if (!url)
    return (
      <span
        aria-hidden
        className={cn('inline-block bg-neutral-500/15', className)}
        style={{ ...ratio(item), ...style }}
      />
    );
  return (
    <img
      src={url}
      alt={item.alt ?? ''}
      width={item.width}
      height={item.height}
      loading={eager ? 'eager' : 'lazy'}
      decoding='async'
      draggable={false}
      referrerPolicy='no-referrer'
      className={className}
      style={style}
      onClick={onClick}
      onError={() => setFailed(url)}
    />
  );
}

function Video(props: MediaProps): React.JSX.Element {
  const { item, className, style, controls, loop, onClick } = props;
  const gif = item.kind === 'gif';
  const autoPlay = props.autoPlay ?? (gif || !controls);
  const video = useRef<HTMLVideoElement>(null);
  const url = useMediaUrl(item.url);
  const poster = useMediaUrl(item.posterUrl);
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    const element = video.current;
    if (!element || !autoPlay || !url) return;
    // React does not reflect `muted` in markup, and unmuted video is not allowed to start by itself.
    element.muted = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio >= 0.5) void element.play().catch(() => undefined);
        else element.pause();
      },
      { threshold: [0, 0.5] }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [autoPlay, url]);

  if (url === null || (url && failed === url)) return <Missing {...props} />;
  return (
    <video
      ref={video}
      src={url}
      poster={poster ?? undefined}
      controls={controls && !gif}
      controlsList='nodownload noremoteplayback'
      disablePictureInPicture
      loop={loop ?? gif}
      muted={autoPlay}
      playsInline
      preload='metadata'
      aria-label={item.alt || item.name || (gif ? 'GIF' : 'Video')}
      className={cn('bg-black', className)}
      style={{ ...ratio(item), ...style }}
      onClick={onClick}
      onError={() => url && setFailed(url)}
    />
  );
}

export function AudioPlayer({ item, className, style }: MediaProps): React.JSX.Element {
  const audio = useRef<HTMLAudioElement>(null);
  const url = useMediaUrl(item.url);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState((item.durationMs ?? 0) / 1000);
  const [failed, setFailed] = useState(false);
  const broken = url === null || failed;
  const button =
    'grid size-9 shrink-0 place-items-center rounded-full hover:bg-current/10 disabled:opacity-40';

  return (
    <div
      role='group'
      aria-label={item.name ?? item.alt ?? 'Audio'}
      className={cn(
        'flex w-80 max-w-full items-center gap-1.5 rounded-full bg-current/8 p-1.5 pr-2.5 text-sm',
        className
      )}
      style={style}
    >
      {url && (
        <audio
          ref={audio}
          src={url}
          muted={muted}
          preload='metadata'
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) =>
            Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)
          }
          onError={() => setFailed(true)}
        />
      )}
      <button
        type='button'
        className={button}
        disabled={!url || broken}
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() =>
          playing ? audio.current?.pause() : void audio.current?.play().catch(() => setFailed(true))
        }
      >
        {playing ? <Pause size={18} fill='currentColor' /> : <Play size={18} fill='currentColor' />}
      </button>
      {broken ? (
        <span className='flex-1 truncate opacity-60'>{item.name ?? 'Audio'} cannot be played</span>
      ) : (
        <>
          <input
            type='range'
            aria-label='Position'
            className='h-1 min-w-0 flex-1 cursor-pointer accent-current'
            min={0}
            max={length || 1}
            step={0.01}
            value={Math.min(at, length || 1)}
            onChange={(e) => {
              setAt(Number(e.target.value));
              if (audio.current) audio.current.currentTime = Number(e.target.value);
            }}
          />
          <span className='shrink-0 text-xs tabular-nums opacity-70'>
            {duration((playing || at ? at : length) * 1000, 'clock')}
          </span>
          <button
            type='button'
            className={cn(button, 'size-7!')}
            aria-label={muted ? 'Unmute' : 'Mute'}
            aria-pressed={muted}
            onClick={() => setMuted(!muted)}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </>
      )}
    </div>
  );
}

export function FileChip({ item, className, style, onClick }: MediaProps): React.JSX.Element {
  const name = item.name ?? decodeURIComponent(item.url.split(/[?#]/)[0].split('/').pop() || 'File');
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'inline-flex max-w-full items-center gap-3 rounded-lg border border-current/15 px-3 py-2 text-left text-sm',
        className
      )}
      style={style}
    >
      <FileText size={22} strokeWidth={1.6} className='shrink-0 opacity-60' aria-hidden />
      <span className='min-w-0'>
        <span className='block truncate font-medium'>{name}</span>
        <span className='block text-xs opacity-60'>
          {[extensionOf(name).toUpperCase(), item.sizeBytes !== undefined && bytes(item.sizeBytes)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
    </Tag>
  );
}
