import { useState } from 'react';
import cn from 'clsx';
import { mirror } from '@/mirror';
import { share, toast } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { useMediaUrl } from '@/ui/media';
import { Menu } from '@/ui/menu';
import { library, openTab } from '../../engine/browser';
import { badge, outletOnHost } from '../../press/outlets';
import { Icon } from '../icon';
import { copyLink } from './actions';

export interface Story {
  id: string;
  title: string;
  url: string;
  source: string;
  domain?: string;
  at: number;
  imageUrl?: string;
  snippet?: string;
}

export const sourceIcon = (story: Pick<Story, 'domain'>): string | undefined => {
  const outlet = story.domain ? outletOnHost(story.domain) : undefined;
  return outlet ? badge(outlet) : story.domain ? mirror.faviconUrl(story.domain, 32) : undefined;
};

/** A picture that goes away when it cannot be loaded. */
export function StoryPicture({
  url,
  className
}: {
  url?: string;
  className?: string;
}): React.JSX.Element | null {
  const src = useMediaUrl(url ?? '');
  const [broken, setBroken] = useState('');
  if (!src || broken === src) return null;
  return (
    <img
      src={src}
      alt=''
      loading='lazy'
      referrerPolicy='no-referrer'
      onError={() => setBroken(src)}
      className={cn('bg-black/5 object-cover dark:bg-white/5', className)}
    />
  );
}

export function StoryMenu({ story, size = 20 }: { story: Story; size?: number }): React.JSX.Element {
  const { liked } = library.use((s) => ({ liked: s.likedStories.includes(story.id) }));
  return (
    <Menu
      align='end'
      label={`Options for ${story.title}`}
      trigger={
        <button
          aria-label='More options'
          className='grid size-9 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10'
        >
          <Icon name='more_vert' size={size} />
        </button>
      }
      items={[
        {
          label: 'Open in new tab',
          icon: <Icon name='add' size={20} />,
          onSelect: () => void openTab(story.url, { background: true })
        },
        {
          label: 'Copy link',
          icon: <Icon name='link' size={20} />,
          onSelect: () => void copyLink(story.url)
        },
        'divider',
        {
          label: liked ? 'Remove like' : 'More like this',
          icon: <Icon name={liked ? 'thumb_up_fill' : 'thumb_up'} size={20} />,
          onSelect: () =>
            library.set((s) => {
              s.likedStories = liked
                ? s.likedStories.filter((id) => id !== story.id)
                : [...s.likedStories, story.id];
            })
        },
        {
          label: 'Hide this story',
          icon: <Icon name='visibility_off' size={20} />,
          onSelect: () => {
            library.set((s) => void s.hiddenStories.push(story.id));
            toast('Story hidden', {
              label: 'Undo',
              run: () =>
                library.set((s) => void (s.hiddenStories = s.hiddenStories.filter((id) => id !== story.id)))
            });
          }
        },
        {
          label: `Don’t show stories from ${story.source}`,
          icon: <Icon name='block' size={20} />,
          onSelect: () => {
            library.set((s) => void s.hiddenSources.push(story.source));
            toast(`No more stories from ${story.source}`, {
              label: 'Undo',
              run: () =>
                library.set(
                  (s) => void (s.hiddenSources = s.hiddenSources.filter((one) => one !== story.source))
                )
            });
          }
        }
      ]}
    />
  );
}

const Source = ({ story }: { story: Story }): React.JSX.Element => {
  const icon = sourceIcon(story);
  return (
    <span className='flex min-w-0 flex-1 items-center gap-2 text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
      {icon && <img src={icon} alt='' className='size-4 shrink-0 rounded-[3px]' />}
      <span className='truncate'>{story.source}</span>
      <span className='shrink-0'>· {timeAgo(story.at)}</span>
    </span>
  );
};

/** One story of the Discover feed: big with its picture on top, or small with the picture beside it. */
export function StoryCard({
  story,
  big,
  onOpen
}: {
  story: Story;
  big?: boolean;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <article className='overflow-hidden rounded-2xl bg-[#f6f8fc] text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'>
      <button onClick={onOpen} className='block w-full text-left'>
        {big && <StoryPicture url={story.imageUrl} className='aspect-[16/9] w-full' />}
        <span className='flex gap-3 px-4 pt-3.5'>
          <span className='line-clamp-4 min-w-0 flex-1 text-[17px] leading-[23px]'>{story.title}</span>
          {!big && <StoryPicture url={story.imageUrl} className='size-[88px] shrink-0 rounded-xl' />}
        </span>
      </button>
      <div className='flex items-center py-1 pr-1.5 pl-4'>
        <Source story={story} />
        <button
          aria-label='Share'
          onClick={() => void share({ url: story.url, title: story.title, text: story.title })}
          className='grid size-9 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10'
        >
          <Icon name='share' size={19} />
        </button>
        <StoryMenu story={story} />
      </div>
    </article>
  );
}
