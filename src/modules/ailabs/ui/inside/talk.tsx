import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ArrowUp, Trash2 } from 'lucide-react';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { askInside, forget, lobby, writing } from '../../engine/inside/talk';
import { modelById } from '../../engine/race/state';
import { IconButton, RING, Switch, TextLink } from '../chat/kit';
import { Trouble, useLab } from './kit';
import type { InternalModel } from '../../engine/inside/state';

const Answer = ({
  name,
  text,
  internal
}: {
  name: string;
  text: string;
  internal: boolean;
}): React.JSX.Element => (
  <div className='min-w-0'>
    <p className='mb-1 flex items-center gap-1.5 text-[13px] font-medium text-(--soft)'>
      {name} <SimMark provenance='simulated' />
      {!internal && <span className='font-normal'>public</span>}
    </p>
    {text ? (
      <Markdown text={text} className='text-[15px] leading-6' />
    ) : (
      <Spinner size={16} className='my-1 text-(--soft)' />
    )}
  </div>
);

/** For labs without a chat app of their own here: the internal model, and the public one next to it. */
export function Talk({ model }: { model: InternalModel }): React.JSX.Element {
  const { go } = useLab();
  const { turns } = lobby.use((s) => ({ turns: s.turns[model.id] }));
  const { now } = writing.use((s) => ({ now: s.by[model.id] }));
  const [text, setText] = useState('');
  const [compare, setCompare] = useState(false);
  const base = modelById(model.candidate.basedOn);
  const end = useRef<HTMLDivElement>(null);
  const count = turns?.length ?? 0;
  useEffect(() => {
    // In braces: newer browsers answer with a promise, and React would take that for the way to clean up.
    end.current?.scrollIntoView({ block: 'end' });
  }, [count, now?.question]);
  const send = (question: string): void => {
    if (!question.trim() || now) return;
    setText('');
    void askInside(model.id, question, compare);
  };
  const exchange = (
    key: string,
    question: string,
    mine: string,
    other: string | undefined,
    more?: React.ReactNode
  ): React.JSX.Element => (
    <li key={key} className='grid gap-4'>
      <p className='max-w-[85%] justify-self-end rounded-2xl bg-(--hover) px-4 py-2.5 text-[15px] leading-6 wrap-anywhere whitespace-pre-wrap'>
        {question}
      </p>
      <div className={cn('grid gap-6', other !== undefined && '@2xl/app:grid-cols-2')}>
        {(mine || !more) && <Answer name={model.codename} text={mine} internal />}
        {other !== undefined && (other || !more) && (
          <Answer name={base?.name ?? 'Public model'} text={other} internal={false} />
        )}
      </div>
      {more}
    </li>
  );
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <header className='flex min-h-13 shrink-0 items-center gap-2 border-b border-(--line) px-3 @3xl/app:px-6'>
        <IconButton label='Back' onClick={() => go(`/models/${encodeURIComponent(model.id)}`)}>
          <ArrowLeft size={18} />
        </IconButton>
        <h1 className='flex min-w-0 flex-1 items-center gap-2 text-[16px] font-medium'>
          <span className='truncate'>{model.codename}</span> <SimMark provenance='simulated' />
        </h1>
        {count > 0 && (
          <IconButton label='Clear this talk' disabled={!!now} onClick={() => forget(model.id)}>
            <Trash2 size={17} strokeWidth={1.7} />
          </IconButton>
        )}
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-6 @3xl/app:px-8'>
        {!count && !now && (
          <div className='mx-auto grid h-full max-w-md content-center text-center'>
            <p className='text-[17px] leading-6 font-medium'>{model.purpose}</p>
            <p className='mt-2 leading-5 text-(--soft)'>
              Nobody outside has talked to it. Ask it what you would ask the public model.
            </p>
          </div>
        )}
        <ul className='mx-auto grid max-w-[980px] gap-8'>
          {turns?.map(({ id, question, inside: mine, outside, failed }) =>
            exchange(
              id,
              question,
              mine,
              outside,
              failed && <Trouble problem={failed} onAgain={now ? undefined : () => send(question)} />
            )
          )}
          {now && exchange('now', now.question, now.inside, now.outside)}
        </ul>
        <div ref={end} />
      </div>
      <form
        className='shrink-0 px-3 pb-3 @3xl/app:px-8'
        onSubmit={(event) => {
          event.preventDefault();
          send(text);
        }}
      >
        <div className='mx-auto max-w-[980px]'>
          {base && (
            <div className='mb-2 flex items-center justify-between gap-3 px-1 text-[13px] text-(--soft)'>
              <span>Ask {base.name} the same</span>
              <Switch on={compare} onChange={setCompare} label={`Ask ${base.name} the same`} />
            </div>
          )}
          <div className='flex items-end gap-2 rounded-2xl border border-(--box-line) bg-(--box) p-2 focus-within:border-(--faint)'>
            <textarea
              rows={1}
              value={text}
              aria-label={`Message to ${model.codename}`}
              placeholder={`Message ${model.codename}`}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                send(text);
              }}
              className='field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-[16px] leading-6 outline-none placeholder:text-(--faint)'
            />
            <button
              type='submit'
              aria-label='Send'
              disabled={!text.trim() || !!now}
              className={cn(
                'grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-(--button) text-(--button-ink) disabled:cursor-default disabled:opacity-35',
                RING
              )}
            >
              <ArrowUp size={18} />
            </button>
          </div>
          <p className='pt-2 text-center text-xs leading-4 text-(--faint)'>
            Simulated by Claude. {model.codename} was invented by this game.{' '}
            <TextLink className='text-xs' onClick={() => go(`/models/${encodeURIComponent(model.id)}`)}>
              What the teams say
            </TextLink>
          </p>
        </div>
      </form>
    </div>
  );
}
