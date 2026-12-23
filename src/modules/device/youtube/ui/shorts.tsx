import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { isOnline, os } from '@/os/api';
import { mirror } from '@/mirror';
import { Avatar } from '@/ui/avatar';
import { Empty, Icon, TAP } from '../../shared/kit';
import { talk, videoRef } from '../talk';
import { countVideo, noteWatched, short, toggleIn, youtube } from '../videos';
import { Comments } from './comments';
import type { ComponentType } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Video } from '../videos';

const HOST = 'https://www.youtube-nocookie.com';

/** Shown to somebody who follows nobody yet: large channels that put a Short online nearly every day. */
const EVERYBODYS = ['/@NASA', '/@NatGeo', '/@NBA', '/@TED', '/@MrBeast', '/@Tasty'];
const AT_ONCE = 4;

export const ShortsMark = ({ on, size = 24 }: { on?: boolean; size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} aria-hidden className='shrink-0'>
    <path
      d='M14.2 2.7 6.9 6.6a4.2 4.2 0 0 0 .3 7.6l.8.3-1.1.6a4.2 4.2 0 0 0 3.9 7.4l7.3-3.9a4.2 4.2 0 0 0-.3-7.6l-.8-.3 1.1-.6a4.2 4.2 0 0 0-3.9-7.4Z'
      fill={on ? 'currentColor' : 'none'}
      stroke='currentColor'
      strokeWidth='1.7'
      strokeLinejoin='round'
    />
    <path d='m10.2 9.2 4.9 2.8-4.9 2.8Z' fill={on ? 'var(--page)' : 'currentColor'} />
  </svg>
);

/** One from each channel in turn. Kept while the app is open, so that the row does not start again after a look elsewhere. */
let row: Video[] = [];
let place = 0;

async function gather(): Promise<Video[] | null> {
  const s = youtube.get();
  const mine = [
    ...s.channels.map(({ path }) => path),
    ...s.history.slice(0, 20).flatMap(({ id }) => s.videos[id]?.channelPath || [])
  ];
  const paths = [...new Set([...mine, ...EVERYBODYS])].slice(0, AT_ONCE);
  const lists = await Promise.all(
    paths.map(async (path) => {
      const [about, shorts] = await Promise.all([
        s.about[path] ?? mirror.youtubeChannel(path).catch(() => null),
        mirror.youtubeShorts(path).catch(() => [])
      ]);
      return shorts.map((one): Video => ({
        ...one,
        channel: about?.name ?? path.replace(/^\/@?/, ''),
        channelPath: path,
        text: ''
      }));
    })
  );
  const out: Video[] = [];
  for (let i = 0; i < 12; i++) for (const list of lists) if (list[i]) out.push(list[i]);
  return out.length ? out : null;
}

export function Shorts({
  go,
  share,
  Subscribe
}: {
  go: SurfaceProps['navigate'];
  share: (video: Video) => void;
  Subscribe: ComponentType<{ path: string; name: string }>;
}): React.JSX.Element {
  const [list, setList] = useState<Video[] | null | undefined>(row.length ? row : undefined);
  const [at, setAt] = useState(place);
  const [muted, setMuted] = useState(false);
  const [talking, setTalking] = useState<Video>();
  const box = useRef<HTMLDivElement>(null);
  const online = os.use(isOnline);
  useEffect(() => {
    if (row.length || !online) return;
    let gone = false;
    void gather().then((found) => {
      row = found ?? [];
      if (!gone) setList(found);
    });
    return () => void (gone = true);
  }, [online]);
  useEffect(() => {
    // Back to the one that was on, without the eye seeing the way there.
    if (list && box.current && place) box.current.scrollTop = place * box.current.clientHeight;
  }, [list]);

  if (!online || list === null)
    return (
      <Empty icon='cloud_off' title={online ? 'Shorts are not loading' : 'Connect to the internet'}>
        {online ? 'YouTube did not answer. Try again in a moment.' : 'You’re offline. Check your connection.'}
      </Empty>
    );
  if (!list)
    return (
      <div role='status' aria-label='Loading' className='grid h-full place-items-center bg-black'>
        <span className='size-8 animate-spin rounded-full border-3 border-white/25 border-t-white' />
      </div>
    );
  return (
    <div className='relative h-full bg-black text-white'>
      <div
        ref={box}
        className='h-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]'
        onScroll={({ currentTarget: { scrollTop, clientHeight } }) => {
          const now = Math.round(scrollTop / clientHeight);
          if (now === at) return;
          place = now;
          setAt(now);
        }}
      >
        {list.map((video, i) => (
          <article
            key={video.id}
            aria-label={video.title}
            className='relative mx-auto flex h-full max-w-[calc(100cqh*9/16)] snap-start snap-always items-center justify-center overflow-hidden bg-black'
          >
            {Math.abs(i - at) < 2 && (
              <One
                video={video}
                on={i === at}
                muted={muted}
                onMute={() => setMuted(!muted)}
                onTalk={() => setTalking(video)}
                onShare={() => share(video)}
                go={go}
                Subscribe={Subscribe}
              />
            )}
          </article>
        ))}
      </div>
      {talking && (
        <div className='absolute inset-x-0 bottom-0 z-10 mx-auto flex h-[68%] max-w-[640px] flex-col overflow-hidden rounded-t-2xl bg-(--page) text-(--text)'>
          <Comments
            room={videoRef(talking.id)}
            channel={talking.channel}
            original={`https://www.youtube.com/shorts/${talking.id}`}
            onClose={() => setTalking(undefined)}
          />
        </div>
      )}
    </div>
  );
}

