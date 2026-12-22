import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp } from 'lucide-react';
import { autopilot, talkTo, thinking } from '@/world/autopilot';
import { FILL, FOCUS, QUIET } from './tone';

export function Chat({ companyId, on }: { companyId: string; on: boolean }): React.JSX.Element {
  const words = autopilot.use((s) => ({ all: s.chat[companyId] })).all ?? [];
  const { busy } = thinking.use((s) => ({ busy: !!s.talking[companyId] }));
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const shown = all ? words : words.slice(-4);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [words.length, busy]);
  return (
    <div className='px-5 pt-1 pb-4'>
      {words.length > 4 && !all && (
        <button
          type='button'
          onClick={() => setAll(true)}
          className={cn('mb-2 h-10 rounded-md text-[14px] font-semibold text-(--ap)', FOCUS)}
        >
          Earlier
        </button>
      )}
      <div ref={list} role='log' className='thin-scrollbar max-h-[50cqh] space-y-2 overflow-y-auto'>
        {shown.map((word) => (
          <p
            key={`${word.at}:${word.mine}`}
            className={cn(
              'w-fit max-w-[86%] rounded-[20px] px-4 py-2.5 text-[15.5px] leading-[21px] whitespace-pre-line [overflow-wrap:anywhere]',
              word.mine ? 'ml-auto rounded-br-md bg-(--ap) text-(--ap-on)' : cn('rounded-bl-md', FILL)
            )}
          >
            {word.text}
          </p>
        ))}
        {busy && (
          <p role='status' className={cn('animate-pulse px-1 text-[14px]', QUIET)}>
            Thinking
          </p>
        )}
      </div>
      <form
        className='flex items-end gap-2 pt-3'
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void talkTo(companyId, text);
          setText('');
        }}
      >
        <textarea
          rows={1}
          value={text}
          maxLength={600}
          enterKeyHint='send'
          aria-label='Write to Autopilot'
          placeholder={on ? 'Write to it, or "stop"' : 'Ask what it did'}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          className={cn(
            'field-sizing-content max-h-32 min-h-12 min-w-0 flex-1 resize-none rounded-[24px] px-4 py-3 text-[16px] leading-[22px] outline-none placeholder:text-[#6b7280] focus-visible:ring-2 focus-visible:ring-(--ap) dark:placeholder:text-[#9aa1ad]',
            FILL
          )}
        />
        <button
          type='submit'
          aria-label='Send'
          disabled={!text.trim()}
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-full bg-(--ap) text-(--ap-on) disabled:opacity-40',
            FOCUS
          )}
        >
          <ArrowUp size={21} strokeWidth={2.4} aria-hidden />
        </button>
      </form>
    </div>
  );
}
