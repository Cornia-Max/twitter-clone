import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronUp, Download, FileCode2, FileText } from 'lucide-react';
import { CodeBlock } from '@/ui/code-block';
import { bytes } from '@/ui/format';
import { languageOf } from '@/ui/code-language';
import { Media } from '@/ui/media';
import { mimeOf } from '@/ui/mime';
import { useShell } from './kit';
import { bytesOf, nameOf, saveToPhone } from './save';
import type { MediaItem } from '@/contracts/common';

/** Rows of up to three, the odd ones first, as Discord lays out two to ten pictures. Six columns make both work. */
function spanOf(i: number, count: number): string {
  if (count === 2 || count === 4) return 'col-span-3 aspect-square';
  if (count === 3) return i === 0 ? 'col-span-4 row-span-2 h-full' : 'col-span-2 aspect-square';
  const first = count % 3;
  if (i >= first) return 'col-span-2 aspect-square';
  return first === 1 ? 'col-span-6 aspect-[2/1]' : 'col-span-3 aspect-square';
}

const READABLE =
  /^(?:text\/|application\/(?:json|javascript|xml|x-(?:sh|yaml|toml|python|ipynb))|image\/svg)/;
const PREVIEW_BYTES = 200_000;
const isReadable = (name: string): boolean =>
  READABLE.test(mimeOf(name)) ||
  languageOf(name) !== 'text' ||
  /\.(?:log|env|cfg|ini|lock|diff|patch)$/i.test(name);

/** A file: its first lines when they can be read, always its size and a way to have it. */
function FileCard({ item }: { item: MediaItem }): React.JSX.Element {
  const name = nameOf(item);
  const readable = isReadable(name) && (item.sizeBytes ?? 0) <= PREVIEW_BYTES;
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!readable) return;
    let alive = true;
    bytesOf(item.url)
      .then((data) => alive && data.length <= PREVIEW_BYTES && setText(new TextDecoder().decode(data)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [item.url, readable]);
  const lines = text?.replace(/\n$/, '').split('\n') ?? [];
  const more = lines.length > 6;
  const Icon = readable ? FileCode2 : FileText;
  const save = (): void => {
    setSaving(true);
    void saveToPhone(item).finally(() => setSaving(false));
  };
  return (
    <div className='w-full max-w-[550px] overflow-hidden rounded-lg border border-(--d-line) bg-(--d-high)'>
      {text !== undefined && (
        <CodeBlock
          code={(open ? lines : lines.slice(0, 6)).join('\n')}
          language={languageOf(name)}
          className={cn(
            'overflow-auto border-b border-(--d-line) bg-transparent! p-3 text-[13px] leading-[1.125rem]',
            open && 'max-h-[60cqh]'
          )}
        />
      )}
      <div className='flex items-center gap-2 p-2.5'>
        {more ? (
          <button
            type='button'
            aria-expanded={open}
            aria-label={open ? 'Collapse' : `Expand, ${lines.length} lines`}
            className='grid size-9 shrink-0 place-items-center rounded text-(--d-subtle) hover:bg-(--d-hover)'
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </button>
        ) : (
          <Icon size={26} strokeWidth={1.5} className='ml-1 shrink-0 text-(--d-muted)' aria-hidden />
        )}
        <span className='min-w-0 flex-1'>
          <button
            type='button'
            className='block max-w-full truncate text-left text-[15px] text-(--d-link) hover:underline'
            onClick={save}
          >
            {name}
          </button>
          {item.sizeBytes !== undefined && (
            <span className='block text-[12px] text-(--d-muted)'>{bytes(item.sizeBytes)}</span>
          )}
        </span>
        <button
          type='button'
          aria-label={`Download ${name}`}
          disabled={saving}
          className='grid size-9 shrink-0 place-items-center rounded text-(--d-subtle) hover:bg-(--d-hover) disabled:opacity-50'
          onClick={save}
        >
          <Download size={20} />
        </button>
      </div>
    </div>
  );
}

/** One picture large, several as a mosaic; everything else as its own kind of card. */
export function Attachments({ items }: { items: MediaItem[] }): React.JSX.Element {
  const { open } = useShell();
  const pictures = items.filter(({ kind }) => kind === 'image' || kind === 'gif' || kind === 'svg');
  const rest = items.filter((item) => !pictures.includes(item));
  const view = (index: number): void => open({ kind: 'image', items: pictures, index });
  return (
    <div className='grid w-full justify-items-start gap-1'>
      {pictures.length === 1 && (
        <Media
          item={pictures[0]}
          className='h-auto max-h-[350px] w-auto max-w-[min(550px,100%)] cursor-pointer rounded-lg object-contain'
          onClick={() => view(0)}
        />
      )}
      {pictures.length > 1 && (
        <div className='grid w-full max-w-[550px] grid-cols-6 gap-1 overflow-hidden rounded-lg'>
          {pictures.map((item, i) => (
            <div
              key={item.id}
              className={cn('min-h-0 overflow-hidden rounded-[4px]', spanOf(i, pictures.length))}
            >
              <Media
                item={item}
                className='size-full cursor-pointer object-cover object-top'
                onClick={() => view(i)}
              />
            </div>
          ))}
        </div>
      )}
      {rest.map((item) =>
        item.kind === 'video' ? (
          <Media
            key={item.id}
            item={item}
            controls
            className='max-h-[350px] max-w-[min(550px,100%)] rounded-lg'
          />
        ) : item.kind === 'audio' ? (
          <Media
            key={item.id}
            item={item}
            className='w-full max-w-[432px] rounded-lg border border-(--d-line) bg-(--d-high)'
          />
        ) : (
          <FileCard key={item.id} item={item} />
        )
      )}
    </div>
  );
}
