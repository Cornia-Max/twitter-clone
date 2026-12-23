import { useEffect, useEffectEvent, useRef } from 'react';
import { os } from '@/os/api';
import { youtube } from '../videos';

const HOST = 'https://www.youtube-nocookie.com';

export type Stuck = 'slow' | 'refused' | undefined;

/** YouTube's own player. It tells how far it is, so that the video goes on there next time. */
export function Player({
  id,
  title,
  start,
  onEnd,
  onStuck
}: {
  id: string;
  title: string;
  start?: number;
  onEnd: () => void;
  /** YouTube has not started within a quarter of a minute, or says that it will not; undefined once it does. */
  onStuck: (stuck: Stuck) => void;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  const inFront = os.use(
    (s) => !s.tasks.some((task) => task.appId === 'youtube') || s.front === 'youtube' || s.front === 'chrome'
  );
  const ended = useEffectEvent(onEnd);
  const stuck = useEffectEvent(onStuck);
  const from = useRef(start ?? 0);
  const tell = (message: object): void =>
    frame.current?.contentWindow?.postMessage(JSON.stringify(message), HOST);

  useEffect(() => {
    const saved = youtube.get().progress[id];
    let last = -10;
    let over = false;
    let alive = false;
    const wait = setTimeout(() => stuck('slow'), 15_000);
    const hear = ({ source, data, origin }: MessageEvent): void => {
      if (source !== frame.current?.contentWindow || origin !== HOST || typeof data !== 'string') return;
      let event: string | undefined;
      let info: { currentTime?: number; duration?: number; playerState?: number } | undefined;
      try {
        ({ event, info } = JSON.parse(data) as { event?: string; info?: typeof info });
      } catch {
        return;
      }
      // Deleted, blocked where the player is, or its owner does not want it on other pages.
      if (event === 'onError') {
        clearTimeout(wait);
        alive = true;
        return stuck('refused');
      }
      if (!info || typeof info !== 'object') return;
      if (info.duration && !alive) {
        alive = true;
        clearTimeout(wait);
        stuck(undefined);
      }
      if (info.playerState === 0 && !over) {
        over = true;
        youtube.set((s) => void (s.progress[id] = { at: 0, of: s.progress[id]?.of ?? saved?.of ?? 0 }));
        ended();
      }
      const { currentTime, duration } = info;
      if (over || currentTime === undefined || Math.abs(currentTime - last) < 5) return;
      last = currentTime;
      youtube.set((s) => {
        const of = duration || s.progress[id]?.of || 0;
        s.progress[id] = { at: of && currentTime > of - 8 ? 0 : currentTime, of };
      });
    };
    window.addEventListener('message', hear);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('message', hear);
    };
  }, [id]);

  // As on a phone without Premium: another app in front pauses the video.
  useEffect(() => {
    if (!inFront) tell({ event: 'command', func: 'pauseVideo', args: [] });
  }, [inFront]);

  const options = new URLSearchParams({
    autoplay: '1',
    playsinline: '1',
    rel: '0',
    enablejsapi: '1',
    origin: typeof location === 'undefined' ? '' : location.origin,
    ...(from.current > 3 && { start: String(Math.floor(from.current)) })
  });
  return (
    <iframe
      ref={frame}
      key={id}
      src={`${HOST}/embed/${id}?${options}`}
      title={title || 'YouTube video'}
      allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen'
      // The player refuses pages that do not say who they are (error 153).
      referrerPolicy='strict-origin-when-cross-origin'
      onLoad={() => {
        tell({ event: 'listening', id, channel: 'widget' });
        tell({ event: 'command', func: 'addEventListener', args: ['onError'] });
      }}
      className='absolute inset-0 size-full border-0'
    />
  );
}
