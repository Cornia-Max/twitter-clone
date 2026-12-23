import cn from 'clsx';
import { useEffect, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { mirror } from '@/mirror';
import { foundBy } from '@/world/pictures';
import { Spinner } from '@/ui/spinner';
import { Button, Empty, Field, IconButton, SCROLL } from './kit';
import type { MediaItem } from '@/contracts/common';
import type { Gif, GifTopic } from '@/contracts/mirror';

interface Found {
  /** Null until something was asked. */
  search: string | null;
  gifs: Gif[];
  topics: GifTopic[];
}

/** The GIF tab: what people look for today, and Tenor's search. */
export function GifPicker({
  initial = '',
  fill,
  onPick
}: {
  initial?: string;
  /** Take the room there is, without opening the keyboard: the panel of the phone. */
  fill?: boolean;
  onPick: (item: MediaItem) => void;
}): React.JSX.Element {
  const [query, setQuery] = useState(initial);
  const [search, setSearch] = useState(initial);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Found>({ search: null, gifs: [], topics: [] });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 450);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    let alive = true;
    void mirror.gifs(search).then(({ gifs, topics }) => {
      if (alive) setResult({ search, gifs, topics });
    });
    return () => {
      alive = false;
    };
  }, [search, attempt]);

  const busy = result.search !== search;
  return (
    <div className={cn('flex max-h-full max-w-full flex-col', fill ? 'size-full' : 'h-[420px] w-[424px]')}>
      <div className='flex items-center gap-1 p-3 pb-2'>
        {query && (
          <IconButton label='Back' onClick={() => setQuery('')}>
            <ArrowLeft size={20} />
          </IconButton>
        )}
        <Field
          className='flex-1'
          aria-label='Search GIFs'
          placeholder='Search Tenor'
          autoFocus={!fill}
          prefix={<Search size={18} />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          inputClassName='h-9!'
        />
      </div>
      <div className={`flex-1 px-3 pb-3 ${SCROLL}`}>
        {busy ? (
          <div className='grid h-full place-items-center text-(--d-muted)'>
            <Spinner size={28} />
          </div>
        ) : !search && result.topics.length ? (
          <div className='grid grid-cols-2 gap-3'>
            {result.topics.map(({ term, imageUrl }) => (
              <button
                key={term}
                type='button'
                className='relative grid h-[110px] place-items-center overflow-hidden rounded-[5px] bg-(--d-active) outline-offset-1 hover:outline-2 hover:outline-[#5865f2]'
                onClick={() => setQuery(term)}
              >
                <img
                  src={imageUrl}
                  alt=''
                  loading='lazy'
                  referrerPolicy='no-referrer'
                  className='absolute inset-0 size-full object-cover'
                />
                <span className='absolute inset-0 bg-black/40' />
                <span className='relative px-2 text-center text-[16px] leading-5 font-semibold text-white'>
                  {term}
                </span>
              </button>
            ))}
          </div>
        ) : result.gifs.length ? (
          <div className='columns-2 gap-3'>
            {result.gifs.map((gif) => (
              <button
                key={gif.id}
                type='button'
                aria-label={gif.title}
                className='mb-3 block w-full overflow-hidden rounded-[5px] bg-(--d-active) outline-offset-1 hover:outline-2 hover:outline-[#5865f2]'
                onClick={() => {
                  foundBy({ kind: 'gif', url: gif.url }, result.search ?? '');
                  onPick({
                    id: gif.url,
                    kind: 'gif',
                    url: gif.url,
                    width: gif.width,
                    height: gif.height,
                    alt: gif.title,
                    name: gif.title,
                    provenance: 'mirrored'
                  });
                }}
              >
                <img
                  src={gif.thumbUrl}
                  alt=''
                  loading='lazy'
                  referrerPolicy='no-referrer'
                  className='w-full'
                  style={{ aspectRatio: gif.width && gif.height ? `${gif.width}/${gif.height}` : undefined }}
                />
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title='No GIFs to show'
            text={search ? 'Tenor did not answer, or has nothing for this.' : 'Tenor did not answer.'}
          >
            <Button
              look='plain'
              onClick={() => {
                setResult({ ...result, search: null });
                setAttempt(attempt + 1);
              }}
            >
              Try again
            </Button>
          </Empty>
        )}
      </div>
    </div>
  );
}
