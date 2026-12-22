import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { SendHorizontal } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { timeOfDay } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { readSupport, useSupport, writeToSupport } from './support';

export interface ChatLook {
  mine: string;
  theirs: string;
  field: string;
  send: string;
  note: string;
}

/** The conversation with a product's help desk. Colours come from the product. */
export function SupportChat({
  desk,
  empty,
  placeholder,
  look,
  className
}: {
  desk: string;
  empty: string;
  placeholder: string;
  look: ChatLook;
  className?: string;
}): React.JSX.Element {
  const { messages, typing, waiting, unread, dueAt } = useSupport(desk);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (unread) readSupport(desk);
  }, [desk, unread]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages.length, typing]);
  const last = messages.at(-1);
  const status = !brainAvailable('live')
    ? 'Support answers when Claude is connected in Settings.'
    : waiting
      ? 'Support cannot be reached right now. Your message is delivered as soon as possible.'
      : last?.from === 'player' && dueAt
        ? 'Your message was received. The answer arrives here and as a notification.'
        : null;
  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div ref={box} className='min-h-0 flex-1 space-y-3 overflow-y-auto p-4'>
        {!messages.length && <p className={cn('py-8 text-center leading-6', look.note)}>{empty}</p>}
        {messages.map((m) => (
          <div key={m.id} className={cn('flex flex-col', m.from === 'player' ? 'items-end' : 'items-start')}>
            <p
              className={cn(
                'max-w-[85%] rounded-lg px-3.5 py-2 leading-6 break-words whitespace-pre-wrap',
                m.from === 'player' ? look.mine : look.theirs
              )}
            >
              {m.text}
            </p>
            <span className={cn('mt-1 flex items-center gap-1.5 text-xs', look.note)}>
              {timeOfDay(m.at)}
              {m.from === 'agent' && <SimMark provenance='simulated' />}
            </span>
          </div>
        ))}
        {typing && <p className={cn('animate-pulse text-[13px]', look.note)}>Support is typing…</p>}
        {status && <p className={cn('text-center text-[13px] leading-5', look.note)}>{status}</p>}
      </div>
      <form
        className='flex items-end gap-2 p-3'
        onSubmit={(event) => {
          event.preventDefault();
          writeToSupport(desk, text);
          setText('');
        }}
      >
        <textarea
          value={text}
          rows={2}
          maxLength={4000}
          aria-label='Message to support'
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || !text.trim()) return;
            event.preventDefault();
            writeToSupport(desk, text);
            setText('');
          }}
          className={cn('min-w-0 flex-1 resize-none px-3 py-2 leading-6 outline-none', look.field)}
        />
        <button
          type='submit'
          aria-label='Send'
          disabled={!text.trim()}
          className={cn('grid size-10 shrink-0 place-items-center disabled:opacity-40', look.send)}
        >
          <SendHorizontal size={18} />
        </button>
      </form>
    </div>
  );
}
