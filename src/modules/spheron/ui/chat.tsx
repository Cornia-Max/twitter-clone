import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowUp, X } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { useOnScreen } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { SimMark } from '@/ui/sim-mark';
import { me } from '../engine/account';
import { deskIsOpen, markRead, say, support } from '../engine/support';
import { Mark } from './kit/logo';
import { useTheme } from './kit/theme';
import { clockTime, moment } from './labels';

/** Somebody is seen typing shortly before the answer lands, not from the moment it was thought of. */
const TYPING = 12 * SECOND;

export function Chat({ onClose }: { onClose: () => void }): React.JSX.Element {
  const theme = useTheme();
  const now = useNow(SECOND);
  const { messages, dueAt } = support.use((s) => s);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const open = deskIsOpen(now);
  const typing = dueAt !== null && dueAt > now && dueAt - now < TYPING;
  const last = messages.at(-1);

  const onScreen = useOnScreen('spheron');
  useEffect(() => {
    if (onScreen) markRead();
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, typing, onScreen]);
  const send = (): void => {
    say(text);
    setText('');
  };
  return (
    <Dialog
      open
      fullScreenOnNarrow
      onClose={onClose}
      label='Spheron support chat'
      placement='right'
      backdropClassName='bg-black/40'
      className={cn(
        theme,
        'flex w-full max-w-[400px]! flex-col overflow-hidden bg-(--card) font-sans @2xl:border-l @2xl:border-(--line)'
      )}
    >
      <header className='flex items-center gap-3 bg-(--accent) px-4 py-3.5 text-white'>
        <span aria-hidden className='grid size-9 place-items-center rounded-full bg-black'>
          <Mark className='h-[18px]' />
        </span>
        <div className='min-w-0 flex-1'>
          <p className='flex items-center gap-1.5 text-[15px] font-semibold'>
            Spheron Support <SimMark provenance='simulated' />
          </p>
          <p className='text-xs text-white/80'>
            {open ? 'Typically replies in a few minutes' : 'Back on weekdays from 04:00 to 18:00 UTC'}
          </p>
        </div>
        <button
          type='button'
          aria-label='Close chat'
          onClick={onClose}
          className='grid size-9 cursor-pointer place-items-center rounded-full outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white'
        >
          <X size={18} />
        </button>
      </header>
      <div aria-live='polite' className='min-h-0 flex-1 overflow-y-auto px-4 py-4'>
        <p className='mx-auto mb-5 max-w-72 text-center text-xs leading-5 text-(--muted)'>
          Hi {me()?.displayName.split(' ')[0]}. Ask us anything about your instances, billing or an outage. We
          can see your account, so an instance name is enough.
        </p>
        <ol className='grid gap-2'>
          {messages.map((message, i) => {
            const mine = message.from === 'player';
            const next = messages[i + 1];
            const close = next && next.from === message.from && next.at - message.at < 300 * SECOND;
            return (
              <li key={message.id} className={cn('grid', mine ? 'justify-items-end' : 'justify-items-start')}>
                <p
                  className={cn(
                    'max-w-[84%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-5 break-words whitespace-pre-wrap',
                    mine ? 'rounded-br-md bg-(--accent) text-white' : 'rounded-bl-md bg-(--raised)'
                  )}
                >
                  {message.text}
                </p>
                {!close && (
                  <span title={moment(message.at)} className='mt-1 mb-2 px-1 text-[11px] text-(--muted)'>
                    {mine ? 'You' : 'Spheron Support'} · {clockTime(message.at)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {typing && (
          <p
            aria-label='Support is typing'
            className='mt-1 flex w-fit gap-1 rounded-2xl rounded-bl-md bg-(--raised) px-4 py-3.5'
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className='size-1.5 animate-bounce rounded-full bg-(--muted)'
                style={{ animationDelay: `${i * 140}ms` }}
              />
            ))}
          </p>
        )}
        {last?.from === 'player' && !typing && !open && (
          <p className='mt-2 text-center text-xs leading-5 text-(--muted)'>
            The team is away. You also get the answer as a notification, so you can close this.
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className='flex items-end gap-2 border-t border-(--hair) p-3'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label='Message'
          rows={1}
          autoFocus
          value={text}
          placeholder='Write a message...'
          className='field-sizing-content max-h-32 min-h-10 min-w-0 flex-1 resize-none rounded-2xl border border-(--hair) bg-(--inner) px-3.5 py-2.5 text-[14px] leading-5 outline-none placeholder:text-(--faint) focus:border-(--accent)'
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        <button
          type='submit'
          aria-label='Send'
          disabled={!text.trim()}
          className='grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-(--accent) text-white outline-none focus-visible:ring-2 focus-visible:ring-(--ink) disabled:cursor-default disabled:opacity-40'
        >
          <ArrowUp size={18} />
        </button>
      </form>
    </Dialog>
  );
}
