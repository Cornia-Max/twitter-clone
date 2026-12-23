import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, useNow } from '@/kernel/clock';
import { os } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { timeAgo } from '@/ui/format';
import { Empty, Icon, IconBtn, Sheet, TAP } from '../../shared/kit';
import { countChannel, newsOf, youtube } from '../videos';
import type { SurfaceProps } from '@/contracts/module';

const LATELY = 14 * DAY;

/** The bell, with the number of videos that came since the page behind it was last open. */
export function BellButton({ go }: { go: SurfaceProps['navigate'] }): React.JSX.Element {
  const fresh = youtube.use(
    (s) =>
      newsOf(s).filter(({ publishedAt }) => publishedAt > Math.max(s.newsAt ?? 0, clock.now() - LATELY))
        .length
  );
  return (
    <span className='relative'>
      <IconBtn icon='notifications' label='Notifications' onClick={() => go('/feed/notifications')} />
      {fresh > 0 && (
        <span className='pointer-events-none absolute top-1 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#CC0000] px-1 text-[10px] leading-none font-medium text-white'>
          {fresh > 9 ? '9+' : fresh}
        </span>
      )}
    </span>
  );
}

export function Notifications({ go }: { go: SurfaceProps['navigate'] }): React.JSX.Element {
  const news = youtube.use(newsOf);
  const { channels, about } = youtube.use((s) => ({ channels: s.channels, about: s.about }));
  const now = useNow(60_000);
  const [since] = useState(() => youtube.get().newsAt ?? 0);
  useEffect(() => {
    youtube.set((s) => void (s.newsAt = clock.now()));
    for (const { path } of youtube.get().channels.slice(0, 12)) void countChannel(path);
  }, []);
  if (!channels.length || !news.length)
    return (
      <Empty icon='notifications' title='Your notifications live here'>
        Subscribe to your favorite channels to get notified about their latest videos.
      </Empty>
    );
  return (
    <div className='thin-scrollbar h-full overflow-y-auto'>
      <h1 className='px-4 pt-2 pb-1 text-xl font-bold @3xl:px-6'>Notifications</h1>
      <ul>
        {news.map((video) => (
          <li key={video.id}>
            <button
              type='button'
              onClick={() => go(`/watch?v=${video.id}`)}
              className={cn(
                'flex w-full items-start gap-3 px-4 py-3 text-left @3xl:px-6',
                video.publishedAt > since && 'bg-[#065FD4]/8 dark:bg-[#3EA6FF]/10',
                TAP
              )}
            >
              <Avatar name={video.channel} src={about[video.channelPath]?.picture} size={48} />
              <span className='min-w-0 flex-1'>
                <span className='line-clamp-3 text-sm leading-5'>
                  {video.channel} uploaded: {video.title}
                </span>
                <span className='text-xs text-(--sub)'>
                  {timeAgo(video.publishedAt, { now, style: 'long' })}
                </span>
              </span>
              <img
                src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                alt=''
                loading='lazy'
                className='aspect-video w-24 rounded-md object-cover'
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Looks for a television like the real button does; there is none in this world to be found. */
export function CastButton(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const wifi = os.use((s) => s.quick.wifi);
  return (
    <>
      <IconBtn icon='cast' label='Cast' onClick={() => setOpen(true)} className='@3xl:hidden' />
      <Sheet open={open} onClose={() => setOpen(false)} label='Select a device'>
        <div className='px-6 pt-2 pb-4'>
          <h2 className='text-lg font-bold'>Select a device</h2>
          <p className='flex items-center gap-4 pt-5 text-[15px]'>
            <Icon name='smartphone' /> This phone
            <Icon name='check' className='ml-auto text-(--primary)' />
          </p>
          <p className='pt-5 text-sm leading-5 text-(--sub)'>
            {wifi
              ? 'No TV or speaker found. Your phone looks for devices on the Wi-Fi network it is connected to.'
              : 'Connect to Wi-Fi to find TVs and speakers near you.'}
          </p>
        </div>
      </Sheet>
    </>
  );
}
