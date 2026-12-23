import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { SendHorizontal } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { getActor, useActor } from '@/world/actors';
import { getPlayer, playerName } from '@/world/player';
import { toast } from '@/os/api';
import { openGap } from '@/world/helper';
import { Avatar } from '@/ui/avatar';
import { shortDate, timeOfDay } from '@/ui/format';
import { HelperPanel, Mark, useHelperOn } from '@/ui/helper';
import { say } from '../engine/talk';
import { editThread, unread } from '../engine/state';
import { IconButton, INK, LINE, QUIET, useConsole } from './kit';
import { Linked } from './linked';
import type { ReactNode } from 'react';
import type { Thread } from '../engine/state';

/** A conversation in the console. The same everywhere: with staff, about an order, with a customer or a banned user. */
export function Chat({
  thread,
  placeholder,
  locked,
  after,
  starts,
  className
}: {
  thread: Thread;
  placeholder: string;
  /** Why nothing can be written any more. */
  locked?: string;
  /** Under the last message: a plan to approve, a decision to make. */
  after?: ReactNode;
  /** Creates the conversation with the first message. */
  starts?: () => void;
  className?: string;
}): React.JSX.Element {
  const { firm } = useConsole();
  const actor = useActor(thread.withId || undefined);
  const now = useNow(MINUTE / 6);
  const end = useRef<HTMLLIElement>(null);
  const [text, setText] = useState('');
  const helps = useHelperOn();
  const [helping, setHelping] = useState(false);
  const count = thread.messages.length;
  const fresh = unread(thread);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);
  useEffect(() => {
    if (fresh) editThread(thread.id, (t) => void (t.seenAt = Math.max(clock.now(), t.movedAt)));
  }, [fresh, thread.id]);

  function send(): void {
    if (!text.trim()) return;
    const gap = openGap(text);
    if (gap) return toast(gap);
    starts?.();
    say(thread.id, text);
    setText('');
  }
  const outward = thread.kind === 'contact' || thread.kind === 'appeal';

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <ol className='min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5'>
        {!count && (
          <li className={cn('py-8 text-center', QUIET)}>
            {actor ? `No messages with ${actor.name} yet.` : 'No messages yet.'}
          </li>
        )}
        {thread.messages.map((m, i) => {
          if (m.from === 'note')
            return (
              <li key={m.id} className={cn('min-w-0 py-0.5 text-center text-[12px] wrap-anywhere', QUIET)}>
                <Linked text={m.text} /> · {shortDate(m.at)}
              </li>
            );
          const before = thread.messages[i - 1];
          const joined = before?.from === m.from && m.at - before.at < 5 * MINUTE;
          const mine = m.from === 'player';
          const author = mine ? undefined : getActor(m.from);
          return (
            <li key={m.id} className={cn('flex gap-2.5', joined && '-mt-2')}>
              <span className='w-7 shrink-0'>
                {!joined && (
                  <Avatar
                    src={mine ? getPlayer()?.avatarUrl : author?.avatarUrl}
                    name={mine ? playerName() : (author?.name ?? '?')}
                    size={28}
                  />
                )}
              </span>
              <div className='min-w-0 flex-1'>
                {!joined && (
                  <div className='flex items-baseline gap-2'>
                    <span className='font-semibold'>
                      {mine ? (outward ? firm.name : playerName()) : (author?.name ?? 'Somebody')}
                    </span>
                    <time className={cn('text-[11.5px]', QUIET)}>
                      {now - m.at < 20 * 60 * MINUTE
                        ? timeOfDay(m.at)
                        : `${shortDate(m.at)}, ${timeOfDay(m.at)}`}
                    </time>
                  </div>
                )}
                <p className='text-[13.5px] leading-[1.45] wrap-anywhere whitespace-pre-wrap'>
                  <Linked text={m.text} />
                </p>
              </div>
            </li>
          );
        })}
        {after && <li>{after}</li>}
        {(thread.typingUntil ?? 0) > now && actor && (
          <li className={cn('pl-[38px] text-[12px]', QUIET)}>{actor.name.split(' ')[0]} is writing</li>
        )}
        {thread.waiting && <li className={cn('text-center text-[12px]', QUIET)}>{thread.waiting}</li>}
        <li ref={end} aria-hidden />
      </ol>
      {locked ? (
        <p className={cn('border-t px-3.5 py-3 text-center', LINE, QUIET)}>{locked}</p>
      ) : (
        <>
          {helping && helps && (
            <HelperPanel
              app='console'
              talk={thread.id}
              version={count}
              tone='[--ai:#2563eb] [--ai-on:#fff] dark:[--ai:#7aa2ff] dark:[--ai-on:#111]'
              text={text}
              write={setText}
              onClose={() => setHelping(false)}
              className={cn('max-h-[52cqh] shrink-0 overflow-y-auto border-t px-4 pt-3 pb-2', LINE)}
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            className={cn('flex shrink-0 items-end gap-1 border-t p-2', LINE)}
          >
            {helps && (
              <IconButton label='Write with AI' onClick={() => setHelping(!helping)}>
                <Mark size={17} />
              </IconButton>
            )}
            <textarea
              aria-label={placeholder}
              placeholder={placeholder}
              value={text}
              rows={1}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
              className='field-sizing-content max-h-36 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[13.5px] leading-5 outline-none placeholder:text-[#8b9099] @max-[40rem]/console:text-[16px]'
            />
            <IconButton
              label='Send'
              type='submit'
              disabled={!text.trim()}
              className={cn(INK, 'disabled:opacity-40')}
            >
              <SendHorizontal size={17} />
            </IconButton>
          </form>
        </>
      )}
    </div>
  );
}
