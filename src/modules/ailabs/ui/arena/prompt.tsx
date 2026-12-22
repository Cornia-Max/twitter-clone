import { useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, Square } from 'lucide-react';
import { RING } from './kit';
import type { ReactNode } from 'react';

export function PromptBox({
  children,
  placeholder,
  initial = '',
  busy,
  disabled,
  onSend,
  onStop
}: {
  children?: ReactNode;
  placeholder: string;
  initial?: string;
  busy?: boolean;
  disabled?: boolean;
  onSend: (text: string) => void;
  onStop?: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = '0';
    area.style.height = `${Math.min(area.scrollHeight, 220)}px`;
  }, [text]);
  const send = (): void => {
    if (!text.trim() || busy || disabled) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <div className='rounded-2xl border border-(--line) bg-(--box) p-3 text-left shadow-[0_2px_14px_rgb(0_0_0/0.05)] focus-within:border-(--faint)'>
      <textarea
        ref={field}
        rows={1}
        value={text}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send();
        }}
        className='block w-full resize-none bg-transparent px-1.5 pt-1 text-[16px] leading-6 outline-none placeholder:text-(--faint)'
      />
      <div className='mt-2.5 flex flex-wrap items-center gap-2'>
        {children}
        <span className='flex-1' />
        <button
          type='button'
          aria-label={busy ? 'Stop' : 'Send'}
          disabled={!busy && (!text.trim() || disabled)}
          onClick={busy ? onStop : send}
          className={cn(
            'grid size-9 cursor-pointer place-items-center rounded-lg bg-(--button) text-(--button-ink) disabled:cursor-default disabled:opacity-35',
            RING
          )}
        >
          {busy ? <Square size={13} fill='currentColor' /> : <ArrowUp size={18} strokeWidth={2.2} />}
        </button>
      </div>
    </div>
  );
}