function One({
  video,
  on,
  muted,
  onMute,
  onTalk,
  onShare,
  go,
  Subscribe
}: {
  video: Video;
  on: boolean;
  muted: boolean;
  onMute: () => void;
  onTalk: () => void;
  onShare: () => void;
  go: SurfaceProps['navigate'];
  Subscribe: ComponentType<{ path: string; name: string }>;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  const { id, channelPath: path } = video;
  const [playing, setPlaying] = useState(true);
  const inFront = os.use((s) => !s.tasks.some((task) => task.appId === 'youtube') || s.front === 'youtube');
  const known = youtube.use((s) => s.videos[id]);
  const picture = youtube.use((s) => s.about[path]?.picture);
  const liked = youtube.use((s) => s.liked.includes(id));
  const disliked = youtube.use((s) => s.disliked.includes(id));
  const said = talk.use((s) => s.byRef[videoRef(id)]?.comments.length ?? 0);
  const tell = (func: string): void =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), HOST);

  useEffect(() => {
    if (!on) return;
    youtube.set((s) => void (s.videos[id] = { ...video, ...s.videos[id] }));
    noteWatched(id);
    void countVideo(id);
    // Paused and swiped away: it runs again when one comes back to it.
    return () => setPlaying(true);
  }, [on, id, video]);
  useEffect(() => tell(muted ? 'mute' : 'unMute'), [muted]);
  useEffect(() => tell(playing && inFront ? 'playVideo' : 'pauseVideo'), [playing, inFront]);

  const act = (
    icon: React.ReactNode,
    words: string,
    label: string,
    run: () => void,
    pressed?: boolean
  ): React.JSX.Element => (
    <button
      type='button'
      aria-label={label}
      aria-pressed={pressed}
      onClick={run}
      className='flex w-14 flex-col items-center gap-0.5 text-xs font-medium drop-shadow'
    >
      <span className={cn('grid size-11 place-items-center rounded-full bg-black/25', TAP)}>{icon}</span>
      {words}
    </button>
  );
  return (
    <>
      <img
        src={`https://i.ytimg.com/vi/${id}/frame0.jpg`}
        alt=''
        className='absolute inset-0 size-full object-cover'
      />
      {on && (
        <iframe
          ref={frame}
          src={`${HOST}/embed/${id}?${new URLSearchParams({ autoplay: '1', playsinline: '1', controls: '0', loop: '1', playlist: id, rel: '0', enablejsapi: '1', ...(muted && { mute: '1' }), origin: location.origin })}`}
          title={video.title}
          allow='autoplay; encrypted-media; picture-in-picture'
          referrerPolicy='strict-origin-when-cross-origin'
          className='absolute inset-0 size-full border-0'
        />
      )}
      {/* Over the player: it would keep the swipe to the next one for itself. */}
      <button
        type='button'
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => setPlaying(!playing)}
        className='absolute inset-0 grid place-items-center outline-none'
      >
        {!playing && (
          <span className='grid size-16 place-items-center rounded-full bg-black/50'>
            <Icon name='play_arrow_fill' size={36} />
          </span>
        )}
      </button>
      <button
        type='button'
        aria-label={muted ? 'Unmute' : 'Mute'}
        onClick={onMute}
        className='absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-black/40'
      >
        <Icon name={muted ? 'volume_off' : 'volume_up'} />
      </button>
      <div className='pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 bg-linear-to-t from-black/70 to-transparent px-3 pt-24 pb-4'>
        <div className='pointer-events-auto min-w-0 flex-1'>
          <div className='flex items-center gap-2'>
            <button type='button' onClick={() => go(path)} className='flex min-w-0 items-center gap-2'>
              <Avatar name={video.channel} src={picture} size={32} />
              <span className='truncate text-sm font-medium'>{video.channel}</span>
            </button>
            <Subscribe path={path} name={video.channel} />
          </div>
          <p className='line-clamp-2 pt-2.5 text-sm leading-5'>{video.title}</p>
          {video.views && <p className='pt-0.5 text-xs text-white/80'>{video.views} views</p>}
        </div>
        <div className='pointer-events-auto flex flex-col items-center gap-3'>
          {act(
            <Icon name={liked ? 'thumb_up_fill' : 'thumb_up'} />,
            known?.counts?.likes ? short(known.counts.likes + (liked ? 1 : 0)) : 'Like',
            'Like',
            () => toggleIn('liked', id),
            liked
          )}
          {act(
            <Icon name={disliked ? 'thumb_down_fill' : 'thumb_down'} />,
            'Dislike',
            'Dislike',
            () => toggleIn('disliked', id),
            disliked
          )}
          {act(<Icon name='chat_bubble' />, said ? short(said) : 'Comments', 'Comments', onTalk)}
          {act(<Icon name='share' />, 'Share', 'Share', onShare)}
        </div>
      </div>
    </>
  );
}
