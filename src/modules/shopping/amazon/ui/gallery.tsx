import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { shortTitle } from '../engine/products';
import { shelves } from '../engine/state';
import css from './amazon.module.css';
import { Picture } from './kit';
import type { Product } from '../engine/types';

type View =
  | { kind: 'whole' }
  | { kind: 'close' }
  | { kind: 'facts'; facts: [string, string][] }
  | { kind: 'photo'; url: string; credit: string; source: string };

function Shot({ view, product, tiny }: { view: View; product: Product; tiny?: boolean }): React.JSX.Element {
  if (view.kind === 'photo')
    return (
      <span className='relative block size-full overflow-hidden'>
        <img
          src={view.url}
          alt={product.title}
          draggable={false}
          referrerPolicy='no-referrer'
          className='size-full object-contain'
        />
        {!tiny && (
          <span className='absolute right-1 bottom-1 max-w-[90%] truncate rounded bg-white/85 px-1.5 text-[10px] leading-4 text-[#565959]'>
            Photo: {view.credit}
          </span>
        )}
      </span>
    );
  if (view.kind === 'facts')
    return (
      <span className='relative flex size-full flex-col justify-end overflow-hidden bg-gradient-to-br from-[#eef3f6] to-[#d8e2e8]'>
        <span className={cn('absolute', tiny ? 'inset-0' : '-top-[6%] -right-[12%] size-[72%]')}>
          <Picture product={product} bare className='size-full' />
        </span>
        {!tiny && (
          <span className='relative grid grid-cols-2 gap-x-4 gap-y-3 p-[7%]'>
            {view.facts.map(([name, value]) => (
              <span key={name} className='min-w-0'>
                <b className={cn(css.display, 'line-clamp-2 text-[20px] leading-[22px]')}>{value}</b>
                <span className='block text-[12px] leading-4 text-[#454b4b]'>{name}</span>
              </span>
            ))}
          </span>
        )}
      </span>
    );
  return (
    <span className='block size-full overflow-hidden'>
      <Picture
        product={product}
        bare
        className={cn('size-full', view.kind === 'close' && 'origin-[35%_45%] scale-[2.1]')}
      />
    </span>
  );
}

const SHORT = /^.{1,30}$/;

function viewsOf(product: Product, photos: { url: string; credit: string; source: string }[]): View[] {
  const facts = product.specs.filter(([, value]) => SHORT.test(value)).slice(0, 4);
  const drawn = !!(product.look ?? product.svg);
  if (photos.length)
    return [
      ...photos.map((photo): View => ({ kind: 'photo', ...photo })),
      ...(facts.length >= 3 ? [{ kind: 'facts', facts } as const] : [])
    ];
  return [
    { kind: 'whole' },
    ...(drawn ? [{ kind: 'close' } as const] : []),
    ...(drawn && facts.length >= 3 ? [{ kind: 'facts', facts } as const] : [])
  ];
}

/** Pictures of the thing: ours, a close look, its numbers, and photos of exactly this thing when the archives have some. */
export function Gallery({ product, wide }: { product: Product; wide: boolean }): React.JSX.Element {
  const photos = shelves.use((s) => s.photos[product.id]);
  const views = useMemo(() => viewsOf(product, photos ?? []), [product, photos]);
  const [at, setAt] = useState(0);
  const [big, setBig] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAt(0);
    row.current?.scrollTo({ left: 0 });
  }, [product.id]);
  const view = views[Math.min(at, views.length - 1)];
  const step = (by: number): void => setAt((i) => (i + by + views.length) % views.length);

  return (
    <div className={cn(wide && 'flex gap-3')}>
      {wide && (
        <div className='flex w-[44px] shrink-0 flex-col gap-2.5'>
          {views.map((entry, i) => (
            <button
              key={i}
              type='button'
              aria-label={`Picture ${i + 1}`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onClick={() => setAt(i)}
              className={cn(
                'size-[44px] overflow-hidden rounded-lg border bg-white',
                i === at ? 'border-[#007185] shadow-[0_0_0_2px_#c8f3fa]' : 'border-[#a2a6ac]'
              )}
            >
              <Shot view={entry} product={product} tiny />
            </button>
          ))}
        </div>
      )}
      <div className='min-w-0 flex-1'>
        {wide ? (
          <button
            type='button'
            aria-label='See full view'
            onClick={() => setBig(true)}
            className='block aspect-square w-full cursor-zoom-in'
          >
            <Shot view={view} product={product} />
          </button>
        ) : (
          <>
            <div
              ref={row}
              onScroll={(event) =>
                setAt(
                  Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth))
                )
              }
              className={cn(
                'flex aspect-square max-h-[440px] w-full snap-x snap-mandatory overflow-x-auto',
                css.row
              )}
            >
              {views.map((entry, i) => (
                <button
                  key={i}
                  type='button'
                  aria-label={`Open picture ${i + 1}`}
                  onClick={() => setBig(true)}
                  className='h-full w-full shrink-0 snap-center'
                >
                  <Shot view={entry} product={product} />
                </button>
              ))}
            </div>
            <div className='mt-2 flex justify-center gap-1.5'>
              {views.map((_, i) => (
                <span
                  key={i}
                  className={cn(
                    'size-2 rounded-full border',
                    i === at ? 'border-[#007185] bg-[#007185]' : 'border-[#888c8c]'
                  )}
                />
              ))}
            </div>
          </>
        )}
        {wide && <p className='mt-1 text-center text-[13px] text-[#565959]'>Click to see full view</p>}
      </div>
      <Dialog
        open={big}
        onClose={() => setBig(false)}
        label={shortTitle(product.title)}
        fullScreenOnNarrow
        className={cn(css.root, 'flex h-[min(760px,92cqh)] w-[min(1100px,96cqw)] flex-col rounded-lg')}
      >
        <div className='flex items-center justify-between px-4 py-2.5'>
          <b className='truncate'>{shortTitle(product.title, 80)}</b>
          <button
            type='button'
            aria-label='Close'
            onClick={() => setBig(false)}
            className='grid size-9 place-items-center'
          >
            <X size={22} />
          </button>
        </div>
        <div className='relative min-h-0 flex-1 px-12 pb-4'>
          <Shot view={view} product={product} />
          {views.length > 1 &&
            ([-1, 1] as const).map((by) => (
              <button
                key={by}
                type='button'
                aria-label={by < 0 ? 'Previous picture' : 'Next picture'}
                onClick={() => step(by)}
                className={cn(
                  'absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center',
                  by < 0 ? 'left-0' : 'right-0'
                )}
              >
                {by < 0 ? <ChevronLeft size={30} /> : <ChevronRight size={30} />}
              </button>
            ))}
        </div>
        {view.kind === 'photo' && (
          <p className='px-4 pb-3 text-center text-[12px] text-[#565959]'>Photo: {view.credit}</p>
        )}
      </Dialog>
    </div>
  );
}
