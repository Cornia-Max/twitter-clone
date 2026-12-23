import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { useSize } from '@/ui/gestures';
import { os } from '@/os/api';
import { calm, FOCUS } from './look';
import { BusinessCard, CertificateCard, ProfileCard } from './paper';
import type { Kind } from '../engine/state';
import type { Face } from './paper';
import type { Sheet } from '@/world/companies';

const SIGHTS = ['Business card', 'On X', 'Certificate'] as const;

/** The company as it will lie on a table, before it exists. Swipe through it, or tap what you want to see. */
export function Stage({
  face,
  kind,
  country,
  signature,
  strokes,
  handle,
  className
}: {
  face: Face;
  kind: Kind;
  country?: Sheet;
  signature: string;
  strokes: string | null;
  handle: string;
  className?: string;
}): React.JSX.Element {
  const track = useRef<HTMLDivElement>(null);
  const { width } = useSize(track);
  const { dark } = os.use((s) => ({ dark: s.theme === 'dark' }));
  const [at, setAt] = useState(0);
  const [today] = useState(() => clock.now());
  const card = Math.min(330, width * 0.76);
  const show = (index: number): void =>
    track.current?.scrollTo({ left: index * width, behavior: calm() ? 'auto' : 'smooth' });
  // Turning the phone must not leave two things half in sight.
  useEffect(() => {
    if (track.current) track.current.scrollLeft = at * width;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the width changes
  }, [width]);
  return (
    <section aria-label='How it will look' className={cn('flex flex-col', className)}>
      <div
        ref={track}
        onScroll={({ currentTarget }) => width && setAt(Math.round(currentTarget.scrollLeft / width))}
        className='no-scrollbar flex h-[256px] snap-x snap-mandatory overflow-x-auto overflow-y-hidden @3xl/company:h-auto @3xl/company:flex-1'
      >
        {width > 0 &&
          SIGHTS.map((sight, index) => (
            <div
              key={sight}
              aria-hidden={at !== index}
              className='grid w-full shrink-0 snap-center place-items-center pb-5'
            >
              {index === 0 && <BusinessCard face={face} width={card} />}
              {index === 1 && <ProfileCard face={face} width={card * 0.98} handle={handle} dark={dark} />}
              {index === 2 && (
                <CertificateCard
                  face={face}
                  width={Math.min(card, 246)}
                  kind={kind}
                  country={country}
                  at={today}
                  signature={signature}
                  strokes={strokes}
                />
              )}
            </div>
          ))}
      </div>
      <div className='relative -mt-5 flex justify-center gap-1 pb-3'>
        {SIGHTS.map((sight, index) => (
          <button
            key={sight}
            type='button'
            aria-pressed={at === index}
            onClick={() => show(index)}
            className={cn(
              'h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors',
              FOCUS,
              at === index ? 'bg-black/8 dark:bg-white/14' : 'opacity-65'
            )}
          >
            {sight}
          </button>
        ))}
      </div>
    </section>
  );
}
