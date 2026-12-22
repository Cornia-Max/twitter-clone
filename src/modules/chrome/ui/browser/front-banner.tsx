import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useMediaUrl } from '@/ui/media-url';
import { Changed } from '@/ui/live-page/changed';
import { useSite } from '@/world/sites';
import type { SiteChange } from '@/contracts/sites';

/**
 * What an organisation put on a front page that the phone draws itself: the line above it, with the mark of whoever it
 * is about, and the same small print every changed page carries.
 */
export function FrontBanner({
  url,
  onNavigate,
  children
}: {
  url: string;
  onNavigate: (url: string) => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { changes } = useSite(url);
  const [untouched, setUntouched] = useState(false);
  const shown = changes.filter(({ banner }) => banner);
  const latest = shown.at(-1);
  return (
    <div className='flex h-full flex-col'>
      {latest?.banner && !untouched && <Line banner={latest.banner} onNavigate={onNavigate} />}
      <div className='relative min-h-0 flex-1'>
        {children}
        {latest && (
          <Changed
            kind='changed'
            url={url}
            changes={shown}
            untouched={untouched}
            onToggle={setUntouched}
            onNavigate={onNavigate}
          />
        )}
      </div>
    </div>
  );
}

function Line({
  banner,
  onNavigate
}: {
  banner: NonNullable<SiteChange['banner']>;
  onNavigate: (url: string) => void;
}): React.JSX.Element {
  const picture = useMediaUrl(banner.image?.url);
  return (
    <button
      type='button'
      onClick={() => onNavigate(banner.url)}
      className='flex min-h-14 w-full shrink-0 items-center gap-3 border-b border-black/10 bg-white px-4 py-2.5 text-left font-google text-[14px] leading-[19px] text-[#1f1f1f] hover:bg-[#f7f8f9] dark:border-white/10 dark:bg-[#17181b] dark:text-[#e8eaed] dark:hover:bg-[#1f2024]'
    >
      {picture && (
        <img
          src={picture}
          alt={banner.image?.alt ?? ''}
          className='h-8 max-w-28 shrink-0 rounded-[4px] bg-white object-contain p-0.5'
        />
      )}
      <span className='line-clamp-2 min-w-0 flex-1 font-medium'>{banner.text}</span>
      <ChevronRight aria-hidden className='size-4 shrink-0 opacity-50' />
    </button>
  );
}
