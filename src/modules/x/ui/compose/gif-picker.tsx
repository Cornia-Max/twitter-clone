import { useEffect, useRef, useState } from 'react';
import { newId } from '@/kernel/ids';
import { mirror, useMirror } from '@/mirror';
import { foundBy } from '@/world/pictures';
import { Icon } from '../core/icons';
import { IconButton } from '../parts/button';
import { XDialog } from '../parts/dialog';
import { Loading, Trouble } from '../parts/page';
import type { MediaItem } from '@/contracts/common';

function Results({ query, onPick }: { query: string; onPick: (item: MediaItem) => void }): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(() => mirror.gifs(query), [query]);
  const found = data?.gifs ?? [];
  if (loading && !found.length) return <Loading />;
  if (failed) return <Trouble text='GIF search can’t be reached right now.' retry={reload} />;
  if (!found.length) return <Trouble text={`No GIFs found for “${query}”.`} />;
  return (
    <div className='columns-2 gap-1 p-1 @lg:columns-3'>
      {found.map((gif) => (
        <button
          key={gif.id}
          type='button'
          aria-label={gif.title}
          className='mb-1 block w-full overflow-hidden bg-(--x-field) hover:brightness-90'
          onClick={() => {
            const item: MediaItem = {
              id: newId('media'),
              kind: 'gif',
              url: gif.url,
              width: gif.width,
              height: gif.height,
              alt: gif.title,
              provenance: 'mirrored'
            };
            foundBy(item, query);
            onPick(item);
          }}
        >
          <img
            src={gif.thumbUrl}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            className='w-full'
            style={{ aspectRatio: gif.width && gif.height ? `${gif.width} / ${gif.height}` : undefined }}
          />
        </button>
      ))}
    </div>
  );
}

/** What people look for today, each under a moving picture. */
function Topics({ onChoose }: { onChoose: (term: string) => void }): React.JSX.Element {
  const { data, loading, failed, reload } = useMirror(() => mirror.gifs(), []);
  if (loading && !data?.topics.length) return <Loading />;
  if (failed) return <Trouble text='GIF search can’t be reached right now.' retry={reload} />;
  return (
    <ul className='grid grid-cols-2 gap-px'>
      {data?.topics.map(({ term, imageUrl }) => (
        <li key={term}>
          <button
            type='button'
            className='relative flex h-[120px] w-full items-end overflow-hidden bg-(--x-field) p-3 text-left hover:brightness-90'
            onClick={() => onChoose(term)}
          >
            <img
              src={imageUrl}
              alt=''
              loading='lazy'
              referrerPolicy='no-referrer'
              className='absolute inset-0 size-full object-cover'
            />
            <span className='absolute inset-0 bg-linear-to-t from-black/60 to-transparent' />
            <span className='relative text-xl leading-6 font-bold text-white first-letter:uppercase'>
              {term}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What cannot be reached is said, not faked. */
export function GifPicker({
  onPick,
  onClose
}: {
  onPick: (item: MediaItem) => void;
  onClose: () => void;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 450);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <XDialog open onClose={onClose} label='Choose a GIF' className='flex h-[650px] max-h-[84cqh] flex-col'>
      <header className='flex h-[53px] shrink-0 items-center gap-3 px-3'>
        <IconButton
          label={query ? 'Back' : 'Close'}
          onClick={() => (query ? (setText(''), setQuery('')) : onClose())}
        >
          <Icon name={query ? 'back' : 'close'} />
        </IconButton>
        <label className='flex h-10 flex-1 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent) focus-within:shadow-[0_0_0_1px_var(--x-accent)]'>
          <Icon name='search' size={18} className='shrink-0 text-(--x-dim)' />
          <input
            ref={field}
            value={text}
            data-autofocus
            aria-label='Search for GIFs'
            placeholder='Search for GIFs'
            className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
            onChange={(event) => setText(event.target.value)}
          />
        </label>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {!query ? (
          <Topics
            onChoose={(term) => {
              setText(term);
              setQuery(term);
              field.current?.focus();
            }}
          />
        ) : (
          <Results key={query} query={query} onPick={(item) => (onPick(item), onClose())} />
        )}
      </div>
    </XDialog>
  );
}
