import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowDown } from 'lucide-react';
import { resume } from '../../engine/chat/send';
import { branch, live } from '../../engine/chat/store';
import { useApp } from './app';
import { LimitLine } from './limit-line';
import { Answered, Arriving, Asked } from './message';
import { useWorks, view, openArtifact } from './view';

const NEAR = 90;

export function Conversation(): React.JSX.Element | null {
  const { chat, skin, product } = useApp();
  const state = live.use((s) => (chat ? s.byChat[chat.id] : undefined));
  const works = useWorks(chat);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const path = chat ? branch(chat) : [];
  const leaf = chat?.leaf;

  const down = (behavior: ScrollBehavior = 'instant'): void =>
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior });
  useLayoutEffect(() => {
    stick.current = true;
    down();
  }, [chat?.id, leaf]);
  useLayoutEffect(() => {
    if (stick.current) down();
  }, [state?.text, state?.phase]);

  // A page that is being written opens next to the chat by itself, once.
  const writing = works.at(-1);
  const fresh = state && writing?.versions.at(-1)?.artifact.open ? writing.id : null;
  const chatId = chat?.id;
  useEffect(() => {
    if (fresh && chatId && box.current && box.current.clientWidth > 700 && !view.get().open)
      openArtifact(chatId, fresh);
  }, [fresh, chatId]);

  useEffect(() => {
    if (chatId) resume(product.id, chatId);
  }, [product.id, chatId]);

  if (!chat) return null;
  return (
    <div className='relative flex min-h-0 flex-1 flex-col'>
      <div
        ref={box}
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          stick.current = scrollHeight - scrollTop - clientHeight < NEAR;
          setAway(!stick.current);
        }}
        className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 @3xl/app:px-6'
      >
        <div
          className={cn(
            'mx-auto grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 pt-20 pb-10 @3xl/app:pt-6',
            skin.column
          )}
        >
          {path.map((message, i) =>
            message.role === 'user' ? (
              <Asked key={message.id} message={message} busy={Boolean(state)} />
            ) : (
              <Answered
                key={message.id}
                message={message}
                works={works}
                last={i === path.length - 1}
                busy={Boolean(state)}
              />
            )
          )}
          {state && <Arriving state={state} works={works} />}
        </div>
      </div>
      <div className='shrink-0 px-3 pb-2 @3xl/app:px-6'>
        <div className={cn('relative mx-auto', skin.column)}>
          {away && (
            <button
              type='button'
              aria-label='Scroll to the end'
              onClick={() => down('smooth')}
              className='absolute -top-12 left-1/2 grid size-9 -translate-x-1/2 cursor-pointer place-items-center rounded-full border border-(--line) bg-(--box) text-(--ink) shadow-md'
            >
              <ArrowDown size={17} />
            </button>
          )}
          <LimitLine />
          <skin.Composer autoFocus />
          <Disclaimer className={product.simulated ? '' : 'pt-0.5'} />
        </div>
      </div>
    </div>
  );
}

/** The line every one of these products has under its message box. Three of the four are played by Claude and say so in it. */
export function Disclaimer({ className }: { className?: string }): React.JSX.Element {
  const { product } = useApp();
  return (
    <p className={cn('px-2 pt-2 text-center text-xs leading-4 text-balance text-(--faint)', className)}>
      {product.disclaimer} {product.simulated}
    </p>
  );
}
