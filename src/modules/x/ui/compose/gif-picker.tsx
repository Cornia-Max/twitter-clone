import { useEffect, useRef, useState } from 'react';
import { newId } from '@/kernel/ids';
import { mirror, useMirror } from '@/mirror';
import { Icon } from '../core/icons';
import { IconButton } from '../parts/button';
import { XDialog } from '../parts/dialog';
import { Loading, Trouble } from '../parts/page';
import type { MediaItem } from '@/contracts/common';

const GIF = /\.gif(\?|$)/i;
const IDEAS = [
  'Applause',
  'Excited',
  'Facepalm',
  'Happy dance',
  'High five',
  'Rocket launch',
  'Robot',
  'Cat'
];

function Results({ query, onPick }: { query: string; onPick: (item: MediaItem) => void }): React.JSX.Element {
  // Wikimedia Commons understands `filemime:`, which leaves out the still pictures.
  const { data, loading, failed, reload } = useMirror(
    () => mirror.images(`${query} filemime:gif`, 40),
    [query]
  );
  const found = data?.filter(({ url }) => GIF.test(url)) ?? [];
  if (loading && !found.length) return <Loading />;
  if (failed) return <Trouble text='GIF search can’t be reached right now.' retry={reload} />;
  if (!found.length) return <Trouble text={`No GIFs found for “${query}”.`} />;
  return (
    <div className='columns-2 gap-1 p-1 @lg:columns-3'>
      {found.map((image) => (
        <button
          key={image.url}
          type='button'
          aria-label={image.title}
          className='mb-1 block w-full overflow-hidden bg-(--x-field) hover:brightness-90'
          onClick={() => {
            onPick({
              id: newId('media'),
              kind: 'gif',
              url: image.url,
              width: image.width,
              height: image.height,
              alt: image.title,
              provenance: 'mirrored'
            });
          }}
        >
          <img
            src={image.thumbUrl}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            className='w-full'
            style={{
              aspectRatio: image.width && image.height ? `${image.width} / ${image.height}` : undefined
            }}
          />
        </button>
      ))}
    </div>
  );
}

/** Animated pictures from the open image search; what cannot be reached is said, not faked. */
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
          <ul className='grid h-full auto-rows-fr grid-cols-2 gap-px'>
            {IDEAS.map((idea, i) => (
              <li key={idea}>
                <button
                  type='button'
                  className='flex h-full min-h-28 w-full items-end p-3 text-left text-xl font-bold text-white transition-[filter] hover:brightness-110'
                  style={{ background: `hsl(${200 + i * 22} 55% ${34 + (i % 3) * 5}%)` }}
                  onClick={() => {
                    setText(idea);
                    setQuery(idea);
                    field.current?.focus();
                  }}
                >
                  {idea}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Results key={query} query={query} onPick={(item) => (onPick(item), onClose())} />
        )}
      </div>
    </XDialog>
  );
}
