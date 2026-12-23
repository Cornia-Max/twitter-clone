import { useRef, useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { IconBtn, TAP } from '../../shared/kit';

const sized = (url: string, height: number): string => `${url}=h${height}`;

/** The pictures of a store page in a strip; one touch shows them large. */
export function Pictures({ list, name }: { list: string[]; name: string }): React.JSX.Element | null {
  const [open, setOpen] = useState<number>();
  const [broken, setBroken] = useState<string[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const shown = list.filter((url) => !broken.includes(url));
  if (!shown.length) return null;
  const turn = (by: number): void => setOpen(((open ?? 0) + by + shown.length) % shown.length);
  return (
    <div className='relative pt-8 @3xl:pt-10'>
      <div
        ref={strip}
        className='flex snap-x scroll-px-6 gap-3 overflow-x-auto px-6 pb-1 [scrollbar-width:none] @3xl:scroll-px-18 @3xl:gap-4 @3xl:px-18'
      >
        {shown.map((url, i) => (
          <button
            key={url}
            type='button'
            aria-label={`Picture ${i + 1} of ${shown.length}`}
            onClick={() => setOpen(i)}
            className={cn('shrink-0 snap-start overflow-hidden rounded-lg', TAP)}
          >
            <img
              src={sized(url, 592)}
              alt=''
              loading='lazy'
              referrerPolicy='no-referrer'
              onError={() => setBroken((all) => [...all, url])}
              className='h-[204px] w-auto min-w-24 bg-(--high) @3xl:h-[296px]'
            />
          </button>
        ))}
      </div>
      {shown.length > 2 && (
        <IconBtn
          icon='chevron_right'
          label='More pictures'
          size={56}
          onClick={() =>
            strip.current?.scrollBy({ left: strip.current.clientWidth * 0.7, behavior: 'smooth' })
          }
          className='absolute! top-1/2 right-8 hidden! -translate-y-1/2 bg-(--page) shadow-lg @3xl:grid!'
        />
      )}
      <Dialog
        open={open !== undefined}
        onClose={() => setOpen(undefined)}
        label={`Pictures of ${name}`}
        placement='sheet'
        className='h-full w-full bg-black text-white'
      >
        {open !== undefined && (
          <div className='relative flex h-full flex-col'>
            <div className='flex h-14 shrink-0 items-center px-1'>
              <IconBtn icon='close' label='Close' onClick={() => setOpen(undefined)} />
              <span className='flex-1 text-center text-sm'>
                {open + 1} / {shown.length}
              </span>
              <span className='w-12' />
            </div>
            <img
              src={sized(shown[open % shown.length], 1800)}
              alt={`Picture ${open + 1} of ${name}`}
              referrerPolicy='no-referrer'
              className='min-h-0 flex-1 object-contain px-2'
            />
            <div className='flex h-16 shrink-0 items-center justify-center gap-10'>
              <IconBtn icon='chevron_left' label='Previous picture' onClick={() => turn(-1)} />
              <IconBtn icon='chevron_right' label='Next picture' onClick={() => turn(1)} />
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
