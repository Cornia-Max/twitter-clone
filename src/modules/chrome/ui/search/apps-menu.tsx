import { useState } from 'react';
import { BrandLogo } from '@/ui/brand-logo';
import { Popover } from '@/ui/popover';
import { Icon } from '../icon';

const APPS: [name: string, brand: string, url: string][] = [
  ['Search', 'google', 'https://www.google.com/'],
  ['Gmail', 'gmail', 'https://mail.google.com/'],
  ['News', 'news', 'https://news.google.com/'],
  ['Calendar', 'calendar', 'https://calendar.google.com/'],
  ['Drive', 'drive', 'https://drive.google.com/'],
  ['Photos', 'photos', 'https://photos.google.com/'],
  ['Maps', 'maps', 'https://www.google.com/maps'],
  ['YouTube', 'youtube', 'https://www.youtube.com/'],
  ['Play', 'play', 'https://play.google.com/']
];

/** The nine dots. */
export function AppsMenu({ onOpen }: { onOpen: (url: string) => void }): React.JSX.Element {
  const [anchor, setAnchor] = useState<Element | null>(null);
  return (
    <>
      <button
        aria-label='Google apps'
        aria-expanded={!!anchor}
        onClick={(event) => setAnchor(event.currentTarget)}
        className='grid size-10 place-items-center rounded-full text-[#5f6368] hover:bg-black/6 dark:text-[#c4c7c5] dark:hover:bg-white/10'
      >
        <Icon name='apps' size={24} />
      </button>
      <Popover
        open={!!anchor}
        anchor={anchor}
        onClose={() => setAnchor(null)}
        align='end'
        label='Google apps'
        className='rounded-[28px] bg-[#e9eef6] p-2.5 font-google shadow-[0_4px_16px_rgb(0_0_0/0.24)] dark:bg-[#282a2d]'
      >
        <div className='grid w-[290px] grid-cols-3 rounded-[20px] bg-white p-2 dark:bg-[#1f1f1f]'>
          {APPS.map(([name, brand, url]) => (
            <button
              key={name}
              onClick={() => {
                setAnchor(null);
                onOpen(url);
              }}
              className='flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-[13px] text-[#1f1f1f] hover:bg-[#e8f0fe] dark:text-[#e3e3e3] dark:hover:bg-white/8'
            >
              <BrandLogo brand={brand} size={40} />
              {name}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}
