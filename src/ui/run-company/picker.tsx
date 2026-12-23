import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Search, X } from 'lucide-react';
import { Spinner } from '@/ui/spinner';
import { getActor } from '@/world/actors';
import { employerActor, SHELVES } from '@/world/employers';
import { far, near, plainName as plain } from '@/world/find-company';
import { CompanyLogo } from './logo';
import type { Hit } from '@/world/find-company';
import type { Id } from '@/contracts/common';

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-current';
const SOFT = 'text-[#5a616d] dark:text-[#a2a9b5]';

/** A wall of names one could run, and a search for every other one. */
export function CompanyPicker({ onPick }: { onPick: (id: Id) => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ for: string; hits: Hit[] }>({ for: '', hits: [] });
  const [busy, setBusy] = useState('');
  const [trouble, setTrouble] = useState('');
  const words = query.trim();

  useEffect(() => {
    if (words.length < 2) return;
    let late = false;
    const timer = setTimeout(() => {
      void far(words)
        .catch(() => [])
        .then((hits) => late || setFound({ for: words, hits }));
    }, 450);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [words]);

  const close = near(words);
  const settled = found.for === words;
  const hits = [
    ...close,
    ...(settled ? found.hits : []).filter(
      (hit) => !close.some((one) => plain(one.name) === plain(hit.name) || one.domain === hit.key)
    )
  ];

  async function choose(hit: Hit): Promise<void> {
    setBusy(hit.key);
    setTrouble('');
    const id = await Promise.resolve(hit.pick()).catch(() => null);
    setBusy('');
    const actor = id ? getActor(id) : undefined;
    if (actor?.kind === 'org') onPick(actor.id);
    else setTrouble(`Nothing reliable was found about ${hit.name}. Try the address of its website.`);
  }

  return (
    <div>
      <div className='relative'>
        <Search size={20} aria-hidden className={cn('absolute top-1/2 left-4 -translate-y-1/2', SOFT)} />
        <input
          type='search'
          aria-label='Search any company'
          placeholder='Any company, club or website'
          value={query}
          autoComplete='off'
          autoCorrect='off'
          spellCheck={false}
          enterKeyHint='search'
          onChange={(event) => {
            setQuery(event.target.value);
            setTrouble('');
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (hits[0] && !busy) void choose(hits[0]);
          }}
          className={cn(
            'h-14 w-full appearance-none rounded-[20px] bg-black/6 pr-12 pl-12 text-[16px] placeholder:text-[#5f6672] dark:bg-white/10 dark:placeholder:text-[#a2a9b5] [&::-webkit-search-cancel-button]:hidden',
            FOCUS
          )}
        />
        {query && (
          <button
            type='button'
            aria-label='Clear'
            onClick={() => setQuery('')}
            className={cn('absolute top-1 right-1 grid size-12 place-items-center rounded-full', FOCUS)}
          >
            <X size={20} aria-hidden />
          </button>
        )}
      </div>
      {trouble && (
        <p role='alert' className='mt-3 px-1 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      {words ? (
        <ul className='mt-3' aria-busy={!settled && words.length > 1}>
          {hits.map((hit) => (
            <li key={hit.key}>
              <button
                type='button'
                disabled={!!busy}
                onClick={() => void choose(hit)}
                className={cn(
                  'flex min-h-16 w-full items-center gap-4 rounded-[18px] px-2 py-2 text-left active:bg-black/5 dark:active:bg-white/8',
                  FOCUS
                )}
              >
                <CompanyLogo name={hit.name} domain={hit.domain} size={46} />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-[17px] font-medium'>{hit.name}</span>
                  <span className={cn('line-clamp-2 text-[14px] leading-5 first-letter:uppercase', SOFT)}>
                    {hit.detail}
                  </span>
                </span>
                {busy === hit.key && <Spinner size={20} label='Looking it up' />}
              </button>
            </li>
          ))}
          {!settled && words.length > 1 && (
            <li className={cn('flex items-center gap-3 px-2 py-4 text-[14px]', SOFT)}>
              <Spinner size={18} label='Searching' /> Searching the rest of the world
            </li>
          )}
        </ul>
      ) : (
        SHELVES.map(({ title, items }) => (
          <section key={title} className='mt-7'>
            <h2 className='px-1 text-[18px] font-semibold tracking-[-0.01em]'>{title}</h2>
            {items.some(({ line }) => line) ? (
              <ul className='mt-2 grid gap-x-4 @2xl:grid-cols-2'>
                {items.map((item) => (
                  <li key={item.domain}>
                    <button
                      type='button'
                      disabled={!!busy}
                      onClick={() => onPick(employerActor(item).id)}
                      className={cn(
                        'flex min-h-[68px] w-full items-center gap-4 rounded-[18px] px-1 py-1.5 text-left active:bg-black/5 dark:active:bg-white/8',
                        FOCUS
                      )}
                    >
                      <CompanyLogo name={item.name} domain={item.domain} size={52} />
                      <span className='min-w-0 flex-1'>
                        <span className='block truncate text-[17px] leading-6 font-medium'>{item.name}</span>
                        <span className={cn('block text-[14px] leading-5', SOFT)}>{item.line}</span>
                      </span>
                      <ChevronRight size={20} aria-hidden className={cn('shrink-0', SOFT)} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className='mt-3 grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-x-2 gap-y-4'>
                {items.map((item) => (
                  <li key={item.domain}>
                    <button
                      type='button'
                      disabled={!!busy}
                      onClick={() => onPick(employerActor(item).id)}
                      className={cn(
                        'flex w-full flex-col items-center gap-2 rounded-[18px] py-1 transition-transform active:scale-95',
                        FOCUS
                      )}
                    >
                      <CompanyLogo name={item.name} domain={item.domain} size={62} />
                      <span className='line-clamp-2 text-center text-[13px] leading-[17px]'>{item.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
