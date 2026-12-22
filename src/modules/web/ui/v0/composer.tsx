import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, ImagePlus, Square, X } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { useMediaUrl } from '@/ui/media-url';
import { pickFiles } from '@/ui/file-picker';
import { Button, IconButton } from '../vercel/kit/controls';
import type { ReactNode } from 'react';
import type { PickedFile } from '@/ui/file-picker';

export interface Sent {
  text: string;
  pictures: { name: string; data: Uint8Array }[];
}

function Thumb({ file }: { file: PickedFile }): React.JSX.Element {
  const url = useMediaUrl(file.url);
  return url ? (
    <img src={url} alt={file.name} className='size-16 rounded-lg object-cover' />
  ) : (
    <span className='block size-16 rounded-lg bg-(--fill)' />
  );
}

/** The box everything starts from. */
export function Composer({
  placeholder,
  onSend,
  onStop,
  working,
  start = '',
  tall,
  children
}: {
  placeholder: string;
  onSend: (sent: Sent) => void;
  onStop?: () => void;
  working?: boolean;
  start?: string;
  tall?: boolean;
  /** Next to the button for pictures. */
  children?: ReactNode;
}): React.JSX.Element {
  const [text, setText] = useState(start);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 220)}px`;
  }, [text]);
  const send = async (): Promise<void> => {
    if (working || (!text.trim() && !files.length)) return;
    const pictures = await Promise.all(
      files.map(async ({ name, volume, path }) => ({ name, data: await vfs.read(volume, path) }))
    );
    onSend({ text: text.trim() || 'Build this page.', pictures });
    setText('');
    setFiles([]);
  };
  return (
    <form
      className='rounded-2xl bg-(--card) p-2 shadow-[0_0_0_1px_var(--edge),0_2px_12px_rgb(0_0_0/0.05)] focus-within:shadow-[0_0_0_1px_var(--faint),0_2px_12px_rgb(0_0_0/0.05)]'
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {!!files.length && (
        <ul className='flex flex-wrap gap-2 p-1.5'>
          {files.map((file) => (
            <li key={file.url} className='relative'>
              <Thumb file={file} />
              <button
                type='button'
                aria-label={`Remove ${file.name}`}
                className='absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-(--primary) text-(--primary-ink)'
                onClick={() => setFiles(files.filter((one) => one !== file))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={box}
        value={text}
        rows={tall ? 3 : 1}
        aria-label={placeholder}
        placeholder={placeholder}
        className='block w-full resize-none bg-transparent px-2.5 py-2 text-base leading-6 outline-none placeholder:text-(--faint)'
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void send();
        }}
      />
      <div className='flex items-center gap-1'>
        <IconButton
          label='Attach a picture or drawing'
          className='size-10!'
          onClick={() =>
            void pickFiles({ accept: 'image/*', multiple: true, max: 4, title: 'Attach a picture' }).then(
              (picked) => setFiles([...files, ...picked].slice(0, 4))
            )
          }
        >
          <ImagePlus size={18} />
        </IconButton>
        {children}
        <span className='flex-1' />
        {working ? (
          <Button
            aria-label='Stop'
            look='secondary'
            className='size-10! rounded-full! p-0!'
            onClick={onStop}
            icon={<Square size={13} fill='currentColor' />}
          />
        ) : (
          <button
            type='submit'
            aria-label='Send'
            disabled={!text.trim() && !files.length}
            className={cn(
              'grid size-10 place-items-center rounded-full',
              text.trim() || files.length
                ? 'bg-(--primary) text-(--primary-ink) hover:bg-(--primary-hover)'
                : 'bg-(--fill) text-(--faint)'
            )}
          >
            <ArrowUp size={18} />
          </button>
        )}
      </div>
    </form>
  );
}
